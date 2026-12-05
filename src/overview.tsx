import { useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUpRight, Folder, Link2, MessageSquare, Monitor, Plus, Settings2 } from 'lucide-react'
import type { Harness, Machine, Session } from './types'
import type { MachineSection } from './workspace-state'
import { SelectControl } from './select-control'
import type { ChoiceOption } from './select-control'
import { EnsureToastProvider } from './toast'
import { ActionMenu, Button, PresenceDot, Status, Tooltip, useFloatingPosition } from './ui'
import { isCapacityBlockingSession } from './session-state'
import { HarnessIcon } from './harness-icon'
import { harnessLabel } from './harness-label'
import type { DeviceProfile } from './device-resource-contract'
import { deviceTypeLabels } from './device-resource-contract'
import { DeviceIcon } from './device-icon'
import { clusterReplicaSummary, MachineIcon } from './machine-icon'
import './private-profiles.css'

function OverviewHarnessChip({ harness, label, onSelect }: { harness: Harness; label: string; onSelect: () => void }) {
  const tooltipId = useId()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const wrapperRef = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const open = (hovered || focused) && !dismissed
  const { host, position, prepareHost } = useFloatingPosition({ open, triggerRef, popupRef: tooltipRef, wrapperRef, align: 'center', preferredSide: 'above', onClose: () => setDismissed(true) })
  function show() { if (!open) prepareHost(); setDismissed(false) }
  return <div ref={wrapperRef} className="overview-harness-chip" onMouseEnter={() => { setHovered(true); show() }} onMouseLeave={event => { if (!(event.relatedTarget instanceof Node) || !tooltipRef.current?.contains(event.relatedTarget)) setHovered(false) }}>
    <button ref={triggerRef} type="button" className="harness-chip-button overview-harness-button" aria-label={label} aria-describedby={open ? tooltipId : undefined} onFocus={() => { setFocused(true); show() }} onBlur={() => setFocused(false)} onKeyDown={event => { if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setDismissed(true) } }} onClick={onSelect}><HarnessIcon harness={harness} size={16} /></button>
    {open && host ? createPortal(<div ref={tooltipRef} id={tooltipId} role="tooltip" className="overview-harness-tooltip" data-placement={position?.side} style={{ position: 'fixed', left: position?.left ?? 0, top: position?.top ?? 0, maxWidth: Math.min(position?.maxWidth ?? 240, 240), visibility: position ? 'visible' : 'hidden' }} onMouseEnter={() => setHovered(true)} onMouseLeave={event => { if (!(event.relatedTarget instanceof Node) || !wrapperRef.current?.contains(event.relatedTarget)) setHovered(false) }}>{label}</div>, host) : null}
  </div>
}

export type OverviewProps = {
  connected: boolean
  machines: Machine[]
  sessions: Session[]
  machineId: string | null
  currentUserId?: string
  actions?: ReactNode
  leadingAction?: ReactNode
  showTitle?: boolean
  addDeviceAction?: ReactNode
  connections?: DeviceProfile[]
  connectionsLoading?: boolean
  onConnection?: (id: string) => void
  onConnect: () => void
  onEnroll: () => void
  onCreate: (machineId?: string) => void
  onSession: (session: Session) => void
  onMachine: (id: string) => void
  onOpenMachine?: (machineId: string, options?: { section?: MachineSection; harnessId?: string }) => void
  onMachineSettings?: (machineId: string) => void
}

export function Overview(props: OverviewProps) {
  return (
    <EnsureToastProvider>
      <OverviewContent {...props} />
    </EnsureToastProvider>
  )
}

function OverviewContent({
  connected,
  machines,
  sessions,
  machineId,
  currentUserId,
  actions,
  leadingAction,
  showTitle = true,
  addDeviceAction,
  connections = [],
  connectionsLoading = false,
  onConnection,
  onConnect,
  onEnroll,
  onCreate,
  onSession,
  onMachine,
  onOpenMachine,
  onMachineSettings,
}: OverviewProps) {
  const [filterId, setFilterId] = useState(machineId ?? '')
  const activeFilter = machineId ?? filterId
  const visible = activeFilter ? machines.filter((machine) => machine.id === activeFilter) : machines
  const visibleSessions = activeFilter ? sessions.filter((session) => session.machineId === activeFilter) : sessions
  const running = visibleSessions.filter((session) => ['running', 'waiting_permission'].includes(session.status))

  const openMachineDetail = (id: string, options?: { section?: MachineSection; harnessId?: string }) => {
    if (onOpenMachine) onOpenMachine(id, options)
    else onMachine(id)
  }
  const openSettings = (id: string) => {
    if (onMachineSettings) onMachineSettings(id)
    else onMachine(id)
  }

  const activeCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const session of sessions) {
      if (isCapacityBlockingSession(session)) counts.set(session.machineId, (counts.get(session.machineId) ?? 0) + 1)
    }
    return counts
  }, [sessions])

  const hasReadyMachine = visible.some(
    (machine) => {
      const cap = machine.kind === 'kubernetes_cluster'
        ? Math.max(machine.capacity, machine.clusterConfig?.maxReplicas ?? 0)
        : machine.capacity
      return machine.online && !machine.revoked && (activeCounts.get(machine.id) ?? 0) < cap && machine.harnesses.some((harness) => harness.available)
    },
  )

  const allMachines = '__all__'
  const filterOptions: ChoiceOption<string>[] = useMemo(() => [
    { value: allMachines, label: '全部机器', icon: <Monitor size={13} /> },
    ...machines.map((machine) => ({
      value: machine.id,
      label: machine.name,
      icon: <PresenceDot online={machine.online && !machine.revoked} error={machine.revoked} label={machine.revoked ? '已撤销' : machine.online ? '在线' : '离线'} />,
    })),
  ], [machines])

  return (
    <div className="overview">
      <div className="overview-inner">
        <div className="overview-header">
          <div className="overview-heading">
            <div className="overview-title-row">
              {leadingAction}
              <h2 className={showTitle ? undefined : 'sr-only'}>{activeFilter ? visible[0]?.name ?? '机器概览' : '机器概览'}</h2>
            </div>
          </div>
          <div className="overview-header-actions">
            {connected && machines.length > 1 && !machineId ? (
              <SelectControl compact label="筛选机器" value={filterId || allMachines} options={filterOptions} onChange={(next) => setFilterId(next === allMachines ? '' : next)} />
            ) : null}
            {connected && (machines.length > 0 || addDeviceAction) ? (
              <>
                {addDeviceAction ?? <Button variant="default" size="sm" onClick={onEnroll}><Link2 size={14} aria-hidden="true" />接入机器</Button>}
                {machines.length ? (
                  <Button variant="primary" size="sm" aria-label="在工作台新建会话" disabled={!hasReadyMachine} onClick={() => onCreate(activeFilter || undefined)}>
                    <Plus size={14} aria-hidden="true" />新建会话
                  </Button>
                ) : null}
              </>
            ) : null}
            {actions ? <div className="overview-inline-actions">{actions}</div> : null}
          </div>
        </div>

        {!connected ? (
          <div className="welcome-state">
            <div className="welcome-icon"><Monitor size={24} aria-hidden="true" /></div>
            <h3>尚未连接工作环境</h3>
            <p>登录后即可管理名下机器或参与授权项目。</p>
            <Button variant="primary" onClick={onConnect}><Link2 size={15} aria-hidden="true" />连接工作台</Button>
          </div>
        ) : !machines.length && !connections.length && connectionsLoading ? <p className="muted-note" role="status">正在读取设备…</p> : !machines.length && !connections.length ? (
          <div className="welcome-state">
            <div className="welcome-icon"><Monitor size={24} aria-hidden="true" /></div>
            <h3>从第一台机器开始</h3>
            <p>在 Windows 或 Linux 电脑运行 Node，接入后即可发现可用的 Harness。</p>
            <Button variant="primary" onClick={onEnroll}><Plus size={15} aria-hidden="true" />接入机器</Button>
          </div>
        ) : (
          <div className="machine-grid">
            {visible.map((machine) => {
              const isOnline = machine.online && !machine.revoked
              const statusLabel = machine.revoked ? '已撤销' : machine.online ? '在线' : '离线'
              const activeCount = activeCounts.get(machine.id) ?? 0
              const effectiveCapacity = machine.kind === 'kubernetes_cluster'
                ? Math.max(machine.capacity, machine.clusterConfig?.maxReplicas ?? 0)
                : machine.capacity
              const full = activeCount >= effectiveCapacity
              const canStart = isOnline && !full && machine.harnesses.some((harness) => harness.available)
              const isShared = Boolean(currentUserId && machine.ownerId && machine.ownerId !== currentUserId)
              const availableHarnesses = machine.harnesses.filter((harness) => harness.available)
              const replicaSummary = clusterReplicaSummary(machine)
              return (
                <article className="machine-card" key={`node:${machine.id}`}>
                  <div className="machine-card-top">
                    <Tooltip content={statusLabel}>
                      <span className={`machine-card-icon ${isOnline ? 'online' : ''}`}>
                        <MachineIcon os={machine.os} kind={machine.kind} size={18} />
                        <i aria-hidden="true" />
                        <span className="sr-only">{statusLabel}</span>
                      </span>
                    </Tooltip>
                    <div className="machine-card-identity">
                      <h4>
                        <button type="button" className="machine-card-title-button" onClick={() => openMachineDetail(machine.id)}>
                          {machine.name}
                        </button>
                      </h4>
                      {replicaSummary ? <p className="machine-card-cluster-meta">{replicaSummary}</p> : null}
                      {isShared ? <p>项目共享</p> : null}
                      {machine.description ? (
                        <Tooltip content={machine.description}>
                          <p className="machine-card-description">{machine.description}</p>
                        </Tooltip>
                      ) : null}
                    </div>
                    {!isOnline ? (
                      <span className={`status ${machine.revoked ? 'status-error' : 'status-disconnected'}`}>
                        <i aria-hidden="true" />
                        {statusLabel}
                      </span>
                    ) : full ? (
                      <span className="status status-busy">
                        <i aria-hidden="true" />
                        已达并发上限
                      </span>
                    ) : null}
                    <ActionMenu
                      label={`${machine.name} 更多操作`}
                      title="更多操作"
                      items={[
                        { id: 'detail', label: '查看机器详情', icon: <ArrowUpRight size={13} />, onSelect: () => openMachineDetail(machine.id) },
                        { id: 'directories', label: '查看工作目录', icon: <Folder size={13} />, onSelect: () => openMachineDetail(machine.id, { section: 'directories' }) },
                        { id: 'sessions', label: '查看会话', icon: <MessageSquare size={13} />, onSelect: () => openMachineDetail(machine.id, { section: 'sessions' }) },
                        { id: 'settings', label: '机器设置', icon: <Settings2 size={13} />, dividerBefore: true, onSelect: () => openSettings(machine.id) },
                      ]}
                    />
                  </div>

                  <div className="harness-chips">
                    {availableHarnesses.length ? availableHarnesses.map((harness) => (
                      <OverviewHarnessChip
                        key={harness.id}
                        harness={harness}
                        label={harnessLabel(harness, machine.harnesses)}
                        onSelect={() => openMachineDetail(machine.id, { section: 'harnesses', harnessId: harness.id })}
                      />
                    )) : <span className="unavailable">暂无可用 Harness</span>}
                  </div>

                  <div className="machine-card-footer">
                    {!isShared ? (
                      <Button variant="default" size="sm" aria-label={`在 ${machine.name} 新建会话`} disabled={!canStart} onClick={() => onCreate(machine.id)}>
                        <Plus size={14} aria-hidden="true" />新建对话
                      </Button>
                    ) : null}
                    <Button variant="primary" size="sm" aria-label={`查看 ${machine.name} 详情`} onClick={() => openMachineDetail(machine.id)}>
                      查看详情
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </Button>
                  </div>
                </article>
              )
            })}
            {!activeFilter ? connections.map(connection => (
              <article className="machine-card connection-card" key={`connection:${connection.id}`}>
                <div className="machine-card-top">
                  <span className="machine-card-icon"><DeviceIcon type={connection.type} size={18} /></span>
                  <div className="machine-card-identity">
                    <h4><button type="button" className="machine-card-title-button" onClick={() => onConnection?.(connection.id)}>{connection.name}</button></h4>
                    <p>{deviceTypeLabels[connection.type]}</p>
                  </div>
                </div>
                <Tooltip content={connection.endpoint}>
                  <p className="connection-card-endpoint mono">{connection.endpoint}</p>
                </Tooltip>
                <div className="machine-card-footer">
                  <Button size="sm" variant="quiet" onClick={() => onConnection?.(connection.id)}>连接资料<ArrowUpRight size={14} aria-hidden="true" /></Button>
                </div>
              </article>
            )) : null}
          </div>
        )}

        {running.length ? (
          <>
            <div className="overview-section-heading">
              <h3>正在进行</h3>
            </div>
            <div className="attention-list">
              {running.map((session) => {
                const sessionMachine = machines.find((machine) => machine.id === session.machineId)
                const sessionHarness = sessionMachine?.harnesses.find((harness) => harness.id === session.harnessId)
                return (
                  <button type="button" key={session.id} onClick={() => onSession(session)}>
                    <HarnessIcon harness={sessionHarness ?? { id: session.harnessId }} />
                    <strong>{session.title}</strong>
                    <span>{sessionHarness ? harnessLabel(sessionHarness, sessionMachine!.harnesses) : session.harnessId}</span>
                    <Status status={session.status} />
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}
