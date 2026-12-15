create or replace function public.can_access_auction_broadcast_topic(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  room_id_from_topic uuid;
begin
  if p_topic !~ '^bidarena-auction:[0-9a-fA-F-]{36}$' then
    return false;
  end if;

  begin
    room_id_from_topic := split_part(p_topic, ':', 2)::uuid;
  exception when invalid_text_representation then
    return false;
  end;

  return public.is_room_member(room_id_from_topic);
end;
$$;

revoke all on function public.can_access_auction_broadcast_topic(text) from public, anon;
grant execute on function public.can_access_auction_broadcast_topic(text) to authenticated;

drop policy if exists "Room participants can receive live auction updates" on realtime.messages;
create policy "Room participants can receive live auction updates"
on realtime.messages
for select to authenticated
using (public.can_access_auction_broadcast_topic(realtime.topic()));

create or replace function public.broadcast_auction_room_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_room_id uuid;
begin
  if tg_table_name = 'auction_rooms' then
    target_room_id := coalesce(new.id, old.id);
  else
    target_room_id := coalesce(new.room_id, old.room_id);
  end if;

  perform realtime.broadcast_changes(
    'bidarena-auction:' || target_room_id::text,
    'auction_change',
    tg_op,
    tg_table_name,
    tg_table_schema,
    new,
    old
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.broadcast_auction_room_change() from public, anon, authenticated;

drop trigger if exists auction_broadcast_state on public.auction_state;
create trigger auction_broadcast_state
after insert or update or delete on public.auction_state
for each row execute function public.broadcast_auction_room_change();

drop trigger if exists auction_broadcast_lots on public.auction_players;
create trigger auction_broadcast_lots
after insert or update or delete on public.auction_players
for each row execute function public.broadcast_auction_room_change();

drop trigger if exists auction_broadcast_bids on public.bids;
create trigger auction_broadcast_bids
after insert or update or delete on public.bids
for each row execute function public.broadcast_auction_room_change();

drop trigger if exists auction_broadcast_budgets on public.auction_team_budgets;
create trigger auction_broadcast_budgets
after insert or update or delete on public.auction_team_budgets
for each row execute function public.broadcast_auction_room_change();

drop trigger if exists auction_broadcast_purchases on public.team_purchases;
create trigger auction_broadcast_purchases
after insert or update or delete on public.team_purchases
for each row execute function public.broadcast_auction_room_change();

drop trigger if exists auction_broadcast_teams on public.teams;
create trigger auction_broadcast_teams
after insert or update or delete on public.teams
for each row execute function public.broadcast_auction_room_change();

drop trigger if exists auction_broadcast_participants on public.room_participants;
create trigger auction_broadcast_participants
after insert or delete on public.room_participants
for each row execute function public.broadcast_auction_room_change();

drop trigger if exists auction_broadcast_rooms on public.auction_rooms;
create trigger auction_broadcast_rooms
after insert or update or delete on public.auction_rooms
for each row execute function public.broadcast_auction_room_change();
