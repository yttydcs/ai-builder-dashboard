import { useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Hand,
  MessageSquarePlus,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react'
import { Badge, Textarea, UIButton } from '@/components/ui'
import { eventSeverityLabels } from './message-contract'
import type { EventSeverity, PlatformEvent } from './message-contract'
import type {
  Case,
  CaseDecisionAction,
  CaseDetailResponse,
  CaseLink,
  CasePhase,
  CaseStatus,
  DecideCaseInput,
  Session,
} from './types'
import {
  casePhaseLabels,
  caseStatusLabels,
  dutyProtocolLabels,
} from './types'
import { Modal, Notice, SegmentedControl, time } from './ui'
import { errorMessage } from './use-platform'
import './resident-agents.css'

const FINDING_CATEGORY_LABELS: Record<string, string> = {
  correctness: '正确性缺陷',
  security: '安全风险',
  contract_violation: '契约违背',
  regression: '行为回归',
  style: '风格建议',
  defensive_suggestion: '防御性建议',
}

export function caseStatusLabel(status: CaseStatus): string {
  return caseStatusLabels[status] ?? status
}

export function casePhaseLabel(phase: string): string {
  if (phase in casePhaseLabels) return casePhaseLabels[phase as CasePhase]
  return phase || '处理中'
}

export function caseStatusBadgeVariant(status: CaseStatus): 'warning' | 'pill' | 'success' | 'secondary' | 'destructive' {
  switch (status) {
    case 'waiting_human':
    case 'awaiting_accept':
      return 'warning'
    case 'running':
    case 'verifying':
    case 'observing':
    case 'ready':
    case 'open':
      return 'pill'
    case 'closed':
      return 'success'
    case 'paused':
    default:
      return 'secondary'
  }
}

function severityVariant(severity?: EventSeverity | ''): 'destructive' | 'warning' | 'secondary' {
  if (severity === 'critical' || severity === 'error') return 'destructive'
  if (severity === 'warning') return 'warning'
  return 'secondary'
}

function findingCategoryLabel(category: string): string {
  return FINDING_CATEGORY_LABELS[category] ?? '审查意见'
}

export type CaseDetailModalProps = {
  caseId: string
  initialCase?: Case | null
  canDecide?: boolean
  onLoadDetail?: (caseId: string, signal?: AbortSignal) => Promise<CaseDetailResponse>
  onDecide?: (caseId: string, input: DecideCaseInput) => Promise<Case>
  onTakeover?: (caseId: string) => Promise<{ case: Case; session: Session }>
  onOpenSession?: (sessionId: string) => void
  onOpenScriptRun?: (runId: string, title?: string) => void
  onCaseUpdated?: (updated: Case) => void
  onClose: () => void
}

export function CaseDetailModal({
  caseId,
  initialCase = null,
  canDecide = true,
  onLoadDetail,
  onDecide,
  onTakeover,
  onOpenSession,
  onOpenScriptRun,
  onCaseUpdated,
  onClose,
}: CaseDetailModalProps) {
  const noteId = useId()
  const [detail, setDetail] = useState<CaseDetailResponse | null>(() =>
    initialCase ? { case: initialCase, links: [], timeline: [] } : null,
  )
  const [loading, setLoading] = useState(Boolean(onLoadDetail))
  const [loadError, setLoadError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [actionBusy, setActionBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const loadRef = useRef(onLoadDetail)
  loadRef.current = onLoadDetail
  const updatedRef = useRef(onCaseUpdated)
  updatedRef.current = onCaseUpdated

  useEffect(() => {
    const loader = loadRef.current
    if (!loader) {
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    setLoadError(null)
    void loader(caseId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setDetail(res)
          updatedRef.current?.(res.case)
        }
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setLoadError(errorMessage(caught))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [caseId, reloadTick])

  const item = detail?.case ?? initialCase
  const links: readonly CaseLink[] = detail?.links ?? []
  const timeline: readonly PlatformEvent[] = detail?.timeline ?? []
  const blockingFindings = item?.latestReport?.blockingFindings ?? []
  const advisoryFindings = item?.latestReport?.advisoryFindings ?? []

  async function runDecision(action: CaseDecisionAction) {
    if (!item || !onDecide || actionBusy) return
    const trimmed = note.trim()
    if ((action === 'reject' || action === 'supplement') && !trimmed) {
      setActionError(action === 'reject' ? '请先在下方填写打回修改的具体要求。' : '请先在下方填写需要补充的说明或线索。')
      return
    }
    setActionBusy(action)
    setActionError(null)
    try {
      const updated = await onDecide(item.id, {
        action,
        ...(trimmed ? { note: trimmed } : {}),
        expectedVersion: item.version,
      })
      setDetail((prev) => ({
        case: updated,
        links: prev?.links ?? [],
        timeline: prev?.timeline ?? [],
      }))
      setNote('')
      onCaseUpdated?.(updated)
      setReloadTick((t) => t + 1)
    } catch (caught) {
      setActionError(errorMessage(caught))
    } finally {
      setActionBusy(null)
    }
  }

  async function runTakeover() {
    if (!item || !onTakeover || actionBusy) return
    setActionBusy('takeover')
    setActionError(null)
    try {
      const res = await onTakeover(item.id)
      onCaseUpdated?.(res.case)
      onClose()
      onOpenSession?.(res.session.id)
    } catch (caught) {
      setActionError(errorMessage(caught))
    } finally {
      setActionBusy(null)
    }
  }

  const isClosed = item?.status === 'closed'
  const isPaused = item?.status === 'paused'

  return (
    <Modal
      title={item?.title || '事项详情'}
      wide
      close={onClose}
      preventClose={Boolean(actionBusy)}
    >
      <div className="dialog-body case-detail-body">
        {loadError ? (
          <Notice tone="error">
            <span>加载事项详情失败：{loadError}</span>
            <UIButton type="button" variant="ghost" size="sm" onClick={() => setReloadTick((t) => t + 1)}>重试</UIButton>
          </Notice>
        ) : null}

        {loading && !item ? (
          <p className="muted-note" role="status">正在加载事项详情…</p>
        ) : item ? (
          <>
            <div className="case-detail-summary-bar">
              <Badge variant={caseStatusBadgeVariant(item.status)}>{caseStatusLabel(item.status)}</Badge>
              {item.severity && item.severity in eventSeverityLabels ? (
                <Badge variant={severityVariant(item.severity)}>
                  {eventSeverityLabels[item.severity as EventSeverity]}
                </Badge>
              ) : null}
              <span className="case-detail-meta-text">
                {[
                  dutyProtocolLabels[item.protocol],
                  casePhaseLabel(item.phase),
                  `累计 ${item.occurrences} 次`,
                  item.attemptSeq > 0 ? `第 ${item.attemptSeq} 轮尝试` : null,
                  item.reviewRound > 0 ? `第 ${item.reviewRound} 轮审查` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>

            {item.latestReport?.judgeModified ? (
              <Notice tone="warning">
                <AlertTriangle size={14} aria-hidden="true" />
                <span>候选改动修改了受保护的测试文件，已暂停自动关闭，请人工核查后处理。</span>
              </Notice>
            ) : null}

            {(item.latestReport?.summary || item.summary) ? (
              <div className="case-detail-section">
                <h4>最新结论摘要</h4>
                <div className="case-detail-surface">
                  <p className="case-timeline-summary">{item.latestReport?.summary || item.summary}</p>
                </div>
              </div>
            ) : null}

            {(item.snapshotRunId || item.verifyRunId || item.latestSessionId || item.candidateBranch || links.length > 0) ? (
              <div className="case-detail-section">
                <h4>现场证据与关联记录</h4>
                <div className="case-action-buttons">
                  {item.snapshotRunId ? (
                    <UIButton
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!onOpenScriptRun}
                      onClick={() => onOpenScriptRun?.(item.snapshotRunId!, '前置现场快照')}
                    >
                      <Terminal size={13} />查看现场快照
                    </UIButton>
                  ) : null}
                  {item.verifyRunId ? (
                    <UIButton
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!onOpenScriptRun}
                      onClick={() => onOpenScriptRun?.(item.verifyRunId!, '验收探测记录')}
                    >
                      <CheckCircle2 size={13} />查看验收探测
                    </UIButton>
                  ) : null}
                  {item.latestSessionId && onOpenSession ? (
                    <UIButton
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        onClose()
                        onOpenSession(item.latestSessionId!)
                      }}
                    >
                      <ExternalLink size={13} />查看最近执行会话
                    </UIButton>
                  ) : null}
                  {item.candidateBranch ? (
                    <Badge variant="outline">
                      <GitBranch size={11} aria-hidden="true" />
                      {item.candidateBranch}
                    </Badge>
                  ) : null}
                  {links.filter((l) => l.kind === 'session').map((link) => (
                    onOpenSession ? (
                      <UIButton
                        key={`${link.kind}:${link.ref}`}
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          onClose()
                          onOpenSession(link.ref)
                        }}
                      >
                        <ExternalLink size={13} />来源对话
                      </UIButton>
                    ) : null
                  ))}
                </div>
              </div>
            ) : null}

            {blockingFindings.length > 0 ? (
              <div className="case-detail-section">
                <h4>阻断问题</h4>
                <div className="case-finding-list">
                  {blockingFindings.map((finding, idx) => (
                    <div key={`blocking-${idx}`} className="case-finding-item is-blocking">
                      <div className="case-finding-head">
                        <ShieldAlert size={13} aria-hidden="true" />
                        <Badge variant="destructive">{findingCategoryLabel(finding.category)}</Badge>
                        <span>{finding.claim}</span>
                      </div>
                      {finding.reproduction ? (
                        <div className="case-finding-repro mono">{finding.reproduction}</div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {advisoryFindings.length > 0 ? (
              <div className="case-detail-section">
                <h4>参考建议</h4>
                <div className="case-finding-list">
                  {advisoryFindings.map((finding, idx) => (
                    <div key={`advisory-${idx}`} className="case-finding-item is-advisory">
                      <div className="case-finding-head">
                        <ShieldCheck size={13} aria-hidden="true" />
                        <Badge variant="secondary">不阻断</Badge>
                        <span>{finding.claim}</span>
                      </div>
                      {finding.downgradeReason ? (
                        <div className="case-finding-repro">{finding.downgradeReason}</div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="case-detail-section">
              <h4>完整事件时间线</h4>
              {timeline.length > 0 ? (
                <div className="case-timeline-list">
                  {timeline.map((ev) => (
                    <div key={ev.id} className="case-timeline-item">
                      <div className="case-timeline-top">
                        <span>{ev.sender || ev.sourceName || '值班账本'}</span>
                        <time>{time(ev.createdAt)}</time>
                      </div>
                      <div className="case-timeline-summary">{ev.summary}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="muted-note">
                  {loading ? '正在同步事件时间线…' : `首次发现于 ${time(item.firstSeenAt || item.createdAt)}，最近更新于 ${time(item.lastSeenAt || item.updatedAt)}。`}
                </p>
              )}
            </div>

            {canDecide && (onDecide || onTakeover) ? (
              <>
                <div className="case-note-section">
                  {actionError ? <Notice tone="error">{actionError}</Notice> : null}
                  <div className="duty-field-stack">
                    <label className="duty-field-label" htmlFor={noteId}>批注或补充说明</label>
                    <Textarea
                      id={noteId}
                      rows={2}
                      disabled={Boolean(actionBusy)}
                      placeholder="验收批注、打回修改要求或补充排查线索…"
                      value={note}
                      onChange={(event) => {
                        setNote(event.target.value)
                        setActionError(null)
                      }}
                    />
                  </div>
                </div>
                <div className="case-sticky-actions">
                  <div className="case-action-buttons">
                    {!isClosed && onDecide ? (
                      <UIButton
                        type="button"
                        variant="default"
                        size="sm"
                        disabled={Boolean(actionBusy)}
                        onClick={() => void runDecision('accept')}
                      >
                        <CheckCircle2 size={13} />
                        {actionBusy === 'accept' ? '提交中…' : '通过验收'}
                      </UIButton>
                    ) : null}
                    {!isClosed && onDecide ? (
                      <UIButton
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={Boolean(actionBusy)}
                        onClick={() => void runDecision('reject')}
                      >
                        <RotateCcw size={13} />
                        {actionBusy === 'reject' ? '提交中…' : '打回修改'}
                      </UIButton>
                    ) : null}
                    {onDecide ? (
                      <UIButton
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={Boolean(actionBusy)}
                        onClick={() => void runDecision('supplement')}
                      >
                        <MessageSquarePlus size={13} />
                        {actionBusy === 'supplement' ? '提交中…' : '补充说明'}
                      </UIButton>
                    ) : null}
                    {!isClosed && onTakeover ? (
                      <UIButton
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={Boolean(actionBusy)}
                        onClick={() => void runTakeover()}
                      >
                        <Hand size={13} />
                        {actionBusy === 'takeover' ? '接管中…' : '人工接管'}
                      </UIButton>
                    ) : null}
                    {!isClosed && onDecide ? (
                      <UIButton
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={Boolean(actionBusy)}
                        onClick={() => void runDecision(isPaused ? 'resume' : 'pause')}
                      >
                        {isPaused ? <Play size={13} /> : <Pause size={13} />}
                        {isPaused ? '恢复' : '暂停'}
                      </UIButton>
                    ) : null}
                  </div>
                </div>
              </>
            ) : null}
          </>
        ) : (
          <p className="muted-note">未找到对应的事项记录。</p>
        )}
      </div>
    </Modal>
  )
}

type FilterMode = 'active' | 'closed'

export type CaseLedgerPanelProps = {
  cases: readonly Case[]
  loading?: boolean
  error?: string | null
  canDecide?: boolean
  onRefresh?: () => void
  onLoadCaseDetail?: (caseId: string, signal?: AbortSignal) => Promise<CaseDetailResponse>
  onDecideCase?: (caseId: string, input: DecideCaseInput) => Promise<Case>
  onTakeoverCase?: (caseId: string) => Promise<{ case: Case; session: Session }>
  onOpenSession?: (sessionId: string) => void
  onOpenScriptRun?: (runId: string, title?: string) => void
  onCaseUpdated?: (updated: Case) => void
}

export function CaseLedgerPanel({
  cases,
  loading = false,
  error = null,
  canDecide = true,
  onRefresh,
  onLoadCaseDetail,
  onDecideCase,
  onTakeoverCase,
  onOpenSession,
  onOpenScriptRun,
  onCaseUpdated,
}: CaseLedgerPanelProps) {
  const [filter, setFilter] = useState<FilterMode>('active')
  const [selectedCase, setSelectedCase] = useState<Case | null>(null)

  const activeCases = useMemo(() => cases.filter((c) => c.status !== 'closed'), [cases])
  const closedCases = useMemo(() => cases.filter((c) => c.status === 'closed'), [cases])
  const visibleCases = filter === 'active' ? activeCases : closedCases

  return (
    <section className="management-section" aria-label="后台事项">
      <div className="management-section-head">
        <div className="section-title-group">
          <h3>后台事项</h3>
        </div>
        <div className="row-actions">
          <SegmentedControl<FilterMode>
            ariaLabel="事项状态筛选"
            size="sm"
            value={filter}
            options={[
              { value: 'active', label: '进行中' },
              { value: 'closed', label: '已关闭' },
            ]}
            onChange={setFilter}
          />
          {onRefresh ? (
            <UIButton
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="刷新事项列表"
              title="刷新事项列表"
              disabled={loading}
              onClick={onRefresh}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
            </UIButton>
          ) : null}
        </div>
      </div>

      {error ? (
        <Notice tone="error">
          <span>加载事项列表失败：{error}</span>
          {onRefresh ? <UIButton type="button" variant="ghost" size="sm" onClick={onRefresh}>重试</UIButton> : null}
        </Notice>
      ) : null}

      {loading && cases.length === 0 ? (
        <div className="project-empty-card">
          <p className="muted-note" role="status">正在加载项目事项…</p>
        </div>
      ) : visibleCases.length > 0 ? (
        <div className="case-ledger-list" role="list" aria-label="事项列表">
          {visibleCases.map((item) => (
            <button
              key={item.id}
              type="button"
              role="listitem"
              className="case-ledger-row"
              onClick={() => setSelectedCase(item)}
            >
              <div className="case-ledger-main">
                <div className="case-ledger-title-row">
                  <span className="case-ledger-title">{item.title}</span>
                  <Badge variant={caseStatusBadgeVariant(item.status)}>{caseStatusLabel(item.status)}</Badge>
                  {item.severity && item.severity in eventSeverityLabels ? (
                    <Badge variant={severityVariant(item.severity)}>
                      {eventSeverityLabels[item.severity as EventSeverity]}
                    </Badge>
                  ) : null}
                </div>
                {(item.latestReport?.summary || item.summary) ? (
                  <span className="case-ledger-summary">{item.latestReport?.summary || item.summary}</span>
                ) : null}
              </div>
              <div className="case-ledger-meta">
                <span>{casePhaseLabel(item.phase)}</span>
                <span>·</span>
                <span>累计 {item.occurrences} 次</span>
                <span>·</span>
                <time>{time(item.lastSeenAt || item.updatedAt)}</time>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="project-empty-card">
          <p className="muted-note">
            {filter === 'active'
              ? '当前没有进行中的后台事项。开启常驻自动值班或在对话中点击「转后台处理」后，事项会集中汇总在这里。'
              : '暂无已关闭的后台事项。'}
          </p>
        </div>
      )}

      {selectedCase ? (
        <CaseDetailModal
          caseId={selectedCase.id}
          initialCase={selectedCase}
          canDecide={canDecide}
          onLoadDetail={onLoadCaseDetail}
          onDecide={onDecideCase}
          onTakeover={onTakeoverCase}
          onOpenSession={onOpenSession}
          onOpenScriptRun={onOpenScriptRun}
          onCaseUpdated={(updated) => {
            setSelectedCase((prev) => (prev && prev.id === updated.id ? updated : prev))
            onCaseUpdated?.(updated)
          }}
          onClose={() => setSelectedCase(null)}
        />
      ) : null}
    </section>
  )
}
