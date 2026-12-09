create or replace function public.trading_auction_is_complete(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.auction_rooms room
    join public.auction_state state on state.room_id = room.id
    where room.id = p_room_id
      and room.status = 'completed'
      and state.status = 'completed'
  )
  and exists (
    select 1 from public.auction_players player where player.room_id = p_room_id
  )
  and not exists (
    select 1
    from public.auction_players player
    where player.room_id = p_room_id
      and player.status not in ('sold', 'unsold', 'removed')
  )
$$;

revoke all on function public.trading_auction_is_complete(uuid) from public, anon, authenticated;

create or replace function public.open_trading_after_auction(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.auction_rooms%rowtype;
begin
  select * into room_row
  from public.auction_rooms
  where id = p_room_id;

  if not found
    or not room_row.trading_enabled
    or not public.trading_auction_is_complete(p_room_id)
    or (select count(*) from public.teams where room_id = p_room_id) < 2 then
    return;
  end if;

  update public.trading_windows
  set status = 'closed', closed_at = clock_timestamp()
  where room_id = p_room_id
    and status = 'open'
    and closes_at <= clock_timestamp();

  if exists (
    select 1 from public.trading_windows
    where room_id = p_room_id and status = 'open'
  ) then
    return;
  end if;

  insert into public.trading_windows(room_id, opened_by, closes_at)
  values (
    p_room_id,
    room_row.host_id,
    clock_timestamp() + make_interval(mins => room_row.trading_duration_minutes)
  );

  insert into public.trade_audit_logs(room_id, actor_id, action, details)
  values (
    p_room_id,
    room_row.host_id,
    'window_opened',
    jsonb_build_object(
      'duration_minutes', room_row.trading_duration_minutes,
      'opened_automatically', true
    )
  );

  insert into public.trade_notifications(user_id, room_id, kind, message)
  select participant.user_id, p_room_id, 'window_opened', 'Trading is now open after the auction.'
  from public.room_participants participant
  where participant.room_id = p_room_id;
end;
$$;

revoke all on function public.open_trading_after_auction(uuid) from public, anon, authenticated;

create or replace function public.start_trading_after_auction_completion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'completed' and old.status is distinct from new.status then
    perform public.open_trading_after_auction(new.id);
  end if;
  return new;
end;
$$;

revoke all on function public.start_trading_after_auction_completion() from public, anon, authenticated;

create trigger auction_rooms_open_trading_after_completion
after update of status on public.auction_rooms
for each row
execute function public.start_trading_after_auction_completion();

do $$
declare
  function_definition text;
  old_expression constant text := 'status <> ''sold''';
  new_expression constant text := 'status not in (''sold'', ''unsold'', ''removed'')';
begin
  function_definition := pg_get_functiondef('public.manage_trading_window(uuid,text,integer)'::regprocedure);
  if position(old_expression in function_definition) = 0 then
    raise exception 'Could not locate trading window completion guard';
  end if;
  execute replace(function_definition, old_expression, new_expression);

  function_definition := pg_get_functiondef('public.respond_to_trade(uuid,text)'::regprocedure);
  if position(old_expression in function_definition) = 0 then
    raise exception 'Could not locate trade acceptance completion guard';
  end if;
  execute replace(function_definition, old_expression, new_expression);
end;
$$;

do $$
declare
  completed_room record;
begin
  for completed_room in
    select id from public.auction_rooms where status = 'completed'
  loop
    perform public.open_trading_after_auction(completed_room.id);
  end loop;
end;
$$;
