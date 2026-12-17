-- Replace the T20 preset with every active T20 A+ player already in the catalog.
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
), a_plus_players as (
  select player.id, player.base_price,
    row_number() over (
      order by player.name, player.country nulls last, player.id
    )::integer as preset_order
  from public.players player
  where player.is_active
    and player.auction_category = 'A+'
)
insert into public.player_preset_entries(preset_id, player_id, base_price, preset_order)
select preset.id, player.id, player.base_price, player.preset_order
from t20_preset preset
cross join a_plus_players player;
