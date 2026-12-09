alter table public.auction_players
  add column if not exists unsold_reauctioned boolean not null default false;

update public.auction_players
set unsold_reauctioned = true
where status = 'unsold'
  and round_number > 1
  and reauction_discount_percent = 0;

create or replace function public.start_auction_countdown(p_room_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  room_row public.auction_rooms%rowtype;
  state_row public.auction_state%rowtype;
begin
  if auth.uid() is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this room before starting the player countdown';
  end if;

  select * into room_row from public.auction_rooms where id = p_room_id for update;
  if not found or room_row.status <> 'live' then
    raise exception 'This room does not have a live auction';
  end if;
  select * into state_row from public.auction_state where room_id = p_room_id for update;
  if not found or state_row.status <> 'ready' or state_row.current_player_id is null then
    raise exception 'The auction is not waiting for a player introduction';
  end if;
  if not exists(
    select 1 from public.auction_players
    where id = state_row.current_player_id
      and room_id = p_room_id
      and status = 'queued'
  ) then
    raise exception 'The announced player is no longer queued';
  end if;

  update public.auction_players set status = 'live'
  where id = state_row.current_player_id and room_id = p_room_id and status = 'queued';
  update public.auction_state set
    status = 'live',
    countdown_ends_at = clock_timestamp() + make_interval(secs => room_row.countdown_seconds),
    paused_remaining_seconds = null,
    updated_at = now()
  where room_id = p_room_id;
end;
$$;

drop function if exists public.place_auction_bid(uuid, uuid, bigint, uuid);

create function public.place_auction_bid(
  p_room_id uuid,
  p_team_id uuid,
  p_request_id uuid,
  p_custom_amount bigint
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  current_user_id uuid := auth.uid();
  state_row public.auction_state%rowtype;
  room_row public.auction_rooms%rowtype;
  lot_row public.auction_players%rowtype;
  team_budget public.auction_team_budgets%rowtype;
  required_amount bigint;
  bid_amount bigint;
  purchased_count integer;
  bid_id uuid;
begin
  if current_user_id is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this room before bidding';
  end if;
  if p_request_id is null then raise exception 'A bid request id is required'; end if;

  select * into state_row from public.auction_state where room_id = p_room_id for update;
  if not found then raise exception 'The auction has not started'; end if;

  select id into bid_id from public.bids where request_id = p_request_id;
  if found then return bid_id; end if;
  if state_row.status <> 'live' then raise exception 'Bidding is not open'; end if;
  if state_row.countdown_ends_at is null or state_row.countdown_ends_at <= clock_timestamp() then
    raise exception 'The bidding timer has expired';
  end if;

  select * into room_row from public.auction_rooms where id = p_room_id;
  if not found or room_row.status <> 'live' then raise exception 'This auction is not live'; end if;
  select * into lot_row from public.auction_players
  where id = state_row.current_player_id and room_id = p_room_id and status = 'live' for update;
  if not found then raise exception 'There is no active player'; end if;
  if not exists(
    select 1 from public.teams
    where id = p_team_id and room_id = p_room_id and owner_id = current_user_id
  ) then raise exception 'You can only bid for your own team in this room'; end if;
  if lot_row.reauction_discount_percent > 0
    and lot_row.reauction_excluded_team_id = p_team_id then
    raise exception using message = 'Your team cannot bid on this player in the 50% re-auction';
  end if;
  if state_row.highest_bid_team_id = p_team_id then raise exception 'Your team already has the highest bid'; end if;

  required_amount := case
    when state_row.highest_bid_team_id is null then lot_row.base_price
    else state_row.current_bid + room_row.bid_increment
  end;
  bid_amount := coalesce(p_custom_amount, required_amount);
  if bid_amount < required_amount
    or (bid_amount - required_amount) % room_row.bid_increment <> 0 then
    raise exception 'The bid must meet the current minimum and follow the room bid increment';
  end if;

  select * into team_budget from public.auction_team_budgets
  where room_id = p_room_id and team_id = p_team_id for update;
  if not found then raise exception 'The team budget is unavailable'; end if;
  select count(*) into purchased_count from public.team_purchases
  where room_id = p_room_id and team_id = p_team_id;
  if purchased_count >= room_row.max_squad_size then raise exception 'Your squad is full'; end if;
  if team_budget.initial_purse - team_budget.spent < bid_amount then
    raise exception 'Your team does not have enough budget for this bid';
  end if;
  if team_budget.initial_purse - team_budget.spent - bid_amount
    < greatest(0, room_row.min_squad_size - purchased_count - 1) * room_row.min_base_price then
    raise exception 'Keep enough budget to fill the minimum squad size';
  end if;

  insert into public.bids(room_id, auction_player_id, player_id, team_id, bidder_id, amount, request_id)
  values(p_room_id, lot_row.id, lot_row.player_id, p_team_id, current_user_id, bid_amount, p_request_id)
  returning id into bid_id;
  update public.auction_state set
    current_bid = bid_amount,
    highest_bid_team_id = p_team_id,
    countdown_ends_at = clock_timestamp() + make_interval(secs => room_row.countdown_seconds),
    updated_at = now()
  where room_id = p_room_id;
  return bid_id;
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
      order by auction_order, created_at, id limit 1 for update;
    else
      select * into next_lot from public.auction_players
      where room_id = p_room_id and status = 'unsold' and not unsold_reauctioned
      order by auction_order, created_at, id limit 1 for update;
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

revoke all on function public.start_auction_countdown(uuid) from public, anon;
revoke all on function public.place_auction_bid(uuid, uuid, uuid, bigint) from public, anon;
revoke all on function public.control_auction(uuid, text) from public, anon;
grant execute on function public.start_auction_countdown(uuid) to authenticated;
grant execute on function public.place_auction_bid(uuid, uuid, uuid, bigint) to authenticated;
grant execute on function public.control_auction(uuid, text) to authenticated;
