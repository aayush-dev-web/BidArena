import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowDown, ArrowLeft, ArrowUp, Download, Plus, Search, Shield, Trash2 } from 'lucide-react'
import { Alert, Button, Select } from '../components/UI'
import { PageLoading } from '../components/Layout'
import { useAuth } from '../context/AuthContext'
import { formatAuctionCurrency, readableError } from '../lib/utils'
import { addPlayerToAuction, getAuctionSnapshot, getPopularAuctionPlayers, importPlayerCatalog, removePlayerFromAuction, reorderAuctionPlayer, searchAuctionCatalog, type PopularAuctionPlayer } from '../services/auction'
import { loadBundledPlayerCatalog, loadBundledPlayerCountries } from '../services/playerCatalog'
import { getLocalPlayerPhoto } from '../services/playerPhotos'
import { getRoomDetails } from '../services/data'
import type { AuctionPlayer, PlayerCatalogEntry } from '../types/auction'
import type { AuctionRoom } from '../types'
import './Auction.css'

const specialities = ['Opener', 'Middle-order batter', 'Finisher', 'Spin bowler', 'Fast bowler', 'Medium-fast bowler', 'Wicketkeeper', 'Batting all-rounder', 'Bowling all-rounder']
const playerGrades = ['A+', 'A', 'B', 'C'] as const

export default function AuctionSetup() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const [room, setRoom] = useState<AuctionRoom | null>(null)
  const [pool, setPool] = useState<AuctionPlayer[]>([])
  const [catalog, setCatalog] = useState<PlayerCatalogEntry[]>([])
  const [recommendedPlayers, setRecommendedPlayers] = useState<PopularAuctionPlayer[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recommendationError, setRecommendationError] = useState('')
  const [search, setSearch] = useState('')
  const [country, setCountry] = useState('')
  const [speciality, setSpeciality] = useState('')
  const [grade, setGrade] = useState('')
  const [countries, setCountries] = useState<string[]>([])
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const roomData = await getRoomDetails(id)
      const auction = await getAuctionSnapshot(id)
      setRoom(roomData.room)
      setPool(auction.lots)
      if (roomData.room.host_id === user?.id) {
        try {
          setRecommendedPlayers(await getPopularAuctionPlayers(8))
          setRecommendationError('')
        } catch (reason) {
          setRecommendedPlayers([])
          setRecommendationError(`Popular player recommendations are unavailable: ${readableError(reason)}`)
        }
      } else {
        setRecommendedPlayers([])
        setRecommendationError('')
      }
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setLoading(false)
    }
  }, [id, user])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    let active = true
    void loadBundledPlayerCountries()
      .then(items => { if (active) setCountries(items) })
      .catch(reason => { if (active) setError(readableError(reason)) })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (!room || room.status !== 'waiting') return
    const timer = window.setTimeout(() => {
      void searchAuctionCatalog(id, search, country, speciality, grade).then(setCatalog).catch(reason => setError(readableError(reason)))
    }, 250)
    return () => window.clearTimeout(timer)
  }, [id, room, search, country, speciality, grade])

  const isHost = room?.host_id === user?.id
  const queued = pool.filter(player => player.status === 'queued')
  const countryOptions = [...new Set([
    ...countries,
    ...catalog.map(player => player.country?.trim() ?? ''),
    ...pool.map(player => player.player.country?.trim() ?? ''),
    ...recommendedPlayers.map(player => player.country?.trim() ?? ''),
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const importBundled = async () => {
    setBusy(true)
    setError('')
    try {
      const rows = await loadBundledPlayerCatalog()
      setImportProgress({ done: 0, total: rows.length })
      await importPlayerCatalog(id, rows, (done, total) => setImportProgress({ done, total }))
      await searchAuctionCatalog(id, search, country, speciality, grade).then(setCatalog)
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
      setImportProgress(null)
    }
  }

  const addPlayer = async (player: PlayerCatalogEntry) => {
    setBusy(true)
    setError('')
    try {
      await addPlayerToAuction(id, player.id, player.base_price)
      await load()
      await searchAuctionCatalog(id, search, country, speciality, grade).then(setCatalog)
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
    }
  }

  const addRecommendedPlayer = async (player: PopularAuctionPlayer) => {
    setBusy(true)
    setError('')
    try {
      await addPlayerToAuction(id, player.player_id, player.base_price)
      await load()
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
    }
  }

  const removePlayer = async (player: AuctionPlayer) => {
    setBusy(true)
    setError('')
    try {
      await removePlayerFromAuction(id, player.id)
      await load()
      await searchAuctionCatalog(id, search, country, speciality, grade).then(setCatalog)
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
    }
  }

  const movePlayer = async (player: AuctionPlayer, newOrder: number) => {
    setBusy(true)
    setError('')
    try {
      await reorderAuctionPlayer(id, player.id, newOrder)
      await load()
    } catch (reason) {
      setError(readableError(reason))
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <PageLoading label="Loading the auction player pool..." />
  if (!room) return <div className="narrow-page"><Alert>{error || 'Room not found or you do not have access.'}</Alert></div>
  if (!isHost) return <section className="panel auction-message"><Alert>Only the room host can manage the auction player pool.</Alert><Link className="button button-secondary" to={`/rooms/${id}`}>Back to room</Link></section>

  return (
    <div className="page-stack auction-page">
      <Link className="back-link" to={`/rooms/${id}`}><ArrowLeft size={15} /> Back to room</Link>
      <header className="page-heading">
        <span className="eyebrow">AUCTION SETUP</span>
        <h1>Choose your <span>player pool.</span></h1>
        <p>Only players in this list can be auctioned. Imported Cricsheet totals are kept separate from ODI and Test statistics.</p>
      </header>
      {error && <Alert>{error}</Alert>}
      <section className="auction-setup-summary panel">
        <div><span className="eyebrow">FINAL PLAYER POOL</span><strong>{queued.length} players selected</strong><small>Room purse {formatAuctionCurrency(room.team_purse)} · {room.match_format} statistics</small></div>
        <Button variant="secondary" onClick={() => void importBundled()} loading={busy}><Download size={15} />{importProgress ? `Importing ${importProgress.done}/${importProgress.total}` : 'Import/refresh bundled catalog'}</Button>
      </section>
      <section className="panel auction-pool-panel">
        <div className="panel-heading"><div><span className="eyebrow">AUCTION ORDER</span><h2>Selected players <span className="count-badge">{queued.length}</span></h2></div></div>
        {queued.length === 0
          ? <div className="compact-empty"><strong>Your auction list is empty</strong><p>Import the bundled catalog, then select players below.</p></div>
          : <ol className="auction-player-list">
              {queued.map((player, index) => (
                <li className="auction-player-row" key={player.id}>
                  <span className="auction-order">{index + 1}</span>
                  <div className="auction-player-main"><strong>{player.player.name}</strong><small>{player.player.country || 'Country not set'} · {player.player.role}</small></div>
                  <strong className="auction-price">{formatAuctionCurrency(player.base_price)}</strong>
                  <div className="auction-row-actions">
                    <button className="icon-button" disabled={busy || index === 0} title="Move player up" aria-label={`Move ${player.player.name} up`} onClick={() => void movePlayer(player, index)}><ArrowUp size={15} /></button>
                    <button className="icon-button" disabled={busy || index === queued.length - 1} title="Move player down" aria-label={`Move ${player.player.name} down`} onClick={() => void movePlayer(player, index + 2)}><ArrowDown size={15} /></button>
                    <button className="icon-button danger-icon" disabled={busy} title="Remove player" aria-label={`Remove ${player.player.name}`} onClick={() => void removePlayer(player)}><Trash2 size={15} /></button>
                  </div>
                </li>
              ))}
            </ol>}
      </section>
      {(recommendedPlayers.length > 0 || recommendationError) && <section className="panel auction-recommendations">
        <div className="panel-heading"><div><span className="eyebrow">COMMUNITY PICKS</span><h2>Popular auction players</h2><p>Frequently selected in completed BidArena auctions.</p></div></div>
        {recommendationError && <Alert>{recommendationError}</Alert>}
        <div className="auction-recommendation-list">{recommendedPlayers.map(player => {
          const inPool = pool.some(lot => lot.player_id === player.player_id)
          const photo = player.photo_url || getLocalPlayerPhoto(player.name)
          return <article className="auction-recommendation-row" key={player.player_id}>
            <span className="auction-recommendation-photo">{photo ? <img src={photo} alt="" loading="lazy" /> : <Shield size={15} />}</span>
            <span className="auction-recommendation-info"><strong>{player.name}</strong><small>{player.country || 'Country not set'} · {player.role} · used in {player.auction_count} auctions · bought {player.sold_count} times</small></span>
            <Button className="button-small" variant={inPool ? 'secondary' : 'primary'} disabled={busy || inPool} onClick={() => void addRecommendedPlayer(player)}>
              <Plus size={14} />{inPool ? 'Added' : 'Add'}
            </Button>
          </article>
        })}</div>
      </section>}
      <section className="panel auction-catalog-panel">
        <div className="panel-heading"><div><span className="eyebrow">PLAYER CATALOG</span><h2>Find players</h2></div></div>
        <div className="auction-catalog-filters">
          <label className="auction-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search by full name" aria-label="Search players" /></label>
          <Select className="auction-grade-select" label="Grade" value={grade} onChange={event => setGrade(event.target.value)}><option value="">All grades</option>{playerGrades.map(item => <option key={item}>{item}</option>)}</Select>
          <Select className="auction-country-select" label="Country" value={country} onChange={event => setCountry(event.target.value)}>
            <option value="">All countries</option>
            {countryOptions.map(item => <option key={item} value={item}>{item}</option>)}
          </Select>
          <Select label="Speciality" value={speciality} onChange={event => setSpeciality(event.target.value)}><option value="">All specialities</option>{specialities.map(item => <option key={item}>{item}</option>)}</Select>
        </div>
        <div className="auction-catalog-list">
          {catalog.length === 0
            ? <div className="compact-empty"><strong>No matching players</strong><p>Import the bundled catalog first or adjust your filters.</p></div>
            : catalog.map(player => (
              <article className="auction-catalog-row" key={player.id}>
                <div className="auction-player-main"><strong>{player.name}</strong><small>{player.country || 'Country not set'} · {player.role}{player.speciality ? ` · ${player.speciality}` : ''}</small></div>
                <strong className="auction-price">{formatAuctionCurrency(player.base_price)}</strong>
                <div className="auction-catalog-actions">
                  <Button className="button-small" variant={player.inPool ? 'secondary' : 'primary'} disabled={busy || player.inPool} onClick={() => void addPlayer(player)}>
                    <Plus size={14} />{player.inPool ? 'Added' : 'Add'}
                  </Button>
                </div>
              </article>
            ))}
        </div>
      </section>
    </div>
  )
}
