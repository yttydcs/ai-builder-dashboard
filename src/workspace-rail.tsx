import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, DragEvent, ReactNode } from 'react'
import { Archive, ArchiveRestore, ArrowRightLeft, Columns2, ExternalLink, FolderKanban, Monitor, PanelBottomOpen, PanelLeftClose, PanelLeftOpen, PanelRightOpen, PanelTopOpen, Plus, Search, SquarePen } from 'lucide-react'
import type { PlatformApi } from './api'
import type { Machine, Project, Session, User } from './types'
import type { OpenPlacement, Resource } from './workspace-state'
import { ActionMenu, Button, statusNames, Tooltip } from './ui'
import { canCreateProjectSession } from './composer-helpers'
import { isBusySession } from './session-state'
import { HarnessIcon } from './harness-icon'
import { harnessLabel } from './harness-label'
import { SessionActivity } from './session-activity'
import { RemoteResourceTree } from './remote-resource-tree'
import { remoteSessionLabel } from './remote-session-label'
import { remoteQueryKey } from './use-remote-workspace'
import type { RemoteWorkspace } from './use-remote-workspace'
import type { RemoteDrag } from './kubernetes-workspace'
import { clusterReplicaSummary, MachineIcon } from './machine-icon'
import { NavTree, NavTreeItem } from './nav-tree'
import { RAIL_DEFAULT_WIDTH, RAIL_MAX_WIDTH, RAIL_MIN_WIDTH, RailSearch, useRailResize } from './section-rail'

type Props = {
  remote?: RemoteWorkspace
  onRemoteDragStart?: RemoteDrag
  api: PlatformApi | null
  user?: User
  isLegacy?: boolean
  machines: Machine[]
  sessions: Session[]
  unreadSessionIds?: ReadonlySet<string>
  projects: Project[]
  selected: Resource | undefined
  collapsed?: boolean
  error?: boolean
  onCollapse?: () => void
  onOpen: (resource: Resource, placement?: OpenPlacement) => void
  onPopoutSession?: (sessionId: string) => void
  canControlSession?: (session: Session) => boolean
  onArchiveSession?: (session: Session) => void
  onUnarchiveSession?: (session: Session) => void
  onHandoffSession?: (session: Session) => void
  onSessionDragStart?: (event: DragEvent<HTMLElement>, session: Session) => void
  onSessionDragEnd?: () => void
  onNewProject: () => void
  onAcceptInvite: () => void
  onConnect: () => void
  onLogout: () => void
}

type SessionTreeNode = {
  session: Session
  children: SessionTreeNode[]
}

export function groupSessionTree(
  groupSessions: readonly Session[],
  allById?: ReadonlyMap<string, Session>,
): SessionTreeNode[] {
  const nodeMap = new Map<string, SessionTreeNode>(
    groupSessions.map((session) => [session.id, { session, children: [] }]),
  )

  function findParent(session: Session): SessionTreeNode | undefined {
    const visited = new Set([session.id])
    let parent: SessionTreeNode | undefined
    // Drop the parent link for cycle members, while keeping their descendants attached.
    for (let id = session.parentSessionId; id;) {
      if (visited.has(id)) return id === session.id ? undefined : parent
      visited.add(id)
      const ancestor = nodeMap.get(id)
      parent ??= ancestor
      id = (ancestor?.session ?? allById?.get(id))?.parentSessionId
    }
    return parent
  }

  const roots: SessionTreeNode[] = []
  for (const node of nodeMap.values()) {
    const parent = findParent(node.session)
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
}

export function WorkspaceRail({
  remote,
  onRemoteDragStart,
  isLegacy = false,
  machines,
  sessions,
  unreadSessionIds,
  projects,
  selected,
  collapsed = false,
  error = false,
  onCollapse,
  onOpen,
  onPopoutSession,
  canControlSession,
  onArchiveSession,
  onUnarchiveSession,
  onHandoffSession,
  onSessionDragStart,
  onSessionDragEnd,
  onNewProject,
}: Props) {
  const [search, setSearch] = useState('')
  const [showProjects, setShowProjects] = useState(true)
  const [showMachines, setShowMachines] = useState(true)
  const [showArchived, setShowArchived] = useState(true)
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const [foldedProjects, setFoldedProjects] = useState<Set<string>>(new Set())
  const [expandedIdleParents, setExpandedIdleParents] = useState<Set<string>>(new Set())
  const [collapsedActiveParents, setCollapsedActiveParents] = useState<Map<string, string>>(new Map())
  const [archivedExpanded, setArchivedExpanded] = useState(false)
  const { railWidth, resizing, commitRailWidth, startResize, handleResizerKeyDown } = useRailResize(collapsed)
  const searchInput = useRef<HTMLInputElement>(null)
  const pendingSearchFocusRef = useRef(false)
  const statusId = useId()

  useEffect(() => {
    if (!collapsed && pendingSearchFocusRef.current) {
      pendingSearchFocusRef.current = false
      searchInput.current?.focus({ preventScroll: true })
    }
  }, [collapsed])

  const query = search.trim().toLowerCase()
  const hasQuery = query.length > 0
  const projectMap = new Map(projects.map((item) => [item.id, item]))
  const machineIds = new Set(machines.map((item) => item.id))
  const machineMap = new Map(machines.map((item) => [item.id, item]))
  const allSessionsById = new Map(sessions.map((item) => [item.id, item]))

  const isClaimedByShownProject = (session: Session) => showProjects && Boolean(session.projectId && projectMap.has(session.projectId))

  const selectedSession = selected?.kind === 'session' ? allSessionsById.get(selected.sessionId) : undefined
  const selectedProjectId =
    selected?.kind === 'project'
      ? selected.projectId
      : selectedSession && isClaimedByShownProject(selectedSession)
        ? selectedSession.projectId
        : undefined
  const selectedMachineId =
    selected?.kind === 'session'
      ? (selectedSession && !isClaimedByShownProject(selectedSession) ? selectedSession.machineId : undefined)
      : selected?.kind === 'machines' || selected?.kind === 'machine'
        ? selected.machineId
        : undefined

  function sessionHarnessDisplay(session: Session, machine?: Machine): string {
    const matched = machine?.harnesses.find((item) => item.id === session.harnessId)
    return matched ? harnessLabel(matched, machine?.harnesses ?? []) : session.harnessId
  }

  function sessionMatches(session: Session, machine?: Machine): boolean {
    if (!hasQuery) return true
    const matched = machine?.harnesses.find((item) => item.id === session.harnessId)
    const harnessName = matched?.name ?? ''
    const harnessDisplay = matched ? harnessLabel(matched, machine?.harnesses ?? []) : ''
    const projectName = session.projectId ? (projectMap.get(session.projectId)?.name ?? '') : ''
    return `${session.title} ${session.harnessId} ${harnessName} ${harnessDisplay} ${session.cwd} ${projectName}`.toLowerCase().includes(query)
  }

  const activeSessions = sessions.filter((session) => !session.archivedAt)
  const archivedSessions = sessions.filter((session) => Boolean(session.archivedAt))
  const machineScopedSessions = activeSessions.filter((session) => !isClaimedByShownProject(session))
  const orphanSessions = machineScopedSessions.filter(
    (session) => !machineIds.has(session.machineId) && sessionMatches(session),
  )
  const visibleMachineGroups = machines.flatMap((machine) => {
    const machineSessions = machineScopedSessions.filter((session) => session.machineId === machine.id)
    const matchingSessions = hasQuery ? machineSessions.filter((session) => sessionMatches(session, machine)) : machineSessions
    const machineNameMatches = hasQuery && machine.name.toLowerCase().includes(query)
    if (hasQuery && !machineNameMatches && matchingSessions.length === 0) return []
    return [{
      machine,
      sessions: hasQuery ? (matchingSessions.length > 0 ? matchingSessions : machineSessions) : machineSessions,
    }]
  })
  const visibleProjectGroups = projects.flatMap((project) => {
    const projectSessions = activeSessions.filter((session) => session.projectId === project.id)
    const matchingSessions = hasQuery
      ? projectSessions.filter((session) => sessionMatches(session, machineMap.get(session.machineId)))
      : projectSessions
    const projectNameMatches = hasQuery && project.name.toLowerCase().includes(query)
    if (hasQuery && !projectNameMatches && matchingSessions.length === 0) return []
    return [{
      project,
      sessions: hasQuery ? (matchingSessions.length > 0 ? matchingSessions : projectSessions) : projectSessions,
    }]
  })
  const visibleArchivedSessions = hasQuery
    ? archivedSessions.filter((session) => {
        const machine = machineMap.get(session.machineId)
        return sessionMatches(session, machine) || Boolean(machine && machine.name.toLowerCase().includes(query))
      })
    : archivedSessions
  const showArchivedSection = !collapsed && showArchived && (hasQuery ? visibleArchivedSessions.length > 0 : archivedSessions.length > 0)
  const isArchivedOpen = hasQuery || archivedExpanded
  const remoteActive = Boolean(remote && remote.enabled && remote.api?.currentUser && !remote.api.hasLegacyCredential)
  const remoteQuery = search.trim().toLocaleLowerCase()
  const remoteMatches = remote && remoteActive
    ? remote.devices.filter((device) => {
        if (`${device.name} ${device.endpoint}`.toLocaleLowerCase().includes(remoteQuery)) return true
        if (remote.sessions.some((session) => session.deviceId === device.id && [session.title, remoteSessionLabel(session)].join(' ').toLocaleLowerCase().includes(remoteQuery))) return true
        if (device.type === 'kubernetes') {
          const namespaces = remote.queries[remoteQueryKey(device.id, 'namespaces')]?.result?.namespaces ?? []
          return namespaces.some((ns) =>
            ns.name.toLocaleLowerCase().includes(remoteQuery) ||
            Boolean(remote.queries[remoteQueryKey(device.id, 'workloads', ns.name)]?.result?.workloads?.some((w) => w.name.toLocaleLowerCase().includes(remoteQuery))),
          )
        }
        return false
      })
    : []
  const enabledMatchCount =
    (showProjects ? visibleProjectGroups.length : 0) +
    (showMachines ? visibleMachineGroups.length + orphanSessions.length + remoteMatches.length : 0) +
    (showArchived ? visibleArchivedSessions.length : 0)
  const noSearchResults = hasQuery && enabledMatchCount === 0

  function toggleMachine(id: string) {
    setFolded((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleProjectGroup(id: string) {
    setFoldedProjects((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleDelegationChildren(parentId: string, currentlyExpanded: boolean, autoActive: boolean, activeSignature: string) {
    if (currentlyExpanded) {
      setExpandedIdleParents((current) => {
        if (!current.has(parentId)) return current
        const next = new Set(current)
        next.delete(parentId)
        return next
      })
      if (autoActive) {
        setCollapsedActiveParents((current) => {
          const next = new Map(current)
          next.set(parentId, activeSignature)
          return next
        })
      }
    } else {
      setCollapsedActiveParents((current) => {
        if (!current.has(parentId)) return current
        const next = new Map(current)
        next.delete(parentId)
        return next
      })
      if (!autoActive) {
        setExpandedIdleParents((current) => new Set([...current, parentId]))
      }
    }
  }

  function collectActiveDescendantTokens(nodes: readonly SessionTreeNode[]): string[] {
    const tokens: string[] = []
    for (const node of nodes) {
      const item = node.session
      const isUnread = Boolean(unreadSessionIds?.has(item.id))
      const isSelected = selected?.kind === 'session' && selected.sessionId === item.id
      if (
        item.status === 'opening' ||
        item.status === 'running' ||
        item.status === 'waiting_permission' ||
        isUnread ||
        isSelected
      ) {
        tokens.push(`${item.id}:${item.status}:${isUnread ? 1 : 0}:${isSelected ? 1 : 0}`)
      }
      if (node.children.length > 0) {
        tokens.push(...collectActiveDescendantTokens(node.children))
      }
    }
    return tokens
  }

  function renderSessionNode(node: SessionTreeNode, keyPrefix: string, machine?: Machine, showMachinePrefix = false): ReactNode {
    const { session, children } = node
    const resolvedMachine = machine ?? machineMap.get(session.machineId)
    const isSelected = selected?.kind === 'session' && selected.sessionId === session.id
    const harness = resolvedMachine?.harnesses.find((item) => item.id === session.harnessId) ?? { id: session.harnessId }
    const unread = unreadSessionIds?.has(session.id)
    const machinePrefix = resolvedMachine && showMachinePrefix ? `${resolvedMachine.name} · ` : ''
    const descId = `${statusId}-${keyPrefix}-${encodeURIComponent(session.id)}`
    const hasChildren = children.length > 0

    let isExpanded = false
    let activeSignature = ''
    let hasActiveChild = false
    if (hasChildren) {
      activeSignature = collectActiveDescendantTokens(children).sort().join('|')
      hasActiveChild = activeSignature.length > 0
      isExpanded = hasQuery
        ? true
        : hasActiveChild
          ? collapsedActiveParents.get(session.id) !== activeSignature
          : expandedIdleParents.has(session.id)
    }

    return (
      <NavTreeItem
        key={session.id}
        nodeKey={`${keyPrefix}:${session.id}`}
        label={session.title}
        ariaLabel={session.title}
        ariaDescribedBy={descId}
        icon={<HarnessIcon harness={harness} size={14} />}
        tooltip={`${machinePrefix}${sessionHarnessDisplay(session, resolvedMachine)} · ${session.cwd} · ${statusNames[session.status]}`}
        selected={isSelected}
        onSelect={() => onOpen({ kind: 'session', sessionId: session.id })}
        draggable={Boolean(onSessionDragStart)}
        onDragStart={(event) => onSessionDragStart?.(event, session)}
        onDragEnd={onSessionDragEnd}
        expandable={hasChildren}
        expanded={isExpanded}
        expandToggleDisabled={hasQuery}
        expandLabel={
          hasChildren
            ? (isExpanded
                ? `收起 ${session.title} 的 ${children.length} 个子会话`
                : `展开 ${session.title} 的 ${children.length} 个子会话`)
            : undefined
        }
        onToggle={hasChildren ? () => toggleDelegationChildren(session.id, isExpanded, hasActiveChild, activeSignature) : undefined}
        groupLabel={hasChildren ? `${session.title} 的子会话` : undefined}
        meta={
          <>
            <SessionActivity status={session.status} unread={unread} tooltip={false} />
            {hasChildren ? <span className="nav-tree-count" aria-hidden="true">{children.length}</span> : null}
            <span className="sr-only" id={descId}>状态：{statusNames[session.status]}{unread ? ' · 有未读结果' : ''}</span>
          </>
        }
        actions={
          <ActionMenu
            label={`${session.title} 打开方式`}
            title="打开方式"
            items={sessionMenuItems(session)}
          />
        }
      >
        {hasChildren ? children.map((child) => renderSessionNode(child, `${keyPrefix}-child`, machine, showMachinePrefix)) : null}
      </NavTreeItem>
    )
  }

  function renderSessionGroup(groupSessions: readonly Session[], keyPrefix: string, machine?: Machine, showMachinePrefix = false) {
    return groupSessionTree(groupSessions, allSessionsById).map((node) =>
      renderSessionNode(node, keyPrefix, machine, showMachinePrefix),
    )
  }

  function expandAndFocusSearch() {
    pendingSearchFocusRef.current = true
    onCollapse?.()
    requestAnimationFrame(() => searchInput.current?.focus({ preventScroll: true }))
  }

  function sessionMenuItems(session: Session) {
    const canControl = canControlSession ? canControlSession(session) : true
    const archiveItems = !canControl
      ? []
      : session.archivedAt
        ? (onUnarchiveSession ? [{ id: 'unarchive', label: '取消归档', icon: <ArchiveRestore size={13} />, dividerBefore: true, onSelect: () => onUnarchiveSession(session) }] : [])
        : (onArchiveSession ? [{
            id: 'archive',
            label: isBusySession(session) ? '归档对话（进行中）' : '归档对话',
            icon: <Archive size={13} />,
            dividerBefore: true,
            disabled: isBusySession(session),
            onSelect: () => onArchiveSession(session),
          }] : [])
    return [
      { id: 'tab', label: '在新工作区打开', icon: <Plus size={13} />, onSelect: () => onOpen({ kind: 'session', sessionId: session.id }, 'tab') },
      {
        id: 'split',
        label: '分屏打开',
        icon: <Columns2 size={13} />,
        children: [
          { id: 'right', label: '在右侧打开', icon: <PanelRightOpen size={13} />, onSelect: () => onOpen({ kind: 'session', sessionId: session.id }, 'right') },
          { id: 'left', label: '在左侧分屏打开', icon: <PanelLeftOpen size={13} />, onSelect: () => onOpen({ kind: 'session', sessionId: session.id }, 'left') },
          { id: 'bottom', label: '在下方打开', icon: <PanelBottomOpen size={13} />, onSelect: () => onOpen({ kind: 'session', sessionId: session.id }, 'bottom') },
          { id: 'top', label: '在上方分屏打开', icon: <PanelTopOpen size={13} />, onSelect: () => onOpen({ kind: 'session', sessionId: session.id }, 'top') },
        ],
      },
      ...(onPopoutSession ? [{ id: 'popout', label: '在独立窗口打开', icon: <ExternalLink size={13} />, dividerBefore: true, onSelect: () => onPopoutSession(session.id) }] : []),
      ...(canControl && !session.archivedAt && onHandoffSession ? [{ id: 'handoff', label: '交接到新会话…', icon: <ArrowRightLeft size={13} />, dividerBefore: !onPopoutSession, onSelect: () => onHandoffSession(session) }] : []),
      ...archiveItems,
    ]
  }

  const showCollapsedDivider =
    collapsed &&
    showProjects &&
    projects.length > 0 &&
    showMachines &&
    (machines.length > 0 || (remoteActive && Boolean(remote?.devices.length)))

  return (
    <aside
      className={`workspace-rail${collapsed ? ' rail-collapsed' : ''}${resizing ? ' is-resizing' : ''}`}
      style={!collapsed ? ({ '--rail-width': `${railWidth}px` } as CSSProperties) : undefined}
      aria-label="工作区导航"
    >
      <div className="rail-global-actions">
        <Button
          variant="primary"
          className="rail-create-button"
          aria-label="新建对话"
          title="新建对话"
          onClick={() => onOpen({ kind: 'new' })}
        >
          <SquarePen size={15} />
          <span>新建对话</span>
        </Button>

        {collapsed ? (
          <Button
            variant="quiet"
            className="rail-collapsed-search"
            aria-label="展开并搜索工作区"
            title="展开并搜索工作区"
            onClick={expandAndFocusSearch}
          >
            <Search size={15} />
          </Button>
        ) : (
          <RailSearch
            ariaLabel="搜索工作区"
            placeholder="搜索机器、项目、会话或目录…"
            value={search}
            onChange={setSearch}
            inputRef={searchInput}
          />
        )}

        {!collapsed ? (
          <div className="rail-filter-bar" role="group" aria-label="工作区显示筛选">
            <div className="rail-filter-toggles">
              <Tooltip side="below" content={showProjects ? '项目 · 点击隐藏' : '项目 · 点击展示'}>
                <button
                  type="button"
                  className={`rail-filter-btn${showProjects ? ' is-active' : ''}`}
                  aria-label="展示项目"
                  aria-pressed={showProjects}
                  onClick={() => setShowProjects((current) => !current)}
                >
                  <FolderKanban size={14} aria-hidden="true" />
                </button>
              </Tooltip>
              <Tooltip side="below" content={showMachines ? '机器与设备 · 点击隐藏' : '机器与设备 · 点击展示'}>
                <button
                  type="button"
                  className={`rail-filter-btn${showMachines ? ' is-active' : ''}`}
                  aria-label="展示机器"
                  aria-pressed={showMachines}
                  onClick={() => setShowMachines((current) => !current)}
                >
                  <Monitor size={14} aria-hidden="true" />
                </button>
              </Tooltip>
              <Tooltip side="below" content={showArchived ? '已归档 · 点击隐藏' : '已归档 · 点击展示'}>
                <button
                  type="button"
                  className={`rail-filter-btn${showArchived ? ' is-active' : ''}`}
                  aria-label="展示归档"
                  aria-pressed={showArchived}
                  onClick={() => setShowArchived((current) => !current)}
                >
                  <Archive size={14} aria-hidden="true" />
                </button>
              </Tooltip>
            </div>
            {!isLegacy ? (
              <Button
                variant="quiet"
                className="icon-button rail-filter-action"
                aria-label="新建项目"
                title="新建项目"
                onClick={onNewProject}
              >
                <Plus size={14} />
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="rail-resources">
        {collapsed ? (
          <>
            {showProjects ? projects.map((project) => (
              <Tooltip
                key={project.id}
                side="right"
                content={project.description ? `${project.name} · ${project.description} · 打开项目详情` : `${project.name} · 打开项目详情`}
              >
                <button
                  type="button"
                  className={`rail-collapsed-icon${selectedProjectId === project.id ? ' resource-selected' : ''}`}
                  aria-label={project.name}
                  aria-current={selectedProjectId === project.id ? 'page' : undefined}
                  onClick={() => onOpen({ kind: 'project', projectId: project.id })}
                >
                  <FolderKanban size={16} aria-hidden="true" />
                </button>
              </Tooltip>
            )) : null}

            {showCollapsedDivider ? <div className="rail-collapsed-divider" aria-hidden="true" /> : null}

            {showMachines ? machines.map((machine) => {
              const isOnline = machine.online && !machine.revoked
              const statusLabel = machine.revoked ? '已撤销' : machine.online ? '在线' : '离线'
              const replicaLabel = clusterReplicaSummary(machine)
              return (
                <Tooltip key={machine.id} side="right" content={`${machine.name} · ${replicaLabel ?? `${statusLabel} · ${machine.os}`} · 打开机器详情`}>
                  <button
                    type="button"
                    className={`rail-collapsed-icon${selectedMachineId === machine.id ? ' resource-selected' : ''}`}
                    aria-label={machine.name}
                    aria-current={selectedMachineId === machine.id ? 'page' : undefined}
                    onClick={() => onOpen({ kind: 'machine', machineId: machine.id })}
                  >
                    <span className={`machine-node-icon ${isOnline ? 'online' : ''}`}>
                      <MachineIcon os={machine.os} kind={machine.kind} size={16} />
                      <i aria-hidden="true" />
                    </span>
                    <span className="sr-only">{statusLabel}</span>
                  </button>
                </Tooltip>
              )
            }) : null}

            {remote && showMachines ? (
              <RemoteResourceTree remote={remote} selected={selected} open={onOpen} drag={onRemoteDragStart} search={search} collapsed expand={onCollapse} />
            ) : null}
          </>
        ) : (
          <>
            {error ? (
              <p className="rail-hint" role="status">工作区同步异常，显示内容可能不是最新。</p>
            ) : null}

            <NavTree label="工作区资源">
              {showProjects ? visibleProjectGroups.map(({ project, sessions: projectMatches }) => {
                const isFolded = hasQuery ? false : foldedProjects.has(project.id)
                const isProjectSelected = selected?.kind === 'project' && selected.projectId === project.id
                return (
                  <NavTreeItem
                    key={project.id}
                    nodeKey={`project:${project.id}`}
                    emphasis="root"
                    label={project.name}
                    icon={<FolderKanban size={15} aria-hidden="true" />}
                    tooltip={project.description ? `${project.name} · ${project.description}` : project.name}
                    selected={isProjectSelected}
                    onSelect={() => onOpen({ kind: 'project', projectId: project.id })}
                    expandable
                    expanded={!isFolded}
                    expandToggleDisabled={hasQuery}
                    expandLabel={`${!isFolded ? '收起' : '展开'} ${project.name}`}
                    onToggle={() => toggleProjectGroup(project.id)}
                    actions={
                      canCreateProjectSession(project.myRole) ? (
                        <Button
                          variant="quiet"
                          className="icon-button"
                          aria-label={`在 ${project.name} 新建对话`}
                          title={`在 ${project.name} 新建对话`}
                          onClick={() => onOpen({ kind: 'new', projectId: project.id })}
                        >
                          <Plus size={14} />
                        </Button>
                      ) : undefined
                    }
                  >
                    {projectMatches.length > 0 ? renderSessionGroup(projectMatches, `project-${project.id}`, undefined, true) : null}
                  </NavTreeItem>
                )
              }) : null}

              {showMachines && orphanSessions.length > 0 ? renderSessionGroup(orphanSessions, 'orphan') : null}

              {showMachines ? visibleMachineGroups.map(({ machine, sessions: matches }) => {
                const isOnline = machine.online && !machine.revoked
                const statusLabel = machine.revoked ? '已撤销' : machine.online ? '在线' : '离线'
                const replicaLabel = clusterReplicaSummary(machine)
                const compactReplicaTag = machine.kind === 'kubernetes_cluster'
                  ? `${machine.clusterStatus?.readyReplicas ?? 0}/${machine.clusterConfig?.maxReplicas ?? machine.capacity} Pod`
                  : null
                const isFolded = hasQuery ? false : folded.has(machine.id)
                const machineStatusId = `${statusId}-machine-${encodeURIComponent(machine.id)}`
                return (
                  <NavTreeItem
                    key={machine.id}
                    nodeKey={`machine:${machine.id}`}
                    emphasis="root"
                    label={machine.name}
                    ariaLabel={machine.name}
                    ariaDescribedBy={machineStatusId}
                    icon={
                      <span className={`machine-node-icon ${isOnline ? 'online' : ''}`}>
                        <MachineIcon os={machine.os} kind={machine.kind} size={16} />
                        <i aria-hidden="true" />
                      </span>
                    }
                    tooltip={`${machine.name} · ${replicaLabel ?? `${statusLabel} · ${machine.os}`}`}
                    selected={(selected?.kind === 'machine' || selected?.kind === 'machines') && selected.machineId === machine.id}
                    onSelect={() => onOpen({ kind: 'machine', machineId: machine.id })}
                    expandable
                    expanded={!isFolded}
                    expandToggleDisabled={hasQuery}
                    expandLabel={`${!isFolded ? '收起' : '展开'} ${machine.name}`}
                    onToggle={() => toggleMachine(machine.id)}
                    meta={
                      <>
                        <span className="sr-only" id={machineStatusId}>{statusLabel}</span>
                        {!isOnline ? (
                          <span className="machine-state-tag" aria-hidden="true">{statusLabel}</span>
                        ) : compactReplicaTag ? (
                          <span className="machine-state-tag machine-cluster-tag">{compactReplicaTag}</span>
                        ) : null}
                      </>
                    }
                  >
                    {matches.length > 0 ? renderSessionGroup(matches, 'session', machine) : null}
                  </NavTreeItem>
                )
              }) : null}

              {remote && showMachines ? (
                <RemoteResourceTree remote={remote} selected={selected} open={onOpen} drag={onRemoteDragStart} search={search} collapsed={false} expand={onCollapse} />
              ) : null}

              {showArchivedSection ? (
                <NavTreeItem
                  nodeKey="archived"
                  emphasis="root"
                  label="已归档"
                  icon={<Archive size={15} aria-hidden="true" />}
                  tooltip={`已归档 · ${visibleArchivedSessions.length}`}
                  expandable
                  expanded={isArchivedOpen}
                  expandToggleDisabled={hasQuery}
                  onToggle={() => setArchivedExpanded((current) => !current)}
                  meta={<span className="nav-tree-count">{visibleArchivedSessions.length}</span>}
                >
                  {visibleArchivedSessions.map((session) => {
                    const machine = machineMap.get(session.machineId)
                    const descId = `${statusId}-archived-${encodeURIComponent(session.id)}`
                    return (
                      <NavTreeItem
                        key={session.id}
                        nodeKey={`archived:${session.id}`}
                        muted
                        label={session.title}
                        ariaLabel={session.title}
                        ariaDescribedBy={descId}
                        icon={<HarnessIcon harness={machine?.harnesses.find((harness) => harness.id === session.harnessId) ?? { id: session.harnessId }} size={14} />}
                        tooltip={`${machine ? `${machine.name} · ` : ''}${sessionHarnessDisplay(session, machine)} · ${session.cwd} · 已归档`}
                        selected={selected?.kind === 'session' && selected.sessionId === session.id}
                        onSelect={() => onOpen({ kind: 'session', sessionId: session.id })}
                        draggable={Boolean(onSessionDragStart)}
                        onDragStart={(event) => onSessionDragStart?.(event, session)}
                        onDragEnd={onSessionDragEnd}
                        meta={<span className="sr-only" id={descId}>已归档 · 状态：{statusNames[session.status]}</span>}
                        actions={
                          <ActionMenu
                            label={`${session.title} 打开方式`}
                            title="打开方式"
                            items={sessionMenuItems(session)}
                          />
                        }
                      />
                    )
                  })}
                </NavTreeItem>
              ) : null}
            </NavTree>

            {!showProjects && !showMachines && !showArchived ? (
              <p className="rail-hint" role="status">勾选上方图标以展示项目、机器或归档会话。</p>
            ) : noSearchResults ? (
              <p className="rail-hint" role="status">没有匹配的工作区资源</p>
            ) : !machines.length && (!remoteActive || !remote?.devices.length) && !projects.length && !hasQuery ? (
              <p className="rail-hint">前往「设备」接入电脑。</p>
            ) : null}
          </>
        )}
      </div>

      {onCollapse ? (
        <footer className="rail-account">
          <Button
            variant="quiet"
            className="icon-button rail-collapse"
            aria-label={collapsed ? '展开工作区导航' : '收起工作区导航'}
            title={collapsed ? '展开工作区导航' : '收起工作区导航'}
            onClick={onCollapse}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </Button>
        </footer>
      ) : null}

      {onCollapse && !collapsed ? (
        <div
          className={`rail-resizer${resizing ? ' is-dragging' : ''}`}
          role="separator"
          aria-orientation="vertical"
          aria-label="调整工作区导航宽度"
          aria-valuenow={railWidth}
          aria-valuemin={RAIL_MIN_WIDTH}
          aria-valuemax={RAIL_MAX_WIDTH}
          tabIndex={0}
          onPointerDown={startResize}
          onDoubleClick={() => commitRailWidth(RAIL_DEFAULT_WIDTH)}
          onKeyDown={handleResizerKeyDown}
        />
      ) : null}
    </aside>
  )
}
