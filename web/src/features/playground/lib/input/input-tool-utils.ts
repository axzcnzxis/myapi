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
import type { TFunction } from 'i18next'
import {
  BotIcon,
  CameraIcon,
  FileIcon,
  GlobeIcon,
  ImageIcon,
  ScreenShareIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  type LucideIcon,
} from 'lucide-react'

import type {
  PlaygroundMenuItemId,
  PlaygroundMenuConfig,
} from '@/features/system-settings/maintenance/config'

import type { PlaygroundAttachmentAction } from '../../types'

export type PlaygroundToolDefinition = {
  id: PlaygroundMenuItemId
  action?: PlaygroundAttachmentAction
  icon: LucideIcon
  labelKey: string
  descriptionKey: string
}

export const ATTACHMENT_TOOL_IDS: PlaygroundMenuItemId[] = [
  'uploadFile',
  'uploadPhoto',
  'takeScreenshot',
  'takePhoto',
]

export const TOOLBAR_TOOL_IDS: PlaygroundMenuItemId[] = [
  'search',
  'parameters',
  'clearChat',
]

export const PLAYGROUND_TOOL_DEFINITIONS: PlaygroundToolDefinition[] = [
  {
    id: 'uploadFile',
    action: 'upload-file',
    icon: FileIcon,
    labelKey: 'Upload file',
    descriptionKey: 'Upload documents, images and other supported files.',
  },
  {
    id: 'uploadPhoto',
    action: 'upload-photo',
    icon: ImageIcon,
    labelKey: 'Upload photo',
    descriptionKey: 'Choose photos from your device.',
  },
  {
    id: 'takeScreenshot',
    action: 'take-screenshot',
    icon: ScreenShareIcon,
    labelKey: 'Take screenshot',
    descriptionKey: 'Capture a screenshot of a screen or window.',
  },
  {
    id: 'takePhoto',
    action: 'take-photo',
    icon: CameraIcon,
    labelKey: 'Take photo',
    descriptionKey: 'Take a photo with your camera.',
  },
  {
    id: 'search',
    icon: GlobeIcon,
    labelKey: 'Search',
    descriptionKey: 'Search the web.',
  },
  {
    id: 'parameters',
    icon: SlidersHorizontalIcon,
    labelKey: 'Parameters',
    descriptionKey: 'Adjust model parameters.',
  },
  {
    id: 'clearChat',
    icon: Trash2Icon,
    labelKey: 'Clear chat history',
    descriptionKey: 'Clear playground messages.',
  },
  {
    id: 'modelSelector',
    icon: BotIcon,
    labelKey: 'Model selector',
    descriptionKey: 'Choose the model and group.',
  },
]

export function isPlaygroundToolEnabled(
  menu: PlaygroundMenuConfig,
  id: PlaygroundMenuItemId
): boolean {
  return menu.items[id]?.enabled !== false
}

export function getOrderedPlaygroundTools(
  menu: PlaygroundMenuConfig,
  ids: PlaygroundMenuItemId[]
): PlaygroundToolDefinition[] {
  const idSet = new Set<PlaygroundMenuItemId>(ids)
  return PLAYGROUND_TOOL_DEFINITIONS.filter(
    (definition) =>
      idSet.has(definition.id) &&
      isPlaygroundToolEnabled(menu, definition.id)
  ).sort((left, right) => {
    const leftOrder = menu.items[left.id]?.order ?? 0
    const rightOrder = menu.items[right.id]?.order ?? 0
    return leftOrder - rightOrder
  })
}

export function getPlaygroundToolLabel(
  t: TFunction,
  menu: PlaygroundMenuConfig,
  definition: PlaygroundToolDefinition
): string {
  const customLabel = menu.items[definition.id]?.label?.trim()
  return customLabel || t(definition.labelKey)
}

export function getPlaygroundToolDescription(
  t: TFunction,
  menu: PlaygroundMenuConfig,
  definition: PlaygroundToolDefinition
): string {
  const customDescription = menu.items[definition.id]?.description?.trim()
  return customDescription || t(definition.descriptionKey)
}
