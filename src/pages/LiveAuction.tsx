import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Eye, Pause, Play, Shield, Timer, Trophy, UsersRound, Volume2, Zap } from 'lucide-react'
import { Alert, Button } from '../components/UI'
import { PageLoading } from '../components/Layout'
import AuctionCommunication from '../components/AuctionCommunication'
import Trades from './Trades'
import CountryFlag from '../components/CountryFlag'
import { useAuth } from '../context/AuthContext'
import { formatAuctionCurrency, readableError } from '../lib/utils'
import { supabase } from '../lib/supabase'
import { advanceAuctionAutomatically, beginReadyAuction, getAuctionLiveActivity, getAuctionLiveState, getAuctionSnapshot, controlAuction, placeAuctionBid, reauctionUnsoldPlayer, settleExpiredAuction } from '../services/auction'
import { getRoomDetails } from '../services/data'
import { findCommonsPhoto } from '../services/commonsPhotos'
import { getLocalPlayerPhoto } from '../services/playerPhotos'
import type { AuctionBudget, AuctionPurchase, AuctionSnapshot } from '../types/auction'
import type { AuctionRoom, RoomParticipant, Team } from '../types'
import './Auction.css'

type PlayerListFilter = 'upcoming' | 'sold' | 'unsold' | 'other-teams' | 'mine'
const playerListFilters: { id: PlayerListFilter; label: string }[] = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'sold', label: 'Sold' },
  { id: 'unsold', label: 'Unsold' },
  { id: 'other-teams', label: 'Other teams bought' },
  { id: 'mine', label: 'Your players' },
]
const compactStatLabels: Record<string, string> = {
  Matches: 'Mat',
  'Batting innings': 'Bat Inn',
  Runs: 'Runs',
  'Highest score': 'HS',
  'Bat avg': 'Avg',
  'Strike rate': 'SR',
  '50s': '50s',
  '100s': '100s',
  '4s': '4s',
  '6s': '6s',
  'Bowling innings': 'Bowl Inn',
  Overs: 'Ov',
  Wickets: 'Wkts',
  'Bowl avg': 'B Avg',
  Economy: 'Econ',
  'Best bowling': 'Best',
  Catches: 'Ct',
  Stumpings: 'St',
}

function isDesktopByDefault(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(min-width: 981px)').matches
}

export default function LiveAuction() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { user, profile } = useAuth()
  const [room, setRoom] = useState<AuctionRoom | null>(null)
  const [teams, setTeams] = useState<Team[]>([])
  const [participants, setParticipants] = useState<RoomParticipant[]>([])
  const [snapshot, setSnapshot] = useState<AuctionSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [bidFeedback, setBidFeedback] = useState<{ playerId: string; message: string } | null>(null)
  const [customBid, setCustomBid] = useState('')
  const [connected, setConnected] = useState(false)
  const connectedRef = useRef(false)
  const [serverOffset, setServerOffset] = useState(0)
  const [clock, setClock] = useState(0)
  const [audioEnabled, setAudioEnabled] = useState(false)
  const [aPlusPlayerIds, setAPlusPlayerIds] = useState<Set<string> | null>(null)
  const [gradeError, setGradeError] = useState('')
  const [playerListFilter, setPlayerListFilter] = useState<PlayerListFilter>('upcoming')
  const [playerListLimit, setPlayerListLimit] = useState(50)
  const [teamPanelOpen, setTeamPanelOpen] = useState(isDesktopByDefault)
  const refreshInProgress = useRef(false)
  const refreshPending = useRef(false)
  const refreshRoomPending = useRef(false)
  const refreshFullAuctionPending = useRef(false)
  const refreshRef = useRef<(includeRoom?: boolean, fullAuction?: boolean) => Promise<void>>(() => Promise.resolve())
  const snapshotRef = useRef<AuctionSnapshot | null>(null)
  const liveStatePollInProgress = useRef(false)
  const settlingKey = useRef('')
  const realtimeRefreshTimeout = useRef<number | null>(null)
  const realtimeRefreshIncludeRoom = useRef(false)
  const realtimeRefreshFullAuction = useRef(false)
  const pendingBidRequest = useRef<{ playerId: string; teamId: string; customAmount: number | null; requestId: string } | null>(null)
  const bidInProgress = useRef(false)
  const audioContext = useRef<AudioContext | null>(null)
  const soldAudioGain = useRef<GainNode | null>(null)
  const audioEnabledRef = useRef(false)
  const audioUnlockInProgress = useRef(false)
  const lastTickCountdown = useRef<number | null>(null)
  const lastIntroducedPlayerId = useRef<string | null>(null)
  const soldAudio = useRef<HTMLAudioElement | null>(null)
  const soldAudioTimeout = useRef<number | null>(null)
  const aPlusAudio = useRef<HTMLAudioElement | null>(null)
  const aPlusAudioTimeout = useRef<number | null>(null)
  const previousLotStatuses = useRef<Map<string, string> | null>(null)
  const playedSoldSounds = useRef(new Set<string>())
  const startingSoldSounds = useRef(new Set<string>())
  const [pendingSoldSound, setPendingSoldSound] = useState<string | null>(null)

  const playSoldSound = useCallback((outcomeKey: string) => {
    if (playedSoldSounds.current.has(outcomeKey)) {
      setPendingSoldSound(current => current === outcomeKey ? null : current)
      return
    }
    if (!audioEnabledRef.current) {
      setPendingSoldSound(outcomeKey)
      return
    }
    const audio = soldAudio.current
    if (!audio || startingSoldSounds.current.has(outcomeKey)) return

    startingSoldSounds.current.add(outcomeKey)
    if (soldAudioTimeout.current !== null) window.clearTimeout(soldAudioTimeout.current)
    audio.pause()
    audio.currentTime = 0
    audio.muted = false
    audio.volume = 1
    const context = audioContext.current
    void (async () => {
      try {
        if (context && context.state !== 'running') await context.resume()
        await audio.play()
        playedSoldSounds.current.add(outcomeKey)
        startingSoldSounds.current.delete(outcomeKey)
        setPendingSoldSound(current => current === outcomeKey ? null : current)
        soldAudioTimeout.current = window.setTimeout(() => {
          audio.pause()
          audio.currentTime = 0
          soldAudioTimeout.current = null
        }, 1500)
      } catch (reason) {
        startingSoldSounds.current.delete(outcomeKey)
        audioEnabledRef.current = false
        setAudioEnabled(false)
        setError(`Could not play the auction outcome sound: ${readableError(reason)}`)
      }
    })()
  }, [])

  const refresh = useCallback(async (includeRoom = true, fullAuction = true) => {
    if (refreshInProgress.current) {
      refreshPending.current = true
      refreshRoomPending.current ||= includeRoom
      refreshFullAuctionPending.current ||= fullAuction
      return
    }
    refreshInProgress.current = true
    try {
      const previousSnapshot = snapshotRef.current
      const auctionPromise = fullAuction || !previousSnapshot
        ? getAuctionSnapshot(id)
        : getAuctionLiveActivity(id, previousSnapshot.state?.current_player_id ?? null).then(activity => {
          const previousState = previousSnapshot.state
          const nextState = activity.state
          if (!previousState || !nextState) return getAuctionSnapshot(id)
          if (nextState.current_player_id && activity.current === null) {
            return getAuctionSnapshot(id)
          }
          const current = activity.current === undefined ? previousState.current : activity.current
          const highestTeam = nextState.highest_bid_team_id
            ? previousSnapshot.budgets.find(budget => budget.team_id === nextState.highest_bid_team_id)?.team ?? null
            : null
          const lots = current
            ? previousSnapshot.lots.some(lot => lot.id === current.id)
              ? previousSnapshot.lots.map(lot => lot.id === current.id ? current : lot)
              : [...previousSnapshot.lots, current]
            : previousSnapshot.lots
          return {
            ...previousSnapshot,
            state: { ...previousState, ...nextState, current, highest_team: highestTeam },
            lots,
            bids: activity.bids,
          }
        })
      const roomPromise = includeRoom ? getRoomDetails(id) : null
      const [auction, roomData] = await Promise.all([auctionPromise, roomPromise])
      if (roomData) {
        setRoom(roomData.room)
        setTeams(roomData.teams)
        setParticipants(roomData.participants)
      }
      snapshotRef.current = auction
      setSnapshot(auction)
      setClock(Date.now())
      if (fullAuction || !previousSnapshot) {
        setServerOffset(Date.parse(auction.serverNow) - Date.now())
      }
      setError('')
    } catch (reason) {
      connectedRef.current = false
      setConnected(false)
      setError(readableError(reason))
    } finally {
      refreshInProgress.current = false
      setLoading(false)
      if (refreshPending.current) {
        refreshPending.current = false
        const includePendingRoom = refreshRoomPending.current
        const includePendingFullAuction = refreshFullAuctionPending.current
        refreshRoomPending.current = false
        refreshFullAuctionPending.current = false
        window.setTimeout(() => { void refreshRef.current(includePendingRoom, includePendingFullAuction) }, 100)
      }
    }
  }, [id])

  useEffect(() => { refreshRef.current = refresh }, [refresh])
  useEffect(() => {
    if (room?.status === 'waiting') navigate(`/rooms/${id}`, { replace: true })
  }, [id, navigate, room?.status])
  const scheduleRealtimeRefresh = useCallback((includeRoom = false, fullAuction = false) => {
    realtimeRefreshIncludeRoom.current ||= includeRoom
    realtimeRefreshFullAuction.current ||= fullAuction
    if (realtimeRefreshTimeout.current !== null) window.clearTimeout(realtimeRefreshTimeout.current)
    realtimeRefreshTimeout.current = window.setTimeout(() => {
      realtimeRefreshTimeout.current = null
      const shouldIncludeRoom = realtimeRefreshIncludeRoom.current
      const shouldFetchFullAuction = realtimeRefreshFullAuction.current
      realtimeRefreshIncludeRoom.current = false
      realtimeRefreshFullAuction.current = false
      void refresh(shouldIncludeRoom, shouldFetchFullAuction)
    }, 120)
  }, [refresh])

  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    let active = true
    void fetch('/data/cricket-player-stats-t20.json')
      .then(async response => {
        if (!response.ok) throw new Error(`Unable to load A+ player grades (HTTP ${response.status}).`)
        const value: unknown = await response.json()
        if (typeof value !== 'object' || value === null || !('players' in value)
          || typeof value.players !== 'object' || value.players === null) {
          throw new Error('The bundled player grade data is invalid.')
        }
        const players = value.players as Record<string, { auctionCategory?: unknown }>
        return Object.entries(players)
          .filter(([, player]) => player.auctionCategory === 'A+')
          .map(([id]) => id)
      })
      .then(ids => { if (active) setAPlusPlayerIds(new Set(ids)) })
      .catch(reason => {
        if (active) setGradeError(readableError(reason))
      })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (!supabase || !id) return
    const db = supabase
    let active = true
    const channel = db.channel(`bidarena-auction:${id}`, { config: { private: true } })
      .on('broadcast', { event: 'auction_change' }, payload => {
        const event = typeof payload === 'object' && payload !== null
          && 'payload' in payload && typeof payload.payload === 'object' && payload.payload !== null
          ? payload.payload as Record<string, unknown>
          : payload as Record<string, unknown>
        const table = typeof event === 'object' && event !== null
          && 'table' in event && typeof event.table === 'string'
          ? event.table
          : ''
        if (table === 'auction_players' && typeof event === 'object' && event !== null) {
          const currentValue = 'record' in event ? event.record : event.new
          const previousValue = 'old_record' in event ? event.old_record : event.old
          const current = typeof currentValue === 'object' && currentValue !== null
            ? currentValue as Record<string, unknown>
            : null
          const previous = typeof previousValue === 'object' && previousValue !== null
            ? previousValue as Record<string, unknown>
            : null
          if ((current?.status === 'sold' || current?.status === 'unsold')
            && previous?.status !== current.status
            && typeof current.id === 'string'
            && typeof current.round_number === 'number') {
            const outcomeKey = `${current.id}:${current.round_number}:${current.status}`
            if (!playedSoldSounds.current.has(outcomeKey)) playSoldSound(outcomeKey)
          }
        }
        const roomChanged = ['teams', 'room_participants', 'auction_rooms'].includes(table)
        const auctionPoolChanged = ['auction_players', 'auction_team_budgets', 'team_purchases'].includes(table)
        scheduleRealtimeRefresh(roomChanged, roomChanged || auctionPoolChanged)
      })
    void db.realtime.setAuth()
      .then(() => {
        if (!active) return
        channel.subscribe(status => {
          const isConnected = status === 'SUBSCRIBED'
          connectedRef.current = isConnected
          setConnected(isConnected)
          if (isConnected) scheduleRealtimeRefresh(true, true)
        })
      })
      .catch(reason => {
        if (!active) return
        connectedRef.current = false
        setConnected(false)
        setError(`Live updates could not authenticate: ${readableError(reason)}`)
      })
    const interval = window.setInterval(() => {
      if (liveStatePollInProgress.current || refreshInProgress.current || !navigator.onLine || document.visibilityState !== 'visible') return
      liveStatePollInProgress.current = true
      void getAuctionLiveState(id).then(state => {
        const latest = snapshotRef.current
        if (!latest) {
          void refresh(false, true)
          return
        }
        if (!state || !latest.state) {
          if (state !== latest.state) void refresh(false, true)
          else setError('')
          return
        }
        if (
          state.updated_at !== latest.state.updated_at
          || state.current_player_id !== latest.state.current_player_id
          || state.status !== latest.state.status
          || state.current_bid !== latest.state.current_bid
          || state.highest_bid_team_id !== latest.state.highest_bid_team_id
          || state.countdown_ends_at !== latest.state.countdown_ends_at
          || state.auction_phase !== latest.state.auction_phase
          || state.playing_xi_unlocked !== latest.state.playing_xi_unlocked
          || state.ready_countdown_ends_at !== latest.state.ready_countdown_ends_at
          || state.unsold_window_ends_at !== latest.state.unsold_window_ends_at
        ) {
          const requiresFullRefresh = state.current_player_id !== latest.state.current_player_id
            || state.status !== latest.state.status
            || state.auction_phase !== latest.state.auction_phase
            || state.playing_xi_unlocked !== latest.state.playing_xi_unlocked
          const requiresRoomRefresh = state.status === 'completed' && latest.state.status !== 'completed'
          void refresh(requiresRoomRefresh, requiresFullRefresh)
          return
        }
        setError('')
      }).catch(reason => {
        setConnected(false)
        setError(readableError(reason))
      }).finally(() => {
        liveStatePollInProgress.current = false
      })
    }, 5000)
    const onResume = () => {
      if (navigator.onLine && document.visibilityState === 'visible') void refresh()
    }
    window.addEventListener('focus', onResume)
    window.addEventListener('online', onResume)
    document.addEventListener('visibilitychange', onResume)
    return () => {
      window.clearInterval(interval)
      if (realtimeRefreshTimeout.current !== null) window.clearTimeout(realtimeRefreshTimeout.current)
      window.removeEventListener('focus', onResume)
      window.removeEventListener('online', onResume)
      document.removeEventListener('visibilitychange', onResume)
      active = false
      connectedRef.current = false
      void db.removeChannel(channel)
    }
  }, [id, playSoldSound, refresh, scheduleRealtimeRefresh])
  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])
  useEffect(() => {
    const audio = new Audio('/audio/sold.mp3')
    const featuredAudio = new Audio('/audio/a-plus.mp3')
    audio.preload = 'auto'
    audio.volume = 1
    audio.onended = () => { audio.currentTime = 0 }
    featuredAudio.preload = 'auto'
    featuredAudio.volume = 1
    audio.load()
    featuredAudio.load()
    soldAudio.current = audio
    aPlusAudio.current = featuredAudio
    return () => {
      if (soldAudioTimeout.current !== null) window.clearTimeout(soldAudioTimeout.current)
      if (aPlusAudioTimeout.current !== null) window.clearTimeout(aPlusAudioTimeout.current)
      audio.pause()
      audio.currentTime = 0
      audio.onended = null
      featuredAudio.pause()
      featuredAudio.currentTime = 0
      featuredAudio.onplaying = null
      featuredAudio.ontimeupdate = null
      soldAudio.current = null
      aPlusAudio.current = null
    }
  }, [])

  const state = snapshot?.state ?? null
  const auctionStatus = state?.status
  const auctionPhase = state?.auction_phase
  const readyCountdownEndsAt = state?.ready_countdown_ends_at
  const current = state?.current ?? null
  const isHost = room?.host_id === user?.id
  const myTeam = teams.find(team => team.owner_id === user?.id)
  const myParticipant = participants.find(participant => participant.user_id === user?.id)
  const isSpectator = Boolean(!myTeam || myParticipant?.is_spectator)
  const purchasesByTeam = useMemo(() => {
    const grouped = new Map<string, AuctionPurchase[]>()
    for (const purchase of snapshot?.purchases ?? []) {
      const teamPurchases = grouped.get(purchase.team_id) ?? []
      teamPurchases.push(purchase)
      grouped.set(purchase.team_id, teamPurchases)
    }
    return grouped
  }, [snapshot?.purchases])
  const purchaseByPlayer = useMemo(
    () => new Map((snapshot?.purchases ?? []).map(purchase => [purchase.player_id, purchase])),
    [snapshot?.purchases],
  )
  const budgetByTeam = useMemo(
    () => new Map((snapshot?.budgets ?? []).map(budget => [budget.team_id, budget])),
    [snapshot?.budgets],
  )
  const myBudget = snapshot?.budgets.find(budget => budget.team_id === myTeam?.id)
  const myPurchaseCount = purchasesByTeam.get(myTeam?.id ?? '')?.length ?? 0
  const myTeamCannotBidForCurrent = Boolean(
    current?.reauction_excluded_team_id
    && current.reauction_excluded_team_id === myTeam?.id,
  )
  const countdown = state?.status === 'live' && state.countdown_ends_at
    ? Math.max(0, Math.ceil((Date.parse(state.countdown_ends_at) - (clock + serverOffset)) / 1000))
    : null
  const expectedBid = state && current
    ? state.highest_bid_team_id ? state.current_bid + (room?.bid_increment ?? 0) : current.base_price
    : null
  const parsedCustomBid = customBid.trim() ? Number(customBid) : null
  const customBidIsValid = parsedCustomBid === null || (
    Number.isSafeInteger(parsedCustomBid)
    && expectedBid !== null
    && room !== null
    && parsedCustomBid >= expectedBid
    && (parsedCustomBid - expectedBid) % room.bid_increment === 0
  )
  const bidAmount = parsedCustomBid !== null && customBidIsValid ? parsedCustomBid : expectedBid
  const originalReauctionPrice = current?.reauction_discount_percent
    ? current.reauction_original_base_price ?? current.player.base_price
    : null
  const myRemainingPurse = myBudget
    ? myBudget.initial_purse - myBudget.spent + myBudget.trade_cash_balance
    : null
  const minimumSquadReserve = room && bidAmount !== null
    ? Math.max(0, room.min_squad_size - myPurchaseCount - 1) * room.min_base_price
    : 0
  const cannotAffordBid = Boolean(
    myTeam
    && bidAmount !== null
    && myRemainingPurse !== null
    && state?.highest_bid_team_id !== myTeam.id
    && myRemainingPurse < bidAmount,
  )
  const cannotMaintainSquadReserve = Boolean(
    myTeam
    && bidAmount !== null
    && myRemainingPurse !== null
    && state?.highest_bid_team_id !== myTeam.id
    && !cannotAffordBid
    && myRemainingPurse - bidAmount < minimumSquadReserve,
  )
  const bidBudgetMessage = cannotAffordBid
    ? "Your team doesn't have enough money to buy this player."
    : cannotMaintainSquadReserve
      ? 'Your team needs to keep enough purse to fill the minimum squad size.'
      : bidFeedback?.playerId === current?.id
        ? bidFeedback?.message ?? ''
        : ''
  const quickBidOptions = [
    { label: '+50 L', raise: 5_000_000 },
    { label: '+1 Cr', raise: 10_000_000 },
    { label: '+5 Cr', raise: 50_000_000 },
  ].map(option => {
    const increment = room?.bid_increment ?? 0
    const amount = expectedBid !== null && increment > 0
      ? expectedBid + Math.ceil(option.raise / increment) * increment
      : null
    const reserve = room && amount !== null
      ? Math.max(0, room.min_squad_size - myPurchaseCount - 1) * room.min_base_price
      : 0
    const unavailable = amount === null
      || countdown === null
      || countdown === 0
      || busy
      || state?.highest_bid_team_id === myTeam?.id
      || myTeamCannotBidForCurrent
      || (myRemainingPurse !== null && (myRemainingPurse < amount || myRemainingPurse - amount < reserve))
    return { ...option, amount, unavailable }
  })
  const currentStats = useMemo(
    () => current?.player.player_format_stats.find(stats => stats.format === room?.match_format) ?? null,
    [current, room?.match_format],
  )
  const currentIsAPlus = !!current?.player.external_id && (aPlusPlayerIds?.has(current.player.external_id) ?? false)
  const playerRole = current?.player.role.toLowerCase() ?? ''
  const isAllRounder = playerRole.includes('all-rounder') || playerRole.includes('allrounder')
  const isBatter = isAllRounder || ['batter', 'batsman', 'wicketkeeper', 'wicket-keeper', 'keeper'].some(role => playerRole.includes(role))
  const isBowler = isAllRounder || playerRole.includes('bowler') || playerRole.includes('bowling')
  const primaryStats = currentStats ? [
    ['Matches', currentStats.matches],
    ['Batting innings', currentStats.batting_innings],
    ['Runs', currentStats.runs],
    ['Highest score', currentStats.highest_score],
    ['Bat avg', currentStats.batting_average],
    ['Strike rate', currentStats.strike_rate],
    ['50s', currentStats.half_centuries],
    ['100s', currentStats.centuries],
    ['4s', currentStats.fours],
    ['6s', currentStats.sixes],
    ['Bowling innings', currentStats.bowling_innings],
    ['Overs', currentStats.overs],
    ['Wickets', currentStats.wickets],
    ['Bowl avg', currentStats.bowling_average],
    ['Economy', currentStats.economy_rate],
    ['Best bowling', currentStats.best_bowling],
    ['Catches', currentStats.catches],
    ['Stumpings', currentStats.stumpings],
  ].filter(([label, value]) => {
    if (value === null || value === undefined || value === '') return false
    const statLabel = String(label)
    if (isBatter && !isBowler && ['Bowling innings', 'Overs', 'Wickets', 'Bowl avg', 'Economy', 'Best bowling'].includes(statLabel)) return false
    if (isBowler && !isBatter && ['Batting innings', 'Runs', 'Highest score', 'Bat avg', 'Strike rate', '50s', '100s', '4s', '6s'].includes(statLabel)) return false
    return true
  }) : []
  const canBringUnsoldToAuction = state?.status === 'ready'
    && state.auction_phase === 'unsold_window'
    && state.current_player_id === null
  const visibleLots = useMemo(() => snapshot?.lots.filter(lot => {
    if (playerListFilter === 'upcoming') return lot.status === 'queued' || lot.status === 'live'
    if (playerListFilter === 'sold') return lot.status === 'sold'
    if (playerListFilter === 'unsold') return lot.status === 'unsold'
    if (playerListFilter === 'mine') return Boolean(myTeam && lot.status === 'sold' && lot.sold_team_id === myTeam.id)
    return lot.status === 'sold' && Boolean(myTeam && lot.sold_team_id && lot.sold_team_id !== myTeam.id)
  }) ?? [], [myTeam, playerListFilter, snapshot?.lots])
  const displayedLots = visibleLots.slice(0, playerListLimit)
  const currentOutcome = current?.status === 'sold' || current?.status === 'unsold' ? current.status : null
  const unsoldWindowRemaining = state?.auction_phase === 'unsold_window' && state.unsold_window_ends_at
    ? Math.max(0, Math.ceil((Date.parse(state.unsold_window_ends_at) - (clock + serverOffset)) / 1000))
    : null
  useEffect(() => {
    const lots = snapshot?.lots
    if (!lots) return

    const currentStatuses = new Map(lots.map(lot => [lot.id, `${lot.status}:${lot.round_number}`]))
    const previousStatuses = previousLotStatuses.current
    previousLotStatuses.current = currentStatuses
    if (!previousStatuses) return

    const newOutcome = lots.find(lot => (lot.status === 'sold' || lot.status === 'unsold')
      && previousStatuses.get(lot.id) !== `${lot.status}:${lot.round_number}`)
    if (newOutcome) playSoldSound(`${newOutcome.id}:${newOutcome.round_number}:${newOutcome.status}`)
  }, [playSoldSound, snapshot?.lots])

  useEffect(() => {
    if (!audioEnabled || !pendingSoldSound) return
    playSoldSound(pendingSoldSound)
  }, [audioEnabled, pendingSoldSound, playSoldSound])

  const statusText = !state
    ? 'Waiting for the host to set up the player pool'
    : state.auction_phase === 'start_countdown'
      ? 'Auction starting soon'
      : state.auction_phase === 'unsold_window'
        ? '30-second unsold player window'
        : state.auction_phase === 'discounted_round'
          ? '50% off squad top-up round'
      : state.status === 'completed'
        ? 'Auction completed'
        : state.status === 'paused'
          ? 'Auction paused'
          : state.status === 'ready'
            ? currentOutcome === 'sold' ? 'Player sold' : currentOutcome === 'unsold' ? 'Player unsold' : 'Opening next player automatically'
            : 'Live bidding'

  useEffect(() => {
    if (!id || auctionStatus !== 'ready'
      || !['auction', 'unsold_window', 'discounted_round'].includes(auctionPhase ?? '')) return
    let active = true
    let requestInProgress = false
    const advance = async () => {
      if (!active || requestInProgress) return
      requestInProgress = true
      try {
        const changed = await advanceAuctionAutomatically(id)
        if (active && changed) await refresh(false, true)
      } catch (reason) {
        if (active) setError(readableError(reason))
      } finally {
        requestInProgress = false
      }
    }
    void advance()
    const interval = window.setInterval(() => { void advance() }, 1000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [auctionPhase, auctionStatus, id, refresh])

  useEffect(() => {
    if (!id || !['ready', 'waiting'].includes(auctionStatus ?? '') || auctionPhase !== 'start_countdown'
      || !readyCountdownEndsAt) return
    let active = true
    let requestInProgress = false
    const begin = async () => {
      if (!active || requestInProgress
        || Date.parse(readyCountdownEndsAt) > Date.now() + serverOffset) return
      requestInProgress = true
      try {
        await beginReadyAuction(id)
        if (active) await refresh(true, true)
      } catch (reason) {
        if (active) setError(readableError(reason))
      } finally {
        requestInProgress = false
      }
    }
    void begin()
    const interval = window.setInterval(() => { void begin() }, 1000)
    return () => {
      active = false
      window.clearInterval(interval)
    }
  }, [auctionPhase, auctionStatus, id, readyCountdownEndsAt, refresh, serverOffset])

  const enableAudio = useCallback(() => {
    if (audioEnabledRef.current || audioUnlockInProgress.current) return
    const sold = soldAudio.current
    const featured = aPlusAudio.current
    try {
      if (!sold || !featured) throw new Error('Auction sounds could not be initialized.')
      audioUnlockInProgress.current = true
      let gainError = ''
      const context = audioContext.current ?? new AudioContext()
      audioContext.current = context
      void context.resume().catch(reason => {
        setError(`Countdown sound is unavailable: ${readableError(reason)}`)
      })

      if (!soldAudioGain.current) {
        try {
          const source = context.createMediaElementSource(sold)
          const gain = context.createGain()
          const compressor = context.createDynamicsCompressor()
          gain.gain.value = 3.5
          compressor.threshold.value = -8
          compressor.knee.value = 8
          compressor.ratio.value = 8
          compressor.attack.value = 0.003
          compressor.release.value = 0.15
          source.connect(gain)
          gain.connect(compressor)
          compressor.connect(context.destination)
          soldAudioGain.current = gain
        } catch (reason) {
          gainError = readableError(reason)
        }
      }

      const unlockElement = (audio: HTMLAudioElement) => {
        audio.pause()
        audio.currentTime = 0
        audio.muted = true
        return audio.play()
      }

      const soldUnlock = unlockElement(sold)
      const featuredUnlock = unlockElement(featured)
      void soldUnlock.then(() => {
        sold.pause()
        sold.currentTime = 0
        sold.muted = false
        sold.volume = 1
        audioEnabledRef.current = true
        audioUnlockInProgress.current = false
        setAudioEnabled(true)
        setError(gainError ? `Sold sound is enabled at standard volume: ${gainError}` : '')
      }).catch(reason => {
        sold.muted = false
        audioEnabledRef.current = false
        audioUnlockInProgress.current = false
        setAudioEnabled(false)
        setError(`Could not enable sold sound: ${readableError(reason)}`)
      })
      void featuredUnlock.then(() => {
        featured.pause()
        featured.currentTime = 0
        featured.muted = false
        featured.volume = 1
      }).catch(reason => {
        featured.muted = false
        setError(`Could not enable A+ sound: ${readableError(reason)}`)
      })
    } catch (reason) {
      audioEnabledRef.current = false
      audioUnlockInProgress.current = false
      setAudioEnabled(false)
      setError(readableError(reason))
    }
  }, [])

  useEffect(() => {
    let unlocked = false
    const unlock = () => {
      if (unlocked) return
      unlocked = true
      document.removeEventListener('pointerdown', unlock)
      document.removeEventListener('keydown', unlock)
      void enableAudio()
    }
    document.addEventListener('pointerdown', unlock)
    document.addEventListener('keydown', unlock)
    return () => {
      document.removeEventListener('pointerdown', unlock)
      document.removeEventListener('keydown', unlock)
    }
  }, [enableAudio])

  const playTick = () => {
    const context = audioContext.current
    if (!context || context.state !== 'running') return
    const now = context.currentTime
    ;[880, 660].forEach((frequency, index) => {
      const oscillator = context.createOscillator()
      const gain = context.createGain()
      const start = now + index * 0.13
      oscillator.type = 'sine'
      oscillator.frequency.value = frequency
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(0.16, start + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.075)
      oscillator.connect(gain)
      gain.connect(context.destination)
      oscillator.start(start)
      oscillator.stop(start + 0.08)
    })
  }

  const playAPlusIntro = useCallback(() => {
    const audio = aPlusAudio.current
    if (!audio || !audioEnabled) return
    if (aPlusAudioTimeout.current !== null) window.clearTimeout(aPlusAudioTimeout.current)
    audio.pause()
    audio.currentTime = 0
    const stopAudio = () => {
      if (aPlusAudioTimeout.current !== null) window.clearTimeout(aPlusAudioTimeout.current)
      aPlusAudioTimeout.current = null
      audio.pause()
      audio.currentTime = 0
      audio.onplaying = null
      audio.ontimeupdate = null
    }
    const stopTimer = () => {
      aPlusAudioTimeout.current = window.setTimeout(stopAudio, 2700)
    }
    audio.onplaying = () => {
      if (aPlusAudioTimeout.current !== null) window.clearTimeout(aPlusAudioTimeout.current)
      stopTimer()
    }
    audio.ontimeupdate = () => {
      if (audio.currentTime >= 2.7) stopAudio()
    }
    stopTimer()
    void audio.play().catch(reason => {
      stopAudio()
      audioEnabledRef.current = false
      setAudioEnabled(false)
      lastIntroducedPlayerId.current = null
      setError(`Could not play the A+ player sound: ${readableError(reason)}`)
    })
  }, [audioEnabled])

  useEffect(() => {
    if (!current || aPlusPlayerIds === null || !audioEnabled) return
    if (lastIntroducedPlayerId.current === current.id) return
    lastIntroducedPlayerId.current = current.id
    if (currentIsAPlus) playAPlusIntro()
  }, [aPlusPlayerIds, audioEnabled, current, currentIsAPlus, playAPlusIntro])

  useEffect(() => { setCustomBid('') }, [current?.id])

  useEffect(() => {
    if (state?.status !== 'live' || countdown === null || countdown <= 0) {
      lastTickCountdown.current = null
      return
    }
    if (lastTickCountdown.current === countdown) return
    lastTickCountdown.current = countdown
    if (audioEnabled) playTick()
  }, [audioEnabled, countdown, state?.status])

  useEffect(() => () => {
    void audioContext.current?.close()
  }, [])

  useEffect(() => {
    if (!id || !state || state.status !== 'live' || countdown !== 0 || !current) return
    const key = `${state.current_player_id}:${state.countdown_ends_at}`
    if (settlingKey.current === key) return
    settlingKey.current = key
    void settleExpiredAuction(id).then(() => refresh()).catch(reason => {
      setError(readableError(reason))
      void refresh()
    })
  }, [id, state, countdown, current, refresh])

  const act = async (action: 'pause' | 'resume' | 'mark_unsold') => {
    setBusy(true)
    setError('')
    try {
      await controlAuction(id, action)
      await refresh()
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
    }
  }

  const bringUnsoldPlayerBack = async (auctionPlayerId: string) => {
    setBusy(true)
    setError('')
    try {
      await reauctionUnsoldPlayer(id, auctionPlayerId)
      await refresh()
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
    }
  }

  const bid = async (quickAmount?: number) => {
    const submittedAmount = quickAmount ?? bidAmount
    const submittedCustomAmount = quickAmount ?? parsedCustomBid
    if (!myTeam || expectedBid === null || submittedAmount === null || (quickAmount === undefined && !customBidIsValid) || myTeamCannotBidForCurrent) return
    if (bidInProgress.current || !current) return
    bidInProgress.current = true
    const pending = pendingBidRequest.current
    const request = pending
      && pending.playerId === current.id
      && pending.teamId === myTeam.id
      && pending.customAmount === submittedCustomAmount
      ? pending
      : { playerId: current.id, teamId: myTeam.id, customAmount: submittedCustomAmount, requestId: crypto.randomUUID() }
    pendingBidRequest.current = request
    setBusy(true)
    setError('')
    setBidFeedback(null)
    try {
      await placeAuctionBid(id, myTeam.id, request.requestId, submittedCustomAmount)
      pendingBidRequest.current = null
      setCustomBid('')
      void refresh()
    } catch (reason) {
      const message = readableError(reason)
      setBidFeedback({
        playerId: current?.id ?? '',
        message: /does not have enough budget/i.test(message)
          ? "Your team doesn't have enough money to buy this player."
          : /keep enough budget/i.test(message)
            ? 'Your team needs to keep enough purse to fill the minimum squad size.'
            : message,
      })
      void refresh()
    } finally {
      bidInProgress.current = false
      setBusy(false)
    }
  }
  const bidRaise = state?.highest_bid_team_id && bidAmount !== null
    ? bidAmount - state.current_bid
    : bidAmount
  const isPostAuctionPhase = state?.auction_phase === 'trading' || state?.status === 'completed'
  const myTeamHadDiscountedPlayerReturned = Boolean(myTeam && snapshot?.lots.some(lot =>
    lot.reauction_discount_percent > 0 && lot.reauction_excluded_team_id === myTeam.id,
  ))

  useEffect(() => {
    if (isPostAuctionPhase && myTeamHadDiscountedPlayerReturned && !isHost) {
      navigate('/dashboard', { replace: true })
    }
  }, [isHost, isPostAuctionPhase, myTeamHadDiscountedPlayerReturned, navigate])

  if (loading) return <PageLoading label="Connecting to the live auction..." />
  if (!room) return <div className="narrow-page"><Alert>{error || 'Room not found or you do not have access.'}</Alert></div>

  return (
    <div className="page-stack live-auction-page">
      <div className="live-auction-header">
        <div><Link className="button button-secondary auction-lobby-button" to={`/rooms/${id}`}><ArrowLeft size={15} /> Room lobby</Link><h1>{room.room_name} {isPostAuctionPhase ? 'trading' : 'auction'}</h1></div>
        {!isPostAuctionPhase && !audioEnabled && <Button className="auction-audio-toggle" variant="secondary" onClick={enableAudio}><Volume2 size={15} />Enable sounds</Button>}
      </div>
      {error && <Alert>{error}<button className="text-button" onClick={() => void refresh()}>Retry</button></Alert>}
      {gradeError && <Alert tone="info">A+ player highlighting is unavailable: {gradeError}</Alert>}
      {!connected && snapshot && <Alert tone="info">Live updates are reconnecting. Auction data refreshes automatically while reconnecting; bids are still checked by the server.</Alert>}
      {isSpectator && <div className="auction-spectator-banner" role="status"><Eye size={17} /><span><strong>Spectator view</strong><small>You can follow the live auction, but only teams created before the auction started can bid.</small></span></div>}
      <div className="live-auction-grid">
        <main className={`live-auction-main${isPostAuctionPhase ? ' is-trading-phase' : ''}`}>
          {isPostAuctionPhase
            ? <Trades roomId={id} embedded />
            : <>
          <section className="panel auction-live-panel">
            <span className="auction-status-pill">{statusText}</span>
            {current && current.reauction_discount_percent > 0 && <div className="auction-reauction-notice">
              <strong>50% OFF</strong>
              <span>Returned because the previous team finished below 11 players. Starting price is half.</span>
            </div>}
            {current
              ? <>
                  <div className={`auction-current-player${currentOutcome ? ' has-outcome' : ''}`}>
                    <AuctionPortrait key={current.id} name={current.player.name} searchName={current.player.photo_search_name || current.player.name} photoUrl={current.player.photo_url} fallbackPhotoUrl={getLocalPlayerPhoto(current.player.name)} isFeatured={currentIsAPlus} outcome={currentOutcome} />
                    <div><span className="eyebrow"><CountryFlag key={current.player.country ?? 'international'} country={current.player.country} />{current.player.country || 'International player'} · {current.player.role}</span><h2>{current.player.name}</h2><p>{current.player.speciality || current.player.bowling_style || current.player.batting_hand || 'Player profile'}</p><div className="auction-stat-line"><span>{room.match_format} format</span></div></div>
                  </div>
                  {primaryStats.length > 0 && <div className="auction-player-stats auction-primary-stats">
                    {primaryStats.map(([label, value]) => {
                      const fullLabel = String(label)
                      return <div key={fullLabel}><small title={fullLabel}>{compactStatLabels[fullLabel] ?? fullLabel}</small><strong>{value}</strong></div>
                    })}
                  </div>}
                  {primaryStats.length === 0 && <p className="auction-bid-note">No {room.match_format} statistics are available for this player.</p>}
                  {state && <div className="auction-player-bid-details">
                    <div className={`auction-starting-bid${current.reauction_discount_percent > 0 ? ' is-discounted' : ''}`}>
                      <small>Starting bid</small>
                      {current.reauction_discount_percent > 0 && originalReauctionPrice !== null && <>
                        <span className="auction-price-discount">
                          <span className="auction-original-price">{formatAuctionCurrency(originalReauctionPrice)}</span>
                          <span className="auction-discount-percent">−{current.reauction_discount_percent}%</span>
                        </span>
                      </>}
                      <strong>{formatAuctionCurrency(current.base_price)}</strong>
                    </div>
                    <div className="auction-current-bid">
                      <small>Current price</small>
                      <strong key={current.sold_price ?? state.current_bid} className="auction-current-bid-value" aria-live="polite">{formatAuctionCurrency(current.sold_price ?? state.current_bid)}</strong>
                      <div className="auction-player-leader">
                        <small>{state.highest_team ? currentOutcome === 'sold' ? 'Won by' : 'Leading' : 'No bids yet'}</small>
                        {state.highest_team
                          ? <span>{state.highest_team.logo_url
                            ? <img src={state.highest_team.logo_url} alt="" />
                            : <Shield size={17} />}
                            <strong>{state.highest_team.team_name}</strong>
                          </span>
                          : <strong>—</strong>}
                      </div>
                    </div>
                  </div>}
                  {state?.status === 'live' && <div className="auction-inline-bid-controls">
                    <div className="auction-countdown-panel"><small>Time</small><strong className={`auction-countdown ${countdown !== null && countdown <= 3 ? 'is-urgent' : ''}`}>{countdown === null ? '—' : `${countdown}s`}</strong></div>
                    {isSpectator || !myTeam
                      ? <span className="auction-bid-restriction" role="status">Spectator view · You can watch but cannot bid.</span>
                      : myTeamCannotBidForCurrent
                        ? <span className="auction-bid-restriction" role="status">Your team cannot bid on this player in the 50% re-auction. You can still watch.</span>
                        : <div className="auction-bid-actions">
                          <div className="auction-quick-bids" aria-label="Quick bid amounts">
                            {quickBidOptions.map(option => <Button
                              className="auction-quick-bid"
                              key={option.label}
                              disabled={option.unavailable}
                              title={option.amount === null ? undefined : `Bid ${formatAuctionCurrency(option.amount)} total`}
                              onClick={() => { if (option.amount !== null) void bid(option.amount) }}
                            >{option.label}</Button>)}
                          </div>
                          <label className="auction-custom-bid">Type total bid
                            <input
                              type="number"
                              min={expectedBid ?? undefined}
                              step={room.bid_increment}
                              value={customBid}
                              onChange={event => setCustomBid(event.target.value)}
                              aria-invalid={!customBidIsValid}
                              placeholder={expectedBid === null ? '' : String(expectedBid)}
                            />
                          </label>
                          {!customBidIsValid && <small className="auction-custom-bid-error" role="alert">Use the current minimum or a higher amount in {formatAuctionCurrency(room.bid_increment)} increments.</small>}
                          <Button className="auction-bid-button" loading={busy} disabled={countdown === null || countdown === 0 || !bidAmount || !customBidIsValid || state.highest_bid_team_id === myTeam.id || cannotAffordBid || cannotMaintainSquadReserve} onClick={() => void bid()}>
                        <Zap size={16} />{state.highest_bid_team_id === myTeam.id
                          ? 'Your team is leading'
                          : <span className="auction-bid-button-prices">
                              <strong>{state.highest_bid_team_id ? `Bid +${formatAuctionCurrency(bidRaise ?? 0)}` : `Bid ${formatAuctionCurrency(bidRaise ?? 0)}`}</strong>
                              <small>Total {formatAuctionCurrency(bidAmount ?? 0)}</small>
                            </span>}
                          </Button>
                        </div>}
                  </div>}
                  {state && myTeam && myRemainingPurse !== null && <div className="auction-own-budget" aria-label="Your team budget">
                    <span><small>Your remaining budget</small><strong>{formatAuctionCurrency(myRemainingPurse)}</strong></span>
                    <span><small>Spent</small><strong>{formatAuctionCurrency(myBudget?.spent ?? 0)}</strong></span>
                  </div>}
                  {bidBudgetMessage && state?.status === 'live' && <p className="auction-bid-note auction-bid-budget-warning" role="status">{bidBudgetMessage}</p>}
                </>
              : <div className="compact-empty"><Trophy size={22} /><strong>{statusText}</strong><p>{state?.auction_phase === 'unsold_window'
                ? isHost ? 'Bring any unsold player back during this window. Teams below 11 players will then get their sold players returned at half price.'
                  : 'The host can bring an unsold player back during this 30-second window. Short squads then get a half-price top-up round.'
                : state?.auction_phase === 'discounted_round'
                  ? 'Players bought by teams below 11 players are back at half their original starting price. Only other teams can bid.'
                  : state?.status === 'completed'
                    ? 'The auction is complete. Trading is now available here on this page.'
                    : isHost ? 'Add players to the pool before participants mark themselves ready.' : 'The room host is preparing the auction player pool.'}</p>
                  {unsoldWindowRemaining !== null && <div className="auction-ready-countdown" role="status"><Timer size={16} />Unsold window closes in <strong>{unsoldWindowRemaining}s</strong></div>}
                  {isHost && state?.auction_phase === 'waiting' && <Link className="button button-secondary" to={`/rooms/${id}/auction-setup`}>Manage player pool</Link>}</div>}
          </section>
          {isHost && state && <section className="panel auction-control-panel">
            <h3>Host controls</h3>
            <div className="auction-control-row">
              {state.status === 'live' && <Button variant="secondary" disabled={busy} onClick={() => void act('pause')}><Pause size={15} />Pause</Button>}
              {state.status === 'paused' && <Button disabled={busy} onClick={() => void act('resume')}><Play size={15} />Resume</Button>}
              {state.status === 'live' && !state.highest_bid_team_id && <Button variant="secondary" disabled={busy} onClick={() => void act('mark_unsold')}>Mark unsold</Button>}
              {state.auction_phase === 'unsold_window' && <span className="auction-bid-note">Unsold window · {unsoldWindowRemaining ?? 0}s</span>}
            </div>
          </section>}
          {snapshot && snapshot.budgets.length > 0 && <section className="panel auction-purse-panel" aria-label="All teams remaining purse">
            <h3><UsersRound size={14} /> Remaining purse</h3>
            <div className="auction-purse-list">{[...snapshot.budgets]
              .sort((a, b) => Number(b.team_id === myTeam?.id) - Number(a.team_id === myTeam?.id))
              .map(budget => <div className={`auction-purse-item${budget.team_id === myTeam?.id ? ' is-own-team' : ''}`} key={budget.team_id}>
              <span className="auction-team-logo">{budget.team.logo_url ? <img src={budget.team.logo_url} alt="" loading="lazy" /> : <Shield size={14} />}</span>
              <strong>{budget.team.team_name}</strong>
              <span className="auction-purse-amount">{budget.team_id === myTeam?.id && <small>Your purse</small>}{formatAuctionCurrency(budget.initial_purse - budget.spent + budget.trade_cash_balance)}</span>
            </div>)}</div>
          </section>}
          {snapshot && <section className="panel auction-player-list-panel">
            <div className="auction-player-list-heading">
              <h3>Player list</h3>
              <span>{visibleLots.length} players{playerListFilter === 'upcoming' ? ' · random draw' : ''}</span>
            </div>
            <div className="auction-player-filter-list" role="tablist" aria-label="Filter auction players">
              {playerListFilters.map(filter => <button
                type="button"
                role="tab"
                aria-selected={playerListFilter === filter.id}
                className={playerListFilter === filter.id ? 'is-active' : ''}
                key={filter.id}
                onClick={() => { setPlayerListFilter(filter.id); setPlayerListLimit(50) }}
              >{filter.label}</button>)}
            </div>
            <div className="auction-player-table-scroll">
              {visibleLots.length > 0
                ? <table className="auction-player-table">
                  <thead><tr><th>Player</th><th>Status</th><th>Team / price</th></tr></thead>
                  <tbody>{displayedLots.map(lot => {
                    const purchase = purchaseByPlayer.get(lot.player_id)
                    const budget = budgetByTeam.get(lot.sold_team_id ?? '')
                    const purchasedByMe = lot.sold_team_id === myTeam?.id
                    const playerStatus = lot.status === 'live' ? 'Live' : lot.status === 'queued' ? 'Upcoming' : lot.status === 'sold' ? 'Sold' : 'Unsold'
                    return <tr key={lot.id}>
                      <td><strong>{lot.player.name}</strong><small>{lot.player.role}</small>{lot.reauction_discount_percent > 0 && <small className="auction-discount-note">50% OFF · team finished below 11 players</small>}{lot.reauction_excluded_team_id === myTeam?.id && <small className="auction-discount-note">Your team cannot bid · you can watch</small>}</td>
                      <td><span className={`auction-lot-status status-${lot.status}`}>{playerStatus}</span>
                        {lot.reauction_discount_percent > 0 && <span className="auction-discount-badge" title="50% off starting price">−50%</span>}
                        {(lot.status === 'sold' || lot.status === 'unsold') && (
                          <OutcomeStamp key={`${lot.id}-${lot.status}`} outcome={lot.status} compact />
                        )}
                      </td>
                      <td>{lot.status === 'sold'
                        ? <span className="auction-table-team">{purchasedByMe ? 'Your team' : budget?.team.team_name ?? purchase?.team?.team_name ?? 'Team'}<small>{formatAuctionCurrency(lot.sold_price ?? purchase?.purchase_price ?? 0)}</small></span>
                        : lot.status === 'live' ? <span className="auction-table-team">Bidding<small>{formatAuctionCurrency(state?.current_bid ?? lot.base_price)}</small></span>
                          : <span className="auction-table-team">Base price<small>{formatAuctionCurrency(lot.base_price)}</small></span>}
                        {isHost && lot.status === 'unsold' && <Button
                          className="button-small auction-reauction-player-button"
                          variant="secondary"
                          disabled={busy || !canBringUnsoldToAuction}
                          onClick={() => void bringUnsoldPlayerBack(lot.id)}
                        >Bring to auction</Button>}
                      </td>
                    </tr>
                  })}</tbody>
                </table>
                : <p className="auction-player-list-empty">No players in this category yet.</p>}
              {displayedLots.length < visibleLots.length && <button className="auction-player-list-more" onClick={() => setPlayerListLimit(limit => limit + 50)}>
                Show more players ({visibleLots.length - displayedLots.length} left)
              </button>}
            </div>
          </section>}
            </>}
        </main>
        {user && <AuctionCommunication
          roomId={id}
          userId={user.id}
          profile={profile}
          isHost={isHost}
          participants={participants}
          teams={teams}
        />}
        {!isPostAuctionPhase && <details className="panel auction-side-panel auction-disclosure live-auction-teams" open={teamPanelOpen} onToggle={event => setTeamPanelOpen(event.currentTarget.open)}>
          <summary><UsersRound size={15} /> Teams & budgets ({snapshot?.budgets.length ?? teams.length})</summary>
          <ul className="auction-team-list">{snapshot?.budgets.map(budget => <TeamBudget key={budget.team_id} budget={budget} purchases={purchasesByTeam.get(budget.team_id) ?? []} maxSquadSize={room.max_squad_size} isOwn={budget.team_id === myTeam?.id} />)}</ul>
        </details>}
      </div>
    </div>
  )
}

function TeamBudget({ budget, purchases, maxSquadSize, isOwn }: { budget: AuctionBudget; purchases: AuctionPurchase[]; maxSquadSize: number; isOwn: boolean }) {
  const remaining = budget.initial_purse - budget.spent + budget.trade_cash_balance
  return (
    <li className={isOwn ? 'is-own-team' : undefined}>
      <div className="auction-team-row">
        <span className="auction-team-logo">{budget.team.logo_url ? <img src={budget.team.logo_url} alt="" loading="lazy" /> : <Shield size={16} />}</span>
        <span><strong>{budget.team.team_name}</strong><small>{budget.team.owner?.full_name || 'Team owner'} · {purchases.length}/{maxSquadSize} players</small></span>
        <span className="auction-team-balance"><strong>{formatAuctionCurrency(remaining)}</strong><small>{formatAuctionCurrency(budget.spent)} spent</small></span>
      </div>
      {purchases.length > 0 && <ul className="auction-purchase-list">{purchases.map(item => <li className="auction-purchase-row" key={item.id}>
        <span>{item.player?.name || 'Player'}<small>{formatAuctionCurrency(item.purchase_price)}</small></span>
      </li>)}</ul>}
    </li>
  )
}

function AuctionPortrait({ name, searchName, photoUrl, fallbackPhotoUrl, isFeatured, outcome }: { name: string; searchName: string; photoUrl: string | null; fallbackPhotoUrl: string | null; isFeatured: boolean; outcome: 'sold' | 'unsold' | null }) {
  const [commonsUrl, setCommonsUrl] = useState('')
  const [credit, setCredit] = useState<{ sourceUrl: string; artist: string; license: string } | null>(null)
  const [failedPhotoUrls, setFailedPhotoUrls] = useState<string[]>([])
  const commonsAttempted = useRef(false)
  const availablePhotoUrl = [photoUrl, fallbackPhotoUrl, commonsUrl]
    .find(url => url && !failedPhotoUrls.includes(url)) ?? ''

  useEffect(() => {
    let active = true
    if (commonsUrl || commonsAttempted.current || [photoUrl, fallbackPhotoUrl].some(url => url && !failedPhotoUrls.includes(url))) {
      return () => { active = false }
    }
    commonsAttempted.current = true
    void findCommonsPhoto(name, searchName).then(photo => {
      if (!active || !photo) return
      setCommonsUrl(photo.imageUrl)
      setCredit({ sourceUrl: photo.sourceUrl, artist: photo.artist, license: photo.license })
    })
    return () => { active = false }
  }, [commonsUrl, failedPhotoUrls, fallbackPhotoUrl, name, photoUrl, searchName])

  return <span className={`auction-portrait-stack${outcome ? ' has-outcome' : ''}`}>
    <span className={`auction-player-photo${isFeatured ? ' auction-player-photo-featured' : ''}`}>
      {isFeatured && <span className="auction-featured-badge">A+ PLAYER</span>}
      {availablePhotoUrl
        ? <img src={availablePhotoUrl} alt={`${name} portrait`} onError={() => setFailedPhotoUrls(urls => [...urls, availablePhotoUrl])} />
        : <Shield size={33} />}
      {credit && <a className="auction-photo-credit" href={credit.sourceUrl} target="_blank" rel="noreferrer">Photo: {credit.artist} · {credit.license}</a>}
    </span>
    {outcome && <OutcomeStamp key={outcome} outcome={outcome} />}
  </span>
}

function OutcomeStamp({ outcome, compact = false }: { outcome: 'sold' | 'unsold'; compact?: boolean }) {
  const [imageFailed, setImageFailed] = useState(false)
  const label = outcome === 'sold' ? 'SOLD' : 'UNSOLD'
  if (imageFailed) {
    return <span className={`auction-outcome-fallback${compact ? ' is-compact' : ''} is-${outcome}`}>{label}</span>
  }
  return <img
    className={compact ? 'auction-row-outcome-stamp' : 'auction-outcome-stamp'}
    src={outcome === 'sold' ? '/images/sold-stamp.png' : '/images/unsold-stamp.png'}
    alt={`${label} stamp`}
    loading={compact ? 'lazy' : 'eager'}
    onError={() => setImageFailed(true)}
  />
}
