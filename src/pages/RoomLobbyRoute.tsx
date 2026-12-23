import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Check, Circle, Radio, Settings2, Timer, UsersRound } from 'lucide-react'
import { Alert, Button } from '../components/UI'
import { PageLoading } from '../components/Layout'
import { useAuth } from '../context/AuthContext'
import { readableError } from '../lib/utils'
import { supabase } from '../lib/supabase'
import { getAuctionRoomStatus, getRoomDetails } from '../services/data'
import { beginReadyAuction, getAuctionLiveState, getAuctionReadiness, getQueuedAuctionPlayerCount, setAuctionReady } from '../services/auction'
import type { AuctionRoom } from '../types'
import type { AuctionReadiness } from '../types/auction'
import RoomLobby from './RoomLobby'
import './Auction.css'

export default function RoomLobbyRoute() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [room, setRoom] = useState<AuctionRoom | null>(null)
  const [auctionStarted, setAuctionStarted] = useState(false)
  const [error, setError] = useState('')
  const roomRefreshTimer = useRef<number | null>(null)

  const refreshRoom = useCallback(() => {
    void Promise.all([getAuctionRoomStatus(id), getAuctionLiveState(id)]).then(([status, state]) => {
      setRoom(current => current && current.status !== status ? { ...current, status } : current)
      setAuctionStarted(Boolean(state && (
        state.status !== 'waiting'
        || !['waiting', 'start_countdown'].includes(state.auction_phase)
      )))
      setError('')
    }).catch(reason => setError(readableError(reason)))
  }, [id])

  useEffect(() => {
    let active = true
    void Promise.all([getRoomDetails(id), getAuctionLiveState(id)]).then(([details, state]) => {
      if (!active) return
      setRoom(details.room)
      setAuctionStarted(Boolean(state && (
        state.status !== 'waiting'
        || !['waiting', 'start_countdown'].includes(state.auction_phase)
      )))
    }).catch(reason => {
      if (active) setError(readableError(reason))
    })
    return () => { active = false }
  }, [id])

  useEffect(() => {
    if (room?.status === 'live' || auctionStarted) {
      navigate(`/rooms/${id}/auction`, { replace: true })
    }
  }, [auctionStarted, id, navigate, room?.status])

  useEffect(() => {
    if (!id || room?.status !== 'waiting') return
    const scheduleRefresh = () => {
      if (roomRefreshTimer.current !== null) window.clearTimeout(roomRefreshTimer.current)
      roomRefreshTimer.current = window.setTimeout(() => {
        roomRefreshTimer.current = null
        refreshRoom()
      }, 180)
    }
    const channel = supabase?.channel(`room-route-${id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'auction_rooms', filter: `id=eq.${id}` }, scheduleRefresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'auction_state', filter: `room_id=eq.${id}` }, scheduleRefresh)
      .subscribe()
    const interval = window.setInterval(refreshRoom, 15000)
    window.addEventListener('focus', refreshRoom)
    window.addEventListener('online', refreshRoom)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', refreshRoom)
      window.removeEventListener('online', refreshRoom)
      if (roomRefreshTimer.current !== null) {
        window.clearTimeout(roomRefreshTimer.current)
        roomRefreshTimer.current = null
      }
      if (channel) void supabase?.removeChannel(channel)
    }
  }, [id, refreshRoom, room?.status, auctionStarted])

  const isHost = room?.host_id === user?.id
  const target = room?.status === 'waiting' && !auctionStarted && isHost
    ? `/rooms/${id}/auction-setup`
    : room?.status === 'completed'
      ? `/rooms/${id}/auction`
      : `/rooms/${id}/auction`
  const label = room?.status === 'waiting' && !auctionStarted && isHost
    ? 'Manage auction player pool'
    : room?.status === 'live'
      ? 'Open live auction'
      : room?.status === 'completed'
        ? 'Review completed auction'
        : ''
  if (auctionStarted) return <PageLoading label="Opening the current auction phase..." />
  return <div className="room-lobby-route">
    <div className="room-lobby-toolbar">
      <Link className="room-dashboard-back button button-secondary" to="/dashboard"><ArrowLeft size={16} />Back to dashboard</Link>
      {label && <Link className="button button-primary room-auction-action" to={target}>
        {room?.status === 'waiting' ? <Settings2 size={16} /> : <Radio size={16} />}{label}<ArrowRight size={15} />
      </Link>}
    </div>
    {error && <div className="room-auction-entry-error"><Alert>{error}</Alert></div>}
    {room?.status === 'waiting' && !auctionStarted && <AuctionReadyPanel roomId={id} />}
    <RoomLobby />
  </div>
}

function AuctionReadyPanel({ roomId }: { roomId: string }) {
  const { user } = useAuth()
  const [readiness, setReadiness] = useState<AuctionReadiness | null>(null)
  const [teamCount, setTeamCount] = useState(0)
  const [queuedPlayers, setQueuedPlayers] = useState(0)
  const [clock, setClock] = useState(0)
  const [serverOffset, setServerOffset] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const attemptedCountdown = useRef('')

  const loadReadiness = useCallback(async () => {
    try {
      const readyState = await getAuctionReadiness(roomId)
      setReadiness(readyState)
      const offset = Date.parse(readyState.server_now) - Date.now()
      setServerOffset(offset)
      setClock(Date.now() + offset)
      setError('')
    } catch (reason) {
      setError(readableError(reason))
    }
  }, [roomId])

  const loadRequirements = useCallback(async () => {
    try {
      const [roomDetails, playerCount] = await Promise.all([
        getRoomDetails(roomId),
        getQueuedAuctionPlayerCount(roomId),
      ])
      setTeamCount(roomDetails.teams.length)
      setQueuedPlayers(playerCount)
    } catch (reason) {
      setError(readableError(reason))
    }
  }, [roomId])

  useEffect(() => {
    void loadReadiness()
    void loadRequirements()
    let requirementTimeout: number | null = null
    const refreshRequirements = () => {
      if (requirementTimeout !== null) window.clearTimeout(requirementTimeout)
      requirementTimeout = window.setTimeout(() => {
        requirementTimeout = null
        void loadRequirements()
      }, 200)
    }
    const channel = supabase?.channel(`auction-readiness-${roomId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_state', filter: `room_id=eq.${roomId}` }, () => void loadReadiness())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_participants', filter: `room_id=eq.${roomId}` }, () => void loadReadiness())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'teams', filter: `room_id=eq.${roomId}` }, refreshRequirements)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'auction_players', filter: `room_id=eq.${roomId}` }, refreshRequirements)
      .subscribe()
    const interval = window.setInterval(() => { void loadReadiness() }, 10000)
    const requirementsInterval = window.setInterval(() => { void loadRequirements() }, 30000)
    const onResume = () => {
      if (document.visibilityState !== 'visible') return
      void loadReadiness()
      void loadRequirements()
    }
    window.addEventListener('focus', onResume)
    window.addEventListener('online', onResume)
    document.addEventListener('visibilitychange', onResume)
    return () => {
      window.clearInterval(interval)
      window.clearInterval(requirementsInterval)
      window.removeEventListener('focus', onResume)
      window.removeEventListener('online', onResume)
      document.removeEventListener('visibilitychange', onResume)
      if (requirementTimeout !== null) window.clearTimeout(requirementTimeout)
      if (channel) void supabase?.removeChannel(channel)
    }
  }, [loadReadiness, loadRequirements, roomId])

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now() + serverOffset), 250)
    return () => window.clearInterval(interval)
  }, [serverOffset])

  const countdownAt = readiness?.start_countdown_ends_at ?? null
  const participants = readiness?.participants ?? []
  const readyCount = participants.filter(participant => participant.is_ready).length
  const allReady = participants.length > 0 && readyCount === participants.length
  const meReady = participants.find(participant => participant.user_id === user?.id)?.is_ready ?? false
  const countdownRemaining = countdownAt ? Math.max(0, Math.ceil((Date.parse(countdownAt) - clock) / 1000)) : null
  const canReady = teamCount >= 2 && queuedPlayers > 0

  useEffect(() => {
    if (!countdownAt || countdownRemaining !== 0 || attemptedCountdown.current === countdownAt) return
    attemptedCountdown.current = countdownAt
    void beginReadyAuction(roomId)
      .then(() => loadReadiness())
      .catch(reason => {
        setError(readableError(reason))
        void loadReadiness()
      })
  }, [countdownAt, countdownRemaining, loadReadiness, roomId])

  const toggleReady = async () => {
    if (!user || busy) return
    setBusy(true)
    setError('')
    try {
      await setAuctionReady(roomId, !meReady)
      await loadReadiness()
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel auction-ready-panel" aria-labelledby="auction-ready-title">
      <div className="auction-ready-heading">
        <div>
          <span className="eyebrow">EVERYONE READIES UP</span>
          <h2 id="auction-ready-title">Auction room check-in</h2>
          <p>{allReady && countdownRemaining !== null
            ? `All players are ready. The auction starts in ${countdownRemaining} seconds.`
            : `${readyCount} of ${participants.length} participants ready. The auction begins 30 seconds after everyone is ready.`}</p>
        </div>
        <Button
          variant={meReady ? 'secondary' : 'primary'}
          className={`auction-ready-toggle${meReady ? ' is-ready' : ''}`}
          loading={busy}
          disabled={busy || !canReady || !user}
          onClick={() => void toggleReady()}
        >
          {meReady ? <Check size={16} /> : <Circle size={16} />}
          {meReady ? 'Ready — change status' : 'Ready'}
        </Button>
      </div>
      {!canReady && <p className="auction-ready-requirement">
        {teamCount < 2 ? 'The host needs at least two teams.' : 'The host needs to add players to the auction pool.'}
      </p>}
      {error && <Alert>{error}<button type="button" className="text-button" onClick={() => {
        void loadReadiness()
        void loadRequirements()
      }}>Retry</button></Alert>}
      <ul className="auction-ready-participants">
        {participants.map(participant => (
          <li key={participant.user_id} className={participant.is_ready ? 'is-ready' : ''}>
            <span className="auction-ready-avatar">{participant.avatar_url
              ? <img src={participant.avatar_url} alt="" />
              : <UsersRound size={15} />}</span>
            <span>{participant.full_name}{participant.user_id === user?.id ? ' (you)' : ''}</span>
            <strong>{participant.is_ready ? 'Ready' : 'Not ready'}</strong>
          </li>
        ))}
      </ul>
      {allReady && countdownRemaining !== null && <div className="auction-ready-countdown" role="status">
        <Timer size={17} />Starting in <strong>{countdownRemaining}</strong>s
      </div>}
    </section>
  )
}
