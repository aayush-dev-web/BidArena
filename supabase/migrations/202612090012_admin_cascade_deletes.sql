create or replace function public.admin_archive_player(p_player_id uuid)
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
  set is_active = false, updated_at = statement_timestamp()
  where id = p_player_id and is_active
  returning name into player_name;
  if not found then raise exception 'Active player not found'; end if;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'player_archived', 'player', p_player_id, jsonb_build_object('name', player_name));
end;
$$;

create or replace function public.admin_delete_player(p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  player_name text;
  proposal_ids uuid[];
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;

  perform 1
  from public.auction_state state
  where state.room_id in (
    select lot.room_id from public.auction_players lot where lot.player_id = p_player_id
  )
  for update;

  select name into player_name from public.players where id = p_player_id for update;
  if not found then raise exception 'Player not found'; end if;

  with recursive affected_proposals(id) as (
    select proposal.id
    from public.trade_proposals proposal
    where exists (
      select 1 from public.trade_players offered
      where offered.trade_id = proposal.id and offered.player_id = p_player_id
    )
    union
    select child.id
    from public.trade_proposals child
    join affected_proposals parent on child.parent_trade_id = parent.id
  )
  select coalesce(array_agg(id), '{}'::uuid[]) into proposal_ids from affected_proposals;

  delete from public.completed_trades
  where original_trade_id = any(proposal_ids);
  update public.trade_proposals set parent_trade_id = null
  where id = any(proposal_ids);
  delete from public.trade_proposals where id = any(proposal_ids);

  update public.playing_xi_submissions submission
  set status = 'draft', submitted_at = null, updated_at = statement_timestamp()
  where submission.id in (
    select xi.submission_id from public.playing_xi_players xi where xi.player_id = p_player_id
  );
  delete from public.team_analysis analysis
  where exists (
    select 1
    from public.playing_xi_submissions submission
    join public.playing_xi_players xi on xi.submission_id = submission.id
    where xi.player_id = p_player_id
      and analysis.room_id = submission.room_id
      and analysis.team_id = submission.team_id
  );
  delete from public.playing_xi_players where player_id = p_player_id;

  update public.auction_state state
  set status = case when state.status in ('live', 'paused') then 'ready' else state.status end,
      current_player_id = null,
      current_bid = 0,
      highest_bid_team_id = null,
      countdown_ends_at = null,
      paused_remaining_seconds = null,
      updated_at = statement_timestamp()
  where state.current_player_id in (
    select lot.id from public.auction_players lot where lot.player_id = p_player_id
  );
  delete from public.bids where player_id = p_player_id;
  delete from public.team_purchases where player_id = p_player_id;
  delete from public.auction_players where player_id = p_player_id;

  delete from public.players where id = p_player_id;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'player_deleted', 'player', p_player_id, jsonb_build_object('name', player_name));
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
  proposal_ids uuid[];
begin
  if not public.is_bidarena_admin() then
    raise exception 'Administrator access required';
  end if;
  select * into team_row from public.teams where id = p_team_id;
  if not found then raise exception 'Team not found'; end if;

  perform 1 from public.auction_state state where state.room_id = team_row.room_id for update;
  select * into team_row from public.teams where id = p_team_id for update;
  if not found then raise exception 'Team not found'; end if;

  with recursive affected_proposals(id) as (
    select proposal.id
    from public.trade_proposals proposal
    where proposal.sender_team_id = p_team_id
      or proposal.receiver_team_id = p_team_id
      or exists (
        select 1 from public.trade_players offered
        where offered.trade_id = proposal.id and offered.current_team_id = p_team_id
      )
    union
    select child.id
    from public.trade_proposals child
    join affected_proposals parent on child.parent_trade_id = parent.id
  )
  select coalesce(array_agg(id), '{}'::uuid[]) into proposal_ids from affected_proposals;

  delete from public.completed_trades
  where sender_team_id = p_team_id
    or receiver_team_id = p_team_id
    or original_trade_id = any(proposal_ids);
  update public.trade_proposals set parent_trade_id = null
  where id = any(proposal_ids);
  delete from public.trade_proposals where id = any(proposal_ids);

  delete from public.bids where team_id = p_team_id;
  delete from public.team_purchases where team_id = p_team_id;
  update public.auction_players
  set status = 'unsold', sold_team_id = null, sold_price = null
  where sold_team_id = p_team_id;
  update public.auction_state state
  set highest_bid_team_id = null,
      current_bid = coalesce((
        select lot.base_price from public.auction_players lot
        where lot.id = state.current_player_id
      ), 0),
      updated_at = statement_timestamp()
  where state.highest_bid_team_id = p_team_id;

  delete from public.chat_read_state where channel_type = 'team' and channel_id = p_team_id;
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

  perform 1 from public.auction_state state where state.room_id = p_room_id for update;
  delete from public.completed_trades where room_id = p_room_id;
  update public.trade_proposals set parent_trade_id = null where room_id = p_room_id;
  delete from public.trade_proposals where room_id = p_room_id;
  delete from public.bids where room_id = p_room_id;
  delete from public.team_purchases where room_id = p_room_id;
  delete from public.auction_state where room_id = p_room_id;
  delete from public.auction_players where room_id = p_room_id;
  delete from public.chat_read_state
  where channel_type = 'team'
    and channel_id in (select id from public.teams where room_id = p_room_id);
  delete from public.teams where room_id = p_room_id;
  delete from public.auction_rooms where id = p_room_id;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, details)
  values (auth.uid(), 'auction_deleted', 'auction_room', p_room_id,
    jsonb_build_object('room_name', room_row.room_name, 'room_code', room_row.room_code));
end;
$$;

revoke all on function public.admin_archive_player(uuid) from public, anon;
revoke all on function public.admin_delete_player(uuid) from public, anon;
revoke all on function public.admin_delete_team(uuid) from public, anon;
revoke all on function public.admin_delete_auction_room(uuid) from public, anon;
grant execute on function public.admin_archive_player(uuid) to authenticated;
grant execute on function public.admin_delete_player(uuid) to authenticated;
grant execute on function public.admin_delete_team(uuid) to authenticated;
grant execute on function public.admin_delete_auction_room(uuid) to authenticated;
