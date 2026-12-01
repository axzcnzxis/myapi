import { api } from '@/lib/api'

import type {
  ApiResponse,
  IPGuardRule,
  IPGuardRuleForm,
  IPGuardRulesPage,
  IPGuardRulesQuery,
  IPGuardSelf,
  IPGuardSettings,
  IPGuardStats,
} from './types'

export async function getIPGuardRules(
  params: IPGuardRulesQuery = {}
): Promise<ApiResponse<IPGuardRulesPage>> {
  const { kind = '', keyword = '', page = 1, page_size = 10 } = params
  const query = new URLSearchParams()
  query.set('p', String(page))
  query.set('page_size', String(page_size))
  if (kind) query.set('kind', kind)
  if (keyword) query.set('keyword', keyword)
  const res = await api.get(`/api/ip-guard/rules?${query.toString()}`)
  return res.data
}

export async function createIPGuardRule(
  data: IPGuardRuleForm
): Promise<ApiResponse<IPGuardRule>> {
  const res = await api.post('/api/ip-guard/rules', data)
  return res.data
}

export async function deleteIPGuardRule(
  id: number
): Promise<ApiResponse<null>> {
  const res = await api.delete(`/api/ip-guard/rules/${id}`)
  return res.data
}

export async function batchDeleteIPGuardRules(
  ids: number[]
): Promise<ApiResponse<{ deleted: number }>> {
  const res = await api.post('/api/ip-guard/rules/batch-delete', { ids })
  return res.data
}

export async function promoteIPGuardRule(
  id: number
): Promise<ApiResponse<IPGuardRule>> {
  const res = await api.post(`/api/ip-guard/rules/${id}/promote`)
  return res.data
}

export async function getIPGuardSettings(): Promise<
  ApiResponse<IPGuardSettings>
> {
  const res = await api.get('/api/ip-guard/settings')
  return res.data
}

export async function updateIPGuardSettings(
  data: Partial<IPGuardSettings>
): Promise<ApiResponse<IPGuardSettings>> {
  const res = await api.put('/api/ip-guard/settings', data)
  return res.data
}

export async function getIPGuardSelf(): Promise<ApiResponse<IPGuardSelf>> {
  const res = await api.get('/api/ip-guard/self')
  return res.data
}

export async function getIPGuardStats(): Promise<ApiResponse<IPGuardStats>> {
  const res = await api.get('/api/ip-guard/stats')
  return res.data
}
