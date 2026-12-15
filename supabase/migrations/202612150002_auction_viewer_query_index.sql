create index if not exists team_purchases_room_purchased_at_idx
  on public.team_purchases(room_id, purchased_at desc);
