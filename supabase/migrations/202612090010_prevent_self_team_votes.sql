delete from public.room_team_votes vote
using public.teams team
where vote.room_id = team.room_id
  and vote.team_id = team.id
  and (
    team.owner_id = vote.participant_id
    or exists (
      select 1
      from public.team_members member
      where member.team_id = team.id
        and member.user_id = vote.participant_id
    )
  );

drop function public.get_room_team_votes(uuid);

create function public.get_room_team_votes(p_room_id uuid)
returns table (
  team_id uuid,
  team_name text,
  logo_url text,
  vote_count bigint,
  my_vote boolean,
  is_my_team boolean
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this auction to view team votes';
  end if;

  if not public.can_vote_for_room_teams(p_room_id) then
    raise exception 'Submit your Playing XI with a captain and wicketkeeper before voting';
  end if;

  return query
  select team.id, team.team_name, team.logo_url,
    count(vote.participant_id)::bigint,
    coalesce(bool_or(vote.participant_id = auth.uid()), false),
    (team.owner_id = auth.uid() or exists (
      select 1 from public.team_members member
      where member.team_id = team.id and member.user_id = auth.uid()
    ))
  from public.teams team
  left join public.room_team_votes vote
    on vote.room_id = team.room_id and vote.team_id = team.id
  where team.room_id = p_room_id
  group by team.id, team.team_name, team.logo_url, team.owner_id
  order by count(vote.participant_id) desc, team.team_name;
end;
$$;

create or replace function public.cast_room_team_vote(p_room_id uuid, p_team_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_room_member(p_room_id) then
    raise exception 'Join this auction before voting for a team';
  end if;
  if not public.can_vote_for_room_teams(p_room_id) then
    raise exception 'Submit your Playing XI with a captain and wicketkeeper before voting';
  end if;
  if not exists (
    select 1 from public.teams team
    where team.id = p_team_id and team.room_id = p_room_id
  ) then
    raise exception 'Choose a team in this auction';
  end if;
  if exists (
    select 1 from public.teams team
    where team.id = p_team_id
      and (
        team.owner_id = auth.uid()
        or exists (
          select 1 from public.team_members member
          where member.team_id = team.id and member.user_id = auth.uid()
        )
      )
  ) then
    raise exception 'You cannot vote for your own team. Choose another team.';
  end if;

  insert into public.room_team_votes(room_id, participant_id, team_id)
  values (p_room_id, auth.uid(), p_team_id)
  on conflict (room_id, participant_id) do update
    set team_id = excluded.team_id, updated_at = clock_timestamp();
  return p_team_id;
end;
$$;

revoke all on function public.get_room_team_votes(uuid) from public, anon;
revoke all on function public.cast_room_team_vote(uuid, uuid) from public, anon;
grant execute on function public.get_room_team_votes(uuid) to authenticated;
grant execute on function public.cast_room_team_vote(uuid, uuid) to authenticated;
