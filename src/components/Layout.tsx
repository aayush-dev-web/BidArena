import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowLeftRight,
  Bell,
  ChevronDown,
  CircleHelp,
  CircleUserRound,
  DoorOpen,
  House,
  ShieldAlert,
  Trophy,
  UserRound,
  UsersRound,
  X,
  Zap,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { initials } from '../lib/utils'
import { AuctionAchievementBadges } from './AuctionAchievementBadges'
import { maintainAuctionHost } from '../services/roomPresence'
import {
  getUnreadAnnouncementCount,
  getUserAnnouncements,
  markActiveAnnouncementsRead,
  type AdminAnnouncement,
} from '../services/admin'
import { supabase } from '../lib/supabase'
import './Dashboard.css'

export function AppLayout() {
  const { profile, user, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([])
  const [unreadAnnouncementCount, setUnreadAnnouncementCount] = useState(0)
  const [announcementToast, setAnnouncementToast] = useState<{ title: string; message: string } | null>(null)
  const [announcementError, setAnnouncementError] = useState('')
  const [announcementsLoading, setAnnouncementsLoading] = useState(false)
  const [error, setError] = useState('')
  const [roomPresenceError, setRoomPresenceError] = useState<{ roomId: string; message: string } | null>(null)
  const name = profile?.full_name || user?.email?.split('@')[0] || 'Player'
  const roomId = location.pathname.match(/^\/rooms\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i)?.[1] ?? ''

  const logout = async () => {
    try {
      await signOut()
      navigate('/login')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to sign out.')
    }
  }

  const homeActive = location.pathname === '/dashboard' && !location.hash
  const isLiveAuction = /^\/rooms\/[^/]+\/auction$/.test(location.pathname)
  const isPublicSubmittedXI = /^\/rooms\/[^/]+\/playing-xi\/[^/]+$/.test(location.pathname)

  useEffect(() => {
    if (!notificationsOpen) return
    let active = true
    setAnnouncementsLoading(true)
    void markActiveAnnouncementsRead()
      .then(() => Promise.all([getUserAnnouncements(), getUnreadAnnouncementCount()]))
      .then(([items, unreadCount]) => {
        if (active) {
          setAnnouncements(items)
          setUnreadAnnouncementCount(unreadCount)
          setAnnouncementError('')
        }
      })
      .catch(reason => {
        if (active) setAnnouncementError(reason instanceof Error ? reason.message : 'Unable to load announcements.')
      })
      .finally(() => {
        if (active) setAnnouncementsLoading(false)
      })
    return () => { active = false }
  }, [notificationsOpen])

  useEffect(() => {
    if (!roomId) return
    let active = true
    let requestInProgress = false
    const heartbeat = async () => {
      if (!active || requestInProgress || !navigator.onLine || document.visibilityState !== 'visible') return
      requestInProgress = true
      try {
        await maintainAuctionHost(roomId)
        if (active) setRoomPresenceError(null)
      } catch (reason) {
        if (active) setRoomPresenceError({
          roomId,
          message: `Automatic host transfer is unavailable: ${reason instanceof Error ? reason.message : 'Room presence could not be updated.'}`,
        })
      } finally {
        requestInProgress = false
      }
    }
    void heartbeat()
    const interval = window.setInterval(() => { void heartbeat() }, 15_000)
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void heartbeat()
    }
    window.addEventListener('focus', heartbeat)
    window.addEventListener('online', heartbeat)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('focus', heartbeat)
      window.removeEventListener('online', heartbeat)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [roomId])

  useEffect(() => {
    if (!user?.id || !supabase) return
    let active = true
    const client = supabase
    const refreshUnread = () => {
      void getUnreadAnnouncementCount()
        .then(count => { if (active) setUnreadAnnouncementCount(count) })
        .catch(reason => { if (active) setAnnouncementError(reason instanceof Error ? reason.message : 'Unable to load notification count.') })
    }
    refreshUnread()
    const channel = client.channel(`bidarena-announcements-${user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'admin_announcements' }, payload => {
        const row = payload.new as { title?: string; message?: string }
        setAnnouncementToast({
          title: typeof row.title === 'string' ? row.title : 'New notification',
          message: typeof row.message === 'string' ? row.message : 'Open notifications to view the update.',
        })
        refreshUnread()
        if (notificationsOpen) {
          void getUserAnnouncements()
            .then(items => { if (active) setAnnouncements(items) })
            .catch(reason => { if (active) setAnnouncementError(reason instanceof Error ? reason.message : 'Unable to load notifications.') })
        }
      })
      .subscribe(status => {
        if (active && status === 'CHANNEL_ERROR') {
          setAnnouncementError('Live notification updates are unavailable. Reload the page to retry.')
        }
      })
    return () => {
      active = false
      void client.removeChannel(channel)
    }
  }, [notificationsOpen, user?.id])

  return (
    <div className={`app-shell${isLiveAuction ? ' app-shell-live-auction' : ''}${isPublicSubmittedXI ? ' app-shell-public-playing-xi' : ''}`}>
      <aside className="desktop-sidebar">
        <Link className="sidebar-brand" to="/dashboard" aria-label="BidArena home">
          <img src="/images/bidarena-logo.png" alt="BidArena" />
        </Link>
        <nav className="sidebar-links" aria-label="Main navigation">
          <NavLink to="/dashboard" end className={homeActive ? 'active' : undefined}><House />Home</NavLink>
          <NavLink to="/auctions"><DoorOpen />Auctions</NavLink>
          <NavLink to="/players"><UserRound />Players</NavLink>
          <NavLink to="/trades"><ArrowLeftRight />Trades</NavLink>
          <NavLink to="/teams"><UsersRound />Teams</NavLink>
          <NavLink to="/profile"><CircleUserRound /><span>Profile</span><AuctionAchievementBadges compact /></NavLink>
          <NavLink to="/help"><CircleHelp />Help &amp; Support</NavLink>
        </nav>
        <div className="sidebar-promo">
          <span className="sidebar-promo-art"><Trophy size={48} /></span>
          <strong>Build Your Squad.</strong>
          <strong>Own <span>The Arena.</span></strong>
        </div>
      </aside>

      <header className="topbar">
        <div className="topbar-actions">
          <div className="notification-menu-wrap">
            <button
              type="button"
              className="icon-button notification-button"
              aria-label={`Notifications${unreadAnnouncementCount ? `, ${unreadAnnouncementCount} unread` : ''}`}
              aria-expanded={notificationsOpen}
              aria-controls="notification-menu"
              onClick={() => { setNotificationsOpen(!notificationsOpen); setOpen(false); setAnnouncementToast(null) }}
            >
              <Bell size={19} />
              {unreadAnnouncementCount > 0 && <span className="notification-unread-badge">{unreadAnnouncementCount > 99 ? '99+' : unreadAnnouncementCount}</span>}
            </button>
            <section id="notification-menu" className="notification-menu" aria-label="Notifications" hidden={!notificationsOpen}>
              <header className="notification-menu-heading">
                <strong>Notifications</strong>
                <button type="button" aria-label="Close notifications" onClick={() => setNotificationsOpen(false)}>
                  <X size={15} />
                </button>
              </header>
              {announcementError
                ? <div className="notification-menu-empty"><strong>Unable to load notifications</strong><p>{announcementError}</p></div>
                : announcementsLoading
                  ? <div className="notification-menu-empty"><Bell size={18} aria-hidden="true" /><p>Loading announcements…</p></div>
                  : announcements.length
                    ? <div className="notification-announcement-list">{announcements.map(item => <article key={item.id}>
                      <strong>{item.title}</strong><p>{item.message}</p><time>{new Date(item.created_at).toLocaleString()}</time>
                    </article>)}</div>
                    : <div className="notification-menu-empty"><Bell size={18} aria-hidden="true" /><strong>You're all caught up</strong><p>New updates will appear here.</p></div>}
            </section>
            {announcementToast && <button
              type="button"
              className="notification-toast"
              onClick={() => { setNotificationsOpen(true); setOpen(false); setAnnouncementToast(null) }}
            >
              <Bell size={16} />
              <span><strong>{announcementToast.title}</strong><small>{announcementToast.message}</small></span>
            </button>}
          </div>
          <div className="profile-menu-wrap">
            <button className="profile-trigger" onClick={() => { setOpen(!open); setNotificationsOpen(false) }} aria-expanded={open}>
              <Avatar name={name} url={profile?.avatar_url} />
              <AuctionAchievementBadges compact />
              <span className="profile-trigger-name">{name}</span>
              <ChevronDown size={15} />
            </button>
            {open && (
              <div className="profile-menu">
                <NavLink to="/profile" onClick={() => setOpen(false)}><CircleUserRound size={16} />Profile</NavLink>
                <button onClick={() => void logout()}><DoorOpen size={16} />Sign out</button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="main-content">
        {error && <div className="global-error"><ShieldAlert size={16} />{error}</div>}
        {roomId && roomPresenceError?.roomId === roomId && (
          <div className="global-error"><ShieldAlert size={16} />{roomPresenceError.message}</div>
        )}
        <Outlet />
      </main>

      <nav className="mobile-nav" aria-label="Primary navigation">
        <NavLink to="/dashboard" end className={homeActive ? 'active' : undefined}><House size={18} /><span>Home</span></NavLink>
        <NavLink to="/auctions"><DoorOpen size={18} /><span>Auctions</span></NavLink>
        <NavLink to="/players"><UserRound size={18} /><span>Players</span></NavLink>
        <NavLink to="/trades"><ArrowLeftRight size={18} /><span>Trades</span></NavLink>
        <NavLink to="/teams"><UsersRound size={18} /><span>Teams</span></NavLink>
        <NavLink to="/profile"><CircleUserRound size={18} /><span>Profile</span></NavLink>
        <NavLink to="/help"><CircleHelp size={18} /><span>Help</span></NavLink>
      </nav>
    </div>
  )
}

export function Avatar({ name, url, size = 'normal' }: { name: string; url?: string | null; size?: 'normal' | 'large' }) {
  return <span className={`avatar avatar-${size}`}>{url ? <img src={url} alt={`${name}'s profile`} /> : initials(name)}</span>
}

export function PageLoading({ label = 'Loading your arena...' }: { label?: string }) {
  return <div className="page-loading"><span className="loader-mark"><Zap size={22} fill="currentColor" /></span><p>{label}</p></div>
}
