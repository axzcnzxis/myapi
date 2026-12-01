export const IP_GUARD_KINDS = ['whitelist', 'blacklist'] as const
export type IPGuardKind = (typeof IP_GUARD_KINDS)[number]

export type IPGuardSource = 'manual' | 'auto'

export interface IPGuardRule {
  id: number
  kind: IPGuardKind
  cidr: string
  source: IPGuardSource
  reason: string
  created_by: number
  created_at: number
  updated_at: number
  // Unix seconds. 0 means permanent.
  expires_at: number
  hit_count: number
  last_hit_at: number
}

export interface IPGuardSettings {
  enabled: boolean
  mode: 'blackhole' | 'close'
  hold_seconds: number
  max_concurrent_blocks: number
  auto_ban_enabled: boolean
  max_failed_attempts: number
  failure_window_seconds: number
  auto_ban_seconds: number
}

export interface IPGuardStats {
  whitelist: number
  blacklist_manual: number
  blacklist_auto: number
  active_bans: number
  active_blocks: number
}

export interface IPGuardSelf {
  client_ip: string
  enabled: boolean
  loopback: boolean
  whitelisted: boolean
  blacklisted: boolean
  whitelist_rule_id?: number
  blacklist_rule_id?: number
}

export interface IPGuardRuleForm {
  kind: IPGuardKind
  cidr: string
  reason: string
  expires_at: number
  force?: boolean
}

export interface IPGuardRulesQuery {
  kind?: IPGuardKind | ''
  keyword?: string
  page?: number
  page_size?: number
}

export interface ApiResponse<T = unknown> {
  success: boolean
  message?: string
  data?: T
}

export interface IPGuardRulesPage {
  items: IPGuardRule[]
  total: number
  page: number
  page_size: number
}
