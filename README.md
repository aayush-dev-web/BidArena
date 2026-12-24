# BidArena

**Build Your Squad. Own The Arena.** A mobile-first cricket auction platform built with React, TypeScript, Vite, Tailwind CSS and Supabase. It includes authentication, private rooms, team setup, an editable player pool, real-time bidding, server-authoritative budgets and auction settlement.

The supplied BidArena logo is preserved as-is at [`public/images/bidarena-logo.png`](./public/images/bidarena-logo.png) and used in the responsive app header, authentication/configuration screens, and favicon.

## Requirements

- Node.js 20.19+ or 22.12+ (required by the installed Vite release)
- npm
- A Supabase project

## Run locally

```powershell
npm install
Copy-Item .env.example .env.local
```

Edit `.env.local` and set your project URL and publishable/anon key:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY
```

The anon/publishable key is intended for browser use. **Never put a service-role key in a Vite environment variable or frontend source.** Restart Vite after changing environment variables.

Apply the database migration in the Supabase SQL Editor (or with the Supabase CLI):

```powershell
supabase init
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

The migrations are [`supabase/migrations/202612060001_bid_arena_phase1.sql`](./supabase/migrations/202612060001_bid_arena_phase1.sql), [`supabase/migrations/202612060002_profile_team_identity.sql`](./supabase/migrations/202612060002_profile_team_identity.sql), [`supabase/migrations/202612060003_user_feedback.sql`](./supabase/migrations/202612060003_user_feedback.sql), [`supabase/migrations/202612060004_fix_room_creation_policy.sql`](./supabase/migrations/202612060004_fix_room_creation_policy.sql), [`supabase/migrations/202612060005_create_room_securely.sql`](./supabase/migrations/202612060005_create_room_securely.sql), and [`supabase/migrations/202612060006_live_auction.sql`](./supabase/migrations/202612060006_live_auction.sql). The first creates the identity, room and team schema and policies. The second adds reusable team identity; the third adds private feedback; the fourth repairs room insert permissions; and the fifth creates rooms with the authenticated host set server-side. The sixth adds the player catalog and format statistics, room player pools, budgets, immutable purchases, bid history, auction state, participant-only read policies, atomic bid/control/settlement functions, and Realtime publication entries. Apply any migration that has not already been applied in the Supabase SQL Editor.

The seventh migration, [`supabase/migrations/202612070001_require_two_teams_to_start.sql`](./supabase/migrations/202612070001_require_two_teams_to_start.sql), requires at least two teams before an auction can start. The eighth migration, [`supabase/migrations/202612070002_announce_first_auction_player.sql`](./supabase/migrations/202612070002_announce_first_auction_player.sql), stages the opening player while the host starts the timer. The ninth migration, [`supabase/migrations/202612070003_fix_auction_player_flow_and_bids.sql`](./supabase/migrations/202612070003_fix_auction_player_flow_and_bids.sql), stages each next player and fixes the bid RPC's auction-state validation. Apply these after the first six migrations, in order.

The tenth migration, [`supabase/migrations/202612070004_realtime_communication.sql`](./supabase/migrations/202612070004_realtime_communication.sql), adds auction-page room/team chat, reactions, read state, moderation, reports, team chat membership, and private room presence. Apply it after the first nine migrations. It is additive to the existing auction schema.

The eleventh migration, [`supabase/migrations/202612070005_chat_message_replies.sql`](./supabase/migrations/202612070005_chat_message_replies.sql), adds secure reply references to room and private-team messages. Apply it after the tenth migration before using the reply controls.

The twelfth migration, [`supabase/migrations/202612070006_player_trading.sql`](./supabase/migrations/202612070006_player_trading.sql), adds host-controlled trading windows, private offers and counteroffers, negotiation chat, team approvals, reports, notifications, audit history, and atomic trade execution. Apply it after the eleventh migration before deploying the trading frontend. Migration [`202612090003_open_trading_after_auction.sql`](./supabase/migrations/202612090003_open_trading_after_auction.sql) later opens trading automatically after all auction lots are resolved, including unsold or removed players.

The thirteenth migration, [`supabase/migrations/202612070007_playing_xi_analysis.sql`](./supabase/migrations/202612070007_playing_xi_analysis.sql), adds host-controlled Playing XI rules, private team lineups, submission history, format-specific score weights, source metadata fields for player statistics, and room-visible team analyses. Apply it after the trading migration. Existing statistics retain unknown source fields as `NULL`; populate `data_source` and `source_url` only when verified attribution is available.

The fourteenth migration, [`supabase/migrations/202612070008_room_best_team_voting.sql`](./supabase/migrations/202612070008_room_best_team_voting.sql), adds private, room-scoped best-team votes. Each signed-in auction participant can vote once and change their vote; voting for their own team is allowed. Vote identities are not exposed, and the database verifies room membership and team-room matching before accepting votes. The voting panel is available after Playing XI submission. Apply the migration after the Phase 5 migration.

The fifteenth migration, [`supabase/migrations/202612070009_secure_admin_dashboard.sql`](./supabase/migrations/202612070009_secure_admin_dashboard.sql), enables the restricted admin console, feedback replies, user-facing announcements, database health summaries, and an admin audit trail. Admin access is checked by a server-side function against the confirmed Supabase Auth email `aayushfourth@gmail.com`; client-side routes are not the security boundary. Apply it after the voting migration.

The sixteenth migration, [`supabase/migrations/202612070010_admin_user_and_player_management.sql`](./supabase/migrations/202612070010_admin_user_and_player_management.sql), adds admin-only player create/edit/delete RPCs, searchable user account status, and audit records for account management. It refuses to delete players already referenced by auction or team history. Apply it after the secure admin dashboard migration.

The seventeenth migration, [`supabase/migrations/202612080001_auction_history_player_popularity.sql`](./supabase/migrations/202612080001_auction_history_player_popularity.sql), backfills completed auctions and automatically snapshots each participant's team and purchased players when a future auction completes. Users can review and delete their own history from the dashboard. It also adds admin-only completed-auction player usage insights and a popularity RPC used to recommend players to auction hosts. Apply it after the admin management migration.

The eighteenth migration, [`supabase/migrations/202612080002_admin_player_profiles.sql`](./supabase/migrations/202612080002_admin_player_profiles.sql), adds an admin-managed public player-photo bucket with admin-only upload/update/delete permissions, expanded player profile editing (age, batting hand, bowling style, role, speciality, country, and base price), and a searchable, paginated admin player listing covering the full catalog. Apply it after migration 17 before using photo uploads or the new profile fields.

The nineteenth migration, [`supabase/migrations/202612080003_gate_team_voting.sql`](./supabase/migrations/202612080003_gate_team_voting.sql), restricts best-team voting to the trading page and unlocks it only after the auction and trading phase are complete and the current participant has submitted their team's Playing XI with a captain and wicketkeeper. Both reading and casting votes are checked in the database. Apply it after migration 18.

The twentieth migration, [`supabase/migrations/202612080004_remove_player_outcome_chat_messages.sql`](./supabase/migrations/202612080004_remove_player_outcome_chat_messages.sql), stops auction player sold/unsold outcomes from being posted as system messages in room chat. Apply it after migration 19.

The auction reliability migration, [`supabase/migrations/202612090001_auction_reliability_and_custom_bids.sql`](./supabase/migrations/202612090001_auction_reliability_and_custom_bids.sql), makes bids server-validated against the latest auction state, supports custom bid amounts, prevents repeatedly re-auctioning unsold players, and allows room participants to start the bidding timer when a player is ready. It preserves the separate below-11-player re-auction flow. Apply it after all migrations through [`202612080006_guard_reauction_owner_bids.sql`](./supabase/migrations/202612080006_guard_reauction_owner_bids.sql).

The next migration, [`supabase/migrations/202612090003_open_trading_after_auction.sql`](./supabase/migrations/202612090003_open_trading_after_auction.sql), automatically opens the configured trading window when a completed auction has at least two teams and no active auction lots. Unsold or removed players do not prevent trading, but cannot be offered because trades still require current team ownership. It also opens eligible completed rooms that existed before this migration. Apply it after all preceding migrations.

The communication migration, [`supabase/migrations/202612090004_communication_unread_notifications.sql`](./supabase/migrations/202612090004_communication_unread_notifications.sql), adds per-user announcement read state and secure unread-count/read RPCs, and enables live announcement inserts for signed-in users through row-level security. It supports red unread badges and in-app notification pop-outs. Apply it after all preceding migrations before deploying the communication UI changes.

The admin entity-management migration, [`supabase/migrations/202612090005_admin_entity_management.sql`](./supabase/migrations/202612090005_admin_entity_management.sql), adds admin-checked auction and team create/delete functions and audit logging for those actions and account deletion. Deletion is restricted to empty waiting auction rooms and teams without auction/trade activity. Apply it after migration 202612090004.

The profile hero-photo migration, [`supabase/migrations/202612090006_profile_dashboard_hero_image.sql`](./supabase/migrations/202612090006_profile_dashboard_hero_image.sql), adds the user's optional dashboard hero image URL. Apply it after migration 202612090005 before using the profile photo control.

The player archive migration, [`supabase/migrations/202612090007_archive_players.sql`](./supabase/migrations/202612090007_archive_players.sql), adds reversible player archiving. Archived players are excluded from new auction selection while their existing auction, purchase, and lineup history remains available. Apply it after migration 202612090006.

The Playing XI eligibility migration, [`supabase/migrations/202612090008_allow_unsold_playing_xi.sql`](./supabase/migrations/202612090008_allow_unsold_playing_xi.sql), allows lineup drafts/submissions and best-team voting after an auction completes with sold, unsold, or removed lots, while still blocking rooms with queued/live lots or open/pending trades. Drafts can be saved while submissions are closed. Apply it after migration 202612090007.

The automatic Playing XI submission migration, [`supabase/migrations/202612090009_auto_open_playing_xi.sql`](./supabase/migrations/202612090009_auto_open_playing_xi.sql), automatically opens final submissions for a valid submit attempt once auction and trading prerequisites are met. The server still checks team access, player ownership, role rules, deadlines, and trade state. Apply it after migration 202612090008.

The no-self-voting migration, [`supabase/migrations/202612090010_prevent_self_team_votes.sql`](./supabase/migrations/202612090010_prevent_self_team_votes.sql), prevents team owners and authorized team members from voting for a team they own or manage. The database enforces the rule, the UI marks and disables those teams, and existing self-votes are removed. Apply it after migration 202612090009.

The voting lineup preview migration, [`supabase/migrations/202612090011_vote_playing_xi_previews.sql`](./supabase/migrations/202612090011_vote_playing_xi_previews.sql), lets eligible auction participants see each team's submitted Playing XI in a compact, scrollable preview on the voting cards. Drafts are not exposed, and the server restricts this data to room members who are eligible to vote. Apply it after migration 202612090010.

The admin cascade-delete migration, [`supabase/migrations/202612090012_admin_cascade_deletes.sql`](./supabase/migrations/202612090012_admin_cascade_deletes.sql), enables admins to permanently delete teams, auction rooms, and players regardless of history or room status. Linked bids, purchases, trades, lineups, analysis and room content are removed as appropriate; deleting a team during an active auction returns its sold players to unsold, and deleting a player from a submitted XI reopens that team's submission. Player archiving remains available as the reversible alternative. Apply it after migration 202612090011.

Sign in from the regular `/login` page. After successful Supabase Auth sign-in, the confirmed `aayushfourth@gmail.com` account is checked by the server-side admin function and routed to `/admin/dashboard`; other accounts continue to the regular app. The former `/admin/login` URL redirects to the shared login page. The admin settings page can change the signed-in administrator password after reauthentication through Supabase Auth; credentials are never stored in BidArena. User management can create accounts through the `admin-user-management` Edge Function, apply temporary Auth suspensions, permanently ban accounts, restore access, and delete accounts that own no auction rooms or teams and have no bids; account actions are audit-logged. Player management supports create/edit/archive/restore and portrait URLs; archiving removes a player from future auction selection while preserving linked history. Auction and team management support creation and confirmation-protected permanent deletion at any room status, including active auctions. **Never add the admin password or Supabase service-role key to source code or frontend environment variables.** Admin data listings and management controls are restricted to the authenticated admin console; public player catalog and portrait features remain available to app users. Feedback replies and announcements are also restricted to admin-verified database functions.

The live auction identifies A+ players using the bundled T20 player category data. Enable auction audio in the live-auction header to hear the supplied A+ sound for 2.70 seconds when an A+ player is introduced; featured portraits receive a red/orange animated splash. Sold and unsold results display the supplied stamp art over the player portrait and in the player list. The supplied sold audio plays immediately on sold results for 1.5 seconds; enable auction audio first to allow browser playback.

Deploy `admin-user-management` with `supabase functions deploy admin-user-management`. It uses the project’s server-side `SUPABASE_SERVICE_ROLE_KEY` and the configured `ALLOWED_ORIGINS` secret; never expose either in browser code.

Deploy this function again after updating the repository so the production account delete action is available. Apply migrations 202612090005 through 202612090012 in order (after all earlier migrations) before using the new admin entity controls, profile hero-photo option, player archive/restore and permanent-delete actions, automatic Playing XI submission, no-self-voting rule, vote lineup previews, and cascade deletion.

Deploy the secure analysis function with `supabase functions deploy team-analysis`. For Gemini explanations, save `GEMINI_API_KEY` as a Supabase Function secret and optionally set `GEMINI_MODEL` (default: `gemini-4-hydrogen`). If both providers are configured, Gemini is used; otherwise the function can use `OPENAI_API_KEY` and optional `OPENAI_MODEL` (default: `gpt-4o-mini`). Never add provider keys to a `VITE_` variable or commit them. Deterministic ratings remain available when no AI key is configured or a provider request fails; AI only explains server-calculated scores and cannot modify them.

After trading closes, the host opens **Playing XI** from the room lobby and may configure the deadline, lineup size, role requirements and per-format weights. Team owners and authorized managers select only players the team currently owns, arrange their batting order, assign captain, vice-captain and wicketkeeper, save drafts, and submit. Final submissions open automatically on the first valid submission attempt after auction and trading prerequisites are complete. The server validates ownership, room state, deadline, squad rules, unique players and leadership roles. Unsold/removed lots are allowed once the auction itself is complete. Submitting requests a deterministic analysis using statistics from only the room's match format. Eligible voters can compare each submitted XI's opening, middle-order, all-rounder, bowling and overall percentages; the highest overall rating leads the statistics-based ranking once every team has a submitted, analyzed XI. Optional Gemini/OpenAI explanations describe the ratings but do not change scores or determine match results. The Playing XI page also provides best-team voting once the participant's submitted lineup has a captain and wicketkeeper; users can change their vote, but cannot vote for teams they own or manage. Votes are private and only aggregate totals are shown. Wicketkeeping is assessed for role coverage only because verified keeping statistics are not currently available. Use the room lobby links to open both Phase 5 pages.

To test Phase 5, use a completed room with sold, unsold, or removed lots, a closed trading window and no pending offers. As the host, configure selection rules; as multiple team accounts, save drafts, submit valid and invalid lineups, and check the lock/deadline. Verify that submitted lineups cannot select players owned by another team, format changes use only matching stats, category weights total 100%, and analysis or rankings cannot be directly written by authenticated clients. After applying the voting migration, verify a room participant can vote once and change their vote to another team, while owners/managers cannot vote for teams they own or manage; aggregate totals remain visible and vote identities private. Nonparticipants and self-vote attempts must be rejected. Configure the AI secret only in Supabase Functions and verify the deterministic report still works without it.

### Phase 3 voice setup

Chat and voice controls are mounted only on the live-auction page. Voice uses LiveKit Cloud and is unavailable until both Edge Functions are deployed and their secrets are configured:

1. Create a LiveKit Cloud project and copy its WebSocket URL, API key, and API secret.
2. In the Supabase Dashboard, open **Edge Functions > Secrets** for this project and add `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, and `ALLOWED_ORIGINS`. `ALLOWED_ORIGINS` is a comma-separated list of the exact app origins, for example `https://your-production-domain.example,http://localhost:5173`. Do not add a trailing slash. Supabase supplies `SUPABASE_URL` and `SUPABASE_ANON_KEY` to Edge Functions.
3. Deploy the token and moderation functions:

   ```powershell
   supabase functions deploy voice-token --project-ref YOUR_PROJECT_REF
   supabase functions deploy voice-moderate --project-ref YOUR_PROJECT_REF
   ```

4. Configure the production and local origins as needed, then test room and private-team channels with separate participant accounts. Microphone permission is requested only after a user chooses to join voice.

Keep all LiveKit values and the service-role key in the Supabase secret store. Never use `VITE_` variables or commit these values. Removing a private team member revokes their database access first and then asks the moderation function to disconnect them from any active team voice session; if the disconnect fails, the UI reports that chat access was removed but voice moderation needs attention.

## Live auction

Room hosts open **Manage auction player pool** from the room lobby. They can import the bundled 2,873-player catalog (with only the available T20 totals), search and filter by player name, role, speciality and country, add or remove players, reorder the auction list, and create or edit custom players with separate T20/ODI/Test statistics. Shared **T20 by BidArena** contains 150 of the highest-ranked active catalog players, with extra coverage for batters/openers and middle-order/all-rounder options alongside wicketkeepers and bowlers/spinners. **ODI by BidArena** and **TEST by BidArena** include only active catalog players matching the supplied format lists; **NPL by BidArena** also adds any missing listed players to the catalog. Hosts can search presets by name before applying them. Imported player statistics remain blank when the source has no recorded value; the app does not fill missing ODI or Test data with estimates.

The host starts the auction from the lobby hero after at least two teams are created and one or more players are queued. The lobby button remains disabled until those requirements are met, and the seventh migration enforces the two-team rule in the database. For each player, the host starts the bidding timer directly; no spoken player introduction is used. All bids are submitted to `place_auction_bid`, which derives the only valid next amount from database state, locks the auction row, checks timer, team ownership, budget, bid increment and squad limits, then records the accepted bid and resets the server timestamp. The client never writes auction state, bid history, purchases or team spending directly. Room members receive updates through Supabase Realtime and refresh state when reconnecting.

Select **Enable audio** to hear a double-tone tick once per second during countdowns. The timer and bid settlement are authoritative on the server.

For automatic settlement even when no bidders are connected, deploy the included `server/auction-worker.mjs` as a persistent Render Background Worker. The [`render.yaml`](./render.yaml) Blueprint includes both the static frontend and this worker. In Render, set the worker's `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` environment variables from the Supabase project settings; never put the service-role key in the frontend or share it in chat.

The worker calls a service-role-only database function every second. Keep `SUPABASE_SERVICE_ROLE_KEY` only in the worker's private environment; never set it as a `VITE_` variable. The live client also requests an idempotent, expiry-checked settlement when its display timer reaches zero, so the database remains authoritative if the worker has not been deployed yet.

Player import is performed by a room host from the setup page after the migration is applied. It writes the bundled player records to the shared catalog in batches; it does not add every player to a room's auction pool automatically.

In Supabase **Authentication > URL Configuration**, set the local site URL to `http://localhost:5173` and add these redirect URLs:

- `http://localhost:5173/dashboard` (Google OAuth)
- `http://localhost:5173/update-password` (password recovery)

For Google sign-in, enable the Google provider under **Authentication > Providers** and configure its OAuth client credentials and authorized redirect URL as instructed by Supabase.

Supabase's default email service sends its standard confirmation and recovery links and does not allow custom sender branding or templates. BidArena accepts those links while also supporting one-time email codes. To send a code and brand messages as BidArena, first configure a trusted provider under **Authentication > Emails > SMTP Settings**. Supabase's default email service is rate-limited and intended for testing.

For Gmail SMTP, enable 2-Step Verification on the sender Google account and create a Google **App Password**. In Supabase's SMTP form, use:

- Sender name: `BidArena`
- Sender email: the same Gmail address used for SMTP
- Host: `smtp.gmail.com`
- Port: `465`
- Username: the full Gmail address
- Password: the Google App Password (not the normal Google account password)

Enter the App Password only in Supabase's SMTP settings; do not put it in this repository or share it in chat. Google may restrict this option for some Workspace accounts or security policies.

After enabling custom SMTP, open **Authentication > Emails > Templates** and update both **Confirm sign up** and **Reset password** to display the one-time token, for example:

```html
<h2>Confirm your BidArena account</h2>
<p>Enter this 6-digit code in BidArena to verify your email:</p>
<p style="font-size: 24px; font-weight: bold; letter-spacing: 6px">{{ .Token }}</p>
```

Use the same code body for **Reset password**, changing the heading to `Reset your BidArena password` and the paragraph to `Enter this 6-digit code in BidArena to reset your password:`. Set the subject lines to `Confirm your BidArena account` and `Reset your BidArena password`, respectively. Keep the `{{ .Token }}` template variable intact and remove the default confirmation URL from both templates. The app verifies signup codes with Supabase's `signup` OTP type and password-reset codes with its `recovery` OTP type; recovery then lets the user set a new password. Until custom SMTP and code templates are enabled, users can complete signup and password recovery through Supabase's default email links.

Then start the app:

```powershell
npm run dev
```

Production validation/build:

```powershell
npm run build
npm run lint
```

If Supabase credentials are missing, the app shows a setup screen. It does not supply fake accounts, sample rooms, or local-storage substitutes.

## Deploy to Render (static site)

This repository includes [`render.yaml`](./render.yaml), a Render Blueprint for a static Vite site. It builds with `npm install && npm run build`, publishes `dist`, and rewrites every route to `/index.html` so React Router routes such as `/rooms/:id`, `/profile`, and `/trades` work on direct visits and refreshes. The Blueprint requests the two Supabase values as private build-time environment variables.

1. Push this repository to a Git provider connected to Render.
2. In Render, choose **New > Blueprint** and select the repository containing `render.yaml`.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` when prompted. These are embedded by Vite at build time; redeploy after changing them. Use only the Supabase publishable/anon key, never the service-role key.
4. Apply the Supabase migration and enable/configure Auth providers as described above.
5. After Render assigns the site URL, in Supabase **Authentication > URL Configuration**, set the production Site URL to `https://YOUR-SITE.onrender.com` and add redirect URLs `https://YOUR-SITE.onrender.com/dashboard` and `https://YOUR-SITE.onrender.com/update-password`. Also retain the local redirect URLs for development.
6. Configure the Google OAuth provider with the Supabase callback URL and add your production app URL to the provider's authorized origins as required by Google/Supabase.
7. Open the Render URL and verify sign-up, email confirmation, sign-in, room creation, joining, lobby, and profile upload. With credentials unset, the deployment intentionally displays the Supabase setup state instead of mock content.

You can alternatively create a **Static Site** in Render manually with build command `npm install && npm run build`, publish directory `dist`, and a rewrite rule from `/*` to `/index.html`. The same two `VITE_` variables must be present in the Render build environment.

### Responsive navigation

On phones, the fixed bottom bar includes **Home, Auctions, Players, Trades, Teams, Profile, and Help**; the desktop sidebar uses the same destinations.

### Player trading (Phase 4)

Open **Trades** from navigation to select one of your auction rooms. Trading opens automatically after auction completion when at least two teams are present and trading is enabled; unsold players do not need to be purchased, and are not tradable. The host can disable/re-enable trading, set a 5-minute-to-24-hour duration, and close or reopen the window. Room members can build multi-player offers with cash in either direction, counter proposals, privately discuss each proposal, and review their trade history. The host can review reported trades and suspend or restore a team owner's or authorized manager's trading access.

Every write is handled by an authenticated database function. The server verifies room and team membership, window state, current player ownership, conflicting offers, cash available after the proposed net transfer, and both squads' configured size limits. Accepting an offer records both teams' approvals and transfers player ownership and cash balances in one database transaction. Original `team_purchases.purchase_price` values remain unchanged; `trade_cash_balance` records only net trade cash and is included in displayed available purses. Negotiation messages are visible only to authorized members of the two teams, while room members can view completed-trade history.

To test trading, use a completed room with two teams and purchased players owned by each team. Apply the migrations, sign in with both team accounts, verify the trading window opens automatically, send an offer, counter it from the other account, then accept the final terms. Verify the current team on each purchase, both available purses, the approval rows, the completed-trade snapshot, and that an unrelated room participant cannot read the private negotiation messages. Also test a cash amount that would make a purse negative and a player exchange that would break the configured squad size; both must be rejected without changing either team.

### Player directory and portraits

The Players page loads **2,873 profiles** from `public/data/cricket-players.csv`: players with at least 20 recorded appearances in the available [Cricsheet T20/IT20 archive](https://cricsheet.org/downloads/), plus curated historic legends who fall below that appearance threshold, including Sunil Gavaskar, Kapil Dev, Viv Richards, Wasim Akram, Ian Botham, Javed Miandad, and Brian Lara. This covers international and franchise participants from Nepal, India, Pakistan, Australia, the United States, Sri Lanka, Bangladesh, West Indies, New Zealand, and other teams. Search and filter by name, country, role, and auction category; the directory is paginated so the full pool does not render in one long page. Historic profiles without T20 appearances have no invented T20 statistics.

`public/data/cricket-player-stats-t20.json` contains batting and bowling totals aggregated from the covered men's T20 and IT20 ball-by-ball matches, with identities cross-referenced through the Cricsheet [people register](https://cricsheet.org/register/). Category tiers use available batting and bowling performance, with A+ curated for top global players across specialties. **A+ contains 20 players: five batters, three wicketkeepers, five all-rounders, and seven bowlers (four fast bowlers and three spinners)**, including Sachin Tendulkar, MS Dhoni, Kumar Sangakkara, Hardik Pandya, Ravindra Jadeja, Lasith Malinga, and Jasprit Bumrah. A+ starts at ₹5 crore with ₹50 lakh raises; A at ₹2 crore with ₹50 lakh raises; B at ₹1 crore with ₹25 lakh raises; and C at ₹50 lakh with ₹15 lakh raises.

Player display names favor the recognizable cricket name over a formal multi-part name, using Cricsheet and ESPN records where available. Names are shortened only when the source provides enough identity detail; otherwise the source name is retained. These are **Cricsheet-covered match totals**, not guaranteed complete all-T20 career records: coverage varies by competition. Batting average is runs divided by dismissals; bowling economy uses legal balls, and bowling average uses runs conceded per credited wicket. The snapshot uses the archive downloaded on 4 December 2026 (10,972 T20 plus 240 IT20 matches). Archive-derived profiles below the 20-appearance threshold are excluded unless they are among the curated historic profiles. Cricsheet's match data and register require ODC-By attribution; retain the Cricsheet source and license attribution when redistributing this derived data. The 176 player portraits supplied in the project `player photo` folder are copied to `public/player-photos`, matched by normalized player name and prioritized in the player directory, team selection and live auction. Players without a supplied portrait continue to use a credited Wikimedia Commons photo when one is available.

## Implemented in Phase 1

- Supabase email/password sign-up and sign-in, 6-digit email OTP verification for signup and password recovery, Google OAuth, persistent sessions, sign-out, and password update.
- Protected authenticated routes and public authentication routes.
- Help & Support guide with room instructions and rules, plus a signed-in feedback form for reviews, complaints, and suggestions.
- User profile name/username editing, unique username validation, account date/email display, avatar upload, and a reusable team name/badge that pre-fills room team creation.
- A concise home dashboard, dedicated auction and team pages, and honest empty and error states backed by the signed-in user's real Supabase data.
- Create configured T20, ODI, and Test rooms; the database generates an 8-character invite code and adds the host as a participant.
- Room-code lookup that previews the host, format, participant count and available capacity before joining.
- Join waiting rooms through an atomic Supabase RPC; duplicate, full, and unavailable rooms are rejected server-side.
- Room lobby with participants, teams, room configuration, code copy, and Realtime updates.
- Host-only waiting-room setting changes and participant removal. Removal is blocked if the participant still owns a team.
- One team per participant per room, unique room-local team names, team badge upload, and owner-controlled team edit/deletion while waiting.
- RLS and storage access policies; image uploads are limited to image types and 5 MB.
- Player trading is marked as a future feature with a dedicated coming-soon destination. No live-auction simulation or fictional activity is included.

## Data and security notes

- Every query uses the signed-in Supabase client; authorization is enforced by PostgreSQL RLS and restricted column grants, not only UI checks.
- Room lookup and join are authenticated RPCs. The join RPC locks the room row while checking capacity to prevent concurrent overbooking.
- A room's capacity counts participants; each participant may own at most one team in that room. Team names are case-insensitively unique per room.
- The profile email is synchronized from Supabase Auth and intentionally not exposed through profile column grants; the signed-in user's email is read from the Auth session.
- Avatar/team image buckets are public-read so saved image URLs can render; only a user can upload, replace or delete files inside their own user-id folder.
- The lobby uses Supabase Realtime for room, membership and team changes. Enable Realtime for the project if it is not already enabled.

## Future phases

Phase 2 provides the player catalog and format statistics, auction setup and player pools, live bidding and countdowns, sold/unsold outcomes, team budget accounting, bid history, realtime updates, and optional automatic settlement through the worker above. Phase 2 requires the migrations in order and the worker environment variables to be configured before production use.

Phase 1–5 now cover authentication, rooms, auctions, chat and voice, player trading, Playing XI selection, deterministic format-specific team analysis, and optional AI-generated explanations. Apply the numbered Supabase migrations and deploy the required Edge Functions before testing the features that depend on them.
