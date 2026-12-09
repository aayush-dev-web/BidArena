create or replace function public.get_room_team_vote_lineups(p_room_id uuid)
returns table (
  team_id uuid,
  lineup jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this auction to view Playing XIs';
  end if;

  if not public.can_vote_for_room_teams(p_room_id) then
    raise exception 'Submit your Playing XI with a captain and wicketkeeper before viewing team lineups';
  end if;

  return query
  select team.id,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'player_id', player.id,
          'player_name', player.name,
          'role', player.role,
          'batting_position', xi.batting_position,
          'is_captain', xi.is_captain,
          'is_vice_captain', xi.is_vice_captain,
          'is_wicketkeeper', xi.is_wicketkeeper
        ) order by xi.batting_position
      ) filter (where xi.id is not null),
      '[]'::jsonb
    )
  from public.teams team
  left join public.playing_xi_submissions submission
    on submission.team_id = team.id
    and submission.room_id = p_room_id
    and submission.status = 'submitted'
    and submission.submitted_at is not null
  left join public.playing_xi_players xi
    on xi.submission_id = submission.id
  left join public.players player
    on player.id = xi.player_id
  where team.room_id = p_room_id
  group by team.id;
end;
$$;

revoke all on function public.get_room_team_vote_lineups(uuid) from public, anon;
grant execute on function public.get_room_team_vote_lineups(uuid) to authenticated;
