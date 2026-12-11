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

export type WeeklyAuctionLeaderboard = {
  week_start: string
  leaderboard: WeeklyAuctionStanding[]
  weekly_winner: WeeklyAuctionAward | null
  previous_winner: WeeklyAuctionAward | null
}

export async function getWeeklyAuctionLeaderboard(): Promise<WeeklyAuctionLeaderboard> {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase.rpc('get_weekly_auction_leaderboard')
  if (error) throw error
  if (typeof data !== 'object' || data === null || !('week_start' in data) || !('leaderboard' in data)) {
    throw new Error('The server returned an invalid weekly leaderboard.')
  }
  const result = data as WeeklyAuctionLeaderboard
  if (typeof result.week_start !== 'string' || !Array.isArray(result.leaderboard)) {
    throw new Error('The server returned an invalid weekly leaderboard.')
  }
  return {
    ...result,
    leaderboard: result.leaderboard.map(row => ({ ...row, points: Number(row.points) })),
    weekly_winner: result.weekly_winner
      ? { ...result.weekly_winner, points: Number(result.weekly_winner.points) }
      : null,
    previous_winner: result.previous_winner
      ? { ...result.previous_winner, points: Number(result.previous_winner.points) }
      : null,
  }
}
