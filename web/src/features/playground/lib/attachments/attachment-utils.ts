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
import type {
  PlaygroundMenuItemConfig,
  PlaygroundMenuConfig,
} from '@/features/system-settings/maintenance/config'

import { ATTACHMENT_RETENTION_MS } from '../../constants'
import type {
  ContentPart,
  MessageAttachment,
  PlaygroundAttachmentAction,
  PlaygroundAttachmentKind,
  PlaygroundFileUploadResult,
} from '../../types'

export const ATTACHMENT_ACTION_TO_KIND: Record<
  PlaygroundAttachmentAction,
  PlaygroundAttachmentKind
> = {
  'upload-file': 'uploadFile',
  'upload-photo': 'uploadPhoto',
  'take-screenshot': 'takeScreenshot',
  'take-photo': 'takePhoto',
}

export const ATTACHMENT_KINDS: PlaygroundAttachmentKind[] = [
  'uploadFile',
  'uploadPhoto',
  'takeScreenshot',
  'takePhoto',
]

export function isAttachmentKind(value: unknown): value is PlaygroundAttachmentKind {
  return (
    typeof value === 'string' &&
    (ATTACHMENT_KINDS as string[]).includes(value)
  )
}

export function getAttachmentKind(
  action: PlaygroundAttachmentAction
): PlaygroundAttachmentKind {
  return ATTACHMENT_ACTION_TO_KIND[action]
}

export function isImageAttachment(
  attachment: Pick<MessageAttachment, 'mime'>
): boolean {
  return attachment.mime.toLowerCase().startsWith('image/')
}

export function matchesAcceptMime(
  mime: string,
  accept: readonly string[]
): boolean {
  if (accept.length === 0) {
    return true
  }
  const normalized = mime.trim().toLowerCase()
  if (!normalized) {
    return false
  }
  return accept.some((pattern) => {
    const candidate = pattern.trim().toLowerCase()
    if (!candidate) {
      return false
    }
    if (candidate === '*/*') {
      return true
    }
    if (candidate.endsWith('/*')) {
      return normalized.startsWith(candidate.slice(0, -1))
    }
    return normalized === candidate
  })
}

export function getAcceptAttribute(
  item: Pick<PlaygroundMenuItemConfig, 'accept'>
): string {
  return item.accept.join(',')
}

export function validateAttachmentFile(
  file: Pick<File, 'type' | 'size'>,
  item: Pick<PlaygroundMenuItemConfig, 'accept' | 'maxSizeMB'>
): 'accept' | 'max_file_size' | null {
  if (!matchesAcceptMime(file.type, item.accept)) {
    return 'accept'
  }
  if (
    item.maxSizeMB > 0 &&
    file.size > item.maxSizeMB * 1024 * 1024
  ) {
    return 'max_file_size'
  }
  return null
}

export function isAttachmentExpired(
  attachment: Pick<MessageAttachment, 'createdAt'>,
  now: number = Date.now()
): boolean {
  if (!attachment.createdAt) {
    return false
  }
  return now - attachment.createdAt * 1000 > ATTACHMENT_RETENTION_MS
}

export function createAttachmentFromUpload(
  result: PlaygroundFileUploadResult
): MessageAttachment {
  return {
    id: result.id,
    kind: result.kind,
    name: result.name,
    mime: result.mime,
    size: result.size,
    url: result.url,
    createdAt: Math.floor(Date.now() / 1000),
  }
}

export function buildAttachmentContentPart(
  attachment: MessageAttachment
): ContentPart {
  if (isImageAttachment(attachment)) {
    return {
      type: 'image_url',
      image_url: { url: attachment.url },
    }
  }
  return {
    type: 'file',
    file: {
      file_id: attachment.id,
      filename: attachment.name,
    },
  }
}

export function sanitizeAttachment(value: unknown): MessageAttachment | null {
  if (!value || typeof value !== 'object') {
    return null
  }
  const raw = value as Record<string, unknown>
  if (
    typeof raw.id !== 'string' ||
    !raw.id ||
    !isAttachmentKind(raw.kind) ||
    typeof raw.name !== 'string' ||
    typeof raw.mime !== 'string' ||
    typeof raw.size !== 'number' ||
    !Number.isFinite(raw.size) ||
    typeof raw.url !== 'string' ||
    !raw.url
  ) {
    return null
  }
  const url = raw.url.trim()
  if (!url || url.startsWith('data:') || url.startsWith('blob:')) {
    return null
  }
  return {
    id: raw.id,
    kind: raw.kind,
    name: raw.name,
    mime: raw.mime,
    size: raw.size,
    url,
    createdAt:
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : undefined,
  }
}

export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return ''
  }
  if (bytes < 1024) {
    return `${bytes} B`
  }
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex++
  }
  const rounded = value >= 10 ? value.toFixed(0) : value.toFixed(1)
  return `${rounded.replace(/\.0$/, '')} ${units[unitIndex]}`
}

export function getAttachmentItemConfig(
  menu: PlaygroundMenuConfig,
  kind: PlaygroundAttachmentKind
): PlaygroundMenuItemConfig {
  return menu.items[kind]
}
