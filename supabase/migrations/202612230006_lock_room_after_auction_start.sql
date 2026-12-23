create or replace function public.join_auction_room(p_room_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.auction_rooms%rowtype;
  state_row public.auction_state%rowtype;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Sign in to join a room';
  end if;

  select * into target
  from public.auction_rooms
  where room_code = upper(trim(p_room_code))
  for update;
  if not found then
    raise exception 'No room found with that code';
  end if;

  if exists (
    select 1 from public.room_participants
    where room_id = target.id and user_id = current_user_id
  ) then
    return target.id;
  end if;

  select * into state_row
  from public.auction_state
  where room_id = target.id
  for update;

  if target.status <> 'waiting'
    or (found and (
      state_row.status <> 'waiting'
      or state_row.auction_phase not in ('waiting', 'start_countdown')
    )) then
    raise exception 'This auction has already started and is no longer accepting participants';
  end if;

  if (
    select count(*) from public.room_participants
    where room_id = target.id
  ) >= target.max_teams then
    raise exception 'This room has reached its participant capacity';
  end if;

  insert into public.room_participants(room_id, user_id, is_spectator)
  values (target.id, current_user_id, false);
  return target.id;
end;
$$;

revoke all on function public.join_auction_room(text) from public, anon;
grant execute on function public.join_auction_room(text) to authenticated;

drop policy if exists "Participants can create one team in a waiting room" on public.teams;
create policy "Participants can create one team in a waiting room" on public.teams
for insert to authenticated
with check (
  owner_id = auth.uid()
  and public.is_room_member(room_id)
  and exists (
    select 1 from public.auction_rooms room
    where room.id = room_id and room.status = 'waiting'
  )
  and not exists (
    select 1 from public.auction_state state
    where state.room_id = teams.room_id
      and (
        state.status <> 'waiting'
        or state.auction_phase not in ('waiting', 'start_countdown')
      )
  )
);

drop policy if exists "Owners can edit their own team while waiting" on public.teams;
create policy "Owners can edit their own team while waiting" on public.teams
for update to authenticated
using (
  owner_id = auth.uid()
  and public.is_room_member(room_id)
  and exists (
    select 1 from public.auction_rooms room
    where room.id = room_id and room.status = 'waiting'
  )
  and not exists (
    select 1 from public.auction_state state
    where state.room_id = teams.room_id
      and (
        state.status <> 'waiting'
        or state.auction_phase not in ('waiting', 'start_countdown')
      )
  )
)
with check (
  owner_id = auth.uid()
  and public.is_room_member(room_id)
  and exists (
    select 1 from public.auction_rooms room
    where room.id = room_id and room.status = 'waiting'
  )
  and not exists (
    select 1 from public.auction_state state
    where state.room_id = teams.room_id
      and (
        state.status <> 'waiting'
        or state.auction_phase not in ('waiting', 'start_countdown')
      )
  )
);

drop policy if exists "Owners can delete their own team while waiting" on public.teams;
create policy "Owners can delete their own team while waiting" on public.teams
for delete to authenticated
using (
  owner_id = auth.uid()
  and public.is_room_member(room_id)
  and exists (
    select 1 from public.auction_rooms room
    where room.id = room_id and room.status = 'waiting'
  )
  and not exists (
    select 1 from public.auction_state state
    where state.room_id = teams.room_id
      and (
        state.status <> 'waiting'
        or state.auction_phase not in ('waiting', 'start_countdown')
      )
  )
);

create or replace function public.prevent_team_changes_after_auction_start()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room_id uuid;
  room_status public.auction_rooms.status%type;
  state_row public.auction_state%rowtype;
begin
  target_room_id := case when tg_op = 'DELETE' then old.room_id else new.room_id end;

  select status into room_status
  from public.auction_rooms
  where id = target_room_id
  for update;

  if not found or room_status <> 'waiting' then
    raise exception 'Teams cannot be changed after the auction has started';
  end if;

  select * into state_row
  from public.auction_state
  where room_id = target_room_id
  for update;

  if found and (
    state_row.status <> 'waiting'
    or state_row.auction_phase not in ('waiting', 'start_countdown')
  ) then
    raise exception 'Teams cannot be changed after the auction has started';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.prevent_team_changes_after_auction_start() from public, anon, authenticated;
drop trigger if exists teams_started_auction_guard on public.teams;
create trigger teams_started_auction_guard
before insert or update or delete on public.teams
for each row
execute function public.prevent_team_changes_after_auction_start();

create or replace function public.prevent_late_auction_readiness()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  state_row public.auction_state%rowtype;
  room_status public.auction_rooms.status%type;
begin
  if not new.is_ready then
    return new;
  end if;

  select status into room_status
  from public.auction_rooms
  where id = new.room_id;

  select * into state_row
  from public.auction_state
  where room_id = new.room_id;

  if room_status <> 'waiting'
    or (found and (
      state_row.status <> 'waiting'
      or state_row.auction_phase not in ('waiting', 'start_countdown')
    )) then
    raise exception 'Readiness is closed because this auction has already started';
  end if;

  return new;
end;
$$;

revoke all on function public.prevent_late_auction_readiness() from public, anon, authenticated;
drop trigger if exists auction_readiness_started_guard on public.auction_room_readiness;
create trigger auction_readiness_started_guard
before insert or update of is_ready on public.auction_room_readiness
for each row
execute function public.prevent_late_auction_readiness();

update public.auction_rooms room
set status = case
  when state.status = 'completed' then 'completed'
  when state.status in ('live', 'paused') then 'live'
  else room.status
end,
updated_at = clock_timestamp()
from public.auction_state state
where state.room_id = room.id
  and (
    (state.status = 'completed' and room.status <> 'completed')
    or (state.status in ('live', 'paused') and room.status = 'waiting')
  );
