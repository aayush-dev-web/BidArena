create or replace function public.admin_user_options()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('id', profile.id, 'full_name', profile.full_name, 'email', profile.email)
      order by profile.created_at desc
    ),
    '[]'::jsonb
  )
  into result
  from public.profiles profile;
  return result;
end;
$$;

revoke all on function public.admin_user_options() from public, anon;
grant execute on function public.admin_user_options() to authenticated;

create or replace function public.admin_assign_auction_host(
  p_room_id uuid,
  p_host_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.auction_rooms%rowtype;
  previous_host_id uuid;
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;

  select * into room_row
  from public.auction_rooms
  where id = p_room_id
  for update;
  if not found then
    raise exception 'Auction room not found';
  end if;
  if p_host_id is null or not exists (
    select 1 from public.profiles where id = p_host_id
  ) then
    raise exception 'Select an existing user as the auction host';
  end if;

  previous_host_id := room_row.host_id;

  insert into public.room_participants(room_id, user_id, is_spectator)
  values (room_row.id, p_host_id, room_row.status <> 'waiting')
  on conflict (room_id, user_id) do nothing;

  update public.auction_rooms
  set host_id = p_host_id,
      updated_at = clock_timestamp()
  where id = room_row.id;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    'auction_host_assigned',
    'auction_room',
    room_row.id,
    jsonb_build_object(
      'room_name', room_row.room_name,
      'previous_host_id', previous_host_id,
      'new_host_id', p_host_id
    )
  );
end;
$$;

revoke all on function public.admin_assign_auction_host(uuid, uuid) from public, anon;
grant execute on function public.admin_assign_auction_host(uuid, uuid) to authenticated;
