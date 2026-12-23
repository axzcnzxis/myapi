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
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  PromptInput,
  PromptInputAttachment,
  PromptInputAttachments,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputTextarea,
  type PromptInputMessage,
  type PromptInputFile,
  type PromptInputUploadContext,
  type PromptInputUploadedFile,
  usePromptInputAttachments,
} from '@/components/ai-elements/prompt-input'
import { ModelGroupSelector } from '@/components/model-group-selector'
import type { PlaygroundMenuConfig } from '@/features/system-settings/maintenance/config'
import { handleServerError } from '@/lib/handle-server-error'

import { uploadPlaygroundFile } from '../../api'
import { ATTACHMENT_KINDS, isAttachmentKind } from '../../lib'
import type {
  GroupOption,
  MessageAttachment,
  ModelOption,
  ParameterEnabled,
  PlaygroundAttachmentKind,
  PlaygroundConfig,
} from '../../types'
import { usePlaygroundMenuConfig } from '../../hooks/use-playground-menu-config'
import { PlaygroundInputControls } from './playground-input-controls'
import { PlaygroundInputTools } from './playground-input-tools'

interface PlaygroundInputProps {
  config: PlaygroundConfig
  onSubmit: (text: string, attachments?: MessageAttachment[]) => void
  onStop?: () => void
  disabled?: boolean
  isGenerating?: boolean
  models: ModelOption[]
  modelValue: string
  onModelChange: (value: string) => void
  isModelLoading?: boolean
  groups: GroupOption[]
  groupValue: string
  onGroupChange: (value: string) => void
  hasMessages?: boolean
  onConfigChange: <K extends keyof PlaygroundConfig>(
    key: K,
    value: PlaygroundConfig[K]
  ) => void
  onClearMessages?: () => void
  onParameterEnabledChange: (
    key: keyof ParameterEnabled,
    value: boolean
  ) => void
  parameterEnabled: ParameterEnabled
}

function toMessageAttachment(file: PromptInputFile): MessageAttachment | null {
  if (!file.id || !file.url || !isAttachmentKind(file.kind)) {
    return null
  }
  return {
    id: file.id,
    kind: file.kind,
    name: file.filename || 'attachment',
    mime: file.mediaType || 'application/octet-stream',
    size: file.size ?? 0,
    url: file.url,
    createdAt: file.createdAt,
  }
}

type PlaygroundInputFormProps = Omit<
  PlaygroundInputProps,
  'onSubmit' | 'isGenerating' | 'modelValue' | 'onModelChange'
> & {
  menu: PlaygroundMenuConfig
  modelValue: string
  onModelChange: (value: string) => void
  isGenerating?: boolean
  text: string
  onTextChange: (value: string) => void
}

function PlaygroundInputForm({
  config,
  disabled,
  isGenerating,
  models,
  modelValue,
  onModelChange,
  isModelLoading = false,
  groups,
  groupValue,
  onGroupChange,
  hasMessages = false,
  onConfigChange,
  onClearMessages,
  onParameterEnabledChange,
  parameterEnabled,
  onStop,
  menu,
  text,
  onTextChange,
}: PlaygroundInputFormProps) {
  const { t } = useTranslation()
  const attachments = usePromptInputAttachments()
  const hasAttachments = attachments.files.length > 0
  const isSelectorDisabled = Boolean(
    disabled || isModelLoading || groups.length === 0
  )

  return (
    <>
      {hasAttachments && (
        <PromptInputHeader className='px-4 pt-3 pb-0'>
          <PromptInputAttachments>
            {(attachment) => <PromptInputAttachment data={attachment} />}
          </PromptInputAttachments>
        </PromptInputHeader>
      )}

      <PromptInputTextarea
        autoComplete='off'
        autoCorrect='off'
        autoCapitalize='off'
        spellCheck={false}
        className='min-h-20 px-5 pt-4 pb-3 leading-7 md:min-h-24 md:text-base'
        disabled={disabled}
        onChange={(event) => onTextChange(event.target.value)}
        placeholder={t('Ask anything')}
        value={text}
      />

      <PromptInputFooter className='border-border/60 bg-muted/20 dark:bg-muted/10 border-t px-3 py-2.5 backdrop-blur'>
        <PlaygroundInputControls
          disabled={disabled}
          groups={groups}
          hasAttachments={hasAttachments}
          isGenerating={isGenerating}
          isModelLoading={isModelLoading}
          models={models}
          onStop={onStop}
          text={text}
          tools={
            <PlaygroundInputTools
              config={config}
              disabled={disabled}
              hasMessages={hasMessages}
              menu={menu}
              onClearMessages={onClearMessages}
              onConfigChange={onConfigChange}
              onParameterEnabledChange={onParameterEnabledChange}
              parameterEnabled={parameterEnabled}
              renderModelSelector={() => (
                <ModelGroupSelector
                  selectedModel={modelValue}
                  models={models}
                  onModelChange={onModelChange}
                  selectedGroup={groupValue}
                  groups={groups}
                  onGroupChange={onGroupChange}
                  disabled={isSelectorDisabled}
                />
              )}
            />
          }
        />
      </PromptInputFooter>
    </>
  )
}

export function PlaygroundInput({
  config,
  onSubmit,
  onStop,
  disabled,
  isGenerating,
  models,
  modelValue,
  onModelChange,
  isModelLoading = false,
  groups,
  groupValue,
  onGroupChange,
  hasMessages = false,
  onConfigChange,
  onClearMessages,
  onParameterEnabledChange,
  parameterEnabled,
}: PlaygroundInputProps) {
  const [text, setText] = useState('')
  const menu = usePlaygroundMenuConfig()

  const uploadContexts = useMemo(() => {
    const contexts: Partial<
      Record<PlaygroundAttachmentKind, PromptInputUploadContext>
    > = {}
    for (const kind of ATTACHMENT_KINDS) {
      const item = menu.items[kind]
      contexts[kind] = {
        accept: item.accept,
        multiple: item.maxFiles > 1,
        maxFiles: item.maxFiles,
        // PromptInput treats uploadContexts.maxFileSize as megabytes.
        maxFileSize: item.maxSizeMB,
        capture: kind === 'takePhoto' ? 'environment' : undefined,
      }
    }
    return contexts
  }, [menu])

  const handleUpload = useCallback(
    async (
      file: File,
      kind: string
    ): Promise<PromptInputUploadedFile> => {
      if (!isAttachmentKind(kind)) {
        throw new Error('Unsupported attachment kind')
      }
      const result = await uploadPlaygroundFile(kind, file)
      return {
        id: result.id,
        url: result.url,
        filename: result.name,
        mediaType: result.mime,
        size: result.size,
        kind: result.kind,
        createdAt: Math.floor(Date.now() / 1000),
      }
    },
    []
  )

  const handleUploadError = useCallback((error: unknown) => {
    handleServerError(error)
  }, [])

  const handlePromptError = useCallback(
    (error: { message: string }) => {
      toast.error(error.message)
    },
    []
  )

  const handleSubmit = (message: PromptInputMessage) => {
    if (disabled) return

    const submittedText = message.text ?? ''
    const attachments = (message.files ?? [])
      .map(toMessageAttachment)
      .filter((item): item is MessageAttachment => item !== null)

    if (!submittedText.trim() && attachments.length === 0) return

    onSubmit(submittedText, attachments.length > 0 ? attachments : undefined)
    setText('')
  }

  return (
    <div className='grid shrink-0 gap-4 px-1 md:pb-4'>
      <PromptInput
        className='relative'
        groupClassName='bg-background/95 dark:bg-background/80 border-border/70 shadow-[0_18px_60px_-32px_rgba(0,0,0,0.65)] ring-1 ring-foreground/5 rounded-xl overflow-hidden transition-all duration-200 focus-within:border-primary/45 focus-within:ring-primary/15 focus-within:shadow-[0_22px_70px_-34px_rgba(0,0,0,0.75)]'
        defaultUploadKind='uploadFile'
        onError={handlePromptError}
        onSubmit={handleSubmit}
        onUploadError={handleUploadError}
        uploadContexts={uploadContexts}
        uploadHandler={handleUpload}
      >
        <PlaygroundInputForm
          config={config}
          disabled={disabled}
          groupValue={groupValue}
          groups={groups}
          hasMessages={hasMessages}
          isGenerating={isGenerating}
          isModelLoading={isModelLoading}
          menu={menu}
          modelValue={modelValue}
          models={models}
          onClearMessages={onClearMessages}
          onConfigChange={onConfigChange}
          onGroupChange={onGroupChange}
          onModelChange={onModelChange}
          onParameterEnabledChange={onParameterEnabledChange}
          onStop={onStop}
          onTextChange={setText}
          parameterEnabled={parameterEnabled}
          text={text}
        />
      </PromptInput>
    </div>
  )
}
