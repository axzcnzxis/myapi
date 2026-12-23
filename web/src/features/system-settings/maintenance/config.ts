/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
export type HeaderNavAccessConfig = {
  enabled: boolean
  requireAuth: boolean
}

export type HeaderNavModulesConfig = {
  home: boolean
  console: boolean
  pricing: HeaderNavAccessConfig
  rankings: HeaderNavAccessConfig
  docs: boolean
  about: boolean
  [key: string]: boolean | HeaderNavAccessConfig
}

export const PLAYGROUND_MENU_ITEM_IDS = [
  'uploadFile',
  'uploadPhoto',
  'takeScreenshot',
  'takePhoto',
  'search',
  'parameters',
  'clearChat',
  'modelSelector',
] as const

export type PlaygroundMenuItemId = (typeof PLAYGROUND_MENU_ITEM_IDS)[number]

export type PlaygroundAttachmentMenuItemId =
  | 'uploadFile'
  | 'uploadPhoto'
  | 'takeScreenshot'
  | 'takePhoto'

export type PlaygroundMenuItemConfig = {
  enabled: boolean
  order: number
  label: string
  description: string
  accept: string[]
  maxSizeMB: number
  maxFiles: number
}

export type PlaygroundMenuConfig = {
  items: Record<PlaygroundMenuItemId, PlaygroundMenuItemConfig>
}

export type SidebarSectionConfig = {
  enabled: boolean
  playgroundMenu?: PlaygroundMenuConfig
  [key: string]: boolean | PlaygroundMenuConfig | undefined
}

export type SidebarModulesAdminConfig = Record<string, SidebarSectionConfig>

export const PLAYGROUND_ALLOWED_MIMES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
] as const

export const PLAYGROUND_DEFAULT_MAX_SIZE_MB = 20
export const PLAYGROUND_DEFAULT_MAX_FILES = 4

const createAttachmentMenuItem = (
  order: number,
  accept: string[],
  maxFiles: number
): PlaygroundMenuItemConfig => ({
  enabled: true,
  order,
  label: '',
  description: '',
  accept,
  maxSizeMB: PLAYGROUND_DEFAULT_MAX_SIZE_MB,
  maxFiles,
})

const createToggleMenuItem = (order: number): PlaygroundMenuItemConfig => ({
  enabled: true,
  order,
  label: '',
  description: '',
  accept: [],
  maxSizeMB: 0,
  maxFiles: 0,
})

export const PLAYGROUND_MENU_DEFAULT: PlaygroundMenuConfig = {
  items: {
    uploadFile: createAttachmentMenuItem(1, [...PLAYGROUND_ALLOWED_MIMES], 4),
    uploadPhoto: createAttachmentMenuItem(
      2,
      ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
      4
    ),
    takeScreenshot: createAttachmentMenuItem(3, ['image/png'], 4),
    takePhoto: createAttachmentMenuItem(
      4,
      ['image/png', 'image/jpeg', 'image/webp'],
      1
    ),
    search: createToggleMenuItem(5),
    parameters: createToggleMenuItem(6),
    clearChat: createToggleMenuItem(7),
    modelSelector: createToggleMenuItem(8),
  },
}

export const HEADER_NAV_DEFAULT: HeaderNavModulesConfig = {
  home: true,
  console: true,
  pricing: {
    enabled: true,
    requireAuth: false,
  },
  rankings: {
    enabled: true,
    requireAuth: false,
  },
  docs: true,
  about: true,
}

export const SIDEBAR_MODULES_DEFAULT: SidebarModulesAdminConfig = {
  chat: {
    enabled: true,
    playground: true,
    chat: true,
    playgroundMenu: PLAYGROUND_MENU_DEFAULT,
  },
  console: {
    enabled: true,
    detail: true,
    token: true,
    log: true,
    audit: true,
    midjourney: true,
    task: true,
  },
  personal: {
    enabled: true,
    topup: true,
    personal: true,
    security: true,
  },
  admin: {
    enabled: true,
    channel: true,
    models: true,
    redemption: true,
    user: true,
    setting: true,
    subscription: true,
  },
}

const toBoolean = (value: unknown, fallback: boolean): boolean => {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value === 1
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === 'true' || normalized === '1') return true
    if (normalized === 'false' || normalized === '0') return false
  }
  return fallback
}

const cloneHeaderNavDefault = (): HeaderNavModulesConfig => ({
  ...HEADER_NAV_DEFAULT,
  pricing: { ...HEADER_NAV_DEFAULT.pricing },
  rankings: { ...HEADER_NAV_DEFAULT.rankings },
})

const parseAccessModule = (
  raw: unknown,
  fallback: HeaderNavAccessConfig
): HeaderNavAccessConfig => {
  if (
    typeof raw === 'boolean' ||
    typeof raw === 'string' ||
    typeof raw === 'number'
  ) {
    return {
      enabled: toBoolean(raw, fallback.enabled),
      requireAuth: fallback.requireAuth,
    }
  }
  if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>
    return {
      enabled: toBoolean(record.enabled, fallback.enabled),
      requireAuth: toBoolean(record.requireAuth, fallback.requireAuth),
    }
  }
  return { ...fallback }
}

const allowedMimeSet = new Set<string>(PLAYGROUND_ALLOWED_MIMES)

const toInt = (value: unknown, fallback: number): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.trunc(value)
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return Math.trunc(parsed)
  }
  return fallback
}

const clampInt = (
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number => Math.min(max, Math.max(min, toInt(value, fallback)))

export const clonePlaygroundMenuConfig = (
  config: PlaygroundMenuConfig = PLAYGROUND_MENU_DEFAULT
): PlaygroundMenuConfig => {
  const items = {} as Record<PlaygroundMenuItemId, PlaygroundMenuItemConfig>
  PLAYGROUND_MENU_ITEM_IDS.forEach((id) => {
    const item = config.items?.[id] ?? PLAYGROUND_MENU_DEFAULT.items[id]
    items[id] = { ...item, accept: [...item.accept] }
  })
  return { items }
}

const parsePlaygroundMenuItem = (
  raw: Record<string, unknown>,
  fallback: PlaygroundMenuItemConfig
): PlaygroundMenuItemConfig => {
  const enabled = toBoolean(raw.enabled, fallback.enabled)
  const order = Math.max(0, toInt(raw.order, fallback.order))
  const label =
    typeof raw.label === 'string' ? raw.label.trim() : fallback.label
  const description =
    typeof raw.description === 'string'
      ? raw.description.trim()
      : fallback.description

  if (fallback.accept.length === 0) {
    return {
      enabled,
      order,
      label,
      description,
      accept: [],
      maxSizeMB: 0,
      maxFiles: 0,
    }
  }

  let accept = fallback.accept
  if (Array.isArray(raw.accept)) {
    const parsedAccept: string[] = []
    raw.accept.forEach((entry) => {
      if (typeof entry !== 'string') return
      const mime = entry.trim().toLowerCase()
      if (allowedMimeSet.has(mime) && !parsedAccept.includes(mime)) {
        parsedAccept.push(mime)
      }
    })
    if (parsedAccept.length > 0) accept = parsedAccept
  }

  return {
    enabled,
    order,
    label,
    description,
    accept: [...accept],
    maxSizeMB: clampInt(raw.maxSizeMB, fallback.maxSizeMB, 1, 100),
    maxFiles: clampInt(raw.maxFiles, fallback.maxFiles, 1, 10),
  }
}

export function parsePlaygroundMenuConfig(raw: unknown): PlaygroundMenuConfig {
  const base = clonePlaygroundMenuConfig()
  if (!raw || typeof raw !== 'object') return base
  const itemsRaw = (raw as Record<string, unknown>).items
  if (!itemsRaw || typeof itemsRaw !== 'object') return base

  const itemsRecord = itemsRaw as Record<string, unknown>
  PLAYGROUND_MENU_ITEM_IDS.forEach((id) => {
    const itemRaw = itemsRecord[id]
    if (!itemRaw || typeof itemRaw !== 'object') return
    base.items[id] = parsePlaygroundMenuItem(
      itemRaw as Record<string, unknown>,
      PLAYGROUND_MENU_DEFAULT.items[id]
    )
  })
  return base
}

const cloneSidebarSection = (
  section: SidebarSectionConfig
): SidebarSectionConfig => {
  const cloned: SidebarSectionConfig = { ...section }
  if (section.playgroundMenu) {
    cloned.playgroundMenu = clonePlaygroundMenuConfig(section.playgroundMenu)
  }
  return cloned
}

export const cloneSidebarModulesDefault = (): SidebarModulesAdminConfig =>
  Object.entries(SIDEBAR_MODULES_DEFAULT).reduce<SidebarModulesAdminConfig>(
    (acc, [section, config]) => {
      acc[section] = cloneSidebarSection(config)
      return acc
    },
    {}
  )

export function parseHeaderNavModules(
  value: string | null | undefined
): HeaderNavModulesConfig {
  const base = cloneHeaderNavDefault()
  if (!value) {
    return base
  }
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>
    const result: HeaderNavModulesConfig = {
      ...base,
      pricing: { ...base.pricing },
      rankings: { ...base.rankings },
    }

    Object.entries(parsed).forEach(([key, raw]) => {
      if (key === 'pricing') {
        result.pricing = parseAccessModule(raw, base.pricing)
        return
      }
      if (key === 'rankings') {
        result.rankings = parseAccessModule(raw, base.rankings)
        return
      }

      if (typeof raw === 'boolean') {
        result[key] = raw
        return
      }
      if (typeof raw === 'string' || typeof raw === 'number') {
        result[key] = toBoolean(raw, Boolean(base[key]))
        return
      }
    })

    return result
  } catch {
    return base
  }
}

export function serializeHeaderNavModules(
  config: HeaderNavModulesConfig
): string {
  return JSON.stringify(config)
}

export function parseSidebarModulesAdmin(
  value: string | null | undefined
): SidebarModulesAdminConfig {
  const defaults = cloneSidebarModulesDefault()
  // If empty string, null, or undefined, use default config
  if (!value || value.trim() === '') return defaults

  try {
    const parsed = JSON.parse(value) as Record<string, unknown>
    const result: SidebarModulesAdminConfig = {}

    Object.entries(parsed).forEach(([sectionKey, raw]) => {
      if (!raw || typeof raw !== 'object') return

      const rawSection = raw as Record<string, unknown>
      const defaultSection = defaults[sectionKey] ?? { enabled: true }
      const sectionConfig: SidebarSectionConfig = {
        enabled: toBoolean(rawSection.enabled, defaultSection.enabled ?? true),
      }

      Object.entries(rawSection).forEach(([moduleKey, moduleValue]) => {
        if (moduleKey === 'enabled') return
        if (moduleKey === 'playgroundMenu') {
          sectionConfig.playgroundMenu = parsePlaygroundMenuConfig(moduleValue)
          return
        }
        const fallbackValue = defaultSection[moduleKey]
        sectionConfig[moduleKey] = toBoolean(
          moduleValue,
          typeof fallbackValue === 'boolean' ? fallbackValue : true
        )
      })

      result[sectionKey] = sectionConfig
    })

    // Merge defaults to ensure expected sections exist
    Object.entries(defaults).forEach(([sectionKey, config]) => {
      if (!result[sectionKey]) {
        result[sectionKey] = cloneSidebarSection(config)
        return
      }

      Object.entries(config).forEach(([moduleKey, moduleValue]) => {
        if (moduleKey === 'playgroundMenu') {
          if (!result[sectionKey].playgroundMenu && moduleValue) {
            result[sectionKey].playgroundMenu = clonePlaygroundMenuConfig(
              moduleValue as PlaygroundMenuConfig
            )
          }
          return
        }
        if (!(moduleKey in result[sectionKey])) {
          result[sectionKey][moduleKey] = moduleValue
        }
      })
    })

    return result
  } catch {
    return defaults
  }
}

export function serializeSidebarModulesAdmin(
  config: SidebarModulesAdminConfig
): string {
  return JSON.stringify(config)
}
