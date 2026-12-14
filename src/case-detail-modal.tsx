import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Hand,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react'
import { dependencyWaves, groupByOwner, ProtocolSteps, WorkerLinks } from './case-tree'
import { SessionActivity } from './session-activity'
import { statusNames } from './ui'
import { ApiError } from './api'
import { Badge, Textarea, UIButton } from '@/components/ui'
import { formatCaseEvent, formatEvidenceValue } from './domains/automation/case-event-format'
import type { CaseEventCategory } from './domains/automation/case-event-format'
import { subscribeKernelHints } from './kernel-hints'
import type {
  Case,
  CaseActionResult,
  CaseDetailResponse,
  CaseEvent,
  CaseEventsResponse,
  CaseStatus,
  Session,
  CaseTakeoverResult,
  DecideCaseInput,
  DecisionOption,
} from './types'
import {
  caseQueueReasonLabel,
  caseStatusLabels,
  isTerminalCaseStatus,
} from './types'
import { Modal, Notice, SegmentedControl, time } from './ui'
import { errorMessage } from './use-platform'
import './resident-agents.css'

type TimelineFilter = 'all' | CaseEventCategory

export function caseStatusLabel(status: CaseStatus): string {
  return caseStatusLabels[status] ?? status
}

export function caseStatusBadgeVariant(status: CaseStatus): 'warning' | 'pill' | 'success' | 'secondary' | 'destructive' {
  switch (status) {
    case 'waiting_decision':
    case 'waiting_human':
    case 'blocked':
      return 'warning'
    case 'running':
    case 'observing':
    case 'queued':
    case 'waiting_dependencies':
      return 'pill'
    case 'succeeded':
      return 'success'
    case 'failed':
      return 'destructive'
    case 'canceled':
    default:
      return 'secondary'
  }
}

function decisionButtonVariant(option: DecisionOption): 'default' | 'destructive' | 'outline' {
  const id = option.id.toLowerCase()
  if (id === 'approve' || id === 'accept') return 'default'
  if (id === 'reject' || id === 'cancel') return 'destructive'
  return 'outline'
}

function shortCommit(sha?: string): string {
  if (!sha) return ''
  const trimmed = sha.trim()
  return trimmed.length > 10 ? trimmed.slice(0, 10) : trimmed
}

function extractCandidateCommit(detail: CaseDetailResponse | null, events: readonly CaseEvent[]): string {
  if (detail?.candidateCommit?.trim()) return detail.candidateCommit.trim()
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const ev = events[i]
    if (!ev.payload || typeof ev.payload !== 'object' || Array.isArray(ev.payload)) continue
    const payload = ev.payload as Record<string, unknown>
    if (ev.type === 'case.candidate_pinned' && typeof payload.headCommit === 'string' && payload.headCommit.trim()) {
      return payload.headCommit.trim()
    }
    if (ev.type === 'case.fact_recorded' && payload.values && typeof payload.values === 'object' && !Array.isArray(payload.values)) {
      const values = payload.values as Record<string, unknown>
      if (payload.kind === 'integration' && typeof values.integratedHead === 'string' && values.integratedHead.trim()) {
        return values.integratedHead.trim()
      }
      if (payload.kind === 'git_diff' && typeof values.headCommit === 'string' && values.headCommit.trim()) {
        return values.headCommit.trim()
      }
    }
  }
  return ''
}

export type CaseDetailModalProps = {
  caseId: string
  initialCase?: Case | null
  canDecide?: boolean
  onLoadDetail?: (caseId: string, signal?: AbortSignal) => Promise<CaseDetailResponse>
  onLoadEvents?: (caseId: string, afterSeq: number, signal?: AbortSignal) => Promise<CaseEventsResponse>
  onDecide?: (caseId: string, input: DecideCaseInput) => Promise<CaseActionResult>
  onRetry?: (caseId: string, reason: string) => Promise<CaseActionResult>
  onCancel?: (caseId: string, reason: string) => Promise<CaseActionResult>
  onTakeover?: (caseId: string) => Promise<CaseTakeoverResult>
  onOpenSession?: (sessionId: string) => void
  onCaseUpdated?: (updated: Case) => void
  onClose: () => void
}

type RoomProps = {
  cases: readonly Case[]
  sessions: readonly Session[]
  onOpenCase: (id: string) => void
}

export function CaseWarRoom(props: Omit<CaseDetailModalProps, 'onClose'> & RoomProps) {
  return <CaseDetail key={props.caseId} {...props} />
}

export function CaseDetailModal(props: CaseDetailModalProps) {
  return <CaseDetail {...props} />
}

function CaseDetail({
  cases = [],
  sessions = [],
  onOpenCase,
  caseId,
  initialCase = null,
  canDecide = true,
  onLoadDetail,
  onLoadEvents,
  onDecide,
  onRetry,
  onCancel,
  onTakeover,
  onOpenSession,
  onCaseUpdated,
  onClose,
}: Omit<CaseDetailModalProps, 'onClose'> & Partial<RoomProps> & { onClose?: () => void }) {
  const commentId = useId()
  const [navStack, setNavStack] = useState<string[]>([])
  const activeCaseId = navStack.length > 0 ? navStack[navStack.length - 1] : caseId

  const [loadedDetail, setDetail] = useState<CaseDetailResponse | null>(() =>
    initialCase && activeCaseId === initialCase.id
      ? { case: initialCase, protocolId: '', protocolHash: '', configVersion: 0, children: [], dependsOn: [] }
      : null,
  )
  const detail = loadedDetail?.case.id === activeCaseId ? loadedDetail : null
  const lastSeqRef = useRef(0)
  const [events, setEvents] = useState<CaseEvent[]>([])
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>('all')
  const [loading, setLoading] = useState(Boolean(onLoadDetail))
  const [loadError, setLoadError] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [actionBusy, setActionBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [conflictNotice, setConflictNotice] = useState<string | null>(null)
  const [takeoverInfo, setTakeoverInfo] = useState<CaseTakeoverResult | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const loadDetailRef = useRef(onLoadDetail)
  loadDetailRef.current = onLoadDetail
  const loadEventsRef = useRef(onLoadEvents)
  loadEventsRef.current = onLoadEvents
  const updatedRef = useRef(onCaseUpdated)
  updatedRef.current = onCaseUpdated

  useEffect(() => {
    setNavStack([])
  }, [caseId])

  useEffect(() => {
    setComment('')
    setActionError(null)
    setConflictNotice(null)
    setTakeoverInfo(null)
    lastSeqRef.current = 0
    setEvents([])
  }, [activeCaseId])

  const triggerReload = useCallback(() => {
    setReloadTick((tick) => tick + 1)
  }, [])

  useEffect(() => {
    const loader = loadDetailRef.current
    const eventLoader = loadEventsRef.current
    if (!loader) {
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setLoadError(null)
    async function loadEvents() {
      const incoming: CaseEvent[] = []
      let afterSeq = lastSeqRef.current
      while (eventLoader && !controller.signal.aborted) {
        const page = await eventLoader(activeCaseId, afterSeq, controller.signal)
        incoming.push(...page.items)
        if (page.items.length < 100 || page.nextAfterSeq <= afterSeq) break
        afterSeq = page.nextAfterSeq
      }
      return incoming
    }
    void Promise.all([
      loader(activeCaseId, controller.signal),
      loadEvents(),
    ])
      .then(([detailRes, eventsRes]) => {
        if (controller.signal.aborted) return
        setDetail(detailRes)
        updatedRef.current?.(detailRes.case)
        if (eventsRes.length) {
          for (const event of eventsRes) lastSeqRef.current = Math.max(lastSeqRef.current, event.seq)
          setEvents((previous) => {
            const bySeq = new Map(previous.map((event) => [event.seq, event]))
            for (const event of eventsRes) bySeq.set(event.seq, event)
            return [...bySeq.values()].sort((a, b) => a.seq - b.seq)
          })
        }
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setLoadError(errorMessage(caught))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [activeCaseId, reloadTick])

  const childIdSet = useMemo(() => new Set((detail?.children ?? []).map((c) => c.id)), [detail?.children])

  useEffect(() => {
    return subscribeKernelHints((batch) => {
      if (batch.reconnect) {
        triggerReload()
        return
      }
      if (batch.hints.some((h) => h.kind === 'case' && (h.id === activeCaseId || childIdSet.has(h.id)))) {
        triggerReload()
      }
    })
  }, [activeCaseId, childIdSet, triggerReload])

  const item = detail?.case ?? (activeCaseId === initialCase?.id ? initialCase : null)
  const actionsDisabled = loading || !detail || Boolean(loadError || actionBusy)
  const packet = detail?.decisionPacket
  const index = useMemo(() => new Map(cases.map((entry) => [entry.id, entry])), [cases])
  const ancestors: { id: string; title: string }[] = []
  const seen = new Set([activeCaseId])
  for (let id = item?.parentCaseId; id && !seen.has(id); id = index.get(id)?.parentCaseId) {
    seen.add(id)
    ancestors.unshift({ id, title: index.get(id)?.title || id })
  }
  const byParent = useMemo(() => groupByOwner(cases, (entry) => entry.parentCaseId), [cases])
  const workers = useMemo(() => groupByOwner(sessions, (session) => session.caseId), [sessions])
  const children = new Map((byParent.get(activeCaseId) ?? []).map((entry) => [entry.id, entry]))
  for (const child of detail?.children ?? []) {
    const cached = children.get(child.id)
    if (!cached || child.lastSeq >= cached.lastSeq) children.set(child.id, { ...cached, ...child })
  }
  const { waves, unresolved } = dependencyWaves([...children.values()])
  const dependsOn = detail?.dependsOn.length ? detail.dependsOn : item?.dependsOn ?? []
  const navigate = onOpenCase ?? ((id: string) => setNavStack((prev) => [...prev, id]))
  const candidateCommit = useMemo(() => extractCandidateCommit(detail, events), [detail, events])
  const formattedEvents = useMemo(() => events.map(formatCaseEvent), [events])
  const visibleEvents = useMemo(
    () => (timelineFilter === 'all' ? formattedEvents : formattedEvents.filter((ev) => ev.category === timelineFilter)),
    [formattedEvents, timelineFilter],
  )

  async function submitDecision(option: DecisionOption) {
    if (!item || !packet || !onDecide || actionsDisabled) return
    setActionBusy(`decide:${option.id}`)
    setActionError(null)
    setConflictNotice(null)
    try {
      await onDecide(item.id, {
        packetId: packet.id,
        expectedSeq: packet.expectedSeq,
        optionId: option.id,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      })
      setComment('')
      triggerReload()
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409 && caught.code === 'DECISION_ALREADY_RECORDED') {
        setConflictNotice('该审批决策已由其他入口或协作者完成，已自动刷新为最新状态，无需重复提交。')
        triggerReload()
      } else {
        setActionError(errorMessage(caught))
      }
    } finally {
      setActionBusy(null)
    }
  }

  async function handleRetry() {
    if (!item || !onRetry || actionsDisabled) return
    setActionBusy('retry')
    setActionError(null)
    try {
      await onRetry(item.id, comment.trim() || '人工发起重试')
      setComment('')
      triggerReload()
    } catch (caught) {
      setActionError(errorMessage(caught))
    } finally {
      setActionBusy(null)
    }
  }

  async function handleCancel() {
    if (!item || !onCancel || actionsDisabled) return
    setActionBusy('cancel')
    setActionError(null)
    try {
      await onCancel(item.id, comment.trim() || '人工取消事项')
      setComment('')
      triggerReload()
    } catch (caught) {
      setActionError(errorMessage(caught))
    } finally {
      setActionBusy(null)
    }
  }

  async function handleTakeover() {
    if (!item || !onTakeover || actionsDisabled) return
    setActionBusy('takeover')
    setActionError(null)
    try {
      const res = await onTakeover(item.id)
      setTakeoverInfo(res)
      triggerReload()
    } catch (caught) {
      setActionError(errorMessage(caught))
    } finally {
      setActionBusy(null)
    }
  }

  const isTerminal = item ? isTerminalCaseStatus(item.status) : false
  const queueText = item?.queueReason ? caseQueueReasonLabel(item.queueReason) : ''

  const actions = item && canDecide && !isTerminal && (packet || onRetry || onCancel || onTakeover) ? (
    <div className="case-sticky-actions">
      <div className="grid gap-3">
        {actionError ? <Notice tone="error">{actionError}</Notice> : null}

        {packet ? (
          <div className="case-decision-panel" role="region" aria-label="待人工确认决策">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm font-semibold text-foreground">
                {caseQueueReasonLabel(packet.reason) || '请确认后续执行动作'}
              </strong>
              <Badge variant="warning">第 {packet.attempt} 轮 · {packet.nodeId || '人工审批'}</Badge>
            </div>
            {packet.facts.length > 0 ? (
              <div className="case-decision-facts" aria-label="受信平台事实摘要">
                {packet.facts.map((fact) => (
                  <div key={`${fact.seq}-${fact.kind}`} className="case-decision-fact-row">
                    <span className="text-muted-foreground">{fact.label || fact.kind}</span>
                    <span className="font-medium text-foreground">{formatEvidenceValue(fact.value)}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="case-field-stack">
          <label className="case-field-label" htmlFor={commentId}>操作备注（选填）</label>
          <Textarea
            id={commentId}
            rows={2}
            disabled={actionsDisabled}
            placeholder="填写审批意见、重试原因或取消说明…"
            value={comment}
            onChange={(event) => {
              setComment(event.target.value)
              setActionError(null)
            }}
          />
        </div>

        <div className="case-action-buttons">
          {packet && onDecide
            ? packet.options.map((option) => (
                <UIButton
                  key={option.id}
                  type="button"
                  variant={decisionButtonVariant(option)}
                  size="sm"
                  title={option.description || undefined}
                  disabled={actionsDisabled}
                  onClick={() => void submitDecision(option)}
                >
                  <CheckCircle2 size={13} />
                  {actionBusy === `decide:${option.id}` ? '提交中…' : option.label}
                </UIButton>
              ))
            : null}
          {item.status === 'blocked' && onRetry ? (
            <UIButton
              type="button"
              variant="outline"
              size="sm"
              disabled={actionsDisabled}
              onClick={() => void handleRetry()}
            >
              <RotateCcw size={13} />
              {actionBusy === 'retry' ? '重试中…' : '重试执行'}
            </UIButton>
          ) : null}
          {onTakeover ? (
            <UIButton
              type="button"
              variant="outline"
              size="sm"
              disabled={actionsDisabled}
              onClick={() => void handleTakeover()}
            >
              <Hand size={13} />
              {actionBusy === 'takeover' ? '接管中…' : '人工接管'}
            </UIButton>
          ) : null}
          {onCancel ? (
            <UIButton
              type="button"
              variant="ghost"
              size="sm"
              disabled={actionsDisabled}
              onClick={() => void handleCancel()}
            >
              <XCircle size={13} />
              {actionBusy === 'cancel' ? '取消中…' : '取消事项'}
            </UIButton>
          ) : null}
        </div>
      </div>
    </div>
  ) : null

  const content = (
      <div className={onClose ? 'dialog-body case-detail-body' : 'case-detail-body'}>
        {!onClose && item && <header>
          <nav className="case-line" aria-label="事项路径">
            {ancestors.map((ancestor) => <span key={ancestor.id}>
              <button type="button" onClick={() => navigate(ancestor.id)}>{ancestor.title}</button> →
            </span>)}
            <span>事项作战室</span>
            {item.sourceSessionId && onOpenSession && <UIButton variant="ghost" size="sm"
              onClick={() => onOpenSession(item.sourceSessionId!)}><ExternalLink size={13} />返回来源对话</UIButton>}
          </nav>
          <h2 aria-current="page">{item.title}</h2>
        </header>}
        {navStack.length > 0 ? (
          <div>
            <UIButton
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setNavStack((prev) => prev.slice(0, -1))}
            >
              <ArrowLeft size={13} />返回上级事项
            </UIButton>
          </div>
        ) : null}

        {loadError ? (
          <Notice tone="error">
            <span>加载事项详情失败：{loadError}</span>
            <UIButton type="button" variant="ghost" size="sm" onClick={triggerReload}>重试</UIButton>
          </Notice>
        ) : null}

        {conflictNotice ? <Notice tone="warning">{conflictNotice}</Notice> : null}

        {takeoverInfo ? (
          <Notice tone="info">
            <span>
              已停止自动执行并转交人工接管
              {takeoverInfo.branch ? `（分支 ${takeoverInfo.branch}）` : ''}
              {takeoverInfo.candidate ? `，候选提交 ${takeoverInfo.candidate.slice(0, 10)}` : ''}。
            </span>
          </Notice>
        ) : null}

        {loading && !item ? (
          <p className="muted-note" role="status">正在加载事项详情…</p>
        ) : item ? (
          <>
            <div className="case-detail-summary-bar">
              <Badge variant={caseStatusBadgeVariant(item.status)}>{caseStatusLabel(item.status)}</Badge>
              {detail?.protocolId ? <Badge variant="secondary">{detail.protocolId}</Badge> : null}
              {detail?.integrationBranch ? (
                <Badge variant="outline" title={`集成分支 ${detail.integrationBranch}`}>
                  <GitBranch size={11} aria-hidden="true" />
                  {detail.integrationBranch}
                </Badge>
              ) : null}
              {candidateCommit ? (
                <Badge variant="outline" title={`候选提交 ${candidateCommit}`}>
                  <GitCommitHorizontal size={11} aria-hidden="true" />
                  候选提交 {shortCommit(candidateCommit)}
                </Badge>
              ) : null}
              <span className="case-detail-meta-text">
                {[
                  item.nodeId ? `当前节点 ${item.nodeId}` : null,
                  `第 ${item.attempt} 轮`,
                  detail?.configVersion ? `配置版本 v${detail.configVersion}` : null,
                  item.updatedAt ? `更新于 ${time(item.updatedAt)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
              <UIButton
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="刷新事项详情"
                disabled={loading}
                onClick={triggerReload}
              >
                <RefreshCw size={13} className={loading ? 'animate-spin' : undefined} />
              </UIButton>
            </div>

            <ProtocolSteps item={{ ...item, protocolNodes: detail?.protocolNodes ?? item.protocolNodes ?? index.get(item.id)?.protocolNodes }} />
            {!onClose && actions}
            {queueText ? (
              <Notice tone={item.status === 'blocked' || item.queueReason === 'merge_conflict' || item.queueReason === 'child_failed' ? 'warning' : 'info'}>
                <span>当前状态说明：{queueText}</span>
              </Notice>
            ) : null}

            {(onClose && item.sourceSessionId && onOpenSession) ? (
              <div className="case-detail-section">
                <h4>关联记录</h4>
                <div className="case-action-buttons">
                  <UIButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onClose()
                      onOpenSession(item.sourceSessionId!)
                    }}
                  >
                    <ExternalLink size={13} />查看来源对话
                  </UIButton>
                </div>
              </div>
            ) : null}

            {dependsOn.length > 0 && <div className="case-line">前置依赖
              {dependsOn.map((id) => <UIButton key={id} variant="outline" size="sm" onClick={() => navigate(id)}>
                <GitMerge size={12} />{index.get(id)?.title ?? id}
              </UIButton>)}
            </div>}
            {children.size > 0 && <section className="case-detail-section">
              <h4>里程碑与依赖</h4>
              {[...waves, ...(unresolved.length ? [unresolved] : [])].map((wave, i) => (
                <div key={i} className="grid gap-2">
                  <strong className="case-detail-meta-text">{i === waves.length ? '依赖缺失或存在循环' : `Wave ${i + 1}`}</strong>
                  <div className="case-wave">
                    {wave.map((child) => {
                      const count = child.childCount ?? byParent.get(child.id)?.length
                      return <article key={child.id} className="case-milestone">
                        <button className="case-jump" type="button" onClick={() => navigate(child.id)}>
                          {child.title}<ExternalLink size={13} />
                        </button>
                        <div className="case-line">
                          <Badge variant={caseStatusBadgeVariant(child.status)}>{caseStatusLabel(child.status)}</Badge>
                          {child.dependsOn?.map((id) => <Badge key={id} variant="outline">依赖 {children.get(id)?.title ?? id}</Badge>)}
                          {count ? <span>{count} 个子任务</span> : null}
                          <WorkerLinks workers={workers.get(child.id)} open={onOpenSession} />
                        </div>
                      </article>
                    })}
                  </div>
                </div>
              ))}
            </section>}
            {!onClose && <section className="case-detail-section">
              <h4>执行会话</h4>
              {workers.get(item.id)?.map((worker) => <div className="case-line" key={worker.id}>
                <SessionActivity status={worker.status} tooltip={false} />
                <button type="button" className="case-jump" onClick={() => onOpenSession?.(worker.id)}>
                  {worker.caseRole || worker.title}<ExternalLink size={12} />
                </button>
                {statusNames[worker.status]} · {worker.harnessId}{worker.modelId && ` / ${worker.modelId}`}
              </div>) ?? <p className="muted-note">暂无执行会话</p>}
            </section>}

            <div className="case-detail-section">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4>执行时间线（平台事实与智能体汇报）</h4>
                <SegmentedControl<TimelineFilter>
                  ariaLabel="事件时间线筛选"
                  size="sm"
                  value={timelineFilter}
                  options={[
                    { value: 'all', label: '全部' },
                    { value: 'fact', label: '平台事实' },
                    { value: 'claim', label: '智能体汇报' },
                  ]}
                  onChange={setTimelineFilter}
                />
              </div>
              {visibleEvents.length > 0 ? (
                <div className="case-timeline-list" role="list" aria-label="事项事件时间线">
                  {visibleEvents.map((ev) => (
                    <div
                      key={ev.seq}
                      role="listitem"
                      className={`case-timeline-item${ev.category === 'fact' ? ' is-fact' : ev.category === 'claim' ? ' is-claim' : ''}`}
                    >
                      <div className="case-timeline-top">
                        <span className="case-timeline-badges">
                          <Badge variant={ev.category === 'fact' ? 'pill' : ev.category === 'claim' ? 'secondary' : 'outline'}>
                            {ev.category === 'fact' ? <ShieldCheck size={11} aria-hidden="true" /> : null}
                            {ev.category === 'claim' ? <MessageSquareText size={11} aria-hidden="true" /> : null}
                            {ev.badgeLabel}
                          </Badge>
                          <strong className="font-medium text-foreground">{ev.title}</strong>
                          <span>· {ev.actorLabel}</span>
                        </span>
                        <time>{ev.recordedAt ? time(ev.recordedAt) : `第 ${ev.attempt} 轮`}</time>
                      </div>
                      {ev.detailLines.map((line, index) => (
                        <div key={`${ev.seq}-line-${index}`} className="case-timeline-summary">{line}</div>
                      ))}
                      {ev.findings && ev.findings.length > 0 ? (
                        <div className="grid gap-1 pt-1 text-xs text-muted-foreground">
                          {ev.findings.map((finding, idx) => (
                            <div key={`${ev.seq}-finding-${idx}`}>
                              <span className="mono">{finding.path}{finding.line ? `:${finding.line}` : ''}</span>
                              {finding.path ? ' · ' : ''}
                              <span>{finding.message}</span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted-note">
                  {loading ? '正在加载事件账本…' : '当前筛选下暂无事件记录。'}
                </p>
              )}
            </div>

            {onClose && actions}
          </>
        ) : (
          <p className="muted-note">未找到对应的事项记录。</p>
        )}
      </div>
  )
  return onClose ? (
    <Modal title={item?.title || '事项详情'} wide close={onClose} preventClose={Boolean(actionBusy)}>
      {content}
    </Modal>
  ) : <div className="case-room">{content}</div>
}
