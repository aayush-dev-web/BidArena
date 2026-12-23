import type { MatchFormat } from './index'

export type XISettings = {
  room_id: string
  deadline: string | null
  minimum_players: number
  maximum_players: number
  role_requirements: {
    min_batters?: number
    min_bowling_options?: number
    min_wicketkeepers?: number
    max_overseas_players?: number | null
    home_country?: string | null
    allow_captain_wicketkeeper?: boolean
    allow_vice_captain_wicketkeeper?: boolean
  }
  allow_post_submission_changes: boolean
  status: 'open' | 'closed'
  updated_at: string
}

export type XIPlayer = {
  player_id: string
  name: string
  country: string | null
  role: string
  speciality: string | null
  photo_url: string | null
  purchase_price: number
  format_stats: {
    matches: number | null
    runs: number | null
    wickets: number | null
    batting_average: number | null
    strike_rate: number | null
    bowling_average: number | null
    economy_rate: number | null
  } | null
}

export type XISelection = {
  player_id: string
  batting_position: number
  is_captain: boolean
  is_vice_captain: boolean
  is_wicketkeeper: boolean
  player: XIPlayer | null
}

export type XISubmission = {
  id: string
  room_id: string
  team_id: string
  submitted_by: string
  status: 'draft' | 'submitted'
  submitted_at: string | null
  updated_at: string
  team?: { id: string; team_name: string; logo_url: string | null; owner_id: string }
}

export type RoomSubmittedLineup = {
  team_id: string
  team_name: string
  team_logo_url: string | null
  owner_name: string
  players: Array<XISelection & { player: XISelection['player'] }>
}

export type PublicSubmittedXI = {
  room_id: string
  room_name: string
  match_format: MatchFormat
  team_id: string
  team_name: string
  team_logo_url: string | null
  owner_id: string
  owner_name: string
  owner_avatar_url: string | null
  submitted_at: string | null
  players: Array<{
    player_id: string
    name: string
    photo_url: string | null
    country: string | null
    role: string
    speciality: string | null
    batting_position: number
    is_captain: boolean
    is_vice_captain: boolean
    is_wicketkeeper: boolean
  }>
}

export type TeamAnalysis = {
  id: string
  room_id: string
  team_id: string
  match_format: MatchFormat
  overall_score: number
  batting_score: number
  bowling_score: number
  all_rounder_score: number
  balance_score: number
  analysis_data: {
    categories?: Record<string, {
      score: number
      explanation: string
      strengths: string[]
      weaknesses: string[]
      contributors: Array<{ name: string; score: number }>
      dataQuality: 'good' | 'limited' | 'insufficient'
    }>
    methodology?: { scoring_version?: string; statistics_format?: string; missing_statistics?: string; sample_adjustment?: string }
    data_quality?: { players_without_format_stats?: string[] }
    squad?: Array<{
      name: string
      format_statistics: {
        data_source: string | null
        source_url: string | null
      } | null
    }>
    narrative?: { judgment?: string; overview?: string; strengths?: string[]; weaknesses?: string[]; balance?: string; suggestions?: string[]; player_contributions?: string[] }
    ai_status?: 'generated' | 'not_configured' | 'failed'
    ai_error?: string | null
    selected_players?: number
    squad_players?: number
  }
  scoring_version: string
  updated_at: string
  team?: { id: string; team_name: string; logo_url: string | null; owner?: { full_name: string } | null }
}

export type RoomTeamJudgment = {
  room_id: string
  match_format: MatchFormat
  winner_team_id: string | null
  judgment_data: {
    winner_team_id: string
    winner_team_name: string
    judgment: string
    ranking: Array<{ team_id: string; team_name: string; rank: number; reason: string }>
    match_format: MatchFormat
    team_count: number
    judged_at: string
  }
  updated_at: string
}

export type PlayingXIData = {
  room: { id: string; room_name: string; host_id: string; match_format: MatchFormat; status: string; max_squad_size: number; trading_enabled: boolean }
  playingXIUnlocked: boolean
  teams: Array<{ id: string; room_id: string; owner_id: string; team_name: string; logo_url: string | null; owner?: { full_name: string } | null }>
  authorizedTeamIds: string[]
  selectedTeam: { id: string; room_id: string; owner_id: string; team_name: string; logo_url: string | null; owner?: { full_name: string } | null } | null
  settings: XISettings | null
  purchases: XIPlayer[]
  submission: XISubmission | null
  lineup: XISelection[]
  submissions: XISubmission[]
  roomLineups: RoomSubmittedLineup[]
  analysis: TeamAnalysis | null
  roomAnalyses: TeamAnalysis[]
  roomJudgment: RoomTeamJudgment | null
  readyForSelection: boolean
}
