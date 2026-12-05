import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { isDirectoryWithinRoots, selectCapableMachine, summarizeDirectoryLabel } from './composer-helpers'
import { NewConversationPage } from './new-conversation'
import type { InspectResult, Machine, Project, ProjectDetail } from './types'

const capabilities = { prompt: true, interrupt: true, permissions: true, resume: true, steer: false, inspect: true }
const ownedMachine: Machine = {
  id: 'm-1',
  ownerId: 'u-1',
  name: '开发电脑',
  os: 'windows',
  arch: 'amd64',
  version: '1',
  instanceId: 'i-1',
  capacity: 2,
  roots: ['C:\\Projects'],
  harnesses: [
    { id: 'codex', name: 'Codex', protocol: 'codex-app-server', available: true, capabilities },
    { id: 'pi', name: 'Pi', protocol: 'pi-rpc', available: true, capabilities },
  ],
  lastSeen: '2026-11-28T00:00:00Z',
  online: true,
  revoked: false,
}
const project: Project = {
  id: 'p-1',
  name: '共享项目',
  ownerId: 'u-1',
  createdAt: '2026-11-28T00:00:00Z',
  updatedAt: '2026-11-28T00:00:00Z',
  myRole: 'editor',
}
const viewerProject: Project = { ...project, id: 'p-viewer', name: '只读项目', myRole: 'viewer' }
const details: Record<string, ProjectDetail> = {
  'p-1': {
    project,
    members: [],
    locations: [
      { id: 'loc-1', projectId: 'p-1', machineId: 'm-1', cwd: 'C:\\Projects\\repo-a', name: '仓库 A', createdAt: '2026-11-28T00:00:00Z' },
      { id: 'loc-2', projectId: 'p-1', machineId: 'm-1', cwd: 'C:\\Projects\\repo-b', name: '仓库 B', createdAt: '2026-11-28T00:00:00Z' },
    ],
  },
  'p-viewer': {
    project: viewerProject,
    members: [],
    locations: [{ id: 'loc-v', projectId: 'p-viewer', machineId: 'm-1', cwd: 'C:\\Projects\\repo-v', createdAt: '2026-11-28T00:00:00Z' }],
  },
}

const inspectCatalog: InspectResult = {
  kind: 'catalog',
  capabilities: { models: true, skills: true, commands: false, nativeSessions: true, nativeHistory: true, modelSelection: true },
  models: [{ id: 'gpt-5-codex', name: 'GPT-5 Codex', isDefault: true }, { id: 'o4-mini', name: 'o4-mini' }],
  tokens: [{ id: 's-1', kind: 'skill', prefix: '$', name: 'lint', insertText: '$lint' }],
}

describe('NewConversationPage', () => {
  it('requires explicit model review after an unknown native configuration without auto-sending the retained draft', () => {
    const start = vi.fn()
    render(<NewConversationPage machines={[ownedMachine]} sessions={[]} projects={[]} projectDetails={{}} currentUserId="u-1" draft="保留的消息" onDraftChange={vi.fn()} requireModelReview initialMachineId="m-1" onLoadProject={vi.fn()} inspectCache={{}} onEnsureCatalog={vi.fn()} onStart={start} onCreateProject={vi.fn()} onOpenMachines={vi.fn()} onOpenProject={vi.fn()} onOpenHarnesses={vi.fn()} />)
    expect((screen.getByRole('button', { name: '开始对话' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '使用默认配置' }))
    expect((screen.getByRole('button', { name: '开始对话' }) as HTMLButtonElement).disabled).toBe(false)
    expect((screen.getByLabelText('新对话消息') as HTMLTextAreaElement).value).toBe('保留的消息')
    expect(start).not.toHaveBeenCalled()
  })
  it('keeps Windows and Linux descendants within declared roots without treating siblings or traversal as bindings', () => {
    expect(isDirectoryWithinRoots('c:\\Projects\\repo', ['C:\\Projects'], 'windows')).toBe(true)
    expect(isDirectoryWithinRoots('/work/repo', ['/work'], 'linux')).toBe(true)
    expect(isDirectoryWithinRoots('/work-other', ['/work'], 'linux')).toBe(false)
    expect(isDirectoryWithinRoots('/work/../private', ['/work'], 'linux')).toBe(false)
    expect(isDirectoryWithinRoots('C:\\Projects-other', ['C:\\Projects'], 'windows')).toBe(false)
  })

  it.each(['directory', 'harness'] as const)('requires explicit reselection when a recovered %s no longer exists', (kind) => {
    const onStart = vi.fn(), onEnsureCatalog = vi.fn()
    render(<NewConversationPage machines={[ownedMachine]} sessions={[]} projects={[project]} projectDetails={details} currentUserId="u-1" draft="保留原上下文" onDraftChange={vi.fn()} initialProjectId="p-1" initialMachineId="m-1" initialHarnessId={kind === 'harness' ? 'removed-harness' : 'codex'} initialCwd={kind === 'directory' ? 'C:\\Removed' : 'C:\\Projects\\repo-a'} onLoadProject={vi.fn()} inspectCache={{}} onEnsureCatalog={onEnsureCatalog} onStart={onStart} onCreateProject={vi.fn()} onOpenMachines={vi.fn()} onOpenProject={vi.fn()} onOpenHarnesses={vi.fn()} />)
    const button = screen.getByRole('button', { name: '开始对话' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(onStart).not.toHaveBeenCalled()
    expect(onEnsureCatalog).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain(kind === 'directory' ? '所选工作目录已不在当前允许范围内' : '所选 Harness 已不可用')
  })

  it('requires confirmation or explicit default choice for a remembered model before cold ACP negotiation', () => {
    const onStart = vi.fn()
    render(<NewConversationPage machines={[ownedMachine]} sessions={[]} projects={[]} projectDetails={{}} currentUserId="u-1" draft="保留模型" onDraftChange={vi.fn()} initialMachineId="m-1" initialModelId="remembered-model" onLoadProject={vi.fn()} inspectCache={{}} onEnsureCatalog={vi.fn()} onStart={onStart} onCreateProject={vi.fn()} onOpenMachines={vi.fn()} onOpenProject={vi.fn()} onOpenHarnesses={vi.fn()} />)
    expect((screen.getByRole('button', { name: '开始对话' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('alert').textContent).toContain('remembered-model')
    fireEvent.click(screen.getByRole('button', { name: '使用默认模型' }))
    expect((screen.getByRole('button', { name: '开始对话' }) as HTMLButtonElement).disabled).toBe(false)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('does not silently fall back from an explicitly requested shared machine to an owned personal machine', () => {
    const onStart = vi.fn()
    render(<NewConversationPage machines={[ownedMachine, { ...ownedMachine, id: 'shared', ownerId: 'other-owner' }]} sessions={[]} projects={[]} projectDetails={{}} currentUserId="u-1" draft="在共享电脑执行" onDraftChange={vi.fn()} initialMachineId="shared" onLoadProject={vi.fn()} inspectCache={{}} onEnsureCatalog={vi.fn()} onStart={onStart} onCreateProject={vi.fn()} onOpenMachines={vi.fn()} onOpenProject={vi.fn()} onOpenHarnesses={vi.fn()} />)
    expect(screen.getByText('当前范围无法使用所选机器。请选择对应项目或其他机器。')).toBeTruthy()
    const start = screen.getByRole('button', { name: '开始对话' }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    fireEvent.click(start)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('restores a negotiated model from a recovered draft without starting automatically', () => {
    const onStart = vi.fn()
    const props = {
      machines: [ownedMachine], sessions: [], projects: [], projectDetails: {}, currentUserId: 'u-1',
      draft: '恢复的草稿', onDraftChange: vi.fn(), initialMachineId: 'm-1', initialHarnessId: 'codex',
      initialCwd: 'C:\\Projects', initialModelId: 'o4-mini', onLoadProject: vi.fn(), onEnsureCatalog: vi.fn(),
      onStart, onCreateProject: vi.fn(), onOpenMachines: vi.fn(), onOpenProject: vi.fn(), onOpenHarnesses: vi.fn(),
    }
    const view = render(<NewConversationPage {...props} inspectCache={{ 'm-1::codex::C:\\Projects::': { result: inspectCatalog, loading: false } }} />)
    expect(screen.getByRole('button', { name: /^模型/ }).textContent).toContain('o4-mini')
    expect(onStart).not.toHaveBeenCalled()
    view.rerender(<NewConversationPage {...props} inspectCache={{ 'm-1::codex::C:\\Projects::': { result: { ...inspectCatalog, models: [] }, loading: false } }} />)
    expect((screen.getByRole('button', { name: '开始对话' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '使用默认模型' }))
    expect((screen.getByRole('button', { name: '开始对话' }) as HTMLButtonElement).disabled).toBe(false)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('inserts editable quick-start prompts without auto-sending or claiming built-in mail integration', () => {
    const onStart = vi.fn().mockResolvedValue(true)
    function Harness() {
      const [draft, setDraft] = useState('')
      return (
        <NewConversationPage
          machines={[ownedMachine]}
          sessions={[]}
          projects={[project]}
          projectDetails={details}
          currentUserId="u-1"
          draft={draft}
          onDraftChange={setDraft}
          onLoadProject={vi.fn()}
          inspectCache={{}}
          onEnsureCatalog={vi.fn()}
          onStart={onStart}
          onCreateProject={vi.fn()}
          onOpenMachines={vi.fn()}
          onOpenProject={vi.fn()}
          onOpenHarnesses={vi.fn()}
        />
      )
    }

    const view = render(<Harness />)
    expect(summarizeDirectoryLabel('C:\\Projects\\my-app\\')).toBe('my-app')
    expect(summarizeDirectoryLabel('/srv/repo/')).toBe('repo')
    expect(summarizeDirectoryLabel('C:\\')).toBe('C:\\')
    expect(summarizeDirectoryLabel('/srv/repo', '主仓库')).toBe('主仓库')

    expect(view.container.querySelector('.new-chat-context-meta')).toBeNull()
    const scopeTrigger = screen.getByRole('button', { name: '对话范围 个人对话' })
    const machineTrigger = screen.getByRole('button', { name: '执行机器 开发电脑' })
    const dirTrigger = screen.getByRole('button', { name: '工作目录 Projects' })
    const harnessTrigger = screen.getByRole('button', { name: 'Harness Codex CLI' })
    expect(scopeTrigger).toBeTruthy()
    expect(harnessTrigger).toBeTruthy()
    expect(scopeTrigger.getAttribute('title')).toBeNull()
    expect(scopeTrigger.getAttribute('data-tooltip')).toBe('对话范围：个人对话')
    expect(machineTrigger.getAttribute('data-tooltip')).toBe('执行机器：开发电脑')
    expect(harnessTrigger.getAttribute('data-tooltip')).toBe('Harness：Codex CLI')
    expect(scopeTrigger.closest('[data-compact-tier]')?.getAttribute('data-compact-tier')).toBe('secondary')
    expect(machineTrigger.closest('[data-compact-tier]')?.getAttribute('data-compact-tier')).toBe('secondary')
    expect(dirTrigger.closest('[data-compact-tier]')?.getAttribute('data-compact-tier')).toBe('secondary')
    expect(harnessTrigger.closest('[data-compact-tier]')?.getAttribute('data-compact-tier')).toBe('primary')
    expect(machineTrigger.textContent).not.toContain('在线')
    expect(machineTrigger.querySelector('[aria-label="在线"]')).toBeTruthy()
    expect(machineTrigger.querySelector('.composer-machine-icon svg')).toBeTruthy()
    expect(dirTrigger.getAttribute('data-tooltip')).toBe('C:\\Projects')

    fireEvent.click(harnessTrigger)
    const cliOption = screen.getByRole('option', { name: /^Codex CLI/ })
    expect(cliOption.textContent).not.toContain('codex-app-server')
    expect(screen.getByRole('option', { name: /^Pi CLI/ })).toBeTruthy()
    fireEvent.click(cliOption)
    expect(harnessTrigger.textContent).toContain('Codex CLI')

    fireEvent.click(dirTrigger)
    expect(document.querySelector('.choice-picker-header')?.textContent).toBe('工作目录')
    expect(screen.getByRole('option', { name: /Projects/ }).textContent).toContain('C:\\Projects')

    fireEvent.click(screen.getByRole('button', { name: '代码审查' }))
    const textarea = screen.getByLabelText('新对话消息') as HTMLTextAreaElement
    expect(textarea.value).toBe('检查最近的代码改动，指出潜在 bug、边界条件遗漏与改进建议')
    expect(textarea.value).not.toContain('未读邮件')
    expect(document.activeElement).toBe(textarea)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('preserves draft text across project/machine/harness changes, reveals multiple bound directories, and starts cleanly', async () => {
    const onStart = vi.fn().mockResolvedValue(true)
    const cacheKey = 'm-1::codex::C:\\Projects\\repo-a::p-1'
    function Harness() {
      const [draft, setDraft] = useState('检查边界条件')
      return (
        <NewConversationPage
          machines={[ownedMachine]}
          sessions={[]}
          projects={[project]}
          projectDetails={details}
          currentUserId="u-1"
          draft={draft}
          onDraftChange={setDraft}
          onLoadProject={vi.fn()}
          inspectCache={{ [cacheKey]: { result: inspectCatalog, loading: false } }}
          onEnsureCatalog={vi.fn()}
          onStart={onStart}
          onCreateProject={vi.fn()}
          onOpenMachines={vi.fn()}
          onOpenProject={vi.fn()}
          onOpenHarnesses={vi.fn()}
        />
      )
    }

    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: /^对话范围/ }))
    fireEvent.click(screen.getByRole('option', { name: '共享项目' }))
    expect((screen.getByLabelText('新对话消息') as HTMLTextAreaElement).value).toBe('检查边界条件')
    expect(screen.getByRole('button', { name: /^工作目录/ }).textContent).toContain('仓库 A')

    fireEvent.click(screen.getByRole('button', { name: /^模型/ }))
    fireEvent.click(screen.getByRole('button', { name: '选择模型 o4-mini' }))
    fireEvent.click(screen.getByRole('button', { name: '开始对话' }))

    expect(onStart).toHaveBeenCalledWith(
      {
        machineId: 'm-1',
        harnessId: 'codex',
        cwd: 'C:\\Projects\\repo-a',
        title: '检查边界条件',
        projectId: 'p-1',
        modelId: 'o4-mini',
        autoApprove: false,
      },
      { text: '检查边界条件', modelId: 'o4-mini' },
    )
  })

  it('blocks viewer from starting or resuming project sessions and shows sharing warning on project resume', () => {
    const onStart = vi.fn().mockResolvedValue(true)
    const onResumeOnly = vi.fn().mockResolvedValue(true)
    const view = render(
      <NewConversationPage
        machines={[ownedMachine]}
        sessions={[]}
        projects={[project, viewerProject]}
        projectDetails={details}
        currentUserId="u-1"
        draft="继续任务"
        onDraftChange={vi.fn()}
        initialProjectId="p-viewer"
        resumeSessionId="native-1"
        resumeTitle="历史对话"
        onLoadProject={vi.fn()}
        inspectCache={{}}
        onEnsureCatalog={vi.fn()}
        onStart={onStart}
        onResumeOnly={onResumeOnly}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )
    expect(screen.getByText(/只读权限，不可发起或恢复项目会话/)).toBeTruthy()
    expect((screen.getByRole('button', { name: '开始对话' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '在项目「只读项目」中继续' }) as HTMLButtonElement).disabled).toBe(true)

    view.rerender(
      <NewConversationPage
        machines={[ownedMachine]}
        sessions={[]}
        projects={[project, viewerProject]}
        projectDetails={details}
        currentUserId="u-1"
        draft="继续任务"
        onDraftChange={vi.fn()}
        initialProjectId="p-1"
        resumeSessionId="native-1"
        resumeTitle="历史对话"
        onLoadProject={vi.fn()}
        inspectCache={{}}
        onEnsureCatalog={vi.fn()}
        onStart={onStart}
        onResumeOnly={onResumeOnly}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )
    expect(screen.getByText(/在项目「共享项目」中继续，历史将对项目成员可见/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '在项目「共享项目」中继续' })).toBeTruthy()

    view.rerender(
      <NewConversationPage
        machines={[ownedMachine]}
        sessions={[]}
        projects={[project, viewerProject]}
        projectDetails={details}
        currentUserId="u-1"
        draft="继续个人任务"
        onDraftChange={vi.fn()}
        initialProjectId=""
        resumeSessionId="native-1"
        resumeTitle="个人历史"
        onLoadProject={vi.fn()}
        inspectCache={{}}
        onEnsureCatalog={vi.fn()}
        onStart={onStart}
        onResumeOnly={onResumeOnly}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )
    expect(screen.queryByText(/历史将对项目成员可见/)).toBeNull()
    expect(screen.getByRole('button', { name: '仅恢复连接' })).toBeTruthy()
  })

  it('shows native catalog read failure on succeeded RPC unloaded+error, prioritizes loading, and preserves device refresh entry', () => {
    const onOpenHarnesses = vi.fn()
    const cacheKey = 'm-1::codex::C:\\Projects::'
    const baseProps = {
      machines: [ownedMachine],
      sessions: [],
      projects: [],
      projectDetails: {},
      currentUserId: 'u-1',
      draft: '保留草稿',
      onDraftChange: vi.fn(),
      initialMachineId: 'm-1',
      initialHarnessId: 'codex',
      initialCwd: 'C:\\Projects',
      onLoadProject: vi.fn(),
      onEnsureCatalog: vi.fn(),
      onStart: vi.fn().mockResolvedValue(true),
      onCreateProject: vi.fn(),
      onOpenMachines: vi.fn(),
      onOpenProject: vi.fn(),
      onOpenHarnesses,
    }

    const unloadedErrorCatalog: InspectResult = {
      kind: 'catalog',
      capabilities: { models: false, skills: false, commands: false, nativeSessions: false, nativeHistory: false, modelSelection: false },
      catalog: { state: 'unloaded', error: '本地适配器探测失败：CLI 进程异常退出' },
      models: [],
    }

    const view = render(
      <NewConversationPage
        {...baseProps}
        inspectCache={{ [cacheKey]: { result: unloadedErrorCatalog, loading: false, error: null } }}
      />,
    )

    const status = screen.getByRole('status')
    expect(status.textContent).toContain('模型目录读取失败：本地适配器探测失败：CLI 进程异常退出')
    expect(status.textContent).not.toContain('尚未读取')
    expect((screen.getByLabelText('新对话消息') as HTMLTextAreaElement).value).toBe('保留草稿')

    fireEvent.click(screen.getByRole('button', { name: '重新读取' }))
    expect(baseProps.onEnsureCatalog).toHaveBeenLastCalledWith({
      machineId: 'm-1',
      harnessId: 'codex',
      cwd: 'C:\\Projects',
    }, true)

    // Both transport error and native catalog error are shown when both are present
    view.rerender(
      <NewConversationPage
        {...baseProps}
        inspectCache={{ [cacheKey]: { result: unloadedErrorCatalog, loading: false, error: 'RPC 传输超时' } }}
      />,
    )
    expect(screen.getByRole('status').textContent).toContain('RPC 传输超时')
    expect(screen.getByRole('status').textContent).toContain('本地适配器探测失败：CLI 进程异常退出')

    // Loading takes priority over both transport and native errors
    view.rerender(
      <NewConversationPage
        {...baseProps}
        inspectCache={{ [cacheKey]: { result: unloadedErrorCatalog, loading: true, error: 'RPC 传输超时' } }}
      />,
    )
    expect(screen.getByRole('status').textContent).toBe('正在读取模型目录…')
    expect(screen.queryByRole('button', { name: '重新读取' })).toBeNull()

    // Truly unloaded without error still displays the unloaded message
    view.rerender(
      <NewConversationPage
        {...baseProps}
        inspectCache={{ [cacheKey]: { result: { ...unloadedErrorCatalog, catalog: { state: 'unloaded' } }, loading: false, error: null } }}
      />,
    )
    expect(screen.getByRole('status').textContent).toContain('此 Harness 的模型与原生设置尚未读取。')
  })

  it('shows cached-fallback failure reason on stale+error without losing selected model or draft', () => {
    const onStart = vi.fn().mockResolvedValue(true)
    const onOpenHarnesses = vi.fn()
    const cacheKey = 'm-1::codex::C:\\Projects::'
    const baseProps = {
      machines: [ownedMachine],
      sessions: [],
      projects: [],
      projectDetails: {},
      currentUserId: 'u-1',
      draft: '保留中的草稿内容',
      onDraftChange: vi.fn(),
      initialMachineId: 'm-1',
      initialHarnessId: 'codex',
      initialCwd: 'C:\\Projects',
      initialModelId: 'o4-mini',
      onLoadProject: vi.fn(),
      onEnsureCatalog: vi.fn(),
      onStart,
      onCreateProject: vi.fn(),
      onOpenMachines: vi.fn(),
      onOpenProject: vi.fn(),
      onOpenHarnesses,
    }

    const readyResult: InspectResult = {
      ...inspectCatalog,
      catalog: { state: 'ready', fetchedAt: '2026-11-28T00:00:00Z' },
    }
    const staleErrorResult: InspectResult = {
      ...inspectCatalog,
      catalog: { state: 'stale', fetchedAt: '2026-11-28T00:00:00Z', error: '上游探测超时' },
    }

    const view = render(
      <NewConversationPage
        {...baseProps}
        inspectCache={{ [cacheKey]: { result: readyResult, loading: false, error: null } }}
      />,
    )
    expect(screen.getByRole('button', { name: /^模型/ }).textContent).toContain('o4-mini')

    view.rerender(
      <NewConversationPage
        {...baseProps}
        inspectCache={{ [cacheKey]: { result: staleErrorResult, loading: false, error: null } }}
      />,
    )

    const status = screen.getByRole('status')
    expect(status.textContent).toContain('已保留上次缓存')
    expect(status.textContent).toContain('上游探测超时')
    expect(screen.getByRole('button', { name: '重新读取' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^模型/ }).textContent).toContain('o4-mini')
    expect((screen.getByLabelText('新对话消息') as HTMLTextAreaElement).value).toBe('保留中的草稿内容')

    fireEvent.click(screen.getByRole('button', { name: '开始对话' }))
    expect(onStart).toHaveBeenCalledWith(
      {
        machineId: 'm-1',
        harnessId: 'codex',
        cwd: 'C:\\Projects',
        title: '保留中的草稿内容',
        modelId: 'o4-mini',
        autoApprove: false,
      },
      { text: '保留中的草稿内容', modelId: 'o4-mini' },
    )
  })

  it('resets harness when switching machines, clears error when switching directory, and suppresses false model warning while loading', async () => {
    const secondMachine: Machine = {
      ...ownedMachine,
      id: 'm-2',
      name: 'Linux 主机',
      os: 'linux',
      roots: ['/srv/app', '/srv/docs'],
      harnesses: [{ id: 'opencode', name: 'OpenCode', protocol: 'acp', available: true, capabilities }],
    }
    const onStart = vi.fn().mockRejectedValue(new Error('启动失败'))
    const cacheKey = 'm-1::codex::C:\\Projects\\repo-a::p-1'
    render(
      <NewConversationPage
        machines={[ownedMachine, secondMachine]}
        sessions={[]}
        projects={[]}
        projectDetails={{}}
        currentUserId="u-1"
        draft="测试状态"
        onDraftChange={vi.fn()}
        initialMachineId="m-1"
        initialHarnessId="pi"
        initialModelId="pending-model"
        onLoadProject={vi.fn()}
        inspectCache={{ [cacheKey]: { loading: true }, 'm-1::pi::C:\\Projects::': { loading: true } }}
        onEnsureCatalog={vi.fn()}
        onStart={onStart}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )
    expect(screen.queryByText(/当前 Harness 尚未确认可使用此模型/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /^执行机器/ }))
    fireEvent.click(screen.getByRole('option', { name: /Linux 主机/ }))
    expect(screen.getByRole('button', { name: /^Harness/ }).textContent).toContain('OpenCode CLI')
    expect(screen.queryByText(/所选 Harness 已不可用/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '开始对话' }))
    await screen.findByText('启动失败')

    fireEvent.click(screen.getByRole('button', { name: /^工作目录/ }))
    fireEvent.click(screen.getByRole('option', { name: /docs/ }))
    expect(screen.queryByText('启动失败')).toBeNull()
  })

  it('applies 3-tier machine-affinity selection and skips agent-less relay nodes or offline machines when a capable online machine exists', () => {
    const relayNode: Machine = {
      ...ownedMachine,
      id: 'm-relay',
      name: '内网 Relay 节点',
      harnesses: [],
    }
    const offlinePreferred: Machine = {
      ...ownedMachine,
      id: 'm-offline',
      name: '离线开发机',
      online: false,
    }
    const capableNode: Machine = {
      ...ownedMachine,
      id: 'm-capable',
      name: '算力节点 B',
      harnesses: [{ id: 'codex', name: 'Codex', protocol: 'codex-app-server', available: true, capabilities }],
    }

    // Tier 1: preferred online & capable stays on preferred
    expect(selectCapableMachine({
      machines: [relayNode, capableNode],
      preferredMachineId: 'm-capable',
      harnessId: 'codex',
    })).toMatchObject({ machine: capableNode, routedCrossMachine: false, tier: 1 })

    // Tier 2: preferred is agent-less relay or offline -> falls back to capable online machine
    expect(selectCapableMachine({
      machines: [relayNode, offlinePreferred, capableNode],
      preferredMachineId: 'm-relay',
    })).toMatchObject({ machine: capableNode, routedCrossMachine: true, tier: 2 })

    // NewConversationPage never defaults to an Agent-less Relay Node when a capable online machine exists
    const projectWithRelay: Project = { ...project, id: 'p-relay', defaultMachineId: 'm-relay', defaultHarnessId: 'codex' }
    const relayDetails: Record<string, ProjectDetail> = {
      'p-relay': {
        project: projectWithRelay,
        members: [],
        locations: [
          { id: 'loc-r', projectId: 'p-relay', machineId: 'm-relay', cwd: '/srv/relay', createdAt: '2026-12-01T00:00:00Z' },
          { id: 'loc-c', projectId: 'p-relay', machineId: 'm-capable', cwd: '/srv/capable', createdAt: '2026-12-01T00:00:00Z' },
        ],
      },
    }
    render(
      <NewConversationPage
        machines={[relayNode, offlinePreferred, capableNode]}
        sessions={[]}
        projects={[projectWithRelay]}
        projectDetails={relayDetails}
        currentUserId="u-1"
        draft="开始任务"
        onDraftChange={vi.fn()}
        initialProjectId="p-relay"
        onLoadProject={vi.fn()}
        inspectCache={{}}
        onEnsureCatalog={vi.fn()}
        onStart={vi.fn()}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: '执行机器 算力节点 B' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Harness Codex CLI' })).toBeTruthy()
  })

  it('supports manual Worktree toggle and defaults managed workspaces to primary checkout until toggled', async () => {
    const onStart = vi.fn().mockResolvedValue(true)
    const managedProject: Project = { ...project, id: 'p-managed', name: '托管项目' }
    const managedDetails: Record<string, ProjectDetail> = {
      ...details,
      'p-managed': {
        project: managedProject,
        members: [],
        locations: [
          {
            id: 'loc-m',
            projectId: 'p-managed',
            machineId: 'm-1',
            cwd: 'C:\\Projects\\.aib-workspaces\\projects\\p-managed',
            name: '托管仓',
            mode: 'managed',
            syncStatus: 'ready',
            createdAt: '2026-12-01T00:00:00Z',
          },
        ],
      },
    }

    const view = render(
      <NewConversationPage
        machines={[ownedMachine]}
        sessions={[]}
        projects={[project, managedProject]}
        projectDetails={managedDetails}
        currentUserId="u-1"
        draft="在独立分支实现特性"
        onDraftChange={vi.fn()}
        initialProjectId="p-1"
        onLoadProject={vi.fn()}
        inspectCache={{}}
        onEnsureCatalog={vi.fn()}
        onStart={onStart}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )

    // Attached location starts with Worktree off; toggling on forwards worktree: true
    const toggle = screen.getByRole('switch', { name: /Worktree/ }) as HTMLButtonElement
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(toggle.disabled).toBe(false)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '开始对话' }))
    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ worktree: true, projectId: 'p-1' }),
      expect.objectContaining({ text: '在独立分支实现特性' }),
    )

    // Managed project defaults to primary checkout (Worktree unchecked) and allows optional Worktree toggle
    onStart.mockClear()
    view.unmount()
    render(
      <NewConversationPage
        machines={[ownedMachine]}
        sessions={[]}
        projects={[project, managedProject]}
        projectDetails={managedDetails}
        currentUserId="u-1"
        draft="托管节点运行"
        onDraftChange={vi.fn()}
        initialProjectId="p-managed"
        onLoadProject={vi.fn()}
        inspectCache={{}}
        onEnsureCatalog={vi.fn()}
        onStart={onStart}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )
    const managedToggle = screen.getByRole('switch', { name: /启用独立 Git Worktree 隔离/ }) as HTMLButtonElement
    expect(managedToggle.getAttribute('aria-checked')).toBe('false')
    expect(managedToggle.disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '开始对话' }))
    await waitFor(() => expect(onStart).toHaveBeenCalledWith(
      expect.not.objectContaining({ worktree: true }),
      expect.objectContaining({ text: '托管节点运行' }),
    ))
    await waitFor(() => expect(managedToggle.disabled).toBe(false))
    onStart.mockClear()
    fireEvent.click(managedToggle)
    expect(managedToggle.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '开始对话' }))
    await waitFor(() => expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ worktree: true, projectId: 'p-managed' }),
      expect.objectContaining({ text: '托管节点运行' }),
    ))
  })

  it('allows starting a conversation on an owned machine for a repo-only project with zero bound locations', async () => {
    const onStart = vi.fn().mockResolvedValue(true)
    const zeroLocProject: Project = {
      ...project,
      id: 'p-zero',
      name: '零目录绑定项目',
      myRole: 'owner',
      repoManifest: {
        primaryRemoteUrl: 'https://github.com/org/zero-bind.git',
        defaultBranch: 'main',
      },
    }
    const zeroLocDetails: Record<string, ProjectDetail> = {
      'p-zero': {
        project: zeroLocProject,
        members: [],
        locations: [],
      },
    }

    render(
      <NewConversationPage
        machines={[ownedMachine]}
        sessions={[]}
        projects={[zeroLocProject]}
        projectDetails={zeroLocDetails}
        currentUserId="u-1"
        draft="直接拉取仓库并开始工作"
        onDraftChange={vi.fn()}
        initialProjectId="p-zero"
        onLoadProject={vi.fn()}
        inspectCache={{}}
        onEnsureCatalog={vi.fn()}
        onStart={onStart}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )

    expect(screen.getByRole('button', { name: `执行机器 ${ownedMachine.name}` })).toBeTruthy()
    expect(screen.getByRole('button', { name: /目录 默认工作目录（自动检出）/ })).toBeTruthy()
    const toggle = screen.getByRole('switch', { name: /启用独立 Git Worktree 隔离/ }) as HTMLButtonElement
    expect(toggle.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: '开始对话' }))
    await waitFor(() => expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'p-zero',
        machineId: ownedMachine.id,
        cwd: 'C:\\Projects\\.aib-workspaces\\projects\\p-zero',
      }),
      expect.objectContaining({ text: '直接拉取仓库并开始工作' }),
    ))
    expect(onStart.mock.calls[0]?.[0]?.worktree).toBeUndefined()
  })

  it('follows project defaultAutoApprove, hides switch for harnesses without permissions, and passes autoApprove on start', async () => {
    const onStart = vi.fn().mockResolvedValue(true)
    const autoProject: Project = {
      ...project,
      id: 'p-auto',
      name: '自动放行项目',
      defaultAutoApprove: true,
    }
    const autoDetails: Record<string, ProjectDetail> = {
      'p-auto': {
        project: autoProject,
        members: [],
        locations: [{ id: 'loc-auto', projectId: 'p-auto', machineId: ownedMachine.id, cwd: 'C:\\Projects', createdAt: '2026-11-28T00:00:00Z' }],
      },
    }
    const machineWithPi: Machine = {
      ...ownedMachine,
      harnesses: [
        ownedMachine.harnesses[0],
        {
          id: 'pi',
          name: 'Pi RPC',
          protocol: 'pi-rpc',
          available: true,
          capabilities: { prompt: true, interrupt: true, permissions: false, resume: false, steer: false, inspect: false },
        },
      ],
    }

    const view = render(
      <NewConversationPage
        machines={[machineWithPi]}
        sessions={[]}
        projects={[autoProject]}
        projectDetails={autoDetails}
        currentUserId="u-1"
        draft="自动放行任务"
        onDraftChange={vi.fn()}
        initialProjectId="p-auto"
        onLoadProject={vi.fn()}
        inspectCache={{}}
        onEnsureCatalog={vi.fn()}
        onStart={onStart}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )

    const toggle = screen.getByRole('switch', { name: '跳过审批' }) as HTMLButtonElement
    expect(toggle.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: '开始对话' }))
    await waitFor(() => expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p-auto', autoApprove: true }),
      expect.objectContaining({ text: '自动放行任务', autoApprove: true }),
    ))

    // Manually disabling the switch on a project with defaultAutoApprove: true MUST explicitly send autoApprove: false
    onStart.mockClear()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: '开始对话' }))
    await waitFor(() => expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p-auto', autoApprove: false }),
      expect.objectContaining({ text: '自动放行任务' }),
    ))

    // Resume-only with disabled switch also explicitly sends autoApprove: false
    const onResumeOnly = vi.fn().mockResolvedValue(true)
    view.rerender(
      <NewConversationPage
        machines={[machineWithPi]}
        sessions={[]}
        projects={[autoProject]}
        projectDetails={autoDetails}
        currentUserId="u-1"
        draft="自动放行任务"
        onDraftChange={vi.fn()}
        initialProjectId="p-auto"
        resumeSessionId="native-1"
        resumeTitle="历史对话"
        onLoadProject={vi.fn()}
        inspectCache={{}}
        onEnsureCatalog={vi.fn()}
        onStart={onStart}
        onResumeOnly={onResumeOnly}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /在项目「自动放行项目」中继续/ }))
    await waitFor(() => expect(onResumeOnly).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p-auto', resumeSessionId: 'native-1', autoApprove: false }),
    ))

    // Switching to harness without permissions capability hides the switch
    fireEvent.click(screen.getByRole('button', { name: /^Harness / }))
    fireEvent.click(screen.getByRole('option', { name: 'Pi RPC' }))
    expect(screen.queryByRole('switch', { name: '跳过审批' })).toBeNull()
    view.unmount()
  })

  it('inherits project defaultWorktree when enabled and sends explicit worktree: false when manually turned off', async () => {
    const onStart = vi.fn().mockResolvedValue(true)
    const wtProject: Project = { ...project, id: 'p-wt', name: '默认隔离项目', defaultWorktree: true }
    const wtDetails: Record<string, ProjectDetail> = {
      ...details,
      'p-wt': {
        project: wtProject,
        members: [],
        locations: [{ ...details['p-1'].locations[0], id: 'loc-wt', projectId: 'p-wt' }],
      },
    }
    render(
      <NewConversationPage
        machines={[ownedMachine]}
        sessions={[]}
        projects={[wtProject]}
        projectDetails={wtDetails}
        currentUserId="u-1"
        draft="并行实现"
        onDraftChange={vi.fn()}
        initialProjectId="p-wt"
        onLoadProject={vi.fn()}
        inspectCache={{}}
        onEnsureCatalog={vi.fn()}
        onStart={onStart}
        onCreateProject={vi.fn()}
        onOpenMachines={vi.fn()}
        onOpenProject={vi.fn()}
        onOpenHarnesses={vi.fn()}
      />,
    )
    const wtSwitch = screen.getByRole('switch', { name: '启用独立 Git Worktree 隔离' })
    expect(wtSwitch.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(wtSwitch)
    expect(wtSwitch.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: '开始对话' }))
    await waitFor(() => expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: 'p-wt', worktree: false }),
      expect.objectContaining({ text: '并行实现' }),
    ))
  })
})
