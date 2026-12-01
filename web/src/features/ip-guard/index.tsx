import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Dialog } from '@/components/dialog'
import { SectionPageLayout } from '@/components/layout'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { handleServerError } from '@/lib/handle-server-error'
import { cn } from '@/lib/utils'

import {
  batchDeleteIPGuardRules,
  createIPGuardRule,
  deleteIPGuardRule,
  getIPGuardRules,
  getIPGuardSelf,
  getIPGuardSettings,
  getIPGuardStats,
  promoteIPGuardRule,
  updateIPGuardSettings,
} from './api'
import type { IPGuardKind, IPGuardRule, IPGuardSettings } from './types'

const PAGE_SIZE = 10

interface RuleFormState {
  kind: IPGuardKind
  cidr: string
  reason: string
  expires: string
  force: boolean
}

const EMPTY_RULE_FORM: RuleFormState = {
  kind: 'blacklist',
  cidr: '',
  reason: '',
  expires: '',
  force: false,
}

function formatTime(timestamp: number): string {
  if (!timestamp) return '-'
  return new Date(timestamp * 1000).toLocaleString()
}

export function IPGuard() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const [kind, setKind] = useState<IPGuardKind | ''>('')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<number[]>([])
  const [formOpen, setFormOpen] = useState(false)
  const [ruleForm, setRuleForm] = useState<RuleFormState>(EMPTY_RULE_FORM)
  const [deleteTarget, setDeleteTarget] = useState<IPGuardRule | null>(null)
  const [busy, setBusy] = useState(false)
  const [settingsForm, setSettingsForm] = useState<IPGuardSettings | null>(null)

  const rulesQuery = useQuery({
    queryKey: ['ip-guard-rules', kind, keyword, page],
    queryFn: async () => {
      const res = await getIPGuardRules({
        kind,
        keyword,
        page,
        page_size: PAGE_SIZE,
      })
      if (!res.success) {
        throw new Error(res.message || t('Failed to load IP rules'))
      }
      return res.data ?? { items: [], total: 0, page: 1, page_size: PAGE_SIZE }
    },
  })

  const statsQuery = useQuery({
    queryKey: ['ip-guard-stats'],
    queryFn: getIPGuardStats,
    refetchInterval: 30000,
  })

  const settingsQuery = useQuery({
    queryKey: ['ip-guard-settings'],
    queryFn: getIPGuardSettings,
  })

  const selfQuery = useQuery({
    queryKey: ['ip-guard-self'],
    queryFn: getIPGuardSelf,
    refetchInterval: 30000,
  })

  useEffect(() => {
    if (settingsQuery.data?.data) {
      setSettingsForm(settingsQuery.data.data)
    }
  }, [settingsQuery.data])

  const items = rulesQuery.data?.items ?? []
  const total = rulesQuery.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const stats = statsQuery.data?.data
  const self = selfQuery.data?.data

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['ip-guard-rules'] })
    void queryClient.invalidateQueries({ queryKey: ['ip-guard-stats'] })
    void queryClient.invalidateQueries({ queryKey: ['ip-guard-self'] })
  }

  const toggleSelected = (id: number) => {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id]
    )
  }

  const submitRule = async () => {
    if (!ruleForm.cidr.trim()) {
      toast.error(t('IP or CIDR is required'))
      return
    }
    setBusy(true)
    try {
      const expiresAt = ruleForm.expires
        ? Math.floor(new Date(ruleForm.expires).getTime() / 1000)
        : 0
      const res = await createIPGuardRule({
        kind: ruleForm.kind,
        cidr: ruleForm.cidr.trim(),
        reason: ruleForm.reason.trim(),
        expires_at: expiresAt,
        force: ruleForm.force,
      })
      if (res.success) {
        toast.success(t('IP rule added'))
        setFormOpen(false)
        setRuleForm(EMPTY_RULE_FORM)
        refresh()
      } else {
        handleServerError(res)
      }
    } catch (error) {
      handleServerError(error)
    } finally {
      setBusy(false)
    }
  }

  const saveSettings = async () => {
    if (!settingsForm) return
    setBusy(true)
    try {
      const res = await updateIPGuardSettings(settingsForm)
      if (res.success) {
        toast.success(t('Settings saved'))
        void settingsQuery.refetch()
      } else {
        handleServerError(res)
      }
    } catch (error) {
      handleServerError(error)
    } finally {
      setBusy(false)
    }
  }

  const runAction = async (
    action: () => Promise<{ success: boolean; message?: string }>,
    successMessage: string,
    onDone?: () => void
  ) => {
    setBusy(true)
    try {
      const result = await action()
      if (result.success) {
        toast.success(t(successMessage))
        onDone?.()
        refresh()
      } else {
        handleServerError(result)
      }
    } catch (error) {
      handleServerError(error)
    } finally {
      setBusy(false)
    }
  }

  const updateSetting = <K extends keyof IPGuardSettings>(
    key: K,
    value: IPGuardSettings[K]
  ) => {
    setSettingsForm((current) =>
      current ? { ...current, [key]: value } : current
    )
  }

  const statCards = [
    { label: 'Whitelist', value: stats?.whitelist ?? 0 },
    { label: 'Manual Blacklist', value: stats?.blacklist_manual ?? 0 },
    { label: 'Auto Bans', value: stats?.blacklist_auto ?? 0 },
    { label: 'Active Bans', value: stats?.active_bans ?? 0 },
    { label: 'Held Connections', value: stats?.active_blocks ?? 0 },
  ]

  return (
    <>
      <SectionPageLayout>
        <SectionPageLayout.Title>{t('IP Management')}</SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          <Button
            size='sm'
            variant='outline'
            onClick={refresh}
            disabled={rulesQuery.isFetching}
          >
            <RefreshCw
              className={cn('h-4 w-4', rulesQuery.isFetching && 'animate-spin')}
            />
            {t('Refresh')}
          </Button>
          <Button size='sm' onClick={() => setFormOpen(true)}>
            <Plus className='h-4 w-4' />
            {t('Add Rule')}
          </Button>
        </SectionPageLayout.Actions>
        <SectionPageLayout.Content>
          <div className='grid grid-cols-2 gap-3 sm:grid-cols-5'>
            {statCards.map((card) => (
              <div key={card.label} className='rounded-xl border p-4'>
                <div className='text-muted-foreground text-xs'>
                  {t(card.label)}
                </div>
                <div className='mt-1 text-2xl font-semibold'>{card.value}</div>
              </div>
            ))}
          </div>

          <div className='mt-4 grid gap-4 lg:grid-cols-2'>
            <div className='rounded-xl border p-4'>
              <div className='flex items-center gap-2 text-sm font-medium'>
                <ShieldAlert className='h-4 w-4' />
                {t('Current IP Check')}
              </div>
              <div className='mt-3 space-y-2 text-sm'>
                <div className='flex items-center justify-between'>
                  <span className='text-muted-foreground'>
                    {t('Client IP')}
                  </span>
                  <span className='font-mono'>{self?.client_ip || '-'}</span>
                </div>
                <div className='flex items-center justify-between'>
                  <span className='text-muted-foreground'>{t('Status')}</span>
                  <div className='flex gap-2'>
                    {self?.loopback ? (
                      <Badge variant='secondary'>{t('Loopback')}</Badge>
                    ) : null}
                    {self?.whitelisted ? (
                      <Badge>{t('Whitelisted')}</Badge>
                    ) : null}
                    {self?.blacklisted ? (
                      <Badge variant='destructive'>{t('Blacklisted')}</Badge>
                    ) : null}
                    {!self?.whitelisted &&
                    !self?.blacklisted &&
                    !self?.loopback ? (
                      <Badge variant='outline'>{t('Normal')}</Badge>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>

            <div className='rounded-xl border p-4'>
              <div className='flex items-center justify-between'>
                <div className='flex items-center gap-2 text-sm font-medium'>
                  <ShieldCheck className='h-4 w-4' />
                  {t('Protection Settings')}
                </div>
                <Button
                  size='sm'
                  onClick={saveSettings}
                  disabled={busy || !settingsForm}
                >
                  {t('Save')}
                </Button>
              </div>
              {settingsForm ? (
                <div className='mt-3 space-y-3 text-sm'>
                  <label className='flex items-center justify-between'>
                    <span>{t('Enable IP guard')}</span>
                    <Switch
                      checked={settingsForm.enabled}
                      onCheckedChange={(checked) =>
                        updateSetting('enabled', checked)
                      }
                    />
                  </label>
                  <label className='flex items-center justify-between'>
                    <span>{t('Auto-ban on failed logins')}</span>
                    <Switch
                      checked={settingsForm.auto_ban_enabled}
                      onCheckedChange={(checked) =>
                        updateSetting('auto_ban_enabled', checked)
                      }
                    />
                  </label>
                  <label className='flex items-center justify-between gap-3'>
                    <span>{t('Block mode')}</span>
                    <NativeSelect
                      className='w-40'
                      value={settingsForm.mode}
                      onChange={(event) =>
                        updateSetting(
                          'mode',
                          event.target.value as IPGuardSettings['mode']
                        )
                      }
                    >
                      <option value='blackhole'>
                        {t('Timeout (blackhole)')}
                      </option>
                      <option value='close'>{t('Reset (close)')}</option>
                    </NativeSelect>
                  </label>
                  <div className='grid grid-cols-2 gap-3'>
                    <label className='space-y-1'>
                      <span className='text-muted-foreground text-xs'>
                        {t('Max failed attempts')}
                      </span>
                      <Input
                        type='number'
                        min={1}
                        max={100}
                        value={settingsForm.max_failed_attempts}
                        onChange={(event) =>
                          updateSetting(
                            'max_failed_attempts',
                            Number(event.target.value)
                          )
                        }
                      />
                    </label>
                    <label className='space-y-1'>
                      <span className='text-muted-foreground text-xs'>
                        {t('Failure window (seconds)')}
                      </span>
                      <Input
                        type='number'
                        min={60}
                        max={86400}
                        value={settingsForm.failure_window_seconds}
                        onChange={(event) =>
                          updateSetting(
                            'failure_window_seconds',
                            Number(event.target.value)
                          )
                        }
                      />
                    </label>
                    <label className='space-y-1'>
                      <span className='text-muted-foreground text-xs'>
                        {t('Auto-ban duration (seconds)')}
                      </span>
                      <Input
                        type='number'
                        min={60}
                        max={2592000}
                        value={settingsForm.auto_ban_seconds}
                        onChange={(event) =>
                          updateSetting(
                            'auto_ban_seconds',
                            Number(event.target.value)
                          )
                        }
                      />
                    </label>
                    <label className='space-y-1'>
                      <span className='text-muted-foreground text-xs'>
                        {t('Hold seconds')}
                      </span>
                      <Input
                        type='number'
                        min={10}
                        max={600}
                        value={settingsForm.hold_seconds}
                        onChange={(event) =>
                          updateSetting(
                            'hold_seconds',
                            Number(event.target.value)
                          )
                        }
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className='text-muted-foreground mt-3 text-sm'>
                  {t('Loading...')}
                </div>
              )}
            </div>
          </div>

          <div className='mt-6 flex flex-wrap items-center gap-2'>
            <div className='bg-muted inline-flex rounded-lg p-1'>
              {(
                [
                  { value: '', label: 'All' },
                  { value: 'whitelist', label: 'Whitelist' },
                  { value: 'blacklist', label: 'Blacklist' },
                ] as const
              ).map((option) => (
                <button
                  key={option.value}
                  type='button'
                  onClick={() => {
                    setKind(option.value)
                    setPage(1)
                    setSelected([])
                  }}
                  className={cn(
                    'rounded-md px-3 py-1 text-sm transition-colors',
                    kind === option.value
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {t(option.label)}
                </button>
              ))}
            </div>
            <Input
              className='w-56'
              placeholder={t('Search IP or reason')}
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value)
                setPage(1)
              }}
            />
            {selected.length > 0 ? (
              <Button
                size='sm'
                variant='destructive'
                disabled={busy}
                onClick={() =>
                  runAction(
                    () => batchDeleteIPGuardRules(selected),
                    'Selected rules deleted',
                    () => setSelected([])
                  )
                }
              >
                <Trash2 className='h-4 w-4' />
                {t('Delete selected')} ({selected.length})
              </Button>
            ) : null}
          </div>

          <div className='mt-4 rounded-xl border'>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className='w-10'>
                    <input
                      type='checkbox'
                      aria-label={t('Select all')}
                      checked={
                        items.length > 0 &&
                        items.every((item) => selected.includes(item.id))
                      }
                      onChange={(event) =>
                        setSelected(
                          event.target.checked
                            ? items.map((item) => item.id)
                            : []
                        )
                      }
                    />
                  </TableHead>
                  <TableHead>{t('Type')}</TableHead>
                  <TableHead>{t('IP / CIDR')}</TableHead>
                  <TableHead>{t('Source')}</TableHead>
                  <TableHead>{t('Reason')}</TableHead>
                  <TableHead>{t('Hits')}</TableHead>
                  <TableHead>{t('Expires')}</TableHead>
                  <TableHead className='text-right'>{t('Actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rulesQuery.isLoading ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className='text-muted-foreground h-24 text-center'
                    >
                      {t('Loading...')}
                    </TableCell>
                  </TableRow>
                ) : items.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className='text-muted-foreground h-24 text-center'
                    >
                      {t('No IP rules found')}
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <input
                          type='checkbox'
                          aria-label={t('Select rule')}
                          checked={selected.includes(item.id)}
                          onChange={() => toggleSelected(item.id)}
                        />
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            item.kind === 'whitelist'
                              ? 'default'
                              : 'destructive'
                          }
                        >
                          {item.kind === 'whitelist'
                            ? t('Whitelist')
                            : t('Blacklist')}
                        </Badge>
                      </TableCell>
                      <TableCell className='font-mono'>{item.cidr}</TableCell>
                      <TableCell data-table-text='secondary'>
                        {item.source === 'auto' ? t('Automatic') : t('Manual')}
                      </TableCell>
                      <TableCell
                        className='max-w-xs truncate'
                        data-table-text='secondary'
                        title={item.reason}
                      >
                        {item.reason || '-'}
                      </TableCell>
                      <TableCell data-table-text='secondary'>
                        {item.hit_count}
                      </TableCell>
                      <TableCell data-table-text='secondary'>
                        {item.expires_at
                          ? formatTime(item.expires_at)
                          : t('Permanent')}
                      </TableCell>
                      <TableCell className='text-right'>
                        <div className='flex justify-end gap-1'>
                          {item.kind === 'blacklist' ? (
                            <Button
                              size='icon'
                              variant='ghost'
                              title={t('Move to whitelist')}
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  () => promoteIPGuardRule(item.id),
                                  'Rule moved to whitelist'
                                )
                              }
                            >
                              <UserCheck className='h-4 w-4' />
                            </Button>
                          ) : null}
                          <Button
                            size='icon'
                            variant='ghost'
                            title={t('Delete')}
                            disabled={busy}
                            onClick={() => setDeleteTarget(item)}
                          >
                            <Trash2 className='h-4 w-4' />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className='mt-3 flex items-center justify-between text-sm'>
            <span className='text-muted-foreground'>
              {t('Total')}: {total}
            </span>
            <div className='flex items-center gap-2'>
              <Button
                size='sm'
                variant='outline'
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                {t('Previous')}
              </Button>
              <span className='text-muted-foreground'>
                {page} / {totalPages}
              </span>
              <Button
                size='sm'
                variant='outline'
                disabled={page >= totalPages}
                onClick={() => setPage((current) => current + 1)}
              >
                {t('Next')}
              </Button>
            </div>
          </div>
        </SectionPageLayout.Content>
      </SectionPageLayout>

      <Dialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={t('Add IP Rule')}
        description={t(
          'Whitelist has the highest priority. Blacklisted clients are blocked without any response.'
        )}
        footer={
          <div className='flex justify-end gap-2'>
            <Button
              variant='outline'
              onClick={() => setFormOpen(false)}
              disabled={busy}
            >
              {t('Cancel')}
            </Button>
            <Button onClick={submitRule} disabled={busy}>
              {t('Save')}
            </Button>
          </div>
        }
      >
        <div className='space-y-3'>
          <label className='block space-y-1'>
            <span className='text-sm font-medium'>{t('Type')}</span>
            <NativeSelect
              value={ruleForm.kind}
              onChange={(event) =>
                setRuleForm((current) => ({
                  ...current,
                  kind: event.target.value as IPGuardKind,
                }))
              }
            >
              <option value='blacklist'>{t('Blacklist')}</option>
              <option value='whitelist'>{t('Whitelist')}</option>
            </NativeSelect>
          </label>
          <label className='block space-y-1'>
            <span className='text-sm font-medium'>{t('IP / CIDR')}</span>
            <Input
              placeholder='203.0.113.7 / 203.0.113.0/24'
              value={ruleForm.cidr}
              onChange={(event) =>
                setRuleForm((current) => ({
                  ...current,
                  cidr: event.target.value,
                }))
              }
            />
          </label>
          <label className='block space-y-1'>
            <span className='text-sm font-medium'>{t('Reason')}</span>
            <Input
              value={ruleForm.reason}
              onChange={(event) =>
                setRuleForm((current) => ({
                  ...current,
                  reason: event.target.value,
                }))
              }
            />
          </label>
          <label className='block space-y-1'>
            <span className='text-sm font-medium'>
              {t('Expires (leave empty for permanent)')}
            </span>
            <Input
              type='datetime-local'
              value={ruleForm.expires}
              onChange={(event) =>
                setRuleForm((current) => ({
                  ...current,
                  expires: event.target.value,
                }))
              }
            />
          </label>
          {ruleForm.kind === 'blacklist' ? (
            <label className='flex items-center gap-2 text-sm'>
              <input
                type='checkbox'
                checked={ruleForm.force}
                onChange={(event) =>
                  setRuleForm((current) => ({
                    ...current,
                    force: event.target.checked,
                  }))
                }
              />
              {t('I understand this may block my current IP')}
            </label>
          ) : null}
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title={t('Delete IP rule')}
        desc={t('This rule will be removed immediately.')}
        destructive
        isLoading={busy}
        handleConfirm={() => {
          if (!deleteTarget) return
          void runAction(
            () => deleteIPGuardRule(deleteTarget.id),
            'IP rule deleted',
            () => setDeleteTarget(null)
          )
        }}
      />
    </>
  )
}
