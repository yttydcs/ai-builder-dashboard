import type { PlatformApi } from './api'
import type { DutyMode, Project, ResidentAgent } from './types'

export type BootstrapStandardTeamResult = {
  agents: ResidentAgent[]
  createdAgents: number
  createdRoutes: number
  repairedRoutes: number
}

export const DEFAULT_INCIDENT_DUTY_NAME = '项目故障诊断'

export function buildProjectIncidentDutyMode(projectId: string): DutyMode {
  return {
    enabled: true,
    protocol: 'incident-recovery/v1',
    objective: '收到项目故障或严重告警后采集现场快照，完成只读根因定位并输出处置建议',
    intake: [
      {
        sourceKind: 'project_health',
        sourceRef: projectId,
        severities: ['error', 'critical'],
      },
    ],
    identity: {
      activeKeyTemplate: '{eventType}:{subjectKind}:{subjectId}',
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
      autonomyLevel: 'L0',
      observeSeconds: 0,
    },
  }
}

export async function bootstrapProjectResidentTeam(
  api: Pick<PlatformApi, 'listResidentAgents' | 'createResidentAgent'>,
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

  const existingIncidentDuty = existingAgents.find(
    (agent) =>
      agent.name === DEFAULT_INCIDENT_DUTY_NAME ||
      agent.mode?.protocol === 'incident-recovery/v1',
  )

  if (!existingIncidentDuty) {
    const created = await api.createResidentAgent({
      scope: 'project',
      projectId,
      name: DEFAULT_INCIDENT_DUTY_NAME,
      description: '自动归并项目故障与严重告警，采集现场证据并输出只读根因定位',
      roleKind: 'healer',
      instructions:
        '负责本项目故障诊断。收到异常事项后优先查看现场快照与只读日志，输出根因分析与最小修复建议；涉及代码或线上变更时交由人工确认。',
      enabled: true,
      sortOrder: 0,
      defaultWorktree: true,
      mode: buildProjectIncidentDutyMode(projectId),
      ...basePrefs,
    })
    existingAgents = [...existingAgents.filter((a) => a.id !== created.agent.id), created.agent]
    createdAgents += 1
  }

  return {
    agents: existingAgents,
    createdAgents,
    createdRoutes: 0,
    repairedRoutes: 0,
  }
}
