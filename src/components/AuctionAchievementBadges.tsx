import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { readableError } from '../lib/utils'
import { getMyAuctionBadges, type AuctionBadge } from '../services/auctionBadges'

const badgeDetails: Record<AuctionBadge, { image: string; label: string }> = {
  leaderboard_leader: {
    image: '/images/badges/leaderboard-leader.png',
    label: 'Weekly leaderboard leader',
  },
  best_auction_player: {
    image: '/images/badges/best-auction-player.png',
    label: 'Best auction player of the week',
  },
}

export function AuctionAchievementBadges({
  showEmpty = false,
  compact = false,
}: {
  showEmpty?: boolean
  compact?: boolean
}) {
  const { user } = useAuth()
  const [badges, setBadges] = useState<AuctionBadge[]>([])
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!user) return
    try {
      setBadges(await getMyAuctionBadges())
      setError('')
    } catch (reason) {
      setError(readableError(reason))
    }
  }, [user])

  useEffect(() => {
    void load()
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, 30_000)
    const onResume = () => { if (document.visibilityState === 'visible') void load() }
    window.addEventListener('focus', onResume)
    document.addEventListener('visibilitychange', onResume)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', onResume)
      document.removeEventListener('visibilitychange', onResume)
    }
  }, [load])

  if (error) {
    return <span className="auction-badge-status" role="status" title={error}>Badge status unavailable</span>
  }
  if (!badges.length) {
    return showEmpty ? <p className="auction-badge-empty">Earn leaderboard or weekly winner badges through completed auctions.</p> : null
  }

  return (
    <div className={`auction-achievement-badges${compact ? ' is-compact' : ''}`} aria-label="Auction achievement badges">
      {badges.map(badge => {
        const detail = badgeDetails[badge]
        return <img key={badge} src={detail.image} alt={detail.label} title={detail.label} />
      })}
    </div>
  )
}
