import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Inbox,
  Menu,
  RefreshCw,
  Send,
  ShieldAlert,
} from 'lucide-react'
import type { PlatformApi } from './api'
import type { InteractionOption, MessageInteraction, MessageScope } from './message-contract'
import { interactionStatusLabels, interactionViaLabels } from './message-contract'
import { formatScopeBadge } from './messages-icons'
import { SelectControl } from './select-control'
import type { ChoiceOption } from './select-control'
import { useToast } from './toast'
import type { Project } from './types'
import { Button, Notice, time } from './ui'
import { errorMessage } from './use-platform'

type Props = {
  api: PlatformApi
  active: boolean
  projects: readonly Project[]
  onOpenDrawer?: () => void
  onOpenSession?: (sessionId: string) => void
  /** Receives ONLY global unfiltered openCount so sidebar & overview badges are never overwritten by local filters */
  onOpenCountChanged?: (globalOpenCount: number) => void
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `web-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function optionVariant(option: InteractionOption): 'primary' | 'danger' | 'default' {
  const kind = (option.kind ?? option.id).toLowerCase()
  if (kind.includes('reject') || kind.includes('deny')) return 'danger'
  if (kind.includes('allow_once') || kind.includes('approve')) return 'primary'
  return 'default'
}

function describeResolution(item: MessageInteraction): string {
  const res = item.resolution
  if (!res) return '已处理'
  const actor = res.actorName || res.actorUserId || '系统'
  const via = interactionViaLabels[res.via] ?? res.via
  if (res.answerText) {
    return `已由 ${actor} 通过 ${via} 回复「${res.answerText}」`
  }
  const chosen = item.options.find((o) => o.id === res.optionId)?.name || res.optionId || '已处理'
  return `已由 ${actor} 通过 ${via} 选择「${chosen}」`
}

export function MessagesInboxView({
  api,
  active,
  projects,
  onOpenDrawer,
  onOpenSession,
  onOpenCountChanged,
}: Props) {
  const toast = useToast()
  const isSiteAdmin = Boolean(api.currentUser?.isSiteAdmin)
  const [statusFilter, setStatusFilter] = useState<'open' | 'resolved' | 'all'>('open')
  const [scopeFilter, setScopeFilter] = useState<string>('')
  const [interactions, setInteractions] = useState<MessageInteraction[]>([])
  const [globalOpenCount, setGlobalOpenCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [raceNoticeById, setRaceNoticeById] = useState<Record<string, string>>({})
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({})
  const requestSeqRef = useRef(0)

  const projectNames = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const scopeFilterOptions = useMemo<ChoiceOption<string>[]>(
    () => [
      { value: '', label: '全部空间' },
      ...(isSiteAdmin ? [{ value: 'scope:system', label: '系统全局' }] : []),
      { value: 'scope:personal', label: '个人空间' },
      ...projects.map((p) => ({ value: p.id, label: `项目 · ${p.name}` })),
    ],
    [isSiteAdmin, projects],
  )

  const reload = useCallback(
    async (options: { signal?: AbortSignal; silent?: boolean } = {}) => {
      if (api.hasLegacyCredential) return
      const seq = ++requestSeqRef.current
      if (!options.silent) setLoading(true)
      setLoadError(null)
      const isGlobalOpenQuery = statusFilter === 'open' && !scopeFilter
      const queryScope: MessageScope | undefined =
        scopeFilter === 'scope:system'
          ? 'system'
          : scopeFilter === 'scope:personal'
            ? 'personal'
            : scopeFilter
              ? 'project'
              : undefined
      const queryProjectId =
        scopeFilter && !scopeFilter.startsWith('scope:') ? scopeFilter : undefined
      try {
        const listPromise = api.listMessageInteractions(
          {
            status: statusFilter,
            ...(queryScope ? { scope: queryScope } : {}),
            ...(queryProjectId ? { projectId: queryProjectId } : {}),
            limit: 50,
          },
          options.signal,
        )
        const globalPromise = isGlobalOpenQuery
          ? null
          : api.listMessageInteractions({ status: 'open', limit: 1 }, options.signal).catch(() => null)

        const [listRes, globalRes] = await Promise.all([listPromise, globalPromise])
        if (options.signal?.aborted || seq !== requestSeqRef.current) return

        setInteractions(listRes.interactions)
        if (isGlobalOpenQuery) {
          setGlobalOpenCount(listRes.openCount)
          onOpenCountChanged?.(listRes.openCount)
        } else if (globalRes) {
          setGlobalOpenCount(globalRes.openCount)
          onOpenCountChanged?.(globalRes.openCount)
        }
      } catch (caught) {
        if (!options.signal?.aborted && seq === requestSeqRef.current) {
          setLoadError(errorMessage(caught))
        }
      } finally {
        if (!options.signal?.aborted && seq === requestSeqRef.current && !options.silent) {
          setLoading(false)
        }
      }
    },
    [api, statusFilter, scopeFilter, onOpenCountChanged],
  )

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    void reload({ signal: controller.signal })
    return () => controller.abort()
  }, [active, reload])

  // Lightweight auto-refresh on window focus, tab visibility, and 15s interval while visible
  useEffect(() => {
    if (!active || api.hasLegacyCredential) return
    const refreshIfVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      void reload({ silent: true })
    }
    const timer = window.setInterval(refreshIfVisible, 15_000)
    window.addEventListener('focus', refreshIfVisible)
    document.addEventListener('visibilitychange', refreshIfVisible)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshIfVisible)
      document.removeEventListener('visibilitychange', refreshIfVisible)
    }
  }, [active, api.hasLegacyCredential, reload])

  async function submitResponse(
    interaction: MessageInteraction,
    payload: { optionId?: string; answerText?: string },
    label: string,
    key: string,
  ) {
    if (busyKey) return
    setBusyKey(key)
    setRaceNoticeById((prev) => {
      if (!prev[interaction.id]) return prev
      const next = { ...prev }
      delete next[interaction.id]
      return next
    })
    try {
      const res = await api.respondMessageInteraction(interaction.id, {
        ...payload,
        idempotencyKey: createIdempotencyKey(),
        via: 'web',
      })
      const updated = res.interaction
      setInteractions((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))

      if (res.outcome === 'won') {
        if (payload.answerText !== undefined) {
          setAnswerDrafts((prev) => {
            const next = { ...prev }
            delete next[interaction.id]
            return next
          })
        }
        toast.success(`已提交「${label}」`)
        void reload({ silent: true })
      } else if (res.outcome === 'lost_race') {
        const msg = `该请求${describeResolution(updated)}，状态已自动同步。`
        setRaceNoticeById((prev) => ({ ...prev, [interaction.id]: msg }))
        toast.warning(msg)
        void reload({ silent: true })
      } else {
        const msg = res.detail || '该待处理请求已过期或无法执行，状态已同步。'
        setRaceNoticeById((prev) => ({ ...prev, [interaction.id]: msg }))
        toast.warning(msg)
        void reload({ silent: true })
      }
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setBusyKey(null)
    }
  }

  function handleOptionRespond(interaction: MessageInteraction, option: InteractionOption) {
    void submitResponse(interaction, { optionId: option.id }, option.name, `${interaction.id}:${option.id}`)
  }

  function handleFreeTextSubmit(event: FormEvent, interaction: MessageInteraction) {
    event.preventDefault()
    const text = (answerDrafts[interaction.id] ?? '').trim()
    if (!text) return
    void submitResponse(interaction, { answerText: text }, '回复', `${interaction.id}:text`)
  }

  return (
    <>
      <header className="module-toolbar messages-toolbar">
        <div className="messages-toolbar-left">
          {onOpenDrawer ? (
            <Button variant="quiet" className="icon-button module-context-toggle" aria-label="打开信息导航" onClick={onOpenDrawer}>
              <Menu size={18} />
            </Button>
          ) : null}
          <h1>待处理</h1>
          {globalOpenCount > 0 ? <span className="msg-count-pill is-accent">{globalOpenCount} 项待办</span> : null}
        </div>
        <div className="messages-toolbar-actions">
          <div className="segment-control" role="group" aria-label="待处理状态筛选">
            {([
              ['open', '待处理'],
              ['resolved', '已处理'],
              ['all', '全部'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={statusFilter === value ? 'is-active' : undefined}
                aria-pressed={statusFilter === value}
                onClick={() => setStatusFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {isSiteAdmin || projects.length > 0 ? (
            <SelectControl
              label="按空间筛选"
              compact
              value={scopeFilter}
              options={scopeFilterOptions}
              onChange={setScopeFilter}
            />
          ) : null}
          <Button variant="quiet" size="sm" className="icon-button" aria-label="刷新待处理" title="刷新待处理" disabled={loading} onClick={() => void reload()}>
            <RefreshCw size={15} className={loading ? 'is-spinning' : undefined} />
          </Button>
        </div>
      </header>

      <div className="messages-scroll">
        <div className="messages-detail-inner">
          {loadError ? (
            <Notice tone="error">
              <span>无法加载待处理列表：{loadError}</span>
              <Button variant="quiet" size="sm" onClick={() => void reload()}>重试</Button>
            </Notice>
          ) : null}

          {loading && interactions.length === 0 ? (
            <p className="muted-note" role="status">正在加载待处理请求…</p>
          ) : !loadError && interactions.length === 0 ? (
            <div className="messages-empty-card">
              <span className="memory-empty-icon"><Inbox size={24} strokeWidth={1.5} aria-hidden="true" /></span>
              <h2>{statusFilter === 'open' ? '暂无待处理审批或提问' : '暂无相关记录'}</h2>
              <p>当会话请求权限审批或 Agent 主动提问时，所有设备都会实时同步到此处；任一端批准后其余端自动收敛。</p>
            </div>
          ) : (
            <div className="msg-inbox-list" role="list" aria-label="待处理列表">
              {interactions.map((item) => {
                const detailEntries = Object.entries(item.details ?? {}).slice(0, 4)
                const hasWebOnlyOption = item.options.some((o) => !o.externalAllowed)
                const raceNotice = raceNoticeById[item.id]
                const isItemBusy = Boolean(busyKey?.startsWith(`${item.id}:`))
                const draftText = answerDrafts[item.id] ?? ''

                return (
                  <article key={item.id} className={`messages-card msg-inbox-card${item.status === 'open' ? ' is-open' : ' is-settled'}`} role="listitem">
                    <div className="messages-card-head">
                      <div className="section-title-group">
                        <h2 className="messages-card-title">{item.title}</h2>
                        <span className={`msg-status-badge msg-status-${item.status === 'open' ? 'pending' : item.status === 'resolved' ? 'succeeded' : 'skipped'}`}>
                          {interactionStatusLabels[item.status]}
                        </span>
                        <span className={item.scope === 'system' ? 'msg-class-badge msg-class-interaction' : 'muted-tag'}>
                          {formatScopeBadge(item.scope, item.projectId, projectNames)}
                        </span>
                      </div>
                      <div className="messages-toolbar-actions">
                        {item.subjectKind === 'session' && item.subjectId && onOpenSession ? (
                          <Button
                            variant="quiet"
                            size="sm"
                            onClick={() => onOpenSession(item.subjectId)}
                          >
                            <ExternalLink size={13} />
                            <span>{item.subjectName || '打开会话'}</span>
                          </Button>
                        ) : item.subjectName ? (
                          <span className="muted-tag">{item.subjectName}</span>
                        ) : null}
                        {item.createdAt ? <span className="muted-note">{time(item.createdAt)}</span> : null}
                      </div>
                    </div>

                    {item.summary ? <p className="msg-inbox-summary">{item.summary}</p> : null}

                    {detailEntries.length > 0 ? (
                      <dl className="msg-inbox-details">
                        {detailEntries.map(([k, v]) => (
                          <div key={k} className="msg-inbox-detail-row">
                            <dt>{k}</dt>
                            <dd className="mono">{typeof v === 'string' ? v : JSON.stringify(v)}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}

                    {raceNotice ? <Notice tone="warning">{raceNotice}</Notice> : null}

                    {item.status === 'open' ? (
                      item.options.length > 0 ? (
                        <div className="msg-inbox-actions-bar">
                          <div className="msg-inbox-option-buttons">
                            {item.options.map((opt) => (
                              <Button
                                key={opt.id}
                                variant={optionVariant(opt)}
                                size="sm"
                                disabled={!item.canRespond || isItemBusy}
                                onClick={() => handleOptionRespond(item, opt)}
                              >
                                {!opt.externalAllowed ? <ShieldAlert size={13} aria-hidden="true" /> : null}
                                <span>{busyKey === `${item.id}:${opt.id}` ? '提交中…' : opt.name}</span>
                              </Button>
                            ))}
                          </div>
                          <div className="msg-inbox-hints">
                            {hasWebOnlyOption ? (
                              <span className="msg-web-only-hint">
                                <ShieldAlert size={12} aria-hidden="true" />
                                含高危选项（仅限网页端确认）
                              </span>
                            ) : null}
                            {item.expiresAt ? (
                              <span className="muted-note">
                                <Clock size={12} aria-hidden="true" /> 截止 {time(item.expiresAt)}
                              </span>
                            ) : null}
                            {!item.canRespond ? (
                              <span className="muted-note">仅会话所有者或有写权限成员可操作</span>
                            ) : null}
                          </div>
                        </div>
                      ) : (
                        /* Optionless agent.question -> free-text answer form */
                        <form className="msg-inbox-freetext-form" onSubmit={(event) => handleFreeTextSubmit(event, item)}>
                          <textarea
                            aria-label={`回复 ${item.title}`}
                            className="table-drawer-textarea"
                            rows={2}
                            placeholder="输入你的回复内容…"
                            value={draftText}
                            disabled={!item.canRespond || isItemBusy}
                            onChange={(event) =>
                              setAnswerDrafts((prev) => ({ ...prev, [item.id]: event.target.value }))
                            }
                          />
                          <div className="msg-inbox-actions-bar">
                            <div className="msg-inbox-hints">
                              {item.expiresAt ? (
                                <span className="muted-note">
                                  <Clock size={12} aria-hidden="true" /> 截止 {time(item.expiresAt)}
                                </span>
                              ) : null}
                              {!item.canRespond ? (
                                <span className="muted-note">仅会话所有者或有写权限成员可回复</span>
                              ) : null}
                            </div>
                            <Button
                              type="submit"
                              variant="primary"
                              size="sm"
                              disabled={!item.canRespond || isItemBusy || !draftText.trim()}
                            >
                              <Send size={13} />
                              {busyKey === `${item.id}:text` ? '提交中…' : '提交回复'}
                            </Button>
                          </div>
                        </form>
                      )
                    ) : item.resolution ? (
                      <div className="msg-inbox-resolution">
                        <CheckCircle2 size={14} aria-hidden="true" />
                        <span>
                          {describeResolution(item)}
                          {item.resolution.resolvedAt ? ` · ${time(item.resolution.resolvedAt)}` : ''}
                        </span>
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
