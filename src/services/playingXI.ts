import { supabase } from '../lib/supabase'
import type { PlayingXIData, PublicSubmittedXI, RoomSubmittedLineup, RoomTeamJudgment, TeamAnalysis, XIPlayer, XISelection, XISettings, XISubmission } from '../types/playingXI'

function client() {
  if (!supabase) throw new Error('Supabase is not configured. Add the required environment variables and restart the app.')
  return supabase
}

function one<T>(relation: T | T[] | null): T | null {
  return Array.isArray(relation) ? relation[0] ?? null : relation
}

export async function loadPlayingXI(roomId: string, userId: string, preferredTeamId?: string): Promise<PlayingXIData> {
  const db = client()
  const { error: expiryError } = await db.rpc('expire_room_trade_proposals', {
    p_room_id: roomId,
    p_force: false,
  })
  if (expiryError) throw expiryError
  const roomResult = await db.from('auction_rooms')
    .select('id,room_name,host_id,match_format,status,max_squad_size,trading_enabled')
    .eq('id', roomId).single()
  if (roomResult.error) throw roomResult.error

  const [teamsResult, settingsResult, submissionsResult, analysesResult, auctionStateResult, auctionPlayersResult, tradingWindowsResult, pendingTradesResult, judgmentResult, roomLineupsResult] = await Promise.all([
    db.from('teams')
      .select('id,room_id,owner_id,team_name,logo_url,owner:profiles!teams_owner_id_fkey(full_name)')
      .eq('room_id', roomId).order('created_at'),
    db.from('playing_xi_settings').select('*').eq('room_id', roomId).maybeSingle(),
    db.from('playing_xi_submissions')
      .select('id,room_id,team_id,submitted_by,status,submitted_at,updated_at,team:teams!playing_xi_submissions_team_id_fkey(id,team_name,logo_url,owner_id)')
      .eq('room_id', roomId).order('updated_at', { ascending: false }),
    db.from('team_analysis')
      .select('*,team:teams!team_analysis_team_id_fkey(id,team_name,logo_url,owner:profiles!teams_owner_id_fkey(full_name))')
      .eq('room_id', roomId).eq('match_format', roomResult.data.match_format).order('overall_score', { ascending: false }),
    db.from('auction_state').select('status,playing_xi_unlocked').eq('room_id', roomId).maybeSingle(),
    db.from('auction_players').select('status').eq('room_id', roomId),
    db.from('trading_windows').select('id,status').eq('room_id', roomId),
    db.from('trade_proposals').select('id').eq('room_id', roomId).eq('status', 'pending').limit(1),
    db.from('room_team_judgments').select('*').eq('room_id', roomId).eq('match_format', roomResult.data.match_format).maybeSingle(),
    db.from('playing_xi_players')
      .select('player_id,batting_position,is_captain,is_vice_captain,is_wicketkeeper,submission:playing_xi_submissions!inner(room_id,team_id,status,team:teams!playing_xi_submissions_team_id_fkey(id,team_name,logo_url,owner:profiles!teams_owner_id_fkey(full_name))),player:players!playing_xi_players_player_id_fkey(id,name,country,role,speciality,photo_url)')
      .eq('submission.room_id', roomId)
      .eq('submission.status', 'submitted')
      .order('batting_position'),
  ])
  for (const result of [teamsResult, settingsResult, submissionsResult, analysesResult, auctionStateResult, auctionPlayersResult, tradingWindowsResult, pendingTradesResult, judgmentResult, roomLineupsResult]) {
    if (result.error) throw result.error
  }
  const teams = (teamsResult.data ?? []).map(team => ({
    ...team,
    owner: one(team.owner),
  }))
  const authorizedTeamIds = teams.filter(team => team.owner_id === userId).map(team => team.id)
  const teamChoices = teams.filter(team => authorizedTeamIds.includes(team.id))
  const selectedTeam = teamChoices.find(team => team.id === preferredTeamId) ?? teamChoices[0] ?? null
  const submissionRows = (submissionsResult.data ?? []).map(row => ({
    ...row,
    team: one(row.team),
  })) as XISubmission[]
  const roomLineupsByTeam = new Map<string, RoomSubmittedLineup>()
  for (const value of roomLineupsResult.data ?? []) {
    const row = value as Record<string, unknown>
    const submissionRow = one(row.submission) as Record<string, unknown> | null
    const team = one(submissionRow?.team as Record<string, unknown> | Record<string, unknown>[] | null) as Record<string, unknown> | null
    if (!submissionRow || !team || typeof submissionRow.team_id !== 'string') continue
    const teamId = submissionRow.team_id
    const owner = one(team.owner as Record<string, unknown> | Record<string, unknown>[] | null) as Record<string, unknown> | null
    const lineup = roomLineupsByTeam.get(teamId) ?? {
      team_id: teamId,
      team_name: typeof team.team_name === 'string' ? team.team_name : 'Team',
      team_logo_url: typeof team.logo_url === 'string' ? team.logo_url : null,
      owner_name: typeof owner?.full_name === 'string' ? owner.full_name : 'Team owner',
      players: [],
    }
    lineup.players.push({
      player_id: String(row.player_id),
      batting_position: Number(row.batting_position),
      is_captain: Boolean(row.is_captain),
      is_vice_captain: Boolean(row.is_vice_captain),
      is_wicketkeeper: Boolean(row.is_wicketkeeper),
      player: one(row.player as Record<string, unknown> | Record<string, unknown>[] | null) as XISelection['player'],
    })
    roomLineupsByTeam.set(teamId, lineup)
  }

  let purchases: XIPlayer[] = []
  let submission: XISubmission | null = null
  let lineup: XISelection[] = []
  let analysis: TeamAnalysis | null = null
  if (selectedTeam) {
    const submissionRow = submissionRows.find(row => row.team_id === selectedTeam.id) ?? null
    submission = submissionRow
    const [purchaseResult, lineupResult, analysisResult] = await Promise.all([
      db.from('team_purchases')
        .select('player_id,purchase_price,player:players!team_purchases_player_id_fkey(id,name,country,role,speciality,photo_url,player_format_stats(format,matches,runs,wickets,batting_average,strike_rate,bowling_average,economy_rate))')
        .eq('room_id', roomId).eq('team_id', selectedTeam.id).order('purchased_at'),
      submissionRow
        ? db.from('playing_xi_players')
          .select('player_id,batting_position,is_captain,is_vice_captain,is_wicketkeeper,player:players!playing_xi_players_player_id_fkey(id,name,country,role,speciality,photo_url)')
          .eq('submission_id', submissionRow.id).order('batting_position')
        : Promise.resolve({ data: [], error: null }),
      db.from('team_analysis').select('*').eq('room_id', roomId).eq('team_id', selectedTeam.id).eq('match_format', roomResult.data.match_format).maybeSingle(),
    ])
    if (purchaseResult.error) throw purchaseResult.error
    if (lineupResult.error) throw lineupResult.error
    if (analysisResult.error) throw analysisResult.error
    purchases = (purchaseResult.data ?? []).map(row => {
      const player = one(row.player)
      const formatStats = player?.player_format_stats as Array<Record<string, unknown>> | undefined
      const matching = formatStats?.find(stats => stats.format === roomResult.data.match_format)
      return {
        player_id: row.player_id,
        name: player?.name ?? 'Unknown player',
        country: player?.country ?? null,
        role: player?.role ?? 'Unknown role',
        speciality: player?.speciality ?? null,
        photo_url: player?.photo_url ?? null,
        purchase_price: Number(row.purchase_price),
        format_stats: matching ? {
          matches: typeof matching.matches === 'number' ? matching.matches : null,
          runs: typeof matching.runs === 'number' ? matching.runs : null,
          wickets: typeof matching.wickets === 'number' ? matching.wickets : null,
          batting_average: typeof matching.batting_average === 'number' ? matching.batting_average : null,
          strike_rate: typeof matching.strike_rate === 'number' ? matching.strike_rate : null,
          bowling_average: typeof matching.bowling_average === 'number' ? matching.bowling_average : null,
          economy_rate: typeof matching.economy_rate === 'number' ? matching.economy_rate : null,
        } : null,
      }
    }) as XIPlayer[]
    lineup = (lineupResult.data ?? []).map(row => ({
      ...row,
      player: one(row.player),
    })) as XISelection[]
    analysis = analysisResult.data as TeamAnalysis | null
  }

  const auctionComplete = roomResult.data.status === 'completed'
    && auctionStateResult.data?.status === 'completed'
    && (auctionPlayersResult.data?.length ?? 0) > 0
    && auctionPlayersResult.data?.every(player => ['sold', 'unsold', 'removed'].includes(player.status)) === true
  const readyForSelection = auctionComplete
    && !(tradingWindowsResult.data ?? []).some(window => window.status === 'open')
    && (!roomResult.data.trading_enabled || (tradingWindowsResult.data ?? []).some(window => window.status === 'closed'))
    && (pendingTradesResult.data ?? []).length === 0

  return {
    room: roomResult.data,
    playingXIUnlocked: auctionStateResult.data?.playing_xi_unlocked === true,
    teams,
    authorizedTeamIds,
    selectedTeam,
    settings: settingsResult.data as XISettings | null,
    purchases,
    submission,
    lineup,
    submissions: submissionRows,
    roomLineups: [...roomLineupsByTeam.values()],
    analysis,
    roomAnalyses: (analysesResult.data ?? []).map(row => ({ ...row, team: one(row.team) })) as TeamAnalysis[],
    roomJudgment: judgmentResult.data as RoomTeamJudgment | null,
    readyForSelection,
  }
}

export async function savePlayingXI(input: {
  roomId: string
  teamId: string
  playerIds: string[]
  captainId: string | null
  viceCaptainId: string | null
  wicketkeeperId: string | null
  submit: boolean
}): Promise<string> {
  const { data, error } = await client().rpc('save_playing_xi', {
    p_room_id: input.roomId,
    p_team_id: input.teamId,
    p_player_ids: input.playerIds,
    p_captain_id: input.captainId,
    p_vice_captain_id: input.viceCaptainId,
    p_wicketkeeper_id: input.wicketkeeperId,
    p_submit: input.submit,
  })
  if (error) throw error
  if (typeof data !== 'string') throw new Error('The server did not confirm the Playing XI save.')
  return data
}

export async function requestTeamAnalysis(teamId: string): Promise<void> {
  const { data, error } = await client().functions.invoke('team-analysis', { body: { team_id: teamId } })
  if (error) {
    const response = error.context
    if (response instanceof Response) {
      const body = await response.clone().text()
      let detail = body
      try {
        const parsed: unknown = JSON.parse(body)
        if (typeof parsed === 'object' && parsed !== null && 'error' in parsed && typeof parsed.error === 'string') {
          detail = parsed.error
        } else if (typeof parsed === 'object' && parsed !== null && 'message' in parsed && typeof parsed.message === 'string') {
          detail = parsed.message
        }
      } catch {
        detail = body
      }
      throw new Error(detail
        ? `Team analysis returned HTTP ${response.status}: ${detail}`
        : `Team analysis returned HTTP ${response.status}: ${error.message}`)
    }
    throw error
  }
  if (data?.error) throw new Error(data.error)
}

export async function requestRoomTeamJudgment(roomId: string): Promise<RoomTeamJudgment> {
  const { data, error } = await client().functions.invoke('room-team-judgment', { body: { room_id: roomId } })
  if (error) {
    const response = error.context
    if (response instanceof Response) {
      const body = await response.clone().text()
      let detail = body
      try {
        const parsed: unknown = JSON.parse(body)
        if (typeof parsed === 'object' && parsed !== null && 'error' in parsed && typeof parsed.error === 'string') {
          detail = parsed.error
        } else if (typeof parsed === 'object' && parsed !== null && 'message' in parsed && typeof parsed.message === 'string') {
          detail = parsed.message
        }
      } catch {
        detail = body
      }
      throw new Error(detail
        ? `AI lineup judgment returned HTTP ${response.status}: ${detail}`
        : `AI lineup judgment returned HTTP ${response.status}: ${error.message}`)
    }
    throw error
  }
  if (data?.error) throw new Error(data.error)
  if (!data?.judgment) throw new Error('The server did not return an AI lineup judgment.')
  return data.judgment as RoomTeamJudgment
}

export async function getSubmittedPlayingXI(roomId: string, teamId: string): Promise<PublicSubmittedXI> {
  const { data, error } = await client().rpc('get_submitted_playing_xi', {
    p_room_id: roomId,
    p_team_id: teamId,
  })
  if (error) throw error
  if (typeof data !== 'object' || data === null || !('players' in data) || !Array.isArray(data.players)) {
    throw new Error('The server returned an invalid submitted Playing XI.')
  }
  const value = data as Record<string, unknown>
  const players = value.players
  const requiredTextFields = ['room_id', 'room_name', 'match_format', 'team_id', 'team_name', 'owner_id', 'owner_name']
  if (!Array.isArray(players) || requiredTextFields.some(field => typeof value[field] !== 'string')) {
    throw new Error('The server returned incomplete submitted Playing XI details.')
  }
  for (const player of players) {
    if (typeof player !== 'object' || player === null
      || !('player_id' in player) || typeof player.player_id !== 'string'
      || !('name' in player) || typeof player.name !== 'string'
      || !('batting_position' in player) || typeof player.batting_position !== 'number') {
      throw new Error('The server returned invalid player details in the submitted Playing XI.')
    }
  }
  return value as unknown as PublicSubmittedXI
}
