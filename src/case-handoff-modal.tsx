import { useEffect, useId, useState } from 'react'
import type { FormEvent } from 'react'
import { Briefcase, ExternalLink, Hand } from 'lucide-react'
import {
  Badge,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  UIButton,
} from '@/components/ui'
import { caseStatusBadgeVariant, caseStatusLabel } from './case-detail-modal'
import { FormField } from './form-controls'
import type {
  AutomationInventoryItem,
  Case,
  CaseStatus,
  HandoffCaseInput,
  ScopeRef,
  Session,
  SessionEvent,
} from './types'
import { caseQueueReasonLabel, caseStatuses, isTerminalCaseStatus } from './types'
import { Button, Modal, Notice } from './ui'
import { errorMessage } from './use-platform'
import './resident-agents.css'

export function extractSessionCaseHandoffIds(events?: readonly SessionEvent[]): string[] {
  if (!events || events.length === 0) return []
  const ids: string[] = []
  for (const ev of events) {
    if (ev.type === 'notice' && ev.data?.kind === 'case_handoff' && typeof ev.data.caseId === 'string') {
      const id = ev.data.caseId.trim()
      if (id && !ids.includes(id)) ids.push(id)
    }
  }
  return ids
}

export function sessionNeedsCaseRefresh(
  events?: readonly SessionEvent[],
  cases?: readonly Case[],
): boolean {
  const noticeIds = extractSessionCaseHandoffIds(events)
  if (cases === undefined) return noticeIds.length > 0
  if (cases.some((item) => !isTerminalCaseStatus(item.status))) return true
  if (noticeIds.some((id) => !cases.some((item) => item.id === id))) return true
  return false
}

export type CaseHandoffModalProps = {
  session: Session
  initialObjective?: string
  protocols?: readonly AutomationInventoryItem[]
  onLoadProtocols?: (scope: ScopeRef, signal?: AbortSignal) => Promise<AutomationInventoryItem[]>
  onSubmit: (input: HandoffCaseInput) => Promise<Case>
  onClose: () => void
}

export function CaseHandoffModal({
  session,
  initialObjective = '',
  protocols: providedProtocols,
  onLoadProtocols,
  onSubmit,
  onClose,
}: CaseHandoffModalProps) {
  const formId = useId()
  const scope: ScopeRef = session.projectId
    ? { scope: 'project', id: session.projectId }
    : { scope: 'personal' }
  const scopeKey = `${scope.scope}:${scope.id ?? ''}`

  const [title, setTitle] = useState(session.title || '后台处理事项')
  const [protocols, setProtocols] = useState<AutomationInventoryItem[]>(() => [...(providedProtocols ?? [])])
  const [loadingProtocols, setLoadingProtocols] = useState(Boolean(!providedProtocols && onLoadProtocols))
  const [protocolId, setProtocolId] = useState(() => providedProtocols?.[0]?.id ?? '')
  const [objective, setObjective] = useState(() => {
    const clean = initialObjective.trim()
    return clean.length > 400 ? `${clean.slice(0, 400)}…` : clean
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (providedProtocols) {
      setProtocols([...providedProtocols])
      setProtocolId((current) => current || providedProtocols[0]?.id || '')
      setLoadingProtocols(false)
      return
    }
    if (!onLoadProtocols) {
      setLoadingProtocols(false)
      return
    }
    const controller = new AbortController()
    setLoadingProtocols(true)
    const targetScope: ScopeRef = session.projectId
      ? { scope: 'project', id: session.projectId }
      : { scope: 'personal' }
    void onLoadProtocols(targetScope, controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return
        setProtocols(items)
        setProtocolId((current) => current || items[0]?.id || '')
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(errorMessage(caught))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingProtocols(false)
      })
    return () => controller.abort()
  }, [providedProtocols, onLoadProtocols, scopeKey, session.projectId])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const trimmedTitle = title.trim()
    const trimmedProtocol = protocolId.trim()
    const trimmedObjective = objective.trim()
    if (!trimmedTitle) {
      setError('请填写事项标题。')
      return
    }
    if (!trimmedProtocol) {
      setError('请选择已发布的自动化协议。')
      return
    }
    if (!trimmedObjective) {
      setError('请填写明确的交付目标与验收要求。')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit({
        scope,
        protocolId: trimmedProtocol,
        title: trimmedTitle,
        objective: trimmedObjective,
        sessionId: session.id,
        ...(session.workspaceId ? { workspaceId: session.workspaceId } : {}),
      })
      onClose()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="转后台处理" close={onClose} preventClose={busy}>
      <form className="dialog-body" onSubmit={(event) => void handleSubmit(event)}>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Notice tone="info">
          将基于当前对话锁定基线并按已发布协议创建后台事项，前台对话可继续交流不受影响。
        </Notice>

        <FormField label="事项标题" htmlFor={`${formId}-title`} required>
          <Input
            id={`${formId}-title`}
            autoFocus
            required
            maxLength={120}
            value={title}
            disabled={busy}
            placeholder="例如：修复工作区滚动跳动并补齐回归测试"
            onChange={(event) => {
              setTitle(event.target.value)
              setError(null)
            }}
          />
        </FormField>

        <FormField label="执行协议" required>
          {loadingProtocols ? (
            <p className="muted-note" role="status">正在读取当前空间已发布的协议…</p>
          ) : protocols.length > 0 ? (
            <Select
              value={protocolId}
              disabled={busy}
              onValueChange={(val) => {
                setProtocolId(val)
                setError(null)
              }}
            >
              <SelectTrigger aria-label="执行协议">
                <SelectValue placeholder="选择已发布协议" />
              </SelectTrigger>
              <SelectContent>
                {protocols.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {item.name && item.name !== item.id ? `${item.name} · ${item.id}` : item.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Notice tone="warning">
              当前空间尚未发布可用的自动化协议，请先前往「配置 · 自动化配置」发布协议后再转后台处理。
            </Notice>
          )}
        </FormField>

        <FormField label="交付目标" htmlFor={`${formId}-objective`} required>
          <Textarea
            id={`${formId}-objective`}
            rows={3}
            required
            disabled={busy}
            placeholder="描述期望达成的交付结果与检查标准…"
            value={objective}
            onChange={(event) => {
              setObjective(event.target.value)
              setError(null)
            }}
          />
        </FormField>

        <div className="dialog-actions">
          <Button variant="quiet" disabled={busy} onClick={onClose}>取消</Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || loadingProtocols || !title.trim() || !protocolId.trim() || !objective.trim()}
          >
            <Briefcase size={13} />
            {busy ? '正在转后台…' : '确认转后台处理'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export type CaseHandoffInlineCardProps = {
  text?: string
  data: Record<string, unknown>
  liveCase?: Case | null
  onViewCase?: (caseId: string, liveCase?: Case | null) => void
  onTakeoverCase?: (caseId: string) => Promise<void>
}

export function CaseHandoffInlineCard({
  text,
  data,
  liveCase = null,
  onViewCase,
  onTakeoverCase,
}: CaseHandoffInlineCardProps) {
  const [takingOver, setTakingOver] = useState(false)
  const [takeoverError, setTakeoverError] = useState<string | null>(null)

  const caseId = liveCase?.id || (typeof data.caseId === 'string' ? data.caseId.trim() : '')
  const rawTitle = liveCase?.title || (typeof data.title === 'string' ? data.title.trim() : '')
  const displayTitle = rawTitle && !rawTitle.startsWith('case_') ? rawTitle : '后台处理事项'
  const rawStatus = liveCase?.status || (typeof data.status === 'string' ? data.status.trim() : 'queued')
  const status: CaseStatus = (caseStatuses as readonly string[]).includes(rawStatus)
    ? (rawStatus as CaseStatus)
    : 'queued'
  const nodeId = liveCase?.nodeId || (typeof data.nodeId === 'string' ? data.nodeId.trim() : '')
  const queueText = liveCase?.queueReason ? caseQueueReasonLabel(liveCase.queueReason) : ''
  const summary = queueText || (text?.trim() || '')
  const isTerminal = isTerminalCaseStatus(status)

  async function handleTakeover() {
    if (!caseId || !onTakeoverCase || takingOver) return
    setTakingOver(true)
    setTakeoverError(null)
    try {
      await onTakeoverCase(caseId)
    } catch (caught) {
      setTakeoverError(errorMessage(caught))
    } finally {
      setTakingOver(false)
    }
  }

  return (
    <div className="case-handoff-card" role="region" aria-label={`后台事项：${displayTitle}`}>
      <div className="case-handoff-card-top">
        <span className="case-handoff-card-title">
          <Briefcase size={14} aria-hidden="true" />
          <span>{displayTitle}</span>
        </span>
        <div className="case-handoff-card-badges">
          <Badge variant={caseStatusBadgeVariant(status)}>{caseStatusLabel(status)}</Badge>
          {nodeId ? <span className="case-detail-meta-text">{nodeId}</span> : null}
          {liveCase ? <span className="case-detail-meta-text">第 {liveCase.attempt} 轮</span> : null}
        </div>
      </div>
      {summary ? <p className="case-handoff-card-summary">{summary}</p> : null}
      {takeoverError ? <Notice tone="error">{takeoverError}</Notice> : null}
      {caseId ? (
        <div className="case-handoff-card-actions">
          {onViewCase ? (
            <UIButton
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onViewCase(caseId, liveCase)}
            >
              <ExternalLink size={13} />查看事项
            </UIButton>
          ) : null}
          {!isTerminal && onTakeoverCase ? (
            <UIButton
              type="button"
              variant="ghost"
              size="sm"
              disabled={takingOver}
              onClick={() => void handleTakeover()}
            >
              <Hand size={13} />{takingOver ? '接管中…' : '人工接管'}
            </UIButton>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
