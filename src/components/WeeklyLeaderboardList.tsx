import { Shield } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Avatar } from './Layout'
import type { WeeklyAuctionStanding } from '../services/weeklyAuctionLeaderboard'

export function WeeklyLeaderboardList({
  standings,
  currentUserId,
  weeklyWinnerUserId,
  previousWinnerUserId,
  limit,
}: {
  standings: WeeklyAuctionStanding[]
  currentUserId?: string
  weeklyWinnerUserId?: string | null
  previousWinnerUserId?: string | null
  limit?: number
}) {
  const visibleStandings = limit === undefined ? standings : standings.slice(0, limit)

  return (
    <ol className="weekly-leaderboard-list">
      {visibleStandings.map((standing, index) => {
        const isCurrentUser = standing.user_id === currentUserId
        const isCurrentLeader = index === 0
        const isWeeklyWinner = standing.user_id === weeklyWinnerUserId || standing.user_id === previousWinnerUserId
        return (
          <li
            className={`weekly-leaderboard-row${isCurrentUser ? ' is-current-user' : ''}`}
            key={standing.user_id}
            aria-current={isCurrentUser ? 'true' : undefined}
          >
            <span className="weekly-leaderboard-rank">#{index + 1}</span>
            <Avatar name={standing.full_name} url={standing.avatar_url} />
            <span className="weekly-leaderboard-owner">
              <strong>
                {standing.full_name}
                {isCurrentLeader && <img className="weekly-leaderboard-badge" src="/images/badges/leaderboard-leader.png" alt="Weekly leaderboard leader" title="Weekly leaderboard leader" />}
                {isWeeklyWinner && <img className="weekly-leaderboard-badge" src="/images/badges/best-auction-player.png" alt="Best auction player of the week" title="Best auction player of the week" />}
                {isCurrentUser && <small className="weekly-leaderboard-you">You</small>}
              </strong>
              {standing.username && <small>@{standing.username}</small>}
            </span>
            <span className="weekly-leaderboard-team">
              <span className="weekly-leaderboard-team-logo" aria-hidden="true">
                {standing.team_logo_url
                  ? <img src={standing.team_logo_url} alt="" loading="lazy" />
                  : <Shield size={15} />}
              </span>
              <span className="weekly-leaderboard-team-name">{standing.team_name || 'Team'}</span>
            </span>
            <span className="weekly-leaderboard-meta">
              <strong className="weekly-leaderboard-points">{Number(standing.points).toLocaleString()} pts</strong>
              {standing.room_id && standing.team_id && <Link
                className="weekly-lineup-link"
                to={`/rooms/${standing.room_id}/playing-xi/${standing.team_id}`}
                aria-label={`View ${standing.team_name || 'team'} Playing XI`}
              >View XI</Link>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
