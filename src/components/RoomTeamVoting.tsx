import { useCallback, useEffect, useState } from 'react'
import { Check, RefreshCw, Shield, Trophy, UsersRound } from 'lucide-react'
import { Alert, Button } from './UI'
import { readableError } from '../lib/utils'
import { canVoteForRoomTeams, castRoomTeamVote, loadRoomTeamVoteAnalyses, loadRoomTeamVoteLineups, loadRoomTeamVotes } from '../services/playingXI'
import type { RoomTeamVote, RoomTeamVoteAnalysis, RoomTeamVoteLineupPlayer } from '../types/playingXI'
import './RoomTeamVoting.css'

export default function RoomTeamVoting({ roomId }: { roomId: string }) {
  const [votes, setVotes] = useState<RoomTeamVote[]>([])
  const [lineups, setLineups] = useState<Record<string, RoomTeamVoteLineupPlayer[]>>({})
  const [analyses, setAnalyses] = useState<Record<string, RoomTeamVoteAnalysis>>({})
  const [loading, setLoading] = useState(true)
  const [votingTeamId, setVotingTeamId] = useState('')
  const [error, setError] = useState('')
  const [eligible, setEligible] = useState<boolean | null>(null)

  const refresh = useCallback(async () => {
    try {
      const canVote = await canVoteForRoomTeams(roomId)
      setEligible(canVote)
      if (!canVote) {
        setVotes([])
        setLineups({})
        setAnalyses({})
        setError('')
        return
      }
      const [teamVotes, submittedLineups, teamAnalyses] = await Promise.all([
        loadRoomTeamVotes(roomId),
        loadRoomTeamVoteLineups(roomId),
        loadRoomTeamVoteAnalyses(roomId),
      ])
      setVotes(teamVotes)
      setLineups(submittedLineups)
      setAnalyses(teamAnalyses)
      setError('')
    } catch (reason) {
      setEligible(null)
      setError(readableError(reason))
    } finally {
      setLoading(false)
    }
  }, [roomId])

  useEffect(() => {
    void refresh()
    const interval = window.setInterval(() => void refresh(), 12000)
    return () => window.clearInterval(interval)
  }, [refresh])

  const vote = async (teamId: string) => {
    setVotingTeamId(teamId)
    setError('')
    try {
      await castRoomTeamVote(roomId, teamId)
      await refresh()
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setVotingTeamId('')
    }
  }

  const currentVote = votes.find(item => item.my_vote)
  const totalVotes = votes.reduce((sum, item) => sum + Number(item.vote_count), 0)
  const rankedVotes = [...votes].sort((a, b) => {
    const aScore = analyses[a.team_id]?.overall_score
    const bScore = analyses[b.team_id]?.overall_score
    if (aScore === undefined && bScore === undefined) return a.team_name.localeCompare(b.team_name)
    if (aScore === undefined) return 1
    if (bScore === undefined) return -1
    return bScore - aScore
  })
  const scoredTeams = rankedVotes.filter(item => analyses[item.team_id] && (lineups[item.team_id]?.length ?? 0) > 0)
  const topRatedTeam = scoredTeams[0]
  const allTeamsAnalyzed = votes.length > 0
    && votes.every(item => (lineups[item.team_id]?.length ?? 0) > 0 && Boolean(analyses[item.team_id]))

  if (eligible === false) return null
  if (eligible === null && !error) return null
  if (eligible === null) {
    return <section className="panel room-team-voting"><Alert>{error}<button type="button" className="text-button" onClick={() => { setLoading(true); void refresh() }}>Retry</button></Alert></section>
  }

  return (
    <section className="panel room-team-voting">
      <header className="room-team-voting-heading">
        <div>
          <span className="eyebrow">AUCTION PARTICIPANT VOTE</span>
          <h2><Trophy size={18} /> Vote for the best team</h2>
          <p>Compare submitted XIs by category and overall rating, then vote for another team. Ratings use verified format-specific statistics; AI only explains the scores and does not decide the ranking.</p>
        </div>
        <button type="button" className="room-team-voting-refresh" onClick={() => void refresh()} aria-label="Refresh team votes" title="Refresh team votes">
          <RefreshCw size={17} />
        </button>
      </header>
      {error && <Alert>{error}<button type="button" className="text-button" onClick={() => { setLoading(true); void refresh() }}>Retry</button></Alert>}
      {currentVote && <p className="room-team-voting-confirmation"><Check size={14} /> Your vote: <strong>{currentVote.team_name}</strong></p>}
      {topRatedTeam && <div className="room-team-voting-leader">
        <Trophy size={17} />
        <span><strong>{allTeamsAnalyzed ? 'Highest-rated Playing XI' : 'Current statistical leader'}</strong><small>{topRatedTeam.team_name} · {analyses[topRatedTeam.team_id].overall_score.toFixed(1)}%</small></span>
      </div>}
      {!allTeamsAnalyzed && scoredTeams.length > 0 && <p className="room-team-voting-pending">Ratings are provisional until every team submits an XI and its analysis is ready.</p>}
      {allTeamsAnalyzed && <p className="room-team-voting-pending">This is a statistics-based ranking, not an actual match result.</p>}
      {loading && votes.length === 0
        ? <p className="room-team-voting-message">Loading auction teams…</p>
        : votes.length === 0
          ? <div className="room-team-voting-empty"><UsersRound size={20} /><strong>No teams have joined this auction yet.</strong></div>
          : <div className="room-team-voting-list">{rankedVotes.map(item => {
            const lineup = lineups[item.team_id] ?? []
            const analysis = analyses[item.team_id]
            const rank = scoredTeams.findIndex(team => team.team_id === item.team_id) + 1
            return <article className={`room-team-voting-card${item.my_vote ? ' is-my-vote' : ''}${rank === 1 ? ' is-top-rated' : ''}`} key={item.team_id}>
              <div className="room-team-voting-row">
                <span className="room-team-voting-logo">{item.logo_url ? <img src={item.logo_url} alt="" /> : <Shield size={17} />}</span>
                <strong>{item.team_name}{item.is_my_team && <small className="room-team-voting-own-label">Your team</small>}{rank > 0 && <small className="room-team-voting-rank">#{rank}</small>}</strong>
                <span className="room-team-voting-count">{item.vote_count} {item.vote_count === 1 ? 'vote' : 'votes'}</span>
                <Button
                  type="button"
                  variant={item.my_vote ? 'secondary' : 'primary'}
                  onClick={() => void vote(item.team_id)}
                  loading={votingTeamId === item.team_id}
                  disabled={Boolean(votingTeamId) || item.my_vote || item.is_my_team}
                >
                  {item.my_vote ? 'Your vote' : item.is_my_team ? 'Your team' : 'Vote'}
                </Button>
              </div>
              <div className="room-team-voting-scores" aria-label={`${item.team_name} Playing XI category scores`}>
                <strong>XI ratings <span>{analysis ? `${analysis.overall_score.toFixed(1)}% overall` : 'Analysis pending'}</span></strong>
                <div className="room-team-voting-score-grid">
                  {([
                    ['opening', 'Opening'],
                    ['middle_order', 'Middle order'],
                    ['all_rounders', 'All-rounders'],
                    ['bowling_attack', 'Bowling'],
                  ] as const).map(([key, label]) => {
                    const score = analysis?.analysis_data.categories?.[key]?.score
                    return <div className="room-team-voting-score" key={key}>
                      <span>{label}</span>
                      <div><i style={{ width: `${score === undefined ? 0 : Math.max(0, Math.min(100, score))}%` }} /></div>
                      <b>{score === undefined ? '—' : `${score.toFixed(1)}%`}</b>
                    </div>
                  })}
                </div>
                {analysis?.analysis_data.narrative?.overview && <p className="room-team-voting-analysis-note">{analysis.analysis_data.narrative.overview}</p>}
              </div>
              <div className="room-team-voting-lineup" aria-label={`${item.team_name} Playing XI`}>
                <strong>Playing XI <span>{lineup.length} players</span></strong>
                {lineup.length > 0
                  ? <ol>{lineup.map(player => (
                    <li key={player.player_id}>
                      <span className="room-team-voting-position">{player.batting_position}</span>
                      <span className="room-team-voting-player">{player.player_name}<small>{player.role}</small></span>
                      <span className="room-team-voting-player-badges">
                        {player.is_captain && <b>C</b>}
                        {player.is_vice_captain && <b>VC</b>}
                        {player.is_wicketkeeper && <b>WK</b>}
                      </span>
                    </li>
                  ))}</ol>
                  : <p>Playing XI not submitted yet.</p>}
              </div>
            </article>
          })}</div>}
      <small className="room-team-voting-total">{totalVotes} {totalVotes === 1 ? 'vote' : 'votes'} · identities are private</small>
    </section>
  )
}
