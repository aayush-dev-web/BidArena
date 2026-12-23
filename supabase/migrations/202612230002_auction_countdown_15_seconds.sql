alter table public.auction_rooms
  alter column countdown_seconds set default 15;

update public.auction_rooms
set countdown_seconds = 15
where countdown_seconds = 7;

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
  set status = 'live', updated_at = clock_timestamp()
  where id = p_room_id;
  update public.auction_players set status = 'live'
  where id = first_lot.id and room_id = p_room_id;
  update public.auction_state
  set current_player_id = first_lot.id,
      current_bid = first_lot.base_price,
      highest_bid_team_id = null,
      countdown_ends_at = clock_timestamp() + make_interval(secs => room_row.countdown_seconds),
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
