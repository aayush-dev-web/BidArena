import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, Check, Clock3, Crown, LockKeyhole, Save, Sparkles, UserRound, UsersRound } from 'lucide-react'
import { Alert, Button } from '../components/UI'
import { PageLoading } from '../components/Layout'
import { SubmittedLineups } from '../components/SubmittedLineups'
import { useAuth } from '../context/AuthContext'
import { formatCurrency, readableError } from '../lib/utils'
import { supabase } from '../lib/supabase'
import { getLocalPlayerPhoto } from '../services/playerPhotos'
import CountryFlag from '../components/CountryFlag'
import { loadPlayingXI, requestRoomTeamJudgment, requestTeamAnalysis, savePlayingXI } from '../services/playingXI'
import type { PlayingXIData, RoomTeamJudgment, XIPlayer } from '../types/playingXI'
import TeamAnalysisPage from './TeamAnalysis'
import './PlayingXI.css'

function playerHas(player: XIPlayer, role: string) {
  return `${player.role} ${player.speciality ?? ''}`.toLowerCase().includes(role)
}

export default function PlayingXI({ embedded = false }: { embedded?: boolean }) {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const [data, setData] = useState<PlayingXIData | null>(null)
  const [roomJudgment, setRoomJudgment] = useState<RoomTeamJudgment | null>(null)
  const [teamId, setTeamId] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [captainId, setCaptainId] = useState('')
  const [viceCaptainId, setViceCaptainId] = useState('')
  const [wicketkeeperId, setWicketkeeperId] = useState('')
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [judging, setJudging] = useState(false)
  const [judgmentMessage, setJudgmentMessage] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showEmbeddedAnalysis, setShowEmbeddedAnalysis] = useState(false)
  const [now, setNow] = useState(0)

  const load = useCallback(async () => {
    if (!user || !id) return
    try {
      const result = await loadPlayingXI(id, user.id, teamId || undefined)
      setData(result)
      setRoomJudgment(result.roomJudgment)
      setTeamId(current => current || result.selectedTeam?.id || '')
      setError('')
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setLoading(false)
    }
  }, [id, teamId, user])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])
  useEffect(() => {
    if (!supabase || !id) return
    const db = supabase
    const channel = db.channel(`playing-xi-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'playing_xi_submissions', filter: `room_id=eq.${id}` }, () => void load())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'auction_state', filter: `room_id=eq.${id}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trading_windows', filter: `room_id=eq.${id}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trade_proposals', filter: `room_id=eq.${id}` }, () => void load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_team_judgments', filter: `room_id=eq.${id}` }, () => void load())
      .subscribe()
    return () => { void db.removeChannel(channel) }
  }, [id, load])
  useEffect(() => {
    if (!data?.selectedTeam) return
    setSelectedIds(data.lineup.map(player => player.player_id))
    setCaptainId(data.lineup.find(player => player.is_captain)?.player_id ?? '')
    setViceCaptainId(data.lineup.find(player => player.is_vice_captain)?.player_id ?? '')
    setWicketkeeperId(data.lineup.find(player => player.is_wicketkeeper)?.player_id ?? '')
  }, [data?.selectedTeam?.id, data?.submission?.updated_at])

  const selectedTeam = data?.selectedTeam ?? null
  const minimumPlayers = data?.settings?.minimum_players ?? 11
  const maximumPlayers = data?.settings?.maximum_players ?? 11
  const minBatters = data?.settings?.role_requirements.min_batters ?? 0
  const minBowlingOptions = data?.settings?.role_requirements.min_bowling_options ?? 0
  const minKeepers = data?.settings?.role_requirements.min_wicketkeepers ?? 0
  const maxOverseas = data?.settings?.role_requirements.max_overseas_players ?? null
  const homeCountry = data?.settings?.role_requirements.home_country ?? ''
  const allowCaptainWicketkeeper = data?.settings?.role_requirements.allow_captain_wicketkeeper ?? true
  const allowViceKeeper = data?.settings?.role_requirements.allow_vice_captain_wicketkeeper ?? true
  const selectedPlayers = useMemo(() => selectedIds
    .map(playerId => data?.purchases.find(player => player.player_id === playerId))
    .filter((player): player is XIPlayer => Boolean(player)), [data?.purchases, selectedIds])
  const filteredPlayers = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    return (data?.purchases ?? []).filter(player => {
      const matchesSearch = !term || `${player.name} ${player.country ?? ''} ${player.role} ${player.speciality ?? ''}`.toLocaleLowerCase().includes(term)
      const matchesRole = roleFilter === 'all' || playerHas(player, roleFilter)
      return matchesSearch && matchesRole
    })
  }, [data?.purchases, roleFilter, search])
  const locked = Boolean(data?.submission?.status === 'submitted' && !data.settings?.allow_post_submission_changes)
  const keeperRolesValid = (allowCaptainWicketkeeper || captainId !== wicketkeeperId)
    && (allowViceKeeper || viceCaptainId !== wicketkeeperId)
  const selectedBatters = selectedPlayers.filter(player =>
    ['batter', 'batsman', 'wicketkeeper-batter', 'wicketkeeper'].includes(player.role.toLowerCase()),
  ).length
  const selectedBowlingOptions = selectedPlayers.filter(player =>
    ['bowler', 'all-rounder', 'allrounder'].includes(player.role.toLowerCase())
    || (player.speciality ?? '').toLowerCase().includes('bowler'),
  ).length
  const selectedOverseas = homeCountry
    ? selectedPlayers.filter(player => !player.country || player.country.toLowerCase() !== homeCountry.toLowerCase()).length
    : 0
  const selectedWicketkeeperIsValid = selectedPlayers.some(player =>
    player.player_id === wicketkeeperId && (playerHas(player, 'wicketkeeper') || playerHas(player, 'keeper')),
  )
  const submitBlockers = [
    !selectedTeam ? 'Choose a team you own or manage.' : '',
    !data?.readyForSelection ? 'The auction must be complete and trading closed before saving a lineup.' : '',
    locked ? 'This submitted lineup is locked; ask the host to allow changes.' : '',
    selectedIds.length < minimumPlayers ? `Select at least ${minimumPlayers} players.` : '',
    selectedIds.length > maximumPlayers ? `Select no more than ${maximumPlayers} players.` : '',
    minBatters > selectedBatters ? `Select at least ${minBatters} batter(s).` : '',
    minBowlingOptions > selectedBowlingOptions ? `Select at least ${minBowlingOptions} bowling option(s).` : '',
    minKeepers > 0 && (!wicketkeeperId || !selectedIds.includes(wicketkeeperId) || !selectedWicketkeeperIsValid)
      ? 'Choose a selected player with a wicketkeeping role.' : '',
    maxOverseas !== null && !homeCountry ? 'The host must set a home country for the overseas-player limit.' : '',
    maxOverseas !== null && selectedOverseas > maxOverseas
      ? `The XI exceeds the limit of ${maxOverseas} overseas player(s).` : '',
    !captainId || !selectedIds.includes(captainId) ? 'Choose a captain from the selected XI.' : '',
    !viceCaptainId || !selectedIds.includes(viceCaptainId) ? 'Choose a vice-captain from the selected XI.' : '',
    captainId && captainId === viceCaptainId ? 'Captain and vice-captain must be different players.' : '',
    !keeperRolesValid ? 'Captain/wicketkeeper assignments conflict with the host rules.' : '',
    data?.settings?.deadline && now > 0 && Date.parse(data.settings.deadline) <= now && !data.settings.allow_post_submission_changes
      ? 'The submission deadline has passed.' : '',
  ].filter(Boolean)
  const canSubmit = submitBlockers.length === 0
  const allLineupsSubmitted = Boolean(data && data.teams.length > 1 && data.teams.every(team =>
    data.submissions.some(submission => submission.team_id === team.id && submission.status === 'submitted'),
  ))
  const showJudgmentBox = Boolean(data?.submission?.status === 'submitted' || roomJudgment)

  const refresh = () => { setLoading(true); void load() }
  const togglePlayer = (playerId: string) => {
    const removing = selectedIds.includes(playerId)
    setSelectedIds(current => removing
      ? current.filter(idValue => idValue !== playerId)
      : [...current, playerId])
    if (removing) {
      if (captainId === playerId) setCaptainId('')
      if (viceCaptainId === playerId) setViceCaptainId('')
      if (wicketkeeperId === playerId) setWicketkeeperId('')
    }
  }
  const movePlayer = (index: number, direction: -1 | 1) => {
    setSelectedIds(current => {
      const next = [...current]
      const target = index + direction
      if (target < 0 || target >= next.length) return current
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }
  const save = async (submit: boolean) => {
    if (!selectedTeam || selectedTeam.owner_id !== user?.id) {
      setError('You can only create or edit the Playing XI for a team you own.')
      return
    }
    if (submit && !window.confirm(`Submit this Playing XI for ${selectedTeam.team_name}?\n\n${selectedPlayers.map((player, index) => `${index + 1}. ${player.name}`).join('\n')}\n\nCaptain: ${data?.purchases.find(player => player.player_id === captainId)?.name ?? 'Not selected'}\nVice-captain: ${data?.purchases.find(player => player.player_id === viceCaptainId)?.name ?? 'Not selected'}`)) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await savePlayingXI({
        roomId: id,
        teamId: selectedTeam.id,
        playerIds: selectedIds,
        captainId: captainId || null,
        viceCaptainId: viceCaptainId || null,
        wicketkeeperId: wicketkeeperId || null,
        submit,
      })
      let analysisError = ''
      if (submit) {
        try {
          await requestTeamAnalysis(selectedTeam.id)
        } catch (reason) {
          analysisError = readableError(reason)
        }
        setJudging(true)
        setJudgmentMessage('')
        try {
          const judgment = await requestRoomTeamJudgment(id)
          setRoomJudgment(judgment)
        } catch (reason) {
          setJudgmentMessage(readableError(reason))
        } finally {
          setJudging(false)
        }
      }
      await load()
      setNotice(submit
        ? 'Playing XI submitted successfully. The AI judgment panel below compares all team lineups.'
        : 'Playing XI draft saved.')
      if (analysisError) {
        setError(`Your XI was submitted, but team analysis failed: ${analysisError} Open Squad rankings to see details or retry.`)
      }
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setSaving(false)
    }
  }
  if (loading && !data) return <PageLoading label="Loading Playing XI selection..." />
  if (!data) return <div className="narrow-page"><Alert>{error || 'Room not found or you do not have access.'}</Alert><Link className="back-link" to="/teams"><ArrowLeft size={15} /> My teams</Link></div>
  if (!data.playingXIUnlocked) return <Navigate to={`/rooms/${id}/auction`} replace />

  return (
    <div className={`page-stack xi-page${embedded ? ' xi-embedded' : ''}`}>
      {!embedded && <Link className="back-link" to={`/rooms/${id}`}><ArrowLeft size={15} /> Room lobby</Link>}
      {embedded
        ? <div className="xi-embedded-intro"><span className="eyebrow">PLAYING XI</span><h2>Build your final lineup</h2><p>Choose your players, captain, vice-captain, and wicketkeeper.</p></div>
        : <header className="xi-heading">
        <div><span className="eyebrow">PHASE 5 · FINAL TEAM</span><h1>Playing <span>XI.</span></h1><p>{data.room.room_name} · {data.room.match_format} · Submit your XI to trigger an AI comparison of every team lineup.</p></div>
      </header>}
      {error && <Alert>{error}<button type="button" className="text-button" onClick={refresh}>Retry</button></Alert>}
      {notice && <div className="xi-notice" role="status"><Check size={16} />{notice}</div>}
      {showJudgmentBox && <section className="panel xi-ai-judgment" aria-live="polite">
        <div className="xi-ai-judgment-heading">
          <div><span className="eyebrow">AI JUDGMENT · ALL TEAM LINEUPS</span><h2>{roomJudgment ? `${roomJudgment.judgment_data.winner_team_name} is the AI-selected strongest XI` : 'Who has the strongest Playing XI?'}</h2></div>
        </div>
        {roomJudgment
          ? <>
            <p className="xi-ai-verdict">{roomJudgment.judgment_data.judgment}</p>
            <ol className="xi-ai-ranking">{roomJudgment.judgment_data.ranking.map(entry => (
              <li key={entry.team_id} className={entry.team_id === roomJudgment.judgment_data.winner_team_id ? 'is-winner' : ''}>
                <strong>#{entry.rank} {entry.team_name}</strong><span>{entry.reason}</span>
              </li>
            ))}</ol>
            <small className="xi-ai-disclaimer">AI judgment compares submitted XI ratings and available verified statistics. It is an analysis, not a match result.</small>
          </>
          : judging
            ? <p className="xi-ai-waiting">The AI is reviewing every submitted lineup and comparing the teams…</p>
            : data.teams.length < 2
              ? <p className="xi-ai-waiting">At least two teams are needed before AI can compare lineups.</p>
            : allLineupsSubmitted
              ? <p className="xi-ai-waiting">{judgmentMessage || 'All teams have submitted. Generate the AI judgment to see which XI is strongest.'}</p>
              : <p className="xi-ai-waiting">{judgmentMessage || `Waiting for ${data.teams.length - data.submissions.filter(submission => submission.status === 'submitted').length} more team(s) to submit. The AI will compare all XIs after every team has submitted.`}</p>}
      </section>}
      {embedded && data.submission?.status === 'submitted' && <Button
        className="xi-ai-analysis-button"
        variant={showEmbeddedAnalysis ? 'secondary' : 'primary'}
        onClick={() => setShowEmbeddedAnalysis(open => !open)}
      ><Sparkles size={16} />{showEmbeddedAnalysis ? 'Hide AI analysis' : 'View AI analysis'}</Button>}
      {embedded && showEmbeddedAnalysis && <TeamAnalysisPage embedded />}
      <SubmittedLineups lineups={data.roomLineups} />
      {data.teams.length === 0
        ? <section className="panel xi-empty"><UsersRound /><h2>No teams in this room</h2><p>Create a team before making a Playing XI.</p></section>
        : <>
          {!selectedTeam && <section className="panel xi-gate"><LockKeyhole size={18} /><div><strong>You need to own a team to create its Playing XI</strong><p>Only a team owner can select players, save a draft, or submit a lineup. Room hosts cannot edit another team’s XI.</p></div></section>}

          {selectedTeam && <section className="panel xi-team-summary">
            <label><span>Team</span><select value={selectedTeam?.id ?? ''} onChange={event => setTeamId(event.target.value)} aria-label="Select team">
              {data.teams.filter(team => team.owner_id === user?.id).map(team => <option value={team.id} key={team.id}>{team.team_name}</option>)}
            </select></label>
            <div className="xi-summary-metrics">
              <span><small>SQUAD</small><strong>{data.purchases.length}</strong></span>
              <span><small>SELECTED</small><strong>{selectedIds.length} / {maximumPlayers}</strong></span>
              <span><small>STATUS</small><strong>{data.submission?.status === 'submitted' ? 'Submitted' : 'Draft'}</strong></span>
            </div>
            {data.submission?.submitted_at && <p className="xi-submitted-at">Submitted {new Date(data.submission.submitted_at).toLocaleString()}</p>}
          </section>}

          {!data.readyForSelection && <section className="panel xi-gate"><LockKeyhole size={18} /><div><strong>Selection is waiting for trading to close</strong><p>Finish the auction with all players sold, close the trading window, and resolve or expire pending offers first.</p></div></section>}

          {selectedTeam && <section className="panel xi-selection">
            <div className="xi-section-heading"><div><span className="eyebrow">YOUR SQUAD</span><h2>{selectedTeam?.team_name ?? 'Team'} Playing XI</h2></div><span className={`xi-state ${data.submission?.status === 'submitted' ? 'is-submitted' : ''}`}>{data.submission?.status === 'submitted' ? 'Submitted' : 'Draft selection'}</span></div>
            <div className="xi-progress" role="progressbar" aria-label="Playing XI size" aria-valuemin={0} aria-valuemax={maximumPlayers} aria-valuenow={Math.min(selectedIds.length, maximumPlayers)}><span style={{ width: `${Math.min(100, selectedIds.length / Math.max(1, maximumPlayers) * 100)}%` }} /><small>{selectedIds.length} / {maximumPlayers} selected · {Math.max(0, maximumPlayers - selectedIds.length)} slots left</small></div>
            {data.settings?.status !== 'open' && <p className="xi-helper xi-guidance">Final submission will open automatically once the auction and trading are complete. You can save your draft now.</p>}
            {locked && <p className="xi-helper xi-guidance">This XI is submitted and locked. Ask the host to allow post-submission changes to edit it.</p>}
            <div className="xi-builder">
              <div className="xi-roster-panel">
                <div className="xi-subheading"><div><strong>1. Choose players</strong><small>{selectedIds.length} selected from {data.purchases.length} squad players</small></div></div>
                <div className="xi-player-tools">
                  <label className="xi-search"><span>Search squad</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Name, country or role" /></label>
                  <label className="xi-filter"><span>Filter by role</span><select value={roleFilter} onChange={event => setRoleFilter(event.target.value)}><option value="all">All roles</option><option value="batter">Batters</option><option value="bowler">Bowlers</option><option value="all-rounder">All-rounders</option><option value="wicketkeeper">Wicketkeepers</option></select></label>
                </div>
                <div className="xi-squad-list">{filteredPlayers.map(player => {
                  const checked = selectedIds.includes(player.player_id)
                  const stats = player.format_stats
                  const unavailable = !checked && selectedIds.length >= maximumPlayers
                  return <button type="button" className={`xi-squad-player${checked ? ' is-selected' : ''}`} key={player.player_id} aria-pressed={checked} disabled={locked || unavailable} onClick={() => togglePlayer(player.player_id)}>
                    <span className="xi-photo">{player.photo_url || getLocalPlayerPhoto(player.name) ? <img src={player.photo_url || getLocalPlayerPhoto(player.name) || ''} alt="" loading="lazy" /> : <UserRound size={22} />}</span>
                    <span className="xi-player-copy"><strong>{player.name}</strong><small><CountryFlag country={player.country} />{[player.country, player.role, player.speciality].filter(Boolean).join(' · ')}</small><small>{data.room.match_format} · {stats ? `${stats.matches ?? '—'} matches · ${stats.runs ?? 0} runs · ${stats.wickets ?? 0} wickets` : 'No verified stats for this format'}</small><small>Auction price {formatCurrency(player.purchase_price)}</small></span>
                    <span className="xi-checkmark" aria-hidden="true">{checked ? <Check size={15} /> : '+'}</span>
                  </button>
                })}{filteredPlayers.length === 0 && <p className="xi-no-players">No squad players match your search.</p>}</div>
              </div>
              <div className="xi-lineup-panel">
                <div className="xi-subheading"><div><strong>2. Set your XI</strong><small>Choose roles and arrange batting order</small></div></div>
                <div className="xi-lineup-controls">
                  <label><span>Captain</span><select value={captainId} onChange={event => setCaptainId(event.target.value)}><option value="">Choose captain</option>{selectedPlayers.map(player => <option key={player.player_id} value={player.player_id}>{player.name}</option>)}</select></label>
                  <label><span>Vice-captain</span><select value={viceCaptainId} onChange={event => setViceCaptainId(event.target.value)}><option value="">Choose vice-captain</option>{selectedPlayers.map(player => <option key={player.player_id} value={player.player_id}>{player.name}</option>)}</select></label>
                  <label><span>Wicketkeeper</span><select value={wicketkeeperId} onChange={event => setWicketkeeperId(event.target.value)}><option value="">Choose wicketkeeper</option>{selectedPlayers.filter(player => playerHas(player, 'wicketkeeper') || playerHas(player, 'keeper')).map(player => <option key={player.player_id} value={player.player_id}>{player.name}</option>)}</select></label>
                </div>
                <ol className="xi-lineup" aria-label="Playing XI batting order">
                  {selectedPlayers.map((player, index) => <li className="xi-lineup-player" key={player.player_id}>
                    <span className="xi-position">{index + 1}</span>
                    <span className="xi-lineup-copy"><strong>{player.name}</strong><small>{player.role}</small></span>
                    <span className="xi-player-badges">{player.player_id === captainId && <b><Crown size={12} /> C</b>}{player.player_id === viceCaptainId && <b>VC</b>}{player.player_id === wicketkeeperId && <b>WK</b>}</span>
                    <span className="xi-order-actions"><button type="button" title="Move up" aria-label={`Move ${player.name} up`} disabled={index === 0 || locked} onClick={() => movePlayer(index, -1)}><ArrowUp size={14} /></button><button type="button" title="Move down" aria-label={`Move ${player.name} down`} disabled={index === selectedPlayers.length - 1 || locked} onClick={() => movePlayer(index, 1)}><ArrowDown size={14} /></button></span>
                  </li>)}
                  {selectedPlayers.length === 0 && <li className="xi-formation-empty"><UserRound size={18} />Add players from your squad to build the XI.</li>}
                </ol>
              </div>
            </div>
            <div className="xi-submit-guidance" aria-live="polite">
              <span className={selectedIds.length >= minimumPlayers && selectedIds.length <= maximumPlayers ? 'is-ready' : ''}>{selectedIds.length >= minimumPlayers && selectedIds.length <= maximumPlayers ? '✓' : '•'} Select {minimumPlayers === maximumPlayers ? `${minimumPlayers} players` : `${minimumPlayers}–${maximumPlayers} players`}</span>
              <span className={captainId && viceCaptainId && captainId !== viceCaptainId ? 'is-ready' : ''}>{captainId && viceCaptainId && captainId !== viceCaptainId ? '✓' : '•'} Set different captain and vice-captain</span>
              {minKeepers > 0 && <span className={wicketkeeperId ? 'is-ready' : ''}>{wicketkeeperId ? '✓' : '•'} Choose a wicketkeeper</span>}
              {(!allowCaptainWicketkeeper || !allowViceKeeper) && <span className={keeperRolesValid ? 'is-ready' : ''}>{keeperRolesValid ? '✓' : '•'} Follow captain / wicketkeeper rules</span>}
            </div>
            <div className="xi-actions">
              <Button variant="secondary" disabled={saving || locked || !data.readyForSelection || !data.settings} onClick={() => void save(false)}><Save size={15} />Save draft</Button>
              <Button disabled={saving || !canSubmit} onClick={() => void save(true)}><Check size={15} />Review and submit XI</Button>
              {data.submission?.status === 'submitted' && <Link className="button button-secondary" to={`/rooms/${id}/analysis`}><UsersRound size={16} />AI team analysis</Link>}
            </div>
            {!canSubmit && <ul className="xi-submit-blockers" aria-live="polite">{submitBlockers.map(blocker => <li key={blocker}>{blocker}</li>)}</ul>}
            <p className="xi-helper"><Clock3 size={13} />The server checks all host rules, player ownership, deadline and final selections when you submit.</p>
          </section>}
        </>}
    </div>
  )
}
