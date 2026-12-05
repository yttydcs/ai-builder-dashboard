import type { TableSummary } from './table-contract'
import { parseTableSummary } from './table-contract'

export type MessageScope = 'personal' | 'project'

export const eventSourceKinds = ['custom', 'channel', 'system'] as const
export type EventSourceKind = (typeof eventSourceKinds)[number]

export const eventSourceKindLabels: Record<EventSourceKind, string> = {
  custom: '自定义主题',
  channel: '渠道入站',
  system: '系统事件',
}

export const eventTargetKinds = ['session', 'script', 'table', 'channel'] as const
export type EventTargetKind = (typeof eventTargetKinds)[number]

export const eventTargetKindLabels: Record<EventTargetKind, string> = {
  session: '唤醒会话',
  script: '执行脚本',
  table: '存入数据表格',
  channel: '转发到发送渠道',
}

export type EventTableWriteMode = 'append' | 'upsert'

export type EventTableColumnMapping = {
  columnId: string
  jsonPath: string
  relationKeyColumn?: string
}

export type EventFilterConfig = {
  keyword?: string
  fieldPath?: string
  equalsValue?: string
}

export type EventSource = {
  id: string
  scope: MessageScope
  projectId?: string
  ownerId: string
  name: string
  description: string
  kind: EventSourceKind
  channelId?: string
  channelName?: string
  channelProvider?: ChannelProvider
  subscriptionCount: number
  eventCount: number
  lastEventAt?: string
  createdAt: string
  updatedAt: string
}

export type EventSourcePermissions = {
  canEdit: boolean
  canEmit: boolean
}

export type EventSubscription = {
  id: string
  sourceId: string
  name?: string
  enabled: boolean
  targetKind: EventTargetKind
  targetId: string
  targetName?: string
  filter?: EventFilterConfig
  tableMode?: EventTableWriteMode
  upsertKeyColumn?: string
  columnMappings?: EventTableColumnMapping[]
  messageTemplate?: string
  to?: string
  status?: 'active' | 'paused_auth'
  createdAt: string
  updatedAt?: string
}

export type CreateEventSourceInput = {
  scope: MessageScope
  projectId?: string
  name: string
  description?: string
}

export type UpdateEventSourceInput = {
  name?: string
  description?: string
}

export type EmitEventInput = {
  summary: string
  sender?: string
  eventType?: string
  payload?: unknown
}

export type CreateEventSubscriptionInput = {
  name?: string
  enabled?: boolean
  targetKind: EventTargetKind
  targetId: string
  filter?: EventFilterConfig
  tableMode?: EventTableWriteMode
  upsertKeyColumn?: string
  columnMappings?: EventTableColumnMapping[]
  messageTemplate?: string
  targetConfig?: { to: string }
}

export type UpdateEventSubscriptionInput = {
  name?: string
  enabled?: boolean
  filter?: EventFilterConfig
  tableMode?: EventTableWriteMode
  upsertKeyColumn?: string
  columnMappings?: EventTableColumnMapping[]
  messageTemplate?: string
}

export type PlatformEvent = {
  id: string
  sourceId: string
  sourceName?: string
  eventType?: string
  summary: string
  sender?: string
  payload: unknown
  hopCount: number
  circuitBroken: boolean
  createdAt: string
}

export const eventDeliveryStatuses = ['pending', 'running', 'succeeded', 'failed', 'paused_auth', 'skipped'] as const
export type EventDeliveryStatus = (typeof eventDeliveryStatuses)[number]

export const eventDeliveryStatusLabels: Record<EventDeliveryStatus, string> = {
  pending: '待投递',
  running: '投递中',
  succeeded: '成功',
  failed: '失败',
  paused_auth: '授权暂停',
  skipped: '已跳过',
}

export type EventDelivery = {
  id: string
  eventId: string
  subscriptionId: string
  targetKind: EventTargetKind
  targetId: string
  targetName?: string
  status: EventDeliveryStatus
  attempts: number
  error?: string
  createdAt: string
  updatedAt?: string
  finishedAt?: string
}

export const channelProviders = ['webhook', 'feishu', 'dingtalk', 'email'] as const
export type ChannelProvider = (typeof channelProviders)[number]

export const channelProviderLabels: Record<ChannelProvider, string> = {
  webhook: 'HTTP Webhook',
  feishu: '飞书机器人',
  dingtalk: '钉钉机器人',
  email: '邮箱 (IMAP / SMTP)',
}

export const channelProviderDescriptions: Record<ChannelProvider, string> = {
  webhook: '接收外部系统 Webhook 回调，或向外推送 HTTP JSON 通知',
  feishu: '支持飞书长连接 Stream 接收消息与群机器人 Webhook 推送',
  dingtalk: '支持钉钉 Stream 模式免公网接入与群机器人通知推送',
  email: '通过 IMAP 监听收件箱入站消息，并通过 SMTP 自动发信',
}

export type ChannelConnectionStatus = 'connected' | 'connecting' | 'disconnected' | 'error' | 'idle'

export const channelConnectionStatusLabels: Record<ChannelConnectionStatus, string> = {
  connected: '已连接',
  connecting: '连接中',
  disconnected: '未连接',
  error: '连接异常',
  idle: '待机',
}

export type ChannelConfig = {
  // Webhook
  webhookUrl?: string
  secret?: string
  hasSecret?: boolean
  signatureHeader?: string
  // Feishu & DingTalk
  streamMode?: boolean
  appId?: string
  appSecret?: string
  hasAppSecret?: boolean
  botWebhookUrl?: string
  botSecret?: string
  hasBotSecret?: boolean
  // Email
  imapHost?: string
  imapPort?: number
  imapUser?: string
  imapPassword?: string
  hasImapPassword?: boolean
  imapTls?: boolean
  smtpHost?: string
  smtpPort?: number
  smtpUser?: string
  smtpPassword?: string
  hasSmtpPassword?: boolean
  smtpFrom?: string
  defaultTo?: string
}

export type MessageChannel = {
  id: string
  scope: MessageScope
  projectId?: string
  ownerId: string
  name: string
  description: string
  provider: ChannelProvider
  inboundEnabled: boolean
  outboundEnabled: boolean
  eventSourceId?: string
  webhookPath?: string
  config: ChannelConfig
  status: ChannelConnectionStatus
  connected: boolean
  lastReceivedAt?: string
  lastSentAt?: string
  lastError?: string
  version: number
  createdAt: string
  updatedAt: string
}

export type ChannelCreateInput = {
  scope: MessageScope
  projectId?: string
  name: string
  description?: string
  provider: ChannelProvider
  inboundEnabled: boolean
  outboundEnabled: boolean
  config?: ChannelConfig
}

export type ChannelUpdateInput = {
  expectedVersion?: number
  name?: string
  description?: string
  inboundEnabled?: boolean
  outboundEnabled?: boolean
  config?: ChannelConfig
}

export type ChannelTestInput = {
  text?: string
  to?: string
  subject?: string
}

export class MessageContractError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MessageContractError'
  }
}

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new MessageContractError(`${label}格式无效。`)
  }
  return value as Record<string, unknown>
}

function asString(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new MessageContractError(`${label}格式无效。`)
  return value
}

function asOptionalString(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  return asString(value, label)
}

function asIdentifier(value: unknown, label: string): string {
  const text = asString(value, label).trim()
  if (!text) throw new MessageContractError(`${label}缺失。`)
  return text
}

function asNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new MessageContractError(`${label}格式无效。`)
  }
  return value
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new MessageContractError(`${label}格式无效。`)
  return value
}

function parseProvider(value: unknown): ChannelProvider {
  const raw = asString(value, '渠道类型').trim().toLowerCase()
  if ((channelProviders as readonly string[]).includes(raw)) return raw as ChannelProvider
  throw new MessageContractError(`不支持的渠道类型：${raw}`)
}

function parseTargetKind(value: unknown): EventTargetKind {
  const raw = asString(value, '目标类型').trim().toLowerCase()
  if (raw === 'datatable' || raw === 'data_table') return 'table'
  if ((eventTargetKinds as readonly string[]).includes(raw)) return raw as EventTargetKind
  throw new MessageContractError(`不支持的订阅目标类型：${raw}`)
}

export function parseEventSource(value: unknown): EventSource {
  const data = asObject(value, '事件源')
  const scopeRaw = asString(data.scope ?? 'personal', '范围')
  if (scopeRaw !== 'personal' && scopeRaw !== 'project') throw new MessageContractError('事件源范围无效。')
  const kindRaw = asString(data.kind ?? (data.channelId ? 'channel' : 'custom'), '事件源类型')
  const kind: EventSourceKind = (eventSourceKinds as readonly string[]).includes(kindRaw) ? (kindRaw as EventSourceKind) : 'custom'
  const rawProvider = asOptionalString(data.channelProvider, '渠道类型')
  return {
    id: asIdentifier(data.id, '事件源 ID'),
    scope: scopeRaw,
    ...(asOptionalString(data.projectId, '项目 ID') ? { projectId: asOptionalString(data.projectId, '项目 ID') } : {}),
    ownerId: asOptionalString(data.ownerId, '所有者 ID') ?? '',
    name: asString(data.name, '事件源名称'),
    description: data.description === undefined || data.description === null ? '' : asString(data.description, '事件源说明'),
    kind,
    ...(asOptionalString(data.channelId, '渠道 ID') ? { channelId: asOptionalString(data.channelId, '渠道 ID') } : {}),
    ...(asOptionalString(data.channelName, '渠道名称') ? { channelName: asOptionalString(data.channelName, '渠道名称') } : {}),
    ...(rawProvider && (channelProviders as readonly string[]).includes(rawProvider)
      ? { channelProvider: rawProvider as ChannelProvider }
      : {}),
    subscriptionCount: data.subscriptionCount === undefined ? 0 : asNumber(data.subscriptionCount, '订阅数'),
    eventCount: data.eventCount === undefined ? 0 : asNumber(data.eventCount, '事件数'),
    ...(asOptionalString(data.lastEventAt, '最近事件时间') ? { lastEventAt: asOptionalString(data.lastEventAt, '最近事件时间') } : {}),
    createdAt: asOptionalString(data.createdAt, '创建时间') ?? '',
    updatedAt: asOptionalString(data.updatedAt, '更新时间') ?? '',
  }
}

export function parseEventSubscription(value: unknown): EventSubscription {
  const data = asObject(value, '事件订阅')
  const filterObj = data.filter && typeof data.filter === 'object' && !Array.isArray(data.filter)
    ? (data.filter as Record<string, unknown>)
    : undefined
  const filter: EventFilterConfig | undefined = filterObj
    ? {
        ...(asOptionalString(filterObj.keyword, '关键词') ? { keyword: asOptionalString(filterObj.keyword, '关键词') } : {}),
        ...(asOptionalString(filterObj.fieldPath, '字段路径') ? { fieldPath: asOptionalString(filterObj.fieldPath, '字段路径') } : {}),
        ...(asOptionalString(filterObj.equalsValue, '匹配值') ? { equalsValue: asOptionalString(filterObj.equalsValue, '匹配值') } : {}),
      }
    : undefined
  const rawMappings = data.columnMappings === undefined || data.columnMappings === null
    ? undefined
    : asArray(data.columnMappings, '列映射').map((entry) => {
        const obj = asObject(entry, '列映射项')
        return {
          columnId: asIdentifier(obj.columnId, '列 ID'),
          jsonPath: asString(obj.jsonPath ?? '', 'JSON 路径'),
          ...(asOptionalString(obj.relationKeyColumn, '关联键列') ? { relationKeyColumn: asOptionalString(obj.relationKeyColumn, '关联键列') } : {}),
        }
      })
  const rawTableMode = asOptionalString(data.tableMode, '表格写入模式')
  const tableMode: EventTableWriteMode | undefined = rawTableMode === 'upsert' ? 'upsert' : rawTableMode === 'append' ? 'append' : undefined
  const statusRaw = asOptionalString(data.status, '订阅状态')
  const to = asOptionalString(data.to, '接收目标')
  return {
    id: asIdentifier(data.id, '订阅 ID'),
    sourceId: asIdentifier(data.sourceId, '事件源 ID'),
    ...(asOptionalString(data.name, '订阅名称') ? { name: asOptionalString(data.name, '订阅名称') } : {}),
    enabled: data.enabled === undefined ? true : Boolean(data.enabled),
    targetKind: parseTargetKind(data.targetKind ?? data.kind),
    targetId: asIdentifier(data.targetId, '目标 ID'),
    ...(asOptionalString(data.targetName, '目标名称') ? { targetName: asOptionalString(data.targetName, '目标名称') } : {}),
    ...(filter && (filter.keyword || filter.fieldPath || filter.equalsValue) ? { filter } : {}),
    ...(tableMode ? { tableMode } : {}),
    ...(asOptionalString(data.upsertKeyColumn, '唯一键列') ? { upsertKeyColumn: asOptionalString(data.upsertKeyColumn, '唯一键列') } : {}),
    ...(rawMappings ? { columnMappings: rawMappings } : {}),
    ...(asOptionalString(data.messageTemplate, '消息模板') ? { messageTemplate: asOptionalString(data.messageTemplate, '消息模板') } : {}),
    ...(to ? { to } : {}),
    ...(statusRaw === 'paused_auth' ? { status: 'paused_auth' as const } : { status: 'active' as const }),
    createdAt: asOptionalString(data.createdAt, '创建时间') ?? '',
    ...(asOptionalString(data.updatedAt, '更新时间') ? { updatedAt: asOptionalString(data.updatedAt, '更新时间') } : {}),
  }
}

export function parsePlatformEvent(value: unknown): PlatformEvent {
  const data = asObject(value, '平台事件')
  return {
    id: asIdentifier(data.id, '事件 ID'),
    sourceId: asIdentifier(data.sourceId, '事件源 ID'),
    ...(asOptionalString(data.sourceName, '事件源名称') ? { sourceName: asOptionalString(data.sourceName, '事件源名称') } : {}),
    ...(asOptionalString(data.eventType, '事件类型') ? { eventType: asOptionalString(data.eventType, '事件类型') } : {}),
    summary: asOptionalString(data.summary, '事件摘要') ?? '（无摘要）',
    ...(asOptionalString(data.sender, '发送者') ? { sender: asOptionalString(data.sender, '发送者') } : {}),
    payload: data.payload === undefined ? {} : data.payload,
    hopCount: data.hopCount === undefined ? 0 : asNumber(data.hopCount, '传播跳数'),
    circuitBroken: Boolean(data.circuitBroken),
    createdAt: asOptionalString(data.createdAt, '触发时间') ?? '',
  }
}

export function parseEventDelivery(value: unknown): EventDelivery {
  const data = asObject(value, '事件投递记录')
  const rawStatus = asString(data.status ?? 'pending', '投递状态').trim().toLowerCase()
  const status: EventDeliveryStatus = (eventDeliveryStatuses as readonly string[]).includes(rawStatus)
    ? (rawStatus as EventDeliveryStatus)
    : 'pending'
  return {
    id: asIdentifier(data.id, '投递 ID'),
    eventId: asIdentifier(data.eventId, '事件 ID'),
    subscriptionId: asIdentifier(data.subscriptionId, '订阅 ID'),
    targetKind: parseTargetKind(data.targetKind ?? 'session'),
    targetId: asIdentifier(data.targetId, '目标 ID'),
    ...(asOptionalString(data.targetName, '目标名称') ? { targetName: asOptionalString(data.targetName, '目标名称') } : {}),
    status,
    attempts: data.attempts === undefined ? 1 : asNumber(data.attempts, '尝试次数'),
    ...(asOptionalString(data.error ?? data.errorMessage, '错误信息')
      ? { error: asOptionalString(data.error ?? data.errorMessage, '错误信息') }
      : {}),
    createdAt: asOptionalString(data.createdAt, '创建时间') ?? '',
    ...(asOptionalString(data.updatedAt, '更新时间') ? { updatedAt: asOptionalString(data.updatedAt, '更新时间') } : {}),
    ...(asOptionalString(data.finishedAt, '完成时间') ? { finishedAt: asOptionalString(data.finishedAt, '完成时间') } : {}),
  }
}

export function parseChannelConfig(value: unknown): ChannelConfig {
  if (value === undefined || value === null) return {}
  const data = asObject(value, '渠道配置')
  const port = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  return {
    ...(asOptionalString(data.webhookUrl, 'Webhook 地址') ? { webhookUrl: asOptionalString(data.webhookUrl, 'Webhook 地址') } : {}),
    ...(asOptionalString(data.secret, '密钥') ? { secret: asOptionalString(data.secret, '密钥') } : {}),
    ...(data.hasSecret === undefined ? {} : { hasSecret: Boolean(data.hasSecret) }),
    ...(asOptionalString(data.signatureHeader, '签名请求头') ? { signatureHeader: asOptionalString(data.signatureHeader, '签名请求头') } : {}),
    ...(data.streamMode === undefined ? {} : { streamMode: Boolean(data.streamMode) }),
    ...(asOptionalString(data.appId, 'App ID') ? { appId: asOptionalString(data.appId, 'App ID') } : {}),
    ...(asOptionalString(data.appSecret, 'App Secret') ? { appSecret: asOptionalString(data.appSecret, 'App Secret') } : {}),
    ...(data.hasAppSecret === undefined ? {} : { hasAppSecret: Boolean(data.hasAppSecret) }),
    ...(asOptionalString(data.botWebhookUrl, '群机器人 Webhook') ? { botWebhookUrl: asOptionalString(data.botWebhookUrl, '群机器人 Webhook') } : {}),
    ...(asOptionalString(data.botSecret, '群机器人签名密钥') ? { botSecret: asOptionalString(data.botSecret, '群机器人签名密钥') } : {}),
    ...(data.hasBotSecret === undefined ? {} : { hasBotSecret: Boolean(data.hasBotSecret) }),
    ...(asOptionalString(data.imapHost, 'IMAP 主机') ? { imapHost: asOptionalString(data.imapHost, 'IMAP 主机') } : {}),
    ...(port(data.imapPort) !== undefined ? { imapPort: port(data.imapPort) } : {}),
    ...(asOptionalString(data.imapUser, 'IMAP 用户名') ? { imapUser: asOptionalString(data.imapUser, 'IMAP 用户名') } : {}),
    ...(asOptionalString(data.imapPassword, 'IMAP 密码') ? { imapPassword: asOptionalString(data.imapPassword, 'IMAP 密码') } : {}),
    ...(data.hasImapPassword === undefined ? {} : { hasImapPassword: Boolean(data.hasImapPassword) }),
    ...(data.imapTls === undefined ? {} : { imapTls: Boolean(data.imapTls) }),
    ...(asOptionalString(data.smtpHost, 'SMTP 主机') ? { smtpHost: asOptionalString(data.smtpHost, 'SMTP 主机') } : {}),
    ...(port(data.smtpPort) !== undefined ? { smtpPort: port(data.smtpPort) } : {}),
    ...(asOptionalString(data.smtpUser, 'SMTP 用户名') ? { smtpUser: asOptionalString(data.smtpUser, 'SMTP 用户名') } : {}),
    ...(asOptionalString(data.smtpPassword, 'SMTP 密码') ? { smtpPassword: asOptionalString(data.smtpPassword, 'SMTP 密码') } : {}),
    ...(data.hasSmtpPassword === undefined ? {} : { hasSmtpPassword: Boolean(data.hasSmtpPassword) }),
    ...(asOptionalString(data.smtpFrom, '发件人邮箱') ? { smtpFrom: asOptionalString(data.smtpFrom, '发件人邮箱') } : {}),
    ...(asOptionalString(data.defaultTo, '默认收件人') ? { defaultTo: asOptionalString(data.defaultTo, '默认收件人') } : {}),
  }
}

export function parseMessageChannel(value: unknown): MessageChannel {
  const data = asObject(value, '收发渠道')
  const scopeRaw = asString(data.scope ?? 'personal', '范围')
  if (scopeRaw !== 'personal' && scopeRaw !== 'project') throw new MessageContractError('渠道范围无效。')
  const id = asIdentifier(data.id, '渠道 ID')
  const connected = Boolean(data.connected || data.status === 'connected')
  const rawStatus = asOptionalString(data.status, '连接状态') ?? (connected ? 'connected' : 'idle')
  const status: ChannelConnectionStatus = ['connected', 'connecting', 'disconnected', 'error', 'idle'].includes(rawStatus)
    ? (rawStatus as ChannelConnectionStatus)
    : 'idle'
  return {
    id,
    scope: scopeRaw,
    ...(asOptionalString(data.projectId, '项目 ID') ? { projectId: asOptionalString(data.projectId, '项目 ID') } : {}),
    ownerId: asOptionalString(data.ownerId, '所有者 ID') ?? '',
    name: asString(data.name, '渠道名称'),
    description: data.description === undefined || data.description === null ? '' : asString(data.description, '渠道说明'),
    provider: parseProvider(data.provider),
    inboundEnabled: Boolean(data.inboundEnabled),
    outboundEnabled: Boolean(data.outboundEnabled),
    ...(asOptionalString(data.eventSourceId, '绑定事件源') ? { eventSourceId: asOptionalString(data.eventSourceId, '绑定事件源') } : {}),
    webhookPath: asOptionalString(data.webhookPath, 'Webhook 路径') ?? `/api/v1/hooks/${encodeURIComponent(id)}`,
    config: parseChannelConfig(data.config),
    status,
    connected,
    ...(asOptionalString(data.lastReceivedAt, '最近接收时间') ? { lastReceivedAt: asOptionalString(data.lastReceivedAt, '最近接收时间') } : {}),
    ...(asOptionalString(data.lastSentAt, '最近发送时间') ? { lastSentAt: asOptionalString(data.lastSentAt, '最近发送时间') } : {}),
    ...(asOptionalString(data.lastError, '最近错误') ? { lastError: asOptionalString(data.lastError, '最近错误') } : {}),
    version: data.version === undefined ? 1 : asNumber(data.version, '版本'),
    createdAt: asOptionalString(data.createdAt, '创建时间') ?? '',
    updatedAt: asOptionalString(data.updatedAt, '更新时间') ?? '',
  }
}

export function parseStandardTableResult(value: unknown): { table: TableSummary; subscription: EventSubscription } {
  const data = asObject(value, '标准消息表结果')
  return {
    table: parseTableSummary(data.table),
    subscription: parseEventSubscription(data.subscription),
  }
}

export function buildChannelHookUrl(origin: string, channel: Pick<MessageChannel, 'id' | 'webhookPath'>): string {
  const base = origin.replace(/\/+$/, '')
  const path = channel.webhookPath || `/api/v1/hooks/${encodeURIComponent(channel.id)}`
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}
