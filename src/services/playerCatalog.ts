import { parseCsv } from '../lib/csv'
import { isWicketkeeperBatter } from '../lib/playerRoles'
import type { PlayerImportRow } from '../types/auction'

interface BundledStats {
  matches: number
  batting: {
    runs: number
    fours: number
    sixes: number
    fifties: number
    hundreds: number
    average: number | null
  }
  bowling: {
    wickets: number
    best: string | null
    economy: number | null
    average: number | null
  }
}

interface StatsDocument {
  players: Record<string, BundledStats>
}

function isStatsDocument(value: unknown): value is StatsDocument {
  return typeof value === 'object' && value !== null
    && 'players' in value
    && typeof value.players === 'object'
    && value.players !== null
}

function specialityFor(row: Record<string, string>): string | null {
  const positions = row.batting_position_tags.toLowerCase()
  if (positions.includes('opener')) return 'Opener'
  if (positions.includes('finisher')) return 'Finisher'
  const role = row.primary_role.toLowerCase()
  const style = `${row.bowling_style} ${row.pace_or_spin}`.toLowerCase()
  if (role.includes('wicket')) return 'Wicketkeeper'
  if (role.includes('all')) return style.includes('spin') ? 'Bowling all-rounder' : 'Batting all-rounder'
  if (role.includes('bowl')) return style.includes('spin') ? 'Spin bowler' : 'Fast bowler'
  return 'Middle-order batter'
}

function auctionCategoryFor(value: string | undefined): PlayerImportRow['auction_category'] {
  const category = value?.trim()
  return category === 'A+' || category === 'A' || category === 'B' || category === 'C'
    ? category
    : null
}

export async function loadBundledPlayerCatalog(): Promise<PlayerImportRow[]> {
  const [rosterResponse, statsResponse] = await Promise.all([
    fetch('/data/cricket-players.csv'),
    fetch('/data/cricket-player-stats-t20.json'),
  ])
  if (!rosterResponse.ok) throw new Error(`Unable to load the bundled player list (${rosterResponse.status}).`)
  if (!statsResponse.ok) throw new Error(`Unable to load bundled T20 statistics (${statsResponse.status}).`)

  const [rosterText, rawStats] = await Promise.all([rosterResponse.text(), statsResponse.json() as Promise<unknown>])
  if (!isStatsDocument(rawStats)) throw new Error('The bundled T20 statistics file has an invalid format.')
  return parseCsv(rosterText).flatMap(row => {
    const externalId = row.player_id?.trim()
    const name = row.player_name?.trim()
    if (!externalId || !name || /^<*\s*(?:na|n\/a|null|undefined)\s*>*$/i.test(name)) return []

    const bundledStats = rawStats.players[externalId]
    const sourceRole = row.primary_role?.trim().toLowerCase() || ''
    const role = isWicketkeeperBatter(sourceRole, name) ? 'Wicketkeeper-batter'
      : sourceRole.includes('all') ? 'All-rounder'
        : sourceRole.includes('bowl') ? 'Bowler'
          : 'Batter'
    return [{
      external_id: externalId,
      name,
      photo_search_name: row.photo_search_name?.trim() || name,
      photo_url: row.photo_file?.trim() || null,
      country: row.country?.trim() || '',
      age: null,
      batting_hand: row.batting_hand?.trim() || null,
      bowling_style: row.bowling_style?.trim() || null,
      role,
      speciality: specialityFor(row),
      auction_category: auctionCategoryFor(row.auction_category),
      base_price: Number(row.min_bid_inr) || 500_000,
      ...(bundledStats ? {
        stats: {
          T20: {
            matches: bundledStats.matches,
            batting: {
              runs: bundledStats.batting.runs,
              fours: bundledStats.batting.fours,
              sixes: bundledStats.batting.sixes,
              average: bundledStats.batting.average,
              fifties: bundledStats.batting.fifties,
              hundreds: bundledStats.batting.hundreds,
            },
            bowling: {
              wickets: bundledStats.bowling.wickets,
              average: bundledStats.bowling.average,
              economy: bundledStats.bowling.economy,
              best: bundledStats.bowling.best,
            },
          },
        },
      } : {}),
    }]
  })
}

export async function loadBundledPlayerCountries(): Promise<string[]> {
  const response = await fetch('/data/cricket-players.csv')
  if (!response.ok) throw new Error(`Unable to load the bundled player countries (${response.status}).`)
  const rows = parseCsv(await response.text())
  return [...new Set(rows.map(row => row.country?.trim()).filter((country): country is string => Boolean(country)))]
    .sort((a, b) => a.localeCompare(b))
}
