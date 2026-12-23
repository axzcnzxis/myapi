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
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  PromptInputButton,
  PromptInputTools,
  usePromptInputAttachments,
} from '@/components/ai-elements/prompt-input'
import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { handleServerError } from '@/lib/handle-server-error'

import type {
  PlaygroundMenuItemId,
  PlaygroundMenuConfig,
} from '@/features/system-settings/maintenance/config'

import {
  ATTACHMENT_TOOL_IDS,
  captureScreenAsFile,
  getOrderedPlaygroundTools,
  getPlaygroundToolDescription,
  getPlaygroundToolLabel,
  ScreenshotUnsupportedError,
  TOOLBAR_TOOL_IDS,
  type PlaygroundToolDefinition,
} from '../../lib'
import type { ParameterEnabled, PlaygroundConfig } from '../../types'
import { PlaygroundParameterPanel } from './playground-parameter-panel'

const ALL_TOOL_IDS: PlaygroundMenuItemId[] = [
  ...ATTACHMENT_TOOL_IDS,
  ...TOOLBAR_TOOL_IDS,
  'modelSelector',
]

type PlaygroundInputToolsProps = {
  config: PlaygroundConfig
  disabled?: boolean
  hasMessages?: boolean
  menu: PlaygroundMenuConfig
  onClearMessages?: () => void
  onConfigChange: <K extends keyof PlaygroundConfig>(
    key: K,
    value: PlaygroundConfig[K]
  ) => void
  onParameterEnabledChange: (
    key: keyof ParameterEnabled,
    value: boolean
  ) => void
  parameterEnabled: ParameterEnabled
  renderModelSelector?: () => ReactNode
}

export function PlaygroundInputTools({
  config,
  disabled,
  hasMessages = false,
  menu,
  onClearMessages,
  onConfigChange,
  onParameterEnabledChange,
  parameterEnabled,
  renderModelSelector,
}: PlaygroundInputToolsProps) {
  const { t } = useTranslation()
  const attachments = usePromptInputAttachments()
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const orderedTools = getOrderedPlaygroundTools(menu, ALL_TOOL_IDS)

  const handleAttachmentAction = async (kind: PlaygroundMenuItemId) => {
    if (kind === 'takeScreenshot') {
      try {
        const file = await captureScreenAsFile()
        attachments.add([file], kind)
      } catch (error) {
        if (
          error instanceof DOMException &&
          (error.name === 'NotAllowedError' || error.name === 'AbortError')
        ) {
          toast.info(t('Screenshot capture cancelled'))
          return
        }
        if (error instanceof ScreenshotUnsupportedError) {
          toast.error(t('Screenshot capture is not supported in this browser'))
          return
        }
        handleServerError(error)
      }
      return
    }

    attachments.openFileDialog(kind)
  }

  const handleClearMessages = () => {
    onClearMessages?.()
    setClearConfirmOpen(false)
    toast.success(t('Conversation cleared'))
  }

  const renderTool = (definition: PlaygroundToolDefinition) => {
    const Icon = definition.icon
    const label = getPlaygroundToolLabel(t, menu, definition)
    const description = getPlaygroundToolDescription(t, menu, definition)

    if (definition.id === 'modelSelector') {
      if (!renderModelSelector) return null
      return (
        <div className='min-w-0' key={definition.id}>
          {renderModelSelector()}
        </div>
      )
    }

    if (definition.id === 'parameters') {
      return (
        <PlaygroundParameterPanel
          config={config}
          description={description}
          disabled={disabled}
          key={definition.id}
          label={label}
          onConfigChange={onConfigChange}
          onParameterEnabledChange={onParameterEnabledChange}
          parameterEnabled={parameterEnabled}
        />
      )
    }

    if (definition.id === 'clearChat') {
      return (
        <Tooltip key={definition.id}>
          <TooltipTrigger
            render={
              <PromptInputButton
                aria-label={label}
                className='text-muted-foreground hover:text-destructive hover:bg-destructive/10 font-medium'
                disabled={disabled || !hasMessages || !onClearMessages}
                onClick={() => setClearConfirmOpen(true)}
                variant='ghost'
              >
                <Icon size={16} />
              </PromptInputButton>
            }
          />
          <TooltipContent>
            <p>{label}</p>
            {description && <p className='text-xs opacity-80'>{description}</p>}
          </TooltipContent>
        </Tooltip>
      )
    }

    if (definition.id === 'search') {
      return (
        <Tooltip key={definition.id}>
          <TooltipTrigger
            render={
              <PromptInputButton
                aria-label={label}
                className='text-muted-foreground hover:text-foreground hover:bg-muted/70 font-medium'
                disabled={disabled}
                onClick={() =>
                  toast.info(t('Search is not available in the playground yet'))
                }
                variant='ghost'
              >
                <Icon size={16} />
              </PromptInputButton>
            }
          />
          <TooltipContent>
            <p>{label}</p>
            {description && <p className='text-xs opacity-80'>{description}</p>}
          </TooltipContent>
        </Tooltip>
      )
    }

    if (definition.action) {
      return (
        <Tooltip key={definition.id}>
          <TooltipTrigger
            render={
              <PromptInputButton
                aria-label={label}
                className='text-muted-foreground hover:text-foreground hover:bg-muted/70 font-medium'
                disabled={disabled || attachments.isUploading}
                onClick={() => void handleAttachmentAction(definition.id)}
                variant='ghost'
              >
                <Icon size={16} />
              </PromptInputButton>
            }
          />
          <TooltipContent>
            <p>{label}</p>
            {description && <p className='text-xs opacity-80'>{description}</p>}
          </TooltipContent>
        </Tooltip>
      )
    }

    return null
  }

  return (
    <>
      <PromptInputTools className='bg-background/70 border-border/60 rounded-lg border p-1 shadow-xs'>
        {orderedTools.map(renderTool)}
      </PromptInputTools>

      <ConfirmDialog
        destructive
        desc={t(
          'All playground messages saved in this browser will be removed. This cannot be undone.'
        )}
        confirmText={t('Clear')}
        handleConfirm={handleClearMessages}
        open={clearConfirmOpen}
        onOpenChange={setClearConfirmOpen}
        title={t('Clear chat history?')}
      />
    </>
  )
}
