import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, DoorOpen, Medal, Plus, Shield, Trophy, UsersRound, Zap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { Alert, Button } from '../components/UI'
import { Avatar, PageLoading } from '../components/Layout'
import { WeeklyLeaderboardList } from '../components/WeeklyLeaderboardList'
import { formatCurrency, readableError } from '../lib/utils'
import { deleteMyAuctionHistory, getMyAuctionHistory, type UserAuctionHistory } from '../services/auctionHistory'
import { getDashboardData } from '../services/data'
import { getLocalPlayerPhoto } from '../services/playerPhotos'
import { getWeeklyAuctionLeaderboard, type WeeklyAuctionLeaderboard } from '../services/weeklyAuctionLeaderboard'
import type { AuctionRoom, Team } from '../types'

export default function Dashboard() {
  const { profile, user } = useAuth()
  const [rooms, setRooms] = useState<AuctionRoom[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [auctionHistory, setAuctionHistory] = useState<UserAuctionHistory[]>([])
  const [weeklyLeaderboard, setWeeklyLeaderboard] = useState<WeeklyAuctionLeaderboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [deletingHistoryId, setDeletingHistoryId] = useState('')
  const [error, setError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [leaderboardError, setLeaderboardError] = useState('')

  const load = useCallback(async () => {
    if (!user) return
    try {
      const [data] = await Promise.all([
        getDashboardData(user.id),
        getMyAuctionHistory()
          .then(history => { setAuctionHistory(history); setHistoryError('') })
          .catch(reason => setHistoryError(`Auction history could not be loaded: ${readableError(reason)}`)),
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

  const deleteHistory = async (item: UserAuctionHistory) => {
    if (!window.confirm(`Delete "${item.room_name}" from your saved auction history? This cannot be undone.`)) return
    setDeletingHistoryId(item.id)
    setHistoryError('')
    try {
      await deleteMyAuctionHistory(item.id)
      setAuctionHistory(current => current.filter(entry => entry.id !== item.id))
    } catch (reason) {
      setHistoryError(readableError(reason))
    } finally {
      setDeletingHistoryId('')
    }
  }

  const firstName = profile?.full_name?.trim().split(/\s+/)[0] || user?.email?.split('@')[0] || 'Player'
  const liveRooms = rooms.filter(room => room.status === 'live').length
  const waitingRooms = rooms.filter(room => room.status === 'waiting').length
  const recentRooms = rooms.slice(0, 3)

  if (loading) return <PageLoading />

  return (
    <div className="page-stack dashboard-page dashboard-home">
      <section className="welcome-panel dashboard-hero">
        {profile?.hero_image_url && <img className="dashboard-hero-photo" src={profile.hero_image_url} alt="" aria-hidden="true" />}
        <div className="welcome-copy">
          <span className="eyebrow"><span className="live-dot" /> YOUR ARENA</span>
          <h1>Good to see you, <span>{firstName}</span></h1>
          <p>Your cricket auction hub. Check your rooms, teams, and next move.</p>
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
          <div><span className="eyebrow">WEEKLY CHALLENGE</span><h2><Medal size={17} /> Auction player of the week</h2></div>
          <Link className="home-view-all" to="/leaderboard">Full leaderboard <ArrowRight size={14} /></Link>
        </div>
        {leaderboardError && <Alert>{leaderboardError}</Alert>}
        {weeklyLeaderboard?.weekly_winner
          ? <div className="home-weekly-winner">
            <Trophy size={18} />
            <Avatar name={weeklyLeaderboard.weekly_winner.full_name} url={weeklyLeaderboard.weekly_winner.avatar_url} />
            <span className="home-weekly-winner-owner">
              <strong>{weeklyLeaderboard.weekly_winner.full_name}</strong>
              <small>{weeklyLeaderboard.weekly_winner.reason === 'threshold' ? 'Reached 10,000 points first' : 'Top scorer at week end'}</small>
            </span>
            <span className="home-weekly-winner-team">
              {weeklyLeaderboard.weekly_winner.team_logo_url
                ? <img src={weeklyLeaderboard.weekly_winner.team_logo_url} alt="" />
                : <Shield size={14} />}
              {weeklyLeaderboard.weekly_winner.team_name || 'Team'}
            </span>
            <b>{Number(weeklyLeaderboard.weekly_winner.points).toLocaleString()} pts</b>
          </div>
          : <p className="home-weekly-note">Team owners earn points equal to their submitted XI rating after each completed auction. The top scorer at week end wins if nobody reaches 10,000 first.</p>}
        {weeklyLeaderboard?.leaderboard.length
          ? <WeeklyLeaderboardList
              standings={weeklyLeaderboard.leaderboard}
              currentUserId={user?.id}
              weeklyWinnerUserId={weeklyLeaderboard.weekly_winner?.user_id}
              previousWinnerUserId={weeklyLeaderboard.previous_winner?.user_id}
              limit={5}
            />
          : !leaderboardError && <p className="home-weekly-note">No points have been awarded this week yet. Submit a Playing XI after a completed auction to earn points.</p>}
        {weeklyLeaderboard?.previous_winner && <div className="home-previous-winner">
          <Avatar name={weeklyLeaderboard.previous_winner.full_name} url={weeklyLeaderboard.previous_winner.avatar_url} />
          <span className="home-previous-winner-owner"><small>LAST WEEK</small><strong>{weeklyLeaderboard.previous_winner.full_name}</strong></span>
          <span className="home-previous-team">
            {weeklyLeaderboard.previous_winner.team_logo_url
              ? <img src={weeklyLeaderboard.previous_winner.team_logo_url} alt="" />
              : <Shield size={14} />}
            {weeklyLeaderboard.previous_winner.team_name || 'Team'}
          </span>
          <b>{Number(weeklyLeaderboard.previous_winner.points).toLocaleString()} pts</b>
        </div>}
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

      <section className="home-auction-history">
        <div className="home-section-heading">
          <div><span className="eyebrow">YOUR AUCTION RECORD</span><h2>Completed auctions</h2></div>
          <span className="home-history-count">{auctionHistory.length} saved</span>
        </div>
        {historyError && <Alert>{historyError}</Alert>}
        {auctionHistory.length === 0
          ? <div className="home-history-empty"><strong>No completed auctions saved yet</strong><p>When an auction you joined or hosted finishes, its team and bought players will appear here.</p></div>
          : <div className="home-history-list">{auctionHistory.map(item => (
            <article className="home-history-card" key={item.id}>
              <div className="home-history-card-heading">
                <span className="home-recent-icon"><Trophy size={17} /></span>
                <span className="home-history-title"><strong>{item.room_name}</strong><small>{item.match_format} · {new Date(item.auction_date).toLocaleString()}</small></span>
                <span className="home-history-team">{item.team_name || 'No team'} · {item.players.length} players</span>
                <Button type="button" className="button-small" variant="danger" disabled={deletingHistoryId === item.id} loading={deletingHistoryId === item.id} onClick={() => void deleteHistory(item)}>Delete</Button>
              </div>
              {item.players.length > 0
                ? <ul className="home-history-players">{item.players.map(player => (
                  <li key={player.player_id}>
                    <span className="home-history-player-photo">{(player.photo_url || getLocalPlayerPhoto(player.name))
                      ? <img src={player.photo_url || getLocalPlayerPhoto(player.name) || ''} alt="" loading="lazy" />
                      : <Shield size={14} />}</span>
                    <span><strong>{player.name}</strong><small>{player.role}{player.country ? ` · ${player.country}` : ''}</small></span>
                    <strong>{formatCurrency(player.purchase_price)}</strong>
                  </li>
                ))}</ul>
                : <p className="home-history-no-players">No players were purchased by your team in this auction.</p>}
            </article>
          ))}</div>}
      </section>
    </div>
  )
}

function RecentRoom({ room }: { room: AuctionRoom }) {
  const status = { waiting: 'Waiting', live: 'Live', completed: 'Completed' }[room.status]
  return (
    <Link className="home-recent-room" to={`/rooms/${room.id}`}>
      <span className="home-recent-icon"><Trophy size={17} /></span>
      <span className="home-recent-info"><strong>{room.room_name}</strong><small>{room.match_format} · {new Date(room.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</small></span>
      <span className={`status-pill status-${room.status}`}><i />{status}</span>
      <ArrowUpRight className="home-recent-arrow" size={16} />
    </Link>
  )
}
