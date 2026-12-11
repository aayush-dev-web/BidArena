import { supabase } from '../lib/supabase'

export type AuctionBadge = 'leaderboard_leader' | 'best_auction_player'

const availableBadges: AuctionBadge[] = ['leaderboard_leader', 'best_auction_player']

export async function getMyAuctionBadges(): Promise<AuctionBadge[]> {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase.rpc('get_my_auction_badges')
  if (error) throw error
  if (!Array.isArray(data) || data.some(badge => typeof badge !== 'string' || !availableBadges.includes(badge as AuctionBadge))) {
    throw new Error('The server returned invalid auction badges.')
  }
  return data as AuctionBadge[]
}
