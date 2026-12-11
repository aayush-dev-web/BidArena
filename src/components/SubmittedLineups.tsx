import { Crown, Shield, UserRound } from 'lucide-react'
import type { RoomSubmittedLineup } from '../types/playingXI'
import './SubmittedLineups.css'

export function SubmittedLineups({ lineups }: { lineups: RoomSubmittedLineup[] }) {
  return (
    <section className="panel submitted-lineups">
      <header className="submitted-lineups-heading">
        <div><span className="eyebrow">ALL SUBMITTED LINEUPS</span><h2>Playing XIs</h2></div>
        <span>{lineups.length} submitted</span>
      </header>
      {lineups.length
        ? <div className="submitted-lineup-list">{lineups.map(lineup => (
          <details className="submitted-lineup-card" key={lineup.team_id} open>
            <summary>
              <span className="submitted-lineup-logo">
                {lineup.team_logo_url ? <img src={lineup.team_logo_url} alt="" /> : <Shield size={17} />}
              </span>
              <span className="submitted-lineup-team"><strong>{lineup.team_name}</strong><small>{lineup.owner_name} · {lineup.players.length} players</small></span>
              <span className="submitted-lineup-toggle">{lineup.players.length} players</span>
            </summary>
            <ol>
              {lineup.players.map(player => (
                <li key={player.player_id}>
                  <span className="submitted-lineup-position">{player.batting_position}</span>
                  <span className="submitted-lineup-photo">
                    {player.player?.photo_url
                      ? <img src={player.player.photo_url} alt="" loading="lazy" />
                      : <UserRound size={15} />}
                  </span>
                  <span className="submitted-lineup-player">
                    <strong>{player.player?.name || 'Player'}</strong>
                    <small>{[player.player?.role, player.player?.country].filter(Boolean).join(' · ')}</small>
                  </span>
                  <span className="submitted-lineup-tags">
                    {player.is_captain && <b><Crown size={11} /> C</b>}
                    {player.is_vice_captain && <b>VC</b>}
                    {player.is_wicketkeeper && <b>WK</b>}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        ))}</div>
        : <p className="submitted-lineups-empty">Submitted XIs will appear here as teams finish their selections.</p>}
    </section>
  )
}
