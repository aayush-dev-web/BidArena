import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, DoorOpen, Hash, Info, Plus, UsersRound } from 'lucide-react'
import { createRoom, findRoomByCode, joinRoom } from '../services/data'
import type { MatchFormat, RoomPreview } from '../types'
import { Alert, Button, Input, Select } from '../components/UI'
import { Avatar } from '../components/Layout'

export function CreateRoom() {
  const nav = useNavigate()
  const [values, setValues] = useState({
    room_name: '',
    match_format: 'T20' as MatchFormat,
    max_teams: 8,
    team_purse: 100_000_000,
    min_squad_size: 11,
    max_squad_size: 18,
    countdown_seconds: 15,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const set = (key: keyof typeof values, value: string | number) => {
    setValues(current => ({ ...current, [key]: value }))
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (values.min_squad_size > values.max_squad_size) {
        throw new Error('Maximum squad size must be at least the minimum squad size.')
      }

      const id = await createRoom({
        ...values,
        room_name: values.room_name.trim(),
        min_base_price: 2_000_000,
        bid_increment: 5_000_000,
      })
      nav(`/rooms/${id}`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to create the room.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="narrow-page">
      <Link className="back-link" to="/dashboard"><ArrowLeft size={15} /> Back to dashboard</Link>
      <div className="page-heading">
        <span className="eyebrow">SET THE RULES</span>
        <h1>Create an <span>auction room.</span></h1>
        <p>Your private cricket arena. Configure the format and squad rules before inviting your crew.</p>
      </div>
      <form className="panel form-panel" onSubmit={submit}>
        <div className="form-section-title">
          <span className="step-number">01</span>
          <div><strong>Room details</strong><small>Give your room a name and a format.</small></div>
        </div>
        <Input
          label="Auction room name"
          placeholder="e.g. Sunday League Draft"
          value={values.room_name}
          onChange={event => set('room_name', event.target.value)}
          required
          maxLength={60}
        />
        <Select
          label="Match format"
          value={values.match_format}
          onChange={event => set('match_format', event.target.value as MatchFormat)}
        >
          <option value="T20">T20 - Twenty20</option>
          <option value="ODI">ODI - One Day International</option>
          <option value="Test">Test cricket</option>
        </Select>

        <div className="form-section-title form-section-spaced">
          <span className="step-number">02</span>
          <div><strong>Squad &amp; purse</strong><small>Choose the team capacity and budget.</small></div>
        </div>
        <div className="field-grid">
          <Input
            label="Maximum teams"
            type="number"
            min="2"
            max="32"
            value={values.max_teams}
            onChange={event => set('max_teams', Number(event.target.value))}
            required
          />
          <Input
            label="Team purse (INR)"
            type="number"
            min="1"
            value={values.team_purse}
            onChange={event => set('team_purse', Number(event.target.value))}
            required
          />
        </div>
        <div className="field-grid">
          <Input
            label="Minimum squad size"
            type="number"
            min="1"
            value={values.min_squad_size}
            onChange={event => set('min_squad_size', Number(event.target.value))}
            required
          />
          <Input
            label="Maximum squad size"
            type="number"
            min="1"
            max="50"
            value={values.max_squad_size}
            onChange={event => set('max_squad_size', Number(event.target.value))}
            required
          />
        </div>

        <div className="form-section-title form-section-spaced">
          <span className="step-number">03</span>
          <div><strong>Auction settings</strong><small>Set the countdown for your live auction.</small></div>
        </div>
        <Input
          label="Auction countdown (seconds)"
          type="number"
          min="3"
          max="30"
          value={values.countdown_seconds}
          onChange={event => set('countdown_seconds', Number(event.target.value))}
          required
          hint="The host starts this countdown for each player during the live auction."
        />
        <div className="info-note">
          <Info size={16} />
          <span>Your room will be created as <strong>Waiting</strong>. The room code is generated securely when you create it.</span>
        </div>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} className="button-full">
          <Plus size={17} /> Create room <ArrowRight size={17} />
        </Button>
      </form>
    </div>
  )
}

export function JoinRoom() {
  const nav = useNavigate()
  const [code, setCode] = useState('')
  const [room, setRoom] = useState<RoomPreview | null>(null)
  const [count, setCount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [joining, setJoining] = useState(false)
  const [error, setError] = useState('')

  const lookup = async (event: FormEvent) => {
    event.preventDefault()
    setError('')
    setRoom(null)
    setBusy(true)
    try {
      const foundRoom = await findRoomByCode(code)
      setRoom(foundRoom)
      setCount(foundRoom.participant_count)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to find that room.')
    } finally {
      setBusy(false)
    }
  }

  const join = async () => {
    if (!room) return
    setJoining(true)
    setError('')
    try {
      nav(`/rooms/${await joinRoom(room.room_code)}`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to join the room.')
    } finally {
      setJoining(false)
    }
  }

  return (
    <div className="narrow-page">
      <Link className="back-link" to="/dashboard"><ArrowLeft size={15} /> Back to dashboard</Link>
      <div className="page-heading">
        <span className="eyebrow">YOUR FRIENDS ARE IN</span>
        <h1>Join an <span>auction room.</span></h1>
        <p>Enter the invite code shared by the room host.</p>
      </div>
      <form className="panel join-panel" onSubmit={lookup}>
        <span className="join-icon"><DoorOpen size={22} /></span>
        <Input
          label="Room code"
          value={code}
          onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
          required
          minLength={8}
          maxLength={8}
          placeholder="e.g. 7KQ2M8PX"
          autoCapitalize="characters"
        />
        <p className="field-hint">Room codes are 8 characters long.</p>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} className="button-full"><Hash size={16} /> Find room</Button>
        {room && (
          <div className="room-preview">
            <div className="preview-head">
              <div><span className="eyebrow">ROOM FOUND</span><h3>{room.room_name}</h3></div>
              <span className={`status-pill status-${room.status}`}>
                <i />{room.status === 'waiting' ? 'Waiting' : room.status === 'live' ? 'Live' : 'Completed'}
              </span>
            </div>
            <div className="preview-host">
              <Avatar name={room.host?.full_name || 'Host'} url={room.host?.avatar_url} />
              <span><small>HOSTED BY</small><strong>{room.host?.full_name || 'Room host'}</strong></span>
            </div>
            <div className="preview-stats">
              <span><small>FORMAT</small><strong>{room.match_format}</strong></span>
              <span><small>PARTICIPANTS</small><strong>{count} / {room.max_teams}</strong></span>
              <span><small>ROOM CODE</small><strong>{room.room_code}</strong></span>
            </div>
            {count >= room.max_teams
              ? <Alert>This room has reached its team capacity.</Alert>
              : room.status !== 'waiting'
                ? <Alert>This room is no longer accepting participants.</Alert>
                : <Button type="button" className="button-full" loading={joining} onClick={join}>
                    <UsersRound size={17} /> Join this room <ArrowRight size={17} />
                  </Button>}
          </div>
        )}
      </form>
    </div>
  )
}
