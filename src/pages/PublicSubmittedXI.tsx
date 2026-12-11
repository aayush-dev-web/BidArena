import { useEffect, useState } from 'react'
import { ArrowLeft, Crown, Shield, UserRound } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { Avatar, PageLoading } from '../components/Layout'
import { Alert } from '../components/UI'
import { readableError } from '../lib/utils'
import { getSubmittedPlayingXI } from '../services/playingXI'
import { getLocalPlayerPhoto } from '../services/playerPhotos'
import type { PublicSubmittedXI } from '../types/playingXI'
import '../components/SubmittedLineups.css'

export default function PublicSubmittedXI() {
  const { id = '', teamId = '' } = useParams()
  const [lineup, setLineup] = useState<PublicSubmittedXI | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void getSubmittedPlayingXI(id, teamId)
      .then(result => { if (active) setLineup(result) })
      .catch(reason => { if (active) setError(readableError(reason)) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [id, teamId])

  if (loading) return <PageLoading label="Loading the submitted Playing XI..." />

  return (
    <div className="page-stack public-playing-xi-page">
      <Link className="back-link" to="/leaderboard"><ArrowLeft size={15} /> Back to leaderboard</Link>
      {error && <Alert>{error}</Alert>}
      {lineup && <>
        <header className="public-playing-xi-heading">
          <span className="eyebrow">{lineup.room_name} · {lineup.match_format}</span>
          <h1>{lineup.team_name} <span>Playing XI.</span></h1>
          <div className="public-playing-xi-owner">
            <Avatar name={lineup.owner_name} url={lineup.owner_avatar_url} />
            <span><small>TEAM OWNER</small><strong>{lineup.owner_name}</strong></span>
            {lineup.team_logo_url
              ? <img className="public-playing-xi-team-logo" src={lineup.team_logo_url} alt={`${lineup.team_name} logo`} />
              : <Shield className="public-playing-xi-team-fallback" size={20} />}
          </div>
          {lineup.submitted_at && <small className="public-playing-xi-date">Submitted {new Date(lineup.submitted_at).toLocaleString()}</small>}
        </header>
        <section className="panel public-playing-xi-list">
          <div className="submitted-lineups-heading"><div><span className="eyebrow">BATTING ORDER</span><h2>Submitted lineup</h2></div><span>{lineup.players.length} players</span></div>
          <ol>
            {lineup.players.map(player => (
              <li key={player.player_id}>
                <span className="submitted-lineup-position">{player.batting_position}</span>
                <span className="submitted-lineup-photo">{player.photo_url || getLocalPlayerPhoto(player.name)
                  ? <img src={player.photo_url || getLocalPlayerPhoto(player.name) || ''} alt="" />
                  : <UserRound size={15} />}</span>
                <span className="submitted-lineup-player"><strong>{player.name}</strong><small>{[player.role, player.country, player.speciality].filter(Boolean).join(' · ')}</small></span>
                <span className="submitted-lineup-tags">
                  {player.is_captain && <b><Crown size={11} /> C</b>}
                  {player.is_vice_captain && <b>VC</b>}
                  {player.is_wicketkeeper && <b>WK</b>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </>}
    </div>
  )
}
