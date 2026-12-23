update public.auction_players
set reauction_excluded_team_id = sold_team_id
where reauction_discount_percent > 0
  and reauction_excluded_team_id is null
  and sold_team_id is not null;

create or replace function public._start_minimum_squad_reauction(p_room_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  returned_lot_ids uuid[];
begin
  select array_agg(ap.id order by ap.auction_order, ap.id)
  into returned_lot_ids
  from public.auction_players ap
  join public.team_purchases purchase
    on purchase.room_id = ap.room_id
    and purchase.auction_player_id = ap.id
  where ap.room_id = p_room_id
    and ap.status = 'sold'
    and ap.reauction_discount_percent = 0
    and purchase.team_id in (
      select team.id
      from public.teams team
      left join public.team_purchases team_purchase
        on team_purchase.room_id = p_room_id
        and team_purchase.team_id = team.id
      where team.room_id = p_room_id
      group by team.id
      having count(team_purchase.id) < 11
    );

  update public.auction_state
  set minimum_squad_reauction_started = true,
      current_player_id = null,
      current_bid = 0,
      highest_bid_team_id = null,
      countdown_ends_at = null,
      paused_remaining_seconds = null,
      status = 'ready',
      updated_at = now()
  where room_id = p_room_id;

  if coalesce(cardinality(returned_lot_ids), 0) = 0 then
    return false;
  end if;

  update public.auction_team_budgets budget
  set spent = budget.spent - returned.total_price,
      updated_at = now()
  from (
    select purchase.team_id, sum(purchase.purchase_price)::bigint as total_price
    from public.team_purchases purchase
    where purchase.room_id = p_room_id
      and purchase.auction_player_id = any(returned_lot_ids)
    group by purchase.team_id
  ) returned
  where budget.room_id = p_room_id
    and budget.team_id = returned.team_id;

  update public.auction_players ap
  set reauction_excluded_team_id = coalesce(
        (
          select purchase.team_id
          from public.team_purchases purchase
          where purchase.room_id = p_room_id
            and purchase.auction_player_id = ap.id
        ),
        ap.sold_team_id
      )
  where ap.room_id = p_room_id
    and ap.id = any(returned_lot_ids);

  delete from public.team_purchases
  where room_id = p_room_id
    and auction_player_id = any(returned_lot_ids);

  update public.auction_players
  set status = 'queued',
      reauction_original_base_price = base_price,
      base_price = greatest(1, (base_price + 1) / 2),
      sold_team_id = null,
      sold_price = null,
      round_number = round_number + 1,
      reauction_discount_percent = 50
  where room_id = p_room_id
    and id = any(returned_lot_ids);

  return true;
end;
$$;

revoke all on function public._start_minimum_squad_reauction(uuid) from public, anon, authenticated;

notify pgrst, 'reload schema';
