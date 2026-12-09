create or replace function public.admin_record_user_action(
  p_user_id uuid,
  p_action text,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;
  if p_action not in (
    'user_created', 'user_suspended', 'user_banned', 'user_restored', 'user_deleted',
    'team_created', 'team_deleted', 'auction_created', 'auction_deleted'
  ) then
    raise exception 'Unknown user management action';
  end if;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    p_action,
    case when p_action like 'team_%' then 'team'
      when p_action like 'auction_%' then 'auction_room'
      else 'user' end,
    p_user_id,
    case when jsonb_typeof(p_details) = 'object' then p_details else '{}'::jsonb end
  );
end;
$$;

create or replace function public.admin_create_auction_room(
  p_room_name text,
  p_host_id uuid,
  p_match_format text,
  p_max_teams integer,
  p_team_purse bigint,
  p_min_squad_size integer,
  p_max_squad_size integer,
  p_min_base_price bigint,
  p_bid_increment bigint,
  p_countdown_seconds integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_id uuid;
  cleaned_name text := trim(coalesce(p_room_name, ''));
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;
  if char_length(cleaned_name) not between 1 and 60
    or p_match_format not in ('T20', 'ODI', 'Test')
    or p_max_teams not between 2 and 32
    or p_team_purse <= 0
    or p_min_squad_size not between 1 and 50
    or p_max_squad_size not between p_min_squad_size and 50
    or p_min_base_price <= 0
    or p_bid_increment <= 0
    or p_countdown_seconds not between 3 and 30
    or not exists(select 1 from public.profiles where id = p_host_id) then
    raise exception 'Enter valid auction settings and select an existing host';
  end if;

  insert into public.auction_rooms(
    room_name, host_id, match_format, max_teams, team_purse,
    min_squad_size, max_squad_size, min_base_price, bid_increment, countdown_seconds
  )
  values (
    cleaned_name, p_host_id, p_match_format, p_max_teams, p_team_purse,
    p_min_squad_size, p_max_squad_size, p_min_base_price, p_bid_increment, p_countdown_seconds
  )
  returning id into room_id;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'auction_created', 'auction_room', room_id, jsonb_build_object('room_name', cleaned_name));
  return room_id;
end;
$$;

create or replace function public.admin_create_team(
  p_room_id uuid,
  p_owner_id uuid,
  p_team_name text,
  p_logo_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  team_id uuid;
  room_row public.auction_rooms%rowtype;
  cleaned_name text := trim(coalesce(p_team_name, ''));
  cleaned_logo text := nullif(trim(coalesce(p_logo_url, '')), '');
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;

  select * into room_row from public.auction_rooms where id = p_room_id for update;
  if not found or room_row.status <> 'waiting' then
    raise exception 'Teams can only be added to a waiting auction';
  end if;
  if char_length(cleaned_name) not between 1 and 50
    or char_length(coalesce(cleaned_logo, '')) > 1000
    or (cleaned_logo is not null and cleaned_logo !~ '^https://')
    or not exists(select 1 from public.profiles where id = p_owner_id) then
    raise exception 'Enter a valid team name, secure logo URL, and existing owner';
  end if;
  if not exists(select 1 from public.room_participants where room_id = p_room_id and user_id = p_owner_id) then
    if (select count(*) from public.room_participants where room_id = p_room_id) >= room_row.max_teams then
      raise exception 'This auction has reached its participant limit';
    end if;
    insert into public.room_participants(room_id, user_id) values (p_room_id, p_owner_id);
  end if;

  insert into public.teams(room_id, owner_id, team_name, logo_url)
  values (p_room_id, p_owner_id, cleaned_name, cleaned_logo)
  returning id into team_id;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'team_created', 'team', team_id,
    jsonb_build_object('room_id', p_room_id, 'team_name', cleaned_name, 'owner_id', p_owner_id));
  return team_id;
end;
$$;

create or replace function public.admin_delete_team(p_team_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  team_row public.teams%rowtype;
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;
  select * into team_row from public.teams where id = p_team_id for update;
  if not found then raise exception 'Team not found'; end if;
  if exists(select 1 from public.auction_rooms where id = team_row.room_id and status <> 'waiting')
    or exists(select 1 from public.team_purchases where team_id = p_team_id)
    or exists(select 1 from public.bids where team_id = p_team_id)
    or exists(select 1 from public.auction_players where sold_team_id = p_team_id)
    or exists(select 1 from public.auction_state where highest_bid_team_id = p_team_id)
    or exists(select 1 from public.trade_proposals where sender_team_id = p_team_id or receiver_team_id = p_team_id)
    or exists(select 1 from public.completed_trades where sender_team_id = p_team_id or receiver_team_id = p_team_id) then
    raise exception 'This team has auction or trade activity and cannot be deleted';
  end if;

  delete from public.teams where id = p_team_id;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'team_deleted', 'team', p_team_id,
    jsonb_build_object('team_name', team_row.team_name, 'room_id', team_row.room_id));
end;
$$;

create or replace function public.admin_delete_auction_room(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.auction_rooms%rowtype;
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;
  select * into room_row from public.auction_rooms where id = p_room_id for update;
  if not found then raise exception 'Auction not found'; end if;
  if room_row.status <> 'waiting'
    or exists(select 1 from public.auction_players where room_id = p_room_id)
    or exists(select 1 from public.bids where room_id = p_room_id)
    or exists(select 1 from public.team_purchases where room_id = p_room_id)
    or exists(select 1 from public.trading_windows where room_id = p_room_id)
    or exists(select 1 from public.completed_trades where room_id = p_room_id) then
    raise exception 'Only empty waiting auctions can be deleted; preserve rooms with auction or trade activity';
  end if;

  if exists(
    select 1 from public.teams team
    where team.room_id = p_room_id
      and (
        exists(select 1 from public.trade_proposals proposal where proposal.sender_team_id = team.id or proposal.receiver_team_id = team.id)
        or exists(select 1 from public.auction_state state where state.highest_bid_team_id = team.id)
      )
  ) then
    raise exception 'This auction has team activity and cannot be deleted';
  end if;

  delete from public.teams where room_id = p_room_id;
  delete from public.auction_rooms where id = p_room_id;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'auction_deleted', 'auction_room', p_room_id,
    jsonb_build_object('room_name', room_row.room_name, 'room_code', room_row.room_code));
end;
$$;

revoke all on function public.admin_record_user_action(uuid, text, jsonb) from public, anon;
revoke all on function public.admin_create_auction_room(text, uuid, text, integer, bigint, integer, integer, bigint, bigint, integer) from public, anon;
revoke all on function public.admin_create_team(uuid, uuid, text, text) from public, anon;
revoke all on function public.admin_delete_team(uuid) from public, anon;
revoke all on function public.admin_delete_auction_room(uuid) from public, anon;
grant execute on function public.admin_record_user_action(uuid, text, jsonb) to authenticated;
grant execute on function public.admin_create_auction_room(text, uuid, text, integer, bigint, integer, integer, bigint, bigint, integer) to authenticated;
grant execute on function public.admin_create_team(uuid, uuid, text, text) to authenticated;
grant execute on function public.admin_delete_team(uuid) to authenticated;
grant execute on function public.admin_delete_auction_room(uuid) to authenticated;
