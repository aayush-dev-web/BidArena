create table public.admin_announcement_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  announcement_id uuid not null references public.admin_announcements(id) on delete cascade,
  read_at timestamptz not null default clock_timestamp(),
  primary key (user_id, announcement_id)
);

alter table public.admin_announcement_reads enable row level security;
revoke all on public.admin_announcement_reads from public, anon, authenticated;

grant select on public.admin_announcements to authenticated;
create policy "Signed-in users can read active announcements"
  on public.admin_announcements for select to authenticated
  using (expires_at is null or expires_at > statement_timestamp());

create function public.get_active_announcements_for_user()
returns table (
  id uuid,
  title text,
  message text,
  created_at timestamptz,
  expires_at timestamptz,
  read_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Sign in to view announcements'; end if;
  return query
    select announcement.id, announcement.title, announcement.message,
      announcement.created_at, announcement.expires_at, reads.read_at
    from public.admin_announcements announcement
    left join public.admin_announcement_reads reads
      on reads.announcement_id = announcement.id and reads.user_id = auth.uid()
    where announcement.expires_at is null or announcement.expires_at > statement_timestamp()
    order by announcement.created_at desc
    limit 30;
end;
$$;

create function public.get_unread_announcement_count()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)
  from public.admin_announcements announcement
  where auth.uid() is not null
    and (announcement.expires_at is null or announcement.expires_at > statement_timestamp())
    and not exists (
      select 1 from public.admin_announcement_reads reads
      where reads.announcement_id = announcement.id and reads.user_id = auth.uid()
    )
$$;

create function public.mark_active_announcements_read()
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  marked_at timestamptz := clock_timestamp();
begin
  if auth.uid() is null then raise exception 'Sign in to mark announcements as read'; end if;
  insert into public.admin_announcement_reads(user_id, announcement_id, read_at)
    select auth.uid(), announcement.id, marked_at
    from public.admin_announcements announcement
    where announcement.expires_at is null or announcement.expires_at > marked_at
    on conflict (user_id, announcement_id) do nothing;
  return marked_at;
end;
$$;

revoke all on function public.get_active_announcements_for_user() from public, anon;
revoke all on function public.get_unread_announcement_count() from public, anon;
revoke all on function public.mark_active_announcements_read() from public, anon;
grant execute on function public.get_active_announcements_for_user() to authenticated;
grant execute on function public.get_unread_announcement_count() to authenticated;
grant execute on function public.mark_active_announcements_read() to authenticated;

alter publication supabase_realtime add table public.admin_announcements;
