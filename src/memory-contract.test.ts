import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlatformApi } from './api'
import {
  MemoryContractError,
  parseAccountTokensResponse,
  parseCreatedMemoryToken,
  parseMemoryHistoryResponse,
  parseMemoryItemDetail,
  parseMemoryItemSummary,
  parseMemoryLimits,
  parseMemoryScopeInfo,
  parseMemoryScopesResponse,
  parseMemorySearchResponse,
  parseMemoryToken,
} from './memory-contract'

const limits = { maxContentBytes: 65536, maxItemsPerScope: 2000, maxTotalItems: 10000, maxHistoryPerItem: 10, maxTokensPerUser: 32 }
const summary = {
  id: 'mem_1a2b',
  scope: 'global',
  ownerId: 'user_1',
  status: 'active',
  title: '部署约定',
  summary: '需要部署时先读取本条',
  tags: ['deploy', 'runbook'],
  pinned: true,
  size: 128,
  version: 2,
  historyCount: 1,
  createdBy: 'user_1',
  updatedBy: 'user_1',
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T01:00:00Z',
}
const projectSummary = { ...summary, id: 'mem_2c3d', scope: 'project', projectId: 'project_1' }
const scopeInfo = { scope: 'global', name: '全局记忆', role: 'owner', canWrite: true, canDelete: true, activeCount: 3, archivedCount: 0 }
const token = { id: 'memtok_1a2b', name: 'Codex Desktop', prefix: 'amem_1a2b3c4d', mode: 'write', scopes: ['memory'], allowDelete: false, allScopes: true, includeGlobal: true, projectIds: [], createdAt: '2026-11-28T00:00:00Z' }

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('shared memory contract', () => {
  it('parses L0 summaries, L2 details, limits, scopes (including admin role without draftCount) and revisions', () => {
    expect(parseMemoryItemSummary(summary)).toMatchObject({ id: 'mem_1a2b', scope: 'global', tags: ['deploy', 'runbook'], version: 2 })
    expect(parseMemoryItemSummary(projectSummary)).toMatchObject({ scope: 'project', projectId: 'project_1' })
    expect(parseMemoryItemDetail({ ...projectSummary, content: '# 约定' })).toMatchObject({ content: '# 约定', projectId: 'project_1' })
    expect(parseMemoryScopeInfo(scopeInfo)).toEqual(scopeInfo)
    expect(parseMemoryScopeInfo({ ...scopeInfo, scope: 'project', projectId: 'project_1', role: 'admin' })).toMatchObject({ role: 'admin' })
    expect(parseMemoryLimits(limits)).toEqual(limits)
    expect(parseMemoryHistoryResponse({ revisions: [{ version: 1, title: '旧标题', summary: '旧简介', tags: [], content: '旧正文', size: 9, updatedBy: 'user_1', savedAt: '2026-11-27T00:00:00Z' }] }).revisions[0]).toMatchObject({ version: 1, title: '旧标题' })
  })

  it('accepts search hits, scoped PAT tokens, defaults missing scopes to memory, and parses account token limits', () => {
    const parsed = parseMemorySearchResponse({ hits: [{ item: summary, score: 4.25, snippet: '…部署…', matchedBy: ['bm25', 'title'] }], totalMatched: 1, truncated: false })
    expect(parsed.hits[0]).toMatchObject({ score: 4.25, matchedBy: ['bm25', 'title'] })
    expect(parseMemoryToken(token)).toEqual(token)
    const withoutScopes = { ...token } as Record<string, unknown>
    delete withoutScopes.scopes
    expect(parseMemoryToken(withoutScopes)).toMatchObject({ scopes: ['memory'] })
    expect(parseMemoryToken({ ...token, scopes: ['memory', 'files', 'scripts'], lastUsedAt: '2026-11-28T02:00:00Z', revokedAt: '2026-11-28T03:00:00Z' })).toMatchObject({
      scopes: ['memory', 'files', 'scripts'],
      lastUsedAt: '2026-11-28T02:00:00Z',
      revokedAt: '2026-11-28T03:00:00Z',
    })
    expect(parseAccountTokensResponse({ tokens: [token], limits: { maxTokensPerUser: 16 } })).toEqual({
      tokens: [token],
      limits: { maxTokensPerUser: 16 },
    })
    expect(parseCreatedMemoryToken({ token, secret: 'amem_plaintext' }).secret).toBe('amem_plaintext')
  })

  it('rejects malformed scopes, project bindings, draft statuses/modes, unknown token scopes and secrets', () => {
    expect(() => parseMemoryItemSummary({ ...summary, scope: 'shared' })).toThrow(MemoryContractError)
    expect(() => parseMemoryItemSummary({ ...summary, status: 'pending' })).toThrow(MemoryContractError)
    expect(() => parseMemoryItemSummary({ ...summary, status: 'draft' })).toThrow(MemoryContractError)
    expect(() => parseMemoryItemSummary({ ...summary, id: 'asset_1' })).toThrow(MemoryContractError)
    expect(() => parseMemoryItemSummary({ ...summary, projectId: 'project_1' })).toThrow(MemoryContractError)
    expect(() => parseMemoryItemSummary({ ...projectSummary, projectId: undefined })).toThrow(MemoryContractError)
    expect(() => parseMemoryItemDetail({ ...summary })).toThrow(MemoryContractError)
    expect(() => parseMemoryToken({ ...token, mode: 'admin' })).toThrow(MemoryContractError)
    expect(() => parseMemoryToken({ ...token, mode: 'draft' })).toThrow(MemoryContractError)
    expect(() => parseMemoryToken({ ...token, scopes: ['unknown'] })).toThrow(MemoryContractError)
    expect(() => parseMemoryToken({ ...token, projectIds: [1] })).toThrow(MemoryContractError)
    expect(() => parseCreatedMemoryToken({ token, secret: 'plain' })).toThrow(MemoryContractError)
    expect(() => parseMemoryLimits({ ...limits, maxContentBytes: 0 })).toThrow(MemoryContractError)
    expect(() => parseMemoryScopesResponse({ scopes: [{ ...scopeInfo, canWrite: 'yes' }], limits })).toThrow(MemoryContractError)
  })

  it('maps invalid memory payloads to INVALID_RESPONSE and builds list queries', async () => {
    const urls: string[] = []
    const fetcher = vi.fn(async (input: string) => {
      urls.push(input)
      return new Response(JSON.stringify({ scopes: [{ ...scopeInfo, canWrite: 'yes' }], limits }), { headers: { 'Content-Type': 'application/json' } })
    })
    vi.stubGlobal('fetch', fetcher)
    const api = new PlatformApi('https://controller.example')
    await expect(api.memoryScopes()).rejects.toMatchObject({ code: 'INVALID_RESPONSE', status: 0 })

    fetcher.mockImplementation(async (input: string) => {
      urls.push(input)
      return new Response(JSON.stringify({ items: [], total: 0, hasMore: false }), { headers: { 'Content-Type': 'application/json' } })
    })
    await api.memoryItems({ scope: 'project', projectId: 'project_1', status: 'active', tag: 'api 设计', limit: 20, offset: 5 })
    expect(urls[1]).toBe('https://controller.example/api/v1/memory/items?scope=project&projectId=project_1&status=active&tag=api+%E8%AE%BE%E8%AE%A1&limit=20&offset=5')

    await api.memoryItems({ scope: 'library', libraryId: 'lib_1', status: 'active' })
    expect(urls[2]).toBe('https://controller.example/api/v1/memory/items?scope=library&libraryId=lib_1&status=active')

    expect(parseMemoryScopeInfo({ ...scopeInfo, scope: 'library', libraryId: 'lib_1', name: '领域知识库', description: '通用规范' })).toMatchObject({
      scope: 'library',
      libraryId: 'lib_1',
      name: '领域知识库',
      description: '通用规范',
    })
    expect(() => parseMemoryScopeInfo({ ...scopeInfo, scope: 'library' })).toThrow(MemoryContractError)
  })
})
