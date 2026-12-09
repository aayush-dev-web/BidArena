create or replace function public.enforce_playing_xi_team_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  team_owner_id uuid;
begin
  if auth.uid() is null then
    return new;
  end if;

  select owner_id into team_owner_id
  from public.teams
  where id = new.team_id and room_id = new.room_id;

  if not found or team_owner_id <> auth.uid() or new.submitted_by <> auth.uid() then
    raise exception 'You can only create or edit the Playing XI for a team you own';
  end if;

  return new;
end;
$$;

create trigger playing_xi_submissions_owner_only
before insert or update of room_id, team_id, submitted_by
on public.playing_xi_submissions
for each row
execute function public.enforce_playing_xi_team_owner();
