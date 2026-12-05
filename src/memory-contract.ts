export type MemoryScope = 'global' | 'project' | 'library'
export type MemoryStatus = 'active' | 'archived'
export type MemoryTokenMode = 'read' | 'write'
export type MemoryScopeRole = 'owner' | 'admin' | 'editor' | 'viewer'
export const tokenScopes = ['memory', 'files', 'tables', 'messages', 'scripts'] as const
export type TokenScope = typeof tokenScopes[number]

export type AccountTokenLimits = {
  maxTokensPerUser: number
}

export type MemoryLibrary = {
  id: string
  ownerId: string
  name: string
  description?: string
  createdAt: string
  updatedAt: string
}

export type MemoryLibraryCreateInput = {
  name: string
  description?: string
}

export type MemoryLibraryUpdateInput = {
  name?: string
  description?: string
}

export type MemoryLimits = {
  maxContentBytes: number
  maxItemsPerScope: number
  maxTotalItems: number
  maxHistoryPerItem: number
  maxTokensPerUser: number
}

export type MemoryItemSummary = {
  id: string
  scope: MemoryScope
  projectId?: string
  libraryId?: string
  ownerId: string
  status: MemoryStatus
  title: string
  summary: string
  tags: string[]
  pinned: boolean
  size: number
  version: number
  historyCount: number
  sourceSessionId?: string
  createdBy: string
  updatedBy: string
  createdAt: string
  updatedAt: string
}

export type MemoryItemDetail = MemoryItemSummary & { content: string }

export type MemoryRevision = {
  version: number
  title: string
  summary: string
  tags: string[]
  content: string
  size: number
  updatedBy: string
  savedAt: string
}

export type MemoryScopeInfo = {
  scope: MemoryScope
  projectId?: string
  libraryId?: string
  description?: string
  name: string
  role: MemoryScopeRole
  canWrite: boolean
  canDelete: boolean
  activeCount: number
  archivedCount: number
}

export type MemorySearchHit = {
  item: MemoryItemSummary
  score: number
  snippet: string
  matchedBy: string[]
}

export type MemoryToken = {
  id: string
  name: string
  prefix: string
  mode: MemoryTokenMode
  scopes: TokenScope[]
  allowDelete: boolean
  allScopes: boolean
  includeGlobal: boolean
  projectIds: string[]
  createdAt: string
  lastUsedAt?: string
  revokedAt?: string
}

export type PersonalAccessToken = MemoryToken

export type CreatedMemoryToken = { token: MemoryToken; secret: string }

export type MemoryCreateInput = {
  scope: MemoryScope
  projectId?: string
  libraryId?: string
  title: string
  summary: string
  tags?: string[]
  content: string
  status?: MemoryStatus
  pinned?: boolean
  sourceSessionId?: string
}

export type MemoryUpdateInput = {
  expectedVersion: number
  title: string
  summary: string
  tags?: string[]
  content: string
  status: MemoryStatus
  pinned: boolean
}

export type MemorySearchInput = {
  query: string
  projectId?: string
  libraryId?: string
  includeGlobal?: boolean
  allProjects?: boolean
  status?: MemoryStatus
  tags?: string[]
  limit?: number
  budgetBytes?: number
}

export type MemoryListInput = {
  scope?: MemoryScope
  projectId?: string
  libraryId?: string
  status?: MemoryStatus
  tag?: string
  limit?: number
  offset?: number
}

export type MemoryIndexInput = {
  projectId?: string
  libraryId?: string
  includeGlobal?: boolean
  tag?: string
  limit?: number
  budgetBytes?: number
}

export type MemoryTokenCreateInput = {
  name: string
  mode: MemoryTokenMode
  scopes: TokenScope[]
  allowDelete: boolean
  allScopes: boolean
  includeGlobal: boolean
  projectIds: string[]
}

export type MemoryRestoreInput = { expectedVersion: number; targetVersion: number }
export type MemoryDeleteInput = { expectedVersion: number; permanent?: boolean }

export class MemoryContractError extends Error {
  constructor(message = '记忆服务返回了无效数据，请重试。') {
    super(message)
    this.name = 'MemoryContractError'
  }
}

function record(value: unknown, label = '记忆数据'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MemoryContractError(`${label}无效，请重试。`)
  return value as Record<string, unknown>
}
function text(value: unknown, label = '文本'): string {
  if (typeof value !== 'string') throw new MemoryContractError(`记忆服务返回了无效${label}。`)
  return value
}
function filled(value: unknown, label = '文本'): string {
  const result = text(value, label)
  if (!result.trim()) throw new MemoryContractError(`记忆服务返回了空的${label}。`)
  return result
}
function optionalText(value: unknown, label = '文本'): string | undefined {
  return value === undefined || value === null || value === '' ? undefined : filled(value, label)
}
function integer(value: unknown, label = '数值', minimum = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) throw new MemoryContractError(`记忆服务返回了无效${label}。`)
  return value
}
function boolean(value: unknown, label = '状态'): boolean {
  if (typeof value !== 'boolean') throw new MemoryContractError(`记忆服务返回了无效${label}。`)
  return value
}
function list(value: unknown, label = '列表'): unknown[] {
  if (!Array.isArray(value)) throw new MemoryContractError(`记忆服务返回了无效${label}。`)
  return value
}
function strings(value: unknown, label = '标签'): string[] {
  return list(value, label).map((entry) => filled(entry, label))
}
function safeId(value: unknown, prefix: string, label: string): string {
  const result = filled(value, label)
  if (!result.startsWith(prefix) || /\s/.test(result)) throw new MemoryContractError(`记忆服务返回了无效${label}。`)
  return result
}
function itemId(value: unknown): string { return safeId(value, 'mem_', '记忆 ID') }
function tokenId(value: unknown): string {
  const result = filled(value, '令牌 ID')
  if ((!result.startsWith('memtok_') && !result.startsWith('pat_')) || /\s/.test(result)) {
    throw new MemoryContractError('记忆服务返回了无效令牌 ID。')
  }
  return result
}
function scopeValue(value: unknown): MemoryScope {
  if (value !== 'global' && value !== 'project' && value !== 'library') throw new MemoryContractError('记忆服务返回了未知分区。')
  return value
}
function statusValue(value: unknown): MemoryStatus {
  if (value !== 'active' && value !== 'archived') throw new MemoryContractError('记忆服务返回了未知状态。')
  return value
}
function tokenMode(value: unknown): MemoryTokenMode {
  if (value !== 'read' && value !== 'write') throw new MemoryContractError('记忆服务返回了未知令牌模式。')
  return value
}
function tokenScopeList(value: unknown): TokenScope[] {
  if (value === undefined || value === null) return ['memory']
  const parsed = list(value, '权限模块').map((entry) => {
    if (typeof entry !== 'string' || !tokenScopes.includes(entry as TokenScope)) {
      throw new MemoryContractError('令牌服务返回了未知权限模块。')
    }
    return entry as TokenScope
  })
  return parsed.length > 0 ? [...new Set(parsed)] : ['memory']
}
function scopeRole(value: unknown): MemoryScopeRole {
  if (value !== 'owner' && value !== 'admin' && value !== 'editor' && value !== 'viewer') throw new MemoryContractError('记忆服务返回了未知分区角色。')
  return value
}
function tags(value: unknown): string[] {
  if (value === undefined) return []
  return strings(value)
}

export function parseMemoryLimits(value: unknown): MemoryLimits {
  const data = record(value, '记忆限制')
  return {
    maxContentBytes: integer(data.maxContentBytes, '内容上限', 1),
    maxItemsPerScope: integer(data.maxItemsPerScope, '分区条目上限', 1),
    maxTotalItems: integer(data.maxTotalItems, '条目总数上限', 1),
    maxHistoryPerItem: integer(data.maxHistoryPerItem, '历史版本上限', 1),
    maxTokensPerUser: integer(data.maxTokensPerUser, '令牌上限', 1),
  }
}

export function parseMemoryItemSummary(value: unknown): MemoryItemSummary {
  const data = record(value, '记忆条目')
  const scope = scopeValue(data.scope)
  const projectId = optionalText(data.projectId, '项目 ID')
  const libraryId = optionalText(data.libraryId, '记忆库 ID')
  if (scope === 'global' && (projectId || libraryId)) throw new MemoryContractError('全局记忆不能关联项目或记忆库。')
  if (scope === 'project' && !projectId) throw new MemoryContractError('项目记忆缺少项目 ID。')
  if (scope === 'library' && !libraryId) throw new MemoryContractError('独立记忆库条目缺少记忆库 ID。')
  const sourceSessionId = optionalText(data.sourceSessionId, '来源会话')
  return {
    id: itemId(data.id),
    scope,
    ...(projectId ? { projectId } : {}),
    ...(libraryId ? { libraryId } : {}),
    ownerId: filled(data.ownerId, '所有者'),
    status: statusValue(data.status),
    title: filled(data.title, '标题'),
    summary: filled(data.summary, '简介'),
    tags: tags(data.tags),
    pinned: boolean(data.pinned, '置顶状态'),
    size: integer(data.size, '内容大小'),
    version: integer(data.version, '版本号', 1),
    historyCount: integer(data.historyCount, '历史版本数'),
    ...(sourceSessionId ? { sourceSessionId } : {}),
    createdBy: filled(data.createdBy, '创建者'),
    updatedBy: filled(data.updatedBy, '更新者'),
    createdAt: filled(data.createdAt, '创建时间'),
    updatedAt: filled(data.updatedAt, '更新时间'),
  }
}

export function parseMemoryItemDetail(value: unknown): MemoryItemDetail {
  const data = record(value, '记忆详情')
  return { ...parseMemoryItemSummary(data), content: text(data.content, '正文') }
}

export function parseMemoryRevision(value: unknown): MemoryRevision {
  const data = record(value, '记忆修订')
  return {
    version: integer(data.version, '修订版本', 1),
    title: filled(data.title, '修订标题'),
    summary: filled(data.summary, '修订简介'),
    tags: tags(data.tags),
    content: text(data.content, '修订正文'),
    size: integer(data.size, '修订大小'),
    updatedBy: filled(data.updatedBy, '修订者'),
    savedAt: filled(data.savedAt, '修订时间'),
  }
}

export function parseMemoryScopeInfo(value: unknown): MemoryScopeInfo {
  const data = record(value, '记忆分区')
  const scope = scopeValue(data.scope)
  const projectId = optionalText(data.projectId, '分区项目 ID')
  const libraryId = optionalText(data.libraryId, '记忆库 ID')
  const description = optionalText(data.description, '记忆库说明')
  if (scope === 'global' && (projectId || libraryId)) throw new MemoryContractError('全局分区不能关联项目或记忆库。')
  if (scope === 'project' && !projectId) throw new MemoryContractError('项目分区缺少项目 ID。')
  if (scope === 'library' && !libraryId) throw new MemoryContractError('独立记忆库分区缺少记忆库 ID。')
  return {
    scope,
    ...(projectId ? { projectId } : {}),
    ...(libraryId ? { libraryId } : {}),
    ...(description ? { description } : {}),
    name: filled(data.name, '分区名称'),
    role: scopeRole(data.role),
    canWrite: boolean(data.canWrite, '写权限'),
    canDelete: boolean(data.canDelete, '删除权限'),
    activeCount: integer(data.activeCount, '生效条目数'),
    archivedCount: integer(data.archivedCount, '归档条目数'),
  }
}

export function parseMemoryLibrary(value: unknown): MemoryLibrary {
  const data = record(value, '独立记忆库')
  const id = filled(data.id, '记忆库 ID')
  if (/\s/.test(id)) throw new MemoryContractError('记忆服务返回了无效记忆库 ID。')
  const description = optionalText(data.description, '记忆库说明')
  return {
    id,
    ownerId: filled(data.ownerId, '所有者'),
    name: filled(data.name, '记忆库名称'),
    ...(description ? { description } : {}),
    createdAt: filled(data.createdAt, '创建时间'),
    updatedAt: filled(data.updatedAt, '更新时间'),
  }
}

export function parseMemoryLibraryResponse(value: unknown): { library: MemoryLibrary; scope?: MemoryScopeInfo } {
  const data = record(value, '记忆库响应')
  return {
    library: parseMemoryLibrary(data.library),
    ...(data.scope === undefined || data.scope === null ? {} : { scope: parseMemoryScopeInfo(data.scope) }),
  }
}

export function parseMemoryLibraryDeleteResponse(value: unknown): { ok: true } {
  const data = record(value, '记忆库删除结果')
  if (data.ok !== true) throw new MemoryContractError('记忆服务未确认删除记忆库。')
  return { ok: true }
}

export function parseMemorySearchHit(value: unknown): MemorySearchHit {
  const data = record(value, '记忆命中')
  if (typeof data.score !== 'number' || !Number.isFinite(data.score)) throw new MemoryContractError('记忆服务返回了无效命中分数。')
  return {
    item: parseMemoryItemSummary(data.item),
    score: data.score,
    snippet: text(data.snippet, '命中片段'),
    matchedBy: strings(data.matchedBy, '命中方式'),
  }
}

export function parseMemoryToken(value: unknown): MemoryToken {
  const data = record(value, '记忆令牌')
  const projectIds = data.projectIds === undefined || data.projectIds === null ? [] : strings(data.projectIds, '令牌项目')
  return {
    id: tokenId(data.id),
    name: filled(data.name, '令牌名称'),
    prefix: filled(data.prefix, '令牌前缀'),
    mode: tokenMode(data.mode),
    scopes: tokenScopeList(data.scopes),
    allowDelete: boolean(data.allowDelete, '删除权限'),
    allScopes: boolean(data.allScopes, '全部分区'),
    includeGlobal: boolean(data.includeGlobal, '全局分区'),
    projectIds,
    createdAt: filled(data.createdAt, '创建时间'),
    ...(optionalText(data.lastUsedAt, '最后使用时间') ? { lastUsedAt: text(data.lastUsedAt, '最后使用时间') } : {}),
    ...(optionalText(data.revokedAt, '吊销时间') ? { revokedAt: text(data.revokedAt, '吊销时间') } : {}),
  }
}

export function parseCreatedMemoryToken(value: unknown): CreatedMemoryToken {
  const data = record(value, '令牌创建结果')
  const secret = filled(data.secret, '令牌明文')
  if (!secret.startsWith('amem_')) throw new MemoryContractError('记忆服务返回了无效令牌明文。')
  return { token: parseMemoryToken(data.token), secret }
}

export function parseMemoryScopesResponse(value: unknown): { scopes: MemoryScopeInfo[]; limits: MemoryLimits } {
  const data = record(value, '记忆分区响应')
  return { scopes: list(data.scopes, '分区').map(parseMemoryScopeInfo), limits: parseMemoryLimits(data.limits) }
}

export function parseMemoryItemsResponse(value: unknown): { items: MemoryItemSummary[]; total: number; hasMore: boolean } {
  const data = record(value, '记忆列表')
  return { items: list(data.items, '记忆').map(parseMemoryItemSummary), total: integer(data.total, '条目总数'), hasMore: boolean(data.hasMore, '更多条目') }
}

export function parseMemoryIndexResponse(value: unknown): { items: MemoryItemSummary[]; totalMatched: number; truncated: boolean } {
  const data = record(value, '记忆索引')
  return { items: list(data.items, '记忆').map(parseMemoryItemSummary), totalMatched: integer(data.totalMatched, '匹配总数'), truncated: boolean(data.truncated, '截断状态') }
}

export function parseMemorySearchResponse(value: unknown): { hits: MemorySearchHit[]; totalMatched: number; truncated: boolean } {
  const data = record(value, '记忆检索')
  return { hits: list(data.hits, '命中').map(parseMemorySearchHit), totalMatched: integer(data.totalMatched, '匹配总数'), truncated: boolean(data.truncated, '截断状态') }
}

export function parseMemoryItemResponse(value: unknown): { item: MemoryItemDetail } {
  return { item: parseMemoryItemDetail(record(value, '记忆响应').item) }
}

export function parseMemoryHistoryResponse(value: unknown): { revisions: MemoryRevision[] } {
  return { revisions: list(record(value, '记忆历史').revisions, '修订').map(parseMemoryRevision) }
}

export function parseMemoryDeleteResponse(value: unknown): { ok: true; archived: boolean; item?: MemoryItemSummary } {
  const data = record(value, '记忆删除结果')
  if (data.ok !== true) throw new MemoryContractError('记忆服务未确认删除。')
  const archived = boolean(data.archived, '归档结果')
  return { ok: true, archived, ...(data.item === undefined ? {} : { item: parseMemoryItemSummary(data.item) }) }
}

export function parseAccountTokenLimits(value: unknown): AccountTokenLimits {
  const data = record(value, '令牌限制')
  return {
    maxTokensPerUser: integer(data.maxTokensPerUser, '令牌上限', 1),
  }
}

export function parseAccountTokensResponse(value: unknown): { tokens: MemoryToken[]; limits: AccountTokenLimits } {
  const data = record(value, '令牌列表响应')
  return { tokens: list(data.tokens, '令牌').map(parseMemoryToken), limits: parseAccountTokenLimits(data.limits) }
}

export function parseMemoryTokensResponse(value: unknown): { tokens: MemoryToken[]; limits: MemoryLimits } {
  const data = record(value, '令牌列表响应')
  return { tokens: list(data.tokens, '令牌').map(parseMemoryToken), limits: parseMemoryLimits(data.limits) }
}

export function parseMemoryTokenResponse(value: unknown): { token: MemoryToken } {
  return { token: parseMemoryToken(record(value, '令牌响应').token) }
}
