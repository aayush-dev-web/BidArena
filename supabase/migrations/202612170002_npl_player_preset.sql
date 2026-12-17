insert into public.player_presets(name, created_by, is_official)
values ('NPL by BidArena', null, true)
on conflict (name) where is_official do nothing;

delete from public.player_preset_entries entry
using public.player_presets preset
where entry.preset_id = preset.id
  and preset.is_official
  and preset.name = 'NPL by BidArena';

do $$
declare
  preset_id uuid;
  roster_row record;
  selected_player_id uuid;
  selected_base_price bigint;
begin
  select id into preset_id
  from public.player_presets
  where is_official and name = 'NPL by BidArena';

  for roster_row in
    select * from (values
      ('David Warner', 'Australia', 'Batter', 1),
      ('David Miller', 'South Africa', 'Batter', 2),
      ('Dawid Malan', 'England', 'Batter', 3),
      ('George Munsey', 'Scotland', 'Batter', 4),
      ('Rohit Paudel', 'Nepal', 'Batter', 5),
      ('Aarif Sheikh', 'Nepal', 'Batter', 6),
      ('Ariful Islam', 'Bangladesh', 'Batter', 7),
      ('Bhim Sharki', 'Nepal', 'Batter', 8),
      ('Sundeep Jora', 'Nepal', 'Batter', 9),
      ('Kushal Bhurtel', 'Nepal', 'Batter', 10),
      ('Harry Tector', 'Ireland', 'Batter', 11),
      ('Jishan Alam', 'Bangladesh', 'Batter', 12),
      ('Aayush Neupane', 'Nepal', 'Batter', 13),
      ('Niroshan Dickwella', 'Sri Lanka', 'Wicketkeeper-batter', 14),
      ('Kusal Perera', 'Sri Lanka', 'Wicketkeeper-batter', 15),
      ('Lokesh Bam', 'Nepal', 'Wicketkeeper-batter', 16),
      ('Aasif Sheikh', 'Nepal', 'Wicketkeeper-batter', 17),
      ('Binod Bhandari', 'Nepal', 'Wicketkeeper-batter', 18),
      ('Anil Kumar Sah', 'Nepal', 'Wicketkeeper-batter', 19),
      ('Arjun Saud', 'Nepal', 'Wicketkeeper-batter', 20),
      ('Akbar Ali', 'Bangladesh', 'Wicketkeeper-batter', 21),
      ('Deepak Dumre', 'Nepal', 'Wicketkeeper-batter', 22),
      ('Dilip Nath', 'Nepal', 'Wicketkeeper-batter', 23),
      ('Smit Patel', 'USA', 'Wicketkeeper-batter', 24),
      ('Arjun Gharti Bitalu', 'Nepal', 'Wicketkeeper-batter', 25),
      ('Dilsad Ali', 'Nepal', 'Wicketkeeper-batter', 26),
      ('Lahiru Milantha', 'Sri Lanka', 'Wicketkeeper-batter', 27),
      ('Adam Rossington', 'England', 'Wicketkeeper-batter', 28),
      ('Andries Gous', 'USA', 'Wicketkeeper-batter', 29),
      ('Dipendra Singh Airee', 'Nepal', 'All-rounder', 30),
      ('Andre Russell', 'West Indies', 'All-rounder', 31),
      ('Shakib Al Hasan', 'Bangladesh', 'All-rounder', 32),
      ('Moeen Ali', 'England', 'All-rounder', 33),
      ('Angelo Mathews', 'Sri Lanka', 'All-rounder', 34),
      ('Sikandar Raza', 'Zimbabwe', 'All-rounder', 35),
      ('Ravi Bopara', 'England', 'All-rounder', 36),
      ('Jimmy Neesham', 'New Zealand', 'All-rounder', 37),
      ('Charith Asalanka', 'Sri Lanka', 'All-rounder', 38),
      ('Kushal Malla', 'Nepal', 'All-rounder', 39),
      ('Karan KC', 'Nepal', 'All-rounder', 40),
      ('Sompal Kami', 'Nepal', 'All-rounder', 41),
      ('Gulshan Jha', 'Nepal', 'All-rounder', 42),
      ('Mark Watt', 'Scotland', 'All-rounder', 43),
      ('Brandon McMullen', 'Scotland', 'All-rounder', 44),
      ('Chamika Karunaratne', 'Sri Lanka', 'All-rounder', 45),
      ('D''Arcy Short', 'Australia', 'All-rounder', 46),
      ('Harmeet Singh', 'USA', 'All-rounder', 47),
      ('Hussain Talat', 'Pakistan', 'All-rounder', 48),
      ('Fabian Allen', 'West Indies', 'All-rounder', 49),
      ('Mahedi Hasan', 'Bangladesh', 'All-rounder', 50),
      ('Mohammad Saifuddin', 'Bangladesh', 'All-rounder', 51),
      ('Shamim Hossain', 'Bangladesh', 'All-rounder', 52),
      ('Dhananjaya Lakshan', 'Sri Lanka', 'All-rounder', 53),
      ('Shehan Jayasuriya', 'Sri Lanka', 'All-rounder', 54),
      ('Basir Ahamad', 'Nepal', 'All-rounder', 55),
      ('Pawan Sarraf', 'Nepal', 'All-rounder', 56),
      ('Bibek Yadav', 'Nepal', 'All-rounder', 57),
      ('Pratish GC', 'Nepal', 'All-rounder', 58),
      ('Shubham Ranjane', 'USA', 'All-rounder', 59),
      ('Saif Zaib', 'England', 'All-rounder', 60),
      ('Sandeep Lamichhane', 'Nepal', 'Bowler', 61),
      ('Rashid Khan', 'Afghanistan', 'Bowler', 62),
      ('Scott Kuggeleijn', 'New Zealand', 'Bowler', 63),
      ('Ruben Trumpelmann', 'Namibia', 'Bowler', 64),
      ('Lalit Rajbanshi', 'Nepal', 'Bowler', 65),
      ('Abinash Bohara', 'Nepal', 'Bowler', 66),
      ('Rijan Dhakal', 'Nepal', 'Bowler', 67),
      ('Usama Mir', 'Pakistan', 'Bowler', 68),
      ('Kamal Singh Airee', 'Nepal', 'Bowler', 69),
      ('Sher Malla', 'Nepal', 'Bowler', 70),
      ('Sagar Dhakal', 'Nepal', 'Bowler', 71),
      ('Bipin Khatri', 'Nepal', 'Bowler', 72),
      ('Aakash Chand', 'Nepal', 'Bowler', 73),
      ('Nandan Yadav', 'Nepal', 'Bowler', 74),
      ('Anil Kharel', 'Nepal', 'Bowler', 75),
      ('Shahab Alam', 'Nepal', 'Bowler', 76),
      ('Kishore Mahato', 'Nepal', 'Bowler', 77),
      ('Hasan Ali', 'Pakistan', 'Bowler', 78),
      ('Tilak Bhandari', 'Nepal', 'Bowler', 79),
      ('Subash Bhandari', 'Nepal', 'Bowler', 80)
    ) as players(name, country, role, preset_order)
    order by preset_order
  loop
    selected_player_id := null;
    selected_base_price := null;

    select player.id, player.base_price
    into selected_player_id, selected_base_price
    from public.players player
    where regexp_replace(lower(coalesce(player.country, '')), '[^a-z0-9]', '', 'g')
        = regexp_replace(lower(roster_row.country), '[^a-z0-9]', '', 'g')
      and (
        regexp_replace(lower(player.name), '[^a-z0-9]', '', 'g')
          = regexp_replace(lower(roster_row.name), '[^a-z0-9]', '', 'g')
        or regexp_replace(lower(player.name), '[^a-z0-9]', '', 'g')
          = regexp_replace(lower(split_part(roster_row.name, ' ', 1) || regexp_replace(roster_row.name, '^.* ', '')), '[^a-z0-9]', '', 'g')
        or regexp_replace(lower(roster_row.name), '[^a-z0-9]', '', 'g')
          = regexp_replace(lower(split_part(player.name, ' ', 1) || regexp_replace(player.name, '^.* ', '')), '[^a-z0-9]', '', 'g')
      )
    order by (
      regexp_replace(lower(player.name), '[^a-z0-9]', '', 'g')
      = regexp_replace(lower(roster_row.name), '[^a-z0-9]', '', 'g')
    ) desc, player.is_active desc, player.id
    limit 1;

    if selected_player_id is null then
      insert into public.players(name, photo_search_name, country, role, speciality, base_price)
      values (
        roster_row.name,
        roster_row.name,
        roster_row.country,
        roster_row.role,
        case when roster_row.role = 'Wicketkeeper-batter' then 'Wicketkeeper' else null end,
        500000
      )
      returning id, base_price into selected_player_id, selected_base_price;
    else
      update public.players
      set is_active = true,
          updated_at = statement_timestamp()
      where id = selected_player_id;
    end if;

    insert into public.player_preset_entries(preset_id, player_id, base_price, preset_order)
    values (preset_id, selected_player_id, selected_base_price, roster_row.preset_order);
  end loop;
end;
$$;
