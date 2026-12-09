create or replace function public.save_playing_xi(
  p_room_id uuid,
  p_team_id uuid,
  p_player_ids uuid[],
  p_captain_id uuid,
  p_vice_captain_id uuid,
  p_wicketkeeper_id uuid,
  p_submit boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  team_row public.teams%rowtype;
  settings_row public.playing_xi_settings%rowtype;
  selected_batters integer;
  selected_bowling_options integer;
  selected_wicketkeepers integer;
  max_overseas integer;
  role_rules jsonb;
  submission_status text;
  previous_player_ids uuid[] := '{}'::uuid[];
  xi_submission_id uuid;
begin
  if actor is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this room before saving a Playing XI';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_team_id::text, 1));
  select * into team_row from public.teams where id = p_team_id and room_id = p_room_id for update;
  if not found or not public.can_access_team(p_team_id) then
    raise exception 'Only this team owner or authorized manager can edit its Playing XI';
  end if;
  select * into settings_row from public.playing_xi_settings where room_id = p_room_id;
  if not found or settings_row.status <> 'open' then
    raise exception 'Playing XI selection is closed';
  end if;
  if exists (select 1 from public.trading_windows where room_id = p_room_id and status = 'open') then
    raise exception 'Close the trading window before selecting a Playing XI';
  end if;
  if coalesce((select trading_enabled from public.auction_rooms where id = p_room_id), false)
    and not exists (select 1 from public.trading_windows where room_id = p_room_id and status = 'closed') then
    raise exception 'Close the trading window before selecting a Playing XI';
  end if;
  if not public.trading_auction_is_complete(p_room_id)
    or exists (select 1 from public.trade_proposals where room_id = p_room_id and status = 'pending') then
    raise exception 'Complete the auction and close all trading offers before selecting a Playing XI';
  end if;
  if settings_row.deadline is not null and settings_row.deadline <= clock_timestamp()
    and not settings_row.allow_post_submission_changes then
    raise exception 'The Playing XI submission deadline has passed';
  end if;
  if coalesce(cardinality(p_player_ids), 0) > settings_row.maximum_players
    or coalesce(cardinality(p_player_ids), 0) > 18
    or (select count(distinct player_id) from unnest(coalesce(p_player_ids, '{}'::uuid[])) as selected(player_id)) <> coalesce(cardinality(p_player_ids), 0) then
    raise exception 'The selected players exceed the allowed limit or contain duplicates';
  end if;
  if (p_captain_id is not null and p_captain_id = p_vice_captain_id)
    or (p_wicketkeeper_id is not null and p_wicketkeeper_id in (p_captain_id, p_vice_captain_id)
      and not coalesce((settings_row.role_requirements->>'allow_captain_wicketkeeper')::boolean, true)
      and p_wicketkeeper_id = p_captain_id)
    or (p_wicketkeeper_id is not null and p_wicketkeeper_id = p_vice_captain_id
      and not coalesce((settings_row.role_requirements->>'allow_vice_captain_wicketkeeper')::boolean, true)) then
    raise exception 'Captain, vice-captain and wicketkeeper assignments conflict with the room rules';
  end if;
  if (p_captain_id is not null and not (p_captain_id = any(coalesce(p_player_ids, '{}'::uuid[]))))
    or (p_vice_captain_id is not null and not (p_vice_captain_id = any(coalesce(p_player_ids, '{}'::uuid[]))))
    or (p_wicketkeeper_id is not null and not (p_wicketkeeper_id = any(coalesce(p_player_ids, '{}'::uuid[])))) then
    raise exception 'Captain, vice-captain and wicketkeeper must be selected players';
  end if;
  if exists (
    select 1 from unnest(coalesce(p_player_ids, '{}'::uuid[])) as selected(player_id)
    where not exists (
      select 1 from public.team_purchases purchase
      where purchase.room_id = p_room_id and purchase.team_id = p_team_id and purchase.player_id = selected.player_id
    )
  ) then raise exception 'Only players currently owned by this team can be selected'; end if;

  if p_submit then
    if cardinality(coalesce(p_player_ids, '{}'::uuid[])) < settings_row.minimum_players
      or p_captain_id is null or p_vice_captain_id is null then
      raise exception 'Select the required number of players, a captain and a vice-captain before submitting';
    end if;
    role_rules := settings_row.role_requirements;
    select
      count(*) filter (where lower(player.role) in ('batter', 'batsman', 'wicketkeeper-batter', 'wicketkeeper')),
      count(*) filter (where lower(player.role) in ('bowler', 'all-rounder', 'allrounder') or lower(coalesce(player.speciality, '')) like '%bowler%'),
      count(*) filter (where replace(lower(player.role), ' ', '') like '%wicketkeeper%'
        or lower(player.role) like '%wicket-keeper%'
        or replace(lower(coalesce(player.speciality, '')), ' ', '') like '%wicketkeeper%'
        or lower(coalesce(player.speciality, '')) like '%wicket-keeper%'),
      count(*) filter (where nullif(trim(coalesce(role_rules->>'home_country', '')), '') is not null
        and (player.country is null or lower(player.country) <> lower(role_rules->>'home_country')))
    into selected_batters, selected_bowling_options, selected_wicketkeepers, max_overseas
    from public.players player where player.id = any(coalesce(p_player_ids, '{}'::uuid[]));
    if selected_batters < coalesce((role_rules->>'min_batters')::integer, 0)
      or selected_bowling_options < coalesce((role_rules->>'min_bowling_options')::integer, 0)
      or selected_wicketkeepers < coalesce((role_rules->>'min_wicketkeepers')::integer, 0) then
      raise exception 'The selected XI does not meet the configured role requirements';
    end if;
    if role_rules->>'max_overseas_players' is not null
      and nullif(trim(coalesce(role_rules->>'home_country', '')), '') is null then
      raise exception 'Set the home country to enforce an overseas player limit';
    end if;
    if role_rules->>'max_overseas_players' is not null
      and max_overseas > (role_rules->>'max_overseas_players')::integer then
      raise exception 'The selected XI exceeds the configured overseas player limit';
    end if;
    if coalesce((role_rules->>'min_wicketkeepers')::integer, 0) > 0 and p_wicketkeeper_id is null then
      raise exception 'Choose a wicketkeeper for the Playing XI';
    end if;
    if p_wicketkeeper_id is not null and not exists (
      select 1 from public.players keeper
      where keeper.id = p_wicketkeeper_id
        and (replace(lower(keeper.role), ' ', '') like '%wicketkeeper%'
          or lower(keeper.role) like '%wicket-keeper%'
          or replace(lower(coalesce(keeper.speciality, '')), ' ', '') like '%wicketkeeper%'
          or lower(coalesce(keeper.speciality, '')) like '%wicket-keeper%')
    ) then raise exception 'Choose a player with a wicketkeeping role'; end if;
  end if;

  select submission.id, submission.status into xi_submission_id, submission_status
  from public.playing_xi_submissions submission
  where submission.room_id = p_room_id and submission.team_id = p_team_id
  for update;
  if xi_submission_id is not null and submission_status = 'submitted'
    and not settings_row.allow_post_submission_changes then
    raise exception 'This Playing XI has already been submitted and is locked';
  end if;
  if xi_submission_id is null then
    insert into public.playing_xi_submissions(room_id, team_id, submitted_by, status, submitted_at)
    values (p_room_id, p_team_id, actor, case when p_submit then 'submitted' else 'draft' end,
      case when p_submit then clock_timestamp() else null end)
    returning id into xi_submission_id;
  else
    select coalesce(array_agg(player_id order by batting_position), '{}'::uuid[])
      into previous_player_ids
      from public.playing_xi_players where submission_id = xi_submission_id;
    update public.playing_xi_submissions
    set submitted_by = actor, status = case when p_submit then 'submitted' else 'draft' end,
      submitted_at = case when p_submit then clock_timestamp() else null end,
      updated_at = clock_timestamp()
    where id = xi_submission_id;
  end if;
  delete from public.playing_xi_players where submission_id = xi_submission_id;
  insert into public.playing_xi_players(
    submission_id, player_id, batting_position, is_captain, is_vice_captain, is_wicketkeeper
  )
  select xi_submission_id, selected.player_id, selected.ordinality::integer,
    selected.player_id = p_captain_id, selected.player_id = p_vice_captain_id, selected.player_id = p_wicketkeeper_id
  from unnest(coalesce(p_player_ids, '{}'::uuid[])) with ordinality as selected(player_id, ordinality);
  insert into public.playing_xi_audit(room_id, team_id, actor_id, action, details)
  values (p_room_id, p_team_id, actor, case when p_submit then 'submitted' else 'draft_saved' end,
    jsonb_build_object('previous_player_ids', previous_player_ids, 'player_ids', coalesce(p_player_ids, '{}'::uuid[]), 'submitted', p_submit));
  return xi_submission_id;
end;
$$;

create or replace function public.can_vote_for_room_teams(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this auction before checking voting access';
  end if;
  perform public.expire_room_trade_proposals(p_room_id, false);

  if not public.trading_auction_is_complete(p_room_id)
    or exists (select 1 from public.trading_windows where room_id = p_room_id and status = 'open')
    or (coalesce((select trading_enabled from public.auction_rooms where id = p_room_id), false)
      and not exists (select 1 from public.trading_windows where room_id = p_room_id and status = 'closed'))
    or exists (select 1 from public.trade_proposals where room_id = p_room_id and status = 'pending') then
    return false;
  end if;

  return exists (
    select 1
    from public.teams team
    join public.playing_xi_submissions submission
      on submission.room_id = team.room_id
      and submission.team_id = team.id
      and submission.status = 'submitted'
      and submission.submitted_at is not null
    where team.room_id = p_room_id
      and (team.owner_id = auth.uid() or exists (
        select 1 from public.team_members member
        where member.team_id = team.id and member.user_id = auth.uid()
      ))
      and exists (select 1 from public.playing_xi_players lineup
        where lineup.submission_id = submission.id and lineup.is_captain)
      and exists (select 1 from public.playing_xi_players lineup
        where lineup.submission_id = submission.id and lineup.is_wicketkeeper)
  );
end;
$$;

revoke all on function public.save_playing_xi(uuid, uuid, uuid[], uuid, uuid, uuid, boolean) from public, anon;
revoke all on function public.can_vote_for_room_teams(uuid) from public, anon;
grant execute on function public.save_playing_xi(uuid, uuid, uuid[], uuid, uuid, uuid, boolean) to authenticated;
grant execute on function public.can_vote_for_room_teams(uuid) to authenticated;
