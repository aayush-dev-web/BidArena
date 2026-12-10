import { Shield } from 'lucide-react'
import { Avatar } from './Layout'
import type { WeeklyAuctionStanding } from '../services/weeklyAuctionLeaderboard'

export function WeeklyLeaderboardList({
  standings,
  currentUserId,
  limit,
}: {
  standings: WeeklyAuctionStanding[]
  currentUserId?: string
  limit?: number
}) {
  const visibleStandings = limit === undefined ? standings : standings.slice(0, limit)

  return (
    <ol className="weekly-leaderboard-list">
      {visibleStandings.map((standing, index) => {
        const isCurrentUser = standing.user_id === currentUserId
        return (
          <li
            className={`weekly-leaderboard-row${isCurrentUser ? ' is-current-user' : ''}`}
            key={standing.user_id}
            aria-current={isCurrentUser ? 'true' : undefined}
          >
            <span className="weekly-leaderboard-rank">#{index + 1}</span>
            <Avatar name={standing.full_name} url={standing.avatar_url} />
            <span className="weekly-leaderboard-owner">
              <strong>{standing.full_name}{isCurrentUser && <small className="weekly-leaderboard-you">You</small>}</strong>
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
            <strong className="weekly-leaderboard-points">{Number(standing.points).toLocaleString()} pts</strong>
          </li>
        )
      })}
    </ol>
  )
}
