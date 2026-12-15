alter table public.auction_players
  add column if not exists reauction_original_base_price bigint;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'auction_players_reauction_original_base_price_check'
      and conrelid = 'public.auction_players'::regclass
  ) then
    alter table public.auction_players
      add constraint auction_players_reauction_original_base_price_check
      check (reauction_original_base_price is null or reauction_original_base_price > 0);
  end if;
end;
$$;

update public.auction_players
set reauction_original_base_price = base_price * 2
where reauction_discount_percent > 0
  and reauction_original_base_price is null;

notify pgrst, 'reload schema';
