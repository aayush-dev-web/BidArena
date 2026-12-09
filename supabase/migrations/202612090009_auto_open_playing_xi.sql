alter function public.save_playing_xi(uuid, uuid, uuid[], uuid, uuid, uuid, boolean)
  rename to save_playing_xi_with_submission_gate;

revoke all on function public.save_playing_xi_with_submission_gate(uuid, uuid, uuid[], uuid, uuid, uuid, boolean)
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
declare
  room_row public.auction_rooms%rowtype;
  submission_id uuid;
begin
  if p_submit then
    if auth.uid() is null or not public.is_room_member(p_room_id) then
      raise exception 'Join this room before submitting a Playing XI';
    end if;
    perform public.expire_room_trade_proposals(p_room_id, false);

    select * into room_row from public.auction_rooms where id = p_room_id;
    if not found or not public.trading_auction_is_complete(p_room_id) then
      raise exception 'Complete the auction before submitting a Playing XI';
    end if;
    if exists (
      select 1 from public.trading_windows
      where room_id = p_room_id and status = 'open'
    ) then
      raise exception 'Ask the host to close the trading window before submitting your Playing XI';
    end if;
    if room_row.trading_enabled and not exists (
      select 1 from public.trading_windows
      where room_id = p_room_id and status = 'closed'
    ) then
      raise exception 'Trading must be completed and closed before submitting your Playing XI';
    end if;
    if exists (
      select 1 from public.trade_proposals
      where room_id = p_room_id and status = 'pending'
    ) then
      raise exception 'Resolve pending trade offers before submitting your Playing XI';
    end if;

    update public.playing_xi_settings
    set status = 'open', updated_at = clock_timestamp()
    where room_id = p_room_id;
  end if;

  submission_id := public.save_playing_xi_with_submission_gate(
    p_room_id,
    p_team_id,
    p_player_ids,
    p_captain_id,
    p_vice_captain_id,
    p_wicketkeeper_id,
    p_submit
  );
  return submission_id;
end;
$$;

revoke all on function public.save_playing_xi(uuid, uuid, uuid[], uuid, uuid, uuid, boolean)
  from public, anon;
grant execute on function public.save_playing_xi(uuid, uuid, uuid[], uuid, uuid, uuid, boolean)
  to authenticated;
