alter table public.auction_state
  add column if not exists playing_xi_unlocked boolean not null default false;

create or replace function public.unlock_room_playing_xi(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_room_host(p_room_id) then
    raise exception 'Only the room host can open Playing XI selection';
  end if;

  perform public.expire_room_trade_proposals(p_room_id, false);

  if not public.trading_auction_is_complete(p_room_id) then
    raise exception 'Complete the auction before opening Playing XI selection';
  end if;
  if exists (
    select 1 from public.trading_windows
    where room_id = p_room_id and status = 'open'
  ) then
    raise exception 'Pause trading before opening Playing XI selection';
  end if;
  if exists (
    select 1 from public.trade_proposals
    where room_id = p_room_id and status = 'pending'
  ) then
    raise exception 'Resolve pending trade offers before opening Playing XI selection';
  end if;

  update public.auction_state
  set playing_xi_unlocked = true,
      updated_at = clock_timestamp()
  where room_id = p_room_id and status = 'completed';

  if not found then
    raise exception 'The auction is not complete';
  end if;
end;
$$;

revoke all on function public.unlock_room_playing_xi(uuid) from public, anon;
grant execute on function public.unlock_room_playing_xi(uuid) to authenticated;

alter function public.manage_trading_window(uuid, text, integer)
  rename to manage_trading_window_before_playing_xi;

revoke all on function public.manage_trading_window_before_playing_xi(uuid, text, integer)
  from public, anon, authenticated;

create function public.manage_trading_window(
  p_room_id uuid,
  p_action text,
  p_duration_minutes integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_action = 'open' and exists (
    select 1 from public.auction_state
    where room_id = p_room_id and playing_xi_unlocked
  ) then
    raise exception 'Trading cannot be resumed after the host opens Playing XI selection';
  end if;

  return public.manage_trading_window_before_playing_xi(
    p_room_id,
    p_action,
    p_duration_minutes
  );
end;
$$;

revoke all on function public.manage_trading_window(uuid, text, integer) from public, anon;
grant execute on function public.manage_trading_window(uuid, text, integer) to authenticated;

alter function public.save_playing_xi(uuid, uuid, uuid[], uuid, uuid, uuid, boolean)
  rename to save_playing_xi_before_host_unlock;

revoke all on function public.save_playing_xi_before_host_unlock(uuid, uuid, uuid[], uuid, uuid, uuid, boolean)
  from public, anon, authenticated;

create function public.save_playing_xi(
  p_room_id uuid,
  p_team_id uuid,
  p_player_ids uuid[],
  p_captain_id uuid,
  p_vice_captain_id uuid,
  p_wicketkeeper_id uuid,
  p_submit boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.auction_state
    where room_id = p_room_id and playing_xi_unlocked
  ) then
    raise exception 'The host has not opened Playing XI selection yet';
  end if;

  return public.save_playing_xi_before_host_unlock(
    p_room_id,
    p_team_id,
    p_player_ids,
    p_captain_id,
    p_vice_captain_id,
    p_wicketkeeper_id,
    p_submit
  );
end;
$$;

revoke all on function public.save_playing_xi(uuid, uuid, uuid[], uuid, uuid, uuid, boolean)
  from public, anon;
grant execute on function public.save_playing_xi(uuid, uuid, uuid[], uuid, uuid, uuid, boolean)
  to authenticated;

notify pgrst, 'reload schema';
