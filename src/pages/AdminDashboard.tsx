import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import {
  Activity, Ban, Bell, ChartNoAxesColumnIncreasing, Check, ChevronRight, Clock3,
  Database, Gavel, ImagePlus, LayoutDashboard, LogOut, MessageSquareText, Pencil,
  Plus, RefreshCw, Search, Settings, Shield, ShieldCheck, Trash2, Trophy,
  UserPlus, UserRoundCheck, Users, UsersRound,
} from 'lucide-react'
import { Alert, Button } from '../components/UI'
import { PageLoading } from '../components/Layout'
import { useAuth } from '../context/AuthContext'
import { readableError } from '../lib/utils'
import { supabase } from '../lib/supabase'
import { getLocalPlayerPhoto } from '../services/playerPhotos'
import {
  assignAdminAuctionHost, createAdminAuction, createAdminPlayerPreset, createAdminTeam, deleteAdminAnnouncement, deleteAdminAuction,
  archiveAdminPlayer, deleteAdminPlayer, deleteAdminTeam, getAdminDashboardData, getAdminEntityOptions, manageAdminUser,
  publishAdminAnnouncement, replyToFeedback, saveAdminPlayer, type AdminPlayerInput,
  restoreAdminPlayer, type AdminEntityOptions, type AdminRecord, type AdminSection,
} from '../services/admin'
import './Admin.css'

const sections: Array<{ id: AdminSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'users', label: 'User management', icon: Users },
  { id: 'players', label: 'Player management', icon: Shield },
  { id: 'presets', label: 'Player presets', icon: UsersRound },
  { id: 'auctions', label: 'Auction management', icon: Gavel },
  { id: 'teams', label: 'Team management', icon: UsersRound },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'feedback', label: 'Feedback inbox', icon: MessageSquareText },
  { id: 'health', label: 'Database management', icon: Database },
  { id: 'settings', label: 'Platform settings', icon: Settings },
  { id: 'audit', label: 'Audit logs', icon: Activity },
]
const adminPlayerPageSize = 50

type OverviewData = {
  stats: Record<string, number>
  room_activity: Array<{ date: string; rooms: number; users: number }>
  recent_feedback: AdminRecord[]
  recent_rooms: AdminRecord[]
  player_usage?: unknown
  player_usage_error?: string | null
}

const columns: Record<string, Array<[string, string]>> = {
  users: [['full_name', 'Name'], ['email', 'Email'], ['username', 'Username'], ['room_count', 'Rooms'], ['team_count', 'Teams'], ['created_at', 'Joined']],
  players: [['name', 'Player'], ['country', 'Country'], ['age', 'Age'], ['batting_hand', 'Batting hand'], ['bowling_style', 'Bowling style'], ['role', 'Role'], ['speciality', 'Speciality'], ['formats_count', 'Formats'], ['base_price', 'Base price']],
  auctions: [['room_name', 'Room'], ['room_code', 'Code'], ['host_name', 'Host'], ['host_email', 'Host email'], ['status', 'Status'], ['match_format', 'Format'], ['participant_count', 'Participants'], ['team_count', 'Teams'], ['player_count', 'Players'], ['created_at', 'Created']],
  teams: [['team_name', 'Team'], ['owner_name', 'Owner'], ['owner_email', 'Owner email'], ['room_name', 'Auction room'], ['room_status', 'Room status'], ['player_count', 'Players'], ['created_at', 'Created']],
  audit: [['action', 'Action'], ['entity_type', 'Area'], ['actor_email', 'Admin'], ['details', 'Details'], ['created_at', 'Time']],
}

const sectionTitles: Record<AdminSection, string> = {
  overview: 'Dashboard overview',
  users: 'User management',
  players: 'Player management',
  presets: 'Player presets',
  auctions: 'Auction management',
  teams: 'Team management',
  notifications: 'Notifications',
  feedback: 'Feedback inbox',
  health: 'Database management',
  settings: 'Platform settings',
  audit: 'Audit logs',
}

function isAdminSection(value?: string): value is AdminSection {
  return sections.some(section => section.id === value)
}

function records(value: unknown): AdminRecord[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'object' && item !== null) as AdminRecord[] : []
}

function dateLabel(value: unknown) {
  if (typeof value !== 'string') return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function display(value: unknown) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function objectValue(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

export default function AdminDashboard() {
  const { section: sectionParam } = useParams()
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const section = sectionParam === 'dashboard' || !isAdminSection(sectionParam) ? 'overview' : sectionParam
  const [data, setData] = useState<unknown>(null)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [playerPage, setPlayerPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [announcementTitle, setAnnouncementTitle] = useState('')
  const [announcementMessage, setAnnouncementMessage] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 250)
    return () => window.clearTimeout(timer)
  }, [search])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const result = await getAdminDashboardData(section, query, {
        offset: playerPage * adminPlayerPageSize,
        limit: adminPlayerPageSize,
      })
      setData(result)
      setError('')
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setLoading(false)
    }
  }, [playerPage, query, section])

  useEffect(() => { void load() }, [load])

  const logout = async () => {
    setBusy(true)
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
    }
  }

  const publish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await publishAdminAnnouncement(announcementTitle, announcementMessage)
      setAnnouncementTitle('')
      setAnnouncementMessage('')
      setNotice('Announcement published to signed-in BidArena users.')
      await load()
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
    }
  }

  const removeAnnouncement = async (id: string) => {
    if (!window.confirm('Delete this announcement for all users?')) return
    setBusy(true)
    setError('')
    try {
      await deleteAdminAnnouncement(id)
      setNotice('Announcement deleted.')
      await load()
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
    }
  }

  const runAdminMutation = async (action: () => Promise<void>, message: string): Promise<boolean> => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      setNotice(message)
      await load()
      return true
    } catch (reason) {
      setError(readableError(reason))
      return false
    } finally {
      setBusy(false)
    }
  }

  const overview = data as OverviewData | null
  const list = useMemo(
    () => section === 'players' || section === 'presets' ? records(objectValue(data)?.items) : records(data),
    [data, section],
  )
  const playerTotal = section === 'players' || section === 'presets' ? Number(objectValue(data)?.total ?? 0) : 0
  if (sectionParam && sectionParam !== 'dashboard' && !isAdminSection(sectionParam)) return <Navigate to="/admin/dashboard" replace />

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Link className="admin-brand" to="/admin/dashboard"><img src="/images/bidarena-logo.png" alt="BidArena" /><span>ADMIN CONSOLE</span></Link>
        <nav aria-label="Admin navigation">
          {sections.map(item => {
            const Icon = item.icon
            return <Link key={item.id} to={`/admin/${item.id}`} onClick={() => setPlayerPage(0)} className={section === item.id ? 'is-active' : ''}>
              <Icon size={17} /><span>{item.label}</span>{section === item.id && <ChevronRight size={14} />}
            </Link>
          })}
        </nav>
        <div className="admin-sidebar-promo"><Trophy size={30} /><strong>Build a bigger<br />cricket community.</strong><span>Tools for a fairer arena.</span></div>
      </aside>

      <header className="admin-topbar">
        <label className="admin-search"><Search size={16} /><input value={search} onChange={event => { setPlayerPage(0); setSearch(event.target.value) }} placeholder="Search users, players, rooms..." /></label>
        <div className="admin-topbar-user"><span className="admin-avatar">A</span><span><strong>Admin</strong><small>{user?.email}</small></span><button type="button" onClick={() => void logout()} disabled={busy} aria-label="Sign out"><LogOut size={16} /></button></div>
      </header>

      <main className="admin-main">
        <div className="admin-page-heading">
          <div><span className="eyebrow">BIDARENA CONTROL ROOM</span><h1>{section === 'overview' ? <>Welcome back, <span>Admin!</span></> : sectionTitles[section]}</h1><p>{section === 'overview' ? "Here's what's happening on BidArena today." : `${sectionTitles[section]} · live data from your BidArena project.`}</p></div>
          <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={15} />Refresh</Button>
        </div>
        {error && <Alert>{error}<button type="button" className="text-button" onClick={() => void load()}>Retry</button></Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        {loading && !data ? <PageLoading label="Loading admin dashboard..." /> : (
          <>
            {section === 'overview' && overview && <Overview data={overview} search={search} />}
            {section === 'users' && <UserManagement
              rows={list}
              loading={loading}
              busy={busy}
              onCreate={(email, password, fullName) => runAdminMutation(
                () => manageAdminUser({ action: 'create', email, password, full_name: fullName }),
                'User created successfully.',
              )}
              onAction={(userId, action, durationHours) => runAdminMutation(
                () => manageAdminUser(action === 'suspend'
                  ? { action, user_id: userId, duration_hours: durationHours }
                  : { action, user_id: userId }),
                action === 'suspend' ? 'User suspended.' : action === 'ban' ? 'User permanently banned.' : action === 'delete' ? 'User deleted.' : 'User access restored.',
              )}
            />}
            {section === 'presets' && <PlayerPresetManagement
              data={data}
              rows={list}
              total={playerTotal}
              page={playerPage}
              pageSize={adminPlayerPageSize}
              search={search}
              onSearch={value => { setPlayerPage(0); setSearch(value) }}
              onPageChange={setPlayerPage}
              loading={loading}
              busy={busy}
              onCreate={(name, playerIds) => runAdminMutation(
                () => createAdminPlayerPreset(name, playerIds),
                'Shared player preset created. All users can now apply it to their auctions.',
              )}
            />}
            {section === 'players' && <PlayerManagement
              rows={list}
              total={playerTotal}
              page={playerPage}
              pageSize={adminPlayerPageSize}
              onPageChange={setPlayerPage}
              loading={loading}
              busy={busy}
              onSave={(playerId, player) => runAdminMutation(
                () => saveAdminPlayer(playerId, player),
                playerId ? 'Player updated.' : 'Player added.',
              )}
              onArchive={playerId => runAdminMutation(
                () => archiveAdminPlayer(playerId),
                'Player archived and removed from future auctions.',
              )}
              onDelete={(playerId, photoUrl) => runAdminMutation(
                () => deleteAdminPlayer(playerId, photoUrl),
                'Player and all linked auction, trade, and Playing XI history permanently deleted.',
              )}
              onRestore={playerId => runAdminMutation(
                () => restoreAdminPlayer(playerId),
                'Player restored to the active catalog.',
              )}
            />}
            {['auctions', 'teams', 'audit'].includes(section) && (
              <DataTable
                section={section}
                rows={list}
                search={search}
                loading={loading}
                busy={busy}
                onCreateAuction={section === 'auctions'
                  ? input => runAdminMutation(() => createAdminAuction(input), 'Auction room created.')
                  : undefined}
                onCreateTeam={section === 'teams'
                  ? input => runAdminMutation(() => createAdminTeam(input), 'Team created.')
                  : undefined}
                onDelete={section === 'auctions'
                  ? id => runAdminMutation(() => deleteAdminAuction(id), 'Auction room deleted.')
                  : section === 'teams'
                    ? id => runAdminMutation(() => deleteAdminTeam(id), 'Team deleted.')
                    : undefined}
                onAssignHost={section === 'auctions'
                  ? (id, hostId) => runAdminMutation(() => assignAdminAuctionHost(id, hostId), 'Auction host assigned.')
                  : undefined}
                loadOptions={getAdminEntityOptions}
              />
            )}
            {section === 'feedback' && (
              <div className="admin-feedback-list">
                {list.length === 0 ? <EmptyState icon={<MessageSquareText />} title="No feedback found" text="New feedback from users will appear here." /> : list.map(item => (
                  <FeedbackCard key={display(item.id)} item={item} busy={busy} onReply={async (reply, status) => {
                    setBusy(true)
                    setError('')
                    setNotice('')
                    try {
                      await replyToFeedback(String(item.id), reply, status)
                      setNotice('Reply sent. The user can see it in Help & Support.')
                      await load()
                    } catch (reason) {
                      setError(readableError(reason))
                    } finally {
                      setBusy(false)
                    }
                  }} />
                ))}
              </div>
            )}
            {section === 'notifications' && <section className="admin-card">
              <div className="admin-card-heading"><div><span className="eyebrow">PLATFORM ANNOUNCEMENTS</span><h2>Send a notification to users</h2><p>Published announcements appear in the signed-in BidArena notification menu.</p></div></div>
              <form className="admin-announcement-form" onSubmit={event => void publish(event)}>
                <label>Title<input value={announcementTitle} onChange={event => setAnnouncementTitle(event.target.value)} minLength={3} maxLength={100} required /></label>
                <label>Message<textarea value={announcementMessage} onChange={event => setAnnouncementMessage(event.target.value)} minLength={3} maxLength={2000} rows={4} required /></label>
                <Button type="submit" loading={busy}><Plus size={15} />Publish announcement</Button>
              </form>
              <div className="admin-announcement-list">{list.map(item => <article key={display(item.id)}>
                <div><strong>{display(item.title)}</strong><p>{display(item.message)}</p><small>{dateLabel(item.created_at)}</small></div>
                <button type="button" className="admin-icon-button is-danger" onClick={() => void removeAnnouncement(String(item.id))} disabled={busy} aria-label="Delete announcement"><Trash2 size={16} /></button>
              </article>)}</div>
            </section>}
            {section === 'health' && <HealthPanel data={data} />}
            {section === 'settings' && <SettingsPanel data={data} email={user?.email ?? ''} />}
          </>
        )}
        <footer className="admin-footer"><ShieldCheck size={14} /> Admin actions are authenticated and recorded · Signed in as {user?.email}</footer>
      </main>
    </div>
  )
}

function Overview({ data, search }: { data: OverviewData; search: string }) {
  const statCards = [
    ['Total users', data.stats?.users ?? 0, Users],
    ['Total players', data.stats?.players ?? 0, Shield],
    ['Auction rooms', data.stats?.rooms ?? 0, Gavel],
    ['Total teams', data.stats?.teams ?? 0, Trophy],
    ['Active rooms', data.stats?.active_rooms ?? 0, Activity],
    ['Open feedback', data.stats?.open_feedback ?? 0, MessageSquareText],
  ] as const
  const maxActivity = Math.max(1, ...((data.room_activity ?? []).flatMap(item => [item.users, item.rooms])))
  const playerUsage = objectValue(data.player_usage)
  const usageSummary = objectValue(playerUsage?.summary)
  const normalizedSearch = search.trim().toLowerCase()
  const matchesSearch = (player: AdminRecord) => !normalizedSearch
    || `${display(player.name)} ${display(player.country)} ${display(player.role)}`.toLowerCase().includes(normalizedSearch)
  const popularPlayers = records(playerUsage?.popular).filter(matchesSearch)
  const unusedPlayers = records(playerUsage?.unused).filter(matchesSearch)
  return (
    <>
      <div className="admin-stat-grid">{statCards.map(([label, value, Icon], index) => <article className={`admin-stat-card admin-stat-${index}`} key={label}>
        <span><Icon size={18} /></span><small>{label}</small><strong>{Number(value).toLocaleString()}</strong>
      </article>)}</div>
      <section className="admin-card admin-player-usage-card">
        <div className="admin-card-heading"><div><span className="eyebrow">COMPLETED AUCTIONS</span><h2>Player usage</h2><p>Usage counts are completed auctions where a player was in the pool; sold counts are auctions where they were bought.</p></div><Trophy size={19} /></div>
        <div className="admin-player-usage-summary">
          <span><small>Players used</small><strong>{display(usageSummary?.used_players ?? 0)}</strong></span>
          <span><small>Never used</small><strong>{display(usageSummary?.unused_players ?? 0)}</strong></span>
          <span><small>Player catalog</small><strong>{display(usageSummary?.total_players ?? 0)}</strong></span>
        </div>
        {data.player_usage_error && <p className="admin-player-usage-error">Player usage insights are unavailable: {data.player_usage_error}</p>}
        <div className="admin-player-usage-columns">
          <div><h3>Most used players ({popularPlayers.length})</h3>
            {popularPlayers.length
              ? popularPlayers.map(player => <PlayerUsageRow key={display(player.id)} player={player} />)
              : <p className="admin-player-usage-empty">{normalizedSearch ? 'No used players match this search.' : 'No completed auctions have player usage data yet.'}</p>}
          </div>
          <div><h3>Not used in completed auctions ({unusedPlayers.length})</h3>
            {unusedPlayers.length
              ? unusedPlayers.map(player => <PlayerUsageRow key={display(player.id)} player={player} />)
              : <p className="admin-player-usage-empty">{normalizedSearch ? 'No unused players match this search.' : 'Every player has appeared in a completed auction.'}</p>}
          </div>
        </div>
      </section>
      <div className="admin-content-grid">
        <section className="admin-card admin-analytics-card">
          <div className="admin-card-heading"><div><span className="eyebrow">LAST 14 DAYS</span><h2>Platform activity</h2><p>Daily new accounts and auction rooms.</p></div><ChartNoAxesColumnIncreasing size={19} /></div>
          <div className="admin-chart" role="img" aria-label="Daily new users and auction rooms for the last two weeks">
            {(data.room_activity ?? []).map(item => <div className="admin-chart-day" key={item.date} title={`${item.date}: ${item.users} users, ${item.rooms} rooms`}>
              <span className="admin-chart-bars"><i style={{ height: `${Math.max(3, item.users / maxActivity * 100)}%` }} /><b style={{ height: `${Math.max(3, item.rooms / maxActivity * 100)}%` }} /></span>
              <small>{item.date.slice(5)}</small>
            </div>)}
          </div>
          <div className="admin-chart-legend"><span><i /> New users</span><span><i /> New rooms</span></div>
        </section>
        <section className="admin-card admin-quick-actions">
          <div className="admin-card-heading"><div><span className="eyebrow">QUICK ACTIONS</span><h2>Admin workspace</h2></div><Gavel size={19} /></div>
          <div className="admin-quick-grid">          {sections.filter(item => ['feedback', 'players', 'presets', 'users', 'auctions', 'teams', 'notifications'].includes(item.id)).map(item => {
            const Icon = item.icon
            return <Link to={`/admin/${item.id}`} key={item.id}><Icon size={21} /><strong>{item.label}</strong></Link>
          })}</div>
        </section>
        <section className="admin-card admin-recent-card">
          <div className="admin-card-heading"><div><span className="eyebrow">RECENT ACTIVITY</span><h2>Latest feedback</h2></div><Link to="/admin/feedback">View inbox <ChevronRight size={14} /></Link></div>
          {(data.recent_feedback ?? []).length === 0 ? <EmptyState icon={<MessageSquareText />} title="No feedback yet" text="Feedback from users will appear here." /> : (data.recent_feedback ?? []).map(item => <div className="admin-activity-row" key={display(item.id)}><span className="admin-activity-icon"><MessageSquareText size={15} /></span><span><strong>{display(item.user_name)} · {display(item.category)}</strong><small>{display(item.message)}</small></span><time>{dateLabel(item.created_at)}</time></div>)}
        </section>
        <section className="admin-card admin-recent-card">
          <div className="admin-card-heading"><div><span className="eyebrow">AUCTION ROOMS</span><h2>Recently created</h2></div><Link to="/admin/auctions">View all <ChevronRight size={14} /></Link></div>
          {(data.recent_rooms ?? []).length === 0 ? <EmptyState icon={<Gavel />} title="No rooms yet" text="New auction rooms will appear here." /> : (data.recent_rooms ?? []).map(item => <div className="admin-activity-row" key={display(item.id)}><span className="admin-activity-icon is-blue"><Gavel size={15} /></span><span><strong>{display(item.room_name)}</strong><small>{display(item.match_format)} · {display(item.status)}</small></span><time>{dateLabel(item.created_at)}</time></div>)}
        </section>
      </div>
    </>
  )
}

function PlayerUsageRow({ player }: { player: AdminRecord }) {
  const image = (typeof player.photo_url === 'string' ? player.photo_url : '') || getLocalPlayerPhoto(display(player.name))
  return <div className="admin-player-usage-row">
    <span className="admin-player-usage-photo">{image ? <img src={image} alt="" loading="lazy" /> : <Shield size={14} />}</span>
    <span><strong>{display(player.name)}</strong><small>{display(player.country)} · {display(player.role)}</small></span>
    <small>{display(player.auction_count)} auctions · {display(player.sold_count)} sold</small>
  </div>
}

function UserManagement({
  rows, loading, busy, onCreate, onAction,
}: {
  rows: AdminRecord[]
  loading: boolean
  busy: boolean
  onCreate: (email: string, password: string, fullName: string) => Promise<boolean>
  onAction: (userId: string, action: 'suspend' | 'ban' | 'restore' | 'delete', durationHours: number) => Promise<boolean>
}) {
  const [formOpen, setFormOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const [durationHours, setDurationHours] = useState(24)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (await onCreate(email, password, fullName)) {
      setEmail('')
      setFullName('')
      setPassword('')
      setFormOpen(false)
    }
  }
  const createAction = (userId: string, action: 'suspend' | 'ban' | 'restore' | 'delete') => {
    if (action === 'ban' && !window.confirm('Permanently ban this account? The user will be unable to sign in.')) return
    if (action === 'suspend' && !window.confirm(`Suspend this account for ${durationHours} hour(s)?`)) return
    if (action === 'delete' && !window.confirm('Permanently delete this account? Accounts with auction ownership or bidding activity cannot be deleted.')) return
    void onAction(userId, action, durationHours)
  }

  return <div className="admin-management-stack">
    <section className="admin-card">
      <div className="admin-card-heading">
        <div><span className="eyebrow">ACCOUNT CONTROLS</span><h2>User management</h2><p>Create accounts, suspend or ban access, restore users, and delete accounts with no auction activity.</p></div>
        <Button type="button" onClick={() => setFormOpen(value => !value)}><UserPlus size={15} />{formOpen ? 'Cancel' : 'Add user'}</Button>
      </div>
      {formOpen && <form className="admin-user-create-form" onSubmit={event => void submit(event)}>
        <label>Full name<input value={fullName} onChange={event => setFullName(event.target.value)} minLength={1} maxLength={80} required autoComplete="name" /></label>
        <label>Email address<input type="email" value={email} onChange={event => setEmail(event.target.value)} maxLength={254} required autoComplete="email" /></label>
        <label>Temporary password<input type="password" value={password} onChange={event => setPassword(event.target.value)} minLength={8} maxLength={128} required autoComplete="new-password" /><small>At least 8 characters. The password is sent securely to Supabase Auth and is never saved in BidArena.</small></label>
        <Button type="submit" loading={busy} disabled={busy}><UserPlus size={14} />Create account</Button>
      </form>}
    </section>
    <section className="admin-card admin-table-card">
      <div className="admin-card-heading"><div><span className="eyebrow">AUTHENTICATED ACCOUNTS</span><h2>{rows.length} users</h2><p>Suspend durations apply immediately; expired suspensions restore sign-in automatically.</p></div>
        <label className="admin-duration-select">Suspend for<select value={durationHours} onChange={event => setDurationHours(Number(event.target.value))}>
          <option value={1}>1 hour</option><option value={6}>6 hours</option><option value={12}>12 hours</option>
          <option value={24}>1 day</option><option value={72}>3 days</option><option value={168}>7 days</option>
          <option value={720}>30 days</option><option value={2160}>90 days</option>
        </select></label>
      </div>
      {loading && <div className="admin-table-loading">Updating results…</div>}
      {rows.length === 0 ? <EmptyState icon={<Search />} title="No users found" text="Try a different search term." /> : <div className="admin-table-scroll"><table><thead><tr><th>User</th><th>Status</th><th>Rooms</th><th>Teams</th><th>Joined</th><th>Actions</th></tr></thead><tbody>
        {rows.map(row => {
          const userId = String(row.id ?? '')
          const status = String(row.account_status ?? 'active')
          const isAdmin = String(row.email ?? '').toLowerCase() === 'aayushfourth@gmail.com'
          return <tr key={userId}>
            <td><strong>{display(row.full_name)}</strong><small className="admin-table-subtext">{display(row.email)}</small></td>
            <td><span className={`admin-status-pill is-${status}`}>{status}{status === 'suspended' && row.banned_until ? ` until ${dateLabel(row.banned_until)}` : ''}</span></td>
            <td>{display(row.room_count)}</td><td>{display(row.team_count)}</td><td>{dateLabel(row.created_at)}</td>
            <td><div className="admin-row-actions">
              {!isAdmin && status === 'active' && <><button type="button" onClick={() => createAction(userId, 'suspend')} disabled={busy} aria-label={`Suspend ${display(row.email)}`}><Clock3 size={14} />Suspend</button><button type="button" className="is-danger" onClick={() => createAction(userId, 'ban')} disabled={busy} aria-label={`Ban ${display(row.email)}`}><Ban size={14} />Ban</button></>}
              {!isAdmin && status !== 'active' && <button type="button" onClick={() => createAction(userId, 'restore')} disabled={busy}><UserRoundCheck size={14} />Restore</button>}
              {!isAdmin && <button type="button" className="is-danger" onClick={() => createAction(userId, 'delete')} disabled={busy} aria-label={`Delete ${display(row.email)}`}><Trash2 size={14} />Delete</button>}
              {isAdmin && <small>Admin protected</small>}
            </div></td>
          </tr>
        })}
      </tbody></table></div>}
    </section>
  </div>
}

type PresetCatalogPlayer = {
  id: string
  name: string
  country: string | null
  role: string
  base_price: number
}

type PresetSummary = {
  id: string
  name: string
  creator_name: string
  player_count: number
  created_at: string
  is_official: boolean
}

function PlayerPresetManagement({
  data, rows, total, page, pageSize, search, onSearch, onPageChange, loading, busy, onCreate,
}: {
  data: unknown
  rows: AdminRecord[]
  total: number
  page: number
  pageSize: number
  search: string
  onSearch: (value: string) => void
  onPageChange: (page: number) => void
  loading: boolean
  busy: boolean
  onCreate: (name: string, playerIds: string[]) => Promise<boolean>
}) {
  const [name, setName] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const catalog = rows.map(row => ({
    id: String(row.id),
    name: String(row.name ?? ''),
    country: typeof row.country === 'string' ? row.country : null,
    role: String(row.role ?? ''),
    base_price: Number(row.base_price ?? 0),
  } satisfies PresetCatalogPlayer))
  const presets = records(objectValue(data)?.presets).map(row => ({
    id: String(row.id ?? ''),
    name: String(row.name ?? ''),
    creator_name: String(row.creator_name ?? 'BidArena'),
    player_count: Number(row.player_count ?? 0),
    created_at: String(row.created_at ?? ''),
    is_official: row.is_official === true,
  } satisfies PresetSummary))
  const pageIds = catalog.map(player => player.id)
  const allPageSelected = pageIds.length > 0 && pageIds.every(id => selectedIds.has(id))
  const pageCount = Math.max(1, Math.ceil(total / pageSize))

  const togglePlayer = (id: string) => {
    setSelectedIds(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else if (next.size < 500) next.add(id)
      return next
    })
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (selectedIds.size === 0 || selectedIds.size > 500) return
    if (await onCreate(name.trim(), [...selectedIds])) {
      setName('')
      setSelectedIds(new Set())
    }
  }

  return <div className="admin-management-stack">
    <section className="admin-card">
      <div className="admin-card-heading">
        <div><span className="eyebrow">SHARED PLAYER POOLS</span><h2>Create a player preset</h2><p>Select players from the active catalog. This preset will be available to every user when setting up an auction.</p></div>
      </div>
      <form className="admin-preset-form" onSubmit={event => void submit(event)}>
        <label>Preset name<input value={name} onChange={event => setName(event.target.value)} minLength={1} maxLength={60} required placeholder="e.g. Weekend T20 Draft" /></label>
        <div className="admin-preset-selection-summary"><strong>{selectedIds.size} / 500 players selected</strong><span>Player base prices will use the catalog values.</span></div>
        <Button type="submit" loading={busy} disabled={busy || selectedIds.size === 0}><Plus size={14} />Create shared preset</Button>
      </form>
    </section>
    <section className="admin-card admin-table-card">
      <div className="admin-card-heading">
        <div><span className="eyebrow">ACTIVE PLAYER CATALOG</span><h2>{total.toLocaleString()} players</h2><p>Selection is kept while you search and move between pages.</p></div>
        <label className="admin-search admin-preset-search"><Search size={15} /><input
          value={search}
          onChange={event => onSearch(event.target.value)}
          placeholder="Search players by name, country, or role"
          aria-label="Search players for an admin preset"
        /></label>
      </div>
      {loading && <div className="admin-table-loading">Updating results…</div>}
      {catalog.length === 0
        ? <EmptyState icon={<Search />} title="No players found" text="Try a different search term." />
        : <div className="admin-table-scroll"><table><thead><tr>
            <th><input
              type="checkbox"
              aria-label="Select all players on this page"
              checked={allPageSelected}
              onChange={() => setSelectedIds(current => {
                const next = new Set(current)
                if (allPageSelected) pageIds.forEach(id => next.delete(id))
                else pageIds.forEach(id => { if (next.size < 500) next.add(id) })
                return next
              })}
            /></th><th>Player</th><th>Country</th><th>Role</th><th>Base price</th>
          </tr></thead><tbody>
            {catalog.map(player => <tr key={player.id}>
              <td><input type="checkbox" checked={selectedIds.has(player.id)} onChange={() => togglePlayer(player.id)} aria-label={`Select ${player.name}`} /></td>
              <td><strong>{player.name}</strong></td><td>{player.country || '—'}</td><td>{player.role}</td>
              <td>{player.base_price.toLocaleString()} INR</td>
            </tr>)}
          </tbody></table></div>}
      <div className="admin-pagination">
        <span>Page {page + 1} of {pageCount} · {total.toLocaleString()} players</span>
        <div>
          <Button type="button" variant="secondary" className="button-small" disabled={page === 0 || loading} onClick={() => onPageChange(page - 1)}>Previous</Button>
          <Button type="button" variant="secondary" className="button-small" disabled={page + 1 >= pageCount || loading} onClick={() => onPageChange(page + 1)}>Next</Button>
        </div>
      </div>
    </section>
    <section className="admin-card">
      <div className="admin-card-heading"><div><span className="eyebrow">AVAILABLE TO USERS</span><h2>Shared presets</h2></div></div>
      {presets.length === 0
        ? <p className="admin-form-help">No player presets have been created yet.</p>
        : <div className="admin-preset-list">{presets.map(preset => <article key={preset.id}>
            <span><strong>{preset.name}</strong><small>{preset.player_count} players · Created by {preset.creator_name || 'BidArena'}</small></span>
            <small>{dateLabel(preset.created_at)}</small>
          </article>)}</div>}
    </section>
  </div>
}

type PlayerDraft = {
  name: string
  country: string
  age: string
  battingHand: string
  bowlingStyle: string
  role: string
  speciality: string
  basePrice: string
  photoUrl: string
  photoFile: File | null
}

const emptyPlayerDraft: PlayerDraft = { name: '', country: '', age: '', battingHand: '', bowlingStyle: '', role: 'Batter', speciality: '', basePrice: '500000', photoUrl: '', photoFile: null }

function PlayerManagement({
  rows, total, page, pageSize, onPageChange, loading, busy, onSave, onArchive, onDelete, onRestore,
}: {
  rows: AdminRecord[]
  total: number
  page: number
  pageSize: number
  onPageChange: (page: number) => void
  loading: boolean
  busy: boolean
  onSave: (playerId: string | null, player: AdminPlayerInput) => Promise<boolean>
  onArchive: (playerId: string) => Promise<boolean>
  onDelete: (playerId: string, photoUrl: string) => Promise<boolean>
  onRestore: (playerId: string) => Promise<boolean>
}) {
  const [draft, setDraft] = useState<PlayerDraft>(emptyPlayerDraft)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [photoError, setPhotoError] = useState('')
  const [formError, setFormError] = useState('')
  const [photoPreview, setPhotoPreview] = useState('')
  const previewObjectUrl = useRef('')
  const revokePreview = () => {
    if (previewObjectUrl.current) URL.revokeObjectURL(previewObjectUrl.current)
    previewObjectUrl.current = ''
    setPhotoPreview('')
  }
  useEffect(() => () => {
    if (previewObjectUrl.current) URL.revokeObjectURL(previewObjectUrl.current)
  }, [])
  const startNew = () => {
    revokePreview()
    setPhotoError('')
    setFormError('')
    setEditingId(null)
    setDraft(emptyPlayerDraft)
    setFormOpen(true)
  }
  const startEdit = (row: AdminRecord) => {
    revokePreview()
    setPhotoError('')
    setFormError('')
    setEditingId(String(row.id))
    setDraft({
      name: String(row.name ?? ''),
      country: String(row.country ?? ''),
      age: String(row.age ?? ''),
      battingHand: String(row.batting_hand ?? ''),
      bowlingStyle: String(row.bowling_style ?? ''),
      role: String(row.role ?? 'Batter'),
      speciality: String(row.speciality ?? ''),
      basePrice: String(row.base_price ?? 500000),
      photoUrl: String(row.photo_url ?? ''),
      photoFile: null,
    })
    setFormOpen(true)
  }
  const choosePhoto = (file: File | undefined) => {
    revokePreview()
    setPhotoError('')
    if (!file) {
      setDraft(current => ({ ...current, photoFile: null }))
      return
    }
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
      setDraft(current => ({ ...current, photoFile: null }))
      setPhotoError('Choose a JPG, PNG, WebP, or AVIF image.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setDraft(current => ({ ...current, photoFile: null }))
      setPhotoError('Player photos must be 5 MB or smaller.')
      return
    }
    previewObjectUrl.current = URL.createObjectURL(file)
    setPhotoPreview(previewObjectUrl.current)
    setDraft(current => ({ ...current, photoFile: file }))
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const basePrice = Number(draft.basePrice)
    const age = draft.age ? Number(draft.age) : null
    if (!Number.isSafeInteger(basePrice) || basePrice <= 0) {
      setFormError('Enter a positive whole-number base price.')
      return
    }
    if (age !== null && (!Number.isInteger(age) || age < 1 || age > 100)) {
      setFormError('Enter an age from 1 to 100, or leave age blank.')
      return
    }
    setFormError('')
    const saved = await onSave(editingId, {
      name: draft.name.trim(),
      country: draft.country.trim(),
      age,
      battingHand: draft.battingHand.trim(),
      bowlingStyle: draft.bowlingStyle.trim(),
      role: draft.role.trim(),
      speciality: draft.speciality.trim(),
      basePrice,
      photoUrl: draft.photoUrl.trim(),
      photoFile: draft.photoFile,
      previousPhotoUrl: String(rows.find(row => String(row.id) === editingId)?.photo_url ?? ''),
    })
    if (saved) {
      revokePreview()
      setPhotoError('')
      setFormError('')
      setFormOpen(false)
      setEditingId(null)
      setDraft(emptyPlayerDraft)
    }
  }
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const firstPlayer = total === 0 ? 0 : page * pageSize + 1
  const lastPlayer = Math.min(total, (page + 1) * pageSize)

  return <div className="admin-management-stack">
    <section className="admin-card">
      <div className="admin-card-heading"><div><span className="eyebrow">PLAYER CATALOG</span><h2>Player management</h2><p>Archive to preserve history, or permanently delete a player and all linked auction, trade, and Playing XI records.</p></div>
        <Button type="button" onClick={() => {
          if (formOpen) {
            revokePreview()
            setPhotoError('')
            setFormError('')
            setFormOpen(false)
          } else startNew()
        }}><Plus size={15} />{formOpen ? 'Close form' : 'Add player'}</Button>
      </div>
      {formOpen && <form className="admin-player-form" onSubmit={event => void submit(event)}>
        <label>Player name<input value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} minLength={1} maxLength={120} required /></label>
        <label>Country<input value={draft.country} onChange={event => setDraft({ ...draft, country: event.target.value })} maxLength={80} /></label>
        <label>Age<input type="number" min="1" max="100" step="1" value={draft.age} onChange={event => setDraft({ ...draft, age: event.target.value })} /></label>
        <label>Batting hand<input value={draft.battingHand} onChange={event => setDraft({ ...draft, battingHand: event.target.value })} maxLength={80} placeholder="Right-hand bat" /></label>
        <label>Bowling style<input value={draft.bowlingStyle} onChange={event => setDraft({ ...draft, bowlingStyle: event.target.value })} maxLength={120} placeholder="Right-arm fast" /></label>
        <label>Role<select value={draft.role} onChange={event => setDraft({ ...draft, role: event.target.value })}><option>Batter</option><option>Bowler</option><option>All-rounder</option><option>Wicketkeeper</option><option>Wicketkeeper-batter</option></select></label>
        <label>Speciality<input value={draft.speciality} onChange={event => setDraft({ ...draft, speciality: event.target.value })} maxLength={120} /></label>
        <label>Base price (INR)<input type="number" min="1" step="1" value={draft.basePrice} onChange={event => setDraft({ ...draft, basePrice: event.target.value })} required /></label>
        <label className="admin-player-photo-field"><span><ImagePlus size={14} />Upload player photo</span><input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={event => { choosePhoto(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} /><small>JPG, PNG, WebP, or AVIF · max 5 MB. Admin-only upload.</small></label>
        <label className="admin-player-photo-field">Or use photo URL / local `/player-photos/name.jpg`<input type="text" value={draft.photoUrl} onChange={event => setDraft({ ...draft, photoUrl: event.target.value })} maxLength={1000} placeholder="https://... or /player-photos/player-name.jpg" /><small>An uploaded photo takes precedence over this URL.</small></label>
        {photoError && <p className="admin-player-photo-error" role="alert">{photoError}</p>}
        {formError && <p className="admin-player-photo-error" role="alert">{formError}</p>}
        {(photoPreview || draft.photoUrl || getLocalPlayerPhoto(draft.name)) && <div className="admin-player-preview-wrap"><img className="admin-player-preview" src={photoPreview || draft.photoUrl || getLocalPlayerPhoto(draft.name) || ''} alt={`${draft.name || 'Player'} portrait preview`} onError={event => { event.currentTarget.hidden = true }} onLoad={event => { event.currentTarget.hidden = false }} /><Button type="button" className="button-small" variant="secondary" onClick={() => { revokePreview(); setDraft({ ...draft, photoFile: null, photoUrl: '' }) }}><Trash2 size={13} />Clear custom photo</Button></div>}
        <Button type="submit" loading={busy} disabled={busy}><Check size={14} />{editingId ? 'Save changes' : 'Create player'}</Button>
      </form>}
    </section>
    <section className="admin-card admin-table-card">
      <div className="admin-card-heading"><div><span className="eyebrow">FULL PLAYER CATALOG</span><h2>{total.toLocaleString()} players</h2><p>Showing {firstPlayer.toLocaleString()}–{lastPlayer.toLocaleString()} of {total.toLocaleString()}. Archived players remain visible here and can be restored.</p></div></div>
      {loading && <div className="admin-table-loading">Updating results…</div>}
      {rows.length === 0 ? <EmptyState icon={<Search />} title="No players found" text="Try another search or add a player." /> : <div className="admin-table-scroll"><table><thead><tr><th>Photo</th><th>Player</th><th>Country</th><th>Age</th><th>Batting hand</th><th>Bowling style</th><th>Role</th><th>Speciality</th><th>Formats</th><th>Base price</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {rows.map(row => {
          const photoUrl = (typeof row.photo_url === 'string' ? row.photo_url : '') || getLocalPlayerPhoto(String(row.name ?? ''))
          const isActive = row.is_active !== false
          return <tr key={display(row.id)}>
          <td><span className="admin-player-thumbnail">{photoUrl ? <img src={photoUrl} alt={`${display(row.name)} portrait`} loading="lazy" /> : <UsersRound size={17} />}</span></td>
          <td>{display(row.name)}</td><td>{display(row.country)}</td><td>{display(row.age)}</td><td>{display(row.batting_hand)}</td><td>{display(row.bowling_style)}</td><td>{display(row.role)}</td><td>{display(row.speciality)}</td><td>{display(row.formats_count)}</td><td>{display(row.base_price)}</td>
          <td><span className={`admin-status-pill is-${isActive ? 'active' : 'archived'}`}>{isActive ? 'Active' : 'Archived'}</span></td>
          <td><div className="admin-row-actions"><button type="button" onClick={() => startEdit(row)} disabled={busy}><Pencil size={14} />Edit</button>{isActive
            ? <button type="button" className="is-danger" onClick={() => { if (window.confirm(`Archive ${display(row.name)}? This removes the player from future auctions while preserving all existing history.`)) void onArchive(String(row.id)) }} disabled={busy}><Trash2 size={14} />Archive</button>
            : <button type="button" onClick={() => void onRestore(String(row.id))} disabled={busy}><UserRoundCheck size={14} />Restore</button>}
            <button type="button" className="is-danger" onClick={() => {
              const confirmation = window.prompt(`Permanently delete ${display(row.name)} and ALL linked auction, trade, and Playing XI history?\n\nThis cannot be undone. Type DELETE to confirm.`)
              if (confirmation === 'DELETE') void onDelete(String(row.id), String(row.photo_url ?? ''))
            }} disabled={busy}><Trash2 size={14} />Delete permanently</button></div></td>
        </tr>})}
      </tbody></table></div>}
      {total > pageSize && <nav className="admin-player-pagination" aria-label="Player result pages">
        <Button type="button" className="button-small" variant="secondary" disabled={loading || page === 0} onClick={() => onPageChange(page - 1)}>Previous</Button>
        <span>Page {page + 1} of {pageCount}</span>
        <Button type="button" className="button-small" variant="secondary" disabled={loading || page + 1 >= pageCount} onClick={() => onPageChange(page + 1)}>Next</Button>
      </nav>}
    </section>
  </div>
}

type AdminAuctionInput = {
  roomName: string
  hostId: string
  format: 'T20' | 'ODI' | 'Test'
  maxTeams: number
  teamPurse: number
  minSquadSize: number
  maxSquadSize: number
  minBasePrice: number
  bidIncrement: number
  countdownSeconds: number
}

type AdminTeamInput = { roomId: string; ownerId: string; teamName: string; logoUrl: string }

function DataTable({
  section, rows, search, loading, busy, onCreateAuction, onCreateTeam, onDelete, onAssignHost, loadOptions,
}: {
  section: string
  rows: AdminRecord[]
  search: string
  loading: boolean
  busy: boolean
  onCreateAuction?: (input: AdminAuctionInput) => Promise<boolean>
  onCreateTeam?: (input: AdminTeamInput) => Promise<boolean>
  onDelete?: (id: string) => Promise<boolean>
  onAssignHost?: (auctionId: string, hostId: string) => Promise<boolean>
  loadOptions: () => Promise<AdminEntityOptions>
}) {
  const fields = columns[section] ?? []
  const [formOpen, setFormOpen] = useState(false)
  const [options, setOptions] = useState<AdminEntityOptions>({ users: [], auctions: [] })
  const [optionsLoading, setOptionsLoading] = useState(false)
  const [optionsError, setOptionsError] = useState('')
  const [roomName, setRoomName] = useState('')
  const [hostId, setHostId] = useState('')
  const [format, setFormat] = useState<'T20' | 'ODI' | 'Test'>('T20')
  const [maxTeams, setMaxTeams] = useState(10)
  const [teamPurse, setTeamPurse] = useState(10000000)
  const [minSquadSize, setMinSquadSize] = useState(11)
  const [maxSquadSize, setMaxSquadSize] = useState(18)
  const [minBasePrice, setMinBasePrice] = useState(500000)
  const [bidIncrement, setBidIncrement] = useState(50000)
  const [countdownSeconds, setCountdownSeconds] = useState(15)
  const [roomId, setRoomId] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [teamName, setTeamName] = useState('')
  const [logoUrl, setLogoUrl] = useState('')
  const [assigningHostRoomId, setAssigningHostRoomId] = useState('')
  const [assignmentHostId, setAssignmentHostId] = useState('')
  const onToggleForm = async () => {
    if (formOpen) {
      setFormOpen(false)
      setOptionsError('')
      return
    }
    setFormOpen(true)
    setOptionsLoading(true)
    setOptionsError('')
    try {
      const loaded = await loadOptions()
      setOptions(loaded)
      setHostId(current => current || String(loaded.users[0]?.id ?? ''))
      setOwnerId(current => current || String(loaded.users[0]?.id ?? ''))
      setRoomId(current => current || String(loaded.auctions.find(room => room.status === 'waiting')?.id ?? ''))
    } catch (reason) {
      setOptionsError(readableError(reason))
    } finally {
      setOptionsLoading(false)
    }
  }
  const submitEntity = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const saved = section === 'auctions'
      ? await onCreateAuction?.({
        roomName, hostId, format, maxTeams, teamPurse, minSquadSize, maxSquadSize,
        minBasePrice, bidIncrement, countdownSeconds,
      })
      : await onCreateTeam?.({ roomId, ownerId, teamName, logoUrl })
    if (saved) {
      setFormOpen(false)
      setRoomName('')
      setTeamName('')
      setLogoUrl('')
    }
  }
  const removeEntity = (row: AdminRecord) => {
    const id = String(row.id ?? '')
    if (!id || !onDelete) return
    const label = String(row.room_name ?? row.team_name ?? 'this record')
    const warning = section === 'auctions'
      ? `Permanently delete auction "${label}" and ALL teams, players, bids, purchases, trades, messages, votes, and analysis in this room? This is allowed even while the auction is active and cannot be undone.`
      : `Permanently delete team "${label}" and all linked bids, purchases, trades, Playing XI data, and team messages? This is allowed at any time; sold players in an active room return to unsold. This cannot be undone.`
    if (window.confirm(warning)) void onDelete(id)
  }
  const openHostAssignment = async (row: AdminRecord) => {
    const auctionId = String(row.id ?? '')
    if (!auctionId) return
    if (assigningHostRoomId === auctionId) {
      setAssigningHostRoomId('')
      return
    }
    setOptionsError('')
    setOptionsLoading(true)
    try {
      const loaded = await loadOptions()
      setOptions(loaded)
      const currentHost = loaded.users.find(user => String(user.email ?? '').toLowerCase() === String(row.host_email ?? '').toLowerCase())
      setAssignmentHostId(String(currentHost?.id ?? ''))
      setAssigningHostRoomId(auctionId)
    } catch (reason) {
      setOptionsError(readableError(reason))
    } finally {
      setOptionsLoading(false)
    }
  }
  const submitHostAssignment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!onAssignHost || !assigningHostRoomId || !assignmentHostId) return
    if (await onAssignHost(assigningHostRoomId, assignmentHostId)) {
      setAssigningHostRoomId('')
      setAssignmentHostId('')
    }
  }
  const waitingAuctions = options.auctions.filter(room => room.status === 'waiting')
  return <section className="admin-card admin-table-card">
    <div className="admin-card-heading">
      <div><span className="eyebrow">LIVE PLATFORM DATA</span><h2>{sectionTitles[section as AdminSection]}</h2><p>{rows.length} records{search ? ` matching “${search}”` : ' · showing latest records'}</p></div>
      {(onCreateAuction || onCreateTeam) && <Button type="button" onClick={() => void onToggleForm()} disabled={optionsLoading}><Plus size={14} />{formOpen ? 'Close form' : section === 'auctions' ? 'Add auction' : 'Add team'}</Button>}
    </div>
    {formOpen && <form className="admin-entity-form" onSubmit={event => void submitEntity(event)}>
      {section === 'auctions'
        ? <>
          <label>Auction name<input value={roomName} onChange={event => setRoomName(event.target.value)} minLength={1} maxLength={60} required /></label>
          <label>Host<select value={hostId} onChange={event => setHostId(event.target.value)} required><option value="">Select host</option>{options.users.map(user => <option key={String(user.id)} value={String(user.id)}>{String(user.full_name || 'User')} · {String(user.email || '')}</option>)}</select></label>
          <label>Format<select value={format} onChange={event => setFormat(event.target.value as AdminAuctionInput['format'])}><option>T20</option><option>ODI</option><option>Test</option></select></label>
          <label>Maximum teams<input type="number" min={2} max={32} value={maxTeams} onChange={event => setMaxTeams(Number(event.target.value))} required /></label>
          <label>Team purse (INR)<input type="number" min={1} value={teamPurse} onChange={event => setTeamPurse(Number(event.target.value))} required /></label>
          <label>Minimum squad size<input type="number" min={1} max={50} value={minSquadSize} onChange={event => setMinSquadSize(Number(event.target.value))} required /></label>
          <label>Maximum squad size<input type="number" min={1} max={50} value={maxSquadSize} onChange={event => setMaxSquadSize(Number(event.target.value))} required /></label>
          <label>Minimum base price (INR)<input type="number" min={1} value={minBasePrice} onChange={event => setMinBasePrice(Number(event.target.value))} required /></label>
          <label>Bid increment (INR)<input type="number" min={1} value={bidIncrement} onChange={event => setBidIncrement(Number(event.target.value))} required /></label>
          <label>Bid countdown (seconds)<input type="number" min={3} max={30} value={countdownSeconds} onChange={event => setCountdownSeconds(Number(event.target.value))} required /></label>
          <p className="admin-form-help">The selected host is added to the room automatically. Player selection and auction start happen from the room lobby.</p>
        </>
        : <>
          <label>Auction room<select value={roomId} onChange={event => setRoomId(event.target.value)} required><option value="">Select waiting room</option>{waitingAuctions.map(room => <option key={String(room.id)} value={String(room.id)}>{String(room.room_name)} · {String(room.room_code)}</option>)}</select></label>
          <label>Team owner<select value={ownerId} onChange={event => setOwnerId(event.target.value)} required><option value="">Select owner</option>{options.users.map(user => <option key={String(user.id)} value={String(user.id)}>{String(user.full_name || 'User')} · {String(user.email || '')}</option>)}</select></label>
          <label>Team name<input value={teamName} onChange={event => setTeamName(event.target.value)} minLength={1} maxLength={50} required /></label>
          <label>Logo URL (optional)<input type="url" value={logoUrl} onChange={event => setLogoUrl(event.target.value)} maxLength={1000} placeholder="https://..." /></label>
          {waitingAuctions.length === 0 && <p className="admin-form-help">Create a waiting auction room before adding a team.</p>}
        </>}
      {optionsError && <p className="admin-form-error" role="alert">{optionsError}</p>}
      {optionsLoading && <p className="admin-form-help">Loading users and auction rooms…</p>}
      <Button type="submit" loading={busy} disabled={busy || optionsLoading || (section === 'auctions' ? options.users.length === 0 : options.users.length === 0 || waitingAuctions.length === 0)}><Check size={14} />Create {section === 'auctions' ? 'auction' : 'team'}</Button>
    </form>}
    {loading && <div className="admin-table-loading">Updating results…</div>}
    {optionsError && <p className="admin-form-error" role="alert">{optionsError}</p>}
    {rows.length === 0 ? <EmptyState icon={<Search />} title="No matching records" text="Try a different search term." /> : <div className="admin-table-scroll"><table><thead><tr>{fields.map(([, label]) => <th key={label}>{label}</th>)}{(onDelete || onAssignHost) && <th>Actions</th>}</tr></thead><tbody>
      {rows.map((row, index) => {
        const auctionId = String(row.id ?? '')
        return <tr key={display(row.id) === '—' ? index : display(row.id)}>
          {fields.map(([key]) => <td key={key} title={display(row[key])}>{key.endsWith('_at') ? dateLabel(row[key]) : display(row[key])}</td>)}
          {(onDelete || onAssignHost) && <td><div className="admin-row-actions">
            {onAssignHost && <button type="button" disabled={busy || optionsLoading} onClick={() => void openHostAssignment(row)}><UsersRound size={14} />{assigningHostRoomId === auctionId ? 'Cancel' : 'Change host'}</button>}
            {onDelete && <button type="button" className="is-danger" disabled={busy} onClick={() => removeEntity(row)}><Trash2 size={14} />Delete</button>}
            {onAssignHost && assigningHostRoomId === auctionId && <form className="admin-host-assignment" onSubmit={event => void submitHostAssignment(event)}>
              <select aria-label={`Assign host for ${display(row.room_name)}`} value={assignmentHostId} onChange={event => setAssignmentHostId(event.target.value)} required>
                <option value="">Select a user</option>
                {options.users.map(user => <option key={String(user.id)} value={String(user.id)}>{String(user.full_name || 'User')} · {String(user.email || '')}</option>)}
              </select>
              <button type="submit" disabled={busy || !assignmentHostId}><Check size={14} />Assign</button>
            </form>}
          </div></td>}
        </tr>
      })}
    </tbody></table></div>}
  </section>
}

function FeedbackCard({ item, busy, onReply }: { item: AdminRecord; busy: boolean; onReply: (reply: string, status: 'replied' | 'closed') => Promise<void> }) {
  const [reply, setReply] = useState('')
  const [status, setStatus] = useState<'replied' | 'closed'>('replied')
  const [expanded, setExpanded] = useState(item.status === 'open')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    await onReply(reply, status)
    setReply('')
  }
  return <article className={`admin-feedback-card is-${display(item.status)}`}>
    <header><span className="admin-feedback-category">{display(item.category)}</span><span className={`admin-status-pill is-${display(item.status)}`}>{display(item.status)}</span><time>{dateLabel(item.created_at)}</time></header>
    <div className="admin-feedback-user"><strong>{display(item.user_name)}</strong><a href={`mailto:${display(item.email)}`}>{display(item.email)}</a></div>
    <p className="admin-feedback-message">{display(item.message)}</p>
    {typeof item.admin_reply === 'string' && item.admin_reply.length > 0 && <div className="admin-feedback-existing-reply"><strong>Previous admin reply · {dateLabel(item.replied_at)}</strong><p>{item.admin_reply}</p></div>}
    <button className="admin-inline-toggle" type="button" onClick={() => setExpanded(value => !value)}>{expanded ? 'Hide reply form' : item.admin_reply ? 'Update reply' : 'Reply to user'}</button>
    {expanded && <form className="admin-reply-form" onSubmit={event => void submit(event)}>
      <label>Reply<textarea value={reply} onChange={event => setReply(event.target.value)} maxLength={2000} minLength={1} rows={3} required placeholder={item.admin_reply ? 'Write an updated response...' : 'Write a helpful response...'} /></label>
      <label className="admin-reply-status">After replying<select value={status} onChange={event => setStatus(event.target.value as 'replied' | 'closed')}><option value="replied">Keep open for follow-up</option><option value="closed">Mark as closed</option></select></label>
      <Button type="submit" loading={busy} disabled={!reply.trim()}><Check size={14} />Send reply</Button>
    </form>}
  </article>
}

function HealthPanel({ data }: { data: unknown }) {
  const health = data as { connected?: boolean; checked_at?: string; checks?: Array<{ name: string; status: string; records: number }> } | null
  return <section className="admin-card">
    <div className="admin-card-heading"><div><span className="eyebrow">SYSTEM OVERVIEW</span><h2>Database health checks</h2><p>Live read checks using the current authenticated Supabase session · last checked {dateLabel(health?.checked_at)}.</p></div><Database size={19} /></div>
    <div className="admin-health-status"><i /> {health?.connected ? 'Database connection online' : 'Database connection unavailable'}</div>
    <div className="admin-health-grid">{(health?.checks ?? []).map(check => <article key={check.name}><span className="admin-health-indicator" /><strong>{check.name}</strong><small>{check.records.toLocaleString()} records · {check.status}</small></article>)}</div>
    <p className="admin-note">This dashboard does not expose database credentials or allow arbitrary SQL execution.</p>
  </section>
}

function SettingsPanel({ data, email }: { data: unknown; email: string }) {
  const settings = data as Record<string, unknown> | null
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordError, setPasswordError] = useState('')
  const [passwordSuccess, setPasswordSuccess] = useState('')
  const items: Array<[string, unknown]> = [
    ['Administrator account', settings?.admin_email],
    ['Authentication', settings?.auth_provider],
    ['Feedback replies', settings?.feedback_replies],
    ['Announcements', settings?.announcements],
    ['Service key in browser', settings?.service_role_key_exposed_to_browser],
    ['Password stored in app', settings?.password_stored_in_app],
  ]

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPasswordError('')
    setPasswordSuccess('')
    if (!supabase || !email) {
      setPasswordError('Password changes are unavailable because the authenticated account could not be verified.')
      return
    }
    if (newPassword.length < 8) {
      setPasswordError('Use a new password with at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.')
      return
    }
    if (currentPassword === newPassword) {
      setPasswordError('Choose a new password different from your current password.')
      return
    }

    setPasswordBusy(true)
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password: currentPassword })
      if (signInError) throw signInError
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword })
      if (updateError) throw updateError
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPasswordSuccess('Your administrator password has been updated.')
    } catch (reason) {
      setPasswordError(readableError(reason))
    } finally {
      setPasswordBusy(false)
    }
  }

  return <section className="admin-card">
    <div className="admin-card-heading"><div><span className="eyebrow">SECURITY & CONFIGURATION</span><h2>Platform settings</h2><p>Security posture and enabled admin features.</p></div><Settings size={19} /></div>
    <div className="admin-settings-list">{items.map(([label, value]) => <div key={label}><span>{label}</span><strong className={value === false ? 'is-good' : ''}>{display(value)}</strong></div>)}</div>
    <div className="admin-account-security">
      <div><span className="eyebrow">ADMIN ACCOUNT</span><h3>Change password</h3><p>Re-enter your current password to confirm your identity. Passwords are sent directly to Supabase Auth and are never stored in BidArena.</p></div>
      <form className="admin-password-form" onSubmit={event => void changePassword(event)}>
        <label>Current password<input type="password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} autoComplete="current-password" minLength={8} required /></label>
        <label>New password<input type="password" value={newPassword} onChange={event => setNewPassword(event.target.value)} autoComplete="new-password" minLength={8} required /></label>
        <label>Confirm new password<input type="password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength={8} required /></label>
        {passwordError && <p className="admin-password-feedback is-error" role="alert">{passwordError}</p>}
        {passwordSuccess && <p className="admin-password-feedback is-success" role="status">{passwordSuccess}</p>}
        <Button type="submit" loading={passwordBusy} disabled={passwordBusy || !currentPassword || !newPassword || !confirmPassword}><ShieldCheck size={14} />Update password</Button>
      </form>
    </div>
  </section>
}

function EmptyState({ icon, title, text }: { icon: import('react').ReactNode; title: string; text: string }) {
  return <div className="admin-empty">{icon}<strong>{title}</strong><p>{text}</p></div>
}
