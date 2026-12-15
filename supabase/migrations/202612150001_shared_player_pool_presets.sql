create table public.player_presets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 60),
  created_by uuid references public.profiles(id) on delete set null,
  is_official boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.player_preset_entries (
  preset_id uuid not null references public.player_presets(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  base_price bigint not null check (base_price > 0),
  preset_order integer not null check (preset_order > 0),
  primary key (preset_id, player_id),
  unique (preset_id, preset_order)
);

create index player_presets_created_idx on public.player_presets(created_at desc);
create unique index player_presets_official_name_idx
  on public.player_presets(name)
  where is_official;
alter table public.player_presets enable row level security;
alter table public.player_preset_entries enable row level security;
revoke all on public.player_presets, public.player_preset_entries from public, anon, authenticated;

create or replace function public._ensure_official_player_preset()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  starter_preset_id uuid;
begin
  if exists (select 1 from public.players where is_active) then
    insert into public.player_presets(name, created_by, is_official)
    values('BidArena Starter Pool', null, true)
    on conflict (name) where is_official do nothing
    returning id into starter_preset_id;

    if starter_preset_id is not null then
      insert into public.player_preset_entries(preset_id, player_id, base_price, preset_order)
      select starter_preset_id, catalog.id, catalog.base_price,
        row_number() over (order by catalog.name, catalog.id)::integer
      from (
        select id, name, base_price
        from public.players
        where is_active
        order by name, id
        limit 500
      ) catalog;
    end if;
  end if;
end;
$$;
revoke all on function public._ensure_official_player_preset() from public, anon, authenticated;

create or replace function public.get_player_presets()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in to browse player presets';
  end if;

  perform public._ensure_official_player_preset();

  select coalesce(jsonb_agg(to_jsonb(preset_row) order by preset_row.created_at desc), '[]'::jsonb)
  into result
  from (
    select preset.id, preset.name, preset.created_by, preset.created_at,
      preset.is_official,
      case when preset.is_official then 'BidArena' else coalesce(nullif(profile.full_name, ''), nullif(profile.username, ''), 'Former user') end as creator_name,
      (select count(*) from public.player_preset_entries entry where entry.preset_id = preset.id) as player_count
    from public.player_presets preset
    left join public.profiles profile on profile.id = preset.created_by
    order by preset.created_at desc
    limit 100
  ) preset_row;

  return result;
end;
$$;

create or replace function public.create_player_preset(p_room_id uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  preset_id uuid;
  room_row public.auction_rooms%rowtype;
  cleaned_name text := trim(coalesce(p_name, ''));
  entry_count integer;
begin
  if auth.uid() is null or not public.is_room_host(p_room_id) then
    raise exception 'Only this room host can save a player preset';
  end if;

  select * into room_row
  from public.auction_rooms
  where id = p_room_id
  for update;
  if not found or room_row.status <> 'waiting' then
    raise exception 'Player presets can only be saved before the auction starts';
  end if;
  if char_length(cleaned_name) not between 1 and 60 then
    raise exception 'Preset name must be between 1 and 60 characters';
  end if;

  insert into public.player_presets(name, created_by)
  values(cleaned_name, auth.uid())
  returning id into preset_id;

  insert into public.player_preset_entries(preset_id, player_id, base_price, preset_order)
  select preset_id, lot.player_id, lot.base_price, row_number() over (order by lot.auction_order, lot.id)::integer
  from public.auction_players lot
  where lot.room_id = p_room_id and lot.status = 'queued';
  get diagnostics entry_count = row_count;

  if entry_count = 0 then
    raise exception 'Add at least one player to this pool before saving a preset';
  end if;
  if entry_count > 500 then
    raise exception 'A preset cannot contain more than 500 players';
  end if;
  return preset_id;
end;
$$;

create or replace function public.apply_player_preset(p_room_id uuid, p_preset_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.auction_rooms%rowtype;
  next_order integer;
  applied_count integer;
begin
  if auth.uid() is null or not public.is_room_host(p_room_id) then
    raise exception 'Only this room host can apply a player preset';
  end if;

  select * into room_row
  from public.auction_rooms
  where id = p_room_id
  for update;
  if not found or room_row.status <> 'waiting' then
    raise exception 'Player presets can only be applied before the auction starts';
  end if;
  if not exists (select 1 from public.player_presets where id = p_preset_id) then
    raise exception 'Player preset not found';
  end if;
  if not exists (select 1 from public.player_preset_entries where preset_id = p_preset_id) then
    raise exception 'This player preset is empty';
  end if;
  if exists (
    select 1 from public.player_preset_entries
    where preset_id = p_preset_id and base_price > room_row.team_purse
  ) then
    raise exception 'This preset has a base price higher than the room purse';
  end if;

  select coalesce(max(auction_order), 0) + 1
  into next_order
  from public.auction_players
  where room_id = p_room_id;

  insert into public.auction_players(room_id, player_id, base_price, auction_order)
  select p_room_id, entry.player_id, entry.base_price,
    next_order + row_number() over (order by entry.preset_order, entry.player_id)::integer - 1
  from public.player_preset_entries entry
  where entry.preset_id = p_preset_id
  on conflict (room_id, player_id) do update
  set base_price = excluded.base_price,
      auction_order = excluded.auction_order,
      status = 'queued',
      sold_team_id = null,
      sold_price = null
  where public.auction_players.status = 'removed';

  get diagnostics applied_count = row_count;
  return applied_count;
end;
$$;

revoke all on function public.get_player_presets() from public, anon;
revoke all on function public.create_player_preset(uuid, text) from public, anon;
revoke all on function public.apply_player_preset(uuid, uuid) from public, anon;
grant execute on function public.get_player_presets() to authenticated;
grant execute on function public.create_player_preset(uuid, text) to authenticated;
grant execute on function public.apply_player_preset(uuid, uuid) to authenticated;
