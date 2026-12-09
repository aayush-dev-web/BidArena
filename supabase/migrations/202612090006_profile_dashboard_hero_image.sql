alter table public.profiles
  add column if not exists hero_image_url text;

grant select(hero_image_url) on public.profiles to authenticated;
grant update(hero_image_url) on public.profiles to authenticated;
