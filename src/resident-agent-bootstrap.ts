import type { PlatformApi } from './api'
import type { MessageRoute, MessageRouteInput } from './message-contract'
import type { Project, ResidentAgent } from './types'

export type BootstrapStandardTeamResult = {
  agents: ResidentAgent[]
  createdAgents: number
  createdRoutes: number
  repairedRoutes: number
}

type StandardRouteSpec = {
  name: string
  sourceKind: 'resident_agent' | 'project_health'
  sourceRef: string
  routeKey?: string
  targetId: string
  input: MessageRouteInput
}

function hasValidStandardRouteBinding(
  route: MessageRoute,
  spec: Pick<StandardRouteSpec, 'sourceKind' | 'sourceRef' | 'routeKey' | 'targetId'>,
): boolean {
  const hasValidTarget = route.targets.some(
    (t) =>
      t.targetKind === 'resident_agent' &&
      t.targetId === spec.targetId &&
      t.enabled &&
      t.status !== 'paused_auth',
  )
  if (!hasValidTarget) return false
  return route.sources.some((s) => {
    if (s.sourceKind !== spec.sourceKind || s.sourceRef !== spec.sourceRef) return false
    if (spec.routeKey) {
      return s.filter?.fieldPath === 'routeKey' && s.filter.equalsValue === spec.routeKey
    }
    return true
  })
}

export async function bootstrapProjectResidentTeam(
  api: Pick<
    PlatformApi,
    'listResidentAgents' | 'createResidentAgent' | 'listMessageRoutes' | 'createMessageRoute' | 'updateMessageRoute'
  >,
  project: Pick<Project, 'id' | 'defaultMachineId' | 'defaultHarnessId' | 'defaultModelId'>,
  knownProjectAgents: readonly ResidentAgent[] = [],
): Promise<BootstrapStandardTeamResult> {
  const projectId = project.id
  const basePrefs = {
    ...(project.defaultMachineId ? { machineId: project.defaultMachineId } : {}),
    ...(project.defaultHarnessId ? { harnessId: project.defaultHarnessId } : {}),
    ...(project.defaultModelId ? { modelId: project.defaultModelId } : {}),
  }

  let existingAgents: ResidentAgent[] = [...knownProjectAgents]
  try {
    const listed = await api.listResidentAgents({ scope: 'project', projectId })
    existingAgents = listed.agents
  } catch {
    // Fallback to known local project agents if listing fails transiently.
  }

  let createdAgents = 0

  let routerAgent = existingAgents.find(
    (agent) => !agent.parentAgentId && (agent.roleKind === 'router' || agent.name === '项目总 Router'),
  )
  if (!routerAgent) {
    const routerRes = await api.createResidentAgent({
      scope: 'project',
      projectId,
      name: '项目总 Router',
      description: '负责理解入站事件与用户意图，并按模块分发至下属专家或排障节点',
      roleKind: 'router',
      instructions:
        '你是本项目的顶层路由分发节点。收到需求或告警后优先判断归属模块：可直接解答则直接回复；需要分发时使用 aib event route --key <dev|ops> 交给下属专家；需要动手改代码时使用 aib session start --worktree 启动隔离 Worker。',
      enabled: true,
      sortOrder: 0,
      ...basePrefs,
    })
    routerAgent = routerRes.agent
    existingAgents = [...existingAgents.filter((a) => a.id !== routerAgent!.id), routerAgent]
    createdAgents += 1
  }

  let devAgent = existingAgents.find(
    (agent) =>
      agent.id !== routerAgent!.id &&
      (agent.name === '研发专家' || (agent.roleKind === 'specialist' && agent.parentAgentId === routerAgent!.id)),
  )
  if (!devAgent) {
    const devRes = await api.createResidentAgent({
      scope: 'project',
      projectId,
      parentAgentId: routerAgent.id,
      name: '研发专家',
      description: '负责功能研发、代码评审与隔离 Worktree 委派实现',
      roleKind: 'specialist',
      instructions:
        '你是本项目的研发专家。处理需求与代码修改时优先在隔离 git worktree 中执行实现与测试验证，完成后清晰汇报结果。',
      enabled: true,
      sortOrder: 10,
      defaultWorktree: true,
      ...basePrefs,
    })
    devAgent = devRes.agent
    existingAgents = [...existingAgents.filter((a) => a.id !== devAgent!.id), devAgent]
    createdAgents += 1
  }

  let healerAgent = existingAgents.find(
    (agent) =>
      agent.id !== routerAgent!.id &&
      agent.id !== devAgent!.id &&
      (agent.name === '排障自愈专家' || (agent.roleKind === 'healer' && agent.parentAgentId === routerAgent!.id)),
  )
  if (!healerAgent) {
    const healerRes = await api.createResidentAgent({
      scope: 'project',
      projectId,
      parentAgentId: routerAgent.id,
      name: '排障自愈专家',
      description: '负责项目构建/脚本/会话异常诊断与受控自愈修复',
      roleKind: 'healer',
      instructions:
        '你是本项目的排障自愈专家。收到故障告警后先做只读日志与根因诊断；涉及代码修复时使用 aib session start --worktree 在隔离分支验证，高风险操作始终等待人工确认。',
      enabled: true,
      sortOrder: 20,
      defaultWorktree: true,
      ...basePrefs,
    })
    healerAgent = healerRes.agent
    existingAgents = [...existingAgents.filter((a) => a.id !== healerAgent!.id), healerAgent]
    createdAgents += 1
  }

  let existingRoutes: MessageRoute[] = []
  try {
    const routeRes = await api.listMessageRoutes({ scope: 'project', projectId })
    existingRoutes = routeRes.routes
  } catch {
    // Keep empty list on transient route listing failure.
  }

  const standardSpecs: StandardRouteSpec[] = [
    {
      name: '总路由分发 -> 研发专家',
      sourceKind: 'resident_agent',
      sourceRef: routerAgent.id,
      routeKey: 'dev',
      targetId: devAgent.id,
      input: {
        scope: 'project',
        projectId,
        name: '总路由分发 -> 研发专家',
        description: '将项目总 Router 发出的 routeKey=dev 路由事件自动分发至研发专家',
        deliveryClass: 'notification',
        enabled: true,
        policy: { consumeMode: 'any', delayExternalSeconds: 0, cooldownSeconds: 0, onTimeout: 'keep_waiting' },
        sources: [
          {
            sourceKind: 'resident_agent',
            sourceRef: routerAgent.id,
            emitterMode: 'stream',
            eventTypes: ['agent.route'],
            filter: { fieldPath: 'routeKey', equalsValue: 'dev' },
          },
        ],
        targets: [{ targetKind: 'resident_agent', targetId: devAgent.id, enabled: true }],
      },
    },
    {
      name: '总路由分发 -> 排障自愈专家',
      sourceKind: 'resident_agent',
      sourceRef: routerAgent.id,
      routeKey: 'ops',
      targetId: healerAgent.id,
      input: {
        scope: 'project',
        projectId,
        name: '总路由分发 -> 排障自愈专家',
        description: '将项目总 Router 发出的 routeKey=ops 路由事件自动分发至排障自愈专家',
        deliveryClass: 'notification',
        enabled: true,
        policy: { consumeMode: 'any', delayExternalSeconds: 0, cooldownSeconds: 0, onTimeout: 'keep_waiting' },
        sources: [
          {
            sourceKind: 'resident_agent',
            sourceRef: routerAgent.id,
            emitterMode: 'stream',
            eventTypes: ['agent.route'],
            filter: { fieldPath: 'routeKey', equalsValue: 'ops' },
          },
        ],
        targets: [{ targetKind: 'resident_agent', targetId: healerAgent.id, enabled: true }],
      },
    },
    {
      name: '项目故障自动自愈',
      sourceKind: 'project_health',
      sourceRef: projectId,
      targetId: healerAgent.id,
      input: {
        scope: 'project',
        projectId,
        name: '项目故障自动自愈',
        description: '捕获项目级 Error / Critical 故障事件，经 5 分钟防风暴冷却后唤醒排障自愈专家',
        deliveryClass: 'notification',
        enabled: true,
        policy: { consumeMode: 'any', delayExternalSeconds: 0, cooldownSeconds: 300, onTimeout: 'keep_waiting' },
        sources: [
          {
            sourceKind: 'project_health',
            sourceRef: projectId,
            emitterMode: 'lifecycle',
            severities: ['error', 'critical'],
          },
        ],
        targets: [{ targetKind: 'resident_agent', targetId: healerAgent.id, enabled: true }],
      },
    },
  ]

  let createdRoutes = 0
  let repairedRoutes = 0

  for (const spec of standardSpecs) {
    if (existingRoutes.some((route) => hasValidStandardRouteBinding(route, spec))) {
      continue
    }
    // If a route with the same standard name exists but points to a stale/deleted slot or paused target, repair it in place.
    const staleByName = existingRoutes.find((route) => route.name === spec.name)
    if (staleByName && typeof api.updateMessageRoute === 'function') {
      const updated = await api.updateMessageRoute(staleByName.id, {
        ...spec.input,
        expectedVersion: staleByName.version,
      })
      existingRoutes = existingRoutes.map((r) => (r.id === updated.route.id ? updated.route : r))
      repairedRoutes += 1
    } else {
      const created = await api.createMessageRoute(spec.input)
      existingRoutes = [...existingRoutes, created.route]
      createdRoutes += 1
    }
  }

  return {
    agents: existingAgents,
    createdAgents,
    createdRoutes,
    repairedRoutes,
  }
}
