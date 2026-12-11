import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PlatformApi } from './api'
import { CaseHandoffModal, sessionNeedsCaseRefresh } from './case-handoff-modal'
import { Conversation } from './conversation'
import type { MessageRoute } from './message-contract'
import { deliveryTargetKindLabels, parseEventDelivery, parseEventTrace } from './message-contract'
import { MessagesRoutesView } from './messages-routes-view'
import { MessagesTraceDrawer } from './messages-trace-drawer'
import { ToastProvider } from './toast'
import type { Case, Machine, Project, ResidentAgent, Session, SessionEvent } from './types'
import { WorkspaceRail } from './workspace-rail'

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
  id: 'm1',
  ownerId: 'u1',
  name: '构建机 A',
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
  lastSeen: '2026-12-10T10:00:00Z',
  online: true,
  revoked: false,
}

const sampleProject: Project = {
  id: 'proj_1',
  name: '核心平台',
  ownerId: 'u1',
  createdAt: '2026-12-10T00:00:00Z',
  updatedAt: '2026-12-10T00:00:00Z',
  myRole: 'owner',
}

describe('WorkspaceRail duty alert badges & case attempt filtering', () => {
  it('shows 已熔断 and 待确认 tags on resident agents and hides disposable case attempt sessions unless selected', () => {
    const brokenAgent: ResidentAgent = {
      id: 'agt_broken',
      scope: 'project',
      projectId: 'proj_1',
      ownerId: 'u1',
      name: '故障值班',
      roleKind: 'healer',
      enabled: true,
      sortOrder: 0,
      epoch: 1,
      circuitBroken: true,
      waitingHumanCaseCount: 2,
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
    }
    const normalSession: Session = {
      id: 'sess_normal',
      projectId: 'proj_1',
      machineId: 'm1',
      harnessId: 'codex',
      cwd: '/srv/app',
      title: '日常需求对话',
      status: 'idle',
      capabilities: { prompt: true, interrupt: true, permissions: true, resume: true, steer: true },
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T01:00:00Z',
    }
    const attemptSession: Session = {
      id: 'sess_attempt_1',
      projectId: 'proj_1',
      machineId: 'm1',
      harnessId: 'codex',
      cwd: '/srv/app',
      title: '自动调查员 Attempt #1',
      status: 'running',
      caseId: 'case_1',
      caseAttempt: 1,
      caseRole: 'worker',
      capabilities: { prompt: true, interrupt: true, permissions: true, resume: true, steer: true },
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T01:05:00Z',
    }

    const mockRailApi = { hasLegacyCredential: false, origin: 'https://controller.example' } as unknown as PlatformApi
    const view = render(
      <WorkspaceRail
        api={mockRailApi}
        machines={[sampleMachine]}
        projects={[sampleProject]}
        sessions={[normalSession, attemptSession]}
        residentAgents={[brokenAgent]}
        selected={{ kind: 'project', projectId: 'proj_1' }}
        collapsed={false}
        onOpen={vi.fn()}
        onNewProject={vi.fn()}
        onAcceptInvite={vi.fn()}
        onConnect={vi.fn()}
        onLogout={vi.fn()}
        user={{ id: 'u1', email: 'u1@example.test', name: 'Alex' }}
      />,
    )

    expect(screen.getByText('已熔断')).toBeTruthy()
    expect(screen.getByText('待确认')).toBeTruthy()
    expect(screen.getByText('日常需求对话')).toBeTruthy()
    expect(screen.queryByText('自动调查员 Attempt #1')).toBeNull()

    // When user explicitly selects the attempt session, it stays visible
    view.rerender(
      <WorkspaceRail
        api={mockRailApi}
        machines={[sampleMachine]}
        projects={[sampleProject]}
        sessions={[normalSession, attemptSession]}
        residentAgents={[brokenAgent]}
        selected={{ kind: 'session', sessionId: 'sess_attempt_1' }}
        collapsed={false}
        onOpen={vi.fn()}
        onNewProject={vi.fn()}
        onAcceptInvite={vi.fn()}
        onConnect={vi.fn()}
        onLogout={vi.fn()}
        user={{ id: 'u1', email: 'u1@example.test', name: 'Alex' }}
      />,
    )
    expect(screen.getByText('自动调查员 Attempt #1')).toBeTruthy()
  })
})

describe('Conversation handoff to background case & inline tracking card', () => {
  const sampleSession: Session = {
    id: 'sess_conv_1',
    projectId: 'proj_1',
    machineId: 'm1',
    harnessId: 'codex',
    cwd: '/srv/app',
    title: '重构支付对账模块',
    status: 'idle',
    capabilities: { prompt: true, interrupt: true, permissions: true, resume: true, steer: true },
    createdAt: '2026-12-10T09:00:00Z',
    updatedAt: '2026-12-10T09:10:00Z',
  }

  it('submits CaseHandoffModal with natural Chinese options and no raw enum parens', async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      id: 'case_99',
      scope: 'project',
      projectId: 'proj_1',
      ownerId: 'u1',
      modeVersion: 0,
      protocol: 'software-change/v1',
      activeKey: 'handoff:99',
      title: '重构支付对账模块',
      status: 'ready',
      phase: 'implement',
      occurrences: 1,
      firstSeenAt: '2026-12-10T09:10:00Z',
      lastSeenAt: '2026-12-10T09:10:00Z',
      originKind: 'session',
      originRef: 'sess_conv_1',
      attemptSeq: 0,
      reviewRound: 0,
      reopenCount: 0,
      version: 1,
      createdAt: '2026-12-10T09:10:00Z',
      updatedAt: '2026-12-10T09:10:00Z',
    } satisfies Case)
    const onClose = vi.fn()

    render(
      <CaseHandoffModal
        session={sampleSession}
        upToSequence={8}
        initialObjective="补齐对账单测并通过类型检查"
        onSubmit={onSubmit}
        onClose={onClose}
      />,
    )

    expect(document.body.textContent).not.toContain('(L1)')
    expect(document.body.textContent).not.toContain('(software-change/v1)')

    fireEvent.change(screen.getByLabelText('门禁校验命令（可选）'), {
      target: { value: 'npm run typecheck && npm run test:run' },
    })
    fireEvent.click(screen.getByRole('button', { name: '确认转后台处理' }))

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit).toHaveBeenCalledWith({
      sessionId: 'sess_conv_1',
      upToSequence: 8,
      protocol: 'software-change/v1',
      title: '重构支付对账模块',
      objective: '补齐对账单测并通过类型检查',
      gateCommand: 'npm run typecheck && npm run test:run',
      autonomyLevel: 'L1',
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('renders inline case_handoff card with live status and quick actions in Conversation', async () => {
    const onHandoffCase = vi.fn()
    const onInspectCase = vi.fn()
    const onTakeoverCase = vi.fn().mockResolvedValue(undefined)

    const liveCase: Case = {
      id: 'case_99',
      scope: 'project',
      projectId: 'proj_1',
      ownerId: 'u1',
      modeVersion: 0,
      protocol: 'software-change/v1',
      activeKey: 'handoff:99',
      title: '重构支付对账模块',
      summary: '已完成代码改动，正在运行门禁测试',
      status: 'verifying',
      phase: 'gates',
      occurrences: 1,
      firstSeenAt: '2026-12-10T09:10:00Z',
      lastSeenAt: '2026-12-10T09:12:00Z',
      originKind: 'session',
      originRef: 'sess_conv_1',
      attemptSeq: 1,
      reviewRound: 0,
      reopenCount: 0,
      version: 2,
      createdAt: '2026-12-10T09:10:00Z',
      updatedAt: '2026-12-10T09:12:00Z',
    }

    const events: SessionEvent[] = [
      {
        eventId: 'ev_1',
        sessionId: 'sess_conv_1',
        sequence: 1,
        type: 'assistant_message',
        text: '我可以帮你把这个重构任务放到后台继续完成。',
        createdAt: '2026-12-10T09:05:00Z',
      },
      {
        eventId: 'ev_2',
        sessionId: 'sess_conv_1',
        sequence: 2,
        type: 'notice',
        text: '已转为后台事项处理',
        data: {
          kind: 'case_handoff',
          caseId: 'case_99',
          title: '重构支付对账模块',
          status: 'ready',
          phase: 'implement',
        },
        createdAt: '2026-12-10T09:10:00Z',
      },
    ]

    render(
      <ToastProvider>
        <Conversation
          session={sampleSession}
          machine={sampleMachine}
          events={events}
          historyReady={true}
          eventError={null}
          busy={false}
          draft=""
          onDraftChange={vi.fn()}
          onAction={vi.fn().mockResolvedValue(true)}
          onMachine={vi.fn()}
          onHandoffCase={onHandoffCase}
          sessionCases={[liveCase]}
          onInspectCase={onInspectCase}
          onTakeoverCase={onTakeoverCase}
        />
      </ToastProvider>,
    )

    // Header and message-level "转后台处理" actions exist
    const handoffButtons = screen.getAllByRole('button', { name: '转后台处理' })
    expect(handoffButtons.length).toBeGreaterThanOrEqual(2)
    fireEvent.click(handoffButtons[0])
    expect(onHandoffCase).toHaveBeenCalled()

    // Inline card reflects live Case status/phase ("验证中" / "门禁校验")
    expect(screen.getByText('验证中')).toBeTruthy()
    expect(screen.getByText('门禁校验')).toBeTruthy()
    expect(screen.getByText('已完成代码改动，正在运行门禁测试')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '查看事项' }))
    expect(onInspectCase).toHaveBeenCalledWith('case_99', liveCase)

    fireEvent.click(screen.getByRole('button', { name: '人工接管' }))
    await waitFor(() => expect(onTakeoverCase).toHaveBeenCalledWith('case_99'))
  })
})

describe('MessagesRoutesView managed read-only route badge & guard', () => {
  it('shows 职责自动托管 badge and disables edit/delete actions on managed routes', () => {
    const managedRoute: MessageRoute = {
      id: 'rt_managed_1',
      scope: 'project',
      projectId: 'proj_1',
      ownerId: 'u1',
      name: '自动值班 · 项目故障第一时间诊断',
      description: '自动托管生成',
      deliveryClass: 'notification',
      enabled: true,
      policy: { cooldownSeconds: 0 },
      version: 1,
      managedByAgentId: 'agt_1',
      managedModeVersion: 1,
      sources: [],
      targets: [],
      createdAt: '2026-12-10T09:00:00Z',
      updatedAt: '2026-12-10T09:00:00Z',
    }
    const ownerAgent: ResidentAgent = {
      id: 'agt_1',
      scope: 'project',
      projectId: 'proj_1',
      ownerId: 'u1',
      name: '项目故障第一时间诊断',
      roleKind: 'healer',
      enabled: true,
      sortOrder: 0,
      epoch: 1,
      createdAt: '2026-12-10T09:00:00Z',
      updatedAt: '2026-12-10T09:00:00Z',
    }
    const mockApi = {
      currentUser: { id: 'u1', email: 'u1@example.test', name: 'Alex' },
      updateMessageRoute: vi.fn(),
      deleteMessageRoute: vi.fn(),
      createMessageRoute: vi.fn(),
    } as unknown as PlatformApi

    // 1. Overview list view shows badge
    const view = render(
      <ToastProvider>
        <MessagesRoutesView
          api={mockApi}
          routes={[managedRoute]}
          sources={[]}
          channels={[]}
          scripts={[]}
          projects={[sampleProject]}
          sessions={[]}
          tables={[]}
          machines={[sampleMachine]}
          residentAgents={[ownerAgent]}
          devices={[]}
          loading={false}
          loadError={null}
          onRefresh={vi.fn()}
          onSelectRoute={vi.fn()}
          onSelectSource={vi.fn()}
          onSelectChannel={vi.fn()}
          onRoutesMutated={vi.fn()}
        />
      </ToastProvider>,
    )

    expect(screen.getByText('职责自动托管')).toBeTruthy()

    // 2. Detail view disables switch, save, and delete buttons
    view.rerender(
      <ToastProvider>
        <MessagesRoutesView
          api={mockApi}
          routeId="rt_managed_1"
          routes={[managedRoute]}
          sources={[]}
          channels={[]}
          scripts={[]}
          projects={[sampleProject]}
          sessions={[]}
          tables={[]}
          machines={[sampleMachine]}
          residentAgents={[ownerAgent]}
          devices={[]}
          loading={false}
          loadError={null}
          onRefresh={vi.fn()}
          onSelectRoute={vi.fn()}
          onSelectSource={vi.fn()}
          onSelectChannel={vi.fn()}
          onRoutesMutated={vi.fn()}
        />
      </ToastProvider>,
    )

    expect(screen.getAllByText('职责自动托管').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/自动托管路由为只读/)).toBeTruthy()
    expect((screen.getByRole('button', { name: '保存路由' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: /删除路由/ }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('Event trace case delivery parsing & session inline case auto-refresh predicate', () => {
  it('parses event deliveries and event traces with targetKind="case" and renders in MessagesTraceDrawer', async () => {
    const rawDelivery = {
      id: 'del_case_1',
      eventId: 'ev_feishu_1',
      subscriptionId: '',
      targetKind: 'case',
      targetId: 'case_99',
      targetName: '重构支付对账模块',
      status: 'succeeded',
      attempts: 1,
      createdAt: '2026-12-10T10:00:00Z',
    }
    const parsedDelivery = parseEventDelivery(rawDelivery)
    expect(parsedDelivery.targetKind).toBe('case')
    expect(parsedDelivery.targetId).toBe('case_99')
    expect(deliveryTargetKindLabels.case).toBe('事项')

    const trace = parseEventTrace({
      rootEventId: 'ev_feishu_1',
      events: [
        {
          id: 'ev_feishu_1',
          sourceId: 'src_feishu',
          summary: '飞书回复补充线索',
          payload: {},
          hopCount: 0,
          circuitBroken: false,
          createdAt: '2026-12-10T10:00:00Z',
        },
      ],
      deliveries: [rawDelivery],
      interactions: [],
      sends: [],
    })
    expect(trace.deliveries).toHaveLength(1)
    expect(trace.deliveries[0].targetKind).toBe('case')

    const mockApi = {
      getMessageEventTrace: vi.fn().mockResolvedValue(trace),
    } as unknown as PlatformApi

    render(
      <MessagesTraceDrawer
        api={mockApi}
        eventId="ev_feishu_1"
        eventSummary="飞书回复补充线索"
        onClose={vi.fn()}
      />,
    )

    expect(await screen.findByText('重构支付对账模块')).toBeTruthy()
    expect(screen.getByText('事项')).toBeTruthy()
  })

  it('requests refresh while any linked case is non-closed or newly handed off, and stops once all are closed', () => {
    const handoffEvent: SessionEvent = {
      eventId: 'ev_h1',
      sessionId: 'sess_1',
      sequence: 5,
      type: 'notice',
      text: '已转为后台事项',
      data: { kind: 'case_handoff', caseId: 'case_1', title: '任务 1', status: 'ready', phase: 'implement' },
      createdAt: '2026-12-10T10:00:00Z',
    }
    const baseCase: Case = {
      id: 'case_1',
      scope: 'project',
      projectId: 'proj_1',
      ownerId: 'u1',
      modeVersion: 0,
      protocol: 'software-change/v1',
      activeKey: 'k1',
      title: '任务 1',
      status: 'running',
      phase: 'implement',
      occurrences: 1,
      firstSeenAt: '2026-12-10T10:00:00Z',
      lastSeenAt: '2026-12-10T10:00:00Z',
      originKind: 'session',
      originRef: 'sess_1',
      attemptSeq: 1,
      reviewRound: 0,
      reopenCount: 0,
      version: 1,
      createdAt: '2026-12-10T10:00:00Z',
      updatedAt: '2026-12-10T10:00:00Z',
    }

    // No handoff event and no cases -> no refresh
    expect(sessionNeedsCaseRefresh([], undefined)).toBe(false)
    expect(sessionNeedsCaseRefresh([], [])).toBe(false)

    // Handoff notice present before initial load -> needs refresh
    expect(sessionNeedsCaseRefresh([handoffEvent], undefined)).toBe(true)

    // Active / waiting cases -> keeps refreshing
    expect(sessionNeedsCaseRefresh([handoffEvent], [{ ...baseCase, status: 'running' }])).toBe(true)
    expect(sessionNeedsCaseRefresh([handoffEvent], [{ ...baseCase, status: 'awaiting_accept' }])).toBe(true)
    expect(sessionNeedsCaseRefresh([handoffEvent], [{ ...baseCase, status: 'waiting_human' }])).toBe(true)

    // Once all linked cases are closed -> stops refreshing
    expect(sessionNeedsCaseRefresh([handoffEvent], [{ ...baseCase, status: 'closed' }])).toBe(false)

    // If a second handoff notice arrives after first closed -> resumes refresh
    const secondEvent: SessionEvent = {
      ...handoffEvent,
      eventId: 'ev_h2',
      sequence: 9,
      data: { kind: 'case_handoff', caseId: 'case_2', title: '任务 2', status: 'ready', phase: 'implement' },
    }
    expect(sessionNeedsCaseRefresh([handoffEvent, secondEvent], [{ ...baseCase, status: 'closed' }])).toBe(true)
  })
})
