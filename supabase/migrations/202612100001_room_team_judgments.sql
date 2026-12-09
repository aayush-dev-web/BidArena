create table public.room_team_judgments (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.auction_rooms(id) on delete cascade,
  match_format text not null check (match_format in ('T20', 'ODI', 'Test')),
  winner_team_id uuid references public.teams(id) on delete set null,
  judgment_data jsonb not null,
  judged_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default clock_timestamp(),
  unique (room_id, match_format)
);

alter table public.room_team_judgments enable row level security;
revoke all on public.room_team_judgments from anon, authenticated;
grant select on public.room_team_judgments to authenticated;

create policy room_team_judgments_member_read
on public.room_team_judgments for select to authenticated
using (public.is_room_member(room_id));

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

drop trigger if exists playing_xi_submissions_owner_only on public.playing_xi_submissions;
create trigger playing_xi_submissions_owner_only
before insert or update of room_id, team_id, submitted_by
on public.playing_xi_submissions
for each row
execute function public.enforce_playing_xi_team_owner();
revoke all on function public.enforce_playing_xi_team_owner() from public, anon, authenticated;

drop function if exists public.configure_analysis_weights(uuid, text, jsonb);
drop function if exists public.get_room_team_votes(uuid);
drop function if exists public.cast_room_team_vote(uuid, uuid);
drop function if exists public.get_room_team_vote_lineups(uuid);
drop function if exists public.can_vote_for_room_teams(uuid);

create function public.invalidate_room_team_judgment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.room_team_judgments where room_id = new.room_id;
  return new;
end;
$$;

create trigger playing_xi_invalidates_room_judgment
after insert or update on public.playing_xi_submissions
for each row
execute function public.invalidate_room_team_judgment();

drop trigger if exists team_analysis_invalidates_room_judgment on public.team_analysis;
create trigger team_analysis_invalidates_room_judgment
after insert or update on public.team_analysis
for each row
execute function public.invalidate_room_team_judgment();
revoke all on function public.invalidate_room_team_judgment() from public, anon, authenticated;
