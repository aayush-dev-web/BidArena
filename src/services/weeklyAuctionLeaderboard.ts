import { supabase } from '../lib/supabase'

export type WeeklyAuctionStanding = {
  user_id: string
  full_name: string
  username: string | null
  avatar_url: string | null
  points: number
  room_id: string | null
  team_id: string | null
  team_name: string | null
  team_logo_url: string | null
}

export type WeeklyAuctionAward = {
  user_id: string
  full_name: string
  avatar_url: string | null
  points: number
  reason: 'threshold' | 'week_end'
  week_start: string
  team_id: string | null
  team_name: string | null
  team_logo_url: string | null
}

export type WeeklyAuctionWinnerHistory = WeeklyAuctionAward & {
  room_id: string | null
}

export type WeeklyAuctionLeaderboard = {
  week_start: string
  leaderboard: WeeklyAuctionStanding[]
  weekly_winner: WeeklyAuctionAward | null
  previous_winner: WeeklyAuctionAward | null
  winner_history: WeeklyAuctionWinnerHistory[]
  winner_history_warning: string | null
}

export async function getWeeklyAuctionLeaderboard(): Promise<WeeklyAuctionLeaderboard> {
  if (!supabase) throw new Error('Supabase is not configured.')
  const [leaderboardResult, historyResult] = await Promise.all([
    supabase.rpc('get_weekly_auction_leaderboard'),
    supabase.rpc('get_weekly_auction_winner_history'),
  ])
  const { data, error } = leaderboardResult
  if (error) throw error
  if (typeof data !== 'object' || data === null || !('week_start' in data) || !('leaderboard' in data)) {
    throw new Error('The server returned an invalid weekly leaderboard.')
  }
  const result = data as WeeklyAuctionLeaderboard
  if (typeof result.week_start !== 'string' || !Array.isArray(result.leaderboard)) {
    throw new Error('The server returned an invalid weekly leaderboard.')
  }
  if (!historyResult.error && !Array.isArray(historyResult.data)) {
    throw new Error('The server returned an invalid weekly winner history.')
  }
  const historyRows = historyResult.error
    ? []
    : historyResult.data as WeeklyAuctionWinnerHistory[]
  const weeklyWinner = result.weekly_winner
    ? { ...result.weekly_winner, points: Number(result.weekly_winner.points) }
    : null
  const previousWinner = result.previous_winner
    ? { ...result.previous_winner, points: Number(result.previous_winner.points) }
    : null
  const winnerHistoryWarning = historyResult.error
    ? historyResult.error.code === 'PGRST202'
      ? 'All-time winner history is unavailable because its database function is not deployed or the API schema cache has not refreshed. Apply migration 202612150005_weekly_winner_hall_of_fame.sql and refresh the Supabase API schema cache.'
      : `Weekly winner history could not be loaded: ${historyResult.error.message}`
    : null
  return {
    ...result,
    leaderboard: result.leaderboard.map(row => ({ ...row, points: Number(row.points) })),
    weekly_winner: weeklyWinner,
    previous_winner: previousWinner,
    winner_history: historyResult.error
      ? [weeklyWinner, previousWinner]
        .filter((winner): winner is WeeklyAuctionAward => winner !== null)
        .map(winner => ({ ...winner, room_id: null }))
      : historyRows.map(row => ({
          ...row,
          points: Number(row.points),
        })) as WeeklyAuctionWinnerHistory[],
    winner_history_warning: winnerHistoryWarning,
  }
}
