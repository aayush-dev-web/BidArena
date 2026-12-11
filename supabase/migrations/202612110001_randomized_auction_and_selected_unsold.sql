create or replace function public.start_auction(p_room_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  room_row public.auction_rooms%rowtype;
  first_lot public.auction_players%rowtype;
begin
  if auth.uid() is null or not public.is_room_host(p_room_id) then
    raise exception 'Only the room host can start the auction';
  end if;

  select * into room_row
  from public.auction_rooms
  where id = p_room_id
  for update;
  if not found or room_row.status <> 'waiting' then
    raise exception 'This room is not waiting to start';
  end if;
  perform 1 from public.teams where room_id = p_room_id for update;
  if (select count(*) from public.teams where room_id = p_room_id) < 2 then
    raise exception 'Create at least two teams before starting';
  end if;

  select * into first_lot
  from public.auction_players
  where room_id = p_room_id and status = 'queued'
  order by random()
  limit 1
  for update;
  if not found then
    raise exception 'Add at least one player to the auction list before starting';
  end if;

  insert into public.auction_state(room_id, current_player_id, current_bid, countdown_ends_at, status)
  values (p_room_id, first_lot.id, first_lot.base_price, null, 'ready')
  on conflict(room_id) do update set
    current_player_id = excluded.current_player_id,
    current_bid = excluded.current_bid,
    highest_bid_team_id = null,
    countdown_ends_at = null,
    paused_remaining_seconds = null,
    status = 'ready',
    updated_at = now();

  update public.auction_rooms set status = 'live' where id = p_room_id;
end;
$$;

create or replace function public.control_auction(p_room_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  room_row public.auction_rooms%rowtype;
  state_row public.auction_state%rowtype;
  next_lot public.auction_players%rowtype;
  has_queued boolean;
  has_unsold boolean;
begin
  if auth.uid() is null or not public.is_room_host(p_room_id) then
    raise exception 'Only the room host can control the auction';
  end if;
  select * into room_row from public.auction_rooms where id = p_room_id for update;
  if not found then raise exception 'Room not found'; end if;
  select * into state_row from public.auction_state where room_id = p_room_id for update;
  if not found then raise exception 'The auction has not started'; end if;

  if p_action = 'pause' then
    if state_row.status <> 'live' then raise exception 'Only a live auction can be paused'; end if;
    update public.auction_state set
      status = 'paused',
      paused_remaining_seconds = greatest(0, ceil(extract(epoch from (countdown_ends_at - clock_timestamp())))::integer),
      countdown_ends_at = null,
      updated_at = now()
    where room_id = p_room_id;
  elsif p_action = 'resume' then
    if state_row.status <> 'paused' then raise exception 'This auction is not paused'; end if;
    update public.auction_state set
      status = 'live',
      countdown_ends_at = clock_timestamp() + make_interval(secs => greatest(1, coalesce(paused_remaining_seconds, room_row.countdown_seconds))),
      paused_remaining_seconds = null,
      updated_at = now()
    where room_id = p_room_id;
  elsif p_action = 'mark_unsold' then
    if state_row.status <> 'live' or state_row.highest_bid_team_id is not null then
      raise exception 'A player can only be marked unsold when no team has bid';
    end if;
    update public.auction_players set status = 'unsold'
    where id = state_row.current_player_id and room_id = p_room_id and status = 'live';
    if not found then raise exception 'There is no active player to mark unsold'; end if;
    update public.auction_state set status = 'ready', countdown_ends_at = null, updated_at = now()
    where room_id = p_room_id;
  elsif p_action = 'next' or p_action = 'unsold_round' then
    if state_row.status <> 'ready' then raise exception 'Wait for the current player to finish before advancing'; end if;
    if state_row.current_player_id is not null and exists(
      select 1 from public.auction_players
      where id = state_row.current_player_id and room_id = p_room_id and status = 'queued'
    ) then raise exception 'Start the announced player before advancing'; end if;
    if state_row.current_player_id is not null and exists(
      select 1 from public.auction_players
      where id = state_row.current_player_id and room_id = p_room_id and status = 'live'
    ) then raise exception 'Settle the current player before advancing'; end if;
    if p_action = 'unsold_round' and exists(
      select 1 from public.auction_players where room_id = p_room_id and status = 'queued'
    ) then raise exception 'Finish queued players before starting the unsold round'; end if;

    if p_action = 'next' then
      select * into next_lot from public.auction_players
      where room_id = p_room_id and status = 'queued'
      order by random()
      limit 1
      for update;
    else
      select * into next_lot from public.auction_players
      where room_id = p_room_id and status = 'unsold' and not unsold_reauctioned
      order by random()
      limit 1
      for update;
    end if;

    if not found and p_action = 'next' and exists(
      select 1 from public.auction_players
      where room_id = p_room_id and status = 'unsold' and not unsold_reauctioned
    ) then
      update public.auction_state set current_player_id = null, current_bid = 0,
        highest_bid_team_id = null, countdown_ends_at = null, status = 'ready', updated_at = now()
      where room_id = p_room_id;
      return;
    end if;
    if not found then
      select exists(select 1 from public.auction_players where room_id = p_room_id and status = 'queued'),
             exists(select 1 from public.auction_players where room_id = p_room_id and status = 'unsold' and not unsold_reauctioned)
      into has_queued, has_unsold;
      if has_queued or has_unsold then raise exception 'Use the appropriate next or unsold-round action'; end if;
      if not state_row.minimum_squad_reauction_started
        and public._start_minimum_squad_reauction(p_room_id) then
        return;
      end if;
      update public.auction_state set current_player_id = null, current_bid = 0,
        highest_bid_team_id = null, countdown_ends_at = null, status = 'completed', updated_at = now()
      where room_id = p_room_id;
      update public.auction_rooms set status = 'completed' where id = p_room_id;
      return;
    end if;

    if p_action = 'unsold_round' then
      update public.auction_players set status = 'queued', unsold_reauctioned = true, round_number = round_number + 1
      where id = next_lot.id and room_id = p_room_id and status = 'unsold' and not unsold_reauctioned;
    end if;
    update public.auction_state set current_player_id = next_lot.id, current_bid = next_lot.base_price,
      highest_bid_team_id = null, countdown_ends_at = null,
      status = 'ready', paused_remaining_seconds = null, updated_at = now()
    where room_id = p_room_id;
  elsif p_action = 'end' then
    update public.auction_players set status = 'unsold'
    where room_id = p_room_id and status in ('queued', 'live');
    if not state_row.minimum_squad_reauction_started
      and public._start_minimum_squad_reauction(p_room_id) then
      return;
    end if;
    update public.auction_state set status = 'completed', current_player_id = null, countdown_ends_at = null,
      paused_remaining_seconds = null, updated_at = now() where room_id = p_room_id;
    update public.auction_rooms set status = 'completed' where id = p_room_id;
  else
    raise exception 'Unknown auction action';
  end if;
end;
$$;

create or replace function public.reauction_unsold_player(p_room_id uuid, p_auction_player_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  state_row public.auction_state%rowtype;
  lot_row public.auction_players%rowtype;
begin
  if auth.uid() is null or not public.is_room_host(p_room_id) then
    raise exception 'Only the room host can re-auction an unsold player';
  end if;

  perform 1 from public.auction_rooms
  where id = p_room_id and status = 'live'
  for update;
  if not found then raise exception 'This room does not have a live auction'; end if;

  select * into state_row from public.auction_state where room_id = p_room_id for update;
  if not found or state_row.status <> 'ready' then
    raise exception 'Wait until the current player has finished before bringing back an unsold player';
  end if;
  if state_row.current_player_id is not null and exists(
    select 1 from public.auction_players
    where id = state_row.current_player_id and room_id = p_room_id and status in ('queued', 'live')
  ) then
    raise exception 'Start or settle the announced player before replacing it';
  end if;

  select * into lot_row from public.auction_players
  where id = p_auction_player_id and room_id = p_room_id and status = 'unsold'
  for update;
  if not found then raise exception 'This player is not currently unsold'; end if;

  update public.auction_players set
    status = 'queued',
    unsold_reauctioned = true,
    round_number = round_number + 1
  where id = lot_row.id;
  update public.auction_state set
    current_player_id = lot_row.id,
    current_bid = lot_row.base_price,
    highest_bid_team_id = null,
    countdown_ends_at = null,
    paused_remaining_seconds = null,
    status = 'ready',
    updated_at = now()
  where room_id = p_room_id;
end;
$$;

revoke all on function public.start_auction(uuid) from public, anon;
revoke all on function public.control_auction(uuid, text) from public, anon;
revoke all on function public.reauction_unsold_player(uuid, uuid) from public, anon;
grant execute on function public.start_auction(uuid) to authenticated;
grant execute on function public.control_auction(uuid, text) to authenticated;
grant execute on function public.reauction_unsold_player(uuid, uuid) to authenticated;
