import { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { Briefcase, ExternalLink, Hand, MessageSquarePlus } from 'lucide-react'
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
import { casePhaseLabel, caseStatusBadgeVariant, caseStatusLabel } from './case-ledger-panel'
import { FormField } from './form-controls'
import type {
  Case,
  CaseStatus,
  DutyAutonomyLevel,
  DutyProtocol,
  HandoffCaseInput,
  Session,
  SessionEvent,
} from './types'
import {
  caseStatuses,
  dutyAutonomyLevelLabels,
  dutyAutonomyLevels,
  dutyProtocolLabels,
  dutyProtocols,
} from './types'
import { Button, Modal, Notice, SegmentedControl } from './ui'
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
  if (cases.some((item) => item.status !== 'closed')) return true
  if (noticeIds.some((id) => !cases.some((item) => item.id === id))) return true
  return false
}

export type CaseHandoffModalProps = {
  session: Session
  upToSequence?: number
  initialObjective?: string
  onSubmit: (input: HandoffCaseInput) => Promise<Case>
  onClose: () => void
}

export function CaseHandoffModal({
  session,
  upToSequence,
  initialObjective = '',
  onSubmit,
  onClose,
}: CaseHandoffModalProps) {
  const formId = useId()
  const [title, setTitle] = useState(session.title || '后台处理任务')
  const [protocol, setProtocol] = useState<DutyProtocol>('software-change/v1')
  const [objective, setObjective] = useState(() => {
    const clean = initialObjective.trim()
    return clean.length > 400 ? `${clean.slice(0, 400)}…` : clean
  })
  const [gateCommand, setGateCommand] = useState('')
  const [autonomyLevel, setAutonomyLevel] = useState<DutyAutonomyLevel>('L1')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setError('请填写事项标题。')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit({
        sessionId: session.id,
        ...(upToSequence && upToSequence > 0 ? { upToSequence } : {}),
        protocol,
        title: trimmedTitle,
        ...(objective.trim() ? { objective: objective.trim() } : {}),
        ...(protocol === 'software-change/v1' && gateCommand.trim() ? { gateCommand: gateCommand.trim() } : {}),
        autonomyLevel,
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
          将基于当前对话创建后台事项并在隔离工作区异步执行，不影响当前对话继续交流。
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

        <FormField label="处理方式">
          <SegmentedControl<DutyProtocol>
            ariaLabel="事项处理方式"
            value={protocol}
            options={dutyProtocols.map((item) => ({
              value: item,
              label: dutyProtocolLabels[item],
              disabled: busy,
            }))}
            onChange={setProtocol}
          />
        </FormField>

        <FormField label="验收目标" htmlFor={`${formId}-objective`}>
          <Textarea
            id={`${formId}-objective`}
            rows={3}
            disabled={busy}
            placeholder="描述期望达成的交付结果与检查标准…"
            value={objective}
            onChange={(event) => setObjective(event.target.value)}
          />
        </FormField>

        {protocol === 'software-change/v1' ? (
          <FormField label="门禁校验命令（可选）" htmlFor={`${formId}-gate`}>
            <Input
              id={`${formId}-gate`}
              className="mono"
              disabled={busy}
              placeholder="例如：npm run typecheck && npm run test:run"
              value={gateCommand}
              onChange={(event) => setGateCommand(event.target.value)}
            />
          </FormField>
        ) : null}

        <FormField label="执行策略">
          <Select
            value={autonomyLevel}
            disabled={busy}
            onValueChange={(val) => setAutonomyLevel(val as DutyAutonomyLevel)}
          >
            <SelectTrigger aria-label="执行策略">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {dutyAutonomyLevels.map((level) => (
                <SelectItem key={level} value={level}>
                  {dutyAutonomyLevelLabels[level]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>

        <div className="dialog-actions">
          <Button variant="quiet" disabled={busy} onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={busy || !title.trim()}>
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
  onSupplementCase?: (caseId: string, liveCase?: Case | null) => void
  onTakeoverCase?: (caseId: string) => Promise<void>
}

export function CaseHandoffInlineCard({
  text,
  data,
  liveCase = null,
  onViewCase,
  onSupplementCase,
  onTakeoverCase,
}: CaseHandoffInlineCardProps) {
  const [takingOver, setTakingOver] = useState(false)
  const [takeoverError, setTakeoverError] = useState<string | null>(null)

  const caseId = liveCase?.id || (typeof data.caseId === 'string' ? data.caseId.trim() : '')
  const rawTitle = liveCase?.title || (typeof data.title === 'string' ? data.title.trim() : '')
  const displayTitle = rawTitle && !rawTitle.startsWith('case_') ? rawTitle : '后台处理事项'
  const rawStatus = liveCase?.status || (typeof data.status === 'string' ? data.status.trim() : 'ready')
  const status: CaseStatus = (caseStatuses as readonly string[]).includes(rawStatus)
    ? (rawStatus as CaseStatus)
    : 'ready'
  const phase = liveCase?.phase || (typeof data.phase === 'string' ? data.phase.trim() : 'implement')
  const summary = liveCase?.latestReport?.summary || liveCase?.summary || (text?.trim() || '')
  const isClosed = status === 'closed'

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
          <span className="case-detail-meta-text">{casePhaseLabel(phase)}</span>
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
          {onSupplementCase ? (
            <UIButton
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onSupplementCase(caseId, liveCase)}
            >
              <MessageSquarePlus size={13} />补充说明
            </UIButton>
          ) : null}
          {!isClosed && onTakeoverCase ? (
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
