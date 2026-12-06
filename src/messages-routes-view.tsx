import { useEffect, useId, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ArrowLeft,
  GitBranch,
  Menu,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import type { PlatformApi } from './api'
import { FormField, SwitchControl } from './form-controls'
import type {
  EventFilterConfig,
  EventSource,
  EventTableColumnMapping,
  EventTableWriteMode,
  MessageChannel,
  MessageRoute,
  MessageRouteInput,
  RouteDeliveryClass,
  RouteEmitterMode,
  RouteSourceKind,
  RouteTargetKind,
} from './message-contract'
import {
  channelProviderLabels,
  routeDeliveryClasses,
  routeDeliveryClassLabels,
  routeEmitterModeLabels,
  routeEmitterModes,
  routeSourceKindLabels,
  routeSourceKinds,
  routeTargetKindLabels,
  routeTargetKinds,
} from './message-contract'
import { MessagesFlowGraph } from './messages-flow-graph'
import { DeliveryClassBadge, SourceKindIcon, StatusDot, TargetIcon, formatScopeBadge } from './messages-icons'
import type { ScriptSummary } from './script-contract'
import { SelectControl } from './select-control'
import type { ChoiceOption } from './select-control'
import type { TableSummary } from './table-contract'
import { useToast } from './toast'
import type { Project, Session } from './types'
import { Button, ConfirmDialog, Notice } from './ui'
import { errorMessage } from './use-platform'

type SourceDraft = {
  key: string
  sourceKind: RouteSourceKind
  sourceRef: string
  emitterMode: RouteEmitterMode
  eventTypesText: string
  keyword: string
  /** Preserved advanced filter fields not edited inline */
  preservedFieldPath?: string
  preservedEqualsValue?: string
  preservedEquals?: unknown
}

type TargetDraft = {
  key: string
  /** Existing target ID preserved across updates ONLY when targetKind & targetId remain unchanged */
  existingId?: string
  originalTargetKind?: RouteTargetKind
  originalTargetId?: string
  targetKind: RouteTargetKind
  targetId: string
  enabled: boolean
  messageTemplate: string
  to: string
  tableMode: EventTableWriteMode
  upsertKeyColumn: string
  /** Preserved advanced table/target config fields not edited inline */
  preservedColumnMappings?: EventTableColumnMapping[]
  preservedTargetConfig?: Record<string, unknown>
  preservedRawPayloadColId?: string
}

type RouteDraft = {
  scopeKey: string
  name: string
  description: string
  deliveryClass: RouteDeliveryClass
  enabled: boolean
  delayExternalSeconds: number
  sources: SourceDraft[]
  targets: TargetDraft[]
}

function defaultEmitterModeFor(kind: RouteSourceKind): RouteEmitterMode {
  switch (kind) {
    case 'session':
    case 'project_sessions':
      return 'lifecycle'
    case 'table':
      return 'change'
    case 'script':
      return 'lifecycle'
    default:
      return 'stream'
  }
}

function emptyRouteDraft(currentUserId: string): RouteDraft {
  return {
    scopeKey: 'personal',
    name: '',
    description: '',
    deliveryClass: 'notification',
    enabled: true,
    delayExternalSeconds: 0,
    sources: [
      {
        key: 'src-init-1',
        sourceKind: 'event_source',
        sourceRef: '',
        emitterMode: 'stream',
        eventTypesText: '',
        keyword: '',
      },
    ],
    targets: [
      {
        key: 'tgt-init-1',
        targetKind: 'in_app',
        targetId: currentUserId || 'self',
        enabled: true,
        messageTemplate: '',
        to: '',
        tableMode: 'append',
        upsertKeyColumn: '',
      },
    ],
  }
}

function draftFromRoute(route: MessageRoute): RouteDraft {
  return {
    scopeKey: route.scope === 'project' && route.projectId ? `project:${route.projectId}` : 'personal',
    name: route.name,
    description: route.description,
    deliveryClass: route.deliveryClass,
    enabled: route.enabled,
    delayExternalSeconds: Math.min(600, Math.max(0, route.policy.delayExternalSeconds ?? 0)),
    sources: route.sources.map((s, idx) => ({
      key: s.id || `src-${idx}`,
      sourceKind: s.sourceKind,
      sourceRef: s.sourceRef,
      emitterMode: s.emitterMode,
      eventTypesText: s.eventTypes.join(', '),
      keyword: s.filter?.keyword ?? '',
      preservedFieldPath: s.filter?.fieldPath,
      preservedEqualsValue: s.filter?.equalsValue,
      preservedEquals: s.filter?.equals,
    })),
    targets: route.targets.map((t, idx) => {
      const rawPayloadColId =
        typeof t.targetConfig?.rawPayloadColId === 'string' && t.targetConfig.rawPayloadColId.trim()
          ? t.targetConfig.rawPayloadColId.trim()
          : t.rawPayloadColId
      return {
        key: t.id || `tgt-${idx}`,
        existingId: t.id || undefined,
        originalTargetKind: t.targetKind,
        originalTargetId: t.targetId,
        targetKind: t.targetKind,
        targetId: t.targetId,
        enabled: t.enabled,
        messageTemplate: t.messageTemplate ?? '',
        to: t.to ?? '',
        tableMode: t.tableMode ?? 'append',
        upsertKeyColumn: t.upsertKeyColumn ?? '',
        preservedColumnMappings: t.columnMappings,
        preservedTargetConfig: t.targetConfig ? { ...t.targetConfig } : undefined,
        preservedRawPayloadColId: rawPayloadColId,
      }
    }),
  }
}

function buildSourceFilter(s: SourceDraft): EventFilterConfig | undefined {
  const filter: EventFilterConfig = {
    ...(s.keyword.trim() ? { keyword: s.keyword.trim() } : {}),
    ...(s.preservedFieldPath ? { fieldPath: s.preservedFieldPath } : {}),
    ...(s.preservedEqualsValue ? { equalsValue: s.preservedEqualsValue } : {}),
    ...(s.preservedEquals !== undefined ? { equals: s.preservedEquals } : {}),
  }
  return Object.keys(filter).length > 0 ? filter : undefined
}

function toRouteInput(draft: RouteDraft, expectedVersion?: number): MessageRouteInput {
  const isProject = draft.scopeKey.startsWith('project:')
  const projectId = isProject ? draft.scopeKey.slice('project:'.length) : undefined
  const delaySec = Math.min(600, Math.max(0, Math.trunc(Number(draft.delayExternalSeconds) || 0)))
  return {
    scope: isProject ? 'project' : 'personal',
    ...(projectId ? { projectId } : {}),
    name: draft.name.trim(),
    ...(draft.description.trim() ? { description: draft.description.trim() } : { description: '' }),
    deliveryClass: draft.deliveryClass,
    enabled: draft.enabled,
    ...(expectedVersion !== undefined ? { expectedVersion } : {}),
    policy: {
      consumeMode: 'any',
      delayExternalSeconds: delaySec,
      onTimeout: 'keep_waiting',
    },
    sources: draft.sources
      .filter((s) => s.sourceRef.trim())
      .map((s) => {
        const eventTypes = s.eventTypesText
          .split(/[,，\s]+/)
          .map((t) => t.trim())
          .filter(Boolean)
        const filter = buildSourceFilter(s)
        return {
          sourceKind: s.sourceKind,
          sourceRef: s.sourceRef.trim(),
          emitterMode: s.emitterMode,
          ...(eventTypes.length > 0 ? { eventTypes } : {}),
          ...(filter ? { filter } : {}),
        }
      }),
    targets: draft.targets
      .filter((t) => t.targetId.trim())
      .map((t) => {
        const trimmedTargetId = t.targetId.trim()
        const canReuseId = Boolean(
          t.existingId &&
            t.targetKind === t.originalTargetKind &&
            trimmedTargetId === t.originalTargetId,
        )
        const targetConfig: Record<string, unknown> = {
          ...(t.preservedTargetConfig ?? {}),
          ...(t.targetKind === 'table' && t.preservedRawPayloadColId
            ? { rawPayloadColId: t.preservedRawPayloadColId }
            : {}),
        }
        const hasTargetConfig = Object.keys(targetConfig).length > 0
        return {
          ...(canReuseId && t.existingId ? { id: t.existingId } : {}),
          targetKind: t.targetKind,
          targetId: trimmedTargetId,
          enabled: t.enabled,
          ...(t.messageTemplate.trim() ? { messageTemplate: t.messageTemplate.trim() } : {}),
          ...(t.to.trim() ? { to: t.to.trim() } : {}),
          ...(t.targetKind === 'table'
            ? {
                tableMode: t.tableMode,
                ...(t.upsertKeyColumn.trim() ? { upsertKeyColumn: t.upsertKeyColumn.trim() } : {}),
                ...(t.preservedColumnMappings ? { columnMappings: t.preservedColumnMappings } : {}),
              }
            : {}),
          ...(hasTargetConfig ? { targetConfig } : {}),
        }
      }),
  }
}

type Props = {
  api: PlatformApi
  routeId?: string
  routes: readonly MessageRoute[]
  sources: readonly EventSource[]
  channels: readonly MessageChannel[]
  scripts: readonly ScriptSummary[]
  projects: readonly Project[]
  sessions: readonly Session[]
  tables: readonly TableSummary[]
  loading: boolean
  loadError: string | null
  onRefresh: () => void
  onOpenDrawer?: () => void
  onSelectRoute: (routeId?: string) => void
  onSelectSource: (sourceId: string) => void
  onSelectChannel: (channelId: string) => void
  onRoutesMutated: (next: { created?: MessageRoute; updated?: MessageRoute; deletedId?: string }) => void
}

export function MessagesRoutesView({
  api,
  routeId,
  routes,
  sources,
  channels,
  scripts,
  projects,
  sessions,
  tables,
  loading,
  loadError,
  onRefresh,
  onOpenDrawer,
  onSelectRoute,
  onSelectSource,
  onSelectChannel,
  onRoutesMutated,
}: Props) {
  const toast = useToast()
  const formId = useId()
  const currentUserId = api.currentUser?.id || 'self'
  const selectedRoute = routeId ? routes.find((r) => r.id === routeId) ?? null : null
  const isCreateMode = !routeId

  const [draft, setDraft] = useState<RouteDraft>(() => emptyRouteDraft(currentUserId))
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    setFormError(null)
    if (selectedRoute) {
      setDraft(draftFromRoute(selectedRoute))
    } else if (isCreateMode) {
      setDraft(emptyRouteDraft(currentUserId))
    }
  }, [selectedRoute?.id, selectedRoute?.version, isCreateMode, currentUserId])

  const projectNames = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const writableProjects = useMemo(
    () => projects.filter((p) => ['owner', 'admin', 'editor'].includes(p.myRole)),
    [projects],
  )
  const scopeOptions = useMemo<ChoiceOption<string>[]>(
    () => [
      { value: 'personal', label: '个人路由' },
      ...writableProjects.map((p) => ({ value: `project:${p.id}`, label: `项目 · ${p.name}` })),
    ],
    [writableProjects],
  )

  const outboundChannels = useMemo(() => channels.filter((c) => c.outboundEnabled), [channels])

  function sourceRefOptions(kind: RouteSourceKind): ChoiceOption<string>[] {
    switch (kind) {
      case 'event_source':
        return sources.map((s) => ({ value: s.id, label: s.name, description: s.kind }))
      case 'session':
        return sessions.filter((s) => !s.archivedAt).map((s) => ({ value: s.id, label: s.title, description: s.cwd }))
      case 'project_sessions':
        return projects.map((p) => ({ value: p.id, label: `项目全部会话 · ${p.name}` }))
      case 'table':
        return tables.map((t) => ({ value: t.id, label: t.name }))
      case 'script':
        return scripts.map((s) => ({ value: s.id, label: s.name, description: s.runtime }))
    }
  }

  function targetIdOptions(kind: RouteTargetKind): ChoiceOption<string>[] {
    switch (kind) {
      case 'in_app':
        return [
          { value: currentUserId, label: '我（个人待处理）' },
          { value: 'project_editors', label: '项目可写成员' },
        ]
      case 'channel':
        return outboundChannels.map((c) => ({
          value: c.id,
          label: c.name,
          description: channelProviderLabels[c.provider],
        }))
      case 'session':
        return sessions.filter((s) => !s.archivedAt).map((s) => ({ value: s.id, label: s.title }))
      case 'script':
        return scripts.map((s) => ({ value: s.id, label: s.name }))
      case 'table':
        return tables.map((t) => ({ value: t.id, label: t.name }))
    }
  }

  // Live preview route for the single-route 3-column visualization
  const previewRoute = useMemo<MessageRoute | null>(() => {
    if (!selectedRoute) return null
    const resolveSourceName = (s: SourceDraft) => {
      const opt = sourceRefOptions(s.sourceKind).find((o) => o.value === s.sourceRef)
      return opt?.label || s.sourceRef || routeSourceKindLabels[s.sourceKind]
    }
    const resolveTargetName = (t: TargetDraft) => {
      const opt = targetIdOptions(t.targetKind).find((o) => o.value === t.targetId)
      return opt?.label || t.targetId || routeTargetKindLabels[t.targetKind]
    }
    return {
      ...selectedRoute,
      name: draft.name.trim() || selectedRoute.name,
      deliveryClass: draft.deliveryClass,
      enabled: draft.enabled,
      sources: draft.sources
        .filter((s) => s.sourceRef.trim())
        .map((s) => ({
          id: s.key,
          routeId: selectedRoute.id,
          sourceKind: s.sourceKind,
          sourceRef: s.sourceRef,
          sourceName: resolveSourceName(s),
          emitterMode: s.emitterMode,
          eventTypes: s.eventTypesText.split(/[,，\s]+/).filter(Boolean),
          createdAt: selectedRoute.createdAt,
        })),
      targets: draft.targets
        .filter((t) => t.targetId.trim())
        .map((t) => ({
          id: t.existingId || t.key,
          routeId: selectedRoute.id,
          targetKind: t.targetKind,
          targetId: t.targetId,
          targetName: resolveTargetName(t),
          enabled: t.enabled,
          status: 'active',
          createdAt: selectedRoute.createdAt,
          updatedAt: selectedRoute.updatedAt,
        })),
    }
  }, [selectedRoute, draft, sources, channels, scripts, projects, sessions, tables, currentUserId])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    if (!draft.name.trim()) {
      setFormError('请填写路由名称。')
      return
    }
    const payload = toRouteInput(draft, selectedRoute?.version)
    if (payload.sources.length === 0) {
      setFormError('请至少配置一个有效的消息源。')
      return
    }
    if (payload.targets.length === 0) {
      setFormError('请至少配置一个有效的目标消费端。')
      return
    }

    setSaving(true)
    setFormError(null)
    try {
      if (selectedRoute) {
        const res = await api.updateMessageRoute(selectedRoute.id, payload)
        onRoutesMutated({ updated: res.route })
        toast.success(`已保存路由「${res.route.name}」`)
      } else {
        const res = await api.createMessageRoute(payload)
        onRoutesMutated({ created: res.route })
        onSelectRoute(res.route.id)
        toast.success(`已创建路由「${res.route.name}」`)
      }
    } catch (caught) {
      setFormError(errorMessage(caught))
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!selectedRoute || deleting) return
    setDeleting(true)
    try {
      await api.deleteMessageRoute(selectedRoute.id)
      onRoutesMutated({ deletedId: selectedRoute.id })
      setDeleteConfirmOpen(false)
      onSelectRoute(undefined)
      toast.success(`已删除路由「${selectedRoute.name}」`)
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setDeleting(false)
    }
  }

  function addSourceRow() {
    setDraft((cur) => ({
      ...cur,
      sources: [
        ...cur.sources,
        {
          key: `src-${Date.now()}-${cur.sources.length}`,
          sourceKind: 'event_source',
          sourceRef: '',
          emitterMode: 'stream',
          eventTypesText: '',
          keyword: '',
        },
      ],
    }))
  }

  function addTargetRow() {
    setDraft((cur) => ({
      ...cur,
      targets: [
        ...cur.targets,
        {
          key: `tgt-${Date.now()}-${cur.targets.length}`,
          targetKind: outboundChannels.length > 0 ? 'channel' : 'in_app',
          targetId: outboundChannels[0]?.id ?? currentUserId,
          enabled: true,
          messageTemplate: '',
          to: '',
          tableMode: 'append',
          upsertKeyColumn: '',
        },
      ],
    }))
  }

  const editorForm = (
    <form className="messages-card msg-route-editor" onSubmit={(event) => void handleSubmit(event)}>
      <div className="messages-card-head">
        <div className="section-title-group">
          <h2 className="messages-card-title">
            <GitBranch size={15} aria-hidden="true" />
            <span>{selectedRoute ? `路由规则 · ${selectedRoute.name}` : '新建 M:N 消息路由'}</span>
          </h2>
          {selectedRoute ? <DeliveryClassBadge deliveryClass={draft.deliveryClass} /> : null}
        </div>
        <div className="messages-toolbar-actions">
          <SwitchControl
            checked={draft.enabled}
            disabled={saving}
            onChange={(event) => setDraft((cur) => ({ ...cur, enabled: event.target.checked }))}
          >
            {draft.enabled ? '已启用' : '已停用'}
          </SwitchControl>
          {selectedRoute ? (
            <Button
              variant="quiet"
              size="sm"
              className="icon-button"
              aria-label={`删除路由 ${selectedRoute.name}`}
              title="删除路由"
              disabled={saving}
              onClick={() => setDeleteConfirmOpen(true)}
            >
              <Trash2 size={14} />
            </Button>
          ) : null}
          <Button type="submit" variant="primary" size="sm" disabled={saving}>
            <Save size={13} />
            {saving ? '保存中…' : selectedRoute ? '保存路由' : '创建路由'}
          </Button>
        </div>
      </div>

      {formError ? <Notice tone="error">{formError}</Notice> : null}

      <div className="messages-form-grid">
        {!selectedRoute ? (
          <FormField label="归属空间" required>
            <SelectControl
              label="归属空间"
              value={draft.scopeKey}
              options={scopeOptions}
              disabled={saving}
              onChange={(value) => setDraft((cur) => ({ ...cur, scopeKey: value }))}
            />
          </FormField>
        ) : null}
        <FormField label="路由名称" htmlFor={`${formId}-name`} required>
          <input
            id={`${formId}-name`}
            required
            maxLength={120}
            placeholder="例如：核心项目审批路由、告警多端转发"
            value={draft.name}
            disabled={saving}
            onChange={(event) => {
              setDraft((cur) => ({ ...cur, name: event.target.value }))
              setFormError(null)
            }}
          />
        </FormField>
        <FormField label="说明" htmlFor={`${formId}-desc`}>
          <input
            id={`${formId}-desc`}
            maxLength={240}
            placeholder="可选，说明该路由的触发与投递目的"
            value={draft.description}
            disabled={saving}
            onChange={(event) => setDraft((cur) => ({ ...cur, description: event.target.value }))}
          />
        </FormField>
      </div>

      {/* Delivery Class & Server-Supported Policy Bar */}
      <div className="msg-route-policy-box">
        <div className="msg-route-policy-head">
          <SlidersHorizontal size={13} aria-hidden="true" />
          <strong>投递类别与策略</strong>
        </div>
        <div className="segment-control" role="group" aria-label="投递类别">
          {routeDeliveryClasses.map((cls) => (
            <button
              key={cls}
              type="button"
              className={draft.deliveryClass === cls ? 'is-active' : undefined}
              aria-pressed={draft.deliveryClass === cls}
              disabled={saving}
              onClick={() => setDraft((cur) => ({ ...cur, deliveryClass: cls }))}
            >
              {routeDeliveryClassLabels[cls]}
            </button>
          ))}
        </div>
        <div className="msg-policy-fields">
          <FormField label="消费策略 (consumeMode)">
            <div className="msg-policy-readonly" aria-label="消费策略">
              任一消费 (any)
            </div>
          </FormField>
          <FormField label="延迟外推防打扰 (0-600 秒)" htmlFor={`${formId}-delay`} hint="站内未处理超过此秒数后再推送到飞书/邮件">
            <input
              id={`${formId}-delay`}
              type="number"
              min={0}
              max={600}
              value={draft.delayExternalSeconds}
              disabled={saving}
              onChange={(event) =>
                setDraft((cur) => ({
                  ...cur,
                  delayExternalSeconds: Math.min(600, Math.max(0, Number(event.target.value) || 0)),
                }))
              }
            />
          </FormField>
          <FormField label="超时动作 (onTimeout)">
            <div className="msg-policy-readonly" aria-label="超时动作">
              保持等待 (keep_waiting)
            </div>
          </FormField>
        </div>
      </div>

      {/* Two-side M:N Selector: Left Sources | Right Targets */}
      <div className="msg-route-mn-grid">
        {/* Left: Sources */}
        <div className="msg-route-column" aria-label="消息源配置">
          <div className="msg-route-column-head">
            <strong>消息源（{draft.sources.length}）</strong>
            <Button variant="quiet" size="sm" disabled={saving} onClick={addSourceRow}>
              <Plus size={13} />添加源
            </Button>
          </div>
          <div className="msg-route-entries">
            {draft.sources.map((src, idx) => {
              const refOptions = sourceRefOptions(src.sourceKind)
              const hasPreservedFieldFilter = Boolean(src.preservedFieldPath || src.preservedEqualsValue || src.preservedEquals !== undefined)
              return (
                <div key={src.key} className="msg-route-entry-card">
                  <div className="msg-route-entry-head">
                    <span className="msg-route-entry-tag">
                      <SourceKindIcon kind={src.sourceKind} size={13} />
                      <span>源 #{idx + 1}</span>
                    </span>
                    {draft.sources.length > 1 ? (
                      <Button
                        variant="quiet"
                        size="sm"
                        className="icon-button"
                        aria-label={`移除消息源 ${idx + 1}`}
                        disabled={saving}
                        onClick={() =>
                          setDraft((cur) => ({
                            ...cur,
                            sources: cur.sources.filter((item) => item.key !== src.key),
                          }))
                        }
                      >
                        <Trash2 size={12} />
                      </Button>
                    ) : null}
                  </div>
                  <div className="msg-route-entry-row">
                    <select
                      aria-label={`消息源 ${idx + 1} 类型`}
                      value={src.sourceKind}
                      disabled={saving}
                      onChange={(event) => {
                        const nextKind = event.target.value as RouteSourceKind
                        setDraft((cur) => ({
                          ...cur,
                          sources: cur.sources.map((item) =>
                            item.key === src.key
                              ? {
                                  ...item,
                                  sourceKind: nextKind,
                                  sourceRef: '',
                                  emitterMode: defaultEmitterModeFor(nextKind),
                                }
                              : item,
                          ),
                        }))
                      }}
                    >
                      {routeSourceKinds.map((k) => (
                        <option key={k} value={k}>{routeSourceKindLabels[k]}</option>
                      ))}
                    </select>
                    <select
                      aria-label={`消息源 ${idx + 1} 发射模式`}
                      value={src.emitterMode}
                      disabled={saving}
                      onChange={(event) =>
                        setDraft((cur) => ({
                          ...cur,
                          sources: cur.sources.map((item) =>
                            item.key === src.key ? { ...item, emitterMode: event.target.value as RouteEmitterMode } : item,
                          ),
                        }))
                      }
                    >
                      {routeEmitterModes.map((m) => (
                        <option key={m} value={m}>{routeEmitterModeLabels[m]}</option>
                      ))}
                    </select>
                  </div>
                  {refOptions.length > 0 ? (
                    <select
                      aria-label={`消息源 ${idx + 1} 实例`}
                      value={src.sourceRef}
                      disabled={saving}
                      onChange={(event) =>
                        setDraft((cur) => ({
                          ...cur,
                          sources: cur.sources.map((item) =>
                            item.key === src.key ? { ...item, sourceRef: event.target.value } : item,
                          ),
                        }))
                      }
                    >
                      <option value="">选择{routeSourceKindLabels[src.sourceKind]}…</option>
                      {refOptions.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      aria-label={`消息源 ${idx + 1} 标识`}
                      placeholder={`输入 ${routeSourceKindLabels[src.sourceKind]} ID`}
                      value={src.sourceRef}
                      disabled={saving}
                      onChange={(event) =>
                        setDraft((cur) => ({
                          ...cur,
                          sources: cur.sources.map((item) =>
                            item.key === src.key ? { ...item, sourceRef: event.target.value } : item,
                          ),
                        }))
                      }
                    />
                  )}
                  <div className="msg-route-entry-row">
                    <input
                      aria-label={`消息源 ${idx + 1} 事件类型过滤`}
                      className="mono"
                      placeholder="事件类型过滤（逗号分隔，留空为全部）"
                      value={src.eventTypesText}
                      disabled={saving}
                      onChange={(event) =>
                        setDraft((cur) => ({
                          ...cur,
                          sources: cur.sources.map((item) =>
                            item.key === src.key ? { ...item, eventTypesText: event.target.value } : item,
                          ),
                        }))
                      }
                    />
                    <input
                      aria-label={`消息源 ${idx + 1} 关键词过滤`}
                      placeholder="关键词过滤（可选）"
                      value={src.keyword}
                      disabled={saving}
                      onChange={(event) =>
                        setDraft((cur) => ({
                          ...cur,
                          sources: cur.sources.map((item) =>
                            item.key === src.key ? { ...item, keyword: event.target.value } : item,
                          ),
                        }))
                      }
                    />
                  </div>
                  {hasPreservedFieldFilter ? (
                    <span className="muted-tag mono">
                      保留高级字段过滤：{src.preservedFieldPath || 'field'} ={' '}
                      {src.preservedEqualsValue ?? JSON.stringify(src.preservedEquals)}
                    </span>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>

        {/* Right: Targets */}
        <div className="msg-route-column" aria-label="目标消费端配置">
          <div className="msg-route-column-head">
            <strong>消费端 / 目标（{draft.targets.length}）</strong>
            <Button variant="quiet" size="sm" disabled={saving} onClick={addTargetRow}>
              <Plus size={13} />添加目标
            </Button>
          </div>
          <div className="msg-route-entries">
            {draft.targets.map((tgt, idx) => {
              const idOptions = targetIdOptions(tgt.targetKind)
              return (
                <div key={tgt.key} className="msg-route-entry-card">
                  <div className="msg-route-entry-head">
                    <span className="msg-route-entry-tag">
                      <TargetIcon kind={tgt.targetKind} size={13} />
                      <span>目标 #{idx + 1}</span>
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <SwitchControl
                        checked={tgt.enabled}
                        disabled={saving}
                        onChange={(event) =>
                          setDraft((cur) => ({
                            ...cur,
                            targets: cur.targets.map((item) =>
                              item.key === tgt.key ? { ...item, enabled: event.target.checked } : item,
                            ),
                          }))
                        }
                      >
                        {tgt.enabled ? '启' : '停'}
                      </SwitchControl>
                      {draft.targets.length > 1 ? (
                        <Button
                          variant="quiet"
                          size="sm"
                          className="icon-button"
                          aria-label={`移除目标 ${idx + 1}`}
                          disabled={saving}
                          onClick={() =>
                            setDraft((cur) => ({
                              ...cur,
                              targets: cur.targets.filter((item) => item.key !== tgt.key),
                            }))
                          }
                        >
                          <Trash2 size={12} />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <div className="msg-route-entry-row">
                    <select
                      aria-label={`目标 ${idx + 1} 类型`}
                      value={tgt.targetKind}
                      disabled={saving}
                      onChange={(event) => {
                        const nextKind = event.target.value as RouteTargetKind
                        const defaultTarget = nextKind === 'in_app' ? currentUserId : ''
                        setDraft((cur) => ({
                          ...cur,
                          targets: cur.targets.map((item) =>
                            item.key === tgt.key
                              ? {
                                  ...item,
                                  existingId: undefined,
                                  originalTargetKind: undefined,
                                  originalTargetId: undefined,
                                  targetKind: nextKind,
                                  targetId: defaultTarget,
                                  preservedColumnMappings: undefined,
                                  preservedTargetConfig: undefined,
                                  preservedRawPayloadColId: undefined,
                                }
                              : item,
                          ),
                        }))
                      }}
                    >
                      {routeTargetKinds.map((k) => (
                        <option key={k} value={k}>{routeTargetKindLabels[k]}</option>
                      ))}
                    </select>
                    {idOptions.length > 0 ? (
                      <select
                        aria-label={`目标 ${idx + 1} 实例`}
                        value={tgt.targetId}
                        disabled={saving}
                        onChange={(event) => {
                          const nextTargetId = event.target.value
                          setDraft((cur) => ({
                            ...cur,
                            targets: cur.targets.map((item) =>
                              item.key === tgt.key
                                ? {
                                    ...item,
                                    targetId: nextTargetId,
                                    ...(nextTargetId !== item.targetId
                                      ? {
                                          existingId: undefined,
                                          originalTargetKind: undefined,
                                          originalTargetId: undefined,
                                          ...(item.targetKind === 'table'
                                            ? {
                                                preservedColumnMappings: undefined,
                                                preservedTargetConfig: undefined,
                                                preservedRawPayloadColId: undefined,
                                              }
                                            : {}),
                                        }
                                      : {}),
                                  }
                                : item,
                            ),
                          }))
                        }}
                      >
                        <option value="">选择{routeTargetKindLabels[tgt.targetKind]}…</option>
                        {idOptions.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        aria-label={`目标 ${idx + 1} 标识`}
                        placeholder={`输入 ${routeTargetKindLabels[tgt.targetKind]} ID`}
                        value={tgt.targetId}
                        disabled={saving}
                        onChange={(event) => {
                          const nextTargetId = event.target.value
                          setDraft((cur) => ({
                            ...cur,
                            targets: cur.targets.map((item) =>
                              item.key === tgt.key
                                ? {
                                    ...item,
                                    targetId: nextTargetId,
                                    ...(nextTargetId !== item.targetId
                                      ? {
                                          existingId: undefined,
                                          originalTargetKind: undefined,
                                          originalTargetId: undefined,
                                          ...(item.targetKind === 'table'
                                            ? {
                                                preservedColumnMappings: undefined,
                                                preservedTargetConfig: undefined,
                                                preservedRawPayloadColId: undefined,
                                              }
                                            : {}),
                                        }
                                      : {}),
                                  }
                                : item,
                            ),
                          }))
                        }}
                      />
                    )}
                  </div>
                  {tgt.targetKind === 'channel' ? (
                    <div className="msg-route-entry-row">
                      <input
                        aria-label={`目标 ${idx + 1} 接收对象覆盖`}
                        placeholder="接收目标覆盖（如 ou_xxx / 邮箱，留空默认）"
                        value={tgt.to}
                        disabled={saving}
                        onChange={(event) =>
                          setDraft((cur) => ({
                            ...cur,
                            targets: cur.targets.map((item) =>
                              item.key === tgt.key ? { ...item, to: event.target.value } : item,
                            ),
                          }))
                        }
                      />
                      <input
                        aria-label={`目标 ${idx + 1} 消息模板`}
                        placeholder="模板，如 {{summary}}"
                        value={tgt.messageTemplate}
                        disabled={saving}
                        onChange={(event) =>
                          setDraft((cur) => ({
                            ...cur,
                            targets: cur.targets.map((item) =>
                              item.key === tgt.key ? { ...item, messageTemplate: event.target.value } : item,
                            ),
                          }))
                        }
                      />
                    </div>
                  ) : null}
                  {tgt.targetKind === 'table' ? (
                    <>
                      <div className="msg-route-entry-row">
                        <select
                          aria-label={`目标 ${idx + 1} 表格写入模式`}
                          value={tgt.tableMode}
                          disabled={saving}
                          onChange={(event) =>
                            setDraft((cur) => ({
                              ...cur,
                              targets: cur.targets.map((item) =>
                                item.key === tgt.key ? { ...item, tableMode: event.target.value as EventTableWriteMode } : item,
                              ),
                            }))
                          }
                        >
                          <option value="append">追加 (append)</option>
                          <option value="upsert">去重更新 (upsert)</option>
                        </select>
                        {tgt.tableMode === 'upsert' ? (
                          <input
                            aria-label={`目标 ${idx + 1} 唯一键列`}
                            placeholder="唯一匹配列 ID"
                            value={tgt.upsertKeyColumn}
                            disabled={saving}
                            onChange={(event) =>
                              setDraft((cur) => ({
                                ...cur,
                                targets: cur.targets.map((item) =>
                                  item.key === tgt.key ? { ...item, upsertKeyColumn: event.target.value } : item,
                                ),
                              }))
                            }
                          />
                        ) : null}
                      </div>
                      {(tgt.preservedColumnMappings?.length || tgt.preservedRawPayloadColId) ? (
                        <span className="muted-tag">
                          保留高级列配置：
                          {tgt.preservedColumnMappings?.length ? `${tgt.preservedColumnMappings.length} 条列映射` : ''}
                          {tgt.preservedColumnMappings?.length && tgt.preservedRawPayloadColId ? ' · ' : ''}
                          {tgt.preservedRawPayloadColId ? `原始载荷列 ${tgt.preservedRawPayloadColId}` : ''}
                        </span>
                      ) : null}
                    </>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </form>
  )

  return (
    <>
      <header className="module-toolbar messages-toolbar">
        <div className="messages-toolbar-left">
          {onOpenDrawer ? (
            <Button variant="quiet" className="icon-button module-context-toggle" aria-label="打开信息导航" onClick={onOpenDrawer}>
              <Menu size={18} />
            </Button>
          ) : null}
          {selectedRoute ? (
            <Button variant="quiet" size="sm" className="icon-button" aria-label="返回路由总览" onClick={() => onSelectRoute(undefined)}>
              <ArrowLeft size={16} />
            </Button>
          ) : null}
          <h1>{selectedRoute ? selectedRoute.name : '消息路由'}</h1>
          {selectedRoute ? <DeliveryClassBadge deliveryClass={selectedRoute.deliveryClass} /> : null}
        </div>
        <div className="messages-toolbar-actions">
          <Button variant="quiet" size="sm" className="icon-button" aria-label="刷新路由" title="刷新路由" disabled={loading} onClick={onRefresh}>
            <RefreshCw size={15} className={loading ? 'is-spinning' : undefined} />
          </Button>
          {selectedRoute ? (
            <Button variant="quiet" size="sm" onClick={() => onSelectRoute(undefined)}>
              <Plus size={14} />新建路由
            </Button>
          ) : null}
        </div>
      </header>

      <div className="messages-scroll">
        <div className="messages-detail-inner">
          {loadError ? (
            <Notice tone="error">
              <span>加载路由列表失败：{loadError}</span>
              <Button variant="quiet" size="sm" onClick={onRefresh}>重试</Button>
            </Notice>
          ) : routeId && !selectedRoute && !loading ? (
            <Notice tone="warning">
              <span>未找到指定的路由（{routeId}），可能已被删除。</span>
              <Button variant="quiet" size="sm" onClick={() => onSelectRoute(undefined)}>返回路由总览</Button>
            </Notice>
          ) : null}

          {selectedRoute && previewRoute ? (
            <>
              <section className="messages-card" aria-label="单路由流向图">
                <div className="messages-card-head">
                  <h2 className="messages-card-title">
                    <GitBranch size={14} aria-hidden="true" />
                    <span>单路由三列流向（1-hop 实时预览）</span>
                  </h2>
                  <span className="muted-tag">
                    {formatScopeBadge(selectedRoute.scope, selectedRoute.projectId, projectNames)} ·{' '}
                    {previewRoute.sources.length} 源 → {previewRoute.targets.length} 目标
                  </span>
                </div>
                <MessagesFlowGraph
                  routes={[previewRoute]}
                  mode="single-route"
                  focusRouteId={previewRoute.id}
                  onSelectSource={onSelectSource}
                  onSelectChannel={onSelectChannel}
                />
              </section>
              {editorForm}
            </>
          ) : routeId ? (
            loading && !loadError ? (
              <section className="messages-card">
                <p className="muted-note">正在加载路由详情…</p>
              </section>
            ) : null
          ) : (
            <>
              {editorForm}
              <section className="messages-card" aria-label="已配置路由总览">
                <div className="messages-card-head">
                  <h2 className="messages-card-title">
                    <GitBranch size={15} aria-hidden="true" />
                    <span>已配置路由（{routes.length}）</span>
                  </h2>
                </div>
                {routes.length === 0 ? (
                  <p className="muted-note">尚未配置路由。可在上方表单新建第一条 M:N 消息路由，将多个消息源汇聚并分发至站内待处理、飞书/邮件渠道、会话或脚本。</p>
                ) : (
                  <div className="msg-overview-cards">
                    {routes.map((route) => (
                      <button
                        key={route.id}
                        type="button"
                        className="msg-overview-card"
                        onClick={() => onSelectRoute(route.id)}
                      >
                        <div className="msg-overview-card-head">
                          <StatusDot tone={route.enabled ? 'online' : 'idle'} label={route.enabled ? '已启用' : '已停用'} />
                          <strong>{route.name}</strong>
                          <DeliveryClassBadge deliveryClass={route.deliveryClass} />
                        </div>
                        <div className="msg-overview-card-meta">
                          <span>{formatScopeBadge(route.scope, route.projectId, projectNames)}</span>
                          <span>{route.sources.length} 源 → {route.targets.length} 目标</span>
                          {route.policy.delayExternalSeconds ? <span>延迟 {route.policy.delayExternalSeconds}s</span> : null}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteConfirmOpen && Boolean(selectedRoute)}
        title={selectedRoute ? `删除路由「${selectedRoute.name}」？` : '删除路由？'}
        description="删除后该路由将立即停止匹配和投递，相关配置无法恢复。"
        confirmLabel="确认删除"
        busyLabel="删除中…"
        variant="danger"
        busy={deleting}
        onCancel={() => { if (!deleting) setDeleteConfirmOpen(false) }}
        onConfirm={() => void handleDelete()}
      />
    </>
  )
}
