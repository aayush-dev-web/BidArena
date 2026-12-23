import { supabase } from '../lib/supabase'
import type {
  AuctionBid,
  AuctionBudget,
  AuctionLiveState,
  AuctionPlayer,
  AuctionPurchase,
  AuctionReadiness,
  AuctionState,
  AuctionSnapshot,
  PlayerCatalogEntry,
  PlayerImportRow,
} from '../types/auction'

function client() {
  if (!supabase) throw new Error('Supabase is not configured. Add the required environment variables and restart the app.')
  return supabase
}

function firstRelation(value: unknown): unknown {
  return Array.isArray(value) ? value[0] ?? null : value ?? null
}

function rowValue(value: unknown, label: string): Record<string, unknown> {
  const row = firstRelation(value)
  if (typeof row !== 'object' || row === null) throw new Error(`The database did not return ${label}.`)
  return row as Record<string, unknown>
}

function normalizePlayer(value: unknown): AuctionPlayer['player'] {
  const player = rowValue(value, 'the auction player profile')
  return {
    ...player,
    player_format_stats: Array.isArray(player.player_format_stats) ? player.player_format_stats : [],
  } as AuctionPlayer['player']
}

function normalizeLot(value: unknown): AuctionPlayer {
  const lot = rowValue(value, 'an auction player')
  return { ...lot, player: normalizePlayer(lot.player) } as AuctionPlayer
}

export interface PopularAuctionPlayer {
  player_id: string
  name: string
  country: string | null
  role: string
  photo_url: string | null
  base_price: number
  auction_count: number
  sold_count: number
}

export interface PlayerPreset {
  id: string
  name: string
  created_by: string | null
  is_official: boolean
  creator_name: string
  created_at: string
  player_count: number
}

export interface AuctionLiveActivity {
  state: AuctionLiveState | null
  bids: AuctionBid[]
  current?: AuctionPlayer | null
}

export async function getPlayerPresets(): Promise<PlayerPreset[]> {
  const { data, error } = await client().rpc('get_player_presets')
  if (error) throw error
  if (!Array.isArray(data)) throw new Error('The database returned an invalid player preset list.')
  return data as PlayerPreset[]
}

export async function savePlayerPreset(roomId: string, name: string): Promise<void> {
  const { error } = await client().rpc('create_player_preset', {
    p_room_id: roomId,
    p_name: name,
  })
  if (error) throw error
}

export async function applyPlayerPreset(roomId: string, presetId: string): Promise<number> {
  const { data, error } = await client().rpc('apply_player_preset', {
    p_room_id: roomId,
    p_preset_id: presetId,
  })
  if (error) throw error
  if (typeof data !== 'number') throw new Error('The database returned an invalid preset result.')
  return data
}

export async function getAuctionLiveActivity(
  roomId: string,
  knownCurrentPlayerId: string | null,
  refreshCurrentPlayer = false,
): Promise<AuctionLiveActivity> {
  const db = client()
  const [stateResult, bidsResult] = await Promise.all([
    db.from('auction_state')
      .select('room_id,current_player_id,current_bid,highest_bid_team_id,countdown_ends_at,paused_remaining_seconds,status,auction_phase,ready_countdown_ends_at,unsold_window_ends_at,playing_xi_unlocked,updated_at')
      .eq('room_id', roomId)
      .maybeSingle(),
    db.from('bids')
      .select('id,auction_player_id,team_id,bidder_id,amount,accepted,created_at,team:teams!bids_team_id_fkey(team_name),player:players!bids_player_id_fkey(name),bidder:profiles!bids_bidder_id_fkey(full_name)')
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(40),
  ])
  for (const result of [stateResult, bidsResult]) {
    if (result.error) throw result.error
  }

  const state = stateResult.data as AuctionLiveState | null
  let current: AuctionPlayer | null | undefined
  if (state?.current_player_id !== knownCurrentPlayerId || refreshCurrentPlayer) {
    if (state?.current_player_id) {
      const { data, error } = await db.from('auction_players')
        .select('id,room_id,player_id,base_price,auction_order,status,sold_team_id,sold_price,round_number,reauction_discount_percent,reauction_excluded_team_id,reauction_original_base_price,unsold_reauctioned,player:players!auction_players_player_id_fkey(id,external_id,name,photo_search_name,photo_url,country,age,batting_hand,bowling_style,role,speciality,base_price,player_format_stats(*))')
        .eq('id', state.current_player_id)
        .eq('room_id', roomId)
        .maybeSingle()
      if (error) throw error
      current = data ? normalizeLot(data) : null
    } else {
      current = null
    }
  }

  const bids = (bidsResult.data ?? []).map(value => {
    const row = value as Record<string, unknown>
    return {
      ...row,
      team: firstRelation(row.team),
      player: firstRelation(row.player),
      bidder: firstRelation(row.bidder),
    } as AuctionBid
  })

  return { state, bids, current }
}

export async function getAuctionSnapshot(roomId: string): Promise<AuctionSnapshot> {
  const db = client()
  const [stateResult, lotsResult, bidsResult, budgetsResult, purchasesResult, timeResult] = await Promise.all([
    db.from('auction_state')
      .select('*, current:auction_players!auction_state_current_player_id_fkey(*, player:players!auction_players_player_id_fkey(*, player_format_stats(*))), highest_team:teams!auction_state_highest_bid_team_id_fkey(id,team_name,logo_url)')
      .eq('room_id', roomId)
      .maybeSingle(),
    db.from('auction_players')
      .select('id,room_id,player_id,base_price,auction_order,status,sold_team_id,sold_price,round_number,reauction_discount_percent,reauction_excluded_team_id,reauction_original_base_price,unsold_reauctioned,player:players!auction_players_player_id_fkey(id,external_id,name,photo_search_name,photo_url,country,age,batting_hand,bowling_style,role,speciality,base_price)')
      .eq('room_id', roomId)
      .neq('status', 'removed')
      .order('auction_order', { ascending: true }),
    db.from('bids')
      .select('id,auction_player_id,team_id,bidder_id,amount,accepted,created_at,team:teams!bids_team_id_fkey(team_name),player:players!bids_player_id_fkey(name),bidder:profiles!bids_bidder_id_fkey(full_name)')
      .eq('room_id', roomId)
      .order('created_at', { ascending: false })
      .limit(40),
    db.from('auction_team_budgets')
      .select('room_id,team_id,initial_purse,spent,trade_cash_balance,team:teams!auction_team_budgets_team_id_fkey(id,team_name,logo_url,owner_id,owner:profiles!teams_owner_id_fkey(full_name))')
      .eq('room_id', roomId)
      .order('team_id'),
    db.from('team_purchases')
      .select('id,team_id,player_id,purchase_price,purchased_at,player:players!team_purchases_player_id_fkey(name,photo_url,country,role),team:teams!team_purchases_team_id_fkey(team_name)')
      .eq('room_id', roomId)
      .order('purchased_at', { ascending: false }),
    db.rpc('get_auction_server_time', { p_room_id: roomId }),
  ])
  for (const result of [stateResult, lotsResult, bidsResult, budgetsResult, purchasesResult, timeResult]) {
    if (result.error) throw result.error
  }
  if (typeof timeResult.data !== 'string') throw new Error('The server did not return an auction timestamp.')
  const stateRow = stateResult.data ? stateResult.data as Record<string, unknown> : null
  const state = stateRow ? {
    ...stateRow,
    current: firstRelation(stateRow.current) ? normalizeLot(stateRow.current) : null,
    highest_team: firstRelation(stateRow.highest_team),
  } as AuctionState : null
  const bids = (bidsResult.data ?? []).map(value => {
    const row = value as Record<string, unknown>
    return {
      ...row,
      team: firstRelation(row.team),
      player: firstRelation(row.player),
      bidder: firstRelation(row.bidder),
    } as AuctionBid
  })
  const budgets = (budgetsResult.data ?? []).map(value => {
    const row = value as Record<string, unknown>
    const team = rowValue(row.team, 'a team budget')
    return {
      ...row,
      team: { ...team, owner: firstRelation(team.owner) },
    } as AuctionBudget
  })
  const purchases = (purchasesResult.data ?? []).map(value => {
    const row = value as Record<string, unknown>
    return {
      ...row,
      player: firstRelation(row.player),
      team: firstRelation(row.team),
    } as AuctionPurchase
  })
  return {
    state,
    lots: (lotsResult.data ?? []).map(normalizeLot),
    bids,
    budgets,
    purchases,
    serverNow: timeResult.data,
  }
}

export async function getAuctionLiveState(roomId: string): Promise<AuctionLiveState | null> {
  const { data, error } = await client()
    .from('auction_state')
    .select('room_id,current_player_id,current_bid,highest_bid_team_id,countdown_ends_at,paused_remaining_seconds,status,auction_phase,ready_countdown_ends_at,unsold_window_ends_at,playing_xi_unlocked,updated_at')
    .eq('room_id', roomId)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  return data as AuctionLiveState
}

export async function searchAuctionCatalog(roomId: string, search: string, country: string, speciality: string, grade: string): Promise<PlayerCatalogEntry[]> {
  const db = client()
  let query = db.from('players').select('*, player_format_stats(*)').eq('is_active', true).order('name').limit(80)
  if (search.trim()) query = query.ilike('name', `%${search.trim()}%`)
  if (country) query = query.eq('country', country)
  if (speciality) query = query.eq('speciality', speciality)
  if (grade) query = query.eq('auction_category', grade)
  const [{ data, error }, { data: pool, error: poolError }] = await Promise.all([
    query,
    db.from('auction_players').select('player_id').eq('room_id', roomId).neq('status', 'removed'),
  ])
  if (error) throw error
  if (poolError) throw poolError
  const inPool = new Set((pool ?? []).map(item => item.player_id))
  return ((data ?? []) as PlayerCatalogEntry[]).map(player => ({
    ...player,
    inPool: inPool.has(player.id),
  })) as PlayerCatalogEntry[]
}

export async function getPopularAuctionPlayers(limit = 12): Promise<PopularAuctionPlayer[]> {
  const { data, error } = await client().rpc('get_popular_auction_players', { p_limit: limit })
  if (error) throw error
  return (data ?? []) as PopularAuctionPlayer[]
}

export async function importPlayerCatalog(roomId: string, rows: PlayerImportRow[], onProgress: (done: number, total: number) => void) {
  const db = client()
  const batchSize = 200
  let done = 0
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    const batch = rows.slice(offset, offset + batchSize)
    const { data, error } = await db.rpc('import_player_catalog', { p_room_id: roomId, p_players: batch })
    if (error) throw error
    done += Number(data)
    onProgress(done, rows.length)
  }
}

export async function addPlayerToAuction(roomId: string, playerId: string, basePrice: number, order?: number) {
  const { data, error } = await client().rpc('add_auction_player', {
    p_room_id: roomId,
    p_player_id: playerId,
    p_base_price: basePrice,
    p_auction_order: order ?? null,
  })
  if (error) throw error
  return data as string
}

export async function removePlayerFromAuction(roomId: string, auctionPlayerId: string) {
  const { error } = await client().rpc('remove_auction_player', { p_room_id: roomId, p_auction_player_id: auctionPlayerId })
  if (error) throw error
}

export async function reorderAuctionPlayer(roomId: string, auctionPlayerId: string, newOrder: number) {
  const { error } = await client().rpc('reorder_auction_player', {
    p_room_id: roomId,
    p_auction_player_id: auctionPlayerId,
    p_new_order: newOrder,
  })
  if (error) throw error
}

export async function saveCustomAuctionPlayer(roomId: string, player: Record<string, unknown>, stats: Record<string, unknown>) {
  const { data, error } = await client().rpc('save_custom_auction_player', {
    p_room_id: roomId,
    p_player: player,
    p_stats: stats,
  })
  if (error) throw error
  return data as string
}

export async function startAuction(roomId: string) {
  const { error } = await client().rpc('start_auction', { p_room_id: roomId })
  if (error) throw error
}

export async function getAuctionReadiness(roomId: string): Promise<AuctionReadiness> {
  const { data, error } = await client().rpc('get_auction_readiness', { p_room_id: roomId })
  if (error) throw error
  if (typeof data !== 'object' || data === null || !Array.isArray(data.participants)) {
    throw new Error('The database returned invalid auction readiness data.')
  }
  return data as AuctionReadiness
}

export async function setAuctionReady(roomId: string, isReady: boolean): Promise<void> {
  const { error } = await client().rpc('set_auction_ready', { p_room_id: roomId, p_is_ready: isReady })
  if (error) throw error
}

export async function beginReadyAuction(roomId: string): Promise<boolean> {
  const { data, error } = await client().rpc('begin_ready_auction', { p_room_id: roomId })
  if (error) throw error
  if (typeof data !== 'boolean') throw new Error('The database returned an invalid auction start result.')
  return data
}

export async function advanceAuctionAutomatically(roomId: string): Promise<boolean> {
  const { data, error } = await client().rpc('advance_auction_automatically', { p_room_id: roomId })
  if (error) throw error
  if (typeof data !== 'boolean') throw new Error('The database returned an invalid auction advancement result.')
  return data
}

export async function getQueuedAuctionPlayerCount(roomId: string) {
  const { count, error } = await client()
    .from('auction_players')
    .select('id', { count: 'exact', head: true })
    .eq('room_id', roomId)
    .eq('status', 'queued')
  if (error) throw error
  return count ?? 0
}

export async function placeAuctionBid(
  roomId: string,
  teamId: string,
  requestId: string,
  customAmount: number | null = null,
) {
  const db = client()
  const retryable = (reason: unknown) => {
    if (reason instanceof TypeError) return true
    if (typeof reason !== 'object' || reason === null) return false
    const error = reason as { name?: unknown; message?: unknown }
    return error.name === 'AbortError' || error.name === 'TimeoutError'
      || (typeof error.message === 'string' && /fetch failed|network|timed out|timeout|connection reset/i.test(error.message))
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { error } = await db.rpc('place_auction_bid', {
        p_room_id: roomId,
        p_team_id: teamId,
        p_request_id: requestId,
        p_custom_amount: customAmount,
      }).abortSignal(AbortSignal.timeout(12000))
      if (!error) return
      if (!retryable(error) || attempt === 1) throw error
    } catch (reason) {
      if (!retryable(reason) || attempt === 1) throw reason
    }
    await new Promise(resolve => window.setTimeout(resolve, 250))
  }
}

export async function controlAuction(roomId: string, action: 'pause' | 'resume' | 'mark_unsold') {
  const { error } = await client().rpc('control_auction', { p_room_id: roomId, p_action: action })
  if (error) throw error
}

export async function reauctionUnsoldPlayer(roomId: string, auctionPlayerId: string) {
  const { error } = await client().rpc('reauction_unsold_player', {
    p_room_id: roomId,
    p_auction_player_id: auctionPlayerId,
  })
  if (error) throw error
}

export async function settleExpiredAuction(roomId: string) {
  const { data, error } = await client().rpc('settle_expired_auction', { p_room_id: roomId })
  if (error) throw error
  return Boolean(data)
}
