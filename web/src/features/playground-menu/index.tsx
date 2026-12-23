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
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { SectionPageLayout } from '@/components/layout'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  PLAYGROUND_TOOL_DEFINITIONS,
  type PlaygroundToolDefinition,
} from '@/features/playground/lib/input/input-tool-utils'
import {
  SettingsPageFormActions,
  SettingsPageProvider,
} from '@/features/system-settings/components/settings-page-context'
import { SettingsSection } from '@/features/system-settings/components/settings-section'
import { useSystemOptions } from '@/features/system-settings/hooks/use-system-options'
import { useUpdateOption } from '@/features/system-settings/hooks/use-update-option'
import {
  PLAYGROUND_ALLOWED_MIMES,
  PLAYGROUND_MENU_DEFAULT,
  PLAYGROUND_MENU_ITEM_IDS,
  clonePlaygroundMenuConfig,
  parsePlaygroundMenuConfig,
  parseSidebarModulesAdmin,
  serializeSidebarModulesAdmin,
  type PlaygroundAttachmentMenuItemId,
  type PlaygroundMenuItemConfig,
  type PlaygroundMenuItemId,
  type PlaygroundMenuConfig,
} from '@/features/system-settings/maintenance/config'

const ATTACHMENT_ITEM_IDS = new Set<PlaygroundMenuItemId>([
  'uploadFile',
  'uploadPhoto',
  'takeScreenshot',
  'takePhoto',
])

function isAttachmentItem(
  id: PlaygroundMenuItemId
): id is PlaygroundAttachmentMenuItemId {
  return ATTACHMENT_ITEM_IDS.has(id)
}

function clampNumber(
  value: string,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(parsed)))
}

function MenuPageFrame({
  title,
  actionsContainer,
  onActionsContainer,
  children,
}: {
  title: ReactNode
  actionsContainer: HTMLDivElement | null
  onActionsContainer: (node: HTMLDivElement | null) => void
  children: ReactNode
}) {
  return (
    <SettingsPageProvider actionsContainer={actionsContainer}>
      <SectionPageLayout>
        <SectionPageLayout.Title>{title}</SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          <div
            ref={onActionsContainer}
            className='flex flex-wrap items-center justify-end gap-2'
          />
        </SectionPageLayout.Actions>
        <SectionPageLayout.Content>
          <div className='flex h-full min-h-0 w-full flex-col gap-4'>
            {children}
          </div>
        </SectionPageLayout.Content>
      </SectionPageLayout>
    </SettingsPageProvider>
  )
}

function PlaygroundMenuItemEditor({
  definition,
  item,
  onChange,
}: {
  definition: PlaygroundToolDefinition
  item: PlaygroundMenuItemConfig
  onChange: (patch: Partial<PlaygroundMenuItemConfig>) => void
}) {
  const { t } = useTranslation()
  const Icon = definition.icon
  const attachment = isAttachmentItem(definition.id)
  const accept = item.accept
  const idPrefix = `playground-menu-${definition.id}`

  const toggleMime = (mime: string, checked: boolean) => {
    if (checked) {
      if (accept.includes(mime)) return
      onChange({ accept: [...accept, mime] })
      return
    }
    if (accept.length <= 1) return
    onChange({ accept: accept.filter((entry) => entry !== mime) })
  }

  return (
    <div className='space-y-4 rounded-xl border p-4'>
      <div className='flex items-start justify-between gap-4'>
        <div className='flex min-w-0 items-start gap-3'>
          <span className='bg-muted mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg'>
            <Icon className='size-4' />
          </span>
          <div className='min-w-0 space-y-0.5'>
            <p className='text-sm font-medium'>
              {item.label.trim() || t(definition.labelKey)}
            </p>
            <p className='text-muted-foreground text-xs'>
              {item.description.trim() || t(definition.descriptionKey)}
            </p>
          </div>
        </div>
        <Switch
          aria-label={t('Enabled')}
          checked={item.enabled}
          onCheckedChange={(checked) => onChange({ enabled: checked })}
        />
      </div>

      <div className='grid gap-4 md:grid-cols-2'>
        <div className='space-y-1.5'>
          <Label htmlFor={`${idPrefix}-label`}>{t('Display name')}</Label>
          <Input
            id={`${idPrefix}-label`}
            value={item.label}
            placeholder={t(definition.labelKey)}
            onChange={(event) => onChange({ label: event.target.value })}
          />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor={`${idPrefix}-description`}>
            {t('Description')}
          </Label>
          <Input
            id={`${idPrefix}-description`}
            value={item.description}
            placeholder={t(definition.descriptionKey)}
            onChange={(event) => onChange({ description: event.target.value })}
          />
        </div>
        <div className='space-y-1.5'>
          <Label htmlFor={`${idPrefix}-order`}>{t('Sort order')}</Label>
          <Input
            id={`${idPrefix}-order`}
            type='number'
            min={0}
            max={9999}
            value={item.order}
            onChange={(event) =>
              onChange({
                order: clampNumber(event.target.value, item.order, 0, 9999),
              })
            }
          />
        </div>
      </div>

      {attachment && (
        <div className='space-y-4 border-t pt-4'>
          <div className='grid gap-4 md:grid-cols-2'>
            <div className='space-y-1.5'>
              <Label htmlFor={`${idPrefix}-max-size`}>
                {t('Max file size (MB)')}
              </Label>
              <Input
                id={`${idPrefix}-max-size`}
                type='number'
                min={1}
                max={100}
                value={item.maxSizeMB}
                onChange={(event) =>
                  onChange({
                    maxSizeMB: clampNumber(
                      event.target.value,
                      item.maxSizeMB,
                      1,
                      100
                    ),
                  })
                }
              />
            </div>
            <div className='space-y-1.5'>
              <Label htmlFor={`${idPrefix}-max-files`}>
                {t('Max files per message')}
              </Label>
              <Input
                id={`${idPrefix}-max-files`}
                type='number'
                min={1}
                max={10}
                value={item.maxFiles}
                onChange={(event) =>
                  onChange({
                    maxFiles: clampNumber(
                      event.target.value,
                      item.maxFiles,
                      1,
                      10
                    ),
                  })
                }
              />
            </div>
          </div>

          <div className='space-y-2'>
            <Label>{t('Allowed file types')}</Label>
            <div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-3'>
              {PLAYGROUND_ALLOWED_MIMES.map((mime) => {
                const checked = accept.includes(mime)
                const disabled = checked && accept.length <= 1
                return (
                  <label
                    key={mime}
                    className='flex cursor-pointer items-center gap-2 text-sm'
                  >
                    <Checkbox
                      checked={checked}
                      disabled={disabled}
                      onCheckedChange={(value) =>
                        toggleMime(mime, Boolean(value))
                      }
                    />
                    <span className='font-mono text-xs'>{mime}</span>
                  </label>
                )
              })}
            </div>
            <p className='text-muted-foreground text-xs'>
              {t('At least one file type must stay selected.')}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

export function PlaygroundMenuManager() {
  const { t } = useTranslation()
  const { data, isLoading, isError, refetch } = useSystemOptions()
  const updateOption = useUpdateOption()
  const [actionsContainer, setActionsContainer] =
    useState<HTMLDivElement | null>(null)
  const [menu, setMenu] = useState<PlaygroundMenuConfig>(() =>
    clonePlaygroundMenuConfig()
  )

  const sidebarConfig = useMemo(() => {
    const option = data?.data?.find(
      (entry) => entry.key === 'SidebarModulesAdmin'
    )
    return parseSidebarModulesAdmin(option?.value)
  }, [data?.data])

  const initialMenu = useMemo(
    () => sidebarConfig.chat?.playgroundMenu ?? clonePlaygroundMenuConfig(),
    [sidebarConfig]
  )

  useEffect(() => {
    setMenu(clonePlaygroundMenuConfig(initialMenu))
  }, [initialMenu])

  const initialSerialized = useMemo(
    () => JSON.stringify(clonePlaygroundMenuConfig(initialMenu)),
    [initialMenu]
  )
  const currentSerialized = useMemo(() => JSON.stringify(menu), [menu])
  const isDirty = currentSerialized !== initialSerialized

  const orderedDefinitions = useMemo(() => {
    return [...PLAYGROUND_TOOL_DEFINITIONS].sort((left, right) => {
      const leftOrder = menu.items[left.id]?.order ?? 0
      const rightOrder = menu.items[right.id]?.order ?? 0
      if (leftOrder !== rightOrder) return leftOrder - rightOrder
      return (
        PLAYGROUND_MENU_ITEM_IDS.indexOf(left.id) -
        PLAYGROUND_MENU_ITEM_IDS.indexOf(right.id)
      )
    })
  }, [menu])

  const updateItem = (
    id: PlaygroundMenuItemId,
    patch: Partial<PlaygroundMenuItemConfig>
  ) => {
    setMenu((prev) => ({
      items: {
        ...prev.items,
        [id]: { ...prev.items[id], ...patch },
      },
    }))
  }

  const onSubmit = async () => {
    if (!isDirty) return
    const normalizedMenu = parsePlaygroundMenuConfig(menu)
    const nextConfig = {
      ...sidebarConfig,
      chat: {
        ...(sidebarConfig.chat ?? { enabled: true }),
        playgroundMenu: normalizedMenu,
      },
    }
    await updateOption.mutateAsync({
      key: 'SidebarModulesAdmin',
      value: serializeSidebarModulesAdmin(nextConfig),
    })
    setMenu(clonePlaygroundMenuConfig(normalizedMenu))
  }

  const resetToDefault = () => {
    setMenu(clonePlaygroundMenuConfig(PLAYGROUND_MENU_DEFAULT))
  }

  const title = t('Playground Management')

  if (isLoading) {
    return (
      <MenuPageFrame
        title={title}
        actionsContainer={actionsContainer}
        onActionsContainer={setActionsContainer}
      >
        <div className='text-muted-foreground flex min-h-40 items-center justify-center text-sm'>
          {t('Loading settings...')}
        </div>
      </MenuPageFrame>
    )
  }

  if (isError && !data) {
    return (
      <MenuPageFrame
        title={title}
        actionsContainer={actionsContainer}
        onActionsContainer={setActionsContainer}
      >
        <ErrorState
          title={t('Failed to load settings')}
          onRetry={() => void refetch()}
        />
      </MenuPageFrame>
    )
  }

  return (
    <MenuPageFrame
      title={title}
      actionsContainer={actionsContainer}
      onActionsContainer={setActionsContainer}
    >
      <SettingsSection title={t('Playground menu')}>
        <SettingsPageFormActions
          onSave={() => void onSubmit()}
          onReset={resetToDefault}
          isSaving={updateOption.isPending}
          isSaveDisabled={!isDirty}
          resetLabel={t('Reset to default')}
          saveLabel={t('Save playground menu')}
        />
        <p className='text-muted-foreground text-sm'>
          {t(
            'Configure which playground tools are available, their order, labels, and attachment limits.'
          )}
        </p>
        <div className='space-y-4'>
          {orderedDefinitions.map((definition) => (
            <PlaygroundMenuItemEditor
              key={definition.id}
              definition={definition}
              item={menu.items[definition.id]}
              onChange={(patch) => updateItem(definition.id, patch)}
            />
          ))}
        </div>
      </SettingsSection>
    </MenuPageFrame>
  )
}
