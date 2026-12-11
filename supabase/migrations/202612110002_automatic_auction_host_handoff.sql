alter table public.room_participants
  add column if not exists last_seen_at timestamptz;

create index if not exists room_participants_active_room_idx
  on public.room_participants(room_id, last_seen_at desc);

create or replace function public.maintain_auction_host(p_room_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  room_row public.auction_rooms%rowtype;
  next_host_id uuid;
begin
  if current_user_id is null then
    raise exception 'Sign in to maintain room presence';
  end if;

  select * into room_row
  from public.auction_rooms
  where id = p_room_id
  for update;
  if not found then
    raise exception 'Room not found';
  end if;

  if room_row.status = 'completed' then
    return room_row.host_id;
  end if;

  update public.room_participants
  set last_seen_at = clock_timestamp()
  where room_id = p_room_id
    and user_id = current_user_id;
  if not found then
    raise exception 'Join this room before maintaining host presence';
  end if;

  if exists (
    select 1
    from public.room_participants participant
    where participant.room_id = p_room_id
      and participant.user_id = room_row.host_id
      and participant.last_seen_at >= clock_timestamp() - interval '45 seconds'
  ) then
    return room_row.host_id;
  end if;

  select participant.user_id into next_host_id
  from public.room_participants participant
  where participant.room_id = p_room_id
    and participant.user_id <> room_row.host_id
    and participant.last_seen_at >= clock_timestamp() - interval '45 seconds'
  order by participant.joined_at, participant.user_id
  limit 1;

  if next_host_id is null then
    return room_row.host_id;
  end if;

  update public.auction_rooms
  set host_id = next_host_id,
      updated_at = now()
  where id = p_room_id;

  return next_host_id;
end;
$$;

revoke all on function public.maintain_auction_host(uuid) from public, anon;
grant execute on function public.maintain_auction_host(uuid) to authenticated;
