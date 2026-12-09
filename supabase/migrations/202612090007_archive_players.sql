alter table public.players
  add column if not exists is_active boolean not null default true;

create index if not exists players_active_name_idx
  on public.players(name)
  where is_active;

create or replace function public.admin_delete_player(p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  player_name text;
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;

  select name into player_name
  from public.players
  where id = p_player_id and is_active
  for update;
  if not found then raise exception 'Active player not found'; end if;

  update public.players set is_active = false, updated_at = statement_timestamp()
  where id = p_player_id;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'player_archived', 'player', p_player_id, jsonb_build_object('name', player_name));
end;
$$;

create or replace function public.admin_restore_player(p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  player_name text;
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;

  update public.players
  set is_active = true, updated_at = statement_timestamp()
  where id = p_player_id and not is_active
  returning name into player_name;
  if not found then raise exception 'Archived player not found'; end if;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'player_restored', 'player', p_player_id, jsonb_build_object('name', player_name));
end;
$$;

create or replace function public.admin_players_data(
  p_search text default '',
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
  total_count bigint;
  search_term text := '%' || lower(trim(coalesce(p_search, ''))) || '%';
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;

  if p_limit is null or p_limit < 1 or p_limit > 100 or p_offset is null or p_offset < 0 then
    raise exception 'Invalid player page';
  end if;

  select count(*) into total_count
  from public.players player
  where p_search is null or trim(p_search) = ''
    or lower(player.name) like search_term
    or lower(coalesce(player.country, '')) like search_term
    or lower(coalesce(player.batting_hand, '')) like search_term
    or lower(coalesce(player.bowling_style, '')) like search_term
    or lower(player.role) like search_term
    or lower(coalesce(player.speciality, '')) like search_term;

  select coalesce(jsonb_agg(to_jsonb(row_data) order by row_data.name), '[]'::jsonb)
  into result
  from (
    select player.id, player.name, player.country, player.age, player.batting_hand,
      player.bowling_style, player.role, player.speciality, player.base_price,
      player.photo_url, player.created_at, player.is_active,
      (select count(*) from public.player_format_stats stats where stats.player_id = player.id) as formats_count
    from public.players player
    where p_search is null or trim(p_search) = ''
      or lower(player.name) like search_term
      or lower(coalesce(player.country, '')) like search_term
      or lower(coalesce(player.batting_hand, '')) like search_term
      or lower(coalesce(player.bowling_style, '')) like search_term
      or lower(player.role) like search_term
      or lower(coalesce(player.speciality, '')) like search_term
    order by player.name
    limit p_limit
    offset p_offset
  ) row_data;

  return jsonb_build_object('items', coalesce(result, '[]'::jsonb), 'total', total_count);
end;
$$;

create or replace function public.ensure_active_auction_player()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.players
    where id = new.player_id and is_active
  ) then
    raise exception 'This player is archived and cannot be added to an auction';
  end if;
  return new;
end;
$$;

drop trigger if exists auction_players_require_active_catalog_player on public.auction_players;
create trigger auction_players_require_active_catalog_player
before insert or update of player_id on public.auction_players
for each row execute function public.ensure_active_auction_player();

create or replace function public.get_popular_auction_players(p_limit integer default 12)
returns table (
  player_id uuid,
  name text,
  country text,
  role text,
  photo_url text,
  base_price bigint,
  auction_count bigint,
  sold_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to get player recommendations';
  end if;

  return query
    select player.id, player.name, player.country, player.role, player.photo_url, player.base_price,
      count(distinct lot.room_id) as auction_count,
      count(distinct purchase.room_id) as sold_count
    from public.players player
    join public.auction_players lot on lot.player_id = player.id and lot.status <> 'removed'
    join public.auction_rooms room on room.id = lot.room_id and room.status = 'completed'
    left join public.team_purchases purchase
      on purchase.player_id = player.id and purchase.room_id = room.id
    where player.is_active
    group by player.id
    order by count(distinct lot.room_id) desc, count(distinct purchase.room_id) desc, player.name
    limit greatest(1, least(coalesce(p_limit, 12), 20));
end;
$$;

revoke all on function public.admin_delete_player(uuid) from public, anon;
revoke all on function public.admin_restore_player(uuid) from public, anon;
revoke all on function public.admin_players_data(text, integer, integer) from public, anon;
revoke all on function public.ensure_active_auction_player() from public, anon, authenticated;
revoke all on function public.get_popular_auction_players(integer) from public, anon;
grant execute on function public.admin_delete_player(uuid) to authenticated;
grant execute on function public.admin_restore_player(uuid) to authenticated;
grant execute on function public.admin_players_data(text, integer, integer) to authenticated;
grant execute on function public.get_popular_auction_players(integer) to authenticated;
