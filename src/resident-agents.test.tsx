import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeviceProfile } from './device-resource-contract'
import type { MessageRoute, MessageRouteInput } from './message-contract'
import { ProjectView } from './project-view'
import { bootstrapProjectResidentTeam } from './resident-agent-bootstrap'
import { ResidentAgentModal } from './resident-agent-modal'
import type { CreateResidentAgentInput, Machine, Project, ResidentAgent, Session } from './types'

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value() {
      this.setAttribute('open', '')
    },
  })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value() {
      this.removeAttribute('open')
    },
  })
})

const sampleMachine: Machine = {
  id: 'machine_1',
  ownerId: 'user_1',
  name: '开发机 A',
  os: 'linux',
  arch: 'amd64',
  version: '1.0',
  instanceId: 'inst_1',
  capacity: 4,
  roots: ['/srv'],
  harnesses: [
    {
      id: 'codex',
      name: 'Codex',
      protocol: 'codex-app-server',
      available: true,
      capabilities: { prompt: true, interrupt: true, permissions: true, resume: true, steer: true },
    },
  ],
  lastSeen: '2026-12-07T00:00:00Z',
  online: true,
  revoked: false,
}

const ownedDevices: DeviceProfile[] = [
  {
    id: 'res_ssh_prod',
    name: '生产 SSH 堡垒机',
    type: 'ssh',
    endpoint: 'ops@ssh.example.test:22',
    version: 1,
    createdAt: '2026-12-07T00:00:00Z',
    updatedAt: '2026-12-07T00:00:00Z',
  },
  {
    id: 'res_k8s_dev',
    name: '测试 K8s 集群',
    type: 'kubernetes',
    endpoint: 'https://k8s.example.test:6443',
    version: 1,
    createdAt: '2026-12-07T00:00:00Z',
    updatedAt: '2026-12-07T00:00:00Z',
  },
]

describe('ResidentAgentModal personal device binding', () => {
  it('allows binding owned SSH/K8s devices with per-device permission modes', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    const onClose = vi.fn()

    render(
      <ResidentAgentModal
        scope="personal"
        siblingAgents={[]}
        machines={[sampleMachine]}
        devices={ownedDevices}
        onClose={onClose}
        onSubmit={onSubmit}
      />,
    )

    fireEvent.change(screen.getByLabelText(/名称/), { target: { value: '我的个人运维管家' } })
    fireEvent.click(screen.getByRole('button', { name: '排障自愈' }))

    // Check SSH device and switch permission to read_only
    const sshCheckbox = screen.getByRole('checkbox', { name: /生产 SSH 堡垒机/ })
    fireEvent.click(sshCheckbox)
    fireEvent.click(screen.getByRole('button', { name: /生产 SSH 堡垒机 权限档位/ }))
    fireEvent.click(screen.getByRole('option', { name: '只读查日志 (read_only)' }))

    // Check K8s device and switch permission to allow
    const k8sCheckbox = screen.getByRole('checkbox', { name: /测试 K8s 集群/ })
    fireEvent.click(k8sCheckbox)
    fireEvent.click(screen.getByRole('button', { name: /测试 K8s 集群 权限档位/ }))
    fireEvent.click(screen.getByRole('option', { name: '允许自动执行 (allow)' }))

    fireEvent.click(screen.getByRole('button', { name: '创建常驻节点' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      scope: 'personal',
      name: '我的个人运维管家',
      roleKind: 'healer',
      boundDevices: [
        { deviceId: 'res_ssh_prod', mode: 'read_only' },
        { deviceId: 'res_k8s_dev', mode: 'allow' },
      ],
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('ProjectView resident routing team section', () => {
  const sampleProject: Project = {
    id: 'proj_1',
    name: 'AI Builder',
    ownerId: 'user_1',
    createdAt: '2026-12-07T00:00:00Z',
    updatedAt: '2026-12-07T00:00:00Z',
    myRole: 'owner',
  }

  it('shows one-click standard team bootstrap when empty and renders multi-level hierarchy actions when populated', async () => {
    const onBootstrapResidentTeam = vi.fn().mockResolvedValue(undefined)
    const onCreateResidentAgent = vi.fn()
    const onRolloverResidentAgent = vi.fn()

    const view = render(
      <ProjectView
        project={sampleProject}
        detail={{ project: sampleProject, members: [], locations: [] }}
        detailLoading={false}
        detailError={null}
        machines={[sampleMachine]}
        sessions={[]}
        currentUserId="user_1"
        origin="https://controller.example"
        onRefresh={vi.fn()}
        onStartChat={vi.fn()}
        onOpenHarnesses={vi.fn()}
        onAddLocation={vi.fn()}
        onRemoveLocation={vi.fn()}
        onCreateInvitation={vi.fn()}
        onRevokeInvitation={vi.fn()}
        onRemoveMember={vi.fn()}
        residentAgents={[]}
        onCreateResidentAgent={onCreateResidentAgent}
        onBootstrapResidentTeam={onBootstrapResidentTeam}
        onRolloverResidentAgent={onRolloverResidentAgent}
      />,
    )

    fireEvent.click(screen.getByRole('tab', { name: '执行与设备' }))
    const bootstrapBtn = screen.getByRole('button', { name: '一键初始化标准路由组' })
    fireEvent.click(bootstrapBtn)
    await waitFor(() => expect(onBootstrapResidentTeam).toHaveBeenCalledTimes(1))

    const team: ResidentAgent[] = [
      {
        id: 'agt_r',
        scope: 'project',
        projectId: 'proj_1',
        ownerId: 'user_1',
        name: '项目总 Router',
        roleKind: 'router',
        enabled: true,
        sortOrder: 0,
        epoch: 1,
        createdAt: '2026-12-07T00:00:00Z',
        updatedAt: '2026-12-07T00:00:00Z',
      },
      {
        id: 'agt_h',
        scope: 'project',
        projectId: 'proj_1',
        ownerId: 'user_1',
        parentAgentId: 'agt_r',
        name: '排障自愈专家',
        roleKind: 'healer',
        enabled: true,
        sortOrder: 20,
        epoch: 2,
        createdAt: '2026-12-07T00:01:00Z',
        updatedAt: '2026-12-07T00:01:00Z',
      },
    ]

    view.rerender(
      <ProjectView
        project={sampleProject}
        detail={{ project: sampleProject, members: [], locations: [] }}
        detailLoading={false}
        detailError={null}
        machines={[sampleMachine]}
        sessions={[]}
        currentUserId="user_1"
        origin="https://controller.example"
        onRefresh={vi.fn()}
        onStartChat={vi.fn()}
        onOpenHarnesses={vi.fn()}
        onAddLocation={vi.fn()}
        onRemoveLocation={vi.fn()}
        onCreateInvitation={vi.fn()}
        onRevokeInvitation={vi.fn()}
        onRemoveMember={vi.fn()}
        residentAgents={team}
        onCreateResidentAgent={onCreateResidentAgent}
        onBootstrapResidentTeam={onBootstrapResidentTeam}
        onRolloverResidentAgent={onRolloverResidentAgent}
      />,
    )

    expect(screen.queryByRole('button', { name: '一键初始化标准路由组' })).toBeNull()
    expect(screen.getByRole('button', { name: '补齐标准路由组与路由' })).toBeTruthy()
    expect(screen.getByText('项目总 Router')).toBeTruthy()
    expect(screen.getByText('排障自愈专家')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '为 排障自愈专家 换新上下文' }))
    expect(onRolloverResidentAgent).toHaveBeenCalledWith(team[1])
  })

  it('locks legacy 常驻总控会话 selector to read-only status when resident agents exist', () => {
    const sampleSession: Session = {
      id: 'sess_legacy_1',
      projectId: 'proj_1',
      machineId: 'machine_1',
      harnessId: 'codex',
      cwd: '/srv/app',
      title: '普通研发对话',
      status: 'idle',
      capabilities: { prompt: true, interrupt: true, permissions: true, resume: true, steer: true },
      createdAt: '2026-12-07T00:00:00Z',
      updatedAt: '2026-12-07T00:00:00Z',
    }
    const rootAgent: ResidentAgent = {
      id: 'agt_root',
      scope: 'project',
      projectId: 'proj_1',
      ownerId: 'user_1',
      name: '项目总 Router',
      roleKind: 'router',
      enabled: true,
      sortOrder: 0,
      epoch: 3,
      createdAt: '2026-12-07T00:00:00Z',
      updatedAt: '2026-12-07T00:00:00Z',
    }
    render(
      <ProjectView
        project={{ ...sampleProject, superAgentSessionId: 'sess_legacy_1' }}
        detail={{ project: { ...sampleProject, superAgentSessionId: 'sess_legacy_1' }, members: [], locations: [] }}
        detailLoading={false}
        detailError={null}
        machines={[sampleMachine]}
        sessions={[sampleSession]}
        currentUserId="user_1"
        origin="https://controller.example"
        onRefresh={vi.fn()}
        onStartChat={vi.fn()}
        onOpenHarnesses={vi.fn()}
        onAddLocation={vi.fn()}
        onRemoveLocation={vi.fn()}
        onCreateInvitation={vi.fn()}
        onRevokeInvitation={vi.fn()}
        onRemoveMember={vi.fn()}
        onUpdateProject={vi.fn().mockResolvedValue(undefined)}
        residentAgents={[rootAgent]}
      />,
    )

    fireEvent.click(screen.getByRole('tab', { name: '执行与设备' }))
    expect(screen.queryByRole('button', { name: /常驻总控会话/ })).toBeNull()
    expect(screen.getByText('已自动跟随主常驻节点「项目总 Router」活跃会话（第 3 代）')).toBeTruthy()
  })
})

describe('bootstrapProjectResidentTeam idempotency and default routes', () => {
  it('creates 3 standard agents + 3 default routes on fresh project and reuses existing entries on retry without duplicating', async () => {
    const storedAgents: ResidentAgent[] = []
    const storedRoutes: MessageRoute[] = []
    let seq = 0

    const mockApi = {
      listResidentAgents: vi.fn(async () => ({ agents: [...storedAgents] })),
      createResidentAgent: vi.fn(async (input: CreateResidentAgentInput) => {
        const agent: ResidentAgent = {
          id: `agt_${++seq}`,
          scope: input.scope,
          projectId: input.projectId,
          ownerId: 'user_1',
          parentAgentId: input.parentAgentId,
          name: input.name,
          description: input.description,
          roleKind: input.roleKind,
          instructions: input.instructions,
          enabled: input.enabled ?? true,
          sortOrder: input.sortOrder ?? 0,
          defaultWorktree: input.defaultWorktree,
          epoch: 1,
          createdAt: '2026-12-07T00:00:00Z',
          updatedAt: '2026-12-07T00:00:00Z',
        }
        storedAgents.push(agent)
        return { agent }
      }),
      listMessageRoutes: vi.fn(async () => ({ routes: [...storedRoutes] })),
      createMessageRoute: vi.fn(async (input: MessageRouteInput) => {
        const route: MessageRoute = {
          id: `rt_${++seq}`,
          scope: input.scope ?? 'project',
          projectId: input.projectId,
          ownerId: 'user_1',
          name: input.name,
          description: input.description ?? '',
          deliveryClass: input.deliveryClass,
          enabled: input.enabled ?? true,
          policy: input.policy ?? {},
          version: 1,
          sources: input.sources.map((s, idx) => ({
            id: `src_${idx}`,
            routeId: `rt_${seq}`,
            sourceKind: s.sourceKind,
            sourceRef: s.sourceRef,
            emitterMode: s.emitterMode ?? 'stream',
            eventTypes: s.eventTypes ?? [],
            severities: s.severities,
            filter: s.filter,
            createdAt: '2026-12-07T00:00:00Z',
          })),
          targets: input.targets.map((t, idx) => ({
            id: `tgt_${idx}`,
            routeId: `rt_${seq}`,
            targetKind: t.targetKind,
            targetId: t.targetId,
            enabled: t.enabled ?? true,
            status: 'active',
            createdAt: '2026-12-07T00:00:00Z',
            updatedAt: '2026-12-07T00:00:00Z',
          })),
          createdAt: '2026-12-07T00:00:00Z',
          updatedAt: '2026-12-07T00:00:00Z',
        }
        storedRoutes.push(route)
        return { route }
      }),
      updateMessageRoute: vi.fn(async (id: string, input: MessageRouteInput) => {
        const existingIdx = storedRoutes.findIndex((r) => r.id === id)
        const prev = storedRoutes[existingIdx]
        const updated: MessageRoute = {
          ...prev,
          name: input.name,
          description: input.description ?? prev.description,
          deliveryClass: input.deliveryClass,
          enabled: input.enabled ?? true,
          policy: input.policy ?? prev.policy,
          version: prev.version + 1,
          sources: input.sources.map((s, idx) => ({
            id: `src_upd_${idx}`,
            routeId: id,
            sourceKind: s.sourceKind,
            sourceRef: s.sourceRef,
            emitterMode: s.emitterMode ?? 'stream',
            eventTypes: s.eventTypes ?? [],
            severities: s.severities,
            filter: s.filter,
            createdAt: '2026-12-07T00:00:00Z',
          })),
          targets: input.targets.map((t, idx) => ({
            id: `tgt_upd_${idx}`,
            routeId: id,
            targetKind: t.targetKind,
            targetId: t.targetId,
            enabled: t.enabled ?? true,
            status: 'active',
            createdAt: '2026-12-07T00:00:00Z',
            updatedAt: '2026-12-07T00:00:00Z',
          })),
        }
        storedRoutes[existingIdx] = updated
        return { route: updated }
      }),
    }

    // First run on empty project -> creates 3 agents + 3 routes
    const first = await bootstrapProjectResidentTeam(mockApi, { id: 'proj_1' })
    expect(first.createdAgents).toBe(3)
    expect(first.createdRoutes).toBe(3)
    expect(first.repairedRoutes).toBe(0)
    expect(storedAgents).toHaveLength(3)
    expect(storedRoutes).toHaveLength(3)
    expect(storedRoutes[0].sources[0].filter).toEqual({ fieldPath: 'routeKey', equalsValue: 'dev' })
    expect(storedRoutes[1].sources[0].filter).toEqual({ fieldPath: 'routeKey', equalsValue: 'ops' })
    expect(storedRoutes[2].sources[0]).toMatchObject({ sourceKind: 'project_health', sourceRef: 'proj_1', severities: ['error', 'critical'] })
    expect(storedRoutes[2].policy.cooldownSeconds).toBe(300)

    // Second run (idempotent retry) -> creates 0 duplicates and repairs 0 routes
    const second = await bootstrapProjectResidentTeam(mockApi, { id: 'proj_1' })
    expect(second.createdAgents).toBe(0)
    expect(second.createdRoutes).toBe(0)
    expect(second.repairedRoutes).toBe(0)
    expect(storedAgents).toHaveLength(3)
    expect(storedRoutes).toHaveLength(3)

    // Stale target repair: delete healer slot (leaving existing routes pointing to old healer ID with paused_auth), retry -> recreates healer and repairs the 2 stale routes in-place!
    const oldHealerId = storedAgents[2].id
    storedAgents.splice(2, 1)
    storedRoutes[1] = {
      ...storedRoutes[1],
      targets: storedRoutes[1].targets.map((t) => ({ ...t, status: 'paused_auth' })),
    }
    storedRoutes[2] = {
      ...storedRoutes[2],
      targets: storedRoutes[2].targets.map((t) => ({ ...t, targetId: oldHealerId, status: 'paused_auth' })),
    }
    const resumed = await bootstrapProjectResidentTeam(mockApi, { id: 'proj_1' })
    expect(resumed.createdAgents).toBe(1)
    expect(resumed.createdRoutes).toBe(0)
    expect(resumed.repairedRoutes).toBe(2)
    expect(storedAgents).toHaveLength(3)
    expect(storedRoutes).toHaveLength(3)
    const newHealerId = storedAgents[2].id
    expect(newHealerId).not.toBe(oldHealerId)
    expect(storedRoutes[1].targets[0]).toMatchObject({ targetId: newHealerId, status: 'active' })
    expect(storedRoutes[2].targets[0]).toMatchObject({ targetId: newHealerId, status: 'active' })
  })
})
