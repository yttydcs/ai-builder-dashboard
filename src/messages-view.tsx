import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  AlertTriangle,
  Bell,
  Check,
  Copy,
  FileCode2,
  GitBranch,
  Mail,
  Menu,
  MessageSquare,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Table2,
  Terminal,
  Trash2,
  Webhook,
  Zap,
} from 'lucide-react'
import type { PlatformApi } from './api'
import { CheckboxControl, FieldHelpTooltip, FormField, SwitchControl } from './form-controls'
import {
  buildChannelHookUrl,
  channelConnectionStatusLabels,
  channelProviderDescriptions,
  channelProviderLabels,
  channelProviders,
  eventDeliveryStatusLabels,
  eventSourceKindLabels,
  eventTargetKindLabels,
} from './message-contract'
import type {
  ChannelConfig,
  ChannelProvider,
  CreateEventSubscriptionInput,
  EventDelivery,
  EventSource,
  EventSubscription,
  EventTableColumnMapping,
  EventTableWriteMode,
  EventTargetKind,
  MessageChannel,
  MessageScope,
  PlatformEvent,
} from './message-contract'
import type { ScriptSummary } from './script-contract'
import { SelectControl } from './select-control'
import type { ChoiceOption } from './select-control'
import type { TableColumn, TableSummary } from './table-contract'
import { EnsureToastProvider, useToast } from './toast'
import type { Project, Session } from './types'
import { Button, ConfirmDialog, Modal, Notice, time } from './ui'
import { errorMessage } from './use-platform'
import './messages.css'

function ProviderIcon({ provider, size = 15 }: { provider: ChannelProvider; size?: number }) {
  switch (provider) {
    case 'webhook':
      return <Webhook size={size} aria-hidden="true" />
    case 'feishu':
      return <MessageSquare size={size} aria-hidden="true" />
    case 'dingtalk':
      return <Send size={size} aria-hidden="true" />
    case 'email':
      return <Mail size={size} aria-hidden="true" />
  }
}

function TargetIcon({ kind, size = 14 }: { kind: EventTargetKind; size?: number }) {
  switch (kind) {
    case 'session':
      return <MessageSquare size={size} aria-hidden="true" />
    case 'script':
      return <FileCode2 size={size} aria-hidden="true" />
    case 'table':
      return <Table2 size={size} aria-hidden="true" />
    case 'channel':
      return <Send size={size} aria-hidden="true" />
  }
}

type Props = {
  api: PlatformApi
  active: boolean
  tab: 'sources' | 'channels'
  projects?: readonly Project[]
  sessions?: readonly Session[]
  tables?: readonly TableSummary[]
  onOpenDrawer?: () => void
  onTablesChanged?: () => void
}

export function MessagesView(props: Props) {
  return (
    <EnsureToastProvider>
      <MessagesViewInner {...props} />
    </EnsureToastProvider>
  )
}

function CreateEventSourceModal({
  api,
  projects,
  onClose,
  onCreated,
}: {
  api: PlatformApi
  projects: readonly Project[]
  onClose: () => void
  onCreated: (source: EventSource) => void
}) {
  const formId = useId()
  const writableProjects = useMemo(
    () => projects.filter((p) => ['owner', 'admin', 'editor'].includes(p.myRole)),
    [projects],
  )
  const [scopeKey, setScopeKey] = useState<string>('personal')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const scopeOptions: ChoiceOption<string>[] = useMemo(
    () => [
      { value: 'personal', label: '个人事件源' },
      ...writableProjects.map((p) => ({ value: `project:${p.id}`, label: `项目 · ${p.name}` })),
    ],
    [writableProjects],
  )

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const trimmed = name.trim()
    if (!trimmed) {
      setError('请填写事件源名称。')
      return
    }
    const isProject = scopeKey.startsWith('project:')
    const projectId = isProject ? scopeKey.slice('project:'.length) : undefined
    setBusy(true)
    setError(null)
    try {
      const res = await api.createEventSource({
        scope: isProject ? 'project' : 'personal',
        ...(projectId ? { projectId } : {}),
        name: trimmed,
        ...(description.trim() ? { description: description.trim() } : {}),
      })
      onCreated(res.source)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="新建事件源" close={onClose} preventClose={busy}>
      <form className="dialog-body" onSubmit={(event) => void handleSubmit(event)}>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <FormField label="归属空间" required>
          <SelectControl label="归属空间" value={scopeKey} options={scopeOptions} disabled={busy} onChange={setScopeKey} />
        </FormField>
        <FormField label="事件源名称" htmlFor={`${formId}-name`} required>
          <input
            id={`${formId}-name`}
            autoFocus
            required
            maxLength={120}
            placeholder="例如：CI 构建失败告警、订单入库事件"
            value={name}
            disabled={busy}
            onChange={(event) => { setName(event.target.value); setError(null) }}
          />
        </FormField>
        <FormField label="说明" htmlFor={`${formId}-desc`}>
          <input
            id={`${formId}-desc`}
            maxLength={240}
            placeholder="可选，简述事件来源与用途"
            value={description}
            disabled={busy}
            onChange={(event) => setDescription(event.target.value)}
          />
        </FormField>
        <div className="dialog-actions">
          <Button variant="quiet" disabled={busy} onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
            {busy ? '创建中…' : '创建事件源'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function AddSubscriptionModal({
  api,
  source,
  sessions,
  scripts,
  tables,
  outboundChannels,
  onClose,
  onCreated,
  onStandardTableCreated,
}: {
  api: PlatformApi
  source: EventSource
  sessions: readonly Session[]
  scripts: readonly ScriptSummary[]
  tables: readonly TableSummary[]
  outboundChannels: readonly MessageChannel[]
  onClose: () => void
  onCreated: (sub: EventSubscription) => void
  onStandardTableCreated: (res: { table: TableSummary; subscription: EventSubscription }) => void
}) {
  const formId = useId()
  const [targetKind, setTargetKind] = useState<EventTargetKind>('session')
  const [targetId, setTargetId] = useState('')
  const [name, setName] = useState('')

  // DataTable options
  const [tableStrategy, setTableStrategy] = useState<'standard' | 'existing'>('standard')
  const [tableMode, setTableMode] = useState<EventTableWriteMode>('append')
  const [upsertKeyColumn, setUpsertKeyColumn] = useState('')
  const [selectedTableColumns, setSelectedTableColumns] = useState<TableColumn[]>([])
  const [mappings, setMappings] = useState<Array<{ key: string; columnId: string; jsonPath: string; relationKeyColumn: string }>>([])

  // Outbound Channel template
  const [messageTemplate, setMessageTemplate] = useState('【{{source}}】{{summary}}')
  const [channelTo, setChannelTo] = useState('')

  // Optional simple filter
  const [keyword, setKeyword] = useState('')
  const [fieldPath, setFieldPath] = useState('')
  const [equalsValue, setEqualsValue] = useState('')

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Load columns when an existing table is selected
  useEffect(() => {
    if (targetKind !== 'table' || tableStrategy !== 'existing' || !targetId) {
      setSelectedTableColumns([])
      return
    }
    const local = tables.find((t) => t.id === targetId)
    if (local && local.columns.length > 0) setSelectedTableColumns(local.columns)
    const controller = new AbortController()
    void api.table(targetId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setSelectedTableColumns(res.table.columns)
      })
      .catch(() => {
        // Keep local columns if available.
      })
    return () => controller.abort()
  }, [api, targetKind, tableStrategy, targetId, tables])

  const sessionOptions = useMemo<ChoiceOption<string>[]>(
    () =>
      sessions
        .filter((s) => !s.archivedAt)
        .map((s) => ({ value: s.id, label: s.title, description: s.cwd })),
    [sessions],
  )
  const scriptOptions = useMemo<ChoiceOption<string>[]>(
    () => scripts.map((s) => ({ value: s.id, label: s.name, description: s.description || s.runtime })),
    [scripts],
  )
  const tableOptions = useMemo<ChoiceOption<string>[]>(
    () => tables.map((t) => ({ value: t.id, label: t.name, description: t.scope === 'personal' ? '个人表格' : '项目表格' })),
    [tables],
  )
  const channelOptions = useMemo<ChoiceOption<string>[]>(
    () => outboundChannels.map((c) => ({ value: c.id, label: c.name, description: channelProviderLabels[c.provider] })),
    [outboundChannels],
  )
  const uniqueColumnOptions = useMemo<ChoiceOption<string>[]>(
    () =>
      selectedTableColumns
        .filter((col) => col.unique || col.type === 'primary_text')
        .map((col) => ({ value: col.id, label: col.name })),
    [selectedTableColumns],
  )
  const writableColumns = useMemo(
    () => selectedTableColumns.filter((col) => col.type !== 'lookup'),
    [selectedTableColumns],
  )

  async function handleOneClickStandardTable() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.createStandardMessageTable(source.id)
      onStandardTableCreated(res)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (targetKind === 'table' && tableStrategy === 'standard') {
      await handleOneClickStandardTable()
      return
    }
    if (!targetId) {
      setError(`请选择目标${eventTargetKindLabels[targetKind]}。`)
      return
    }
    if (targetKind === 'table' && tableMode === 'upsert' && !upsertKeyColumn) {
      setError('Upsert 模式必须选择用于去重匹配的唯一列。')
      return
    }

    const filter =
      keyword.trim() || fieldPath.trim()
        ? {
            ...(keyword.trim() ? { keyword: keyword.trim() } : {}),
            ...(fieldPath.trim() ? { fieldPath: fieldPath.trim(), equalsValue: equalsValue.trim() } : {}),
          }
        : undefined

    const columnMappings: EventTableColumnMapping[] = mappings
      .filter((m) => m.columnId && m.jsonPath.trim())
      .map((m) => ({
        columnId: m.columnId,
        jsonPath: m.jsonPath.trim(),
        ...(m.relationKeyColumn.trim() ? { relationKeyColumn: m.relationKeyColumn.trim() } : {}),
      }))

    const payload: CreateEventSubscriptionInput = {
      ...(name.trim() ? { name: name.trim() } : {}),
      enabled: true,
      targetKind,
      targetId,
      ...(filter ? { filter } : {}),
      ...(targetKind === 'table'
        ? {
            tableMode,
            ...(tableMode === 'upsert' && upsertKeyColumn ? { upsertKeyColumn } : {}),
            ...(columnMappings.length > 0 ? { columnMappings } : {}),
          }
        : {}),
      ...(targetKind === 'channel' && messageTemplate.trim() ? { messageTemplate: messageTemplate.trim() } : {}),
      ...(targetKind === 'channel' && channelTo.trim() ? { targetConfig: { to: channelTo.trim() } } : {}),
    }

    setBusy(true)
    setError(null)
    try {
      const res = await api.createEventSubscription(source.id, payload)
      onCreated(res.subscription)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`添加订阅 · ${source.name}`} wide close={onClose} preventClose={busy}>
      <form className="dialog-body" onSubmit={(event) => void handleSubmit(event)}>
        {error ? <Notice tone="error">{error}</Notice> : null}

        <FormField label="订阅目标类型" required>
          <div className="segment-control" role="group" aria-label="订阅目标类型">
            {(['session', 'script', 'table', 'channel'] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                className={targetKind === kind ? 'is-active' : undefined}
                aria-pressed={targetKind === kind}
                disabled={busy}
                onClick={() => {
                  setTargetKind(kind)
                  setTargetId('')
                  setError(null)
                }}
              >
                <TargetIcon kind={kind} size={13} />
                <span>{eventTargetKindLabels[kind]}</span>
              </button>
            ))}
          </div>
        </FormField>

        {targetKind === 'session' ? (
          <FormField label="目标会话" required>
            {sessionOptions.length > 0 ? (
              <SelectControl label="目标会话" placeholder="选择要唤醒的会话…" value={targetId} options={sessionOptions} disabled={busy} onChange={setTargetId} />
            ) : (
              <Notice tone="info">暂无活跃会话可供唤醒。</Notice>
            )}
          </FormField>
        ) : null}

        {targetKind === 'script' ? (
          <FormField label="目标托管脚本" required>
            {scriptOptions.length > 0 ? (
              <SelectControl label="目标托管脚本" placeholder="选择要执行的脚本…" value={targetId} options={scriptOptions} disabled={busy} onChange={setTargetId} />
            ) : (
              <Notice tone="info">暂无可用脚本，请先在「脚本」模块创建。</Notice>
            )}
          </FormField>
        ) : null}

        {targetKind === 'table' ? (
          <>
            <FormField label="入库方式">
              <div className="segment-control" role="group" aria-label="数据表格入库方式">
                <button
                  type="button"
                  className={tableStrategy === 'standard' ? 'is-active' : undefined}
                  aria-pressed={tableStrategy === 'standard'}
                  disabled={busy}
                  onClick={() => { setTableStrategy('standard'); setError(null) }}
                >
                  <Sparkles size={13} aria-hidden="true" />
                  <span>一键新建并存入标准消息表</span>
                </button>
                <button
                  type="button"
                  className={tableStrategy === 'existing' ? 'is-active' : undefined}
                  aria-pressed={tableStrategy === 'existing'}
                  disabled={busy}
                  onClick={() => { setTableStrategy('existing'); setError(null) }}
                >
                  <Table2 size={13} aria-hidden="true" />
                  <span>映射到已有数据表格</span>
                </button>
              </div>
            </FormField>

            {tableStrategy === 'standard' ? (
              <Notice tone="info">
                自动在当前空间创建含「消息摘要 / 发送者 / 来源渠道 / 时间 / 原始 JSON」的标准消息表，并立即绑定实时入库订阅。
              </Notice>
            ) : (
              <>
                <div className="messages-form-grid">
                  <FormField label="目标数据表格" required>
                    {tableOptions.length > 0 ? (
                      <SelectControl
                        label="目标数据表格"
                        placeholder="选择已有数据表格…"
                        value={targetId}
                        options={tableOptions}
                        disabled={busy}
                        onChange={(next) => {
                          setTargetId(next)
                          setUpsertKeyColumn('')
                          setMappings([])
                        }}
                      />
                    ) : (
                      <Notice tone="info">暂无已有数据表格，可使用「一键新建标准消息表」。</Notice>
                    )}
                  </FormField>
                  <FormField label="写入模式">
                    <div className="segment-control" role="group" aria-label="写入模式">
                      <button
                        type="button"
                        className={tableMode === 'append' ? 'is-active' : undefined}
                        aria-pressed={tableMode === 'append'}
                        disabled={busy}
                        onClick={() => setTableMode('append')}
                      >
                        追加 (append)
                      </button>
                      <button
                        type="button"
                        className={tableMode === 'upsert' ? 'is-active' : undefined}
                        aria-pressed={tableMode === 'upsert'}
                        disabled={busy}
                        onClick={() => setTableMode('upsert')}
                      >
                        去重更新 (upsert)
                      </button>
                    </div>
                  </FormField>
                </div>

                {tableMode === 'upsert' && targetId ? (
                  <FormField label="唯一匹配列 (Upsert Key)" required>
                    <SelectControl
                      label="唯一匹配列"
                      placeholder="选择唯一列…"
                      value={upsertKeyColumn}
                      options={uniqueColumnOptions}
                      disabled={busy}
                      onChange={setUpsertKeyColumn}
                    />
                  </FormField>
                ) : null}

                {targetId && writableColumns.length > 0 ? (
                  <FormField label="字段 JSON-Path 映射（可选）" hint="例如将 $.payload.orderId 映射到表格列，关联列可填写目标表匹配键">
                    <div className="messages-mapping-rows">
                      {mappings.map((row, idx) => {
                        const col = writableColumns.find((c) => c.id === row.columnId)
                        return (
                          <div className="messages-mapping-row" key={row.key}>
                            <select
                              aria-label={`映射 ${idx + 1} 目标列`}
                              value={row.columnId}
                              disabled={busy}
                              onChange={(event) =>
                                setMappings((list) => list.map((m) => (m.key === row.key ? { ...m, columnId: event.target.value } : m)))
                              }
                            >
                              {writableColumns.map((c) => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                              ))}
                            </select>
                            <input
                              aria-label={`映射 ${idx + 1} JSON 路径`}
                              className="mono"
                              placeholder="$.payload.title"
                              value={row.jsonPath}
                              disabled={busy}
                              onChange={(event) =>
                                setMappings((list) => list.map((m) => (m.key === row.key ? { ...m, jsonPath: event.target.value } : m)))
                              }
                            />
                            <input
                              aria-label={`映射 ${idx + 1} 关联键列`}
                              placeholder={col?.type === 'relation' ? '目标表匹配列名' : '关联键（仅关联列）'}
                              value={row.relationKeyColumn}
                              disabled={busy || col?.type !== 'relation'}
                              onChange={(event) =>
                                setMappings((list) => list.map((m) => (m.key === row.key ? { ...m, relationKeyColumn: event.target.value } : m)))
                              }
                            />
                            <Button
                              variant="quiet"
                              size="sm"
                              className="icon-button"
                              aria-label={`移除映射 ${idx + 1}`}
                              disabled={busy}
                              onClick={() => setMappings((list) => list.filter((m) => m.key !== row.key))}
                            >
                              <Trash2 size={13} />
                            </Button>
                          </div>
                        )
                      })}
                      <div>
                        <Button
                          variant="quiet"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            setMappings((list) => [
                              ...list,
                              {
                                key: `map-${Date.now()}-${list.length}`,
                                columnId: writableColumns[0]?.id ?? '',
                                jsonPath: '$.summary',
                                relationKeyColumn: '',
                              },
                            ])
                          }
                        >
                          <Plus size={13} />添加列映射
                        </Button>
                      </div>
                    </div>
                  </FormField>
                ) : null}
              </>
            )}
          </>
        ) : null}

        {targetKind === 'channel' ? (
          <>
            <FormField label="目标发送渠道" required>
              {channelOptions.length > 0 ? (
                <SelectControl label="目标发送渠道" placeholder="选择启用了发送的渠道…" value={targetId} options={channelOptions} disabled={busy} onChange={(value) => {
                  setTargetId(value)
                  setChannelTo('')
                }} />
              ) : (
                <Notice tone="info">暂无启用了「发送消息」的渠道，请先在「收发渠道」创建或开启发送。</Notice>
              )}
            </FormField>
            <FormField label="接收目标覆盖 (可选)" htmlFor={`${formId}-channel-to`} hint="留空时使用渠道默认目标">
              <input
                id={`${formId}-channel-to`}
                type="text"
                value={channelTo}
                disabled={busy}
                onChange={(event) => setChannelTo(event.target.value)}
              />
            </FormField>
            <FormField label="消息模板（可选）" htmlFor={`${formId}-tpl`} hint="支持 {{source}}、{{summary}}、{{sender}} 占位符">
              <textarea
                id={`${formId}-tpl`}
                className="table-drawer-textarea"
                rows={3}
                value={messageTemplate}
                disabled={busy}
                onChange={(event) => setMessageTemplate(event.target.value)}
              />
            </FormField>
          </>
        ) : null}

        {!(targetKind === 'table' && tableStrategy === 'standard') ? (
          <>
            <FormField label="订阅备注名称（可选）" htmlFor={`${formId}-subname`}>
              <input
                id={`${formId}-subname`}
                placeholder="例如：仅转发严重告警"
                value={name}
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
              />
            </FormField>

            <div className="messages-form-grid">
              <FormField label="关键词过滤（可选）" htmlFor={`${formId}-kw`}>
                <input
                  id={`${formId}-kw`}
                  placeholder="摘要或内容包含此关键词时触发"
                  value={keyword}
                  disabled={busy}
                  onChange={(event) => setKeyword(event.target.value)}
                />
              </FormField>
              <FormField label="JSON 字段等值匹配（可选）" htmlFor={`${formId}-fp`}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    id={`${formId}-fp`}
                    aria-label="过滤 JSON 字段路径"
                    className="mono"
                    placeholder="$.level"
                    value={fieldPath}
                    disabled={busy}
                    onChange={(event) => setFieldPath(event.target.value)}
                  />
                  <input
                    aria-label="过滤等值目标"
                    placeholder="error"
                    value={equalsValue}
                    disabled={busy}
                    onChange={(event) => setEqualsValue(event.target.value)}
                  />
                </div>
              </FormField>
            </div>
          </>
        ) : null}

        <div className="dialog-actions">
          <Button variant="quiet" disabled={busy} onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy
              ? '处理中…'
              : targetKind === 'table' && tableStrategy === 'standard'
                ? '一键新建标准消息表'
                : '添加订阅'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function EmitTestEventModal({
  api,
  source,
  onClose,
  onEmitted,
}: {
  api: PlatformApi
  source: EventSource
  onClose: () => void
  onEmitted: (event: PlatformEvent) => void
}) {
  const formId = useId()
  const [summary, setSummary] = useState('')
  const [sender, setSender] = useState('dashboard-test')
  const [payloadText, setPayloadText] = useState('{\n  "level": "info",\n  "message": "hello"\n}')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!summary.trim()) {
      setError('请填写事件摘要。')
      return
    }
    let payload: unknown = {}
    if (payloadText.trim()) {
      try {
        payload = JSON.parse(payloadText)
      } catch {
        setError('Payload 必须为合法 JSON。')
        return
      }
    }
    setBusy(true)
    setError(null)
    try {
      const res = await api.emitEvent(source.id, {
        summary: summary.trim(),
        ...(sender.trim() ? { sender: sender.trim() } : {}),
        payload,
      })
      onEmitted(res.event)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`发送测试事件 · ${source.name}`} close={onClose} preventClose={busy}>
      <form className="dialog-body" onSubmit={(event) => void handleSubmit(event)}>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <FormField label="事件摘要" htmlFor={`${formId}-summary`} required>
          <input
            id={`${formId}-summary`}
            autoFocus
            required
            placeholder="例如：构建失败 #1024"
            value={summary}
            disabled={busy}
            onChange={(event) => { setSummary(event.target.value); setError(null) }}
          />
        </FormField>
        <FormField label="发送者" htmlFor={`${formId}-sender`}>
          <input
            id={`${formId}-sender`}
            value={sender}
            disabled={busy}
            onChange={(event) => setSender(event.target.value)}
          />
        </FormField>
        <FormField label="JSON Payload" htmlFor={`${formId}-payload`}>
          <textarea
            id={`${formId}-payload`}
            className="table-drawer-textarea table-drawer-json"
            rows={5}
            value={payloadText}
            disabled={busy}
            onChange={(event) => { setPayloadText(event.target.value); setError(null) }}
          />
        </FormField>
        <div className="dialog-actions">
          <Button variant="quiet" disabled={busy} onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={busy || !summary.trim()}>
            <Zap size={14} />{busy ? '发送中…' : '发送测试事件'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function CreateChannelModal({
  api,
  projects,
  onClose,
  onCreated,
}: {
  api: PlatformApi
  projects: readonly Project[]
  onClose: () => void
  onCreated: (channel: MessageChannel) => void
}) {
  const formId = useId()
  const writableProjects = useMemo(
    () => projects.filter((p) => ['owner', 'admin', 'editor'].includes(p.myRole)),
    [projects],
  )
  const [scopeKey, setScopeKey] = useState('personal')
  const [provider, setProvider] = useState<ChannelProvider>('webhook')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [inboundEnabled, setInboundEnabled] = useState(true)
  const [outboundEnabled, setOutboundEnabled] = useState(true)
  const [streamMode, setStreamMode] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const scopeOptions: ChoiceOption<string>[] = useMemo(
    () => [
      { value: 'personal', label: '个人渠道' },
      ...writableProjects.map((p) => ({ value: `project:${p.id}`, label: `项目 · ${p.name}` })),
    ],
    [writableProjects],
  )

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!name.trim()) {
      setError('请填写渠道名称。')
      return
    }
    if (!inboundEnabled && !outboundEnabled) {
      setError('请至少启用「接收消息」或「发送消息」之一。')
      return
    }
    const isProject = scopeKey.startsWith('project:')
    const projectId = isProject ? scopeKey.slice('project:'.length) : undefined
    const initConfig: ChannelConfig =
      provider === 'feishu' || provider === 'dingtalk'
        ? { streamMode }
        : provider === 'email'
          ? { imapPort: 993, imapTls: true, smtpPort: 465 }
          : {}

    setBusy(true)
    setError(null)
    try {
      const res = await api.createChannel({
        scope: isProject ? 'project' : 'personal',
        ...(projectId ? { projectId } : {}),
        name: name.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        provider,
        inboundEnabled,
        outboundEnabled,
        config: initConfig,
      })
      onCreated(res.channel)
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="新建收发渠道" wide close={onClose} preventClose={busy}>
      <form className="dialog-body" onSubmit={(event) => void handleSubmit(event)}>
        {error ? <Notice tone="error">{error}</Notice> : null}

        <FormField label="选择渠道类型" required>
          <div className="channel-provider-grid" role="group" aria-label="选择渠道类型">
            {channelProviders.map((item) => (
              <button
                key={item}
                type="button"
                className={`channel-provider-card${provider === item ? ' is-selected' : ''}`}
                aria-pressed={provider === item}
                disabled={busy}
                onClick={() => setProvider(item)}
              >
                <div className="channel-provider-card-head">
                  <ProviderIcon provider={item} size={16} />
                  <span>{channelProviderLabels[item]}</span>
                </div>
                <p>{channelProviderDescriptions[item]}</p>
              </button>
            ))}
          </div>
        </FormField>

        <div className="messages-form-grid">
          <FormField label="归属空间" required>
            <SelectControl label="归属空间" value={scopeKey} options={scopeOptions} disabled={busy} onChange={setScopeKey} />
          </FormField>
          <FormField label="渠道名称" htmlFor={`${formId}-name`} required>
            <input
              id={`${formId}-name`}
              autoFocus
              required
              maxLength={120}
              placeholder={`例如：研发告警 ${channelProviderLabels[provider]}`}
              value={name}
              disabled={busy}
              onChange={(event) => { setName(event.target.value); setError(null) }}
            />
          </FormField>
        </div>

        <FormField label="说明" htmlFor={`${formId}-desc`}>
          <input
            id={`${formId}-desc`}
            maxLength={240}
            placeholder="可选，简述渠道用途"
            value={description}
            disabled={busy}
            onChange={(event) => setDescription(event.target.value)}
          />
        </FormField>

        <FormField label="消息方向">
          <div className="messages-direction-toggles">
            <SwitchControl checked={inboundEnabled} disabled={busy} onChange={(event) => setInboundEnabled(event.target.checked)}>
              接收消息 (Inbound)
            </SwitchControl>
            <SwitchControl checked={outboundEnabled} disabled={busy} onChange={(event) => setOutboundEnabled(event.target.checked)}>
              发送消息 (Outbound)
            </SwitchControl>
          </div>
        </FormField>

        {provider === 'feishu' || provider === 'dingtalk' ? (
          <SwitchControl checked={streamMode} disabled={busy} onChange={(event) => setStreamMode(event.target.checked)}>
            长连接 / Stream 模式（免公网域名）
          </SwitchControl>
        ) : null}

        <div className="dialog-actions">
          <Button variant="quiet" disabled={busy} onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
            {busy ? '创建中…' : '创建渠道'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function MessagesViewInner({
  api,
  active,
  tab,
  projects = [],
  sessions = [],
  tables = [],
  onOpenDrawer,
  onTablesChanged,
}: Props) {
  const toast = useToast()
  const tabId = useId()
  const chanFormId = useId()

  // Collections
  const [sources, setSources] = useState<EventSource[]>([])
  const [channels, setChannels] = useState<MessageChannel[]>([])
  const [scripts, setScripts] = useState<ScriptSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [listRevision, setListRevision] = useState(0)

  // Event source detail state
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null)
  const [sourceSubTab, setSourceSubTab] = useState<'subscriptions' | 'events'>('subscriptions')
  const [subscriptions, setSubscriptions] = useState<EventSubscription[]>([])
  const [events, setEvents] = useState<PlatformEvent[]>([])
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null)
  const [selectedEventDeliveries, setSelectedEventDeliveries] = useState<EventDelivery[]>([])
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [replayingId, setReplayingId] = useState<string | null>(null)

  // Channel detail editor state
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null)
  const [chanDraft, setChanDraft] = useState<{
    name: string
    description: string
    inboundEnabled: boolean
    outboundEnabled: boolean
    config: ChannelConfig
  } | null>(null)
  const [chanSaving, setChanSaving] = useState(false)
  const [chanTesting, setChanTesting] = useState(false)
  const [chanTestModalOpen, setChanTestModalOpen] = useState(false)
  const [chanTestText, setChanTestText] = useState('来自 AI Builder 的渠道测试消息')
  const [chanTestTo, setChanTestTo] = useState('')
  const [copiedHook, setCopiedHook] = useState(false)

  // Modals
  const [createSourceOpen, setCreateSourceOpen] = useState(false)
  const [addSubOpen, setAddSubOpen] = useState(false)
  const [emitOpen, setEmitOpen] = useState(false)
  const [createChannelOpen, setCreateChannelOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'source'; item: EventSource }
    | { kind: 'subscription'; item: EventSubscription }
    | { kind: 'channel'; item: MessageChannel }
    | null
  >(null)
  const [deleting, setDeleting] = useState(false)

  const projectNames = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const projectIdsKey = projects.map((p) => p.id).join(',')

  // Load event sources, channels, and scripts across personal + projects
  useEffect(() => {
    if (!active || api.hasLegacyCredential) return
    const controller = new AbortController()
    setLoading(true)
    const scopePairs: Array<{ scope: MessageScope; projectId?: string }> = [
      { scope: 'personal' },
      ...projects.map((p) => ({ scope: 'project' as const, projectId: p.id })),
    ]
    void Promise.all([
      Promise.allSettled(scopePairs.map((pair) => api.eventSources(pair, controller.signal))),
      Promise.allSettled(scopePairs.map((pair) => api.channels(pair, controller.signal))),
      Promise.allSettled(scopePairs.map((pair) => api.scripts(pair, controller.signal))),
    ])
      .then(([srcResults, chanResults, scriptResults]) => {
        if (controller.signal.aborted) return
        const allSources: EventSource[] = []
        for (const r of srcResults) if (r.status === 'fulfilled') allSources.push(...r.value.sources)
        setSources(allSources)
        setSelectedSourceId((cur) => (cur && allSources.some((s) => s.id === cur) ? cur : allSources[0]?.id ?? null))

        const allChannels: MessageChannel[] = []
        for (const r of chanResults) if (r.status === 'fulfilled') allChannels.push(...r.value.channels)
        setChannels(allChannels)
        setSelectedChannelId((cur) => (cur && allChannels.some((c) => c.id === cur) ? cur : allChannels[0]?.id ?? null))

        const allScripts: ScriptSummary[] = []
        for (const r of scriptResults) if (r.status === 'fulfilled') allScripts.push(...r.value.scripts)
        setScripts(allScripts)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [api, active, projectIdsKey, listRevision])

  const selectedSource = sources.find((s) => s.id === selectedSourceId) ?? null
  const selectedChannel = channels.find((c) => c.id === selectedChannelId) ?? null

  // Sync channel draft when selecting a channel
  useEffect(() => {
    if (!selectedChannel) {
      setChanDraft(null)
      return
    }
    setChanDraft({
      name: selectedChannel.name,
      description: selectedChannel.description,
      inboundEnabled: selectedChannel.inboundEnabled,
      outboundEnabled: selectedChannel.outboundEnabled,
      config: { ...selectedChannel.config },
    })
  }, [selectedChannel?.id, selectedChannel?.version])

  // Load subscriptions and events for selected Event Source
  const reloadSourceDetails = useCallback(
    async (sourceId: string, signal?: AbortSignal) => {
      setDetailLoading(true)
      setDetailError(null)
      try {
        const [subsRes, eventsRes] = await Promise.all([
          api.eventSubscriptions(sourceId, signal),
          api.sourceEvents(sourceId, { limit: 50 }, signal),
        ])
        if (signal?.aborted) return
        setSubscriptions(subsRes.subscriptions)
        setEvents(eventsRes.events)
        setSelectedEventId((cur) => (cur && eventsRes.events.some((e) => e.id === cur) ? cur : eventsRes.events[0]?.id ?? null))
      } catch (caught) {
        if (!signal?.aborted) setDetailError(errorMessage(caught))
      } finally {
        if (!signal?.aborted) setDetailLoading(false)
      }
    },
    [api],
  )

  useEffect(() => {
    if (!active || tab !== 'sources' || !selectedSourceId) return
    const controller = new AbortController()
    void reloadSourceDetails(selectedSourceId, controller.signal)
    return () => controller.abort()
  }, [active, tab, selectedSourceId, reloadSourceDetails])

  // Load deliveries for selected Event
  useEffect(() => {
    if (!active || tab !== 'sources' || !selectedEventId) {
      setSelectedEventDeliveries([])
      return
    }
    const controller = new AbortController()
    void api.eventDetail(selectedEventId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setSelectedEventDeliveries(res.deliveries)
      })
      .catch(() => {
        if (!controller.signal.aborted) setSelectedEventDeliveries([])
      })
    return () => controller.abort()
  }, [api, active, tab, selectedEventId])

  const selectedEvent = events.find((e) => e.id === selectedEventId) ?? null
  const outboundChannels = useMemo(() => channels.filter((c) => c.outboundEnabled), [channels])

  async function handleToggleSubscription(sub: EventSubscription, enabled: boolean) {
    try {
      const res = await api.updateEventSubscription(sub.id, { enabled })
      setSubscriptions((prev) => prev.map((item) => (item.id === sub.id ? res.subscription : item)))
      toast.success(enabled ? '已启用订阅' : '已暂停订阅')
    } catch (caught) {
      toast.error(errorMessage(caught))
    }
  }

  async function handleReplayDelivery(delivery: EventDelivery) {
    if (replayingId) return
    setReplayingId(delivery.id)
    try {
      const res = await api.replayEventDelivery(delivery.id)
      setSelectedEventDeliveries((prev) => prev.map((item) => (item.id === delivery.id ? res.delivery : item)))
      toast.success('已重新投递该事件')
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setReplayingId((cur) => (cur === delivery.id ? null : cur))
    }
  }

  async function handleSaveChannel() {
    if (!selectedChannel || !chanDraft || chanSaving) return
    if (!chanDraft.name.trim()) {
      toast.error('请填写渠道名称。')
      return
    }
    setChanSaving(true)
    try {
      const res = await api.updateChannel(selectedChannel.id, {
        expectedVersion: selectedChannel.version,
        name: chanDraft.name.trim(),
        description: chanDraft.description.trim(),
        inboundEnabled: chanDraft.inboundEnabled,
        outboundEnabled: chanDraft.outboundEnabled,
        config: chanDraft.config,
      })
      setChannels((prev) => prev.map((item) => (item.id === res.channel.id ? res.channel : item)))
      toast.success('已保存渠道配置')
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setChanSaving(false)
    }
  }

  async function handleSendTestChannel(event: FormEvent) {
    event.preventDefault()
    if (!selectedChannel || chanTesting) return
    setChanTesting(true)
    try {
      const res = await api.testChannel(selectedChannel.id, {
        text: chanTestText.trim() || '测试消息',
        ...(chanTestTo.trim() ? { to: chanTestTo.trim() } : {}),
      })
      setChanTestModalOpen(false)
      toast.success(res.message || '测试消息已发送')
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setChanTesting(false)
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    try {
      if (deleteTarget.kind === 'source') {
        await api.deleteEventSource(deleteTarget.item.id)
        const remaining = sources.filter((s) => s.id !== deleteTarget.item.id)
        setSources(remaining)
        setSelectedSourceId(remaining[0]?.id ?? null)
        toast.success(`已删除事件源「${deleteTarget.item.name}」`)
      } else if (deleteTarget.kind === 'subscription') {
        await api.deleteEventSubscription(deleteTarget.item.id)
        setSubscriptions((prev) => prev.filter((s) => s.id !== deleteTarget.item.id))
        toast.success('已移除订阅')
      } else {
        await api.deleteChannel(deleteTarget.item.id)
        const remaining = channels.filter((c) => c.id !== deleteTarget.item.id)
        setChannels(remaining)
        setSelectedChannelId(remaining[0]?.id ?? null)
        toast.success(`已删除渠道「${deleteTarget.item.name}」`)
      }
      setDeleteTarget(null)
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setDeleting(false)
    }
  }

  async function copyWebhookUrl(channel: MessageChannel) {
    const url = buildChannelHookUrl(api.origin, channel)
    try {
      await navigator.clipboard.writeText(url)
      setCopiedHook(true)
      toast.success('已复制入站 Webhook 地址')
      window.setTimeout(() => setCopiedHook(false), 1800)
    } catch {
      toast.error('无法写入剪贴板')
    }
  }

  function renderScopeLabel(scope: MessageScope, projectId?: string): string {
    if (scope === 'personal') return '个人'
    return projectId ? (projectNames.get(projectId) ?? '项目') : '项目'
  }

  function updateChanConfig(patch: Partial<ChannelConfig>) {
    setChanDraft((cur) => (cur ? { ...cur, config: { ...cur.config, ...patch } } : cur))
  }

  let bodyNode: ReactNode

  if (tab === 'sources') {
    bodyNode = (
      <>
        <header className="module-toolbar messages-toolbar">
          <div className="messages-toolbar-left">
            {onOpenDrawer ? (
              <Button variant="quiet" className="icon-button module-context-toggle" aria-label="打开信息导航" onClick={onOpenDrawer}>
                <Menu size={18} />
              </Button>
            ) : null}
            <h1>事件源</h1>
          </div>
          <div className="messages-toolbar-actions">
            <Button variant="quiet" size="sm" className="icon-button" aria-label="刷新事件源" title="刷新事件源" disabled={loading} onClick={() => setListRevision((n) => n + 1)}>
              <RefreshCw size={15} />
            </Button>
            <Button variant="primary" size="sm" onClick={() => setCreateSourceOpen(true)}>
              <Plus size={14} />新建事件源
            </Button>
          </div>
        </header>

        {selectedSource ? (
          <div className="messages-tabs" role="tablist" aria-label="事件源视图">
            <button
              type="button"
              role="tab"
              id={`${tabId}-subs`}
              aria-selected={sourceSubTab === 'subscriptions'}
              aria-controls={`${tabId}-panel`}
              onClick={() => setSourceSubTab('subscriptions')}
            >
              <GitBranch size={14} aria-hidden="true" />
              <span>订阅与串联（{subscriptions.length}）</span>
            </button>
            <button
              type="button"
              role="tab"
              id={`${tabId}-events`}
              aria-selected={sourceSubTab === 'events'}
              aria-controls={`${tabId}-panel`}
              onClick={() => setSourceSubTab('events')}
            >
              <Bell size={14} aria-hidden="true" />
              <span>事件流与投递记录（{events.length}）</span>
            </button>
          </div>
        ) : null}

        <div className="messages-scroll">
          {sources.length === 0 ? (
            <div className="messages-empty-card">
              <span className="memory-empty-icon"><Radio size={24} strokeWidth={1.5} aria-hidden="true" /></span>
              <h2>事件源</h2>
              <p>汇集外部渠道入站消息、CI/CD 失败告警或自定义主题事件，按订阅规则串联会话、脚本、数据表格与发送渠道。</p>
              <Button variant="primary" size="sm" onClick={() => setCreateSourceOpen(true)}>
                <Plus size={14} />新建事件源
              </Button>
            </div>
          ) : (
            <div className="messages-detail-inner" role="tabpanel" id={`${tabId}-panel`}>
              <div className="messages-selector-strip" role="listbox" aria-label="选择事件源">
                {sources.map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    role="option"
                    aria-selected={src.id === selectedSource?.id}
                    className={`messages-selector-card${src.id === selectedSource?.id ? ' is-selected' : ''}`}
                    onClick={() => setSelectedSourceId(src.id)}
                  >
                    {src.channelProvider ? <ProviderIcon provider={src.channelProvider} size={16} /> : <Radio size={16} aria-hidden="true" />}
                    <div className="messages-selector-meta">
                      <strong>{src.name}</strong>
                      <span>{renderScopeLabel(src.scope, src.projectId)} · {eventSourceKindLabels[src.kind]}</span>
                    </div>
                  </button>
                ))}
              </div>

              {detailError ? <Notice tone="error">{detailError}</Notice> : null}

              {selectedSource && sourceSubTab === 'subscriptions' ? (
                <section className="messages-card" aria-label="订阅与串联">
                  <div className="messages-card-head">
                    <div className="section-title-group">
                      <h2 className="messages-card-title">
                        <GitBranch size={15} aria-hidden="true" />
                        <span>{selectedSource.name} · 订阅列表</span>
                      </h2>
                      <span className="muted-tag">{renderScopeLabel(selectedSource.scope, selectedSource.projectId)}</span>
                      <span className="muted-tag">{eventSourceKindLabels[selectedSource.kind]}</span>
                    </div>
                    <div className="messages-toolbar-actions">
                      <Button variant="primary" size="sm" onClick={() => setAddSubOpen(true)}>
                        <Plus size={14} />添加订阅
                      </Button>
                      {selectedSource.kind === 'custom' ? (
                        <Button
                          variant="quiet"
                          size="sm"
                          className="icon-button"
                          aria-label={`删除事件源 ${selectedSource.name}`}
                          title="删除事件源"
                          onClick={() => setDeleteTarget({ kind: 'source', item: selectedSource })}
                        >
                          <Trash2 size={14} />
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  {detailLoading && subscriptions.length === 0 ? (
                    <p className="muted-note" role="status">正在加载订阅列表…</p>
                  ) : subscriptions.length > 0 ? (
                    <div className="flat-list">
                      {subscriptions.map((sub) => (
                        <div className="flat-row" key={sub.id}>
                          <div className="flat-row-main">
                            <div className="flat-row-title">
                              <TargetIcon kind={sub.targetKind} size={14} />
                              <strong>{sub.name || sub.targetName || sub.targetId}</strong>
                              <span className="role-pill">{eventTargetKindLabels[sub.targetKind]}</span>
                              {sub.tableMode ? (
                                <span className="muted-tag">
                                  {sub.tableMode === 'upsert' ? `Upsert (${sub.upsertKeyColumn || '唯一列'})` : '追加'}
                                </span>
                              ) : null}
                              {sub.filter?.keyword ? <span className="muted-tag">关键词: {sub.filter.keyword}</span> : null}
                              {sub.filter?.fieldPath ? (
                                <span className="muted-tag mono">{sub.filter.fieldPath}={sub.filter.equalsValue}</span>
                              ) : null}
                              {sub.status === 'paused_auth' ? (
                                <span className="msg-status-badge msg-status-paused_auth">授权暂停</span>
                              ) : null}
                            </div>
                            {sub.targetName && sub.name ? <span className="flat-row-sub">目标：{sub.targetName}</span> : null}
                          </div>
                          <div className="flat-row-actions">
                            <SwitchControl
                              checked={sub.enabled}
                              onChange={(event) => void handleToggleSubscription(sub, event.target.checked)}
                            >
                              {sub.enabled ? '启用' : '暂停'}
                            </SwitchControl>
                            <Button
                              variant="quiet"
                              size="sm"
                              className="icon-button"
                              aria-label={`删除订阅 ${sub.name || sub.targetName || sub.id}`}
                              title="删除订阅"
                              onClick={() => setDeleteTarget({ kind: 'subscription', item: sub })}
                            >
                              <Trash2 size={13} />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="muted-note">尚无订阅目标。点击「添加订阅」将事件流转至会话、托管脚本、数据表格或外部渠道。</p>
                  )}
                </section>
              ) : null}

              {selectedSource && sourceSubTab === 'events' ? (
                <section className="messages-card" aria-label="事件流与投递记录">
                  <div className="messages-card-head">
                    <h2 className="messages-card-title">
                      <Bell size={15} aria-hidden="true" />
                      <span>最近事件（{events.length}）</span>
                    </h2>
                    <div className="messages-toolbar-actions">
                      <Button variant="quiet" size="sm" onClick={() => void reloadSourceDetails(selectedSource.id)}>
                        <RefreshCw size={13} />刷新
                      </Button>
                      <Button variant="primary" size="sm" onClick={() => setEmitOpen(true)}>
                        <Zap size={13} />发送测试事件
                      </Button>
                    </div>
                  </div>

                  {events.length === 0 ? (
                    <p className="muted-note">尚无历史事件。点击「发送测试事件」立即测试整个订阅链路。</p>
                  ) : (
                    <div className="messages-events-layout">
                      <div className="messages-event-list" role="listbox" aria-label="事件列表">
                        {events.map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            role="option"
                            aria-selected={ev.id === selectedEvent?.id}
                            className={`messages-event-row${ev.id === selectedEvent?.id ? ' is-selected' : ''}`}
                            onClick={() => setSelectedEventId(ev.id)}
                          >
                            <div className="messages-event-summary">{ev.summary}</div>
                            <div className="messages-event-meta">
                              {ev.sender ? <span>{ev.sender}</span> : null}
                              <span className="muted-tag">Hop {ev.hopCount}</span>
                              {ev.circuitBroken ? (
                                <span className="msg-status-badge msg-status-circuit">
                                  <AlertTriangle size={11} aria-hidden="true" />
                                  已熔断
                                </span>
                              ) : null}
                              {ev.createdAt ? <span>{time(ev.createdAt)}</span> : null}
                            </div>
                          </button>
                        ))}
                      </div>

                      {selectedEvent ? (
                        <div className="messages-card" style={{ padding: 14 }}>
                          <div className="messages-card-head">
                            <strong>事件载荷 (Payload)</strong>
                            <span className="muted-tag mono">{selectedEvent.id}</span>
                          </div>
                          <pre className="messages-json-pre" aria-label="事件 JSON Payload">
                            {JSON.stringify(selectedEvent.payload, null, 2)}
                          </pre>

                          <div className="messages-card-head">
                            <strong>投递记录（{selectedEventDeliveries.length}）</strong>
                          </div>
                          {selectedEventDeliveries.length > 0 ? (
                            <div className="flat-list">
                              {selectedEventDeliveries.map((del) => {
                                const canReplay = del.status === 'failed' || del.status === 'paused_auth'
                                return (
                                  <div className="flat-row" key={del.id}>
                                    <div className="flat-row-main">
                                      <div className="flat-row-title">
                                        <TargetIcon kind={del.targetKind} size={13} />
                                        <strong>{del.targetName || del.targetId}</strong>
                                        <span className={`msg-status-badge msg-status-${del.status}`}>
                                          {eventDeliveryStatusLabels[del.status]}
                                        </span>
                                        <span className="muted-tag">尝试 {del.attempts} 次</span>
                                      </div>
                                      {del.error ? <span className="flat-row-sub">{del.error}</span> : null}
                                    </div>
                                    {canReplay ? (
                                      <div className="flat-row-actions">
                                        <Button
                                          variant="quiet"
                                          size="sm"
                                          disabled={replayingId === del.id}
                                          aria-label={`重试投递 ${del.id}`}
                                          onClick={() => void handleReplayDelivery(del)}
                                        >
                                          <RotateCcw size={13} />{replayingId === del.id ? '重试中…' : '重试投递'}
                                        </Button>
                                      </div>
                                    ) : null}
                                  </div>
                                )
                              })}
                            </div>
                          ) : (
                            <p className="muted-note">此事件暂无投递记录。</p>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )}
                </section>
              ) : null}
            </div>
          )}
        </div>
      </>
    )
  } else {
    // tab === 'channels'
    bodyNode = (
      <>
        <header className="module-toolbar messages-toolbar">
          <div className="messages-toolbar-left">
            {onOpenDrawer ? (
              <Button variant="quiet" className="icon-button module-context-toggle" aria-label="打开信息导航" onClick={onOpenDrawer}>
                <Menu size={18} />
              </Button>
            ) : null}
            <h1>收发渠道</h1>
          </div>
          <div className="messages-toolbar-actions">
            <Button variant="quiet" size="sm" className="icon-button" aria-label="刷新渠道" title="刷新渠道" disabled={loading} onClick={() => setListRevision((n) => n + 1)}>
              <RefreshCw size={15} />
            </Button>
            <Button variant="primary" size="sm" onClick={() => setCreateChannelOpen(true)}>
              <Plus size={14} />新建渠道
            </Button>
          </div>
        </header>

        <div className="messages-scroll">
          {channels.length === 0 ? (
            <div className="messages-empty-card">
              <span className="memory-empty-icon"><Send size={24} strokeWidth={1.5} aria-hidden="true" /></span>
              <h2>收发渠道</h2>
              <p>接入 HTTP Webhook、飞书机器人、钉钉机器人与 IMAP/SMTP 邮箱，双向连接外部协作工具与 AI Builder。</p>
              <Button variant="primary" size="sm" onClick={() => setCreateChannelOpen(true)}>
                <Plus size={14} />新建渠道
              </Button>
            </div>
          ) : (
            <div className="messages-detail-inner">
              <div className="messages-selector-strip" role="listbox" aria-label="选择收发渠道">
                {channels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    role="option"
                    aria-selected={ch.id === selectedChannel?.id}
                    className={`messages-selector-card${ch.id === selectedChannel?.id ? ' is-selected' : ''}`}
                    onClick={() => setSelectedChannelId(ch.id)}
                  >
                    <ProviderIcon provider={ch.provider} size={16} />
                    <div className="messages-selector-meta">
                      <strong>{ch.name}</strong>
                      <span>
                        {channelProviderLabels[ch.provider]} · {channelConnectionStatusLabels[ch.status]}
                      </span>
                    </div>
                  </button>
                ))}
              </div>

              {selectedChannel && chanDraft ? (
                <>
                  <section className="messages-card" aria-label="渠道状态与基础配置">
                    <div className="messages-card-head">
                      <div className="section-title-group">
                        <h2 className="messages-card-title">
                          <ProviderIcon provider={selectedChannel.provider} size={16} />
                          <span>{selectedChannel.name}</span>
                        </h2>
                        <span className="muted-tag">{channelProviderLabels[selectedChannel.provider]}</span>
                        <span className="muted-tag">{renderScopeLabel(selectedChannel.scope, selectedChannel.projectId)}</span>
                        <span className={`msg-status-badge msg-status-${selectedChannel.status}`}>
                          {channelConnectionStatusLabels[selectedChannel.status]}
                        </span>
                      </div>

                      <div className="messages-toolbar-actions">
                        {selectedChannel.outboundEnabled ? (
                          <Button variant="default" size="sm" onClick={() => {
                            setChanTestTo('')
                            setChanTestModalOpen(true)
                          }}>
                            <Send size={13} />发送测试消息
                          </Button>
                        ) : null}
                        <Button variant="primary" size="sm" disabled={chanSaving} onClick={() => void handleSaveChannel()}>
                          <Save size={13} />{chanSaving ? '保存中…' : '保存'}
                        </Button>
                        <Button
                          variant="quiet"
                          size="sm"
                          className="icon-button"
                          aria-label={`删除渠道 ${selectedChannel.name}`}
                          title="删除渠道"
                          onClick={() => setDeleteTarget({ kind: 'channel', item: selectedChannel })}
                        >
                          <Trash2 size={14} />
                        </Button>
                      </div>
                    </div>

                    {selectedChannel.lastError ? <Notice tone="error">最近错误：{selectedChannel.lastError}</Notice> : null}
                    {selectedChannel.lastReceivedAt ? (
                      <p className="muted-note">最近收到消息：{time(selectedChannel.lastReceivedAt)}</p>
                    ) : null}

                    <div className="messages-form-grid">
                      <FormField label="渠道名称" htmlFor={`${chanFormId}-name`} required>
                        <input
                          id={`${chanFormId}-name`}
                          value={chanDraft.name}
                          disabled={chanSaving}
                          onChange={(event) => setChanDraft({ ...chanDraft, name: event.target.value })}
                        />
                      </FormField>
                      <FormField label="说明" htmlFor={`${chanFormId}-desc`}>
                        <input
                          id={`${chanFormId}-desc`}
                          value={chanDraft.description}
                          disabled={chanSaving}
                          onChange={(event) => setChanDraft({ ...chanDraft, description: event.target.value })}
                        />
                      </FormField>
                    </div>

                    <div className="messages-direction-toggles">
                      <SwitchControl
                        checked={chanDraft.inboundEnabled}
                        disabled={chanSaving}
                        onChange={(event) => setChanDraft({ ...chanDraft, inboundEnabled: event.target.checked })}
                      >
                        接收消息 (Inbound)
                      </SwitchControl>
                      <SwitchControl
                        checked={chanDraft.outboundEnabled}
                        disabled={chanSaving}
                        onChange={(event) => setChanDraft({ ...chanDraft, outboundEnabled: event.target.checked })}
                      >
                        发送消息 (Outbound)
                      </SwitchControl>
                    </div>
                  </section>

                  {/* Provider-specific config card */}
                  <section className="messages-card" aria-label="协议与连接配置">
                    <div className="messages-card-head">
                      <div className="section-title-group">
                        <h3 className="messages-card-title">
                          <Terminal size={14} aria-hidden="true" />
                          <span>{channelProviderLabels[selectedChannel.provider]} 参数</span>
                        </h3>
                        <FieldHelpTooltip content="密钥与密码类字段在服务端加密保存，留空保存将保留原密钥不变。" />
                      </div>
                    </div>

                    {selectedChannel.provider === 'webhook' ? (
                      <>
                        {chanDraft.inboundEnabled ? (
                          <FormField label="入站 Webhook URL" htmlFor={`${chanFormId}-hook-url`}>
                            <div className="token-field">
                              <input
                                id={`${chanFormId}-hook-url`}
                                readOnly
                                className="mono"
                                aria-label="入站 Webhook URL"
                                value={buildChannelHookUrl(api.origin, selectedChannel)}
                              />
                              <Button onClick={() => void copyWebhookUrl(selectedChannel)}>
                                {copiedHook ? <Check size={14} /> : <Copy size={14} />}
                                {copiedHook ? '已复制' : '复制地址'}
                              </Button>
                            </div>
                          </FormField>
                        ) : null}
                        <div className="messages-form-grid">
                          <FormField label="签名校验 Secret" htmlFor={`${chanFormId}-hook-secret`}>
                            <input
                              id={`${chanFormId}-hook-secret`}
                              type="password"
                              placeholder={selectedChannel.config.hasSecret ? '已加密保存（留空不变）' : '可选 HMAC 密钥'}
                              value={chanDraft.config.secret ?? ''}
                              disabled={chanSaving}
                              onChange={(event) => updateChanConfig({ secret: event.target.value })}
                            />
                          </FormField>
                          {chanDraft.outboundEnabled ? (
                            <FormField label="出站目标 Webhook URL" htmlFor={`${chanFormId}-out-url`}>
                              <input
                                id={`${chanFormId}-out-url`}
                                type="url"
                                placeholder="https://hooks.example.com/notify"
                                value={chanDraft.config.webhookUrl ?? ''}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ webhookUrl: event.target.value })}
                              />
                            </FormField>
                          ) : null}
                        </div>
                      </>
                    ) : null}

                    {selectedChannel.provider === 'feishu' || selectedChannel.provider === 'dingtalk' ? (
                      <>
                        <SwitchControl
                          checked={Boolean(chanDraft.config.streamMode)}
                          disabled={chanSaving}
                          onChange={(event) => updateChanConfig({ streamMode: event.target.checked })}
                        >
                          长连接 / Stream 模式（免公网域名）
                        </SwitchControl>
                        <div className="messages-form-grid">
                          <FormField label="App ID" htmlFor={`${chanFormId}-appid`}>
                            <input
                              id={`${chanFormId}-appid`}
                              placeholder="应用 App ID"
                              value={chanDraft.config.appId ?? ''}
                              disabled={chanSaving}
                              onChange={(event) => updateChanConfig({ appId: event.target.value })}
                            />
                          </FormField>
                          <FormField label="App Secret" htmlFor={`${chanFormId}-appsecret`}>
                            <input
                              id={`${chanFormId}-appsecret`}
                              type="password"
                              placeholder={selectedChannel.config.hasAppSecret ? '已加密保存（留空不变）' : '应用 App Secret'}
                              value={chanDraft.config.appSecret ?? ''}
                              disabled={chanSaving}
                              onChange={(event) => updateChanConfig({ appSecret: event.target.value })}
                            />
                          </FormField>
                          <FormField label="默认接收目标 (可选)" htmlFor={`${chanFormId}-default-to`} hint="应用机器人发送时使用。群机器人 Webhook 发送到固定群聊。">
                            <input
                              id={`${chanFormId}-default-to`}
                              type="text"
                              placeholder={selectedChannel.provider === 'feishu' ? 'oc_群聊ID / ou_用户OpenID / 邮箱' : 'cid... 群会话ID'}
                              value={chanDraft.config.defaultTo ?? ''}
                              disabled={chanSaving}
                              onChange={(event) => updateChanConfig({ defaultTo: event.target.value })}
                            />
                          </FormField>
                          <FormField label="群机器人 Webhook URL" htmlFor={`${chanFormId}-boturl`}>
                            <input
                              id={`${chanFormId}-boturl`}
                              type="url"
                              placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                              value={chanDraft.config.botWebhookUrl ?? ''}
                              disabled={chanSaving}
                              onChange={(event) => updateChanConfig({ botWebhookUrl: event.target.value })}
                            />
                          </FormField>
                          <FormField label="群机器人签名密钥" htmlFor={`${chanFormId}-botsecret`}>
                            <input
                              id={`${chanFormId}-botsecret`}
                              type="password"
                              placeholder={selectedChannel.config.hasBotSecret ? '已加密保存（留空不变）' : '可选加签密钥'}
                              value={chanDraft.config.botSecret ?? ''}
                              disabled={chanSaving}
                              onChange={(event) => updateChanConfig({ botSecret: event.target.value })}
                            />
                          </FormField>
                        </div>
                      </>
                    ) : null}

                    {selectedChannel.provider === 'email' ? (
                      <>
                        {chanDraft.inboundEnabled ? (
                          <div className="messages-form-grid">
                            <FormField label="IMAP 服务器" htmlFor={`${chanFormId}-imap-host`}>
                              <input
                                id={`${chanFormId}-imap-host`}
                                placeholder="imap.example.com"
                                value={chanDraft.config.imapHost ?? ''}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ imapHost: event.target.value })}
                              />
                            </FormField>
                            <FormField label="IMAP 端口" htmlFor={`${chanFormId}-imap-port`}>
                              <input
                                id={`${chanFormId}-imap-port`}
                                type="number"
                                value={chanDraft.config.imapPort ?? 993}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ imapPort: Number(event.target.value) || 993 })}
                              />
                            </FormField>
                            <FormField label="IMAP 用户名" htmlFor={`${chanFormId}-imap-user`}>
                              <input
                                id={`${chanFormId}-imap-user`}
                                value={chanDraft.config.imapUser ?? ''}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ imapUser: event.target.value })}
                              />
                            </FormField>
                            <FormField label="IMAP 密码 / 授权码" htmlFor={`${chanFormId}-imap-pass`}>
                              <input
                                id={`${chanFormId}-imap-pass`}
                                type="password"
                                placeholder={selectedChannel.config.hasImapPassword ? '已加密保存（留空不变）' : 'IMAP 密码或授权码'}
                                value={chanDraft.config.imapPassword ?? ''}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ imapPassword: event.target.value })}
                              />
                            </FormField>
                            <CheckboxControl
                              checked={chanDraft.config.imapTls ?? true}
                              disabled={chanSaving}
                              onChange={(event) => updateChanConfig({ imapTls: event.target.checked })}
                            >
                              IMAP 启用 TLS
                            </CheckboxControl>
                          </div>
                        ) : null}

                        {chanDraft.outboundEnabled ? (
                          <div className="messages-form-grid">
                            <FormField label="SMTP 服务器" htmlFor={`${chanFormId}-smtp-host`}>
                              <input
                                id={`${chanFormId}-smtp-host`}
                                placeholder="smtp.example.com"
                                value={chanDraft.config.smtpHost ?? ''}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ smtpHost: event.target.value })}
                              />
                            </FormField>
                            <FormField label="SMTP 端口" htmlFor={`${chanFormId}-smtp-port`}>
                              <input
                                id={`${chanFormId}-smtp-port`}
                                type="number"
                                value={chanDraft.config.smtpPort ?? 465}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ smtpPort: Number(event.target.value) || 465 })}
                              />
                            </FormField>
                            <FormField label="SMTP 用户名" htmlFor={`${chanFormId}-smtp-user`}>
                              <input
                                id={`${chanFormId}-smtp-user`}
                                value={chanDraft.config.smtpUser ?? ''}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ smtpUser: event.target.value })}
                              />
                            </FormField>
                            <FormField label="SMTP 密码 / 授权码" htmlFor={`${chanFormId}-smtp-pass`}>
                              <input
                                id={`${chanFormId}-smtp-pass`}
                                type="password"
                                placeholder={selectedChannel.config.hasSmtpPassword ? '已加密保存（留空不变）' : 'SMTP 密码或授权码'}
                                value={chanDraft.config.smtpPassword ?? ''}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ smtpPassword: event.target.value })}
                              />
                            </FormField>
                            <FormField label="发件人邮箱 (From)" htmlFor={`${chanFormId}-smtp-from`}>
                              <input
                                id={`${chanFormId}-smtp-from`}
                                type="email"
                                placeholder="bot@example.com"
                                value={chanDraft.config.smtpFrom ?? ''}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ smtpFrom: event.target.value })}
                              />
                            </FormField>
                            <FormField label="默认收件人 (To)" htmlFor={`${chanFormId}-smtp-to`}>
                              <input
                                id={`${chanFormId}-smtp-to`}
                                type="email"
                                placeholder="team@example.com"
                                value={chanDraft.config.defaultTo ?? ''}
                                disabled={chanSaving}
                                onChange={(event) => updateChanConfig({ defaultTo: event.target.value })}
                              />
                            </FormField>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </section>
                </>
              ) : null}
            </div>
          )}
        </div>
      </>
    )
  }

  return (
    <section className="messages-shell" aria-label={tab === 'sources' ? '事件源' : '收发渠道'}>
      {bodyNode}

      {createSourceOpen ? (
        <CreateEventSourceModal
          api={api}
          projects={projects}
          onClose={() => setCreateSourceOpen(false)}
          onCreated={(created) => {
            setSources((prev) => [created, ...prev.filter((s) => s.id !== created.id)])
            setSelectedSourceId(created.id)
            setCreateSourceOpen(false)
            toast.success(`事件源「${created.name}」已创建`)
          }}
        />
      ) : null}

      {addSubOpen && selectedSource ? (
        <AddSubscriptionModal
          api={api}
          source={selectedSource}
          sessions={sessions}
          scripts={scripts}
          tables={tables}
          outboundChannels={outboundChannels}
          onClose={() => setAddSubOpen(false)}
          onCreated={(sub) => {
            setSubscriptions((prev) => [sub, ...prev.filter((item) => item.id !== sub.id)])
            setAddSubOpen(false)
            toast.success('已添加订阅')
          }}
          onStandardTableCreated={({ table, subscription }) => {
            setSubscriptions((prev) => [subscription, ...prev.filter((item) => item.id !== subscription.id)])
            setAddSubOpen(false)
            onTablesChanged?.()
            toast.success(`已创建标准消息表「${table.name}」并绑定订阅`)
          }}
        />
      ) : null}

      {emitOpen && selectedSource ? (
        <EmitTestEventModal
          api={api}
          source={selectedSource}
          onClose={() => setEmitOpen(false)}
          onEmitted={(ev) => {
            setEvents((prev) => [ev, ...prev.filter((item) => item.id !== ev.id)])
            setSelectedEventId(ev.id)
            setSourceSubTab('events')
            setEmitOpen(false)
            toast.success('已发送测试事件')
          }}
        />
      ) : null}

      {createChannelOpen ? (
        <CreateChannelModal
          api={api}
          projects={projects}
          onClose={() => setCreateChannelOpen(false)}
          onCreated={(created) => {
            setChannels((prev) => [created, ...prev.filter((c) => c.id !== created.id)])
            setSelectedChannelId(created.id)
            setCreateChannelOpen(false)
            toast.success(`渠道「${created.name}」已创建`)
          }}
        />
      ) : null}

      {chanTestModalOpen && selectedChannel ? (
        <Modal title={`发送测试消息 · ${selectedChannel.name}`} close={() => setChanTestModalOpen(false)} preventClose={chanTesting}>
          <form className="dialog-body" onSubmit={(event) => void handleSendTestChannel(event)}>
            <FormField label="测试消息内容" htmlFor={`${chanFormId}-test-text`} required>
              <textarea
                id={`${chanFormId}-test-text`}
                className="table-drawer-textarea"
                rows={3}
                value={chanTestText}
                disabled={chanTesting}
                onChange={(event) => setChanTestText(event.target.value)}
              />
            </FormField>
            {selectedChannel.provider === 'email' ? (
              <FormField label="收件人邮箱（可选，默认使用渠道收件人）" htmlFor={`${chanFormId}-test-to`}>
                <input
                  id={`${chanFormId}-test-to`}
                  type="email"
                  placeholder={selectedChannel.config.defaultTo || 'recipient@example.com'}
                  value={chanTestTo}
                  disabled={chanTesting}
                  onChange={(event) => setChanTestTo(event.target.value)}
                />
              </FormField>
            ) : null}
            {selectedChannel.provider === 'feishu' || selectedChannel.provider === 'dingtalk' ? (
              <FormField label="接收目标（可选，默认使用渠道默认目标）" htmlFor={`${chanFormId}-test-to`}>
                <input
                  id={`${chanFormId}-test-to`}
                  type="text"
                  placeholder={selectedChannel.config.defaultTo || (selectedChannel.provider === 'feishu' ? 'oc_群聊ID / ou_用户OpenID / om_消息ID / 邮箱' : 'cid... 群会话ID')}
                  value={chanTestTo}
                  disabled={chanTesting}
                  onChange={(event) => setChanTestTo(event.target.value)}
                />
              </FormField>
            ) : null}
            <div className="dialog-actions">
              <Button variant="quiet" disabled={chanTesting} onClick={() => setChanTestModalOpen(false)}>取消</Button>
              <Button type="submit" variant="primary" disabled={chanTesting}>
                <Send size={13} />{chanTesting ? '发送中…' : '发送测试消息'}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === 'source'
            ? `删除事件源「${deleteTarget.item.name}」？`
            : deleteTarget?.kind === 'channel'
              ? `删除渠道「${deleteTarget.item.name}」？`
              : '删除此订阅？'
        }
        description="删除后相关配置无法恢复。"
        confirmLabel="确认删除"
        busyLabel="删除中…"
        variant="danger"
        busy={deleting}
        onCancel={() => { if (!deleting) setDeleteTarget(null) }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </section>
  )
}
