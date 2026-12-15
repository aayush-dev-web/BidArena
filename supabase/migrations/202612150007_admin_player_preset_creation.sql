create or replace function public.admin_player_preset_catalog(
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
  safe_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  safe_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if auth.uid() is null or not public.is_bidarena_admin() then
    raise exception 'Only administrators can manage player presets';
  end if;

  select count(*) into total_count
  from public.players player
  where player.is_active
    and (
      trim(coalesce(p_search, '')) = ''
      or lower(player.name) like search_term
      or lower(coalesce(player.country, '')) like search_term
      or lower(player.role) like search_term
    );

  select coalesce(jsonb_agg(to_jsonb(row_data) order by row_data.name, row_data.id), '[]'::jsonb)
  into result
  from (
    select player.id, player.name, player.country, player.role, player.base_price
    from public.players player
    where player.is_active
      and (
        trim(coalesce(p_search, '')) = ''
        or lower(player.name) like search_term
        or lower(coalesce(player.country, '')) like search_term
        or lower(player.role) like search_term
      )
    order by player.name, player.id
    limit safe_limit
    offset safe_offset
  ) row_data;

  return jsonb_build_object('items', result, 'total', total_count);
end;
$$;

create or replace function public.admin_create_player_preset(p_name text, p_player_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  preset_id uuid;
  cleaned_name text := trim(coalesce(p_name, ''));
  requested_count integer := coalesce(cardinality(p_player_ids), 0);
  available_count integer;
begin
  if auth.uid() is null or not public.is_bidarena_admin() then
    raise exception 'Only administrators can create player presets';
  end if;
  if char_length(cleaned_name) not between 1 and 60 then
    raise exception 'Preset name must be between 1 and 60 characters';
  end if;
  if requested_count not between 1 and 500 then
    raise exception 'Select between 1 and 500 players for the preset';
  end if;
  if (select count(distinct requested.player_id) from unnest(p_player_ids) requested(player_id)) <> requested_count then
    raise exception 'A player cannot be selected more than once';
  end if;

  select count(*) into available_count
  from public.players player
  where player.is_active and player.id = any(p_player_ids);
  if available_count <> requested_count then
    raise exception 'One or more selected players are no longer active';
  end if;

  insert into public.player_presets(name, created_by, is_official)
  values(cleaned_name, auth.uid(), true)
  returning id into preset_id;

  insert into public.player_preset_entries(preset_id, player_id, base_price, preset_order)
  select preset_id, player.id, player.base_price, requested.preset_order::integer
  from unnest(p_player_ids) with ordinality requested(player_id, preset_order)
  join public.players player on player.id = requested.player_id
  where player.is_active;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    'player_preset_created',
    'player_preset',
    preset_id,
    jsonb_build_object('name', cleaned_name, 'player_count', requested_count)
  );

  return preset_id;
end;
$$;

revoke all on function public.admin_player_preset_catalog(text, integer, integer) from public, anon;
revoke all on function public.admin_create_player_preset(text, uuid[]) from public, anon;
grant execute on function public.admin_player_preset_catalog(text, integer, integer) to authenticated;
grant execute on function public.admin_create_player_preset(text, uuid[]) to authenticated;
