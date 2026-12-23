create or replace function public.advance_auction_automatically(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.auction_rooms%rowtype;
  state_row public.auction_state%rowtype;
  next_lot public.auction_players%rowtype;
  current_lot_status text;
  started_reauction boolean := false;
begin
  if auth.uid() is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this room before advancing the auction';
  end if;
  select * into room_row from public.auction_rooms where id = p_room_id for update;
  if not found or room_row.status <> 'live' then return false; end if;
  select * into state_row from public.auction_state where room_id = p_room_id for update;
  if not found or state_row.status <> 'ready' or state_row.auction_phase not in ('auction', 'unsold_window', 'discounted_round') then
    return false;
  end if;

  if state_row.current_player_id is not null then
    select status into current_lot_status
    from public.auction_players
    where id = state_row.current_player_id and room_id = p_room_id
    for update;
    if current_lot_status in ('sold', 'unsold')
      and state_row.updated_at > clock_timestamp() - interval '5 seconds' then
      return false;
    end if;
    if current_lot_status in ('queued', 'live') then
      if current_lot_status <> 'queued' then return false; end if;
      next_lot.id := state_row.current_player_id;
      next_lot.base_price := state_row.current_bid;
    end if;
  end if;

  if next_lot.id is null and state_row.auction_phase = 'unsold_window'
    and (state_row.unsold_window_ends_at is null or state_row.unsold_window_ends_at > clock_timestamp()) then
    select * into next_lot
    from public.auction_players
    where room_id = p_room_id and status = 'queued' and unsold_reauctioned
    order by random()
    limit 1
    for update;
    if not found then return false; end if;
  elsif next_lot.id is null and state_row.auction_phase = 'unsold_window'
    and state_row.unsold_window_ends_at <= clock_timestamp() then
    started_reauction := public._start_minimum_squad_reauction(p_room_id);
    if started_reauction then
      update public.auction_state
      set auction_phase = 'discounted_round',
          unsold_window_ends_at = null,
          updated_at = clock_timestamp()
      where room_id = p_room_id;
      select * into next_lot
      from public.auction_players
      where room_id = p_room_id and status = 'queued' and reauction_discount_percent = 50
      order by random()
      limit 1
      for update;
    end if;
  elsif next_lot.id is null then
    select * into next_lot
    from public.auction_players
    where room_id = p_room_id and status = 'queued'
      and (state_row.auction_phase <> 'discounted_round' or reauction_discount_percent = 50)
    order by random()
    limit 1
    for update;
  end if;

  if next_lot.id is null and state_row.auction_phase = 'auction' then
    update public.auction_state
    set current_player_id = null,
        current_bid = 0,
        highest_bid_team_id = null,
        countdown_ends_at = null,
        auction_phase = 'unsold_window',
        unsold_window_ends_at = clock_timestamp() + interval '30 seconds',
        updated_at = clock_timestamp()
    where room_id = p_room_id;
    return true;
  end if;

  if next_lot.id is null and state_row.auction_phase = 'unsold_window'
    and state_row.unsold_window_ends_at > clock_timestamp() then
    if state_row.current_player_id is not null then
      update public.auction_state
      set current_player_id = null,
          current_bid = 0,
          highest_bid_team_id = null,
          updated_at = clock_timestamp()
      where room_id = p_room_id;
      return true;
    end if;
    return false;
  end if;

  if next_lot.id is null and state_row.auction_phase in ('auction', 'unsold_window')
    and not state_row.minimum_squad_reauction_started then
    started_reauction := public._start_minimum_squad_reauction(p_room_id);
    if started_reauction then
      update public.auction_state
      set auction_phase = 'discounted_round',
          unsold_window_ends_at = null,
          updated_at = clock_timestamp()
      where room_id = p_room_id;
      select * into next_lot
      from public.auction_players
      where room_id = p_room_id and status = 'queued' and reauction_discount_percent = 50
      order by random()
      limit 1
      for update;
    end if;
  end if;

  if next_lot.id is null then
    update public.auction_state
    set status = 'completed',
        auction_phase = 'trading',
        current_player_id = null,
        current_bid = 0,
        highest_bid_team_id = null,
        countdown_ends_at = null,
        paused_remaining_seconds = null,
        ready_countdown_ends_at = null,
        unsold_window_ends_at = null,
        updated_at = clock_timestamp()
    where room_id = p_room_id;
    update public.auction_rooms set status = 'completed', updated_at = clock_timestamp()
    where id = p_room_id;
    return true;
  end if;

  update public.auction_players
  set status = 'live'
  where id = next_lot.id and room_id = p_room_id and status = 'queued';
  if not found and current_lot_status <> 'queued' then
    raise exception 'The next player is no longer available';
  end if;
  update public.auction_state
  set current_player_id = next_lot.id,
      current_bid = coalesce(nullif(next_lot.base_price, 0), (
        select base_price from public.auction_players where id = next_lot.id
      )),
      highest_bid_team_id = null,
      countdown_ends_at = clock_timestamp() + make_interval(secs => room_row.countdown_seconds),
      paused_remaining_seconds = null,
      unsold_window_ends_at = case when auction_phase = 'unsold_window' then unsold_window_ends_at else null end,
      status = 'live',
      updated_at = clock_timestamp()
  where room_id = p_room_id;
  return true;
end;
$$;

revoke all on function public.advance_auction_automatically(uuid) from public, anon;
grant execute on function public.advance_auction_automatically(uuid) to authenticated;

create or replace function public.control_auction(p_room_id uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.auction_rooms%rowtype;
  state_row public.auction_state%rowtype;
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
    update public.auction_state
    set status = 'paused',
        paused_remaining_seconds = greatest(0, ceil(extract(epoch from (countdown_ends_at - clock_timestamp())))::integer),
        countdown_ends_at = null,
        updated_at = clock_timestamp()
    where room_id = p_room_id;
  elsif p_action = 'resume' then
    if state_row.status <> 'paused' then raise exception 'This auction is not paused'; end if;
    update public.auction_state
    set status = 'live',
        countdown_ends_at = clock_timestamp() + make_interval(secs => greatest(1, coalesce(paused_remaining_seconds, room_row.countdown_seconds))),
        paused_remaining_seconds = null,
        updated_at = clock_timestamp()
    where room_id = p_room_id;
  elsif p_action = 'mark_unsold' then
    if state_row.status <> 'live' or state_row.highest_bid_team_id is not null then
      raise exception 'A player can only be marked unsold when no team has bid';
    end if;
    update public.auction_players set status = 'unsold'
    where id = state_row.current_player_id and room_id = p_room_id and status = 'live';
    if not found then raise exception 'There is no active player to mark unsold'; end if;
    update public.auction_state
    set status = 'ready',
        countdown_ends_at = null,
        updated_at = clock_timestamp()
    where room_id = p_room_id;
  else
    raise exception 'Only pause, resume, and mark-unsold controls are available';
  end if;
end;
$$;

revoke all on function public.control_auction(uuid, text) from public, anon;
grant execute on function public.control_auction(uuid, text) to authenticated;
