create or replace function public.add_auction_player(
  p_room_id uuid,
  p_player_id uuid,
  p_base_price bigint,
  p_auction_order integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.auction_rooms%rowtype;
  existing_lot public.auction_players%rowtype;
  next_order integer;
  lot_id uuid;
begin
  if auth.uid() is null or not public.is_room_host(p_room_id) then
    raise exception 'Only this room host can manage the auction list';
  end if;

  select * into room_row
  from public.auction_rooms
  where id = p_room_id
  for update;
  if not found or room_row.status <> 'waiting' then
    raise exception 'The auction list is locked after the auction starts';
  end if;
  if p_base_price is null or p_base_price <= 0 or p_base_price > room_row.team_purse then
    raise exception 'Base price must be positive and no greater than the team purse';
  end if;
  if p_auction_order is not null and p_auction_order < 1 then
    raise exception 'Auction order must be at least one';
  end if;

  select * into existing_lot
  from public.auction_players
  where room_id = p_room_id
    and player_id = p_player_id
  for update;

  if found then
    if existing_lot.status = 'removed' then
      update public.auction_players
      set base_price = p_base_price,
          auction_order = coalesce(p_auction_order, existing_lot.auction_order),
          status = 'queued',
          sold_team_id = null,
          sold_price = null
      where id = existing_lot.id;
    end if;
    return existing_lot.id;
  end if;

  select coalesce(max(auction_order), 0) + 1
  into next_order
  from public.auction_players
  where room_id = p_room_id;

  insert into public.auction_players(room_id, player_id, base_price, auction_order)
  values(p_room_id, p_player_id, p_base_price, coalesce(p_auction_order, next_order))
  on conflict (room_id, player_id) do update
  set base_price = case
        when public.auction_players.status = 'removed' then excluded.base_price
        else public.auction_players.base_price
      end,
      auction_order = case
        when public.auction_players.status = 'removed'
          then coalesce(p_auction_order, public.auction_players.auction_order)
        else public.auction_players.auction_order
      end,
      status = case
        when public.auction_players.status = 'removed' then 'queued'
        else public.auction_players.status
      end,
      sold_team_id = case
        when public.auction_players.status = 'removed' then null
        else public.auction_players.sold_team_id
      end,
      sold_price = case
        when public.auction_players.status = 'removed' then null
        else public.auction_players.sold_price
      end
  returning id into lot_id;

  return lot_id;
end;
$$;

revoke all on function public.add_auction_player(uuid, uuid, bigint, integer) from public, anon;
grant execute on function public.add_auction_player(uuid, uuid, bigint, integer) to authenticated;
