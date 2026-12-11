alter table public.room_participants
  add column if not exists is_spectator boolean not null default false;

update public.room_participants participant
set is_spectator = true
from public.auction_rooms room
where room.id = participant.room_id
  and room.status in ('live', 'completed')
  and not exists (
    select 1 from public.teams team
    where team.room_id = participant.room_id and team.owner_id = participant.user_id
  );

create or replace function public.join_auction_room(p_room_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.auction_rooms%rowtype;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then raise exception 'Sign in to join a room'; end if;

  select * into target from public.auction_rooms
  where room_code = upper(trim(p_room_code))
  for update;
  if not found then raise exception 'No room found with that code'; end if;

  if exists (
    select 1 from public.room_participants
    where room_id = target.id and user_id = current_user_id
  ) then
    return target.id;
  end if;
  if target.status not in ('waiting', 'live') then
    raise exception 'This auction has already completed';
  end if;
  if target.status = 'waiting'
    and (select count(*) from public.room_participants where room_id = target.id) >= target.max_teams then
    raise exception 'This room has reached its participant capacity';
  end if;

  insert into public.room_participants(room_id, user_id, is_spectator)
  values (target.id, current_user_id, target.status = 'live');
  return target.id;
end;
$$;
revoke all on function public.join_auction_room(text) from public, anon;
grant execute on function public.join_auction_room(text) to authenticated;

create or replace function public.mark_teamless_room_participants_spectators()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.room_participants participant
  set is_spectator = true
  where participant.room_id = new.id
    and not exists (
      select 1 from public.teams team
      where team.room_id = new.id and team.owner_id = participant.user_id
    );
  return new;
end;
$$;
revoke all on function public.mark_teamless_room_participants_spectators() from public, anon, authenticated;

drop trigger if exists auction_rooms_mark_spectators on public.auction_rooms;
create trigger auction_rooms_mark_spectators
after update of status on public.auction_rooms
for each row
when (old.status = 'waiting' and new.status = 'live')
execute function public.mark_teamless_room_participants_spectators();

create or replace function public.start_auction_countdown(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_row public.auction_rooms%rowtype;
  state_row public.auction_state%rowtype;
begin
  if auth.uid() is null or not public.is_room_host(p_room_id) then
    raise exception 'Only the room host can start the player countdown';
  end if;

  select * into room_row from public.auction_rooms where id = p_room_id for update;
  if not found or room_row.status <> 'live' then
    raise exception 'This room does not have a live auction';
  end if;
  select * into state_row from public.auction_state where room_id = p_room_id for update;
  if not found or state_row.status <> 'ready' or state_row.current_player_id is null then
    raise exception 'The auction is not waiting for a player introduction';
  end if;
  if not exists (
    select 1 from public.auction_players
    where id = state_row.current_player_id
      and room_id = p_room_id
      and status = 'queued'
  ) then
    raise exception 'The announced player is no longer queued';
  end if;

  update public.auction_players
  set status = 'live'
  where id = state_row.current_player_id and room_id = p_room_id and status = 'queued';
  update public.auction_state
  set status = 'live',
      countdown_ends_at = clock_timestamp() + make_interval(secs => room_row.countdown_seconds),
      paused_remaining_seconds = null,
      updated_at = now()
  where room_id = p_room_id;
end;
$$;
revoke all on function public.start_auction_countdown(uuid) from public, anon;
grant execute on function public.start_auction_countdown(uuid) to authenticated;

create or replace function public.prevent_spectator_auction_bids()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.room_participants participant
    where participant.room_id = new.room_id
      and participant.user_id = new.bidder_id
      and participant.is_spectator
  ) then
    raise exception 'Spectators can watch the auction but cannot bid';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_spectator_auction_bids() from public, anon, authenticated;

drop trigger if exists bids_block_spectators on public.bids;
create trigger bids_block_spectators
before insert on public.bids
for each row
execute function public.prevent_spectator_auction_bids();

drop policy if exists playing_xi_players_submitted_room_read on public.playing_xi_players;
create policy playing_xi_players_submitted_room_read
on public.playing_xi_players
for select
to authenticated
using (
  exists (
    select 1
    from public.playing_xi_submissions submission
    where submission.id = submission_id
      and submission.status = 'submitted'
      and public.is_room_member(submission.room_id)
  )
);

create table if not exists public.weekly_auction_points (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  room_id uuid not null references public.auction_rooms(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  points numeric(6, 2) not null check (points between 0 and 100),
  created_at timestamptz not null default clock_timestamp(),
  unique (room_id, team_id)
);
create index if not exists weekly_auction_points_leaderboard_idx
  on public.weekly_auction_points(week_start, user_id, points desc);

create table if not exists public.weekly_auction_awards (
  week_start date primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  points numeric(10, 2) not null,
  award_reason text not null check (award_reason in ('threshold', 'week_end')),
  awarded_at timestamptz not null default clock_timestamp()
);

alter table public.weekly_auction_points enable row level security;
alter table public.weekly_auction_awards enable row level security;
revoke all on public.weekly_auction_points, public.weekly_auction_awards from public, anon, authenticated;

create or replace function public.record_weekly_auction_points(p_room_id uuid, p_team_id uuid, p_score numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  team_owner uuid;
  room_status text;
  room_updated_at timestamptz;
  submission_status text;
  scoring_week date := date_trunc('week', clock_timestamp())::date;
  owner_weekly_points numeric(10, 2);
begin
  select team.owner_id, room.status, room.updated_at
  into team_owner, room_status, room_updated_at
  from public.teams team
  join public.auction_rooms room on room.id = team.room_id
  where team.id = p_team_id and team.room_id = p_room_id;
  if not found
    or room_status <> 'completed'
    or room_updated_at < date_trunc('week', clock_timestamp()) then
    return;
  end if;

  select submission.status into submission_status
  from public.playing_xi_submissions submission
  where submission.room_id = p_room_id and submission.team_id = p_team_id;
  if submission_status is distinct from 'submitted' then return; end if;

  perform pg_advisory_xact_lock(hashtextextended(scoring_week::text || ':' || team_owner::text, 0));
  insert into public.weekly_auction_points(week_start, user_id, room_id, team_id, points)
  values (scoring_week, team_owner, p_room_id, p_team_id, round(p_score, 2))
  on conflict (room_id, team_id) do nothing;

  select coalesce(sum(point.points), 0)
  into owner_weekly_points
  from public.weekly_auction_points point
  where point.week_start = scoring_week and point.user_id = team_owner;

  if owner_weekly_points >= 10000 then
    insert into public.weekly_auction_awards(week_start, user_id, points, award_reason)
    values (scoring_week, team_owner, owner_weekly_points, 'threshold')
    on conflict (week_start) do nothing;
  end if;
end;
$$;
revoke all on function public.record_weekly_auction_points(uuid, uuid, numeric) from public, anon, authenticated;

create or replace function public.award_weekly_auction_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.record_weekly_auction_points(new.room_id, new.team_id, new.overall_score);
  return new;
end;
$$;
revoke all on function public.award_weekly_auction_points() from public, anon, authenticated;

drop trigger if exists team_analysis_awards_weekly_points on public.team_analysis;
create trigger team_analysis_awards_weekly_points
after insert or update on public.team_analysis
for each row
execute function public.award_weekly_auction_points();

create or replace function public.award_completed_room_weekly_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  analysis_row record;
begin
  if new.status = 'completed' and old.status is distinct from new.status then
    for analysis_row in
      select analysis.room_id, analysis.team_id, analysis.overall_score
      from public.team_analysis analysis
      where analysis.room_id = new.id
      order by analysis.team_id
    loop
      perform public.record_weekly_auction_points(
        analysis_row.room_id,
        analysis_row.team_id,
        analysis_row.overall_score
      );
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function public.award_completed_room_weekly_points() from public, anon, authenticated;

drop trigger if exists auction_rooms_award_weekly_points on public.auction_rooms;
create trigger auction_rooms_award_weekly_points
after update of status on public.auction_rooms
for each row
when (new.status = 'completed' and old.status is distinct from new.status)
execute function public.award_completed_room_weekly_points();

do $$
declare
  analysis_row record;
begin
  for analysis_row in
    select analysis.room_id, analysis.team_id, analysis.overall_score
    from public.team_analysis analysis
    join public.auction_rooms room on room.id = analysis.room_id
    where room.status = 'completed'
      and room.updated_at >= date_trunc('week', clock_timestamp())
    order by analysis.room_id, analysis.team_id
  loop
    perform public.record_weekly_auction_points(
      analysis_row.room_id,
      analysis_row.team_id,
      analysis_row.overall_score
    );
  end loop;
end;
$$;

create or replace function public.get_weekly_auction_leaderboard()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_week date := date_trunc('week', current_date)::date;
  previous_week date := date_trunc('week', current_date)::date - 7;
  last_week_winner record;
begin
  if auth.uid() is null then raise exception 'Sign in to view the auction leaderboard'; end if;

  if not exists (
    select 1 from public.weekly_auction_awards where week_start = previous_week
  ) then
    select point.user_id, sum(point.points) as points
    into last_week_winner
    from public.weekly_auction_points point
    where point.week_start = previous_week
    group by point.user_id
    order by sum(point.points) desc, point.user_id
    limit 1;
    if found then
      insert into public.weekly_auction_awards(week_start, user_id, points, award_reason)
      values (previous_week, last_week_winner.user_id, last_week_winner.points, 'week_end')
      on conflict (week_start) do nothing;
    end if;
  end if;

  return jsonb_build_object(
    'week_start', current_week,
    'leaderboard', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', totals.user_id,
        'full_name', profile.full_name,
        'username', profile.username,
        'avatar_url', profile.avatar_url,
        'points', totals.points,
        'room_id', best_team.room_id,
        'team_id', best_team.id,
        'team_name', best_team.team_name,
        'team_logo_url', best_team.logo_url
      ) order by totals.points desc, profile.full_name, totals.user_id)
      from (
        select point.user_id, sum(point.points)::numeric(10, 2) as points
        from public.weekly_auction_points point
        where point.week_start = current_week
        group by point.user_id
      ) totals
      join public.profiles profile on profile.id = totals.user_id
      left join lateral (
        select team.id, team.team_name, team.logo_url, point.room_id
        from public.weekly_auction_points point
        join public.teams team on team.id = point.team_id
        where point.week_start = current_week and point.user_id = totals.user_id
        order by point.points desc, team.created_at desc, team.id
        limit 1
      ) best_team on true
    ), '[]'::jsonb),
    'weekly_winner', (
      select jsonb_build_object(
        'user_id', award.user_id,
        'full_name', profile.full_name,
        'avatar_url', profile.avatar_url,
        'points', award.points,
        'reason', award.award_reason,
        'week_start', award.week_start,
        'team_id', winning_team.id,
        'team_name', winning_team.team_name,
        'team_logo_url', winning_team.logo_url
      )
      from public.weekly_auction_awards award
      join public.profiles profile on profile.id = award.user_id
      left join lateral (
        select team.id, team.team_name, team.logo_url
        from public.weekly_auction_points point
        join public.teams team on team.id = point.team_id
        where point.week_start = award.week_start and point.user_id = award.user_id
        order by point.points desc, team.created_at desc, team.id
        limit 1
      ) winning_team on true
      where award.week_start = current_week
    ),
    'previous_winner', (
      select jsonb_build_object(
        'user_id', award.user_id,
        'full_name', profile.full_name,
        'avatar_url', profile.avatar_url,
        'points', award.points,
        'reason', award.award_reason,
        'week_start', award.week_start,
        'team_id', winning_team.id,
        'team_name', winning_team.team_name,
        'team_logo_url', winning_team.logo_url
      )
      from public.weekly_auction_awards award
      join public.profiles profile on profile.id = award.user_id
      left join lateral (
        select team.id, team.team_name, team.logo_url
        from public.weekly_auction_points point
        join public.teams team on team.id = point.team_id
        where point.week_start = award.week_start and point.user_id = award.user_id
        order by point.points desc, team.created_at desc, team.id
        limit 1
      ) winning_team on true
      where award.week_start = previous_week
    )
  );
end;
$$;
revoke all on function public.get_weekly_auction_leaderboard() from public, anon;
grant execute on function public.get_weekly_auction_leaderboard() to authenticated;

create or replace function public.get_my_auction_badges()
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  badges text[] := array[]::text[];
  current_week date := date_trunc('week', current_date)::date;
  previous_week date := date_trunc('week', current_date)::date - 7;
  previous_leader record;
begin
  if current_user_id is null then raise exception 'Sign in to view your auction badges'; end if;

  if not exists (
    select 1 from public.weekly_auction_awards where week_start = previous_week
  ) then
    select point.user_id, sum(point.points) as points
    into previous_leader
    from public.weekly_auction_points point
    where point.week_start = previous_week
    group by point.user_id
    order by sum(point.points) desc, point.user_id
    limit 1;
    if found then
      insert into public.weekly_auction_awards(week_start, user_id, points, award_reason)
      values (previous_week, previous_leader.user_id, previous_leader.points, 'week_end')
      on conflict (week_start) do nothing;
    end if;
  end if;

  if exists (
    select 1
    from (
      select point.user_id
      from public.weekly_auction_points point
      join public.profiles profile on profile.id = point.user_id
      where point.week_start = current_week
      group by point.user_id, profile.full_name
      order by sum(point.points) desc, profile.full_name, point.user_id
      limit 1
    ) leader
    where leader.user_id = current_user_id
  ) then
    badges := array_append(badges, 'leaderboard_leader');
  end if;

  if exists (
    select 1 from public.weekly_auction_awards award
    where award.user_id = current_user_id
  ) then
    badges := array_append(badges, 'best_auction_player');
  end if;

  return badges;
end;
$$;
revoke all on function public.get_my_auction_badges() from public, anon;
grant execute on function public.get_my_auction_badges() to authenticated;

create or replace function public.get_submitted_playing_xi(p_room_id uuid, p_team_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in to view a submitted Playing XI'; end if;

  select jsonb_build_object(
    'room_id', room.id,
    'room_name', room.room_name,
    'match_format', room.match_format,
    'team_id', team.id,
    'team_name', team.team_name,
    'team_logo_url', team.logo_url,
    'owner_id', team.owner_id,
    'owner_name', profile.full_name,
    'owner_avatar_url', profile.avatar_url,
    'submitted_at', submission.submitted_at,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'player_id', lineup.player_id,
        'name', player.name,
        'photo_url', player.photo_url,
        'country', player.country,
        'role', player.role,
        'speciality', player.speciality,
        'batting_position', lineup.batting_position,
        'is_captain', lineup.is_captain,
        'is_vice_captain', lineup.is_vice_captain,
        'is_wicketkeeper', lineup.is_wicketkeeper
      ) order by lineup.batting_position)
      from public.playing_xi_players lineup
      join public.players player on player.id = lineup.player_id
      where lineup.submission_id = submission.id
    ), '[]'::jsonb)
  )
  into result
  from public.auction_rooms room
  join public.teams team on team.room_id = room.id and team.id = p_team_id
  join public.profiles profile on profile.id = team.owner_id
  join public.playing_xi_submissions submission
    on submission.room_id = room.id
    and submission.team_id = team.id
    and submission.status = 'submitted'
  where room.id = p_room_id;

  if result is null then raise exception 'No submitted Playing XI was found for this team'; end if;
  return result;
end;
$$;
revoke all on function public.get_submitted_playing_xi(uuid, uuid) from public, anon;
grant execute on function public.get_submitted_playing_xi(uuid, uuid) to authenticated;
