import { useState } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DeviceProfile } from './device-resource-contract'
import { CaseLedgerPanel } from './case-ledger-panel'
import { ProjectView } from './project-view'
import { bootstrapProjectResidentTeam, DEFAULT_INCIDENT_DUTY_NAME } from './resident-agent-bootstrap'
import { ResidentAgentModal } from './resident-agent-modal'
import type { Case, CreateResidentAgentInput, InspectResult, Machine, Project, ResidentAgent, Session, WorkspaceProbeResponse } from './types'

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
    {
      id: 'claude',
      name: 'Claude Code',
      protocol: 'acp',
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

describe('ResidentAgentModal upgraded controls & duty mode', () => {
  it('binds devices with Radix Checkbox/Select using natural Chinese copy (no raw English enum parens)', async () => {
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

    // Check SSH device via Radix Checkbox
    const sshCheckbox = screen.getByRole('checkbox', { name: /生产 SSH 堡垒机/ })
    fireEvent.click(sshCheckbox)
    expect(document.body.textContent).not.toContain('(read_only)')
    expect(document.body.textContent).not.toContain('(ask)')
    expect(document.body.textContent).not.toContain('(allow)')

    // Open Radix Select for SSH permission and pick pure Chinese option
    fireEvent.click(screen.getByRole('combobox', { name: /生产 SSH 堡垒机 权限档位/ }))
    fireEvent.click(screen.getByRole('option', { name: '只读查日志' }))

    // Check K8s device and switch permission to allow
    const k8sCheckbox = screen.getByRole('checkbox', { name: /测试 K8s 集群/ })
    fireEvent.click(k8sCheckbox)
    fireEvent.click(screen.getByRole('combobox', { name: /测试 K8s 集群 权限档位/ }))
    fireEvent.click(screen.getByRole('option', { name: '允许自动执行' }))

    fireEvent.click(screen.getByRole('button', { name: '创建常驻职责' }))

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

  it('supports five-question autonomous duty mode configuration and 7-day historical dry-run preview', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    const onDryRunCases = vi.fn().mockResolvedValue({
      sinceHours: 168,
      scannedEvents: 120,
      matchedEvents: 18,
      casesCreated: 2,
      mergedOccurrences: 16,
      estimatedWakes: 3,
      humanInterrupts: 1,
      sampleCases: [
        {
          activeKey: 'script.run.failed:script:scr_1',
          title: '健康巡检脚本失败',
          occurrences: 14,
          estimatedWakes: 2,
          severity: 'error',
        },
      ],
    })

    render(
      <ResidentAgentModal
        scope="project"
        projectId="proj_1"
        projectName="AI Builder"
        siblingAgents={[]}
        machines={[sampleMachine]}
        onDryRunCases={onDryRunCases}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    )

    fireEvent.change(screen.getByLabelText(/名称/), { target: { value: '故障值班' } })

    // Enable autonomous duty mode
    fireEvent.click(screen.getByRole('switch', { name: /开启自动值班/ }))

    // Switch protocol to software-change/v1 (pure 4-char Chinese label)
    fireEvent.click(screen.getByRole('button', { name: '代码变更' }))
    expect(screen.getByLabelText('受保护测试路径')).toBeTruthy()
    expect(document.body.textContent).not.toContain('(L1)')
    expect(document.body.textContent).not.toContain('(software-change/v1)')

    // Enable independent review
    fireEvent.click(screen.getByRole('switch', { name: /启用独立审查/ }))
    fireEvent.change(screen.getByLabelText('运行边界与约束'), {
      target: { value: '单实例服务，所有输入由入口统一校验' },
    })

    // Trigger 7-day historical replay
    fireEvent.click(screen.getByRole('button', { name: '回放近 7 天事件' }))
    await waitFor(() => expect(onDryRunCases).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('健康巡检脚本失败')).toBeTruthy()
    expect(screen.getByText(/累计 14 次/)).toBeTruthy()

    // Submit form
    fireEvent.click(screen.getByRole('button', { name: '创建常驻职责' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      name: '故障值班',
      mode: {
        enabled: true,
        protocol: 'software-change/v1',
        acceptance: {
          operationalEnvelope: '单实例服务，所有输入由入口统一校验',
        },
      },
    })
  })

  it('probes discovered models/thinking options, browses directories, and offers rollover on runtime change', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    const onInspectCatalog = vi.fn().mockResolvedValue({
      kind: 'catalog',
      capabilities: { models: true, skills: false, commands: false, nativeSessions: false, nativeHistory: false, modelSelection: true },
      models: [
        {
          id: 'gpt-5-codex',
          name: 'GPT-5 Codex',
          configOptions: [
            {
              id: 'reasoning_effort',
              name: '思考强度',
              type: 'select',
              currentValue: 'medium',
              options: [
                { value: 'medium', name: '标准思考' },
                { value: 'high', name: '深度思考' },
              ],
            },
          ],
        },
      ],
    } satisfies InspectResult)
    const onProbeWorkspace = vi.fn().mockResolvedValue({
      roots: ['/srv'],
      currentCwd: '/srv',
      entries: [{ name: 'ai-builder', path: '/srv/ai-builder', isGitRepo: true, gitBranch: 'main' }],
    } satisfies WorkspaceProbeResponse)

    const editingAgent: ResidentAgent = {
      id: 'agt_existing',
      scope: 'project',
      projectId: 'proj_1',
      ownerId: 'user_1',
      name: '值班节点',
      roleKind: 'healer',
      enabled: true,
      sortOrder: 0,
      machineId: 'machine_1',
      harnessId: 'codex',
      cwd: '/srv/old',
      activeSessionId: 'sess_active_1',
      epoch: 2,
      createdAt: '2026-12-07T00:00:00Z',
      updatedAt: '2026-12-07T00:00:00Z',
    }

    render(
      <ResidentAgentModal
        scope="project"
        projectId="proj_1"
        editingAgent={editingAgent}
        siblingAgents={[editingAgent]}
        machines={[sampleMachine]}
        onInspectCatalog={onInspectCatalog}
        onProbeWorkspace={onProbeWorkspace}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />,
    )

    await waitFor(() => expect(onInspectCatalog).toHaveBeenCalled())

    // Pick discovered model & thinking effort
    fireEvent.click(screen.getByRole('combobox', { name: '优先模型' }))
    fireEvent.click(screen.getByRole('option', { name: 'GPT-5 Codex' }))
    fireEvent.click(screen.getByRole('combobox', { name: '思考强度' }))
    fireEvent.click(screen.getByRole('option', { name: '深度思考' }))

    // Browse directory & pick /srv/ai-builder -> triggers rollover prompt
    fireEvent.click(screen.getByRole('button', { name: '浏览目录' }))
    await waitFor(() => expect(screen.getByText('ai-builder')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '选择' }))

    // Rollover switch appears because cwd changed on active session
    const rolloverCheckbox = await screen.findByRole('checkbox', { name: '保存后立即换新上下文生效' })
    fireEvent.click(rolloverCheckbox)

    fireEvent.click(screen.getByRole('button', { name: '保存配置' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      cwd: '/srv/ai-builder',
      modelId: 'gpt-5-codex',
      configOptions: { reasoning_effort: 'high' },
    })
    expect(onSubmit.mock.calls[0][1]).toBe('agt_existing')
    expect(onSubmit.mock.calls[0][2]).toEqual({ rolloverAfterSave: true })
  })

  it('invokes unstable inline onInspectCatalog exactly once when parent re-renders on inspect, renders thinking options, and omits ? help icons', async () => {
    const inspectSpy = vi.fn().mockResolvedValue({
      kind: 'catalog',
      capabilities: { models: true, skills: false, commands: false, nativeSessions: false, nativeHistory: false, modelSelection: true },
      models: [
        {
          id: 'gpt-5-codex',
          name: 'GPT-5 Codex',
          isDefault: true,
          configOptions: [
            {
              id: 'reasoning_effort',
              name: '思考强度',
              type: 'select',
              currentValue: 'medium',
              options: [
                { value: 'medium', name: '标准思考' },
                { value: 'high', name: '深度思考' },
              ],
            },
          ],
        },
      ],
    } satisfies InspectResult)

    function StatefulHost() {
      const [renderTick, setRenderTick] = useState(0)
      return (
        <div data-tick={renderTick}>
          <ResidentAgentModal
            scope="project"
            projectId="proj_1"
            siblingAgents={[]}
            machines={[{ ...sampleMachine, harnesses: [...sampleMachine.harnesses] }]}
            defaultMachineId="machine_1"
            defaultHarnessId="codex"
            onInspectCatalog={(m, h, c, signal) => {
              setRenderTick((t) => t + 1)
              return inspectSpy(m, h, c, signal)
            }}
            onClose={vi.fn()}
            onSubmit={vi.fn().mockResolvedValue(undefined)}
          />
        </div>
      )
    }

    render(<StatefulHost />)

    // Thinking effort selector appears stably after single inspect
    expect(await screen.findByRole('combobox', { name: '思考强度' })).toBeTruthy()
    expect(inspectSpy).toHaveBeenCalledTimes(1)

    // Verify discovered model is selectable and no ? tooltip icons exist in ResidentAgentModal
    fireEvent.click(screen.getByRole('combobox', { name: '优先模型' }))
    expect(screen.getByRole('option', { name: 'GPT-5 Codex' })).toBeTruthy()
    expect(document.querySelector('.field-help-trigger')).toBeNull()
  })

  it('renders readable fallback labels for saved snapshot/verify scripts and fallback channel before lists load', () => {
    const editingAgent: ResidentAgent = {
      id: 'agt_saved_duty',
      scope: 'project',
      projectId: 'proj_1',
      ownerId: 'user_1',
      name: '值班职责',
      roleKind: 'healer',
      enabled: true,
      sortOrder: 0,
      epoch: 1,
      mode: {
        enabled: true,
        protocol: 'incident-recovery/v1',
        execution: {
          snapshotScriptId: 'scr_snap_1',
          fallbackChannelId: 'ch_feishu_ops',
        },
        acceptance: {
          verifyScriptId: 'scr_verify_1',
          autonomyLevel: 'L0',
        },
      },
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
    }

    render(
      <ResidentAgentModal
        scope="project"
        projectId="proj_1"
        editingAgent={editingAgent}
        siblingAgents={[editingAgent]}
        machines={[sampleMachine]}
        scripts={[]}
        channels={[]}
        onClose={vi.fn()}
        onSubmit={vi.fn().mockResolvedValue(undefined)}
      />,
    )

    const snapTrigger = screen.getByRole('combobox', { name: '前置现场快照脚本' })
    const chanTrigger = screen.getByRole('combobox', { name: '超时直通告警渠道' })
    const verifyTrigger = screen.getByRole('combobox', { name: '验收探测脚本' })
    expect(snapTrigger.textContent).toContain('已关联脚本')
    expect(chanTrigger.textContent).toContain('已关联通知渠道')
    expect(verifyTrigger.textContent).toContain('已关联脚本')
    expect(snapTrigger.textContent).not.toContain('scr_snap_1')
    expect(chanTrigger.textContent).not.toContain('ch_feishu_ops')
    expect(verifyTrigger.textContent).not.toContain('scr_verify_1')
  })
})

describe('CaseLedgerPanel & ProjectView duties', () => {
  const sampleProject: Project = {
    id: 'proj_1',
    name: 'AI Builder',
    ownerId: 'user_1',
    createdAt: '2026-12-07T00:00:00Z',
    updatedAt: '2026-12-07T00:00:00Z',
    myRole: 'owner',
  }

  const sampleCase: Case = {
    id: 'case_101',
    scope: 'project',
    projectId: 'proj_1',
    ownerId: 'user_1',
    agentId: 'agt_1',
    modeVersion: 1,
    protocol: 'software-change/v1',
    activeKey: 'fix:scroll',
    title: '修复切换标签页滚动跳动',
    summary: '已修复并补充回归单测',
    status: 'awaiting_accept',
    phase: 'deliver',
    severity: 'warning',
    occurrences: 4,
    firstSeenAt: '2026-12-10T10:00:00Z',
    lastSeenAt: '2026-12-10T10:30:00Z',
    originKind: 'session',
    originRef: 'sess_origin',
    candidateBranch: 'aib/case_101',
    latestReport: {
      outcome: 'candidate_ready',
      summary: '所有门禁测试通过，等待一键验收',
      blockingFindings: [
        { category: 'regression', claim: '窄屏工具栏溢出', reproduction: 'npx vitest run src/layout.test.tsx' },
      ],
      advisoryFindings: [
        { category: 'defensive_suggestion', claim: '建议给内部函数增加空指针兜底', effectiveStatus: 'advisory', downgradeReason: '未提供复现路径，已自动降级为参考建议' },
      ],
    },
    attemptSeq: 2,
    reviewRound: 1,
    reopenCount: 0,
    version: 5,
    createdAt: '2026-12-10T10:00:00Z',
    updatedAt: '2026-12-10T10:30:00Z',
  }

  it('displays active cases, blocking vs filtered advisory findings, and supports decide & takeover actions', async () => {
    const onLoadCaseDetail = vi.fn().mockResolvedValue({
      case: sampleCase,
      links: [],
      timeline: [
        { id: 'ev_1', sourceId: 'src', summary: '启动异构审查并通过门禁', payload: {}, hopCount: 0, circuitBroken: false, createdAt: '2026-12-10T10:25:00Z' },
      ],
    })
    const onDecideCase = vi.fn().mockImplementation(async (_id, input: { action: string }) => ({
      ...sampleCase,
      status: input.action === 'accept' ? 'closed' : 'ready',
      version: 6,
    }))
    const onTakeoverCase = vi.fn().mockResolvedValue({
      case: { ...sampleCase, status: 'waiting_human' },
      session: {
        id: 'sess_takeover_1',
        machineId: 'machine_1',
        harnessId: 'codex',
        cwd: '/srv',
        title: '接管：修复切换标签页滚动跳动',
        status: 'idle',
        capabilities: { prompt: true, interrupt: true, permissions: true, resume: true, steer: true },
        createdAt: '2026-12-10T10:35:00Z',
        updatedAt: '2026-12-10T10:35:00Z',
      },
    })
    const onOpenSession = vi.fn()

    render(
      <CaseLedgerPanel
        cases={[sampleCase]}
        onLoadCaseDetail={onLoadCaseDetail}
        onDecideCase={onDecideCase}
        onTakeoverCase={onTakeoverCase}
        onOpenSession={onOpenSession}
      />,
    )

    expect(screen.getByText('修复切换标签页滚动跳动')).toBeTruthy()
    expect(screen.getByText('累计 4 次')).toBeTruthy()
    expect(screen.getByText('待验收')).toBeTruthy()

    // Open detail modal
    fireEvent.click(screen.getByRole('listitem'))
    await waitFor(() => expect(onLoadCaseDetail).toHaveBeenCalledWith('case_101', expect.any(AbortSignal)))
    expect(screen.getByText('参考建议')).toBeTruthy()
    expect(screen.getByText('阻断问题')).toBeTruthy()
    expect(screen.getByText('不阻断')).toBeTruthy()
    expect(screen.getByText('建议给内部函数增加空指针兜底')).toBeTruthy()
    expect(screen.getByText('窄屏工具栏溢出')).toBeTruthy()

    // Test reject with note
    fireEvent.change(screen.getByLabelText('批注或补充说明'), { target: { value: '请顺手修复窄屏换行问题' } })
    fireEvent.click(screen.getByRole('button', { name: '打回修改' }))
    await waitFor(() =>
      expect(onDecideCase).toHaveBeenCalledWith('case_101', {
        action: 'reject',
        note: '请顺手修复窄屏换行问题',
        expectedVersion: 5,
      }),
    )

    // Test takeover opens the returned session
    fireEvent.click(screen.getByRole('button', { name: '人工接管' }))
    await waitFor(() => expect(onTakeoverCase).toHaveBeenCalledWith('case_101'))
    expect(onOpenSession).toHaveBeenCalledWith('sess_takeover_1')
  })

  it('shows single-slot duty bootstrap and renders project cases on overview tab', async () => {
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
        projectCases={[sampleCase]}
        onCreateResidentAgent={onCreateResidentAgent}
        onBootstrapResidentTeam={onBootstrapResidentTeam}
        onRolloverResidentAgent={onRolloverResidentAgent}
      />,
    )

    // Overview tab immediately surfaces active project cases
    expect(screen.getByText('后台事项')).toBeTruthy()
    expect(screen.getByText('修复切换标签页滚动跳动')).toBeTruthy()

    // Settings tab shows single-slot bootstrap button
    fireEvent.click(screen.getByRole('tab', { name: '执行与设备' }))
    const bootstrapBtn = screen.getByRole('button', { name: '一键开启故障值班' })
    fireEvent.click(bootstrapBtn)
    await waitFor(() => expect(onBootstrapResidentTeam).toHaveBeenCalledTimes(1))

    const team: ResidentAgent[] = [
      {
        id: 'agt_h',
        scope: 'project',
        projectId: 'proj_1',
        ownerId: 'user_1',
        name: DEFAULT_INCIDENT_DUTY_NAME,
        roleKind: 'healer',
        enabled: true,
        sortOrder: 0,
        epoch: 2,
        circuitBroken: true,
        waitingHumanCaseCount: 1,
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
        projectCases={[sampleCase]}
        onCreateResidentAgent={onCreateResidentAgent}
        onBootstrapResidentTeam={onBootstrapResidentTeam}
        onRolloverResidentAgent={onRolloverResidentAgent}
      />,
    )

    expect(screen.getByText(DEFAULT_INCIDENT_DUTY_NAME)).toBeTruthy()
    expect(screen.getByText('已熔断')).toBeTruthy()
    expect(screen.getByText('待确认')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: `为 ${DEFAULT_INCIDENT_DUTY_NAME} 换新上下文` }))
    expect(onRolloverResidentAgent).toHaveBeenCalledWith(team[0])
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
      name: DEFAULT_INCIDENT_DUTY_NAME,
      roleKind: 'healer',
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
    expect(screen.getByText(`已自动跟随主常驻节点「${DEFAULT_INCIDENT_DUTY_NAME}」活跃会话（第 3 代）`)).toBeTruthy()
  })
})

describe('bootstrapProjectResidentTeam single-slot incident duty preset', () => {
  it('creates one incident-recovery duty agent without legacy manual routeKey routes and is idempotent on retry', async () => {
    const storedAgents: ResidentAgent[] = []
    let seq = 0

    const mockApi = {
      listResidentAgents: vi.fn(async () => ({ agents: [...storedAgents] })),
      createResidentAgent: vi.fn(async (input: CreateResidentAgentInput) => {
        const agent: ResidentAgent = {
          id: `agt_${++seq}`,
          scope: input.scope,
          projectId: input.projectId,
          ownerId: 'user_1',
          name: input.name,
          description: input.description,
          roleKind: input.roleKind,
          instructions: input.instructions,
          enabled: input.enabled ?? true,
          sortOrder: input.sortOrder ?? 0,
          defaultWorktree: input.defaultWorktree,
          mode: input.mode ?? undefined,
          modeVersion: input.mode ? 1 : 0,
          epoch: 1,
          createdAt: '2026-12-07T00:00:00Z',
          updatedAt: '2026-12-07T00:00:00Z',
        }
        storedAgents.push(agent)
        return { agent }
      }),
    }

    const first = await bootstrapProjectResidentTeam(mockApi, { id: 'proj_1' })
    expect(first.createdAgents).toBe(1)
    expect(first.createdRoutes).toBe(0)
    expect(first.repairedRoutes).toBe(0)
    expect(storedAgents).toHaveLength(1)
    expect(storedAgents[0].name).toBe(DEFAULT_INCIDENT_DUTY_NAME)
    expect(storedAgents[0].mode).toMatchObject({
      enabled: true,
      protocol: 'incident-recovery/v1',
      intake: [
        {
          sourceKind: 'project_health',
          sourceRef: 'proj_1',
          severities: ['error', 'critical'],
        },
      ],
    })

    const second = await bootstrapProjectResidentTeam(mockApi, { id: 'proj_1' })
    expect(second.createdAgents).toBe(0)
    expect(storedAgents).toHaveLength(1)
  })
})
