import { useId, useMemo, useState } from 'react'
import { FlaskConical, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import {
  Badge,
  Checkbox,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  UIButton,
} from '@/components/ui'
import { eventSeverities, eventSeverityLabels } from './message-contract'
import type { EventSeverity, MessageChannel } from './message-contract'
import type { ScriptSummary } from './script-contract'
import type {
  CaseDryRunInput,
  CaseDryRunResult,
  DutyAutonomyLevel,
  DutyIntakeRule,
  DutyIntakeSourceKind,
  DutyMode,
  DutyProtocol,
  Machine,
  ResidentAgentScope,
} from './types'
import {
  dutyAutonomyLevelLabels,
  dutyAutonomyLevels,
  dutyIntakeSourceKindLabels,
  dutyProtocolLabels,
  dutyProtocols,
} from './types'
import { Notice, SegmentedControl } from './ui'
import { errorMessage } from './use-platform'

const NONE_SENTINEL = '__none__'
const PRESET_EVENT_SUBJECT = '__preset_event_subject__'
const PRESET_EVENT_TYPE = '__preset_event_type__'
const PRESET_CUSTOM = '__custom__'

const TEMPLATE_EVENT_SUBJECT = '{eventType}:{subjectKind}:{subjectId}'
const TEMPLATE_EVENT_TYPE = '{eventType}'

export const DEFAULT_JUDGE_PATHS = ['**/*_test.go', '**/*.test.ts', '**/*.test.tsx']

export function allowedDutySourceKindsForScope(scope: ResidentAgentScope): readonly DutyIntakeSourceKind[] {
  switch (scope) {
    case 'system':
      return ['system_health', 'machine', 'device', 'script', 'event_source']
    case 'project':
      return ['project_health', 'script', 'event_source', 'machine', 'device']
    case 'personal':
      return ['machine', 'device', 'script', 'event_source']
  }
}

export function defaultDutyIntakeRule(scope: ResidentAgentScope, projectId?: string): DutyIntakeRule {
  if (scope === 'project') {
    return {
      sourceKind: 'project_health',
      sourceRef: projectId ?? '',
      severities: ['error', 'critical'],
    }
  }
  if (scope === 'system') {
    return {
      sourceKind: 'system_health',
      sourceRef: 'platform',
      severities: ['error', 'critical'],
    }
  }
  return {
    sourceKind: 'machine',
    sourceRef: 'all',
    severities: ['error', 'critical'],
  }
}

export function createDefaultDutyMode(scope: ResidentAgentScope, projectId?: string): DutyMode {
  return {
    enabled: false,
    protocol: 'incident-recovery/v1',
    objective: '收到异常告警后采集现场快照，完成只读根因定位并输出处置建议',
    intake: [defaultDutyIntakeRule(scope, projectId)],
    identity: {
      activeKeyTemplate: TEMPLATE_EVENT_SUBJECT,
      coalesceSeconds: 60,
      reopenWindowSeconds: 3600,
    },
    execution: {
      maxAttempts: 3,
      wakeBudgetPerHour: 6,
      attemptLeaseSeconds: 900,
      fallbackTimeoutSeconds: 60,
    },
    acceptance: {
      judgePaths: [...DEFAULT_JUDGE_PATHS],
      maxReviewRounds: 1,
      observeSeconds: 0,
      autonomyLevel: 'L0',
    },
  }
}

export function normalizeDutyModeForEditor(
  initial: DutyMode | null | undefined,
  scope: ResidentAgentScope,
  projectId?: string,
): DutyMode {
  const base = createDefaultDutyMode(scope, projectId)
  if (!initial) return base
  return {
    enabled: initial.enabled,
    protocol: initial.protocol,
    objective: initial.objective ?? base.objective,
    intake: initial.intake && initial.intake.length > 0 ? initial.intake.map((r) => ({ ...r })) : base.intake,
    identity: {
      activeKeyTemplate: initial.identity?.activeKeyTemplate ?? base.identity?.activeKeyTemplate,
      coalesceSeconds: initial.identity?.coalesceSeconds ?? base.identity?.coalesceSeconds,
      reopenWindowSeconds: initial.identity?.reopenWindowSeconds ?? base.identity?.reopenWindowSeconds,
    },
    execution: {
      snapshotScriptId: initial.execution?.snapshotScriptId ?? '',
      maxAttempts: initial.execution?.maxAttempts ?? base.execution?.maxAttempts,
      wakeBudgetPerHour: initial.execution?.wakeBudgetPerHour ?? base.execution?.wakeBudgetPerHour,
      attemptLeaseSeconds: initial.execution?.attemptLeaseSeconds ?? base.execution?.attemptLeaseSeconds,
      fallbackChannelId: initial.execution?.fallbackChannelId ?? '',
      fallbackTimeoutSeconds: initial.execution?.fallbackTimeoutSeconds ?? base.execution?.fallbackTimeoutSeconds,
    },
    acceptance: {
      verifyScriptId: initial.acceptance?.verifyScriptId ?? '',
      gateCommand: initial.acceptance?.gateCommand ?? '',
      judgePaths: initial.acceptance?.judgePaths ? [...initial.acceptance.judgePaths] : [...DEFAULT_JUDGE_PATHS],
      reviewerHarnessId: initial.acceptance?.reviewerHarnessId ?? '',
      reviewerModelId: initial.acceptance?.reviewerModelId ?? '',
      maxReviewRounds: initial.acceptance?.maxReviewRounds ?? 1,
      operationalEnvelope: initial.acceptance?.operationalEnvelope ?? '',
      observeSeconds: initial.acceptance?.observeSeconds ?? 0,
      autonomyLevel: initial.acceptance?.autonomyLevel ?? 'L0',
    },
  }
}

export function sanitizeDutyModeForSubmit(mode: DutyMode, scope: ResidentAgentScope, projectId?: string): DutyMode {
  const intake = (mode.intake ?? [])
    .map((rule): DutyIntakeRule => {
      const sourceRef = rule.sourceKind === 'project_health'
        ? (projectId ?? rule.sourceRef?.trim() ?? '')
        : rule.sourceKind === 'system_health'
          ? 'platform'
          : (rule.sourceRef?.trim() ?? '')
      const eventTypes = (rule.eventTypes ?? []).map((item) => item.trim()).filter(Boolean)
      const severities = (rule.severities ?? []).filter((item): item is EventSeverity =>
        (eventSeverities as readonly string[]).includes(item),
      )
      return {
        sourceKind: rule.sourceKind,
        ...(sourceRef ? { sourceRef } : {}),
        ...(eventTypes.length > 0 ? { eventTypes } : {}),
        ...(severities.length > 0 ? { severities } : {}),
      }
    })
  const clampInt = (value: number | undefined, fallback: number, min: number, max: number) => {
    const n = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback
    return Math.max(min, Math.min(max, n))
  }
  const judgePaths = mode.protocol === 'software-change/v1'
    ? (mode.acceptance?.judgePaths ?? []).map((p) => p.trim()).filter(Boolean)
    : []
  const reviewerHarnessId = mode.acceptance?.reviewerHarnessId?.trim() || ''
  return {
    enabled: Boolean(mode.enabled),
    protocol: mode.protocol,
    ...(mode.objective?.trim() ? { objective: mode.objective.trim() } : {}),
    intake: intake.length > 0 ? intake : [defaultDutyIntakeRule(scope, projectId)],
    identity: {
      activeKeyTemplate: mode.identity?.activeKeyTemplate?.trim() || TEMPLATE_EVENT_SUBJECT,
      coalesceSeconds: clampInt(mode.identity?.coalesceSeconds, 60, 0, 86400),
      reopenWindowSeconds: clampInt(mode.identity?.reopenWindowSeconds, 3600, 0, 604800),
    },
    execution: {
      ...(mode.execution?.snapshotScriptId?.trim() ? { snapshotScriptId: mode.execution.snapshotScriptId.trim() } : {}),
      maxAttempts: clampInt(mode.execution?.maxAttempts, 3, 1, 20),
      wakeBudgetPerHour: clampInt(mode.execution?.wakeBudgetPerHour, 6, 1, 120),
      attemptLeaseSeconds: clampInt(mode.execution?.attemptLeaseSeconds, 900, 60, 7200),
      ...(mode.execution?.fallbackChannelId?.trim() ? { fallbackChannelId: mode.execution.fallbackChannelId.trim() } : {}),
      fallbackTimeoutSeconds: clampInt(mode.execution?.fallbackTimeoutSeconds, 60, 10, 3600),
    },
    acceptance: {
      ...(mode.acceptance?.verifyScriptId?.trim() ? { verifyScriptId: mode.acceptance.verifyScriptId.trim() } : {}),
      ...(mode.acceptance?.gateCommand?.trim() ? { gateCommand: mode.acceptance.gateCommand.trim() } : {}),
      ...(judgePaths.length > 0 ? { judgePaths } : {}),
      ...(reviewerHarnessId ? { reviewerHarnessId } : {}),
      ...(reviewerHarnessId && mode.acceptance?.reviewerModelId?.trim()
        ? { reviewerModelId: mode.acceptance.reviewerModelId.trim() }
        : {}),
      ...(reviewerHarnessId ? { maxReviewRounds: clampInt(mode.acceptance?.maxReviewRounds, 1, 1, 2) } : {}),
      ...(reviewerHarnessId && mode.acceptance?.operationalEnvelope?.trim()
        ? { operationalEnvelope: mode.acceptance.operationalEnvelope.trim() }
        : {}),
      observeSeconds: clampInt(mode.acceptance?.observeSeconds, 0, 0, 86400),
      autonomyLevel: mode.acceptance?.autonomyLevel ?? 'L0',
    },
  }
}

function severityBadgeVariant(severity?: EventSeverity | ''): 'destructive' | 'warning' | 'secondary' {
  if (severity === 'critical' || severity === 'error') return 'destructive'
  if (severity === 'warning') return 'warning'
  return 'secondary'
}

export type DutyModeEditorProps = {
  scope: ResidentAgentScope
  projectId?: string
  agentId?: string
  value: DutyMode
  disabled?: boolean
  machines: readonly Machine[]
  scripts?: readonly ScriptSummary[]
  channels?: readonly MessageChannel[]
  onChange: (next: DutyMode) => void
  onDryRun?: (input: CaseDryRunInput) => Promise<CaseDryRunResult>
}

export function DutyModeEditor({
  scope,
  projectId,
  agentId,
  value,
  disabled = false,
  machines,
  scripts = [],
  channels = [],
  onChange,
  onDryRun,
}: DutyModeEditorProps) {
  const idPrefix = useId()
  const [dryRunBusy, setDryRunBusy] = useState(false)
  const [dryRunError, setDryRunError] = useState<string | null>(null)
  const [dryRunResult, setDryRunResult] = useState<CaseDryRunResult | null>(null)
  const [customKeyMode, setCustomKeyMode] = useState(() => {
    const tpl = value.identity?.activeKeyTemplate?.trim() || TEMPLATE_EVENT_SUBJECT
    return tpl !== TEMPLATE_EVENT_SUBJECT && tpl !== TEMPLATE_EVENT_TYPE
  })
  const [judgePathsText, setJudgePathsText] = useState(() =>
    (value.acceptance?.judgePaths ?? DEFAULT_JUDGE_PATHS).join(', '),
  )

  const allowedSourceKinds = useMemo(() => allowedDutySourceKindsForScope(scope), [scope])
  const outboundChannels = useMemo(
    () => channels.filter((c) => c.outboundEnabled || c.capabilities?.send),
    [channels],
  )
  const reviewerHarnessOptions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const machine of machines) {
      for (const h of machine.harnesses) {
        if (!seen.has(h.id)) seen.set(h.id, h.name || h.id)
      }
    }
    const existing = value.acceptance?.reviewerHarnessId?.trim()
    if (existing && !seen.has(existing)) seen.set(existing, existing)
    return [...seen.entries()].map(([id, label]) => ({ id, label }))
  }, [machines, value.acceptance?.reviewerHarnessId])

  const savedSnapshotId = value.execution?.snapshotScriptId?.trim() || ''
  const savedVerifyId = value.acceptance?.verifyScriptId?.trim() || ''
  const savedChannelId = value.execution?.fallbackChannelId?.trim() || ''
  const missingSnapshotScript = Boolean(savedSnapshotId && !scripts.some((s) => s.id === savedSnapshotId))
  const missingVerifyScript = Boolean(savedVerifyId && !scripts.some((s) => s.id === savedVerifyId))
  const missingFallbackChannel = useMemo(() => {
    if (!savedChannelId || outboundChannels.some((c) => c.id === savedChannelId)) return null
    const matched = channels.find((c) => c.id === savedChannelId)
    return {
      id: savedChannelId,
      label: matched?.name || '已关联通知渠道',
    }
  }, [savedChannelId, outboundChannels, channels])

  const templateValue = value.identity?.activeKeyTemplate?.trim() || TEMPLATE_EVENT_SUBJECT
  const keyPreset = customKeyMode
    ? PRESET_CUSTOM
    : templateValue === TEMPLATE_EVENT_SUBJECT
      ? PRESET_EVENT_SUBJECT
      : templateValue === TEMPLATE_EVENT_TYPE
        ? PRESET_EVENT_TYPE
        : PRESET_CUSTOM

  const reviewerEnabled = Boolean(value.acceptance?.reviewerHarnessId?.trim())
  const intakeRules = value.intake && value.intake.length > 0 ? value.intake : [defaultDutyIntakeRule(scope, projectId)]

  function patch(partial: Partial<DutyMode>) {
    onChange({ ...value, ...partial })
  }

  function updateRule(index: number, nextRule: DutyIntakeRule) {
    const list = intakeRules.map((item, idx) => (idx === index ? nextRule : item))
    patch({ intake: list })
  }

  function toggleSeverity(index: number, severity: EventSeverity, checked: boolean) {
    const current = intakeRules[index]
    const prev = current.severities ?? []
    const next = checked
      ? (prev.includes(severity) ? prev : [...prev, severity])
      : prev.filter((item) => item !== severity)
    updateRule(index, { ...current, severities: next })
  }

  function addRule() {
    patch({ intake: [...intakeRules, defaultDutyIntakeRule(scope, projectId)] })
  }

  function removeRule(index: number) {
    if (intakeRules.length <= 1) return
    patch({ intake: intakeRules.filter((_, idx) => idx !== index) })
  }

  async function handleDryRun() {
    if (!onDryRun || dryRunBusy) return
    setDryRunBusy(true)
    setDryRunError(null)
    try {
      const sanitized = sanitizeDutyModeForSubmit({ ...value, enabled: true }, scope, projectId)
      const result = await onDryRun({
        scope,
        ...(scope === 'project' && projectId ? { projectId } : {}),
        ...(agentId ? { agentId } : {}),
        sinceHours: 168,
        mode: sanitized,
      })
      setDryRunResult(result)
    } catch (caught) {
      setDryRunError(errorMessage(caught))
    } finally {
      setDryRunBusy(false)
    }
  }

  return (
    <section className="duty-mode-section" aria-label="自动值班模式">
      <div className="duty-mode-head">
        <div className="duty-mode-head-text">
          <h3>自动值班模式</h3>
          <p className="muted-note">启用后自动归并同类事件并沉淀至后台事项，避免重复刷屏并保留完整处理记录。</p>
        </div>
        <label className="duty-mode-toggle" htmlFor={`${idPrefix}-duty-enabled`}>
          <Switch
            id={`${idPrefix}-duty-enabled`}
            checked={value.enabled}
            disabled={disabled}
            onCheckedChange={(checked) => patch({ enabled: checked })}
          />
          <span>开启自动值班（按后台事项自动归并处置）</span>
        </label>
      </div>

      {value.enabled ? (
        <div className="duty-mode-surface">
          {/* 1. 工作协议与目标 */}
          <div className="duty-question-block">
            <div className="duty-question-label">工作协议与目标</div>
            <SegmentedControl<DutyProtocol>
              ariaLabel="值班工作协议"
              value={value.protocol}
              options={dutyProtocols.map((protocol) => ({
                value: protocol,
                label: dutyProtocolLabels[protocol],
                disabled,
              }))}
              onChange={(protocol) => patch({ protocol })}
            />
            <div className="duty-field-stack">
              <label className="duty-field-label" htmlFor={`${idPrefix}-objective`}>目标说明</label>
              <Textarea
                id={`${idPrefix}-objective`}
                rows={2}
                disabled={disabled}
                placeholder="简述该值班职责的处置边界与完成标准，例如：在线异常 90 秒内完成现场取证并给出根因定位"
                value={value.objective ?? ''}
                onChange={(event) => patch({ objective: event.target.value })}
              />
            </div>
          </div>

          {/* 2. 触发来源与严重度 */}
          <div className="duty-question-block">
            <div className="duty-question-head">
              <span className="duty-question-label">触发来源与严重度</span>
              <UIButton type="button" variant="outline" size="sm" disabled={disabled} onClick={addRule}>
                <Plus size={13} />添加来源规则
              </UIButton>
            </div>
            <div className="duty-intake-list">
              {intakeRules.map((rule, idx) => {
                const needsSourceRef = rule.sourceKind === 'script' || rule.sourceKind === 'event_source' || rule.sourceKind === 'machine' || rule.sourceKind === 'device'
                return (
                  <div key={`intake-${idx}`} className="duty-intake-row">
                    <div className="duty-intake-top">
                      <div className="duty-select-wrap">
                        <Select
                          value={rule.sourceKind}
                          disabled={disabled}
                          onValueChange={(nextKind) => {
                            const kind = nextKind as DutyIntakeSourceKind
                            const defaultRef = kind === 'project_health'
                              ? (projectId ?? '')
                              : kind === 'system_health'
                                ? 'platform'
                                : ''
                            updateRule(idx, { ...rule, sourceKind: kind, sourceRef: defaultRef })
                          }}
                        >
                          <SelectTrigger aria-label={`来源规则 ${idx + 1} 类型`}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {allowedSourceKinds.map((kind) => (
                              <SelectItem key={kind} value={kind}>
                                {dutyIntakeSourceKindLabels[kind]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {needsSourceRef ? (
                        rule.sourceKind === 'script' && scripts.length > 0 ? (
                          <div className="duty-select-wrap">
                            <Select
                              value={rule.sourceRef?.trim() || NONE_SENTINEL}
                              disabled={disabled}
                              onValueChange={(val) =>
                                updateRule(idx, { ...rule, sourceRef: val === NONE_SENTINEL ? '' : val })
                              }
                            >
                              <SelectTrigger aria-label={`来源规则 ${idx + 1} 托管脚本`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={NONE_SENTINEL}>全部托管脚本</SelectItem>
                                {scripts.map((script) => (
                                  <SelectItem key={script.id} value={script.id}>
                                    {script.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        ) : (
                          <Input
                            aria-label={`来源规则 ${idx + 1} 对象筛选`}
                            placeholder={rule.sourceKind === 'machine' || rule.sourceKind === 'device' ? '留空或填 all 表示全部' : '指定来源标识（可选）'}
                            value={rule.sourceRef ?? ''}
                            disabled={disabled}
                            onChange={(event) => updateRule(idx, { ...rule, sourceRef: event.target.value })}
                          />
                        )
                      ) : null}

                      <Input
                        aria-label={`来源规则 ${idx + 1} 事件类型`}
                        placeholder="事件类型过滤（逗号分隔，留空不限）"
                        value={(rule.eventTypes ?? []).join(', ')}
                        disabled={disabled}
                        onChange={(event) =>
                          updateRule(idx, {
                            ...rule,
                            eventTypes: event.target.value
                              .split(',')
                              .map((part) => part.trim())
                              .filter(Boolean),
                          })
                        }
                      />

                      {intakeRules.length > 1 ? (
                        <UIButton
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={disabled}
                          aria-label={`移除来源规则 ${idx + 1}`}
                          onClick={() => removeRule(idx)}
                        >
                          <Trash2 size={13} />
                        </UIButton>
                      ) : null}
                    </div>

                    <div className="duty-severity-row" role="group" aria-label={`来源规则 ${idx + 1} 严重度`}>
                      <span className="duty-severity-caption">触发严重度</span>
                      {eventSeverities.map((sev) => {
                        const checked = (rule.severities ?? []).includes(sev)
                        const cbId = `${idPrefix}-sev-${idx}-${sev}`
                        return (
                          <label key={sev} htmlFor={cbId} className="duty-checkbox-label">
                            <Checkbox
                              id={cbId}
                              checked={checked}
                              disabled={disabled}
                              onCheckedChange={(state) => toggleSeverity(idx, sev, state === true)}
                            />
                            <span>{eventSeverityLabels[sev]}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* 3. 归并规则、合并等待窗口与重开观察时长 */}
          <div className="duty-question-block">
            <div className="duty-question-label">归并规则与重开观察</div>
            <div className="duty-grid-3">
              <div className="duty-field-stack">
                <label className="duty-field-label">归并方式</label>
                <Select
                  value={keyPreset}
                  disabled={disabled}
                  onValueChange={(nextPreset) => {
                    if (nextPreset === PRESET_EVENT_SUBJECT) {
                      setCustomKeyMode(false)
                      patch({ identity: { ...value.identity, activeKeyTemplate: TEMPLATE_EVENT_SUBJECT } })
                    } else if (nextPreset === PRESET_EVENT_TYPE) {
                      setCustomKeyMode(false)
                      patch({ identity: { ...value.identity, activeKeyTemplate: TEMPLATE_EVENT_TYPE } })
                    } else {
                      setCustomKeyMode(true)
                    }
                  }}
                >
                  <SelectTrigger aria-label="归并方式">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={PRESET_EVENT_SUBJECT}>按事件与故障对象归并</SelectItem>
                    <SelectItem value={PRESET_EVENT_TYPE}>按事件类型归并</SelectItem>
                    <SelectItem value={PRESET_CUSTOM}>自定义归并模板</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="duty-field-stack">
                <label className="duty-field-label" htmlFor={`${idPrefix}-coalesce`}>合并等待窗口（秒）</label>
                <Input
                  id={`${idPrefix}-coalesce`}
                  type="number"
                  min={0}
                  max={86400}
                  disabled={disabled}
                  value={value.identity?.coalesceSeconds ?? 60}
                  onChange={(event) =>
                    patch({
                      identity: {
                        ...value.identity,
                        coalesceSeconds: Math.max(0, Math.trunc(Number(event.target.value) || 0)),
                      },
                    })
                  }
                />
              </div>

              <div className="duty-field-stack">
                <label className="duty-field-label" htmlFor={`${idPrefix}-reopen`}>重开观察时长（秒）</label>
                <Input
                  id={`${idPrefix}-reopen`}
                  type="number"
                  min={0}
                  max={604800}
                  disabled={disabled}
                  value={value.identity?.reopenWindowSeconds ?? 3600}
                  onChange={(event) =>
                    patch({
                      identity: {
                        ...value.identity,
                        reopenWindowSeconds: Math.max(0, Math.trunc(Number(event.target.value) || 0)),
                      },
                    })
                  }
                />
              </div>
            </div>
            {keyPreset === PRESET_CUSTOM ? (
              <div className="duty-field-stack">
                <label className="duty-field-label" htmlFor={`${idPrefix}-key-tpl`}>自定义归并键模板</label>
                <Input
                  id={`${idPrefix}-key-tpl`}
                  className="mono"
                  disabled={disabled}
                  placeholder="{eventType}:{subjectKind}:{subjectId}"
                  value={value.identity?.activeKeyTemplate ?? ''}
                  onChange={(event) =>
                    patch({ identity: { ...value.identity, activeKeyTemplate: event.target.value } })
                  }
                />
              </div>
            ) : null}
          </div>

          {/* 4. 前置现场快照、预算上限与 60 秒超时直通告警 */}
          <div className="duty-question-block">
            <div className="duty-question-label">现场快照与兜底告警</div>
            <div className="duty-grid-2">
              <div className="duty-field-stack">
                <label className="duty-field-label">前置现场快照脚本</label>
                <Select
                  value={value.execution?.snapshotScriptId?.trim() || NONE_SENTINEL}
                  disabled={disabled}
                  onValueChange={(val) =>
                    patch({
                      execution: {
                        ...value.execution,
                        snapshotScriptId: val === NONE_SENTINEL ? '' : val,
                      },
                    })
                  }
                >
                  <SelectTrigger aria-label="前置现场快照脚本">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_SENTINEL}>不执行前置快照</SelectItem>
                    {scripts.map((script) => (
                      <SelectItem key={script.id} value={script.id}>
                        {script.name}
                      </SelectItem>
                    ))}
                    {missingSnapshotScript ? (
                      <SelectItem value={savedSnapshotId}>已关联脚本</SelectItem>
                    ) : null}
                  </SelectContent>
                </Select>
              </div>

              <div className="duty-field-stack">
                <label className="duty-field-label">超时直通告警渠道</label>
                <Select
                  value={savedChannelId || NONE_SENTINEL}
                  disabled={disabled}
                  onValueChange={(val) =>
                    patch({
                      execution: {
                        ...value.execution,
                        fallbackChannelId: val === NONE_SENTINEL ? '' : val,
                      },
                    })
                  }
                >
                  <SelectTrigger aria-label="超时直通告警渠道">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_SENTINEL}>不配置超时直通告警</SelectItem>
                    {outboundChannels.map((channel) => (
                      <SelectItem key={channel.id} value={channel.id}>
                        {channel.name}
                      </SelectItem>
                    ))}
                    {missingFallbackChannel ? (
                      <SelectItem value={missingFallbackChannel.id}>
                        {missingFallbackChannel.label}
                      </SelectItem>
                    ) : null}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="duty-grid-3">
              <div className="duty-field-stack">
                <label className="duty-field-label" htmlFor={`${idPrefix}-max-attempts`}>单事项尝试上限</label>
                <Input
                  id={`${idPrefix}-max-attempts`}
                  type="number"
                  min={1}
                  max={20}
                  disabled={disabled}
                  value={value.execution?.maxAttempts ?? 3}
                  onChange={(event) =>
                    patch({
                      execution: {
                        ...value.execution,
                        maxAttempts: Math.max(1, Math.trunc(Number(event.target.value) || 1)),
                      },
                    })
                  }
                />
              </div>

              <div className="duty-field-stack">
                <label className="duty-field-label" htmlFor={`${idPrefix}-wake-budget`}>每小时唤醒上限</label>
                <Input
                  id={`${idPrefix}-wake-budget`}
                  type="number"
                  min={1}
                  max={120}
                  disabled={disabled}
                  value={value.execution?.wakeBudgetPerHour ?? 6}
                  onChange={(event) =>
                    patch({
                      execution: {
                        ...value.execution,
                        wakeBudgetPerHour: Math.max(1, Math.trunc(Number(event.target.value) || 1)),
                      },
                    })
                  }
                />
              </div>

              <div className="duty-field-stack">
                <label className="duty-field-label" htmlFor={`${idPrefix}-fallback-timeout`}>超时直通等待（秒）</label>
                <Input
                  id={`${idPrefix}-fallback-timeout`}
                  type="number"
                  min={10}
                  max={3600}
                  disabled={disabled}
                  value={value.execution?.fallbackTimeoutSeconds ?? 60}
                  onChange={(event) =>
                    patch({
                      execution: {
                        ...value.execution,
                        fallbackTimeoutSeconds: Math.max(10, Math.trunc(Number(event.target.value) || 60)),
                      },
                    })
                  }
                />
              </div>
            </div>
          </div>

          {/* 5. 验收探测、独立审查与执行策略 */}
          <div className="duty-question-block">
            <div className="duty-question-label">验收、独立审查与执行策略</div>
            <div className="duty-grid-2">
              <div className="duty-field-stack">
                <label className="duty-field-label">验收探测脚本</label>
                <Select
                  value={value.acceptance?.verifyScriptId?.trim() || NONE_SENTINEL}
                  disabled={disabled}
                  onValueChange={(val) =>
                    patch({
                      acceptance: {
                        ...value.acceptance,
                        verifyScriptId: val === NONE_SENTINEL ? '' : val,
                      },
                    })
                  }
                >
                  <SelectTrigger aria-label="验收探测脚本">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE_SENTINEL}>不执行脚本验收</SelectItem>
                    {scripts.map((script) => (
                      <SelectItem key={script.id} value={script.id}>
                        {script.name}
                      </SelectItem>
                    ))}
                    {missingVerifyScript ? (
                      <SelectItem value={savedVerifyId}>已关联脚本</SelectItem>
                    ) : null}
                  </SelectContent>
                </Select>
              </div>

              <div className="duty-field-stack">
                <label className="duty-field-label">执行策略</label>
                <Select
                  value={value.acceptance?.autonomyLevel ?? 'L0'}
                  disabled={disabled}
                  onValueChange={(val) =>
                    patch({
                      acceptance: {
                        ...value.acceptance,
                        autonomyLevel: val as DutyAutonomyLevel,
                      },
                    })
                  }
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
              </div>
            </div>

            {value.protocol === 'software-change/v1' ? (
              <div className="duty-grid-2">
                <div className="duty-field-stack">
                  <label className="duty-field-label" htmlFor={`${idPrefix}-gate-cmd`}>门禁校验命令</label>
                  <Input
                    id={`${idPrefix}-gate-cmd`}
                    className="mono"
                    disabled={disabled}
                    placeholder="例如：npm run typecheck && npm run test:run"
                    value={value.acceptance?.gateCommand ?? ''}
                    onChange={(event) =>
                      patch({ acceptance: { ...value.acceptance, gateCommand: event.target.value } })
                    }
                  />
                </div>
                <div className="duty-field-stack">
                  <label className="duty-field-label" htmlFor={`${idPrefix}-judge-paths`}>受保护测试路径</label>
                  <Input
                    id={`${idPrefix}-judge-paths`}
                    className="mono"
                    disabled={disabled}
                    placeholder="**/*_test.go, **/*.test.ts"
                    value={judgePathsText}
                    onChange={(event) => {
                      const raw = event.target.value
                      setJudgePathsText(raw)
                      patch({
                        acceptance: {
                          ...value.acceptance,
                          judgePaths: raw
                            .split(/[\n,]/)
                            .map((item) => item.trim())
                            .filter(Boolean),
                        },
                      })
                    }}
                  />
                </div>
              </div>
            ) : null}

            {value.acceptance?.autonomyLevel === 'L2' ? (
              <div className="duty-field-stack">
                <label className="duty-field-label" htmlFor={`${idPrefix}-observe-secs`}>完成后观察时长（秒）</label>
                <Input
                  id={`${idPrefix}-observe-secs`}
                  type="number"
                  min={0}
                  max={86400}
                  disabled={disabled}
                  value={value.acceptance?.observeSeconds ?? 0}
                  onChange={(event) =>
                    patch({
                      acceptance: {
                        ...value.acceptance,
                        observeSeconds: Math.max(0, Math.trunc(Number(event.target.value) || 0)),
                      },
                    })
                  }
                />
              </div>
            ) : null}

            <div className="duty-review-block">
              <label className="duty-mode-toggle" htmlFor={`${idPrefix}-reviewer-switch`}>
                <Switch
                  id={`${idPrefix}-reviewer-switch`}
                  checked={reviewerEnabled}
                  disabled={disabled}
                  onCheckedChange={(checked) => {
                    if (!checked) {
                      patch({ acceptance: { ...value.acceptance, reviewerHarnessId: '', reviewerModelId: '' } })
                    } else {
                      const fallbackHarness = reviewerHarnessOptions[0]?.id ?? 'codex'
                      patch({
                        acceptance: {
                          ...value.acceptance,
                          reviewerHarnessId: fallbackHarness,
                          maxReviewRounds: value.acceptance?.maxReviewRounds || 1,
                        },
                      })
                    }
                  }}
                />
                <span>
                  <ShieldCheck size={13} className="inline-icon" aria-hidden="true" />
                  启用独立审查（自动过滤无复现依据的建议）
                </span>
              </label>

              {reviewerEnabled ? (
                <div className="duty-review-fields">
                  <div className="duty-grid-2">
                    <div className="duty-field-stack">
                      <label className="duty-field-label">审查执行引擎</label>
                      <Select
                        value={value.acceptance?.reviewerHarnessId || reviewerHarnessOptions[0]?.id || 'codex'}
                        disabled={disabled}
                        onValueChange={(val) =>
                          patch({ acceptance: { ...value.acceptance, reviewerHarnessId: val } })
                        }
                      >
                        <SelectTrigger aria-label="审查执行引擎">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {reviewerHarnessOptions.map((opt) => (
                            <SelectItem key={opt.id} value={opt.id}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="duty-field-stack">
                      <label className="duty-field-label">最多复审轮数</label>
                      <Select
                        value={String(value.acceptance?.maxReviewRounds ?? 1)}
                        disabled={disabled}
                        onValueChange={(val) =>
                          patch({ acceptance: { ...value.acceptance, maxReviewRounds: Number(val) || 1 } })
                        }
                      >
                        <SelectTrigger aria-label="最多复审轮数">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1">最多 1 轮</SelectItem>
                          <SelectItem value="2">最多 2 轮</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="duty-field-stack">
                    <label className="duty-field-label" htmlFor={`${idPrefix}-envelope`}>运行边界与约束</label>
                    <Textarea
                      id={`${idPrefix}-envelope`}
                      rows={2}
                      disabled={disabled}
                      placeholder="说明系统运行前提与约束条件，例如：单实例后台进程，输入由入口层统一校验"
                      value={value.acceptance?.operationalEnvelope ?? ''}
                      onChange={(event) =>
                        patch({ acceptance: { ...value.acceptance, operationalEnvelope: event.target.value } })
                      }
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          {/* 历史事件回放预演 */}
          {onDryRun ? (
            <div className="duty-dryrun-bar">
              <div className="duty-dryrun-head">
                <span className="muted-note">基于近 7 天历史事件预估归并结果与唤醒频次（不调用模型）。</span>
                <UIButton
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled || dryRunBusy}
                  onClick={() => void handleDryRun()}
                >
                  <FlaskConical size={13} />
                  {dryRunBusy ? '回放中…' : '回放近 7 天事件'}
                </UIButton>
              </div>
              {dryRunError ? <Notice tone="error">{dryRunError}</Notice> : null}
              {dryRunResult ? (
                <div className="duty-dryrun-preview" aria-label="近 7 天事件回放结果">
                  <div className="duty-dryrun-metrics">
                    <div className="duty-dryrun-metric">
                      <span className="duty-dryrun-metric-val">{dryRunResult.scannedEvents}</span>
                      <span className="duty-dryrun-metric-lbl">扫描事件</span>
                    </div>
                    <div className="duty-dryrun-metric">
                      <span className="duty-dryrun-metric-val">{dryRunResult.matchedEvents}</span>
                      <span className="duty-dryrun-metric-lbl">命中信号</span>
                    </div>
                    <div className="duty-dryrun-metric">
                      <span className="duty-dryrun-metric-val">{dryRunResult.casesCreated}</span>
                      <span className="duty-dryrun-metric-lbl">归并事项</span>
                    </div>
                    <div className="duty-dryrun-metric">
                      <span className="duty-dryrun-metric-val">{dryRunResult.estimatedWakes}</span>
                      <span className="duty-dryrun-metric-lbl">预计唤醒</span>
                    </div>
                    <div className="duty-dryrun-metric">
                      <span className="duty-dryrun-metric-val">{dryRunResult.humanInterrupts}</span>
                      <span className="duty-dryrun-metric-lbl">人工确认</span>
                    </div>
                  </div>
                  {dryRunResult.sampleCases.length > 0 ? (
                    <div className="duty-dryrun-samples">
                      {dryRunResult.sampleCases.slice(0, 4).map((sample, idx) => (
                        <div key={`${sample.activeKey}-${idx}`} className="duty-dryrun-sample-row">
                          <span className="duty-dryrun-sample-title">{sample.title}</span>
                          <div className="duty-dryrun-sample-meta">
                            {sample.severity && sample.severity in eventSeverityLabels ? (
                              <Badge variant={severityBadgeVariant(sample.severity)}>
                                {eventSeverityLabels[sample.severity as EventSeverity]}
                              </Badge>
                            ) : null}
                            <span className="duty-dryrun-sample-stats">
                              累计 {sample.occurrences} 次 · 预计唤醒 {sample.estimatedWakes} 次
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="muted-note">近 7 天内暂无命中当前触发条件的历史事件。</p>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
