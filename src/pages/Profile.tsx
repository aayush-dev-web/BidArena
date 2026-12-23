import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, CalendarDays, Camera, Check, Image, LockKeyhole, LogOut, Save, Shield, UserRound } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { updateProfile, uploadImage } from '../services/data'
import { validateUsername } from '../lib/utils'
import { supabase } from '../lib/supabase'
import { Avatar } from '../components/Layout'
import { AuctionAchievementBadges } from '../components/AuctionAchievementBadges'
import { Alert, Button, Input } from '../components/UI'
import './Profile.css'

export default function Profile() {
  const { user, profile, refreshProfile, signOut, teamIdentityAvailable } = useAuth()
  const [name, setName] = useState(profile?.full_name || '')
  const [username, setUsername] = useState(profile?.username || '')
  const [avatar, setAvatar] = useState(profile?.avatar_url || '')
  const [heroImage, setHeroImage] = useState(profile?.hero_image_url || '')
  const [teamName, setTeamName] = useState(profile?.team_name || '')
  const [teamProfile, setTeamProfile] = useState(profile?.team_profile_url || '')
  const [avatarFile, setAvatarFile] = useState<File | null>(null)
  const [heroImageFile, setHeroImageFile] = useState<File | null>(null)
  const [teamFile, setTeamFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordError, setPasswordError] = useState('')
  const [passwordSuccess, setPasswordSuccess] = useState('')

  useEffect(() => {
    setName(profile?.full_name || '')
    setUsername(profile?.username || '')
    setAvatar(profile?.avatar_url || '')
    setHeroImage(profile?.hero_image_url || '')
    setTeamName(profile?.team_name || '')
    setTeamProfile(profile?.team_profile_url || '')
  }, [profile])

  useEffect(() => {
    return () => {
      if (heroImage.startsWith('blob:')) URL.revokeObjectURL(heroImage)
    }
  }, [heroImage])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      if (!user) throw new Error('You must be signed in to edit your profile.')
      if (username && !validateUsername(username)) {
        throw new Error('Username must be 3-24 characters: letters, numbers, and underscores only.')
      }

      let avatarUrl = avatar || null
      let heroImageUrl = heroImage || null
      let teamProfileUrl = teamProfile || null
      if (avatarFile) avatarUrl = await uploadImage('avatars', user.id, avatarFile)
      if (heroImageFile) heroImageUrl = await uploadImage('avatars', user.id, heroImageFile)
      if (teamFile) teamProfileUrl = await uploadImage('team-logos', user.id, teamFile)

      await updateProfile(user.id, {
        full_name: name.trim(),
        username: username.trim().toLowerCase() || null,
        avatar_url: avatarUrl,
        hero_image_url: heroImageUrl,
        ...(teamIdentityAvailable ? { team_name: teamName.trim(), team_profile_url: teamProfileUrl } : {}),
      })
      await refreshProfile()
      setAvatarFile(null)
      setHeroImageFile(null)
      setTeamFile(null)
      setSuccess(teamIdentityAvailable ? 'Your profile and team identity have been saved.' : 'Your player profile has been saved.')
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Unable to update your profile.'
      setError(message.includes('profiles_username') || (message.includes('username') && message.includes('duplicate'))
        ? 'That username is already taken. Try another one.'
        : message)
    } finally {
      setBusy(false)
    }
  }

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setPasswordError('')
    setPasswordSuccess('')
    if (!supabase) {
      setPasswordError('Password changes are unavailable because Supabase is not configured.')
      return
    }
    if (newPassword.length < 8) {
      setPasswordError('Your new password must be at least 8 characters long.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The passwords do not match.')
      return
    }

    setPasswordBusy(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error
      setNewPassword('')
      setConfirmPassword('')
      setPasswordSuccess('Your password has been changed.')
    } catch (e) {
      setPasswordError(e instanceof Error ? e.message : 'Unable to change your password.')
    } finally {
      setPasswordBusy(false)
    }
  }

  return (
    <div className="narrow-page profile-page">
      <Link className="back-link" to="/dashboard"><ArrowLeft size={15} /> Back to home</Link>
      <div className="page-heading">
        <span className="eyebrow">YOUR ACCOUNT</span>
        <h1>Profile <span>&amp; account.</span></h1>
        <p>View and manage your account details and reusable team identity.</p>
      </div>

      <form className="profile-form" onSubmit={submit}>
        <section className="panel profile-panel">
          <div className="profile-section-heading">
            <UserRound size={18} />
            <div><h2>Player profile</h2><p>Your details and profile picture.</p></div>
          </div>
          <div className="profile-hero">
            <div className="profile-avatar-wrap">
              <Avatar name={name || 'Player'} url={avatar} size="large" />
              <label className="avatar-upload" title="Change profile picture">
                <Camera size={15} />
                <input type="file" accept="image/*" aria-label="Upload profile picture" onChange={event => {
                  const file = event.target.files?.[0] || null
                  setAvatarFile(file)
                  if (file) setAvatar(URL.createObjectURL(file))
                }} />
              </label>
            </div>
            <div className="profile-identity-copy"><h2>{name || 'Your name'}</h2><p>{user?.email}</p></div>
            <section className="profile-achievements" aria-label="Auction achievements">
              <strong>Achievement badges</strong>
              <AuctionAchievementBadges showEmpty />
            </section>
          </div>
          <div className="dashboard-hero-photo-settings">
            <div className="dashboard-hero-photo-preview">
              {heroImage
                ? <img src={heroImage} alt="Dashboard hero photo preview" />
                : <Image size={24} aria-hidden="true" />}
            </div>
            <div className="dashboard-hero-photo-controls">
              <strong>Dashboard hero photo</strong>
              <p>This photo appears behind your greeting on the home dashboard.</p>
              <label className="button button-secondary button-small">
                <Camera size={14} />Choose photo
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" aria-label="Choose dashboard hero photo" onChange={event => {
                  const file = event.target.files?.[0] || null
                  event.target.value = ''
                  if (!file) return
                  setHeroImageFile(file)
                  setHeroImage(URL.createObjectURL(file))
                }} />
              </label>
              {heroImage && <Button type="button" className="button-small" variant="quiet" onClick={() => {
                setHeroImageFile(null)
                setHeroImage('')
              }}>Remove photo</Button>}
              <small>JPG, PNG, WebP or GIF · max 5 MB.</small>
            </div>
          </div>
          <div className="form-stack">
            <Input label="Full name" value={name} onChange={event => setName(event.target.value)} required maxLength={80} placeholder="Your full name" />
            <Input label="Username" value={username} onChange={event => setUsername(event.target.value.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24))} minLength={3} maxLength={24} placeholder="your_username" hint="3-24 characters. Letters, numbers and underscores only; must be unique." />
            <div className="readonly-field"><span><UserRound size={15} /> Email address</span><strong>{user?.email || '—'}</strong></div>
            <div className="readonly-field"><span><CalendarDays size={15} /> Member since</span><strong>{user?.created_at ? new Date(user.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '—'}</strong></div>
          </div>
        </section>

        {teamIdentityAvailable
          ? <section className="panel profile-panel team-identity-panel">
          <div className="profile-section-heading">
            <Shield size={18} />
            <div><h2>Reusable team identity</h2><p>Pre-fills your team name and badge when you create a team in an auction.</p></div>
          </div>
          <div className="team-identity-editor">
            <div className="team-profile-preview">
              {teamProfile
                ? <img src={teamProfile} alt="Team badge preview" />
                : <Shield size={28} />}
              <label className="team-profile-upload" title="Upload team badge">
                <Camera size={14} />
                <input type="file" accept="image/*" aria-label="Upload team badge" onChange={event => {
                  const file = event.target.files?.[0] || null
                  setTeamFile(file)
                  if (file) setTeamProfile(URL.createObjectURL(file))
                }} />
              </label>
            </div>
            <div className="team-identity-fields">
              <Input label="Team name" value={teamName} onChange={event => setTeamName(event.target.value)} maxLength={50} placeholder="e.g. Coastal Strikers" hint="Optional. You can still choose a different name for each auction." />
              <span className="field-hint">Team badge: PNG, JPG or WebP, up to 5 MB.</span>
            </div>
          </div>
          </section>
          : <Alert tone="info">Run the <code>202612060002_profile_team_identity.sql</code> migration in Supabase to enable your reusable team name and badge.</Alert>}

        {error && <Alert>{error}</Alert>}
        {success && <Alert tone="success"><Check size={15} />{success}</Alert>}
        <Button type="submit" loading={busy} className="button-full"><Save size={16} /> Save changes</Button>
      </form>

      <section className="panel profile-panel password-change-panel">
        <div className="profile-section-heading">
          <LockKeyhole size={18} />
          <div><h2>Change password</h2><p>Choose a new password for your account.</p></div>
        </div>
        <form className="password-change-form" onSubmit={changePassword}>
          <Input
            label="New password"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={event => setNewPassword(event.target.value)}
            minLength={8}
            required
            placeholder="At least 8 characters"
          />
          <Input
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={event => setConfirmPassword(event.target.value)}
            minLength={8}
            required
            placeholder="Re-enter your new password"
          />
          {passwordError && <Alert>{passwordError}</Alert>}
          {passwordSuccess && <Alert tone="success"><Check size={15} />{passwordSuccess}</Alert>}
          <Button type="submit" loading={passwordBusy}><LockKeyhole size={15} /> Change password</Button>
        </form>
      </section>

      <Button variant="quiet" className="signout-button" onClick={async () => {
        try {
          await signOut()
        } catch (e) {
          setError(e instanceof Error ? e.message : 'Unable to sign out.')
        }
      }}><LogOut size={16} /> Sign out of BidArena</Button>
    </div>
  )
}
