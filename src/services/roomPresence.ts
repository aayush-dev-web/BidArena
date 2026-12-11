import { supabase } from '../lib/supabase'

export async function maintainAuctionHost(roomId: string): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase.rpc('maintain_auction_host', { p_room_id: roomId })
  if (error) throw error
  if (typeof data !== 'string') throw new Error('The server did not return the current room host.')
  return data
}
