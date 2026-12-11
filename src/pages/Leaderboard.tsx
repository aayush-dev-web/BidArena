import { useEffect, useState } from 'react'
import { ArrowLeft, Medal, Shield, Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Avatar, PageLoading } from '../components/Layout'
import { Alert } from '../components/UI'
import { WeeklyLeaderboardList } from '../components/WeeklyLeaderboardList'
import { readableError } from '../lib/utils'
import { getWeeklyAuctionLeaderboard, type WeeklyAuctionLeaderboard } from '../services/weeklyAuctionLeaderboard'
import { useAuth } from '../context/AuthContext'

export default function Leaderboard() {
  const { user } = useAuth()
  const [result, setResult] = useState<WeeklyAuctionLeaderboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void getWeeklyAuctionLeaderboard()
      .then(data => { if (active) setResult(data) })
      .catch(reason => { if (active) setError(`Leaderboard could not be loaded: ${readableError(reason)}`) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  if (loading) return <PageLoading label="Loading the weekly leaderboard..." />

  return (
    <div className="page-stack leaderboard-page">
      <Link className="back-link" to="/dashboard"><ArrowLeft size={15} /> Back to dashboard</Link>
      <section className="leaderboard-heading">
        <span className="eyebrow"><Medal size={14} /> WEEKLY CHALLENGE</span>
        <h1>Auction player <span>leaderboard.</span></h1>
        <p>Ranked by points earned across completed auctions this week. Team owners earn the rating of their submitted Playing XI.</p>
        <span className="leaderboard-week">Week of {result?.week_start ? new Date(`${result.week_start}T00:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' }) : '—'}</span>
      </section>

      {error && <Alert>{error}</Alert>}

      {result?.weekly_winner && (
        <section className="leaderboard-winner">
          <Trophy size={20} />
          <Avatar name={result.weekly_winner.full_name} url={result.weekly_winner.avatar_url} />
          <span className="leaderboard-winner-owner">
            <strong>{result.weekly_winner.full_name}</strong>
            <small>{result.weekly_winner.reason === 'threshold' ? 'Reached 10,000 points first' : 'Top scorer at week end'}</small>
          </span>
          <span className="leaderboard-winner-team">
            {result.weekly_winner.team_logo_url
              ? <img src={result.weekly_winner.team_logo_url} alt="" />
              : <Shield size={15} />}
            {result.weekly_winner.team_name || 'Team'}
          </span>
          <strong className="leaderboard-winner-points">{Number(result.weekly_winner.points).toLocaleString()} pts</strong>
        </section>
      )}

      {result?.leaderboard.length
        ? <section className="leaderboard-panel" aria-label="Weekly player rankings">
          <div className="leaderboard-panel-heading">
            <div><span className="eyebrow">ALL PLAYERS</span><h2>Weekly standings</h2></div>
            <span>{result.leaderboard.length} ranked</span>
          </div>
          <WeeklyLeaderboardList
            standings={result.leaderboard}
            currentUserId={user?.id}
            weeklyWinnerUserId={result.weekly_winner?.user_id}
            previousWinnerUserId={result.previous_winner?.user_id}
          />
        </section>
        : !error && <div className="leaderboard-empty"><Trophy size={24} /><strong>No weekly points yet</strong><p>Players with completed auctions and submitted Playing XIs will appear here.</p></div>}
    </div>
  )
}
