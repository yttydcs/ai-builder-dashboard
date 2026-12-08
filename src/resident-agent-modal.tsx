import { useId, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Bot, GitFork, RefreshCw, Shield, Wrench } from 'lucide-react'
import type { DeviceProfile } from './device-resource-contract'
import { deviceTypeLabels } from './device-resource-contract'
import { DeviceIcon } from './device-icon'
import { FormField, SwitchControl } from './form-controls'
import { SelectControl } from './select-control'
import type { ChoiceOption } from './select-control'
import { HarnessIcon } from './harness-icon'
import { harnessLabel } from './harness-label'
import type {
  CreateResidentAgentInput,
  Machine,
  ProjectBoundDeviceMode,
  ResidentAgent,
  ResidentAgentRoleKind,
  ResidentAgentScope,
  UpdateResidentAgentInput,
} from './types'
import { residentAgentRoleKindLabels, residentAgentRoleKinds } from './types'
import { Button, Modal, Notice } from './ui'
import { errorMessage } from './use-platform'
import './resident-agents.css'

const AUTO_OPTION = '__auto__'
const ROOT_PARENT_OPTION = '__root__'

export const RESIDENT_DEVICE_MODE_OPTIONS: ChoiceOption<ProjectBoundDeviceMode>[] = [
  { value: 'read_only', label: '只读查日志 (read_only)' },
  { value: 'ask', label: '需确认 (ask)' },
  { value: 'allow', label: '允许自动执行 (allow)' },
]

export function ResidentRoleIcon({ roleKind, size = 14 }: { roleKind: ResidentAgentRoleKind; size?: number }) {
  switch (roleKind) {
    case 'router':
      return <GitFork size={size} aria-hidden="true" />
    case 'healer':
      return <Wrench size={size} aria-hidden="true" />
    default:
      return <Bot size={size} aria-hidden="true" />
  }
}

export function ResidentScopeIcon({ scope, size = 14 }: { scope: ResidentAgentScope; size?: number }) {
  if (scope === 'system') return <Shield size={size} aria-hidden="true" />
  return <Bot size={size} aria-hidden="true" />
}

export type ResidentAgentTreeNode = {
  agent: ResidentAgent
  depth: number
  children: ResidentAgentTreeNode[]
}

function compareResidentAgents(a: ResidentAgent, b: ResidentAgent): number {
  if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
  if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt)
  return a.id.localeCompare(b.id)
}

export function buildResidentAgentTree(agents: readonly ResidentAgent[]): ResidentAgentTreeNode[] {
  const sorted = [...agents].sort(compareResidentAgents)
  const byId = new Map(sorted.map((agent) => [agent.id, agent]))
  const nodeMap = new Map<string, ResidentAgentTreeNode>(
    sorted.map((agent) => [agent.id, { agent, depth: 1, children: [] }]),
  )

  function findParent(agent: ResidentAgent): ResidentAgentTreeNode | undefined {
    const visited = new Set([agent.id])
    let cursor = agent.parentAgentId
    while (cursor) {
      if (visited.has(cursor)) return undefined
      visited.add(cursor)
      const direct = nodeMap.get(cursor)
      if (direct) return direct
      cursor = byId.get(cursor)?.parentAgentId
    }
    return undefined
  }

  const roots: ResidentAgentTreeNode[] = []
  for (const agent of sorted) {
    const node = nodeMap.get(agent.id)!
    const parent = findParent(agent)
    if (parent) parent.children.push(node)
    else roots.push(node)
  }

  function assignDepth(nodes: ResidentAgentTreeNode[], depth: number) {
    for (const node of nodes) {
      node.depth = depth
      if (node.children.length > 0) assignDepth(node.children, depth + 1)
    }
  }
  assignDepth(roots, 1)
  return roots
}

export function flattenResidentAgentTree(nodes: readonly ResidentAgentTreeNode[]): ResidentAgentTreeNode[] {
  const out: ResidentAgentTreeNode[] = []
  const visit = (list: readonly ResidentAgentTreeNode[]) => {
    for (const node of list) {
      out.push(node)
      if (node.children.length > 0) visit(node.children)
    }
  }
  visit(nodes)
  return out
}

function collectDescendantIds(agentId: string, agents: readonly ResidentAgent[]): Set<string> {
  const blocked = new Set<string>([agentId])
  let changed = true
  while (changed) {
    changed = false
    for (const agent of agents) {
      if (agent.parentAgentId && blocked.has(agent.parentAgentId) && !blocked.has(agent.id)) {
        blocked.add(agent.id)
        changed = true
      }
    }
  }
  return blocked
}

function scopeLabel(scope: ResidentAgentScope, projectName?: string): string {
  if (scope === 'system') return '系统守护'
  if (scope === 'project') return projectName ? `项目 · ${projectName}` : '项目常驻'
  return '个人常驻管家'
}

type ModalProps = {
  scope: ResidentAgentScope
  projectId?: string
  projectName?: string
  editingAgent?: ResidentAgent | null
  initialParentAgentId?: string
  siblingAgents: readonly ResidentAgent[]
  machines: readonly Machine[]
  devices?: readonly DeviceProfile[]
  defaultMachineId?: string
  defaultHarnessId?: string
  defaultModelId?: string
  onClose: () => void
  onSubmit: (
    payload: CreateResidentAgentInput | UpdateResidentAgentInput,
    editingId?: string,
  ) => Promise<void>
}

export function ResidentAgentModal({
  scope,
  projectId,
  projectName,
  editingAgent = null,
  initialParentAgentId = '',
  siblingAgents,
  machines,
  devices = [],
  defaultMachineId = '',
  defaultHarnessId = '',
  defaultModelId = '',
  onClose,
  onSubmit,
}: ModalProps) {
  const formId = useId()
  const isEdit = Boolean(editingAgent)

  const [name, setName] = useState(editingAgent?.name ?? '')
  const [roleKind, setRoleKind] = useState<ResidentAgentRoleKind>(editingAgent?.roleKind ?? 'router')
  const [parentAgentId, setParentAgentId] = useState(editingAgent?.parentAgentId ?? initialParentAgentId)
  const [description, setDescription] = useState(editingAgent?.description ?? '')
  const [instructions, setInstructions] = useState(editingAgent?.instructions ?? '')
  const [machineId, setMachineId] = useState(editingAgent?.machineId ?? (isEdit ? '' : defaultMachineId))
  const [cwd, setCwd] = useState(editingAgent?.cwd ?? '')
  const [harnessId, setHarnessId] = useState(editingAgent?.harnessId ?? (isEdit ? '' : defaultHarnessId))
  const [modelId, setModelId] = useState(editingAgent?.modelId ?? (isEdit ? '' : defaultModelId))
  const [defaultWorktree, setDefaultWorktree] = useState(Boolean(editingAgent?.defaultWorktree))
  const [enabled, setEnabled] = useState(editingAgent ? editingAgent.enabled : true)
  const [sortOrder, setSortOrder] = useState(String(editingAgent?.sortOrder ?? 0))
  const [openSession, setOpenSession] = useState(!isEdit)
  const [boundModes, setBoundModes] = useState<Record<string, ProjectBoundDeviceMode>>(() => {
    const initial: Record<string, ProjectBoundDeviceMode> = {}
    for (const entry of editingAgent?.boundDevices ?? []) {
      initial[entry.deviceId] = entry.mode
    }
    return initial
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const flatSiblings = useMemo(() => flattenResidentAgentTree(buildResidentAgentTree(siblingAgents)), [siblingAgents])
  const blockedParentIds = useMemo(
    () => (editingAgent ? collectDescendantIds(editingAgent.id, siblingAgents) : new Set<string>()),
    [editingAgent, siblingAgents],
  )
  const parentOptions = useMemo<ChoiceOption<string>[]>(() => {
    const opts: ChoiceOption<string>[] = [{ value: ROOT_PARENT_OPTION, label: '顶级常驻节点（无上级）' }]
    for (const node of flatSiblings) {
      if (blockedParentIds.has(node.agent.id)) continue
      if (node.depth >= 4) continue
      const indent = node.depth > 1 ? `${'— '.repeat(node.depth - 1)}` : ''
      opts.push({
        value: node.agent.id,
        label: `${indent}${node.agent.name}`,
        description: residentAgentRoleKindLabels[node.agent.roleKind],
      })
    }
    return opts
  }, [flatSiblings, blockedParentIds])

  const machineOptions = useMemo<ChoiceOption<string>[]>(() => [
    { value: AUTO_OPTION, label: '自动选择可用机器' },
    ...machines.map((m) => ({
      value: m.id,
      label: m.name,
      description: m.online && !m.revoked ? `${m.os}/${m.arch}` : '离线',
    })),
  ], [machines])

  const harnessOptions = useMemo<ChoiceOption<string>[]>(() => {
    const seen = new Map<string, { id: string; label: string }>()
    const selectedMachine = machines.find((m) => m.id === machineId)
    const sourceMachines = selectedMachine ? [selectedMachine] : machines
    for (const machine of sourceMachines) {
      for (const h of machine.harnesses) {
        if (!seen.has(h.id)) {
          seen.set(h.id, { id: h.id, label: harnessLabel(h, machine.harnesses) })
        }
      }
    }
    if (harnessId && !seen.has(harnessId)) {
      seen.set(harnessId, { id: harnessId, label: harnessId })
    }
    return [
      { value: AUTO_OPTION, label: '自动选择默认 Harness' },
      ...[...seen.values()].map((item) => ({
        value: item.id,
        label: item.label,
        icon: <HarnessIcon harness={{ id: item.id }} size={13} />,
      })),
    ]
  }, [machines, machineId, harnessId])

  // Combine user's own devices with any previously bound device entries so edits never drop unknown IDs silently.
  const deviceRows = useMemo(() => {
    const known = new Map(devices.map((d) => [d.id, d]))
    const rows: Array<{ id: string; name: string; type?: DeviceProfile['type']; endpoint: string }> = devices.map((d) => ({
      id: d.id,
      name: d.name,
      type: d.type,
      endpoint: d.endpoint,
    }))
    for (const bound of editingAgent?.boundDevices ?? []) {
      if (!known.has(bound.deviceId)) {
        rows.push({
          id: bound.deviceId,
          name: bound.name || bound.deviceId,
          type: bound.type,
          endpoint: bound.endpoint || '已绑定设备',
        })
      }
    }
    return rows
  }, [devices, editingAgent?.boundDevices])

  const showDevicesSection = scope === 'personal' || scope === 'system' || deviceRows.length > 0

  function toggleDeviceBinding(deviceId: string, checked: boolean) {
    setBoundModes((prev) => {
      if (!checked) {
        if (!(deviceId in prev)) return prev
        const next = { ...prev }
        delete next[deviceId]
        return next
      }
      return { ...prev, [deviceId]: prev[deviceId] ?? 'ask' }
    })
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError('请填写常驻智能体名称。')
      return
    }
    const parsedSort = Math.trunc(Number(sortOrder) || 0)
    const clampedSort = Math.max(-1000000, Math.min(1000000, parsedSort))
    const boundDevices = Object.entries(boundModes).map(([deviceId, mode]) => ({ deviceId, mode }))

    setBusy(true)
    setError(null)
    try {
      if (isEdit && editingAgent) {
        const patch: UpdateResidentAgentInput = {
          parentAgentId: parentAgentId || '',
          name: trimmedName,
          description: description.trim(),
          roleKind,
          instructions: instructions.trim(),
          enabled,
          sortOrder: clampedSort,
          machineId: machineId || '',
          cwd: cwd.trim(),
          harnessId: harnessId || '',
          modelId: modelId.trim(),
          defaultWorktree,
          boundDevices,
        }
        await onSubmit(patch, editingAgent.id)
      } else {
        const input: CreateResidentAgentInput = {
          scope,
          ...(scope === 'project' && projectId ? { projectId } : {}),
          ...(parentAgentId ? { parentAgentId } : {}),
          name: trimmedName,
          ...(description.trim() ? { description: description.trim() } : {}),
          roleKind,
          ...(instructions.trim() ? { instructions: instructions.trim() } : {}),
          enabled,
          sortOrder: clampedSort,
          ...(machineId ? { machineId } : {}),
          ...(cwd.trim() ? { cwd: cwd.trim() } : {}),
          ...(harnessId ? { harnessId } : {}),
          ...(modelId.trim() ? { modelId: modelId.trim() } : {}),
          defaultWorktree,
          ...(boundDevices.length > 0 ? { boundDevices } : {}),
          openSession,
        }
        await onSubmit(input)
      }
      onClose()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={isEdit ? `编辑常驻智能体 · ${editingAgent?.name ?? ''}` : `新建常驻智能体 · ${scopeLabel(scope, projectName)}`}
      wide
      close={onClose}
      preventClose={busy}
    >
      <form className="dialog-body" onSubmit={(event) => void handleSubmit(event)}>
        {error ? <Notice tone="error">{error}</Notice> : null}

        <div className="resident-modal-grid">
          <FormField label="名称" htmlFor={`${formId}-name`} required>
            <input
              id={`${formId}-name`}
              autoFocus
              required
              maxLength={80}
              placeholder={scope === 'personal' ? '例如：我的个人运维管家' : scope === 'system' ? '例如：平台集群守护' : '例如：项目总 Router'}
              value={name}
              disabled={busy}
              onChange={(event) => {
                setName(event.target.value)
                setError(null)
              }}
            />
          </FormField>

          <FormField label="上级常驻节点">
            <SelectControl
              label="上级常驻节点"
              value={parentAgentId || ROOT_PARENT_OPTION}
              options={parentOptions}
              disabled={busy}
              onChange={(val) => setParentAgentId(val === ROOT_PARENT_OPTION ? '' : val)}
            />
          </FormField>
        </div>

        <FormField label="职责角色" required>
          <div className="segment-control" role="group" aria-label="职责角色">
            {residentAgentRoleKinds.map((kind) => (
              <button
                key={kind}
                type="button"
                className={roleKind === kind ? 'is-active' : undefined}
                aria-pressed={roleKind === kind}
                disabled={busy}
                onClick={() => setRoleKind(kind)}
              >
                <ResidentRoleIcon roleKind={kind} size={13} />
                <span>{residentAgentRoleKindLabels[kind]}</span>
              </button>
            ))}
          </div>
        </FormField>

        <FormField label="简短说明" htmlFor={`${formId}-desc`}>
          <input
            id={`${formId}-desc`}
            maxLength={200}
            placeholder="可选，简述该常驻节点负责的模块或告警范围"
            value={description}
            disabled={busy}
            onChange={(event) => setDescription(event.target.value)}
          />
        </FormField>

        <FormField
          label="角色指令（首回合自动注入）"
          htmlFor={`${formId}-instructions`}
          hint="描述该节点的路由分发规则、排障边界或常用 CLI 约定（如 aib event route --key ... / aib session start --worktree）"
        >
          <textarea
            id={`${formId}-instructions`}
            className="table-drawer-textarea"
            rows={3}
            placeholder="例如：收到故障告警后先排查只读日志；若需修改代码，使用 aib session start --worktree 启动隔离 Worker。"
            value={instructions}
            disabled={busy}
            onChange={(event) => setInstructions(event.target.value)}
          />
        </FormField>

        <div className="resident-modal-grid">
          <FormField label="优先机器">
            <SelectControl
              label="优先机器"
              value={machineId || AUTO_OPTION}
              options={machineOptions}
              disabled={busy}
              onChange={(val) => setMachineId(val === AUTO_OPTION ? '' : val)}
            />
          </FormField>
          <FormField label="Harness">
            <SelectControl
              label="Harness"
              value={harnessId || AUTO_OPTION}
              options={harnessOptions}
              disabled={busy}
              onChange={(val) => setHarnessId(val === AUTO_OPTION ? '' : val)}
            />
          </FormField>
          <FormField label="工作目录（可选）" htmlFor={`${formId}-cwd`}>
            <input
              id={`${formId}-cwd`}
              className="mono"
              placeholder="留空则继承默认工作目录"
              value={cwd}
              disabled={busy}
              onChange={(event) => setCwd(event.target.value)}
            />
          </FormField>
          <FormField label="优先模型（可选）" htmlFor={`${formId}-model`}>
            <input
              id={`${formId}-model`}
              placeholder="留空使用 Harness 默认模型"
              value={modelId}
              disabled={busy}
              onChange={(event) => setModelId(event.target.value)}
            />
          </FormField>
        </div>

        <div className="resident-modal-grid">
          <FormField label="排序权重" htmlFor={`${formId}-sort`} hint="数字越小越靠前，同级按权重升序排列">
            <input
              id={`${formId}-sort`}
              type="number"
              min={-1000000}
              max={1000000}
              value={sortOrder}
              disabled={busy}
              onChange={(event) => setSortOrder(event.target.value)}
            />
          </FormField>
          <div className="resident-modal-switches">
            <SwitchControl
              checked={enabled}
              disabled={busy}
              onChange={(event) => setEnabled(event.target.checked)}
            >
              启用自动唤醒
            </SwitchControl>
            <SwitchControl
              checked={defaultWorktree}
              disabled={busy}
              onChange={(event) => setDefaultWorktree(event.target.checked)}
            >
              默认 Worktree 隔离
            </SwitchControl>
            {!isEdit ? (
              <SwitchControl
                checked={openSession}
                disabled={busy}
                onChange={(event) => setOpenSession(event.target.checked)}
              >
                立即打开首代会话
              </SwitchControl>
            ) : null}
          </div>
        </div>

        {showDevicesSection ? (
          <FormField
            label="挂载远程连接设备（boundDevices）"
            hint={
              scope === 'personal'
                ? '勾选你名下的 SSH / Kubernetes / HTTP 设备并指定权限档位，该管家将直接具备对应访问能力。'
                : '可选，为该常驻节点直接挂载你名下的远程连接设备。'
            }
          >
            {deviceRows.length > 0 ? (
              <div className="resident-device-list" role="group" aria-label="挂载远程连接设备">
                {deviceRows.map((device) => {
                  const isBound = device.id in boundModes
                  const mode = boundModes[device.id] ?? 'ask'
                  return (
                    <div key={device.id} className={`resident-device-row${isBound ? ' is-bound' : ''}`}>
                      <label className="resident-device-check">
                        <input
                          type="checkbox"
                          checked={isBound}
                          disabled={busy}
                          onChange={(event) => toggleDeviceBinding(device.id, event.target.checked)}
                        />
                        {device.type ? <DeviceIcon type={device.type} size={14} /> : null}
                        <span className="resident-device-info">
                          <span className="resident-device-name">{device.name}</span>
                          <span className="resident-device-sub">
                            {device.type ? `${deviceTypeLabels[device.type]} · ` : ''}{device.endpoint}
                          </span>
                        </span>
                      </label>
                      {isBound ? (
                        <div className="resident-device-mode">
                          <SelectControl
                            compact
                            label={`${device.name} 权限档位`}
                            value={mode}
                            options={RESIDENT_DEVICE_MODE_OPTIONS}
                            disabled={busy}
                            onChange={(nextMode) =>
                              setBoundModes((prev) => ({ ...prev, [device.id]: nextMode }))
                            }
                          />
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="muted-note">暂无名下远程设备，可先在「设备」模块添加 SSH / Kubernetes / HTTP 连接。</p>
            )}
          </FormField>
        ) : null}

        <div className="dialog-actions">
          <Button variant="quiet" disabled={busy} onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={busy || !name.trim()}>
            {busy ? '保存中…' : isEdit ? '保存配置' : '创建常驻节点'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function RolloverResidentAgentModal({
  agent,
  onClose,
  onConfirm,
}: {
  agent: ResidentAgent
  onClose: () => void
  onConfirm: (note: string) => Promise<void>
}) {
  const noteId = useId()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onConfirm(note.trim())
      onClose()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`换新上下文（换页交接）· ${agent.name}`} close={onClose} preventClose={busy}>
      <form className="dialog-body" onSubmit={(event) => void handleSubmit(event)}>
        {error ? <Notice tone="error">{error}</Notice> : null}
        <Notice tone="info">
          将开启第 {agent.epoch + 1} 代新会话并自动迁移排队消息、外部会话关联与在途子任务监听，所有消息路由绑定保持不变。
        </Notice>
        <FormField label="交接备注（可选）" htmlFor={noteId} hint="会随上下文摘要注入新接班会话的首回合">
          <textarea
            id={noteId}
            className="table-drawer-textarea"
            rows={3}
            placeholder="例如：优先继续跟进昨天的构建队列超时问题"
            value={note}
            disabled={busy}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>
        <div className="dialog-actions">
          <Button variant="quiet" disabled={busy} onClick={onClose}>取消</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            <RefreshCw size={13} />{busy ? '交接中…' : '确认换页交接'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
