-- Build the T20 preset from the 150 highest-ranked active catalog players.
-- Quotas give extra space to batters and all-rounders across the T20 pool.
insert into public.player_presets(name, created_by, is_official)
values ('T20 by BidArena', null, true)
on conflict (name) where is_official do nothing;

with t20_preset as (
  select id
  from public.player_presets
  where is_official and name = 'T20 by BidArena'
)
delete from public.player_preset_entries entry
using t20_preset preset
where entry.preset_id = preset.id;

with t20_preset as (
  select id
  from public.player_presets
  where is_official and name = 'T20 by BidArena'
), candidates as (
  select
    player.id,
    player.name,
    player.base_price,
    player.auction_category,
    case
      when lower(player.role) like '%wicketkeeper%' then 'WK'
      when lower(player.role) like '%all-rounder%'
        or lower(player.role) like '%allrounder%' then 'AR'
      when lower(player.role) like '%bowler%' then 'BOWLER'
      else 'BATTER'
    end as role_bucket,
    case player.auction_category
      when 'A+' then 1000
      when 'A' then 800
      when 'B' then 600
      when 'C' then 400
      else 200
    end
    + case
      when lower(player.role) like '%bowler%' then
        coalesce(stats.wickets, 0)::numeric * 2
        - coalesce(stats.economy_rate, 0)::numeric * 4
      when lower(player.role) like '%all-rounder%'
        or lower(player.role) like '%allrounder%' then
        coalesce(stats.runs, 0)::numeric
        + coalesce(stats.batting_average, 0)::numeric * 15
        + coalesce(stats.strike_rate, 0)::numeric
        + coalesce(stats.wickets, 0)::numeric * 20
        - coalesce(stats.economy_rate, 0)::numeric * 4
      else
        coalesce(stats.runs, 0)::numeric
        + coalesce(stats.batting_average, 0)::numeric * 15
        + coalesce(stats.strike_rate, 0)::numeric
    end
    + coalesce(stats.matches, 0)::numeric * 0.1 as rank_score,
    stats.matches,
    stats.runs,
    stats.wickets,
    stats.batting_average,
    stats.strike_rate,
    stats.economy_rate
  from public.players player
  left join public.player_format_stats stats
    on stats.player_id = player.id and stats.format = 'T20'
  where player.is_active
), ranked as (
  select candidates.*,
    row_number() over (
      partition by role_bucket
      order by rank_score desc, coalesce(matches, 0) desc, name, id
    )::integer as bucket_rank
  from candidates
), selected as (
  select ranked.*
  from ranked
  where (role_bucket = 'BATTER' and bucket_rank <= 50)
     or (role_bucket = 'WK' and bucket_rank <= 15)
     or (role_bucket = 'AR' and bucket_rank <= 45)
     or (role_bucket = 'BOWLER' and bucket_rank <= 40)
)
insert into public.player_preset_entries(preset_id, player_id, base_price, preset_order)
select preset.id,
       selected.id,
       selected.base_price,
       row_number() over (
         order by
           case selected.role_bucket
             when 'BATTER' then 1
             when 'WK' then 2
             when 'AR' then 3
             else 4
           end,
           selected.bucket_rank
       )::integer
from t20_preset preset
cross join selected;
