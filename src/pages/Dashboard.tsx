import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, DoorOpen, Medal, Plus, Shield, Trophy, UsersRound, Zap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { Alert } from '../components/UI'
import { Avatar, PageLoading } from '../components/Layout'
import { WeeklyLeaderboardList } from '../components/WeeklyLeaderboardList'
import { getVisibleAuctionRooms, readableError } from '../lib/utils'
import { getDashboardData } from '../services/data'
import { getWeeklyAuctionLeaderboard, type WeeklyAuctionLeaderboard } from '../services/weeklyAuctionLeaderboard'
import type { AuctionRoom, Team } from '../types'

export default function Dashboard() {
  const { profile, user } = useAuth()
  const [rooms, setRooms] = useState<AuctionRoom[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [weeklyLeaderboard, setWeeklyLeaderboard] = useState<WeeklyAuctionLeaderboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [leaderboardError, setLeaderboardError] = useState('')

  const load = useCallback(async () => {
    if (!user) return
    try {
      const [data] = await Promise.all([
        getDashboardData(user.id),
        getWeeklyAuctionLeaderboard()
          .then(result => { setWeeklyLeaderboard(result); setLeaderboardError('') })
          .catch(reason => setLeaderboardError(`Weekly leaderboard could not be loaded: ${readableError(reason)}`)),
      ])
      setRooms(data.rooms)
      setTeams(data.teams)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load your dashboard.')
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => { void load() }, [load])

  const firstName = profile?.full_name?.trim().split(/\s+/)[0] || user?.email?.split('@')[0] || 'Player'
  const liveRooms = rooms.filter(room => room.status === 'live').length
  const waitingRooms = rooms.filter(room => room.status === 'waiting').length
  const recentRooms = getVisibleAuctionRooms(rooms)

  if (loading) return <PageLoading />

  return (
    <div className="page-stack dashboard-page dashboard-home">
      <section className="welcome-panel dashboard-hero">
        {profile?.hero_image_url && <img className="dashboard-hero-photo" src={profile.hero_image_url} alt="" aria-hidden="true" />}
        <div className="welcome-copy">
          <span className="eyebrow">WELCOME BACK,</span>
          <h1>{firstName}</h1>
          <p>Good to see you again. Let&apos;s build your dream team.</p>
        </div>
      </section>

      {error && <Alert>{error}<button className="text-button" onClick={() => { setLoading(true); void load() }}>Try again</button></Alert>}

      <section className="home-stats" aria-label="Your BidArena overview">
        <Link className="home-stat-card" to="/auctions">
          <span className="home-stat-icon"><DoorOpen size={18} /></span>
          <span className="home-stat-copy"><small>YOUR ROOMS</small><strong>{rooms.length}</strong><span>Auctions joined or hosted</span></span>
          <ArrowUpRight className="home-stat-arrow" size={16} />
        </Link>
        <Link className="home-stat-card" to="/auctions">
          <span className="home-stat-icon home-stat-live"><Zap size={18} /></span>
          <span className="home-stat-copy"><small>LIVE NOW</small><strong>{liveRooms}</strong><span>{waitingRooms} waiting to start</span></span>
          <ArrowUpRight className="home-stat-arrow" size={16} />
        </Link>
        <Link className="home-stat-card" to="/teams">
          <span className="home-stat-icon"><Shield size={18} /></span>
          <span className="home-stat-copy"><small>YOUR TEAMS</small><strong>{teams.length}</strong><span>Franchises across rooms</span></span>
          <ArrowUpRight className="home-stat-arrow" size={16} />
        </Link>
      </section>

      <section className="home-weekly-leaderboard">
        <div className="home-section-heading">
          <div><span className="eyebrow">WEEKLY CHALLENGE</span><h2><Medal size={17} /> Best Auction Players of the Week</h2></div>
          <Link className="home-view-all" to="/leaderboard">Full leaderboard <ArrowRight size={14} /></Link>
        </div>
        {leaderboardError && <Alert>{leaderboardError}</Alert>}
        {weeklyLeaderboard?.winner_history_warning && (
          <div className="home-weekly-history-warning" role="status">
            {weeklyLeaderboard.winner_history_warning}
          </div>
        )}
        {weeklyLeaderboard?.winner_history.length
          ? <ol className="home-weekly-award-list">
              {weeklyLeaderboard.winner_history.map(winner => (
                <li className="home-weekly-award" key={winner.week_start}>
                  <Avatar name={winner.full_name} url={winner.avatar_url} />
                  <span className="home-weekly-award-owner">
                    <strong>
                      {winner.full_name}
                      <img
                        className="weekly-leaderboard-badge"
                        src="/images/badges/best-auction-player.png"
                        alt="Best auction player of the week"
                        title="Best auction player of the week"
                      />
                    </strong>
                    <small>Week of {new Date(`${winner.week_start}T12:00:00`).toLocaleDateString()}</small>
                  </span>
                  <span className="home-weekly-award-team">
                    {winner.team_logo_url
                      ? <img src={winner.team_logo_url} alt="" loading="lazy" />
                      : <Shield size={14} />}
                    {winner.team_name || 'Team'}
                  </span>
                  <b>{Number(winner.points).toLocaleString()} pts</b>
                </li>
              ))}
            </ol>
          : !leaderboardError && <p className="home-weekly-note">No weekly winners yet. Winners will be saved here after each completed week.</p>}
        <div className="home-current-leaderboard-heading">Current leading leaderboard</div>
        {weeklyLeaderboard?.leaderboard.length
          ? <WeeklyLeaderboardList
              standings={weeklyLeaderboard.leaderboard}
              currentUserId={user?.id}
              weeklyWinnerUserId={weeklyLeaderboard.weekly_winner?.user_id}
              previousWinnerUserId={weeklyLeaderboard.previous_winner?.user_id}
              limit={5}
            />
          : !leaderboardError && <p className="home-weekly-note">No points have been awarded this week yet. Submit a Playing XI after a completed auction to earn points.</p>}
      </section>

      <section className="home-action-section">
        <div className="home-section-heading">
          <div><span className="eyebrow">JUMP RIGHT IN</span><h2>What would you like to do?</h2></div>
        </div>
        <div className="home-actions-grid">
          <Link className="home-action-card home-action-primary" to="/rooms/create">
            <span className="home-action-icon"><Plus size={19} /></span>
            <span><strong>Create an auction</strong><small>Set up a private room for your group</small></span>
            <ArrowRight size={17} />
          </Link>
          <Link className="home-action-card" to="/rooms/join">
            <span className="home-action-icon"><DoorOpen size={19} /></span>
            <span><strong>Join a room</strong><small>Enter an invite code from your host</small></span>
            <ArrowRight size={17} />
          </Link>
          <Link className="home-action-card" to="/profile">
            <span className="home-action-icon"><UsersRound size={19} /></span>
            <span><strong>Set up your team identity</strong><small>Add your team's name and badge</small></span>
            <ArrowRight size={17} />
          </Link>
        </div>
      </section>

      <section className="home-recent-section">
        <div className="home-section-heading">
          <div><span className="eyebrow">BACK IN THE ARENA</span><h2>Recent auctions</h2></div>
          <Link className="home-view-all" to="/auctions">View all <ArrowRight size={14} /></Link>
        </div>
        {recentRooms.length
          ? <div className="home-recent-list">{recentRooms.map(room => <RecentRoom key={room.id} room={room} />)}</div>
          : <div className="home-first-room">
            <span className="home-first-room-icon"><Trophy size={21} /></span>
            <div><strong>Your first auction is waiting</strong><p>Create a room for your group or join one with an invite code.</p></div>
            <div className="home-first-room-actions">
              <Link className="button button-primary button-small" to="/rooms/create"><Plus size={14} />Create room</Link>
              <Link className="button button-secondary button-small" to="/rooms/join">Join room</Link>
            </div>
          </div>}
      </section>

    </div>
  )
}

function RecentRoom({ room }: { room: AuctionRoom }) {
  const status = { waiting: 'Waiting', live: 'Live', completed: 'Completed' }[room.status]
  return (
    <Link className="home-recent-room" to={room.status === 'live' ? `/rooms/${room.id}/auction` : `/rooms/${room.id}`}>
      <span className="home-recent-icon"><Trophy size={17} /></span>
      <span className="home-recent-info"><strong>{room.room_name}</strong><small>{room.match_format} · {new Date(room.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</small></span>
      <span className={`status-pill status-${room.status}`}><i />{status}</span>
      <ArrowUpRight className="home-recent-arrow" size={16} />
    </Link>
  )
}
