alter table public.players
  add column if not exists auction_category text
  check (auction_category is null or auction_category in ('A+', 'A', 'B', 'C'));

update public.players
set role = 'Wicketkeeper-batter',
    updated_at = statement_timestamp()
where lower(trim(name)) in (
  'adam gilchrist',
  'ben duckett',
  'dinesh karthik',
  'ishan kishan',
  'robin uthappa',
  'sanju samson',
  'tom banton',
  'wriddhiman saha'
)
and role in ('Batter', 'Batsman');

create or replace function public.import_player_catalog(p_room_id uuid, p_players jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  player_id uuid;
  imported integer := 0;
  format_name text;
begin
  if auth.uid() is null or not public.is_room_host(p_room_id) then
    raise exception 'Only this room host can import players';
  end if;
  if not exists(select 1 from public.auction_rooms where id = p_room_id and status = 'waiting') then
    raise exception 'Players can only be imported before the auction starts';
  end if;
  if coalesce(jsonb_typeof(p_players), '') <> 'array' then
    raise exception 'Player import must be a JSON array';
  end if;
  if jsonb_array_length(p_players) < 1 or jsonb_array_length(p_players) > 250 then
    raise exception 'Import between 1 and 250 players per request';
  end if;

  for item in select value from jsonb_array_elements(p_players)
  loop
    if nullif(trim(item->>'external_id'), '') is null or nullif(trim(item->>'name'), '') is null then
      raise exception 'Every imported player needs an external id and name';
    end if;
    insert into public.players(
      external_id, name, photo_search_name, photo_url, country, age, batting_hand,
      bowling_style, role, speciality, auction_category, base_price
    )
    values(
      trim(item->>'external_id'), trim(item->>'name'), nullif(item->>'photo_search_name', ''),
      nullif(item->>'photo_url', ''), nullif(item->>'country', ''),
      nullif(item->>'age', '')::smallint, nullif(item->>'batting_hand', ''),
      nullif(item->>'bowling_style', ''), coalesce(nullif(item->>'role', ''), 'Batter'),
      nullif(item->>'speciality', ''),
      case when item->>'auction_category' in ('A+', 'A', 'B', 'C') then item->>'auction_category' end,
      coalesce(nullif(item->>'base_price', '')::bigint, 500000)
    )
    on conflict(external_id) do update set
      name = excluded.name,
      photo_search_name = coalesce(excluded.photo_search_name, public.players.photo_search_name),
      photo_url = coalesce(excluded.photo_url, public.players.photo_url),
      country = excluded.country,
      age = coalesce(excluded.age, public.players.age),
      batting_hand = excluded.batting_hand,
      bowling_style = excluded.bowling_style,
      role = excluded.role,
      speciality = excluded.speciality,
      auction_category = coalesce(excluded.auction_category, public.players.auction_category),
      base_price = excluded.base_price,
      updated_at = now()
    returning id into player_id;

    if jsonb_typeof(item->'stats') = 'object' then
      for format_name in select jsonb_object_keys(item->'stats')
      loop
        perform public._upsert_player_format_stats(player_id, format_name, item->'stats'->format_name);
      end loop;
    end if;
    imported := imported + 1;
  end loop;
  return imported;
end;
$$;

revoke all on function public.import_player_catalog(uuid, jsonb) from public, anon;
grant execute on function public.import_player_catalog(uuid, jsonb) to authenticated;
