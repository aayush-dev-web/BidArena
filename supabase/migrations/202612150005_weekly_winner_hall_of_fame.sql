create or replace function public.get_weekly_auction_winner_history()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_week date := date_trunc('week', current_date)::date;
  result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Sign in to view weekly auction winners';
  end if;

  with weekly_totals as (
    select point.week_start, point.user_id, sum(point.points)::numeric(10, 2) as points
    from public.weekly_auction_points point
    where point.week_start < current_week
    group by point.week_start, point.user_id
  ), ranked_winners as (
    select totals.week_start, totals.user_id, totals.points,
      row_number() over (
        partition by totals.week_start
        order by totals.points desc, totals.user_id
      ) as winner_rank
    from weekly_totals totals
  )
  insert into public.weekly_auction_awards(week_start, user_id, points, award_reason)
  select ranked.week_start, ranked.user_id, ranked.points, 'week_end'
  from ranked_winners ranked
  where ranked.winner_rank = 1
  on conflict (week_start) do nothing;

  select coalesce(jsonb_agg(to_jsonb(winner) order by winner.week_start desc), '[]'::jsonb)
  into result
  from (
    select award.week_start, award.user_id,
      coalesce(nullif(profile.full_name, ''), nullif(profile.username, ''), 'Former user') as full_name,
      profile.avatar_url,
      award.points,
      award.award_reason as reason,
      winning_team.team_id,
      winning_team.team_name,
      winning_team.team_logo_url,
      winning_team.room_id
    from public.weekly_auction_awards award
    join public.profiles profile on profile.id = award.user_id
    left join lateral (
      select team.id as team_id, team.team_name, team.logo_url as team_logo_url, point.room_id
      from public.weekly_auction_points point
      join public.teams team on team.id = point.team_id
      where point.week_start = award.week_start and point.user_id = award.user_id
      order by point.points desc, team.created_at desc, team.id
      limit 1
    ) winning_team on true
  ) winner;

  return result;
end;
$$;

revoke all on function public.get_weekly_auction_winner_history() from public, anon;
grant execute on function public.get_weekly_auction_winner_history() to authenticated;

notify pgrst, 'reload schema';
