alter table public.auction_state
  add column if not exists auction_phase text not null default 'waiting',
  add column if not exists ready_countdown_ends_at timestamptz,
  add column if not exists unsold_window_ends_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'auction_state_auction_phase_check'
      and conrelid = 'public.auction_state'::regclass
  ) then
    alter table public.auction_state
      add constraint auction_state_auction_phase_check
      check (auction_phase in ('waiting', 'start_countdown', 'auction', 'unsold_window', 'discounted_round', 'trading'));
  end if;
end;
$$;

update public.auction_state
set auction_phase = case
  when status = 'completed' then 'trading'
  when status in ('live', 'paused', 'ready') then 'auction'
  else 'waiting'
end;

update public.auction_rooms
set countdown_seconds = 7
where countdown_seconds <> 7;

create table if not exists public.auction_room_readiness (
  room_id uuid not null references public.auction_rooms(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  is_ready boolean not null default false,
  updated_at timestamptz not null default clock_timestamp(),
  primary key (room_id, user_id)
);

alter table public.auction_room_readiness enable row level security;
drop policy if exists auction_room_readiness_member_read on public.auction_room_readiness;
create policy auction_room_readiness_member_read
  on public.auction_room_readiness
  for select
  to authenticated
  using (public.is_room_member(room_id));
revoke insert, update, delete on public.auction_room_readiness from anon, authenticated;

create or replace function public._reset_auction_readiness_for_new_participant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected_room_id uuid;
begin
  affected_room_id := case when tg_op = 'DELETE' then old.room_id else new.room_id end;
  update public.auction_room_readiness
  set is_ready = false,
      updated_at = clock_timestamp()
  where room_id = affected_room_id;

  update public.auction_state
  set auction_phase = 'waiting',
      ready_countdown_ends_at = null,
      updated_at = clock_timestamp()
  where room_id = affected_room_id
    and auction_phase = 'start_countdown';
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public._reset_auction_readiness_for_new_participant() from public, anon, authenticated;
drop trigger if exists room_participants_reset_auction_readiness on public.room_participants;
create trigger room_participants_reset_auction_readiness
  after insert or delete on public.room_participants
  for each row
  execute function public._reset_auction_readiness_for_new_participant();

create or replace function public.get_auction_readiness(p_room_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if auth.uid() is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this room to view auction readiness';
  end if;

  select jsonb_build_object(
    'phase', coalesce(state.auction_phase, 'waiting'),
    'start_countdown_ends_at', state.ready_countdown_ends_at,
    'server_now', clock_timestamp(),
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', participant.user_id,
        'full_name', coalesce(profile.full_name, 'Player'),
        'avatar_url', profile.avatar_url,
        'is_ready', coalesce(readiness.is_ready, false)
      ) order by participant.joined_at, participant.user_id)
      from public.room_participants participant
      left join public.profiles profile on profile.id = participant.user_id
      left join public.auction_room_readiness readiness
        on readiness.room_id = participant.room_id
        and readiness.user_id = participant.user_id
      where participant.room_id = p_room_id
    ), '[]'::jsonb)
  )
  into result
  from public.auction_rooms room
  left join public.auction_state state on state.room_id = room.id
  where room.id = p_room_id;

  if result is null then raise exception 'Room not found'; end if;
  return result;
end;
$$;

revoke all on function public.get_auction_readiness(uuid) from public, anon;
grant execute on function public.get_auction_readiness(uuid) to authenticated;

create or replace function public.set_auction_ready(p_room_id uuid, p_is_ready boolean)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.auction_rooms%rowtype;
  state_row public.auction_state%rowtype;
  participant_count integer;
  ready_count integer;
  countdown_at timestamptz;
begin
  if auth.uid() is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this room before marking yourself ready';
  end if;

  select * into room_row
  from public.auction_rooms
  where id = p_room_id
  for update;
  if not found or room_row.status <> 'waiting' then
    raise exception 'This room is no longer waiting for players';
  end if;

  insert into public.auction_state(room_id, status, auction_phase)
  values (p_room_id, 'waiting', 'waiting')
  on conflict (room_id) do nothing;

  select * into state_row
  from public.auction_state
  where room_id = p_room_id
  for update;
  if state_row.auction_phase not in ('waiting', 'start_countdown') then
    raise exception 'Readiness is closed for this auction';
  end if;

  insert into public.auction_room_readiness(room_id, user_id, is_ready, updated_at)
  values (p_room_id, auth.uid(), p_is_ready, clock_timestamp())
  on conflict (room_id, user_id) do update
  set is_ready = excluded.is_ready,
      updated_at = excluded.updated_at;

  select count(*), count(*) filter (where coalesce(readiness.is_ready, false))
  into participant_count, ready_count
  from public.room_participants participant
  left join public.auction_room_readiness readiness
    on readiness.room_id = participant.room_id
    and readiness.user_id = participant.user_id
  where participant.room_id = p_room_id;

  if not p_is_ready or participant_count < 2 or ready_count <> participant_count then
    update public.auction_state
    set auction_phase = 'waiting',
        ready_countdown_ends_at = null,
        updated_at = clock_timestamp()
    where room_id = p_room_id;
    return null;
  end if;

  if (select count(*) from public.teams where room_id = p_room_id) < 2 then
    raise exception 'Create at least two teams before everyone can ready up';
  end if;
  if not exists (
    select 1 from public.auction_players
    where room_id = p_room_id and status = 'queued'
  ) then
    raise exception 'The host must add at least one player before everyone can ready up';
  end if;

  countdown_at := coalesce(state_row.ready_countdown_ends_at, clock_timestamp() + interval '30 seconds');
  update public.auction_state
  set auction_phase = 'start_countdown',
      ready_countdown_ends_at = countdown_at,
      updated_at = clock_timestamp()
  where room_id = p_room_id;
  return countdown_at;
end;
$$;

revoke all on function public.set_auction_ready(uuid, boolean) from public, anon;
grant execute on function public.set_auction_ready(uuid, boolean) to authenticated;

create or replace function public.begin_ready_auction(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.auction_rooms%rowtype;
  state_row public.auction_state%rowtype;
  first_lot public.auction_players%rowtype;
  participant_count integer;
  ready_count integer;
begin
  if auth.uid() is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this room before starting the auction';
  end if;

  select * into room_row from public.auction_rooms where id = p_room_id for update;
  if not found then raise exception 'Room not found'; end if;
  select * into state_row from public.auction_state where room_id = p_room_id for update;
  if not found or state_row.auction_phase <> 'start_countdown' then return false; end if;
  if state_row.ready_countdown_ends_at is null or state_row.ready_countdown_ends_at > clock_timestamp() then
    return false;
  end if;
  if room_row.status <> 'waiting' then return false; end if;

  select count(*), count(*) filter (where coalesce(readiness.is_ready, false))
  into participant_count, ready_count
  from public.room_participants participant
  left join public.auction_room_readiness readiness
    on readiness.room_id = participant.room_id
    and readiness.user_id = participant.user_id
  where participant.room_id = p_room_id;
  if participant_count < 2 or ready_count <> participant_count then
    update public.auction_state
    set auction_phase = 'waiting', ready_countdown_ends_at = null, updated_at = clock_timestamp()
    where room_id = p_room_id;
    return false;
  end if;

  if (select count(*) from public.teams where room_id = p_room_id) < 2 then
    raise exception 'Create at least two teams before starting';
  end if;

  select * into first_lot
  from public.auction_players
  where room_id = p_room_id and status = 'queued'
  order by random()
  limit 1
  for update;
  if not found then raise exception 'Add at least one player to the auction list before starting'; end if;

  update public.auction_rooms
  set status = 'live', countdown_seconds = 7, updated_at = clock_timestamp()
  where id = p_room_id;
  update public.auction_players set status = 'live'
  where id = first_lot.id and room_id = p_room_id;
  update public.auction_state
  set current_player_id = first_lot.id,
      current_bid = first_lot.base_price,
      highest_bid_team_id = null,
      countdown_ends_at = clock_timestamp() + interval '7 seconds',
      paused_remaining_seconds = null,
      ready_countdown_ends_at = null,
      unsold_window_ends_at = null,
      auction_phase = 'auction',
      status = 'live',
      updated_at = clock_timestamp()
  where room_id = p_room_id;
  return true;
end;
$$;

revoke all on function public.begin_ready_auction(uuid) from public, anon;
grant execute on function public.begin_ready_auction(uuid) to authenticated;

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
      countdown_ends_at = clock_timestamp() + interval '7 seconds',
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
        countdown_ends_at = clock_timestamp() + make_interval(secs => greatest(1, coalesce(paused_remaining_seconds, 7))),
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

create or replace function public.reauction_unsold_player(p_room_id uuid, p_auction_player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  state_row public.auction_state%rowtype;
  lot_row public.auction_players%rowtype;
begin
  if auth.uid() is null or not public.is_room_host(p_room_id) then
    raise exception 'Only the room host can bring back an unsold player';
  end if;
  select * into state_row from public.auction_state where room_id = p_room_id for update;
  if not found or state_row.status <> 'ready' or state_row.auction_phase <> 'unsold_window'
    or state_row.unsold_window_ends_at is null or state_row.unsold_window_ends_at <= clock_timestamp()
    or state_row.current_player_id is not null then
    raise exception 'Unsold players can only be brought back during the 30-second unsold window';
  end if;
  select * into lot_row from public.auction_players
  where id = p_auction_player_id and room_id = p_room_id and status = 'unsold' and not unsold_reauctioned
  for update;
  if not found then raise exception 'This player is not available for re-auction'; end if;

  update public.auction_players
  set status = 'queued', unsold_reauctioned = true, round_number = round_number + 1
  where id = lot_row.id;
  update public.auction_state
  set current_player_id = lot_row.id,
      current_bid = lot_row.base_price,
      highest_bid_team_id = null,
      updated_at = clock_timestamp()
  where room_id = p_room_id;
end;
$$;

revoke all on function public.control_auction(uuid, text) from public, anon;
revoke all on function public.reauction_unsold_player(uuid, uuid) from public, anon;
grant execute on function public.control_auction(uuid, text) to authenticated;
grant execute on function public.reauction_unsold_player(uuid, uuid) to authenticated;

revoke all on function public.start_auction(uuid) from public, anon, authenticated;
revoke all on function public.start_auction_countdown(uuid) from public, anon, authenticated;
