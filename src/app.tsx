import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { LazyBoundary, lazyRetryable } from './lazy-boundary'
import type { DragEvent as ReactDragEvent, ReactNode } from 'react'
import { AppWindow, ArrowLeft, ArrowRight, ExternalLink, Layers, LayoutDashboard, LogOut, Menu, Plus, Settings2, SquarePen, Ticket, X } from 'lucide-react'
import { ApiError, ConversationStartError, PlatformApi, sessionAttachmentUrl } from './api'
import type {
  AuthStatus,
  Case,
  ComposerAttachmentItem,
  CreateResidentAgentInput,
  CreateWorkspaceInput,
  DecideCaseInput,
  HandoffCaseInput,
  Machine,
  MessageInput,
  MessageReference,
  OpenSession,
  Project,
  ProjectDetail,
  ResidentAgent,
  ResidentAgentScope,
  ResourceActivityData,
  SendMessageResult,
  Session,
  SessionEvent,
  StartConversationInput,
  SystemSettings,
  UpdateResidentAgentInput,
  User,
  Workspace,
} from './types'
import type { CloudSkillSummary } from './cloud-skill-contract'
import { buildCloudSkillTokens, canCreateProjectSession, canManageProject, consumeInviteFragment, mergeComposerTokens } from './composer-helpers'
import { catalogAutoRefreshSignal, isClusterOwner } from './catalog-status'
import { catalogCacheKey, useCatalogCache } from './use-catalog-cache'
import { useComposerReferences } from './use-composer-references'
import { useWindowSync } from './use-window-sync'
import { useWorkspaceDnd } from './use-workspace-dnd'
import { errorMessage, usePlatform } from './use-platform'
import { useSessionUnread } from './use-session-unread'
import { ToastProvider, useToast } from './toast'
import { ActionMenu, Button, ConfirmDialog, DiscardConfirmDialog, GlobalTitleTooltipBridge, Modal, Notice, Tooltip } from './ui'
import { UIButton } from '@/components/ui'
import type { ActionMenuItem } from './ui'
import { PrimaryNavigation } from './primary-navigation'
import type { PrimarySection } from './primary-navigation'
import { AccountProfileHeader, AvatarEditorModal } from './account-avatar'
import type { ScriptsFocusTarget } from './scripts-workspace'
import type { ScriptRun, ScriptSummary } from './script-contract'
import { ModelPreferencesProvider } from './model-preferences'
import { latestErrorSequence } from './session-state'
import { AuthEntryPage } from './auth-page'
import { Conversation, HandoffSessionModal, SaveMemoryDialog } from './conversation'
import { parseEmailActionTokenFromLocation, parseMessageSelectionFromSearch } from './message-contract'
import type { MessageChannel } from './message-contract'
import { CaseDetailModal } from './case-ledger-panel'
import { CaseHandoffModal, extractSessionCaseHandoffIds, sessionNeedsCaseRefresh } from './case-handoff-modal'
import { SessionShareModal } from './session-share-modal'
import {
  EmailActionRouteView,
  ModuleLoadingFallback,
  PublicSessionShareRouteView,
  PublicTableShareRouteView,
} from './app-public-routes'
import {
  AccountBoundaryGate,
  AppDangerConfirmDialogs,
  ProjectLoader,
  SessionCatalogLoader,
  SessionLivePane,
} from './app-shell-helpers'
import { ConnectionDialog, EnrollmentDialog, MachineDialog } from './dialogs'
import type { DeviceResource } from './machine-view'
import type { DriveFocusTarget, MemoryFocusTarget, TableFocusTarget } from './memory-workspace'
import { NewConversationPage } from './new-conversation'
import type { NewConversationSnapshot } from './new-conversation'
import { Overview } from './overview'
import { WorkspaceCanvas } from './workspace-canvas'
import { WorkspaceRail } from './workspace-rail'
import { ResidentAgentModal, RolloverResidentAgentModal } from './resident-agent-modal'
import type { ResidentAgentSubmitOptions } from './resident-agent-modal'
import { bootstrapProjectResidentTeam } from './resident-agent-bootstrap'
import { useRemoteWorkspace } from './use-remote-workspace'
import { RemoteDialogs } from './remote-settings'
import { KubernetesPane } from './kubernetes-workspace'
import { buildRemoteWindowUrl, parseRemoteWindow } from './remote-navigation'

export {
  catalogCacheKey,
  mergeBaseCatalogResult,
  mergeModelCatalogResult,
  pruneModelStatesAfterBase,
} from './use-catalog-cache'

const AccountTokensPanel = lazyRetryable(() => import('./account-tokens-panel').then((m) => ({ default: m.AccountTokensPanel })))
const ConfigurationWorkspace = lazyRetryable(() => import('./configuration-workspace').then((m) => ({ default: m.ConfigurationWorkspace })))
const DeviceWorkspace = lazyRetryable(() => import('./device-workspace').then((m) => ({ default: m.DeviceWorkspace })))
const ScriptsWorkspace = lazyRetryable(() => import('./scripts-workspace').then((m) => ({ default: m.ScriptsWorkspace })))
const ScriptRunPane = lazyRetryable(() => import('./script-run-console').then((m) => ({ default: m.ScriptRunPane })))
const MemorySplitPane = lazyRetryable(() => import('./workspace-resource-panes').then((m) => ({ default: m.MemorySplitPane })))
const TableSplitPane = lazyRetryable(() => import('./workspace-resource-panes').then((m) => ({ default: m.TableSplitPane })))
const MachineView = lazyRetryable(() => import('./machine-view').then((m) => ({ default: m.MachineView })))
const MemoryWorkspace = lazyRetryable(() => import('./memory-workspace').then((m) => ({ default: m.MemoryWorkspace })))
const ProjectView = lazyRetryable(() => import('./project-view').then((m) => ({ default: m.ProjectView })))
const CreateProjectModal = lazyRetryable(() => import('./project-view').then((m) => ({ default: m.CreateProjectModal })))
const AcceptInviteModal = lazyRetryable(() => import('./project-view').then((m) => ({ default: m.AcceptInviteModal })))
const RemoteSessionPane = lazyRetryable(() => import('./remote-session-pane').then((m) => ({ default: m.RemoteSessionPane })))
import type { RemoteResource } from './workspace-state'
import type { RemoteSession as ExternalSession } from './remote-contract'
import {
  activateTab,
  activeWorkspace,
  closePane,
  closeTab,
  computeClosedWorkspace,
  createWorkspaceState,
  detachPaneToTab,
  findMemoryView,
  findProjectView,
  findScriptRunView,
  findSessionView,
  findTableView,
  findRemoteView,
  remoteResourceKey,
  focusPane,
  focusView,
  hasExplicitNewContext,
  movePaneToPane,
  openResource,
  panesOf,
  reorderTabs,
  replacePaneResource,
  replacePaneResourceIfMatch,
  resizeSplit,
  resolveMachineSection,
  workspaceTitleResource,
} from './workspace-state'
import type { OpenPlacement, Pane, PendingLayoutClose, Resource } from './workspace-state'
import {
  buildAccountViewScope,
  hasNonTextDropPayload,
  hasWorkspaceDragType,
  parsePopoutLaunchParams,
} from './workspace-window-sync'
import type { ParsedPopoutLaunch } from './workspace-window-sync'

type AuthPhase = 'checking' | 'unauthenticated' | 'authenticated'
type ModalView = 'connect' | 'enroll' | 'machine' | 'create-project' | 'accept-invite' | 'avatar' | null

export function App({ initialApi }: { initialApi?: PlatformApi } = {}) {
  return (
    <ToastProvider>
      <GlobalTitleTooltipBridge />
      <AppContent initialApi={initialApi} />
    </ToastProvider>
  )
}

const EMPTY_SESSION_ATTACHMENTS: ComposerAttachmentItem[] = []
const EMPTY_CLOUD_SKILLS: readonly CloudSkillSummary[] = []
const EMAIL_ACTION_SESSION_KEY = 'aibuilder.pendingEmailActionToken'

function readPendingEmailActionToken(): string | null {
  const fromLoc = parseEmailActionTokenFromLocation(window.location.pathname, window.location.search)
  if (fromLoc) return fromLoc
  try {
    return window.sessionStorage.getItem(EMAIL_ACTION_SESSION_KEY)?.trim() || null
  } catch {
    return null
  }
}

function writePendingEmailActionToken(token: string | null) {
  try {
    if (token) window.sessionStorage.setItem(EMAIL_ACTION_SESSION_KEY, token)
    else window.sessionStorage.removeItem(EMAIL_ACTION_SESSION_KEY)
  } catch {
    // Ignore storage unavailability.
  }
}

function AppContent({ initialApi }: { initialApi?: PlatformApi } = {}) {
  const toast = useToast()
  const [api, setApi] = useState<PlatformApi>(() => initialApi ?? new PlatformApi())
  const accountBoundary = useSyncExternalStore(api.subscribeAccountBoundary, () => api.accountBoundary, () => api.accountBoundary)
  const accountLocked = Boolean(api.currentUser && !api.accountVerified)
  const [identityKey, setIdentityKey] = useState(() => api.identityKey)
  const [profileOverride, setProfileOverride] = useState<{ key: string; user: User } | null>(null)
  const activeUser = profileOverride?.key === identityKey ? profileOverride.user : api.currentUser
  const [authPhase, setAuthPhase] = useState<AuthPhase>(() => (api.hasLegacyCredential || api.currentUser ? 'authenticated' : 'checking'))
  const [cloudSkillCatalog, setCloudSkillCatalog] = useState<{ identity: string; skills: CloudSkillSummary[] } | null>(null)
  const cloudSkillsEnabled = authPhase === 'authenticated' && !accountLocked && Boolean(activeUser)
  const cloudSkills = cloudSkillsEnabled && cloudSkillCatalog?.identity === identityKey ? cloudSkillCatalog.skills : EMPTY_CLOUD_SKILLS
  const setCloudSkills = useCallback((skills: CloudSkillSummary[]) => {
    if (api.identityKey === identityKey) setCloudSkillCatalog({ identity: identityKey, skills })
  }, [api, identityKey])
  const refreshCloudSkills = useCallback(() => {
    if (!cloudSkillsEnabled) return
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    void api.cloudSkills(signal).then(({ skills }) => {
      if (!signal.aborted && api.identityKey === expectedIdentity) {
        setCloudSkillCatalog({ identity: expectedIdentity, skills })
      }
    }).catch(() => {
      // Keep current cloud skill catalog if transient refresh fails.
    })
  }, [api, cloudSkillsEnabled])
  useEffect(() => {
    if (!cloudSkillsEnabled) {
      setCloudSkillCatalog(null)
      return
    }
    const controller = new AbortController()
    void api.cloudSkills(controller.signal).then(({ skills }) => {
      if (!controller.signal.aborted && api.identityKey === identityKey) {
        setCloudSkillCatalog(current => current?.identity === identityKey ? current : { identity: identityKey, skills })
      }
    }).catch(caught => {
      if (!controller.signal.aborted && api.identityKey === identityKey) toast.error(`无法加载云端 Skill 补全。 ${errorMessage(caught)}`)
    })
    return () => controller.abort()
  }, [api, identityKey, cloudSkillsEnabled, toast])
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null)
  const [authStatusError, setAuthStatusError] = useState<string | null>(null)
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() => consumeInviteFragment())
  const [publicShareToken, setPublicShareToken] = useState<string | null>(() => new URLSearchParams(window.location.search).get('share')?.trim() || null)
  const [publicTableShareToken, setPublicTableShareToken] = useState<string | null>(() => new URLSearchParams(window.location.search).get('tableShare')?.trim() || null)
  const [emailActionToken, setEmailActionToken] = useState<string | null>(() => readPendingEmailActionToken())
  const [emailActionAwaitingLogin, setEmailActionAwaitingLogin] = useState(false)
  const [authCheckRevision, setAuthCheckRevision] = useState(0)
  const [popoutLaunch, setPopoutLaunch] = useState<ParsedPopoutLaunch>(() => parsePopoutLaunchParams(window.location.search))

  const [view, setView] = useState<ModalView>(null)
  const [enrollInitialMode, setEnrollInitialMode] = useState<'node' | 'k8s-node' | 'cluster'>('node')
  const [section, setSection] = useState<PrimarySection>(() => (parseMessageSelectionFromSearch(window.location.search) ? 'information' : 'workspace'))
  const [visitedSections, setVisitedSections] = useState<ReadonlySet<PrimarySection>>(() => new Set(parseMessageSelectionFromSearch(window.location.search) ? ['workspace', 'information'] : ['workspace']))
  const [deviceResource, setDeviceResource] = useState<DeviceResource>({ kind: 'machines' })
  const [configurationDirty, setConfigurationDirty] = useState(false)
  const [scriptsDirty, setScriptsDirty] = useState(false)
  const [deviceDirty, setDeviceDirty] = useState(false)
  const [memoryDirty, setMemoryDirty] = useState(false)
  const [memorySaveDirty, setMemorySaveDirty] = useState(false)
  const [scriptsFocusTarget, setScriptsFocusTarget] = useState<ScriptsFocusTarget | null>(null)
  const [scriptRunTitles, setScriptRunTitles] = useState<Record<string, string>>({})
  const [tablePaneTitles, setTablePaneTitles] = useState<Record<string, string>>({})
  const [memoryPaneTitles, setMemoryPaneTitles] = useState<Record<string, string>>({})
  const [projectScriptsByProject, setProjectScriptsByProject] = useState<Record<string, ScriptSummary[]>>({})
  const [projectScriptsLoading, setProjectScriptsLoading] = useState<Record<string, boolean>>({})
  const [projectCasesByProject, setProjectCasesByProject] = useState<Record<string, Case[]>>({})
  const [projectCasesLoading, setProjectCasesLoading] = useState<Record<string, boolean>>({})
  const [projectCasesError, setProjectCasesError] = useState<Record<string, string | null>>({})
  const [sessionCasesBySession, setSessionCasesBySession] = useState<Record<string, Case[]>>({})
  const [caseHandoffTarget, setCaseHandoffTarget] = useState<{ sessionId: string; upToSequence?: number; initialObjective?: string } | null>(null)
  const [inspectCaseTarget, setInspectCaseTarget] = useState<{ caseId: string; initialCase?: Case | null } | null>(null)
  const [dutyModalScripts, setDutyModalScripts] = useState<ScriptSummary[]>([])
  const [dutyModalChannels, setDutyModalChannels] = useState<MessageChannel[]>([])
  const [memorySaveTarget, setMemorySaveTarget] = useState<{ sessionId: string; initialContent?: string; nonce: number } | null>(null)
  const memorySaveNonceRef = useRef(0)
  const [shareSessionId, setShareSessionId] = useState<string | null>(null)
  const [optimisticShared, setOptimisticShared] = useState<Record<string, boolean>>({})
  const [sharedOpenState, setSharedOpenState] = useState<Record<string, 'opening' | 'ready' | { error: string }>>({})
  const [retainedSharedSessions, setRetainedSharedSessions] = useState<Record<string, Session>>({})
  const [handoffTarget, setHandoffTarget] = useState<{ sessionId: string; initialPrompt?: string; upToSequence?: number } | null>(null)
  const [pendingAccountAction, setPendingAccountAction] = useState<'logout' | 'connect' | null>(null)
  const [pendingLayoutClose, setPendingLayoutClose] = useState<PendingLayoutClose | null>(null)
  const [workspace, setWorkspace] = useState(createWorkspaceState)
  const [remoteLaunch, setRemoteLaunch] = useState(() => parseRemoteWindow(window.location.search))
  const [railCollapsed, setRailCollapsed] = useState(false)
  const [mobileRail, setMobileRail] = useState(false)
  const [machineId, setMachineId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [newDrafts, setNewDrafts] = useState<Record<string, string>>({})
  const [newComposeByPane, setNewComposeByPane] = useState<Record<string, NewConversationSnapshot>>({})
  const [submittingPanes, setSubmittingPanes] = useState<Record<string, boolean>>({})
  const [paneSubmitErrors, setPaneSubmitErrors] = useState<Record<string, string>>({})
  const [sessionDrafts, setSessionDrafts] = useState<Record<string, string>>({})
  const [sessionAttachments, setSessionAttachments] = useState<Record<string, ComposerAttachmentItem[]>>({})
  const [sessionModels, setSessionModels] = useState<Record<string, string>>({})
  const [sessionNativeChoices, setSessionNativeChoices] = useState<Record<string, NonNullable<NewConversationSnapshot['nativeChoices']>>>({})
  const [sessionStartErrors, setSessionStartErrors] = useState<Record<string, string>>({})
  const [startingSessions, setStartingSessions] = useState<Record<string, boolean>>({})
  const [optimisticSessions, setOptimisticSessions] = useState<Record<string, Session>>({})
  const [optimisticAutoApprove, setOptimisticAutoApprove] = useState<Record<string, boolean>>({})
  const [answered, setAnswered] = useState<Record<string, ReadonlySet<string>>>({})

  const [projects, setProjects] = useState<Project[]>([])
  const [projectsError, setProjectsError] = useState<string | null>(null)
  const [workspacesById, setWorkspacesById] = useState<Record<string, Workspace>>({})
  const [workspacesLoading, setWorkspacesLoading] = useState(false)
  const workspaceList = useMemo(() => Object.values(workspacesById), [workspacesById])
  const [residentAgents, setResidentAgents] = useState<ResidentAgent[]>([])
  const [residentAgentModal, setResidentAgentModal] = useState<
    | { mode: 'create'; scope: ResidentAgentScope; projectId?: string; parentAgentId?: string }
    | { mode: 'edit'; agent: ResidentAgent }
    | null
  >(null)
  const [rolloverAgentTarget, setRolloverAgentTarget] = useState<ResidentAgent | null>(null)
  const [deleteAgentTarget, setDeleteAgentTarget] = useState<ResidentAgent | null>(null)
  const [deletingAgent, setDeletingAgent] = useState(false)
  const [deleteSessionTarget, setDeleteSessionTarget] = useState<Session | null>(null)
  const [deletingSession, setDeletingSession] = useState(false)
  const [purgeArchivedTargets, setPurgeArchivedTargets] = useState<Session[] | null>(null)
  const [purgingArchived, setPurgingArchived] = useState(false)
  const [projectDetails, setProjectDetails] = useState<Record<string, ProjectDetail>>({})
  const [projectDetailLoading, setProjectDetailLoading] = useState<Record<string, boolean>>({})
  const [projectDetailErrors, setProjectDetailErrors] = useState<Record<string, string | null>>({})
  const [memoryFocusTarget, setMemoryFocusTarget] = useState<MemoryFocusTarget | null>(null)
  const [tableFocusTarget, setTableFocusTarget] = useState<TableFocusTarget | null>(null)
  const [driveFocusTarget, setDriveFocusTarget] = useState<DriveFocusTarget | null>(null)
  const inFlightStartUrlsRef = useRef<Map<string, number>>(new Map())

  const identityAbortRef = useRef<AbortController>(new AbortController())
  const projectFlightRef = useRef<Set<string>>(new Set())
  const projectLoadedRef = useRef<Set<string>>(new Set())
  const sharedOpenInFlightRef = useRef<Set<string>>(new Set())
  const trackedSharedIdsRef = useRef<Set<string>>(new Set())
  const openSessionIdSetRef = useRef<ReadonlySet<string>>(new Set())
  const submittingPaneLocksRef = useRef<Set<string>>(new Set())
  const machinesRef = useRef<Machine[]>([])
  const sessionsRef = useRef<Session[]>([])
  const workspaceRef = useRef(workspace)
  workspaceRef.current = workspace
  const newDraftsRef = useRef(newDrafts)
  newDraftsRef.current = newDrafts
  const newComposeRef = useRef(newComposeByPane)
  newComposeRef.current = newComposeByPane
  const sessionDraftsRef = useRef(sessionDrafts)
  sessionDraftsRef.current = sessionDrafts
  const sessionAttachmentsRef = useRef(sessionAttachments)
  sessionAttachmentsRef.current = sessionAttachments
  const unsavedWorkRef = useRef(false)
  const explicitWindowCloseRef = useRef(false)
  const paneRevisionRef = useRef<Map<string, number>>(new Map())
  const draftRevisionRef = useRef<Map<string, number>>(new Map())
  const sessionModelRevisions = useRef<Map<string, string>>(new Map())
  const lastResidentSyncSigRef = useRef('')
  const clearMovingPaneIfRemovedRef = useRef<(removed: ReadonlySet<string>) => void>(() => {})

  const catalog = useCatalogCache({
    api,
    authPhase,
    identityAbortRef,
    machinesRef,
    sessionsRef,
  })
  const { catalogCache, ensureCatalog, runInspect, cancelInspect, reset: resetCatalog } = catalog

  const bumpPaneRevision = useCallback((paneId: string) => {
    paneRevisionRef.current.set(paneId, (paneRevisionRef.current.get(paneId) ?? 0) + 1)
  }, [])

  const revokeBlobUrlIfUnused = useCallback((
    url: string | undefined,
    exclude?: { paneIds?: ReadonlySet<string>; sessionIds?: ReadonlySet<string> },
  ) => {
    if (!url || !url.startsWith('blob:') || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return
    if ((inFlightStartUrlsRef.current.get(url) ?? 0) > 0) return
    for (const [pid, snap] of Object.entries(newComposeRef.current)) {
      if (exclude?.paneIds?.has(pid)) continue
      if (snap.attachments?.some((att) => att.previewUrl === url)) return
    }
    for (const [sid, list] of Object.entries(sessionAttachmentsRef.current)) {
      if (exclude?.sessionIds?.has(sid)) continue
      if (list.some((att) => att.previewUrl === url)) return
    }
    URL.revokeObjectURL(url)
  }, [])

  const cleanupRemovedPanes = useCallback((paneIds: readonly string[]) => {
    if (!paneIds.length) return
    const removed = new Set(paneIds)
    clearMovingPaneIfRemovedRef.current(removed)
    for (const id of removed) {
      paneRevisionRef.current.delete(id)
      draftRevisionRef.current.delete(id)
    }
    setNewDrafts((current) => {
      if (!paneIds.some((id) => id in current)) return current
      const next = { ...current }
      for (const id of removed) delete next[id]
      return next
    })
    const prevCompose = newComposeRef.current
    if (paneIds.some((id) => id in prevCompose)) {
      const nextCompose = { ...prevCompose }
      const candidateUrls = new Set<string>()
      for (const id of removed) {
        for (const att of prevCompose[id]?.attachments ?? []) {
          if (att.previewUrl?.startsWith('blob:')) candidateUrls.add(att.previewUrl)
        }
        delete nextCompose[id]
      }
      newComposeRef.current = nextCompose
      setNewComposeByPane((current) => {
        if (!paneIds.some((id) => id in current)) return current
        const next = { ...current }
        for (const id of removed) delete next[id]
        return next
      })
      for (const url of candidateUrls) {
        revokeBlobUrlIfUnused(url, { paneIds: removed })
      }
    }
    setPaneSubmitErrors((current) => {
      const next = { ...current }
      for (const id of removed) delete next[id]
      return next
    })
  }, [revokeBlobUrlIfUnused])

  useEffect(() => {
    if (api.hasLegacyCredential) {
      setAuthPhase('authenticated')
      setAuthStatusError(null)
      return
    }
    const controller = new AbortController()
    let active = true
    setAuthPhase(api.currentUser ? 'authenticated' : 'checking')
    setAuthStatusError(null)

    void Promise.all([
      api.authStatus(controller.signal).then((status) => {
        if (active) setAuthStatus(status)
      }).catch((caught) => {
        if (active && !controller.signal.aborted) setAuthStatusError(errorMessage(caught))
      }),
      api.me(controller.signal).then(() => {
        if (active) setAuthPhase('authenticated')
      }).catch((caught) => {
        if (!active || controller.signal.aborted) return
        if (caught instanceof ApiError && caught.code === 'AUTH_RECHECK_REQUIRED' && api.currentUser) return
        if (caught instanceof ApiError && caught.status === 401) {
          setAuthPhase('unauthenticated')
        } else {
          setAuthPhase('unauthenticated')
          setAuthStatusError((prev) => prev ?? errorMessage(caught))
        }
      }),
    ])

    return () => {
      active = false
      controller.abort()
    }
  }, [api, authCheckRevision])

  const isPopoutMode = popoutLaunch.mode === 'session' || popoutLaunch.mode === 'invalid'
  const popoutSessionId = popoutLaunch.mode === 'session' ? popoutLaunch.sessionId : null

  const active = activeWorkspace(workspace)
  const selected = panesOf(active.root).find((pane) => pane.id === active.focusedPaneId)?.resource
  const workspaceSelectedId = selected?.kind === 'session' ? selected.sessionId : null
  const effectiveSelectedSessionId = isPopoutMode ? popoutSessionId : workspaceSelectedId
  const subscribedIds = useMemo(() => {
    if (isPopoutMode) return popoutSessionId ? [popoutSessionId] : []
    return workspace.tabs.flatMap((tab) =>
      panesOf(tab.root).flatMap((pane) => (pane.resource.kind === 'session' ? [pane.resource.sessionId] : [])),
    )
  }, [isPopoutMode, popoutSessionId, workspace.tabs])
  const openSessionIdSet = useMemo(() => new Set(subscribedIds), [subscribedIds])
  openSessionIdSetRef.current = openSessionIdSet
  const readySharedSessionIds = useMemo(
    () => Object.entries(sharedOpenState).filter(([, state]) => state === 'ready').map(([id]) => id),
    [sharedOpenState],
  )
  const pollableSubscribedIds = useMemo(
    () => subscribedIds.filter((id) => {
      const state = sharedOpenState[id]
      return !(typeof state === 'object' && state !== null && 'error' in state)
    }),
    [subscribedIds, sharedOpenState],
  )
  const pollableSelectedSessionId = effectiveSelectedSessionId && pollableSubscribedIds.includes(effectiveSelectedSessionId)
    ? effectiveSelectedSessionId
    : null
  const foregroundSessionIds = useMemo(() => isPopoutMode ? popoutSessionId ? [popoutSessionId] : [] : section === 'workspace' ? panesOf(active.root).flatMap(pane => pane.resource.kind === 'session' ? [pane.resource.sessionId] : []) : [], [isPopoutMode, popoutSessionId, section, active.root])

  const handleShareExpired = useCallback((sessionId: string) => {
    api.clearShareViewToken(sessionId)
    setRetainedSharedSessions((current) => {
      if (!(sessionId in current)) return current
      const next = { ...current }
      delete next[sessionId]
      return next
    })
    setSharedOpenState((current) => ({
      ...current,
      [sessionId]: { error: '无法打开共享会话：此分享已达最大阅读次数、已过期或已被撤销。' },
    }))
  }, [api])

  const liveApi = !publicShareToken && !publicTableShareToken && !emailActionToken && authPhase === 'authenticated' ? api : null
  const platform = usePlatform(
    liveApi,
    pollableSelectedSessionId,
    pollableSubscribedIds,
    accountLocked,
    foregroundSessionIds,
    { readySharedSessionIds, onShareExpired: handleShareExpired },
  )

  const isSiteAdmin = Boolean(!api.hasLegacyCredential && activeUser?.isSiteAdmin)
  const [systemSettingsState, setSystemSettingsState] = useState<{ identity: string; settings: SystemSettings } | null>(null)
  const devicesVisited = visitedSections.has('devices')
  const nodeTargetVersion = systemSettingsState?.identity === identityKey
    ? systemSettingsState.settings.nodeUpdate.targetVersion.trim()
    : ''

  useEffect(() => {
    if (!isSiteAdmin || authPhase !== 'authenticated' || accountLocked || !devicesVisited) return
    const expectedIdentity = api.identityKey
    const controller = new AbortController()
    void api.systemSettings(controller.signal).then(({ settings }) => {
      if (!controller.signal.aborted && api.identityKey === expectedIdentity) {
        setSystemSettingsState({ identity: expectedIdentity, settings })
      }
    }).catch(() => {
      // Non-blocking: older controllers or transient errors simply omit targetVersion comparison.
    })
    return () => controller.abort()
  }, [api, isSiteAdmin, authPhase, accountLocked, devicesVisited, section])

  const handleSystemSettingsChanged = useCallback((settings: SystemSettings) => {
    if (api.identityKey === identityKey) {
      setSystemSettingsState({ identity: identityKey, settings })
    }
  }, [api, identityKey])

  const handleUpdateMachine = useCallback(async (machine: Machine) => {
    try {
      const res = await api.updateMachine(machine.id, nodeTargetVersion ? { version: nodeTargetVersion } : {})
      const target = res.version || nodeTargetVersion
      toast.success(`已向「${machine.name}」下发更新任务${target ? `（${target}）` : ''}。`)
      void platform.refresh().catch(() => {})
    } catch (caught) {
      toast.error(errorMessage(caught))
    }
  }, [api, nodeTargetVersion, platform, toast])

  const handleBatchUpdateMachines = useCallback(async (machineIds: string[]) => {
    try {
      const res = await api.updateMachinesBatch({
        ...(machineIds.length > 0 ? { machineIds } : {}),
        ...(nodeTargetVersion ? { version: nodeTargetVersion } : {}),
      })
      const queuedCount = res.queued.length
      const skippedCount = res.skipped.length
      const failedCount = res.failed.length
      if (queuedCount > 0 && failedCount === 0) {
        toast.success(`已向 ${queuedCount} 台落后节点下发更新任务${skippedCount > 0 ? `（跳过 ${skippedCount} 台）` : ''}。`)
      } else if (queuedCount > 0 && failedCount > 0) {
        toast.info(`已排队 ${queuedCount} 台，${failedCount} 台失败${skippedCount > 0 ? `，跳过 ${skippedCount} 台` : ''}。`)
      } else if (failedCount > 0) {
        toast.error(`批量更新失败：${res.failed[0]?.error || `${failedCount} 台节点未能下发更新。`}`)
      } else {
        toast.info('当前没有需要下发更新的节点。')
      }
      void platform.refresh().catch(() => {})
    } catch (caught) {
      toast.error(errorMessage(caught))
    }
  }, [api, nodeTargetVersion, platform, toast])

  useEffect(() => {
    if (api.hasLegacyCredential || authPhase !== 'authenticated' || accountLocked || !activeUser?.id) return
    const currentUserId = activeUser.id
    for (const id of openSessionIdSet) {
      const session = platform.sessions.find((item) => item.id === id)
      if (!session || !session.ownerId || session.ownerId === currentUserId) continue
      if (sharedOpenState[id] === 'ready') {
        setRetainedSharedSessions((current) => (current[id] === session ? current : { ...current, [id]: session }))
        continue
      }
      if (sharedOpenState[id] !== undefined || sharedOpenInFlightRef.current.has(id)) continue
      sharedOpenInFlightRef.current.add(id)
      trackedSharedIdsRef.current.add(id)
      setRetainedSharedSessions((current) => (current[id] === session ? current : { ...current, [id]: session }))
      setSharedOpenState((current) => (id in current ? current : { ...current, [id]: 'opening' }))
      const expectedIdentity = api.identityKey
      void api.openSharedSession(id)
        .then(() => {
          if (api.identityKey !== expectedIdentity) return
          if (!openSessionIdSetRef.current.has(id)) {
            api.clearShareViewToken(id)
            return
          }
          setSharedOpenState((current) => ({ ...current, [id]: 'ready' }))
        })
        .catch((caught) => {
          if (api.identityKey !== expectedIdentity) return
          if (!openSessionIdSetRef.current.has(id)) return
          const msg = caught instanceof ApiError && (caught.status === 410 || caught.code === 'SHARE_EXPIRED')
            ? '无法打开共享会话：此分享已达最大阅读次数、已过期或已被撤销。'
            : `无法打开共享会话：${errorMessage(caught)}`
          setSharedOpenState((current) => ({ ...current, [id]: { error: msg } }))
        })
        .finally(() => {
          sharedOpenInFlightRef.current.delete(id)
        })
    }
  }, [api, authPhase, accountLocked, activeUser?.id, openSessionIdSet, platform.sessions, sharedOpenState])

  useEffect(() => {
    const closed: string[] = []
    for (const id of trackedSharedIdsRef.current) {
      if (!openSessionIdSet.has(id)) closed.push(id)
    }
    if (!closed.length) return
    for (const id of closed) {
      trackedSharedIdsRef.current.delete(id)
      api.clearShareViewToken(id)
    }
    setSharedOpenState((current) => {
      let changed = false
      const next = { ...current }
      for (const id of closed) {
        if (id in next) { delete next[id]; changed = true }
      }
      return changed ? next : current
    })
    setRetainedSharedSessions((current) => {
      let changed = false
      const next = { ...current }
      for (const id of closed) {
        if (id in next) { delete next[id]; changed = true }
      }
      return changed ? next : current
    })
  }, [api, openSessionIdSet])

  const remote = useRemoteWorkspace(liveApi, platform.machines, !publicShareToken && !publicTableShareToken && !accountLocked && (section === 'workspace' || section === 'devices'))
  useEffect(() => {
    if (!remote.enabled) return
    if (remoteLaunch.resource) { setWorkspace(current => openResource(current, remoteLaunch.resource!)); setRemoteLaunch({}); const url = new URL(window.location.href); url.searchParams.delete('view'); url.searchParams.delete('resource'); window.history.replaceState(null, '', url) }
    else if (remoteLaunch.invalid) { toast.error('远程工作区链接无效，请从资源列表重新打开。'); setRemoteLaunch({}) }
  }, [remote.enabled, remoteLaunch, toast])
  const allSessions = useMemo(() => {
    const byId = new Map<string, Session>()
    for (const session of platform.sessions) byId.set(session.id, session)
    for (const [id, session] of Object.entries(retainedSharedSessions)) {
      if (!byId.has(id) && openSessionIdSet.has(id) && api.getShareViewToken(id)) {
        byId.set(id, session)
      }
    }
    for (const [id, session] of Object.entries(optimisticSessions)) {
      if (!byId.has(id)) byId.set(id, session)
    }
    return [...byId.values()]
      .map((session) =>
        session.id in optimisticAutoApprove
          ? { ...session, autoApprove: optimisticAutoApprove[session.id] }
          : session,
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }, [platform.sessions, retainedSharedSessions, openSessionIdSet, api, optimisticSessions, optimisticAutoApprove])
  machinesRef.current = platform.machines
  sessionsRef.current = allSessions

  const selectSection = useCallback((next: PrimarySection) => {
    setSection(next)
    setVisitedSections((current) => (current.has(next) ? current : new Set([...current, next])))
    setMobileRail(false)
  }, [])

  const isDisposableNewPane = useCallback((pane: Pane | undefined): boolean => {
    if (!pane || pane.resource.kind !== 'new') return false
    if (hasExplicitNewContext(pane.resource)) return false
    if (submittingPaneLocksRef.current.has(pane.id)) return false
    if (newDraftsRef.current[pane.id]?.trim()) return false
    const snap = newComposeRef.current[pane.id]
    if (
      snap &&
      (snap.projectId ||
        snap.machineId ||
        snap.harnessId ||
        snap.cwd ||
        snap.modelId ||
        (snap.attachments?.length ?? 0) > 0 ||
        Object.keys(snap.nativeChoices?.values ?? {}).length > 0)
    ) {
      return false
    }
    return true
  }, [])

  const open = useCallback((resource: Resource, placement?: OpenPlacement) => {
    if (resource.kind === 'machine' || resource.kind === 'machines') {
      setDeviceResource(resource.kind === 'machine' ? { ...resource, section: resolveMachineSection(resource.section) } : resource)
      selectSection('devices')
      return
    }

    const currentWorkspace = workspaceRef.current
    if (!placement && remoteResourceKey(resource)) {
      const existing = findRemoteView(currentWorkspace, resource as RemoteResource)
      if (existing) {
        setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
        selectSection('workspace')
        setMobileRail(false)
        return
      }
    }
    if (!placement) {
      if (resource.kind === 'session') {
        const existing = findSessionView(currentWorkspace, resource.sessionId)
        if (existing) {
          setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
          selectSection('workspace')
          setMobileRail(false)
          return
        }
      } else if (resource.kind === 'project') {
        const existing = findProjectView(currentWorkspace, resource.projectId)
        if (existing) {
          setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
          selectSection('workspace')
          setMobileRail(false)
          return
        }
      } else if (resource.kind === 'script-run') {
        const existing = findScriptRunView(currentWorkspace, resource.runId)
        if (existing) {
          setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
          selectSection('workspace')
          setMobileRail(false)
          return
        }
      } else if (resource.kind === 'table') {
        const existing = findTableView(currentWorkspace, resource.tableId)
        if (existing) {
          setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
          selectSection('workspace')
          setMobileRail(false)
          return
        }
      } else if (resource.kind === 'memory') {
        const existing = findMemoryView(currentWorkspace, resource.memoryId)
        if (existing) {
          setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
          selectSection('workspace')
          setMobileRail(false)
          return
        }
      }
    }

    let targetPlacement: OpenPlacement = section === 'workspace' ? (placement ?? 'focused') : 'tab'
    if (targetPlacement === 'focused') {
      const currentActive = activeWorkspace(currentWorkspace)
      const currentPanes = panesOf(currentActive.root)
      const focusedPane = currentPanes.find((pane) => pane.id === currentActive.focusedPaneId) ?? currentPanes[0]
      if (focusedPane && focusedPane.resource.kind === 'new' && !isDisposableNewPane(focusedPane)) {
        targetPlacement = 'tab'
      } else if (focusedPane) {
        bumpPaneRevision(focusedPane.id)
        cleanupRemovedPanes([focusedPane.id])
      }
    }
    setWorkspace((current) => openResource(current, resource, targetPlacement))
    selectSection('workspace')
    setMobileRail(false)
  }, [bumpPaneRevision, cleanupRemovedPanes, isDisposableNewPane, section, selectSection])

  const authorizedRemote = useCallback((resource: RemoteResource) => {
    if (!remote.enabled) return false
    if (resource.kind === 'kubernetes') return remote.devices.some((device) => device.id === resource.deviceId && device.type === 'kubernetes')
    return remote.sessions.some((session) => session.id === resource.sessionId && (resource.kind === 'kubernetes-logs' ? session.kind === 'kubernetes_logs' : session.kind !== 'kubernetes_logs'))
  }, [remote.devices, remote.enabled, remote.sessions])

  const references = useComposerReferences({
    api,
    authPhase,
    identityAbortRef,
    machines: platform.machines,
    projects,
    allSessions,
    remoteDevices: remote.devices,
  })
  const {
    memoryScopes,
    ownerCredentials,
    ownerDevices,
    ownerAccountPools,
    availableProjectDevices,
    injectedComposerRef,
    ensureOwnerCredentials,
    ensureOwnerDevices,
    loadOwnerAccountPools,
    loadMemoryCatalog,
    ensureReferenceData,
    uploadComposerAsset,
    ensureWorkspaceFiles,
    searchWorkspaceFiles,
    buildReferenceOptions,
    reset: resetReferences,
  } = references

  const accountViewScope = authPhase === 'authenticated' && !accountLocked
    ? buildAccountViewScope(api.origin, api.currentUser?.id, api.hasLegacyCredential)
    : null
  const dragAccountScope = accountViewScope ?? `local::${identityKey}`
  const popoutDirty = configurationDirty || Object.values(newDrafts).some(Boolean) || Object.values(sessionDrafts).some(Boolean) || Object.values(sessionAttachments).some((list) => list.length > 0)
  const hasReachableNewDraft = useMemo(
    () => !isPopoutMode && workspace.tabs.some((tab) => panesOf(tab.root).some((pane) => pane.resource.kind === 'new' && (Boolean(newDrafts[pane.id]?.trim()) || Boolean(newComposeByPane[pane.id]?.attachments?.length)))),
    [isPopoutMode, workspace.tabs, newDrafts, newComposeByPane],
  )
  const hasUnsavedWork = remote.dirty || configurationDirty || scriptsDirty || deviceDirty || memoryDirty || memorySaveDirty || hasReachableNewDraft || Object.values(sessionDrafts).some((value) => Boolean(value.trim())) || Object.values(sessionAttachments).some((list) => list.length > 0)
  unsavedWorkRef.current = hasUnsavedWork

  const windowSync = useWindowSync({
    api,
    identityKey,
    accountViewScope,
    popoutLaunch,
    setPopoutLaunch,
    isPopoutMode,
    sessions: platform.sessions,
    sessionsLoaded: platform.sessionsLoaded,
    retainedSharedSessions,
    allSessions,
    popoutDirty,
    unsavedWorkRef,
    explicitWindowCloseRef,
    setWorkspace,
    setSection,
    open,
    toast,
  })
  const {
    authorizedPopoutSession,
    managedWindowSession,
    popoutClosePrompt,
    setPopoutClosePrompt,
    popoutHighlight,
    exitPopoutToWorkspace,
    popoutSession,
    clearRemoteViews,
    clearLaunchTimers,
    reset: resetWindowSync,
  } = windowSync

  const dnd = useWorkspaceDnd({
    api,
    activeUser: activeUser ?? null,
    dragAccountScope,
    workspace,
    workspaceRef,
    setWorkspace,
    allSessions,
    projects,
    remoteSessions: remote.sessions,
    remoteDevices: remote.devices,
    authorizedRemote,
    isDisposableNewPane,
    bumpPaneRevision,
    cleanupRemovedPanes,
    newDraftsRef,
    setNewDrafts,
    newComposeRef,
    setNewComposeByPane,
    onInjectReference: references.injectComposerReference,
    toast,
  })
  const {
    activeDrag,
    movingPane,
    tabDropIndex,
    setTabDropIndex,
    activeCanvasDrag,
    cancelMoveMode,
    startWorkspaceDrag,
    endWorkspaceDrag,
    handlePaneDrop,
    handleTabBarDrop,
    handleSplitWithDuplicatePreserve,
    reset: resetDnd,
  } = dnd
  clearMovingPaneIfRemovedRef.current = dnd.clearMovingPaneIfRemoved

  const activeUnreadSessionId = accountLocked || memorySaveTarget || handoffTarget ? null : isPopoutMode
    ? (windowSync.authorizedPopoutSession && !view && !windowSync.popoutClosePrompt ? windowSync.authorizedPopoutSession.id : null)
    : (section === 'workspace' && !view && !mobileRail ? workspaceSelectedId : null)
  const unread = useSessionUnread(liveApi, platform.identityVersion, platform.sessions, platform.sessionsLoaded, platform.eventsBySession, platform.eventHistoryReady, activeUnreadSessionId)

  const resetScopedState = useCallback(() => {
    identityAbortRef.current.abort()
    identityAbortRef.current = new AbortController()
    resetWindowSync()
    resetCatalog()
    resetReferences()
    resetDnd()
    projectFlightRef.current.clear()
    projectLoadedRef.current.clear()
    sharedOpenInFlightRef.current.clear()
    trackedSharedIdsRef.current.clear()
    submittingPaneLocksRef.current.clear()
    paneRevisionRef.current.clear()
    draftRevisionRef.current.clear()
    sessionModelRevisions.current.clear()
    setWorkspace(createWorkspaceState())
    setSection('workspace')
    setVisitedSections(new Set(['workspace']))
    setDeviceResource({ kind: 'machines' })
    setConfigurationDirty(false)
    setScriptsDirty(false)
    setDeviceDirty(false)
    setMemoryDirty(false)
    setMemorySaveDirty(false)
    setScriptsFocusTarget(null)
    setScriptRunTitles({})
    setTablePaneTitles({})
    setMemoryPaneTitles({})
    setProjectScriptsByProject({})
    setProjectScriptsLoading({})
    setProjectCasesByProject({})
    setProjectCasesLoading({})
    setProjectCasesError({})
    setSessionCasesBySession({})
    loadedSessionCaseIdsRef.current.clear()
    seenSessionNoticeCaseKeysRef.current.clear()
    inFlightSessionCaseIdsRef.current.clear()
    lastSessionCaseFetchAtRef.current.clear()
    setCaseHandoffTarget(null)
    setInspectCaseTarget(null)
    setDutyModalScripts([])
    setDutyModalChannels([])
    setMemorySaveTarget(null)
    setShareSessionId(null)
    setOptimisticShared({})
    setSharedOpenState({})
    setRetainedSharedSessions({})
    setHandoffTarget(null)
    setPendingAccountAction(null)
    setPendingLayoutClose(null)
    setMobileRail(false)
    setMachineId(null)
    toast.clear()
    setNewDrafts({})
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      const urlsToRevoke = new Set<string>()
      for (const snap of Object.values(newComposeRef.current)) {
        for (const att of snap.attachments ?? []) {
          if (att.previewUrl?.startsWith('blob:')) urlsToRevoke.add(att.previewUrl)
        }
      }
      for (const list of Object.values(sessionAttachmentsRef.current)) {
        for (const att of list) {
          if (att.previewUrl?.startsWith('blob:')) urlsToRevoke.add(att.previewUrl)
        }
      }
      for (const url of inFlightStartUrlsRef.current.keys()) {
        if (url.startsWith('blob:')) urlsToRevoke.add(url)
      }
      for (const url of urlsToRevoke) URL.revokeObjectURL(url)
    }
    inFlightStartUrlsRef.current.clear()
    newComposeRef.current = {}
    sessionAttachmentsRef.current = {}
    setNewComposeByPane({})
    setSubmittingPanes({})
    setPaneSubmitErrors({})
    setSessionDrafts({})
    setSessionAttachments({})
    setSessionModels({})
    setSessionNativeChoices({})
    setSessionStartErrors({})
    setStartingSessions({})
    setOptimisticSessions({})
    setOptimisticAutoApprove({})
    setAnswered({})
    setProjects([])
    setProjectsError(null)
    setWorkspacesById({})
    setWorkspacesLoading(false)
    setResidentAgents([])
    lastResidentSyncSigRef.current = ''
    setResidentAgentModal(null)
    setRolloverAgentTarget(null)
    setDeleteAgentTarget(null)
    setDeletingAgent(false)
    setDeleteSessionTarget(null)
    setDeletingSession(false)
    setPurgeArchivedTargets(null)
    setPurgingArchived(false)
    setProjectDetails({})
    setProjectDetailLoading({})
    setProjectDetailErrors({})
    setMemoryFocusTarget(null)
    setTableFocusTarget(null)
    setDriveFocusTarget(null)
  }, [resetCatalog, resetDnd, resetReferences, resetWindowSync, toast])

  useEffect(() => {
    setIdentityKey(api.identityKey)
    const unsubscribe = api.subscribeIdentity(() => {
      resetScopedState()
      setIdentityKey(api.identityKey)
      setAuthPhase(api.hasLegacyCredential || api.currentUser ? 'authenticated' : 'unauthenticated')
      setView(null)
    })
    return () => {
      unsubscribe()
    }
  }, [api, resetScopedState])

  useEffect(() => {
    if (unread.warning) toast.warning(unread.warning, { id: 'unread-warning' })
    else toast.dismiss('unread-warning')
  }, [unread.warning, toast])

  useEffect(() => {
    if (isPopoutMode) return
    const tabElement = document.getElementById(`tab-${active.id}`)
    tabElement?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [active.id, isPopoutMode])

  const refreshProjects = useCallback(async () => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential) return
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    try {
      const rawList = await api.projects(signal)
      const list = rawList.filter((item) => !item.isPersonal && item.id !== 'personal')
      if (api.identityKey !== expectedIdentity || signal.aborted) return
      const validIds = new Set(list.map((item) => item.id))
      for (const id of projectLoadedRef.current) {
        if (!validIds.has(id)) projectLoadedRef.current.delete(id)
      }
      setProjects(list)
      setProjectsError(null)
      setProjectDetails((current) => {
        const next: Record<string, ProjectDetail> = {}
        for (const [id, detail] of Object.entries(current)) {
          if (validIds.has(id)) next[id] = detail
        }
        return Object.keys(next).length === Object.keys(current).length ? current : next
      })
      setProjectDetailLoading((current) => {
        const next: Record<string, boolean> = {}
        for (const [id, flag] of Object.entries(current)) {
          if (validIds.has(id)) next[id] = flag
        }
        return Object.keys(next).length === Object.keys(current).length ? current : next
      })
      setProjectDetailErrors((current) => {
        const next: Record<string, string | null> = {}
        for (const [id, err] of Object.entries(current)) {
          if (validIds.has(id)) next[id] = err
        }
        return Object.keys(next).length === Object.keys(current).length ? current : next
      })
    } catch (caught) {
      if (api.identityKey !== expectedIdentity || signal.aborted) return
      if (caught instanceof ApiError && caught.status === 401) {
        void api.me().catch(() => {})
      } else {
        setProjectsError(errorMessage(caught))
      }
    }
  }, [api, authPhase])

  const loadWorkspaces = useCallback(async (params: { projectId?: string; machineId?: string } = {}) => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential) return
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    setWorkspacesLoading(true)
    try {
      const list = await api.listWorkspaces(params, signal)
      if (api.identityKey !== expectedIdentity || signal.aborted) return
      setWorkspacesById((current) => {
        const next: Record<string, Workspace> = {}
        const targetProjectId = params.projectId
        const targetMachineId = params.machineId
        for (const [id, existing] of Object.entries(current)) {
          const matchesMachine = !targetMachineId || existing.machineId === targetMachineId
          const matchesProject = !targetProjectId
            ? true
            : targetProjectId === 'personal'
              ? Boolean(existing.isPersonal || !existing.projectId)
              : existing.projectId === targetProjectId
          if (!(matchesMachine && matchesProject)) {
            next[id] = existing
          }
        }
        for (const ws of list) {
          next[ws.id] = ws
        }
        return next
      })
    } catch {
      // Gracefully keep machine/location fallback when Controller doesn't expose /workspaces yet.
    } finally {
      if (api.identityKey === expectedIdentity && !signal.aborted) {
        setWorkspacesLoading(false)
      }
    }
  }, [api, authPhase])

  const ensurePersonalWorkspace = useCallback(async (machineId: string): Promise<Workspace | null> => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential) return null
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    try {
      const ws = await api.ensurePersonalWorkspace(machineId, signal)
      if (api.identityKey !== expectedIdentity || signal.aborted) return null
      setWorkspacesById((current) => ({ ...current, [ws.id]: ws }))
      return ws
    } catch {
      return null
    }
  }, [api, authPhase])

  const createWorkspaceAction = useCallback(async (input: CreateWorkspaceInput): Promise<Workspace> => {
    const created = await api.createWorkspace(input)
    setWorkspacesById((current) => ({ ...current, [created.id]: created }))
    return created
  }, [api])

  const deleteWorkspaceAction = useCallback(async (workspaceId: string, force = false): Promise<void> => {
    await api.deleteWorkspace(workspaceId, force)
    setWorkspacesById((current) => {
      if (!(workspaceId in current)) return current
      const next = { ...current }
      delete next[workspaceId]
      return next
    })
  }, [api])

  useEffect(() => {
    if (!accountLocked) return
    identityAbortRef.current.abort()
    identityAbortRef.current = new AbortController()
    resetDnd()
    clearRemoteViews()
    clearLaunchTimers()
  }, [accountLocked, clearLaunchTimers, clearRemoteViews, resetDnd])
  useEffect(() => {
    if (!api.currentUser || api.hasLegacyCredential) return
    const verify = () => { if (document.visibilityState !== 'hidden') void api.checkAccountInBackground() }
    window.addEventListener('focus', verify)
    window.addEventListener('pageshow', verify)
    document.addEventListener('visibilitychange', verify)
    return () => { window.removeEventListener('focus', verify); window.removeEventListener('pageshow', verify); document.removeEventListener('visibilitychange', verify) }
  }, [api, identityKey])
  const markConfigurationDirty = useCallback((dirty: boolean) => setConfigurationDirty((current) => (current === dirty ? current : dirty)), [])
  const markScriptsDirty = useCallback((dirty: boolean) => setScriptsDirty((current) => (current === dirty ? current : dirty)), [])
  const markDeviceDirty = useCallback((dirty: boolean) => setDeviceDirty(current => current === dirty ? current : dirty), [])
  const markMemoryDirty = useCallback((dirty: boolean) => setMemoryDirty((current) => current === dirty ? current : dirty), [])
  const markMemorySaveDirty = useCallback((dirty: boolean) => setMemorySaveDirty((current) => current === dirty ? current : dirty), [])
  useEffect(() => {
    if (!hasUnsavedWork) return
    const preventLoss = (event: BeforeUnloadEvent) => { if (!explicitWindowCloseRef.current) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', preventLoss)
    return () => window.removeEventListener('beforeunload', preventLoss)
  }, [hasUnsavedWork])

  const refreshResidentAgents = useCallback(async () => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential) return
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    try {
      const res = await api.listResidentAgents({}, signal)
      if (api.identityKey !== expectedIdentity || signal.aborted) return
      setResidentAgents(res.agents)
    } catch (caught) {
      if (api.identityKey !== expectedIdentity || signal.aborted) return
      if (caught instanceof ApiError && caught.status === 404) {
        setResidentAgents([])
      }
    }
  }, [api, authPhase])

  useEffect(() => {
    if (publicShareToken || authPhase !== 'authenticated' || api.hasLegacyCredential) return
    void refreshProjects()
    void refreshResidentAgents()
  }, [publicShareToken, authPhase, api, identityKey, refreshProjects, refreshResidentAgents])

  useEffect(() => {
    if (publicShareToken || authPhase !== 'authenticated' || api.hasLegacyCredential) return
    const agentsById = new Map(residentAgents.map((agent) => [agent.id, agent]))
    const driftTokens: string[] = []
    for (const session of platform.sessions) {
      if (session.archivedAt || !session.residentAgentId) continue
      const known = agentsById.get(session.residentAgentId)
      if (
        !known ||
        !known.activeSessionId ||
        known.activeSessionId !== session.id ||
        (session.residentEpoch ?? 0) > known.epoch
      ) {
        driftTokens.push(`${session.residentAgentId}:${session.id}:${session.residentEpoch ?? 0}`)
      }
    }
    if (driftTokens.length === 0) return
    const sig = driftTokens.sort().join('|')
    if (sig === lastResidentSyncSigRef.current) return
    lastResidentSyncSigRef.current = sig
    void refreshResidentAgents()
  }, [publicShareToken, authPhase, api, platform.sessions, residentAgents, refreshResidentAgents])

  const loadProject = useCallback((projectId: string, force = false): Promise<void> => {
    if (!projectId || authPhase !== 'authenticated' || api.hasLegacyCredential) return Promise.resolve()
    if (!force && (projectLoadedRef.current.has(projectId) || projectFlightRef.current.has(projectId))) return Promise.resolve()
    const expectedIdentity = api.identityKey
    projectFlightRef.current.add(projectId)
    setProjectDetailLoading((current) => ({ ...current, [projectId]: true }))
    setProjectDetailErrors((current) => ({ ...current, [projectId]: null }))
    return api.project(projectId, identityAbortRef.current.signal)
      .then((detail) => {
        if (api.identityKey !== expectedIdentity) return
        projectLoadedRef.current.add(projectId)
        setProjectDetails((current) => ({ ...current, [projectId]: detail }))
      })
      .catch((caught) => {
        if (api.identityKey !== expectedIdentity || identityAbortRef.current.signal.aborted) return
        if (caught instanceof ApiError && caught.status === 401) {
          void api.me().catch(() => {})
          return
        }
        setProjectDetailErrors((current) => ({ ...current, [projectId]: errorMessage(caught) }))
      })
      .finally(() => {
        projectFlightRef.current.delete(projectId)
        if (api.identityKey === expectedIdentity) {
          setProjectDetailLoading((current) => ({ ...current, [projectId]: false }))
        }
      })
  }, [api, authPhase])

  const previewInvite = useCallback((token: string) => api.previewInvitation(token), [api])

  const dialogMachine = platform.machines.find((machine) => machine.id === machineId)

  function title(resource: Resource): string {
    if (resource.kind === 'terminal' || resource.kind === 'kubernetes-logs') return remote.sessions.find(item => item.id === resource.sessionId)?.title ?? (resource.kind === 'terminal' ? '远程终端' : '容器日志')
    if (resource.kind === 'kubernetes') return resource.target?.name ?? resource.namespace ?? remote.devices.find(item => item.id === resource.deviceId)?.name ?? '集群资源'
    if (resource.kind === 'new') return resource.resumeTitle ? `继续 ${resource.resumeTitle}` : '新对话'
    if (resource.kind === 'session') return allSessions.find((item) => item.id === resource.sessionId)?.title ?? '对话'
    if (resource.kind === 'project') return projects.find((item) => item.id === resource.projectId)?.name ?? '项目'
    if (resource.kind === 'script-run') {
      const label = scriptRunTitles[resource.runId] ?? resource.title
      return label ? `脚本日志 · ${label}` : `脚本运行 · ${resource.runId}`
    }
    if (resource.kind === 'table') {
      return tablePaneTitles[resource.tableId] ?? resource.title ?? `数据表格 · ${resource.tableId}`
    }
    if (resource.kind === 'memory') {
      return memoryPaneTitles[resource.memoryId] ?? resource.title ?? `记忆 · ${resource.memoryId}`
    }
    if (resource.kind === 'machines') return resource.machineId ? (platform.machines.find((item) => item.id === resource.machineId)?.name ?? '机器概览') : '机器概览'
    return platform.machines.find((item) => item.id === resource.machineId)?.name ?? '机器详情'
  }

  function popoutRemote(resource: RemoteResource) {
    if (!authorizedRemote(resource) || api.hasLegacyCredential) { toast.error('请使用对应账户重新打开这项资源。'); return }
    const child = window.open(buildRemoteWindowUrl(window.location.href, resource), '_blank')
    if (!child) { toast.warning('浏览器阻止了新窗口，请允许此站点打开窗口。'); return }
    child.opener = null
  }
  async function newRemoteTerminal(session: ExternalSession) {
    const device = remote.devices.find(item => item.id === session.deviceId)
    if (!device) { toast.error('连接资料不存在，请在「设备」检查。'); return }
    try { const created = await remote.start(device, session.kind === 'ssh' ? 'ssh' : 'kubernetes_exec', session.target); open({ kind: 'terminal', sessionId: created.id }, 'tab') } catch (caught) { toast.error(errorMessage(caught)) }
  }
  async function reconnectRemoteTerminal(paneId: string, session: ExternalSession) {
    const device = remote.devices.find(item => item.id === session.deviceId)
    if (!device) { toast.error('连接资料不存在，请在「设备」检查。'); return }
    try {
      const kind = session.kind === 'ssh' ? 'ssh' : session.kind === 'kubernetes_logs' ? 'kubernetes_logs' : 'kubernetes_exec'
      const nextSession = await remote.start(device, kind, session.target)
      const nextResource: RemoteResource = { kind: kind === 'kubernetes_logs' ? 'kubernetes-logs' : 'terminal', sessionId: nextSession.id }
      setWorkspace((current) => {
        const targetPane = current.tabs.flatMap((tab) => panesOf(tab.root)).find((pane) => pane.id === paneId)
        const stillMatches = Boolean(
          targetPane &&
          (targetPane.resource.kind === 'terminal' || targetPane.resource.kind === 'kubernetes-logs') &&
          targetPane.resource.sessionId === session.id,
        )
        if (!stillMatches) return current
        return replacePaneResource(current, paneId, nextResource)
      })
      if (['closed', 'failed', 'lost'].includes(session.status)) {
        void remote.deleteSession(session).catch(() => {})
      }
    } catch (caught) {
      toast.error(errorMessage(caught))
    }
  }

  function requestLayoutClose(action: PendingLayoutClose) {
    const current = workspaceRef.current
    const next = computeClosedWorkspace(current, action)
    if (next === current) return
    const currentPanes = current.tabs.flatMap((tab) => panesOf(tab.root))
    const survivingIds = new Set(next.tabs.flatMap((tab) => panesOf(tab.root).map((pane) => pane.id)))
    const removedPanes = currentPanes.filter((pane) => !survivingIds.has(pane.id))
    if (removedPanes.some((pane) => submittingPaneLocksRef.current.has(pane.id))) {
      toast.warning('当前新对话正在建立连接，请等待创建完成后再关闭视图。')
      return
    }
    const hasUnreachableNewDraft = removedPanes.some(
      (pane) => pane.resource.kind === 'new' && Boolean(newDraftsRef.current[pane.id]?.trim()),
    )
    if (hasUnreachableNewDraft) {
      setPendingLayoutClose(action)
      return
    }
    cleanupRemovedPanes(removedPanes.map((pane) => pane.id))
    setWorkspace(next)
  }

  function confirmLayoutClose() {
    if (!pendingLayoutClose) return
    const action = pendingLayoutClose
    setPendingLayoutClose(null)
    const current = workspaceRef.current
    const next = computeClosedWorkspace(current, action)
    const currentPanes = current.tabs.flatMap((tab) => panesOf(tab.root))
    const survivingIds = new Set(next.tabs.flatMap((tab) => panesOf(tab.root).map((pane) => pane.id)))
    const removedIds = currentPanes.filter((pane) => !survivingIds.has(pane.id)).map((pane) => pane.id)
    cleanupRemovedPanes(removedIds)
    setWorkspace(next)
  }

  function runAccountAction(action: 'logout' | 'connect') {
    setMobileRail(false)
    if (action === 'connect') setView('connect')
    else void api.logout().catch((caught) => toast.error(errorMessage(caught)))
  }
  function requestAccountAction(action: 'logout' | 'connect') {
    setMobileRail(false)
    if (action === 'logout' || hasUnsavedWork) setPendingAccountAction(action)
    else runAccountAction(action)
  }

  function inspectMachine(id: string) {
    setMachineId(id)
    setView('machine')
  }

  function openHarnesses(params?: { machineId?: string; harnessId?: string; projectId?: string; cwd?: string; modelId?: string }) {
    if (!params?.machineId) {
      open({ kind: 'machines' })
      return
    }
    open({ kind: 'machine', ...params, machineId: params.machineId, section: 'harnesses' })
  }

  function reopenConversation(session: Session) {
    const project = session.projectId ? projects.find((item) => item.id === session.projectId) : undefined
    if (session.projectId && (!project || !canCreateProjectSession(project.myRole))) return
    const resource: Resource = {
      kind: 'new', machineId: session.machineId, harnessId: session.harnessId, cwd: session.cwd,
      ...(session.projectId ? { projectId: session.projectId } : {}),
      ...(selectedSessionModel(session) ? { modelId: selectedSessionModel(session) } : {}),
      ...(session.configState === 'unknown' ? { requireModelReview: true } : {}),
    }
    const next = openResource(workspaceRef.current, resource, 'tab')
    const pane = panesOf(activeWorkspace(next).root)[0]
    setNewDrafts((current) => ({ ...current, [pane.id]: sessionDrafts[session.id] ?? '' }))
    setWorkspace(next)
    setMobileRail(false)
  }
  function sessionModelRevision(session: Session) {
    const lastError = latestErrorSequence(platform.eventsBySession[session.id] ?? [])
    return `${session.configState ?? ''}:${session.modelId ?? ''}:${JSON.stringify(session.configOptions ?? {})}:${lastError}`
  }
  function selectedSessionModel(session: Session): string {
    if (session.configState === 'unknown') return ''
    if (session.configState === 'confirmed' && sessionModelRevisions.current.get(session.id) !== sessionModelRevision(session)) return session.modelId ?? ''
    return sessionModels[session.id] ?? session.modelId ?? ''
  }

  async function perform(action: () => Promise<void>): Promise<boolean> {
    setBusy(true)
    try {
      await action()
      try {
        await platform.refresh()
        await refreshProjects()
      } catch (error) {
        toast.warning(`操作已提交，状态刷新失败：${errorMessage(error)}`)
      }
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && !api.hasLegacyCredential) {
        void api.me().catch(() => {})
      } else {
        toast.error(errorMessage(error))
      }
      return false
    } finally {
      setBusy(false)
    }
  }

  async function startFromPane(paneId: string, originResource: Resource, input: StartConversationInput, message: MessageInput): Promise<boolean> {
    if (submittingPaneLocksRef.current.has(paneId)) return false
    submittingPaneLocksRef.current.add(paneId)
    setSubmittingPanes((current) => ({ ...current, [paneId]: true }))
    setPaneSubmitErrors((current) => { const next = { ...current }; delete next[paneId]; return next })
    const expectedIdentity = api.identityKey
    const expectedRevision = paneRevisionRef.current.get(paneId) ?? 0
    const submittedDraftSnapshot = newDraftsRef.current[paneId] ?? message.text
    const submittedAttachmentSnapshot = (newComposeRef.current[paneId]?.attachments ?? []).filter(
      (att) => att.status === 'ready' && Boolean(att.assetId),
    )
    const retainedBlobUrls: string[] = []
    for (const att of submittedAttachmentSnapshot) {
      if (att.previewUrl?.startsWith('blob:')) {
        retainedBlobUrls.push(att.previewUrl)
        inFlightStartUrlsRef.current.set(att.previewUrl, (inFlightStartUrlsRef.current.get(att.previewUrl) ?? 0) + 1)
      }
    }
    let releasedRetainedUrls = false
    const releaseRetainedBlobUrls = () => {
      if (releasedRetainedUrls) return
      releasedRetainedUrls = true
      for (const url of retainedBlobUrls) {
        const remaining = (inFlightStartUrlsRef.current.get(url) ?? 0) - 1
        if (remaining > 0) inFlightStartUrlsRef.current.set(url, remaining)
        else inFlightStartUrlsRef.current.delete(url)
      }
      for (const url of retainedBlobUrls) {
        revokeBlobUrlIfUnused(url)
      }
    }
    const buildRecoveredAttachments = (): ComposerAttachmentItem[] => {
      if (submittedAttachmentSnapshot.length > 0) {
        if (!message.attachments?.length) return submittedAttachmentSnapshot
        const byAssetId = new Map(submittedAttachmentSnapshot.map((att) => [att.assetId, att]))
        return message.attachments.map((att, idx) => byAssetId.get(att.assetId) ?? {
          localId: `att-recover-${Date.now()}-${idx}`,
          assetId: att.assetId,
          name: att.name || '附件',
          mediaType: att.mediaType || 'application/octet-stream',
          size: att.size ?? 0,
          previewable: att.previewable ?? att.mediaType?.startsWith('image/'),
          status: 'ready' as const,
        })
      }
      if (!message.attachments?.length) return []
      return message.attachments.map((att, idx) => ({
        localId: `att-recover-${Date.now()}-${idx}`,
        assetId: att.assetId,
        name: att.name || '附件',
        mediaType: att.mediaType || 'application/octet-stream',
        size: att.size ?? 0,
        previewable: att.previewable ?? att.mediaType?.startsWith('image/'),
        status: 'ready' as const,
      }))
    }
    const signal = identityAbortRef.current.signal
    const isOriginPane = () =>
      api.identityKey === expectedIdentity &&
      (paneRevisionRef.current.get(paneId) ?? 0) === expectedRevision &&
      workspaceRef.current.tabs.some((tab) => panesOf(tab.root).some((pane) => pane.id === paneId && pane.resource === originResource))

    try {
      const session = await api.startConversation(input, message, {
        signal,
        onCreated: (created) => {
          if (api.identityKey !== expectedIdentity || signal.aborted) return
          setStartingSessions((current) => ({ ...current, [created.id]: true }))
          setOptimisticSessions((current) => ({ ...current, [created.id]: created }))
          if (message.modelId) setSessionModels((current) => ({ ...current, [created.id]: message.modelId! }))
          void platform.refresh().catch(() => {})

          if (isOriginPane()) {
            const liveDraft = newDraftsRef.current[paneId] ?? ''
            if (liveDraft !== submittedDraftSnapshot && liveDraft.trim()) {
              setSessionDrafts((current) => ({ ...current, [created.id]: current[created.id] || liveDraft }))
            }
            bumpPaneRevision(paneId)
            cleanupRemovedPanes([paneId])
            setWorkspace((current) => replacePaneResourceIfMatch(current, paneId, originResource, { kind: 'session', sessionId: created.id }))
          } else {
            setNewDrafts((current) => {
              const currentDraftRev = draftRevisionRef.current.get(paneId) ?? expectedRevision
              if (currentDraftRev !== expectedRevision || current[paneId] !== submittedDraftSnapshot) return current
              const next = { ...current }
              delete next[paneId]
              return next
            })
          }
        },
      })
      if (api.identityKey !== expectedIdentity) return false
      setStartingSessions((current) => {
        const next = { ...current }
        delete next[session.id]
        return next
      })
      releaseRetainedBlobUrls()
      void platform.refresh().catch(() => {})
      return true
    } catch (caught) {
      if (api.identityKey !== expectedIdentity || signal.aborted) return false
      if (caught instanceof ConversationStartError && caught.session) {
        const created = caught.session
        const recovered = buildRecoveredAttachments()
        setStartingSessions((current) => {
          const next = { ...current }
          delete next[created.id]
          return next
        })
        setOptimisticSessions((current) => ({ ...current, [created.id]: created }))
        if (message.text) {
          setSessionDrafts((current) => ({ ...current, [created.id]: current[created.id] || message.text }))
        }
        if (recovered.length > 0 && !sessionAttachmentsRef.current[created.id]?.length) {
          sessionAttachmentsRef.current = { ...sessionAttachmentsRef.current, [created.id]: recovered }
          setSessionAttachments((current) => (
            current[created.id]?.length ? current : { ...current, [created.id]: recovered }
          ))
        }
        setSessionStartErrors((current) => ({ ...current, [created.id]: caught.message }))
        if (isOriginPane()) {
          bumpPaneRevision(paneId)
          cleanupRemovedPanes([paneId])
          setWorkspace((current) => replacePaneResourceIfMatch(current, paneId, originResource, { kind: 'session', sessionId: created.id }))
        }
        releaseRetainedBlobUrls()
        void platform.refresh().catch(() => {})
        return true
      }
      releaseRetainedBlobUrls()
      if (isOriginPane()) setPaneSubmitErrors((current) => ({ ...current, [paneId]: errorMessage(caught) }))
      return false
    } finally {
      releaseRetainedBlobUrls()
      submittingPaneLocksRef.current.delete(paneId)
      if (api.identityKey === expectedIdentity) {
        setSubmittingPanes((current) => {
          if (!(paneId in current)) return current
          const next = { ...current }
          delete next[paneId]
          return next
        })
      }
    }
  }

  async function resumeOnlyFromPane(paneId: string, originResource: Resource, input: OpenSession): Promise<boolean> {
    if (submittingPaneLocksRef.current.has(paneId)) return false
    submittingPaneLocksRef.current.add(paneId)
    setSubmittingPanes((current) => ({ ...current, [paneId]: true }))
    setPaneSubmitErrors((current) => { const next = { ...current }; delete next[paneId]; return next })
    const expectedIdentity = api.identityKey
    const expectedRevision = paneRevisionRef.current.get(paneId) ?? 0
    const signal = identityAbortRef.current.signal
    try {
      const created = await api.open(input, signal)
      if (api.identityKey !== expectedIdentity || signal.aborted) return false
      setOptimisticSessions((current) => ({ ...current, [created.id]: created }))
      if (
        (paneRevisionRef.current.get(paneId) ?? 0) === expectedRevision &&
        workspaceRef.current.tabs.some((tab) => panesOf(tab.root).some((pane) => pane.id === paneId && pane.resource === originResource))
      ) {
        const retainedDraft = newDraftsRef.current[paneId] ?? ''
        if (retainedDraft) setSessionDrafts(current => {
          const existing = current[created.id] ?? ''
          return { ...current, [created.id]: !existing || existing === retainedDraft ? retainedDraft : `${existing}\n\n${retainedDraft}` }
        })
        bumpPaneRevision(paneId)
        cleanupRemovedPanes([paneId])
        setWorkspace((current) => replacePaneResourceIfMatch(current, paneId, originResource, { kind: 'session', sessionId: created.id }))
      }
      void platform.refresh().catch(() => {})
      return true
    } catch (caught) {
      if (api.identityKey === expectedIdentity && !signal.aborted && (paneRevisionRef.current.get(paneId) ?? 0) === expectedRevision && workspaceRef.current.tabs.some(tab => panesOf(tab.root).some(pane => pane.id === paneId && pane.resource === originResource))) setPaneSubmitErrors(current => ({ ...current, [paneId]: errorMessage(caught) }))
      return false
    } finally {
      submittingPaneLocksRef.current.delete(paneId)
      if (api.identityKey === expectedIdentity) {
        setSubmittingPanes((current) => {
          if (!(paneId in current)) return current
          const next = { ...current }
          delete next[paneId]
          return next
        })
      }
    }
  }

  const loadChildEvents = useCallback(async (childSessionId: string, signal?: AbortSignal, parentSessionId?: string): Promise<SessionEvent[] | null> => {
    if (authPhase !== 'authenticated' || !api.accountVerified) return null
    if (parentSessionId && api.getShareViewToken(parentSessionId)) {
      api.registerChildShareSession(childSessionId, parentSessionId)
    }
    const expectedIdentity = api.identityKey
    const collected: SessionEvent[] = []
    let cursor = 0
    for (let pageIndex = 0; pageIndex < 20; pageIndex += 1) {
      const page = await api.events(childSessionId, cursor, signal)
      if (api.identityKey !== expectedIdentity || signal?.aborted) return null
      collected.push(...page.events)
      cursor = page.nextSequence
      if (page.events.length < 100) break
    }
    return collected
  }, [api, authPhase])

  const loadProjectScripts = useCallback((projectId: string) => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential || !api.accountVerified) return
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    setProjectScriptsLoading((prev) => ({ ...prev, [projectId]: true }))
    void api.scripts({ scope: 'project', projectId }, signal)
      .then((res) => {
        if (api.identityKey !== expectedIdentity || signal.aborted) return
        setProjectScriptsByProject((prev) => ({ ...prev, [projectId]: res.scripts }))
      })
      .catch(() => {
        // Ignore gracefully when scripts backend is unavailable.
      })
      .finally(() => {
        if (api.identityKey === expectedIdentity && !signal.aborted) {
          setProjectScriptsLoading((prev) => ({ ...prev, [projectId]: false }))
        }
      })
  }, [api, authPhase])

  const loadProjectCases = useCallback((projectId: string) => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential || !api.accountVerified) return
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    setProjectCasesLoading((prev) => ({ ...prev, [projectId]: true }))
    setProjectCasesError((prev) => ({ ...prev, [projectId]: null }))
    void api.listCases({ scope: 'project', projectId, limit: 100 }, signal)
      .then((res) => {
        if (api.identityKey !== expectedIdentity || signal.aborted) return
        setProjectCasesByProject((prev) => ({ ...prev, [projectId]: res.cases }))
      })
      .catch((caught) => {
        if (api.identityKey !== expectedIdentity || signal.aborted) return
        setProjectCasesError((prev) => ({ ...prev, [projectId]: errorMessage(caught) }))
      })
      .finally(() => {
        if (api.identityKey === expectedIdentity && !signal.aborted) {
          setProjectCasesLoading((prev) => ({ ...prev, [projectId]: false }))
        }
      })
  }, [api, authPhase])

  const loadProjectScriptsAndCases = useCallback((projectId: string) => {
    loadProjectScripts(projectId)
    loadProjectCases(projectId)
  }, [loadProjectScripts, loadProjectCases])

  const loadedSessionCaseIdsRef = useRef<Set<string>>(new Set())
  const seenSessionNoticeCaseKeysRef = useRef<Set<string>>(new Set())
  const inFlightSessionCaseIdsRef = useRef<Set<string>>(new Set())
  const lastSessionCaseFetchAtRef = useRef<Map<string, number>>(new Map())

  const loadSessionCases = useCallback((sessionId: string) => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential || !api.accountVerified) return
    if (inFlightSessionCaseIdsRef.current.has(sessionId)) return
    loadedSessionCaseIdsRef.current.add(sessionId)
    inFlightSessionCaseIdsRef.current.add(sessionId)
    lastSessionCaseFetchAtRef.current.set(sessionId, Date.now())
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    void api.listCases({ originSessionId: sessionId, limit: 50 }, signal)
      .then((res) => {
        if (api.identityKey !== expectedIdentity || signal.aborted) return
        setSessionCasesBySession((prev) => ({ ...prev, [sessionId]: res.cases }))
      })
      .catch(() => {
        // Non-fatal if session has no cases or endpoint is unavailable.
      })
      .finally(() => {
        inFlightSessionCaseIdsRef.current.delete(sessionId)
      })
  }, [api, authPhase])

  const liveCaseSessionIds = useMemo(() => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential || !api.accountVerified || accountLocked) {
      return [] as string[]
    }
    const ids: string[] = []
    for (const sid of foregroundSessionIds) {
      if (ids.includes(sid)) continue
      if (sessionNeedsCaseRefresh(platform.eventsBySession[sid], sessionCasesBySession[sid])) {
        ids.push(sid)
      }
    }
    return ids
  }, [
    accountLocked,
    api.accountVerified,
    api.hasLegacyCredential,
    authPhase,
    foregroundSessionIds,
    platform.eventsBySession,
    sessionCasesBySession,
  ])

  const liveCaseSessionKey = liveCaseSessionIds.join('|')

  useEffect(() => {
    if (!liveCaseSessionKey) return
    const ids = liveCaseSessionKey.split('|')
    for (const sid of ids) {
      const noticeIds = extractSessionCaseHandoffIds(platform.eventsBySession[sid])
      let hasNewNotice = false
      for (const cid of noticeIds) {
        const key = `${sid}:${cid}`
        if (!seenSessionNoticeCaseKeysRef.current.has(key)) {
          seenSessionNoticeCaseKeysRef.current.add(key)
          hasNewNotice = true
        }
      }
      if (!loadedSessionCaseIdsRef.current.has(sid) || hasNewNotice) {
        loadSessionCases(sid)
      }
    }
  }, [liveCaseSessionKey, loadSessionCases, platform.eventsBySession])

  useEffect(() => {
    if (!liveCaseSessionKey) return
    const ids = liveCaseSessionKey.split('|')
    const refreshAll = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      for (const sid of ids) loadSessionCases(sid)
    }
    const timer = window.setInterval(refreshAll, 4500)
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'hidden') refreshAll()
    }
    window.addEventListener('focus', refreshAll)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshAll)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [liveCaseSessionKey, loadSessionCases])

  useEffect(() => {
    if (!liveCaseSessionKey) return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    const ids = liveCaseSessionKey.split('|')
    const now = Date.now()
    for (const sid of ids) {
      const last = lastSessionCaseFetchAtRef.current.get(sid) ?? 0
      if (now - last >= 1000) {
        loadSessionCases(sid)
      }
    }
  }, [liveCaseSessionKey, loadSessionCases, platform.sessions])

  useEffect(() => {
    if (!residentAgentModal || authPhase !== 'authenticated' || api.hasLegacyCredential || !api.accountVerified) {
      setDutyModalScripts([])
      setDutyModalChannels([])
      return
    }
    const scope = residentAgentModal.mode === 'edit' ? residentAgentModal.agent.scope : residentAgentModal.scope
    const targetProjectId = residentAgentModal.mode === 'edit' ? residentAgentModal.agent.projectId : residentAgentModal.projectId
    const controller = new AbortController()
    void api.scripts({ scope, ...(scope === 'project' && targetProjectId ? { projectId: targetProjectId } : {}) }, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setDutyModalScripts(res.scripts)
      })
      .catch(() => {
        if (!controller.signal.aborted) setDutyModalScripts([])
      })
    void api.channels({ scope, ...(scope === 'project' && targetProjectId ? { projectId: targetProjectId } : {}) }, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setDutyModalChannels(res.channels)
      })
      .catch(() => {
        if (!controller.signal.aborted) setDutyModalChannels([])
      })
    return () => controller.abort()
  }, [api, authPhase, residentAgentModal])

  // After user signs in from the email-action confirmation flow, automatically return to preview
  useEffect(() => {
    if (authPhase !== 'authenticated') return
    if (!emailActionAwaitingLogin) return
    const restored = emailActionToken || readPendingEmailActionToken()
    if (restored) {
      setEmailActionToken(restored)
      setEmailActionAwaitingLogin(false)
    }
  }, [authPhase, emailActionAwaitingLogin, emailActionToken])

  if (emailActionToken && !emailActionAwaitingLogin) {
    return (
      <EmailActionRouteView
        api={api}
        token={emailActionToken}
        activeUser={activeUser}
        authChecking={authPhase === 'checking'}
        onRequireLogin={() => {
          writePendingEmailActionToken(emailActionToken)
          try {
            const url = new URL(window.location.href)
            if (!url.pathname.startsWith('/email-action/')) {
              url.searchParams.set('emailActionToken', emailActionToken)
              window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
            }
          } catch {
            // Ignore URL history errors.
          }
          setEmailActionAwaitingLogin(true)
        }}
        onEnterWorkspace={() => {
          writePendingEmailActionToken(null)
          const url = new URL(window.location.href)
          if (url.pathname.startsWith('/email-action/')) url.pathname = '/'
          url.searchParams.delete('emailActionToken')
          window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
          setEmailActionAwaitingLogin(false)
          setEmailActionToken(null)
        }}
      />
    )
  }

  if (publicTableShareToken) {
    return (
      <PublicTableShareRouteView
        api={api}
        shareToken={publicTableShareToken}
        activeUser={activeUser}
        onEnterWorkspace={(targetTableId) => {
          const url = new URL(window.location.href)
          url.searchParams.delete('tableShare')
          window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
          setPublicTableShareToken(null)
          if (targetTableId && activeUser) {
            setVisitedSections((current) => (current.has('information') ? current : new Set([...current, 'information'])))
            setSection('information')
            setTableFocusTarget({ nonce: Date.now(), tableId: targetTableId })
          }
        }}
      />
    )
  }

  if (publicShareToken) {
    return (
      <PublicSessionShareRouteView
        api={api}
        shareToken={publicShareToken}
        activeUser={activeUser}
        onEnterWorkspace={(targetSessionId) => {
          const url = new URL(window.location.href)
          url.searchParams.delete('share')
          window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
          setPublicShareToken(null)
          if (targetSessionId && activeUser) {
            const existing = findSessionView(workspaceRef.current, targetSessionId)
            if (existing) {
              setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
            } else {
              setWorkspace((current) => openResource(current, { kind: 'session', sessionId: targetSessionId }, 'focused'))
            }
            setSection('workspace')
          }
        }}
      />
    )
  }

  if (authPhase === 'checking') {
    return (
      <main className="auth-shell" aria-label="正在验证会话">
        <div className="auth-checking">正在检查登录状态…</div>
      </main>
    )
  }

  if (authPhase === 'unauthenticated') {
    return (
      <AuthEntryPage
        authStatus={authStatus}
        statusLoading={false}
        statusError={authStatusError}
        initialInviteToken={pendingInviteToken}
        onRetryStatus={() => setAuthCheckRevision((n) => n + 1)}
        onLogin={async (email, password) => {
          await api.login(email, password)
          setPendingInviteToken(null)
        }}
        onBootstrap={async (input, ownerProof) => {
          await api.bootstrap(input, ownerProof)
          setPendingInviteToken(null)
        }}
        onRegister={async (input) => {
          await api.register(input)
          setPendingInviteToken(null)
        }}
        onPreviewInvite={previewInvite}
        onLegacyConnect={async (legacyApi) => {
          resetScopedState()
          setApi(legacyApi)
          setAuthPhase('authenticated')
        }}
      />
    )
  }

  function canControlSession(session: Session): boolean {
    if (api.hasLegacyCredential) return true
    if (session.ownerId && api.currentUser?.id && session.ownerId !== api.currentUser.id) {
      return false
    }
    if (session.projectId) {
      const project = projects.find((item) => item.id === session.projectId)
      return Boolean(project && canCreateProjectSession(project.myRole))
    }
    return !session.ownerId || session.ownerId === api.currentUser?.id
  }

  async function archiveSession(session: Session) {
    const ok = await platform.runSession(session.id, async () => {
      await api.archiveSession(session.id)
    })
    if (ok) {
      toast.info(`已归档「${session.title}」`, {
        id: `archive-${session.id}`,
        duration: 6000,
        action: { label: '撤销', onClick: () => void unarchiveSession(session) },
      })
    }
  }

  async function unarchiveSession(session: Session) {
    const ok = await platform.runSession(session.id, async () => {
      await api.unarchiveSession(session.id)
    })
    if (ok) {
      toast.success(`已取消归档「${session.title}」`, { id: `archive-${session.id}` })
    }
  }

  function closeDeletedSessionViews(ids: readonly string[]) {
    if (ids.length === 0) return
    const idSet = new Set(ids)
    setOptimisticSessions((current) => {
      let changed = false
      const next = { ...current }
      for (const id of idSet) {
        if (id in next) {
          delete next[id]
          changed = true
        }
      }
      return changed ? next : current
    })
    setWorkspace((current) => {
      let next = current
      for (const id of idSet) {
        let hit = findSessionView(next, id)
        while (hit) {
          const ownerTab = next.tabs.find((tab) => tab.id === hit!.tabId)
          next = !ownerTab || panesOf(ownerTab.root).length <= 1
            ? closeTab(next, hit.tabId)
            : closePane(next, hit.paneId)
          hit = findSessionView(next, id)
        }
      }
      return next
    })
  }

  async function handleConfirmDeleteSession() {
    if (!deleteSessionTarget || deletingSession) return
    const target = deleteSessionTarget
    setDeletingSession(true)
    try {
      await api.deleteSession(target.id)
      setDeleteSessionTarget(null)
      closeDeletedSessionViews([target.id])
      await platform.refresh().catch(() => {})
      toast.success(`已永久删除「${target.title}」`)
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setDeletingSession(false)
    }
  }

  async function handleConfirmPurgeArchivedSessions() {
    if (!purgeArchivedTargets || purgingArchived) return
    setPurgingArchived(true)
    try {
      const result = await api.purgeArchivedSessions()
      setPurgeArchivedTargets(null)
      closeDeletedSessionViews(result.deletedIds)
      await platform.refresh().catch(() => {})
      if (result.deletedCount > 0 && result.skippedCount > 0) {
        toast.success(`已清空 ${result.deletedCount} 条已归档会话（另有 ${result.skippedCount} 条因存在未归档子会话或常驻绑定而保留）。`)
      } else if (result.deletedCount > 0) {
        toast.success(`已清空 ${result.deletedCount} 条已归档会话。`)
      } else if (result.skippedCount > 0) {
        toast.info(`当前 ${result.skippedCount} 条已归档会话因存在未归档子会话或常驻绑定暂不可删除。`)
      } else {
        toast.info('当前没有可清空的已归档会话。')
      }
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setPurgingArchived(false)
    }
  }

  async function toggleSessionAutoApprove(session: Session, next: boolean) {
    const expectedIdentity = api.identityKey
    setOptimisticAutoApprove((current) => ({ ...current, [session.id]: next }))
    try {
      const updated = await api.setSessionAutoApprove(session.id, next, identityAbortRef.current.signal)
      if (api.identityKey !== expectedIdentity) return
      platform.updateSession(updated)
      setOptimisticSessions((current) => (session.id in current ? { ...current, [session.id]: updated } : current))
      setOptimisticAutoApprove((current) => {
        if (!(session.id in current)) return current
        const nextMap = { ...current }
        delete nextMap[session.id]
        return nextMap
      })
      void platform.refresh().catch(() => {})
    } catch (caught) {
      if (api.identityKey !== expectedIdentity) return
      setOptimisticAutoApprove((current) => {
        if (!(session.id in current)) return current
        const nextMap = { ...current }
        delete nextMap[session.id]
        return nextMap
      })
      toast.error(errorMessage(caught))
    }
  }

  const openOrFocusSplitTable = (tableId: string, label?: string) => {
    if (isPopoutMode) exitPopoutToWorkspace()
    if (label) {
      setTablePaneTitles((prev) => (prev[tableId] === label ? prev : { ...prev, [tableId]: label }))
    }
    const existing = findTableView(workspaceRef.current, tableId)
    if (existing) {
      setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
      selectSection('workspace')
      setMobileRail(false)
      return
    }
    open({ kind: 'table', tableId, ...(label ? { title: label } : {}) }, 'right')
  }

  const openOrFocusSplitMemory = (memoryId: string, label?: string) => {
    if (isPopoutMode) exitPopoutToWorkspace()
    if (label) {
      setMemoryPaneTitles((prev) => (prev[memoryId] === label ? prev : { ...prev, [memoryId]: label }))
    }
    const existing = findMemoryView(workspaceRef.current, memoryId)
    if (existing) {
      setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
      selectSection('workspace')
      setMobileRail(false)
      return
    }
    open({ kind: 'memory', memoryId, ...(label ? { title: label } : {}) }, 'right')
  }

  const handleOpenResource = (item: ResourceActivityData) => {
    if (item.action === 'deleted') return
    if (item.resourceKind === 'session') {
      if (isPopoutMode) {
        exitPopoutToWorkspace(item.resourceId)
        return
      }
      open({ kind: 'session', sessionId: item.resourceId }, 'right')
      return
    }
    if (item.resourceKind === 'table') {
      openOrFocusSplitTable(item.resourceId, item.title)
      return
    }
    if (item.resourceKind === 'memory') {
      openOrFocusSplitMemory(item.resourceId, item.title)
      return
    }
    if (item.resourceKind === 'script_run') {
      if (isPopoutMode) exitPopoutToWorkspace()
      if (item.title) {
        setScriptRunTitles((prev) => (prev[item.resourceId] === item.title ? prev : { ...prev, [item.resourceId]: item.title }))
      }
      const existing = findScriptRunView(workspaceRef.current, item.resourceId)
      if (existing) {
        setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
        selectSection('workspace')
        setMobileRail(false)
        return
      }
      open({ kind: 'script-run', runId: item.resourceId, ...(item.title ? { title: item.title } : {}) }, 'right')
      return
    }
    if (item.resourceKind === 'script') {
      if (isPopoutMode) exitPopoutToWorkspace()
      setScriptsFocusTarget({ nonce: Date.now(), scriptId: item.resourceId, ...(item.projectId ? { projectId: item.projectId } : {}) })
      selectSection('scripts')
      return
    }
    if (item.resourceKind === 'drive_file') {
      if (isPopoutMode) exitPopoutToWorkspace()
      const colonIdx = item.resourceId.indexOf(':')
      const volumeId = colonIdx > 0 ? item.resourceId.slice(0, colonIdx) : undefined
      setDriveFocusTarget({ nonce: Date.now(), ...(volumeId ? { volumeId } : {}) })
      selectSection('information')
      return
    }
    if (item.resourceKind === 'file') {
      const base = origin.replace(/\/+$/, '')
      const url = `${base}/api/v1/assets/${encodeURIComponent(item.resourceId)}/content`
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = item.title || item.resourceId
      anchor.rel = 'noopener noreferrer'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      return
    }
    if (item.resourceKind === 'channel_message' || item.resourceKind === 'event') {
      if (isPopoutMode) exitPopoutToWorkspace()
      selectSection('information')
    }
  }

  const handleOpenReference = (ref: MessageReference) => {
    if (ref.kind === 'session') {
      if (isPopoutMode) {
        exitPopoutToWorkspace(ref.id)
        return
      }
      open({ kind: 'session', sessionId: ref.id }, 'right')
      return
    }
    if (ref.kind === 'machine') {
      if (isPopoutMode) exitPopoutToWorkspace()
      open({ kind: 'machine', machineId: ref.id })
      return
    }
    if (ref.kind === 'memory') {
      openOrFocusSplitMemory(ref.id, ref.label)
      return
    }
    if (ref.kind === 'table') {
      openOrFocusSplitTable(ref.id, ref.label)
      return
    }
    if (ref.kind === 'device') {
      if (isPopoutMode) exitPopoutToWorkspace()
      selectSection('devices')
      return
    }
    if (ref.kind === 'drive_file') {
      if (isPopoutMode) exitPopoutToWorkspace()
      const colonIdx = ref.id.indexOf(':')
      const volumeId = colonIdx > 0 ? ref.id.slice(0, colonIdx) : undefined
      setDriveFocusTarget({ nonce: Date.now(), ...(volumeId ? { volumeId } : {}) })
      selectSection('information')
    }
  }

  function renderSessionView(session: Session, options: { paneId?: string; onReadThrough?: (sequence: number) => void; actions?: ReactNode; dragHandle?: ReactNode; isSplit?: boolean; allowPopout?: boolean }) {
    const machine = platform.machines.find((item) => item.id === session.machineId)
    const project = session.projectId ? projects.find((item) => item.id === session.projectId) : undefined
    const isCollaboratorShare = Boolean(!api.hasLegacyCredential && session.ownerId && activeUser?.id && session.ownerId !== activeUser.id)
    const shareOpenStatus = isCollaboratorShare ? sharedOpenState[session.id] : 'ready'
    if (shareOpenStatus && typeof shareOpenStatus === 'object' && 'error' in shareOpenStatus) {
      return (
        <section className="remote-pane" aria-label={session.title}>
          {options.actions || options.dragHandle ? (
            <header className="remote-pane-header">
              <div className="remote-pane-title">
                {options.dragHandle ? <div className="conversation-leading-action">{options.dragHandle}</div> : null}
                <strong>{session.title}</strong>
              </div>
              <div className="remote-pane-actions">{options.actions ? <div className="remote-inline-actions">{options.actions}</div> : null}</div>
            </header>
          ) : null}
          <div className="pane-unavailable">
            <Notice tone="error">{shareOpenStatus.error}</Notice>
          </div>
        </section>
      )
    }
    const shareReady = !isCollaboratorShare || shareOpenStatus === 'ready'
    const shareViewToken = isCollaboratorShare ? api.getShareViewToken(session.id) : undefined
    const isSessionOwner = !api.hasLegacyCredential && (!session.ownerId || session.ownerId === activeUser?.id)
    const readOnly = api.hasLegacyCredential
      ? false
      : session.sharedAccess
        ? !(session.sharedAccess.contentMode === 'live' && session.sharedAccess.permission === 'write')
        : isCollaboratorShare
          ? true
          : session.projectId
            ? (!project || !canCreateProjectSession(project.myRole))
            : false
    const readOnlyNotice = session.sharedAccess
      ? (session.sharedAccess.contentMode === 'snapshot'
          ? `当前为静态快照（截止至序号 #${session.sharedAccess.upToSequence ?? 0}）`
          : session.sharedAccess.permission === 'read'
            ? '当前为只读共享会话'
            : undefined)
      : undefined
    const harness = machine?.harnesses.find((item) => item.id === session.harnessId)
    const catKey = catalogCacheKey(session.machineId, session.harnessId, session.cwd, session.projectId, session.id)
    const catalog = catalogCache[catKey]
    const effectiveCatalogResult = catalog?.result
    const canInspectSessionCatalog = Boolean(machine?.online && !machine.revoked && harness?.available && harness.capabilities.inspect)
    const sessionCatalogSignal = catalogAutoRefreshSignal(machine, session.harnessId)
    const presenceEnabled = !api.hasLegacyCredential && authPhase === 'authenticated' && !accountLocked && Boolean(activeUser) && shareReady

    return (
      <div className="session-content">
        <SessionCatalogLoader
          enabled={canInspectSessionCatalog}
          machineId={session.machineId}
          harnessId={session.harnessId}
          cwd={session.cwd}
          projectId={session.projectId}
          sessionId={session.id}
          sessionStatus={session.status}
          sessionModelId={session.modelId}
          machineSignal={sessionCatalogSignal}
          onEnsure={ensureCatalog}
        />
        <SessionLivePane
          api={api}
          sessionId={session.id}
          currentUserId={activeUser?.id}
          presenceEnabled={presenceEnabled}
        >
          {({ viewers, shareFocus, onShareFocusChange, onFocusSequenceChange }) => (
            <Conversation
              key={session.id}
              onReadThrough={options.onReadThrough}
              session={session}
              machine={machine}
              sessions={allSessions}
              machines={platform.machines}
              eventsBySession={platform.eventsBySession}
              answeredBySession={answered}
              onLoadChildEvents={(childSessionId, signal) => loadChildEvents(childSessionId, signal, session.id)}
              onOpenSession={(targetSessionId, placement = 'right') => {
                if (isPopoutMode) {
                  exitPopoutToWorkspace(targetSessionId)
                  return
                }
                open({ kind: 'session', sessionId: targetSessionId }, placement)
              }}
              onAnswerChildPermission={(childSessionId, requestId, optionId) =>
                platform.runSession(childSessionId, async () => {
                  await api.action(childSessionId, 'permissions', { requestId, optionId })
                  setAnswered((current) => ({ ...current, [childSessionId]: new Set([...(current[childSessionId] ?? []), requestId]) }))
                })
              }
              onHandoff={canControlSession(session) && !session.archivedAt ? (handoffOptions) => {
                if (typeof handoffOptions === 'string') {
                  setHandoffTarget({ sessionId: session.id, initialPrompt: handoffOptions })
                } else {
                  setHandoffTarget({
                    sessionId: session.id,
                    initialPrompt: handoffOptions?.initialPrompt,
                    upToSequence: handoffOptions?.upToSequence,
                  })
                }
              } : undefined}
              onHandoffCase={canControlSession(session) && !session.archivedAt && !api.hasLegacyCredential ? (caseOpts) => {
                setCaseHandoffTarget({
                  sessionId: session.id,
                  upToSequence: caseOpts?.upToSequence,
                  initialObjective: caseOpts?.initialObjective,
                })
              } : undefined}
              sessionCases={sessionCasesBySession[session.id]}
              onInspectCase={!api.hasLegacyCredential ? (caseId, initialCase) => {
                setInspectCaseTarget({ caseId, initialCase })
              } : undefined}
              onTakeoverCase={canControlSession(session) && !api.hasLegacyCredential ? async (caseId) => {
                await handleTakeoverCase(caseId)
              } : undefined}
              onBranchSession={canControlSession(session) && !session.archivedAt ? handoffConversation : undefined}
              onLoadDiff={(signal) => api.getSessionDiff(session.id, signal)}
              onLoadChildDiff={(childSessionId, signal) => {
                if (shareViewToken) api.registerChildShareSession(childSessionId, session.id)
                return api.getSessionDiff(childSessionId, signal)
              }}
              onCleanupWorktree={canControlSession(session) && session.worktree ? async (force) => {
                await api.cleanupSessionWorktree(session.id, force)
                void platform.refresh().catch(() => {})
              } : undefined}
              workspace={session.workspaceId ? workspacesById[session.workspaceId] : undefined}
              onLoadWorkspace={!api.hasLegacyCredential ? async (workspaceId, signal) => {
                const ws = await api.getWorkspace(workspaceId, signal)
                setWorkspacesById((current) => ({ ...current, [ws.id]: ws }))
                return ws
              } : undefined}
              onLoadWorkspaceDiff={!api.hasLegacyCredential ? (workspaceId, signal) => api.getWorkspaceDiff(workspaceId, signal) : undefined}
              onMergeBackWorkspace={canControlSession(session) && !api.hasLegacyCredential ? (workspaceId, input) => api.mergeBackWorkspace(workspaceId, input) : undefined}
              onDeleteWorkspace={canControlSession(session) && !api.hasLegacyCredential ? deleteWorkspaceAction : undefined}
              onDeriveWorkspace={canControlSession(session) && !api.hasLegacyCredential ? createWorkspaceAction : undefined}
              onOpenNewSessionInWorkspace={(ws) => {
                open({
                  kind: 'new',
                  ...(!ws.isPersonal && ws.projectId ? { projectId: ws.projectId } : {}),
                  machineId: ws.machineId,
                  workspaceId: ws.id,
                  cwd: ws.path,
                }, 'tab')
              }}
              onWorkspaceMutated={() => {
                void loadWorkspaces({
                  projectId: session.projectId || 'personal',
                  machineId: session.machineId,
                })
                void platform.refresh().catch(() => {})
              }}
              projectName={project?.name}
              currentUser={activeUser}
              events={platform.eventsBySession[session.id] ?? []}
              historyReady={Boolean(platform.eventHistoryReady[session.id])}
              eventError={platform.eventErrors[session.id] ?? null}
              busy={platform.busyBySession[session.id] ?? false}
              starting={Boolean(startingSessions[session.id])}
              readOnly={readOnly}
              readOnlyNotice={readOnlyNotice}
              viewers={viewers}
              shareFocus={shareFocus}
              onShareFocusChange={onShareFocusChange}
              onFocusSequenceChange={onFocusSequenceChange}
              onShare={isSessionOwner ? () => setShareSessionId(session.id) : undefined}
              isShared={optimisticShared[session.id] ?? Boolean(session.shared)}
              startupError={sessionStartErrors[session.id] ?? null}
              actionError={platform.sessionErrors[session.id] ?? null}
              draft={sessionDrafts[session.id] ?? ''}
              onDraftChange={(update) => setSessionDrafts((current) => ({
                ...current,
                [session.id]: typeof update === 'function' ? update(current[session.id] ?? '') : update,
              }))}
              tokens={mergeComposerTokens(effectiveCatalogResult?.tokens ?? [], buildCloudSkillTokens(cloudSkills, session.projectId))}
              inspectLoading={Boolean(catalog?.loading)}
              inspectError={catalog?.error ?? null}
              modelStates={catalog?.modelStates}
              models={effectiveCatalogResult?.models ?? []}
              catalog={effectiveCatalogResult}
              onRefreshCatalog={canInspectSessionCatalog ? () => {
                ensureCatalog({
                  machineId: session.machineId,
                  harnessId: session.harnessId,
                  cwd: session.cwd,
                  ...(session.projectId ? { projectId: session.projectId } : {}),
                  sessionId: session.id,
                }, true)
              } : undefined}
              onWarmClusterCatalog={canInspectSessionCatalog && isClusterOwner(machine, activeUser?.id) ? () => {
                ensureCatalog({
                  machineId: session.machineId,
                  harnessId: session.harnessId,
                  cwd: session.cwd,
                  ...(session.projectId ? { projectId: session.projectId } : {}),
                  sessionId: session.id,
                }, { force: true, warmCluster: true })
              } : undefined}
              onEnsureModelSettings={canInspectSessionCatalog ? (targetModelId, options) => {
                ensureCatalog({
                  machineId: session.machineId,
                  harnessId: session.harnessId,
                  cwd: session.cwd,
                  ...(session.projectId ? { projectId: session.projectId } : {}),
                  modelId: targetModelId,
                  sessionId: session.id,
                }, options)
              } : undefined}
              onAutoApproveChange={canControlSession(session) ? (next) => toggleSessionAutoApprove(session, next) : undefined}
              modelSelection={Boolean(effectiveCatalogResult?.capabilities.modelSelection)}
              selectedModelId={selectedSessionModel(session)}
              onModelChange={(next) => { sessionModelRevisions.current.set(session.id, sessionModelRevision(session)); setSessionModels((current) => ({ ...current, [session.id]: next })) }}
              persistedNativeChoices={sessionNativeChoices[session.id]}
              onPersistedNativeChoicesChange={next => setSessionNativeChoices(current => ({ ...current, [session.id]: next }))}
              answeredRequestIds={answered[session.id]}
              onPermissionAnswered={(requestId) => setAnswered((current) => ({ ...current, [session.id]: new Set([...(current[session.id] ?? []), requestId]) }))}
              onAction={(action, payload) => {
                setSessionStartErrors((current) => {
                  if (!(session.id in current)) return current
                  const next = { ...current }
                  delete next[session.id]
                  return next
                })
                return platform.runSession(session.id, async () => {
                  await api.action(session.id, action, payload)
                })
              }}
              onSendMessage={async (payload) => {
                setSessionStartErrors((current) => {
                  if (!(session.id in current)) return current
                  const next = { ...current }
                  delete next[session.id]
                  return next
                })
                let result: SendMessageResult | null = null
                const ok = await platform.runSession(session.id, async () => {
                  result = await api.sendMessage(session.id, payload)
                })
                return ok ? result : null
              }}
              onCancelQueuedMessage={(envelopeId) =>
                platform.runSession(session.id, async () => {
                  await api.cancelInboxItem(session.id, envelopeId)
                })
              }
              apiOrigin={api.origin}
              attachmentUrl={shareViewToken ? (assetId, preview) => sessionAttachmentUrl(api.origin, session.id, assetId, preview, shareViewToken) : undefined}
              onUploadAsset={!readOnly && !api.hasLegacyCredential && Boolean(api.currentUser) ? uploadComposerAsset : undefined}
              attachments={sessionAttachments[session.id] ?? EMPTY_SESSION_ATTACHMENTS}
              onAttachmentsChange={(update) => {
                setSessionAttachments((current) => {
                  const prev = current[session.id] ?? []
                  const nextList = typeof update === 'function' ? update(prev) : update
                  if (nextList.length === 0) {
                    if (!(session.id in current)) return current
                    const next = { ...current }
                    delete next[session.id]
                    sessionAttachmentsRef.current = next
                    return next
                  }
                  const next = { ...current, [session.id]: nextList }
                  sessionAttachmentsRef.current = next
                  return next
                })
              }}
              onRevokePreviewUrl={(url) => revokeBlobUrlIfUnused(url, { sessionIds: new Set([session.id]) })}
              referenceOptions={buildReferenceOptions(session.projectId, session.id, { machineId: session.machineId, cwd: session.cwd, projectId: session.projectId })}
              onLoadReferences={() => {
                ensureReferenceData(session.projectId)
                ensureWorkspaceFiles({ machineId: session.machineId, cwd: session.cwd, projectId: session.projectId })
              }}
              onSearchWorkspaceFiles={(query) => searchWorkspaceFiles({ machineId: session.machineId, cwd: session.cwd, projectId: session.projectId }, query)}
              api={api}
              injectedReference={options.paneId && injectedComposerRef?.targetKey === `pane:${options.paneId}` ? { nonce: injectedComposerRef.nonce, option: injectedComposerRef.option } : null}
              onOpenReference={handleOpenReference}
              onOpenResource={handleOpenResource}
              onCiteResource={options.paneId ? (item) => {
                if (item.resourceKind !== 'table' && item.resourceKind !== 'memory' && item.resourceKind !== 'drive_file' && item.resourceKind !== 'session') return
                references.injectComposerReference(`pane:${options.paneId}`, {
                  kind: item.resourceKind,
                  id: item.resourceId,
                  label: item.title,
                })
              } : undefined}
              onMachine={(modelId) => {
                if (isPopoutMode) exitPopoutToWorkspace(session.id)
                open({
                  kind: 'machine',
                  machineId: session.machineId,
                  harnessId: session.harnessId,
                  cwd: session.cwd,
                  ...((modelId ?? selectedSessionModel(session)) ? { modelId: modelId ?? selectedSessionModel(session) } : {}),
                  ...(session.projectId ? { projectId: session.projectId } : {}),
                })
              }}
              onReopen={() => {
                if (isPopoutMode) exitPopoutToWorkspace(session.id)
                reopenConversation(session)
              }}
              onProject={session.projectId ? () => {
                if (isPopoutMode) exitPopoutToWorkspace(session.id)
                open({ kind: 'project', projectId: session.projectId! })
              } : undefined}
              onResume={() => {
                if (isPopoutMode) exitPopoutToWorkspace(session.id)
                open({
                  kind: 'new',
                  projectId: session.projectId,
                  machineId: session.machineId,
                  harnessId: session.harnessId,
                  cwd: session.cwd,
                  resumeSessionId: session.nativeSessionId,
                  resumeTitle: session.title,
                })
              }}
              onArchive={canControlSession(session) ? () => void archiveSession(session) : undefined}
              onUnarchive={canControlSession(session) ? () => void unarchiveSession(session) : undefined}
              onDelete={canControlSession(session) && session.archivedAt ? () => setDeleteSessionTarget(session) : undefined}
              onPopout={options.allowPopout ? () => popoutSession(session.id) : undefined}
              leadingAction={options.dragHandle}
              workspaceActions={options.actions}
              showTitle
              onSaveMemory={api.hasLegacyCredential ? undefined : (initialContent) => setMemorySaveTarget({ sessionId: session.id, initialContent, nonce: ++memorySaveNonceRef.current })}
            />
          )}
        </SessionLivePane>
      </div>
    )
  }

  function renderShareDialog() {
    if (!shareSessionId || api.hasLegacyCredential) return null
    const targetSession = allSessions.find((item) => item.id === shareSessionId)
    if (!targetSession) return null
    return (
      <SessionShareModal
        key={`${identityKey}:share:${targetSession.id}`}
        api={api}
        session={targetSession}
        events={platform.eventsBySession[targetSession.id] ?? []}
        projectDetail={targetSession.projectId ? projectDetails[targetSession.projectId] : undefined}
        origin={api.origin}
        onSharesChanged={(hasActive) => {
          setOptimisticShared((current) => (current[targetSession.id] === hasActive ? current : { ...current, [targetSession.id]: hasActive }))
          void platform.refresh().catch(() => {})
        }}
        close={() => setShareSessionId(null)}
      />
    )
  }

  function renderMemorySaveDialog() {
    if (!memorySaveTarget || api.hasLegacyCredential) return null
    const saveSession = allSessions.find((item) => item.id === memorySaveTarget.sessionId)
    if (!saveSession) return null
    const project = saveSession.projectId ? projects.find((item) => item.id === saveSession.projectId) : undefined
    return (
      <SaveMemoryDialog
        key={`${identityKey}:${saveSession.id}:${memorySaveTarget.nonce}`}
        api={api}
        session={saveSession}
        projectRole={project?.myRole}
        events={platform.eventsBySession[saveSession.id] ?? []}
        initialContent={memorySaveTarget.initialContent}
        onDirtyChange={markMemorySaveDirty}
        close={() => setMemorySaveTarget(null)}
        onSaved={() => setMemorySaveTarget(null)}
      />
    )
  }

  async function handoffConversation(input: StartConversationInput, message?: MessageInput): Promise<boolean> {
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    const hasInitialMessage = Boolean(message && (message.text.trim() || message.attachments?.length))
    if (!hasInitialMessage) {
      const created = await api.open(
        {
          ...input,
          title: input.title?.trim() || '分支对话',
        },
        signal,
      )
      if (api.identityKey !== expectedIdentity || signal.aborted) return false
      setOptimisticSessions((current) => ({ ...current, [created.id]: created }))
      if (input.modelId) setSessionModels((current) => ({ ...current, [created.id]: input.modelId! }))
      setHandoffTarget(null)
      if (isPopoutMode) {
        exitPopoutToWorkspace(created.id)
      } else {
        open({ kind: 'session', sessionId: created.id })
      }
      void platform.refresh().catch(() => {})
      return true
    }
    try {
      const createdSession = await api.startConversation(input, message!, {
        signal,
        onCreated: (created) => {
          if (api.identityKey !== expectedIdentity || signal.aborted) return
          setStartingSessions((current) => ({ ...current, [created.id]: true }))
          setOptimisticSessions((current) => ({ ...current, [created.id]: created }))
          if (message!.modelId) setSessionModels((current) => ({ ...current, [created.id]: message!.modelId! }))
          setHandoffTarget(null)
          if (isPopoutMode) {
            exitPopoutToWorkspace(created.id)
          } else {
            open({ kind: 'session', sessionId: created.id })
          }
          void platform.refresh().catch(() => {})
        },
      })
      if (api.identityKey !== expectedIdentity) return false
      setStartingSessions((current) => {
        const next = { ...current }
        delete next[createdSession.id]
        return next
      })
      void platform.refresh().catch(() => {})
      return true
    } catch (caught) {
      if (api.identityKey !== expectedIdentity || signal.aborted) return false
      if (caught instanceof ConversationStartError && caught.session) {
        const created = caught.session
        setStartingSessions((current) => {
          const next = { ...current }
          delete next[created.id]
          return next
        })
        setOptimisticSessions((current) => ({ ...current, [created.id]: created }))
        setSessionDrafts((current) => ({ ...current, [created.id]: current[created.id] || message!.text }))
        setSessionStartErrors((current) => ({ ...current, [created.id]: caught.message }))
        setHandoffTarget(null)
        if (isPopoutMode) {
          exitPopoutToWorkspace(created.id)
        } else {
          open({ kind: 'session', sessionId: created.id })
        }
        void platform.refresh().catch(() => {})
        return true
      }
      throw caught
    }
  }

  function renderHandoffDialog() {
    if (!handoffTarget) return null
    const sourceSession = allSessions.find((item) => item.id === handoffTarget.sessionId)
    if (!sourceSession) return null
    const project = sourceSession.projectId ? projects.find((item) => item.id === sourceSession.projectId) : undefined
    return (
      <HandoffSessionModal
        key={`${identityKey}:handoff:${sourceSession.id}:${handoffTarget.upToSequence ?? ''}:${handoffTarget.initialPrompt ?? ''}`}
        sourceSession={sourceSession}
        machines={platform.machines}
        sessions={allSessions}
        project={project}
        projectDetail={sourceSession.projectId ? projectDetails[sourceSession.projectId] : undefined}
        currentUserId={activeUser?.id}
        initialPrompt={handoffTarget.initialPrompt}
        upToSequence={handoffTarget.upToSequence}
        inspectCache={catalogCache}
        onLoadProject={(id) => loadProject(id)}
        onEnsureCatalog={ensureCatalog}
        onSubmit={handoffConversation}
        close={() => setHandoffTarget(null)}
      />
    )
  }

  function renderWindowClosePrompt() {
    return (
      <DiscardConfirmDialog
        open={Boolean(popoutClosePrompt && managedWindowSession)}
        title="放弃独立视图中的草稿？"
        description="主工作台请求关闭此浏览器视图。本页仍有未发送或未保存的编辑，关闭视图不会结束远程会话。"
        cancelLabel="保留草稿"
        confirmLabel="丢弃草稿并关闭视图"
        onCancel={() => setPopoutClosePrompt(false)}
        onConfirm={() => void windowSync.confirmPopoutClose()}
      />
    )
  }

  if (isPopoutMode) {
    return (
      <AccountBoundaryGate api={api} boundary={accountBoundary} dirty={hasUnsavedWork}><ModelPreferencesProvider key={identityKey} api={api} identityKey={identityKey}>
        <main className={`popout-shell${popoutHighlight ? ' is-highlighted' : ''}`} aria-label="独立会话视图">
          <header className="popout-toolbar">
            <span className="popout-badge"><AppWindow size={14} aria-hidden="true" />独立会话视图</span>
            <div className="popout-toolbar-actions">
              <Button variant="quiet" size="sm" onClick={() => exitPopoutToWorkspace(authorizedPopoutSession?.id)}>
                <LayoutDashboard size={14} />切换为完整工作台
              </Button>
            </div>
          </header>
          {popoutLaunch.mode === 'invalid' ? (
            <div className="pane-unavailable">
              <Notice>独立会话视图链接无效，未指定合法的会话标识。</Notice>
              <Button variant="primary" onClick={() => exitPopoutToWorkspace()}>进入完整工作台</Button>
            </div>
          ) : api.hasLegacyCredential || !api.currentUser ? (
            <div className="pane-unavailable">
              <Notice>独立会话视图需要使用本地账户登录验证。</Notice>
              <Button variant="primary" onClick={() => exitPopoutToWorkspace()}>进入完整工作台</Button>
            </div>
          ) : !platform.sessionsLoaded ? (
            <div className="auth-checking" role="status">正在验证会话访问权限…</div>
          ) : !authorizedPopoutSession ? (
            <div className="pane-unavailable">
              {(() => {
                const shareState = popoutSessionId ? sharedOpenState[popoutSessionId] : undefined
                const shareErr = shareState && typeof shareState === 'object' && 'error' in shareState ? shareState.error : null
                return <Notice tone={shareErr ? 'error' : 'warning'}>{shareErr ?? '无法打开此会话视图：目标会话不存在或当前账户无权访问。'}</Notice>
              })()}
              <Button variant="primary" onClick={() => exitPopoutToWorkspace()}>进入完整工作台</Button>
            </div>
          ) : (
            renderSessionView(authorizedPopoutSession, {
              onReadThrough: !view && !popoutClosePrompt && !memorySaveTarget ? (sequence) => unread.markReadThrough(authorizedPopoutSession.id, sequence) : undefined,
              allowPopout: false,
            })
          )}
          {renderWindowClosePrompt()}
        </main>
        {renderMemorySaveDialog()}
        {renderShareDialog()}
        {renderHandoffDialog()}
      </ModelPreferencesProvider></AccountBoundaryGate>
    )
  }

  async function handleOpenResidentAgent(agent: ResidentAgent, placement?: OpenPlacement) {
    const liveMatched = [...allSessions]
      .filter((item) => !item.archivedAt && item.residentAgentId === agent.id)
      .sort((a, b) => ((b.residentEpoch ?? 0) - (a.residentEpoch ?? 0)) || b.updatedAt.localeCompare(a.updatedAt))[0]
    const configured = agent.activeSessionId
      ? allSessions.find((item) => item.id === agent.activeSessionId && !item.archivedAt)
      : undefined
    const existing =
      liveMatched && (!configured || (liveMatched.residentEpoch ?? 0) >= agent.epoch)
        ? liveMatched
        : configured
    if (existing) {
      open({ kind: 'session', sessionId: existing.id }, placement)
      return
    }
    try {
      const res = await api.ensureResidentAgentSession(agent.id)
      setResidentAgents((current) =>
        current.some((item) => item.id === res.agent.id)
          ? current.map((item) => (item.id === res.agent.id ? res.agent : item))
          : [...current, res.agent],
      )
      platform.updateSession(res.session)
      open({ kind: 'session', sessionId: res.session.id }, placement)
      if (res.agent.scope === 'project' && res.agent.projectId) {
        void refreshProjects()
      }
    } catch (caught) {
      toast.error(`无法打开常驻智能体会话：${errorMessage(caught)}`)
    }
  }

  function handleOpenCreateResidentAgent(params: { scope: ResidentAgentScope; projectId?: string; parentAgentId?: string }) {
    ensureOwnerDevices()
    setResidentAgentModal({ mode: 'create', ...params })
  }

  function handleOpenEditResidentAgent(agent: ResidentAgent) {
    ensureOwnerDevices()
    setResidentAgentModal({ mode: 'edit', agent })
  }

  async function handleSaveResidentAgent(
    payload: CreateResidentAgentInput | UpdateResidentAgentInput,
    editingId?: string,
    options?: ResidentAgentSubmitOptions,
  ) {
    if (editingId) {
      const res = await api.updateResidentAgent(editingId, payload as UpdateResidentAgentInput)
      setResidentAgents((current) => current.map((item) => (item.id === res.agent.id ? res.agent : item)))
      if (options?.rolloverAfterSave) {
        const rolled = await api.rolloverResidentAgent(
          res.agent.id,
          '运行环境配置已更新，自动换新上下文生效',
          res.agent.epoch,
        )
        setResidentAgents((current) => current.map((item) => (item.id === rolled.agent.id ? rolled.agent : item)))
        platform.updateSession(rolled.session)
        void platform.refresh().catch(() => {})
        open({ kind: 'session', sessionId: rolled.session.id })
        toast.success(`已保存并换新上下文至第 ${rolled.agent.epoch} 代会话`)
        return
      }
      toast.success(`已更新常驻职责「${res.agent.name}」`)
      return
    }
    const res = await api.createResidentAgent(payload as CreateResidentAgentInput)
    setResidentAgents((current) => [...current.filter((item) => item.id !== res.agent.id), res.agent])
    if (res.session) {
      platform.updateSession(res.session)
      open({ kind: 'session', sessionId: res.session.id })
    }
    if (res.agent.scope === 'project' && res.agent.projectId) {
      void refreshProjects()
    }
    toast.success(`已创建常驻职责「${res.agent.name}」`)
  }

  function handleCaseUpdated(updated: Case) {
    if (updated.projectId) {
      setProjectCasesByProject((prev) => {
        const list = prev[updated.projectId!] ?? []
        const exists = list.some((item) => item.id === updated.id)
        const next = exists
          ? list.map((item) => (item.id === updated.id ? updated : item))
          : [updated, ...list]
        return { ...prev, [updated.projectId!]: next }
      })
    }
    if (updated.originKind === 'session' && updated.originRef) {
      setSessionCasesBySession((prev) => {
        const list = prev[updated.originRef!] ?? []
        const exists = list.some((item) => item.id === updated.id)
        const next = exists
          ? list.map((item) => (item.id === updated.id ? updated : item))
          : [updated, ...list]
        return { ...prev, [updated.originRef!]: next }
      })
    }
    void refreshResidentAgents()
  }

  async function handleDecideCase(caseId: string, input: DecideCaseInput): Promise<Case> {
    const res = await api.decideCase(caseId, input)
    handleCaseUpdated(res.case)
    return res.case
  }

  async function handleTakeoverCase(caseId: string): Promise<{ case: Case; session: Session }> {
    const res = await api.takeoverCase(caseId)
    handleCaseUpdated(res.case)
    platform.updateSession(res.session)
    void platform.refresh().catch(() => {})
    open({ kind: 'session', sessionId: res.session.id })
    toast.success(`已人工接管至会话「${res.session.title}」`)
    return res
  }

  async function handleHandoffCaseSubmit(input: HandoffCaseInput): Promise<Case> {
    const res = await api.handoffCase(input)
    handleCaseUpdated(res.case)
    loadSessionCases(input.sessionId)
    void platform.refresh().catch(() => {})
    toast.success(`已转为后台事项「${res.case.title}」`)
    return res.case
  }

  async function handleToggleResidentAgentEnabled(agent: ResidentAgent, enabled: boolean) {
    try {
      const res = await api.updateResidentAgent(agent.id, { enabled })
      setResidentAgents((current) => current.map((item) => (item.id === res.agent.id ? res.agent : item)))
      toast.success(enabled ? `已恢复「${agent.name}」自动唤醒` : `已暂停「${agent.name}」自动唤醒`)
    } catch (caught) {
      toast.error(errorMessage(caught))
    }
  }

  async function handleConfirmRolloverResidentAgent(agent: ResidentAgent, note: string) {
    const res = await api.rolloverResidentAgent(agent.id, note || undefined, agent.epoch)
    setResidentAgents((current) => current.map((item) => (item.id === res.agent.id ? res.agent : item)))
    platform.updateSession(res.session)
    void platform.refresh().catch(() => {})
    if (res.agent.scope === 'project' && res.agent.projectId) {
      void refreshProjects()
    }
    open({ kind: 'session', sessionId: res.session.id })
    toast.success(`「${res.agent.name}」已换页交接至第 ${res.agent.epoch} 代会话`)
  }

  async function handleConfirmDeleteResidentAgent() {
    if (!deleteAgentTarget || deletingAgent) return
    const target = deleteAgentTarget
    setDeletingAgent(true)
    try {
      await api.deleteResidentAgent(target.id, true)
      setDeleteAgentTarget(null)
      await refreshResidentAgents()
      void platform.refresh().catch(() => {})
      if (target.scope === 'project' && target.projectId) {
        void refreshProjects()
      }
      toast.success(`已移除常驻槽位「${target.name}」`)
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setDeletingAgent(false)
    }
  }

  async function handleBootstrapProjectResidentTeam(projectId: string) {
    const project = projects.find((item) => item.id === projectId) ?? { id: projectId }
    const knownProjectAgents = residentAgents.filter((item) => item.scope === 'project' && item.projectId === projectId)
    const result = await bootstrapProjectResidentTeam(api, project, knownProjectAgents)
    const updatedIds = new Set(result.agents.map((item) => item.id))
    setResidentAgents((current) => [
      ...current.filter((item) => !updatedIds.has(item.id)),
      ...result.agents,
    ])
    void refreshProjects()
    toast.success(
      result.createdAgents > 0
        ? '已开启「项目故障诊断」值班职责'
        : '默认故障诊断值班职责已就绪',
    )
  }

  function renderPane(pane: Pane, actions?: ReactNode, isSplit = false, dragHandle?: ReactNode) {
    const resource = pane.resource
    if (resource.kind === 'terminal' || resource.kind === 'kubernetes-logs') return <LazyBoundary fallback={<ModuleLoadingFallback />}><RemoteSessionPane key={`${identityKey}:${resource.sessionId}`} remote={remote} sessionId={resource.sessionId} active={section === 'workspace' && pane.id === active.focusedPaneId && !view && !mobileRail && !accountLocked} leadingAction={dragHandle} actions={actions} onPopout={() => popoutRemote(resource)} onNew={newRemoteTerminal} onReconnect={(targetSession) => reconnectRemoteTerminal(pane.id, targetSession)} /></LazyBoundary>
    if (resource.kind === 'kubernetes') return <KubernetesPane key={`${identityKey}:${resource.deviceId}:${resource.namespace ?? ''}:${resource.target?.uid ?? ''}`} remote={remote} resource={resource} leadingAction={dragHandle} actions={actions} open={open} />
    if (resource.kind === 'script-run') {
      return (
        <LazyBoundary fallback={<ModuleLoadingFallback />}>
        <ScriptRunPane
          key={`${identityKey}:script-run:${resource.runId}`}
          api={api}
          runId={resource.runId}
          active={section === 'workspace' && !view && !mobileRail && !accountLocked}
          leadingAction={dragHandle}
          actions={actions}
          onRunLoaded={(loaded) => {
            if (loaded.scriptName) {
              setScriptRunTitles((prev) => (prev[loaded.id] === loaded.scriptName ? prev : { ...prev, [loaded.id]: loaded.scriptName! }))
            }
          }}
        />
        </LazyBoundary>
      )
    }
    if (resource.kind === 'table') {
      return (
        <LazyBoundary fallback={<ModuleLoadingFallback />}>
        <TableSplitPane
          key={`${identityKey}:table:${resource.tableId}`}
          api={api}
          tableId={resource.tableId}
          title={tablePaneTitles[resource.tableId] ?? resource.title}
          active={section === 'workspace' && !view && !mobileRail && !accountLocked}
          currentUserId={activeUser?.id}
          leadingAction={dragHandle}
          actions={actions}
          onTableLoaded={(loaded) => {
            setTablePaneTitles((prev) => (prev[loaded.id] === loaded.name ? prev : { ...prev, [loaded.id]: loaded.name }))
          }}
          onOpenFull={(targetTableId) => {
            setTableFocusTarget({ nonce: Date.now(), tableId: targetTableId })
            selectSection('information')
          }}
          onNavigateToTable={(targetTableId) => openOrFocusSplitTable(targetTableId)}
        />
        </LazyBoundary>
      )
    }
    if (resource.kind === 'memory') {
      return (
        <LazyBoundary fallback={<ModuleLoadingFallback />}>
        <MemorySplitPane
          key={`${identityKey}:memory:${resource.memoryId}`}
          api={api}
          memoryId={resource.memoryId}
          title={memoryPaneTitles[resource.memoryId] ?? resource.title}
          leadingAction={dragHandle}
          actions={actions}
          onMemoryLoaded={(loaded) => {
            setMemoryPaneTitles((prev) => (prev[loaded.id] === loaded.title ? prev : { ...prev, [loaded.id]: loaded.title }))
          }}
          onOpenFull={(loaded) => {
            setMemoryFocusTarget({
              nonce: Date.now(),
              scope: loaded.scope,
              ...(loaded.projectId ? { projectId: loaded.projectId } : {}),
              ...(loaded.libraryId ? { libraryId: loaded.libraryId } : {}),
            })
            selectSection('information')
          }}
        />
        </LazyBoundary>
      )
    }
    if (resource.kind === 'new') {
      const paneSnap = newComposeByPane[pane.id]
      const newWorkspaceScope = {
        machineId: paneSnap?.resolvedMachineId || paneSnap?.machineId || resource.machineId,
        cwd: paneSnap?.resolvedCwd || paneSnap?.cwd || resource.cwd,
        projectId: paneSnap?.projectId || resource.projectId || undefined,
      }
      return (
        <NewConversationPage
          key={`${pane.id}:${JSON.stringify(resource)}`}
          machines={platform.machines}
          sessions={allSessions}
          projects={projects}
          workspaces={workspaceList}
          workspacesLoading={workspacesLoading}
          cloudSkills={cloudSkills}
          projectDetails={projectDetails}
          currentUserId={api.currentUser?.id}
          draft={newDrafts[pane.id] ?? ''}
          onDraftChange={(next) => {
            draftRevisionRef.current.set(pane.id, paneRevisionRef.current.get(pane.id) ?? 0)
            setNewDrafts((current) => ({ ...current, [pane.id]: next }))
          }}
          snapshot={newComposeByPane[pane.id]}
          externalError={paneSubmitErrors[pane.id]}
          onSnapshotChange={(next) => {
            setNewComposeByPane((current) => {
              const prev = current[pane.id]
              if (
                prev &&
                prev.projectId === next.projectId &&
                prev.machineId === next.machineId &&
                prev.harnessId === next.harnessId &&
                prev.workspaceId === next.workspaceId &&
                prev.cwd === next.cwd &&
                prev.modelId === next.modelId &&
                prev.modelReviewed === next.modelReviewed &&
                prev.worktree === next.worktree &&
                prev.autoApprove === next.autoApprove &&
                prev.nativeChoices === next.nativeChoices &&
                prev.attachments === next.attachments &&
                prev.resolvedMachineId === next.resolvedMachineId &&
                prev.resolvedWorkspaceId === next.resolvedWorkspaceId &&
                prev.resolvedCwd === next.resolvedCwd
              ) {
                return current
              }
              return { ...current, [pane.id]: next }
            })
          }}
          externalSubmitting={Boolean(submittingPanes[pane.id])}
          initialProjectId={resource.projectId}
          initialMachineId={resource.machineId}
          initialHarnessId={resource.harnessId}
          initialWorkspaceId={resource.workspaceId}
          initialCwd={resource.cwd}
          initialModelId={resource.modelId}
          requireModelReview={resource.requireModelReview}
          resumeSessionId={resource.resumeSessionId}
          resumeTitle={resource.resumeTitle}
          onClearResume={() => {
            bumpPaneRevision(pane.id)
            setWorkspace((current) => replacePaneResource(current, pane.id, { kind: 'new' }))
          }}
          onLoadProject={(id) => loadProject(id)}
          onLoadWorkspaces={(params) => { void loadWorkspaces(params) }}
          onEnsurePersonalWorkspace={!api.hasLegacyCredential ? ensurePersonalWorkspace : undefined}
          onCreateWorkspace={!api.hasLegacyCredential ? createWorkspaceAction : undefined}
          onProbeMachine={(machineId, cwd, signal) => api.probeMachineWorkspace(machineId, cwd ? { cwd } : {}, signal)}
          inspectCache={catalogCache}
          onEnsureCatalog={ensureCatalog}
          onStart={(input, message) => startFromPane(pane.id, resource, input, message)}
          onResumeOnly={(input) => resumeOnlyFromPane(pane.id, resource, input)}
          onCreateProject={() => setView('create-project')}
          onOpenMachines={() => open({ kind: 'machines' })}
          onOpenProject={(id) => open({ kind: 'project', projectId: id })}
          onOpenHarnesses={openHarnesses}
          referenceOptions={buildReferenceOptions(newWorkspaceScope.projectId, undefined, newWorkspaceScope)}
          onLoadReferences={() => {
            ensureReferenceData(newWorkspaceScope.projectId)
            ensureWorkspaceFiles(newWorkspaceScope)
          }}
          onSearchWorkspaceFiles={(query) => searchWorkspaceFiles(newWorkspaceScope, query)}
          onUploadAsset={!api.hasLegacyCredential && Boolean(api.currentUser) ? uploadComposerAsset : undefined}
          onRevokePreviewUrl={(url) => revokeBlobUrlIfUnused(url, { paneIds: new Set([pane.id]) })}
          injectedReference={injectedComposerRef?.targetKey === `pane:${pane.id}` ? { nonce: injectedComposerRef.nonce, option: injectedComposerRef.option } : null}
          leadingAction={dragHandle}
          workspaceActions={actions}
          showTitle={!isSplit}
        />
      )
    }

    if (resource.kind === 'project') {
      const project = projects.find((item) => item.id === resource.projectId)
      if (!project) {
        return (
          <div className="pane-unavailable">
            {actions ? <div className="pane-unavailable-actions">{actions}</div> : null}
            <Notice>项目不存在或你已失去访问权限。</Notice>
          </div>
        )
      }
      return (
        <ProjectLoader
          projectId={project.id}
          load={loadProject}
          onLoadCredentials={project.myRole === 'owner' ? ensureOwnerCredentials : undefined}
          onLoadDevices={canManageProject(project.myRole) ? ensureOwnerDevices : undefined}
          onLoadAccountPools={project.myRole === 'owner' ? loadOwnerAccountPools : undefined}
          onLoadMemories={loadMemoryCatalog}
          onLoadScripts={!api.hasLegacyCredential ? loadProjectScriptsAndCases : undefined}
        >
          <LazyBoundary fallback={<ModuleLoadingFallback />}>
          <ProjectView
            key={project.id}
            project={project}
            detail={projectDetails[project.id]}
            detailLoading={Boolean(projectDetailLoading[project.id])}
            detailError={projectDetailErrors[project.id] ?? null}
            machines={platform.machines}
            sessions={allSessions}
            currentUserId={activeUser?.id}
            currentUser={activeUser}
            origin={api.origin}
            leadingAction={dragHandle}
            actions={actions}
            showTitle={true}
            onRefresh={() => loadProject(project.id, true)}
            onStartChat={(params) => open({ kind: 'new', ...params })}
            onOpenHarnesses={openHarnesses}
            onAddLocation={async (pid, input) => {
              await api.addProjectLocation(pid, input)
              loadProject(pid, true)
            }}
            onRemoveLocation={async (pid, locId) => {
              await api.removeProjectLocation(pid, locId)
              loadProject(pid, true)
            }}
            onCreateInvitation={async (pid, input) => {
              const res = await api.createInvitation(pid, input)
              loadProject(pid, true)
              return res
            }}
            onRevokeInvitation={async (pid, invId) => {
              await api.revokeInvitation(pid, invId)
              loadProject(pid, true)
            }}
            onUpdateMemberRole={async (pid, uid, role) => {
              await api.updateProjectMemberRole(pid, uid, role)
              await Promise.all([refreshProjects(), loadProject(pid, true)])
            }}
            onRemoveMember={async (pid, uid) => {
              await api.removeProjectMember(pid, uid)
              await Promise.all([refreshProjects(), loadProject(pid, true)])
            }}
            onLeaveProject={async (pid) => {
              if (!activeUser?.id) return
              await api.removeProjectMember(pid, activeUser.id)
              await Promise.all([refreshProjects(), platform.refresh()])
            }}
            onBindDevice={async (pid, input) => {
              await api.bindProjectDevice(pid, input)
              loadProject(pid, true)
            }}
            onRemoveBoundDevice={async (pid, deviceId) => {
              await api.removeProjectBoundDevice(pid, deviceId)
              loadProject(pid, true)
            }}
            onProbeWorkspace={(targetMachineId, input, signal) => api.probeMachineWorkspace(targetMachineId, input, signal)}
            onUpdateProject={async (pid, patch) => {
              await api.updateProject(pid, patch)
              await Promise.all([refreshProjects(), loadProject(pid, true)])
            }}
            onInspectCatalog={(targetMachineId, targetHarnessId, cwd, signal) =>
              runInspect(targetMachineId, targetHarnessId, { kind: 'catalog', cwd, projectId: project.id, forceRefresh: true }, signal)
            }
            availableMemoryLibraries={memoryScopes.filter((entry) => entry.scope === 'library')}
            onCreateMemoryLibrary={!api.hasLegacyCredential ? async (input) => {
              const res = await api.createMemoryLibrary(input)
              loadMemoryCatalog(true)
              return res.library
            } : undefined}
            onOpenMemoryScope={!api.hasLegacyCredential ? (target) => {
              setMemoryFocusTarget({ nonce: Date.now(), ...target })
              selectSection('information')
            } : undefined}
            credentials={ownerCredentials}
            devices={availableProjectDevices}
            accountPools={ownerAccountPools}
            onSyncLocation={async (pid, locId) => {
              await api.syncProjectLocation(pid, locId)
              loadProject(pid, true)
            }}
            onInspectLocationDiff={(pid, locId, signal) => api.getProjectLocationDiff(pid, locId, signal)}
            projectScripts={projectScriptsByProject[project.id] ?? []}
            projectScriptsLoading={Boolean(projectScriptsLoading[project.id])}
            onRunProjectScript={!api.hasLegacyCredential ? async (script) => {
              const res = await api.runScript(script.id)
              const run: ScriptRun = { ...res.run, scriptName: res.run.scriptName ?? script.name }
              setScriptRunTitles((prev) => ({ ...prev, [run.id]: script.name }))
              setProjectScriptsByProject((prev) => ({
                ...prev,
                [project.id]: (prev[project.id] ?? []).map((item) =>
                  item.id === script.id ? { ...item, lastRunStatus: run.status, lastRunAt: run.createdAt } : item,
                ),
              }))
              open({ kind: 'script-run', runId: run.id, title: script.name }, 'right')
              toast.success(`已触发脚本「${script.name}」`)
              return run
            } : undefined}
            onOpenScriptLogs={!api.hasLegacyCredential ? (script) => {
              setScriptsFocusTarget({ nonce: Date.now(), projectId: project.id, scriptId: script.id, tab: 'runs' })
              selectSection('scripts')
            } : undefined}
            onOpenProjectScripts={!api.hasLegacyCredential ? (pid) => {
              setScriptsFocusTarget({ nonce: Date.now(), projectId: pid })
              selectSection('scripts')
            } : undefined}
            residentAgents={!api.hasLegacyCredential ? residentAgents.filter((agent) => agent.scope === 'project' && agent.projectId === project.id) : undefined}
            onOpenResidentAgent={!api.hasLegacyCredential ? (agent) => void handleOpenResidentAgent(agent) : undefined}
            onCreateResidentAgent={!api.hasLegacyCredential ? (parentAgentId) => handleOpenCreateResidentAgent({ scope: 'project', projectId: project.id, parentAgentId }) : undefined}
            onEditResidentAgent={!api.hasLegacyCredential ? handleOpenEditResidentAgent : undefined}
            onRolloverResidentAgent={!api.hasLegacyCredential ? (agent) => setRolloverAgentTarget(agent) : undefined}
            onToggleResidentAgentEnabled={!api.hasLegacyCredential ? (agent, enabled) => void handleToggleResidentAgentEnabled(agent, enabled) : undefined}
            onDeleteResidentAgent={!api.hasLegacyCredential ? (agent) => setDeleteAgentTarget(agent) : undefined}
            onBootstrapResidentTeam={!api.hasLegacyCredential ? () => handleBootstrapProjectResidentTeam(project.id) : undefined}
            projectCases={!api.hasLegacyCredential ? (projectCasesByProject[project.id] ?? []) : undefined}
            projectCasesLoading={Boolean(projectCasesLoading[project.id])}
            projectCasesError={projectCasesError[project.id] ?? null}
            onRefreshCases={!api.hasLegacyCredential ? () => loadProjectCases(project.id) : undefined}
            onLoadCaseDetail={!api.hasLegacyCredential ? (caseId, signal) => api.getCase(caseId, signal) : undefined}
            onDecideCase={!api.hasLegacyCredential ? handleDecideCase : undefined}
            onTakeoverCase={!api.hasLegacyCredential ? handleTakeoverCase : undefined}
            onOpenCaseSession={(sessionId) => open({ kind: 'session', sessionId })}
            onOpenScriptRun={!api.hasLegacyCredential ? (runId, title) => open({ kind: 'script-run', runId, title }, 'right') : undefined}
            onCaseUpdated={handleCaseUpdated}
          />
          </LazyBoundary>
        </ProjectLoader>
      )
    }

    if (resource.kind !== 'session') {
      return (
        <div className="pane-unavailable">
          {actions ? <div className="pane-unavailable-actions">{actions}</div> : null}
          <Notice>该资源请在对应模块中查看。</Notice>
        </div>
      )
    }

    const session = allSessions.find((item) => item.id === resource.sessionId)
    if (!session) {
      const shareState = sharedOpenState[resource.sessionId]
      const shareErr = shareState && typeof shareState === 'object' && 'error' in shareState ? shareState.error : null
      return (
        <section className="remote-pane" aria-label="对话">
          {actions || dragHandle ? (
            <header className="remote-pane-header">
              <div className="remote-pane-title">
                {dragHandle ? <div className="conversation-leading-action">{dragHandle}</div> : null}
                <strong>对话</strong>
              </div>
              <div className="remote-pane-actions">{actions ? <div className="remote-inline-actions">{actions}</div> : null}</div>
            </header>
          ) : null}
          <div className="pane-unavailable">
            <Notice tone={shareErr ? 'error' : 'warning'}>{shareErr ?? '对话尚未加载或已不可用。'}</Notice>
          </div>
        </section>
      )
    }

    return renderSessionView(session, {
      paneId: pane.id,
      onReadThrough: section === 'workspace' && pane.id === active.focusedPaneId && !view && !mobileRail && !memorySaveTarget ? (sequence) => unread.markReadThrough(session.id, sequence) : undefined,
      actions,
      dragHandle,
      isSplit,
      allowPopout: true,
    })
  }

  const railProps = {
    remote,
    onRemoteDragStart: (event: ReactDragEvent<HTMLElement>, resource: RemoteResource) => startWorkspaceDrag(event, { kind: 'rail-resource', resource }),
    api,
    user: api.currentUser,
    isLegacy: api.hasLegacyCredential,
    machines: platform.machines,
    sessions: allSessions,
    residentAgents,
    unreadSessionIds: unread.unreadSessionIds,
    projects,
    selected,
    error: Boolean(platform.error),
    onOpen: open,
    onOpenResidentAgent: !api.hasLegacyCredential ? (agent: ResidentAgent, placement?: OpenPlacement) => void handleOpenResidentAgent(agent, placement) : undefined,
    onCreateResidentAgent: !api.hasLegacyCredential ? handleOpenCreateResidentAgent : undefined,
    onEditResidentAgent: !api.hasLegacyCredential ? handleOpenEditResidentAgent : undefined,
    onRolloverResidentAgent: !api.hasLegacyCredential ? (agent: ResidentAgent) => setRolloverAgentTarget(agent) : undefined,
    onToggleResidentAgentEnabled: !api.hasLegacyCredential ? (agent: ResidentAgent, enabled: boolean) => void handleToggleResidentAgentEnabled(agent, enabled) : undefined,
    onDeleteResidentAgent: !api.hasLegacyCredential ? (agent: ResidentAgent) => setDeleteAgentTarget(agent) : undefined,
    onPopoutSession: popoutSession,
    canControlSession,
    onArchiveSession: (session: Session) => void archiveSession(session),
    onUnarchiveSession: (session: Session) => void unarchiveSession(session),
    onDeleteSession: (session: Session) => setDeleteSessionTarget(session),
    onPurgeArchivedSessions: (targets: Session[]) => setPurgeArchivedTargets(targets),
    onHandoffSession: (session: Session) => setHandoffTarget({ sessionId: session.id }),
    onSessionDragStart: (event: ReactDragEvent<HTMLElement>, session: Session) => startWorkspaceDrag(event, { kind: 'rail-session', sessionId: session.id }),
    onSessionDragEnd: endWorkspaceDrag,
    onNewProject: () => setView('create-project'),
    onAcceptInvite: () => setView('accept-invite'),
    onConnect: () => requestAccountAction('connect'),
    onLogout: () => {
      requestAccountAction('logout')
    },
  }

  const activeTabIndex = workspace.tabs.findIndex((tab) => tab.id === active.id)
  const switcherItems: ActionMenuItem[] = [
    ...workspace.tabs.map((tab, idx) => {
      const tabPanes = panesOf(tab.root)
      const resource = workspaceTitleResource(tab)
      const lead = resource ? title(resource) : '空工作区'
      const suffix = tabPanes.length > 1 ? ` · ${tabPanes.length} 分屏` : ''
      return {
        id: `switch-${tab.id}`,
        label: `${idx + 1}. ${lead}${suffix}`,
        ariaLabel: `切换到工作区标签 ${idx + 1}：${lead}${suffix}`,
        onSelect: () => setWorkspace((current) => activateTab(current, tab.id)),
      }
    }),
    ...(workspace.tabs.length > 1
      ? [
          {
            id: 'move-tab-left',
            label: '向左移动当前标签',
            icon: <ArrowLeft size={13} />,
            disabled: activeTabIndex <= 0,
            dividerBefore: true,
            onSelect: () => setWorkspace((current) => reorderTabs(current, active.id, activeTabIndex - 1)),
          },
          {
            id: 'move-tab-right',
            label: '向右移动当前标签',
            icon: <ArrowRight size={13} />,
            disabled: activeTabIndex < 0 || activeTabIndex >= workspace.tabs.length - 1,
            onSelect: () => setWorkspace((current) => reorderTabs(current, active.id, activeTabIndex + 1)),
          },
          {
            id: 'close-other-tabs',
            label: '关闭其他工作区标签',
            icon: <X size={13} />,
            dividerBefore: true,
            onSelect: () => requestLayoutClose({ kind: 'other-tabs', keepTabId: active.id }),
          },
        ]
      : []),
  ]

  const remoteViewList = windowSync.remoteMenuEntries
  const remoteMenuItems: ActionMenuItem[] = remoteViewList.flatMap((remoteView, index) => [
    {
      id: `focus-${remoteView.windowId}`,
      label: `定位独立视图：${remoteView.label}`,
      icon: <ExternalLink size={13} />,
      dividerBefore: index > 0,
      onSelect: () => windowSync.focusRemoteView(remoteView),
    },
    {
      id: `open-here-${remoteView.windowId}`,
      label: `在此工作区打开：${remoteView.label}`,
      icon: <LayoutDashboard size={13} />,
      onSelect: () => open({ kind: 'session', sessionId: remoteView.sessionId }),
    },
    {
      id: `close-remote-${remoteView.windowId}`,
      label: `请求关闭独立视图：${remoteView.label}`,
      icon: <X size={13} />,
      onSelect: () => windowSync.requestCloseRemoteView(remoteView),
    },
  ])

  return (
    <AccountBoundaryGate api={api} boundary={accountBoundary} dirty={hasUnsavedWork}><ModelPreferencesProvider key={identityKey} api={api} identityKey={identityKey}><div className="workspace-shell">
      <a className="skip-link" href={section === 'workspace' ? '#workspace-content' : `#section-${section}`}>跳到主要内容</a>
      <PrimaryNavigation
        section={section}
        user={activeUser}
        unread={unread.unreadSessionIds.size > 0}
        scriptsDirty={scriptsDirty}
        configurationDirty={configurationDirty}
        informationDirty={memoryDirty}
        deviceDirty={deviceDirty || remote.dirty}
        onSelect={selectSection}
      />
      <div className="primary-section" hidden={section !== 'workspace'}>
      <div className="desktop-rail">
        <WorkspaceRail {...railProps} collapsed={railCollapsed} onCollapse={() => setRailCollapsed((current) => !current)} />
      </div>
      <main id="workspace-content" tabIndex={-1} className="workspace-main" aria-label="工作区">
        <div
          className="workspace-tabs"
          onDragOver={(event) => {
            if (activeDrag || hasWorkspaceDragType(event.dataTransfer)) {
              event.preventDefault()
              event.dataTransfer.dropEffect = activeDrag?.kind === 'rail-session' ? 'copy' : 'move'
            }
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTabDropIndex(null)
          }}
          onDrop={(event) => {
            if (activeDrag || hasNonTextDropPayload(event.dataTransfer)) {
              event.preventDefault()
              handleTabBarDrop(event, tabDropIndex ?? undefined)
            }
          }}
        >
          <Button variant="quiet" className="icon-button mobile-only-btn" aria-label="打开工作区导航" title="打开工作区导航" onClick={() => setMobileRail(true)}>
            <Menu size={18} />
          </Button>
          <div role="tablist" aria-label="工作区标签">
            {workspace.tabs.map((tab, index) => {
              const tabPanes = panesOf(tab.root)
              const resource = workspaceTitleResource(tab)
              const baseName = resource ? title(resource) : '空工作区'
              return (
                <div
                  className={`workspace-tab ${tab.id === active.id ? 'tab-active' : ''}${tabDropIndex === index ? ' tab-drop-before' : ''}`}
                  key={tab.id}
                  onDragOver={(event) => {
                    if (activeDrag || hasWorkspaceDragType(event.dataTransfer)) {
                      event.preventDefault()
                      event.stopPropagation()
                      setTabDropIndex(index)
                    }
                  }}
                  onDrop={(event) => {
                    if (activeDrag || hasNonTextDropPayload(event.dataTransfer)) {
                      event.preventDefault()
                      event.stopPropagation()
                      handleTabBarDrop(event, index)
                    }
                  }}
                >
                  <Tooltip content={tabPanes.length > 1 ? `${baseName}（${tabPanes.length} 个分屏）` : baseName}>
                    <button
                      role="tab"
                      id={`tab-${tab.id}`}
                      draggable
                      aria-selected={tab.id === active.id}
                      aria-controls={`panel-${tab.id}`}
                      tabIndex={tab.id === active.id ? 0 : -1}
                      onDragStart={(event) => startWorkspaceDrag(event, { kind: 'tab', tabId: tab.id })}
                      onDragEnd={endWorkspaceDrag}
                      onClick={() => setWorkspace((current) => activateTab(current, tab.id))}
                      onKeyDown={(event) => {
                        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                        if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                          event.preventDefault()
                          const nextIdx = index + (event.key === 'ArrowRight' ? 1 : -1)
                          if (nextIdx >= 0 && nextIdx < workspace.tabs.length) {
                            setWorkspace((current) => reorderTabs(current, tab.id, nextIdx))
                            requestAnimationFrame(() => document.getElementById(`tab-${tab.id}`)?.focus())
                          }
                          return
                        }
                        const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
                        if (offset) {
                          event.preventDefault()
                          const next = workspace.tabs[(index + offset + workspace.tabs.length) % workspace.tabs.length]
                          setWorkspace((current) => activateTab(current, next.id))
                          document.getElementById(`tab-${next.id}`)?.focus()
                        } else if (event.key === 'Delete') {
                          event.preventDefault()
                          requestLayoutClose({ kind: 'tab', tabId: tab.id })
                        }
                      }}
                    >
                      {baseName}
                    </button>
                  </Tooltip>
                  <Button variant="quiet" className="tab-close" aria-label={`关闭工作区 ${index + 1}`} title="仅关闭工作区布局" onClick={() => requestLayoutClose({ kind: 'tab', tabId: tab.id })}>
                    <X size={13} />
                  </Button>
                </div>
              )
            })}
          </div>
          {activeDrag && (activeDrag.kind === 'rail-session' || activeDrag.kind === 'pane') ? (
            <div
              data-tab-dropzone="new-tab"
              aria-label="拖放到此处作为新标签打开"
              className={`workspace-tab-dropzone${tabDropIndex === workspace.tabs.length ? ' is-active' : ''}`}
              onDragOver={(event) => {
                event.preventDefault()
                event.stopPropagation()
                setTabDropIndex(workspace.tabs.length)
              }}
              onDrop={(event) => {
                event.preventDefault()
                event.stopPropagation()
                handleTabBarDrop(event, workspace.tabs.length)
              }}
            >
              + 新标签
            </div>
          ) : null}
          <Button variant="quiet" className="icon-button workspace-add" aria-label="新建工作区" title="新建工作区" onClick={() => open({ kind: 'new' }, 'tab')}>
            <Plus size={16} />
          </Button>
          <div className="workspace-tabs-end">
            {remoteViewList.length > 0 ? (
              <ActionMenu
                label="独立会话视图管理"
                title="管理已打开的独立浏览器视图"
                icon={<AppWindow size={15} />}
                items={remoteMenuItems}
              />
            ) : null}
            {workspace.tabs.length > 1 ? (
              <ActionMenu
                label="工作区标签列表与排序"
                title="切换或整理工作区标签"
                icon={<Layers size={15} />}
                items={switcherItems}
              />
            ) : null}
          </div>
          <Button variant="quiet" className="icon-button mobile-only-btn mobile-quick-create" aria-label="快速新建对话" title="新建对话" onClick={() => open({ kind: 'new' })}>
            <SquarePen size={16} />
          </Button>
        </div>

        {platform.error ? (
          <div className="page-error">
            <Notice tone="error">
              {platform.error}
              <Button variant="quiet" size="sm" onClick={() => void perform(async () => { await platform.refresh() })}>重试连接</Button>
            </Notice>
          </div>
        ) : null}
        {projectsError ? (
          <div className="page-error">
            <Notice tone="error">
              项目同步失败：{projectsError}
              <Button variant="quiet" size="sm" onClick={() => void refreshProjects()}>重试加载项目</Button>
            </Notice>
          </div>
        ) : null}
        {movingPane ? <div className="workspace-move-mode" role="status"><span>选择目标位置，可先切换标签</span><Button variant="quiet" size="sm" onClick={cancelMoveMode}>取消移动</Button></div> : null}

        {workspace.tabs.map((tab) => {
          const tabPanes = panesOf(tab.root)
          const adjacentTab = workspace.tabs.find((candidate) => candidate.id !== tab.id && panesOf(candidate.root).length > 0)
          return (
            <section className="workspace-surface" role="tabpanel" aria-labelledby={`tab-${tab.id}`} id={`panel-${tab.id}`} key={tab.id} hidden={tab.id !== active.id}>
              <WorkspaceCanvas
                workspace={tab}
                title={title}
                render={renderPane}
                onFocus={(id) => setWorkspace((current) => focusPane(current, id))}
                onSplit={handleSplitWithDuplicatePreserve}
                onClose={(id) => requestLayoutClose({ kind: 'pane', paneId: id })}
                onResize={(id, ratio) => setWorkspace((current) => resizeSplit(current, id, ratio))}
                activeDrag={tab.id === active.id ? activeCanvasDrag : null}
                canReplaceCenter={isDisposableNewPane}
                onPaneDragStart={(event, pane) => startWorkspaceDrag(event, { kind: 'pane', tabId: tab.id, paneId: pane.id })}
                onPaneDragEnd={endWorkspaceDrag}
                onPaneDrop={handlePaneDrop}
                onMovePane={dnd.startMovePane}
                onChooseDockPosition={dnd.chooseDockPosition}
                onDetachPane={(paneId) => setWorkspace((current) => detachPaneToTab(current, paneId))}
                onSwapWithSibling={tabPanes.length > 1 ? (paneId) => {
                  const idx = tabPanes.findIndex((item) => item.id === paneId)
                  const sibling = tabPanes[(idx + 1) % tabPanes.length]
                  if (sibling && sibling.id !== paneId) {
                    setWorkspace((current) => movePaneToPane(current, paneId, sibling.id, 'center'))
                  }
                } : undefined}
                onCombineIntoAdjacentTab={tabPanes.length === 1 && adjacentTab ? (paneId) => {
                  const targetPane = panesOf(adjacentTab.root)[0]
                  if (targetPane) setWorkspace((current) => movePaneToPane(current, paneId, targetPane.id, 'right'))
                } : undefined}
                onPopoutSession={popoutSession}
                onPopoutResource={resource => { if (remoteResourceKey(resource)) popoutRemote(resource as RemoteResource) }}
              />
            </section>
          )
        })}
      </main>
      </div>

      <div className="primary-section" id="section-devices" tabIndex={-1} hidden={section !== 'devices'}>
        {visitedSections.has('devices') ? <LazyBoundary fallback={<ModuleLoadingFallback />}><DeviceWorkspace key={`${identityKey}:devices`} api={api} active={section === 'devices'} machines={platform.machines} nodeTargetVersion={nodeTargetVersion} resource={deviceResource} onNodeSelect={next => open(next)} onEnroll={(initialMode) => { setEnrollInitialMode(initialMode ?? 'node'); setView('enroll') }} onMachineUpdated={platform.updateMachineMetadata} onRefreshMachines={platform.refresh} onConnectionSettings={remote.configure} onConnectionsChanged={() => { remote.refresh(); ensureOwnerDevices(true) }} onOpenConnection={device => { if (device.type === 'kubernetes') open({ kind: 'kubernetes', deviceId: device.id }); else void remote.start(device, 'ssh').then(session => open({ kind: 'terminal', sessionId: session.id }, 'tab')).catch(caught => toast.error(errorMessage(caught))) }} onDirtyChange={markDeviceDirty}>{(mobileDeviceNavButton, nodeActive, deviceContext) => (
        <main className="module-main" aria-label="设备">
          {platform.error ? <div className="page-error"><Notice tone="error">{platform.error}<Button variant="quiet" size="sm" onClick={() => void perform(async () => { await platform.refresh() })}>重试连接</Button></Notice></div> : null}
          {deviceResource.kind === 'machines' ? (
            <Overview
              connected
              machines={platform.machines}
              sessions={allSessions}
              machineId={deviceResource.machineId ?? null}
              currentUserId={api.currentUser?.id}
              nodeTargetVersion={nodeTargetVersion}
              canManageNodeUpdate={isSiteAdmin}
              leadingAction={mobileDeviceNavButton}
              addDeviceAction={deviceContext.addDeviceAction}
              connections={deviceContext.connections}
              connectionsLoading={deviceContext.connectionsLoading}
              onConnection={deviceContext.openConnection}
              onConnect={() => setView('connect')}
              onEnroll={() => { setEnrollInitialMode('node'); setView('enroll') }}
              onCreate={(targetMachineId) => open({ kind: 'new', machineId: targetMachineId })}
              onSession={(session) => open({ kind: 'session', sessionId: session.id })}
              onMachine={(id) => open({ kind: 'machine', machineId: id })}
              onOpenMachine={(id, options) => open({ kind: 'machine', machineId: id, ...options })}
              onMachineSettings={inspectMachine}
              onUpdateMachine={handleUpdateMachine}
              onBatchUpdateMachines={handleBatchUpdateMachines}
            />
          ) : (
            <LazyBoundary fallback={<ModuleLoadingFallback />}>
            <MachineView
              api={api}
              machine={platform.machines.find((item) => item.id === deviceResource.machineId)}
              resource={deviceResource}
              projects={projects}
              projectDetails={projectDetails}
              sessions={allSessions}
              projectError={deviceResource.projectId ? projectDetailErrors[deviceResource.projectId] : null}
              currentUserId={api.currentUser?.id}
              nodeTargetVersion={nodeTargetVersion}
              canManageNodeUpdate={isSiteAdmin}
              accountPools={ownerAccountPools}
              leadingAction={mobileDeviceNavButton}
              active={nodeActive}
              onLoadProject={loadProject}
              onInspect={runInspect}
              onCancelInspect={cancelInspect}
              onStartChat={(params) => open({ kind: 'new', ...params })}
              onOpenProject={(id) => open({ kind: 'project', projectId: id })}
              onOpenSession={(session) => open({ kind: 'session', sessionId: session.id })}
              onNavigate={(next) => open(next)}
              onBack={() => open({ kind: 'machines' })}
              onSettings={() => inspectMachine(deviceResource.machineId)}
              onEditDescription={deviceContext.editDescription}
              onEditCapacity={deviceContext.editCapacity}
              onClusterUpdated={() => { void platform.refresh().catch(() => {}) }}
              onUpdateMachine={handleUpdateMachine}
            />
            </LazyBoundary>
          )}
        </main>
        )}</DeviceWorkspace></LazyBoundary> : null}
      </div>
      {visitedSections.has('scripts') ? (
        <div className="primary-section" id="section-scripts" tabIndex={-1} hidden={section !== 'scripts'} key={`${identityKey}:scripts`}>
          <LazyBoundary fallback={<ModuleLoadingFallback />}>
          <ScriptsWorkspace
            api={api}
            active={section === 'scripts'}
            projects={projects}
            machines={platform.machines}
            hasLegacyCredential={api.hasLegacyCredential}
            onDirtyChange={markScriptsDirty}
            focusTarget={scriptsFocusTarget}
            onOpenRunInWorkspace={(run) => {
              if (run.scriptName) {
                setScriptRunTitles((prev) => ({ ...prev, [run.id]: run.scriptName! }))
              }
              const existing = findScriptRunView(workspaceRef.current, run.id)
              if (existing) {
                setWorkspace((current) => focusView(current, existing.tabId, existing.paneId))
              } else {
                setWorkspace((current) => openResource(current, { kind: 'script-run', runId: run.id, ...(run.scriptName ? { title: run.scriptName } : {}) }, 'right'))
              }
              selectSection('workspace')
              setMobileRail(false)
            }}
          />
          </LazyBoundary>
        </div>
      ) : null}
      {visitedSections.has('configuration') ? <div className="primary-section" id="section-configuration" tabIndex={-1} hidden={section !== 'configuration'} key={`${identityKey}:configuration`}><LazyBoundary fallback={<ModuleLoadingFallback />}><ConfigurationWorkspace api={api} enableCloudSkills={cloudSkillsEnabled} isAdmin={isSiteAdmin} onSystemSettingsChanged={handleSystemSettingsChanged} projects={projects} onCloudSkillsChanged={setCloudSkills} onDirtyChange={markConfigurationDirty} active={section === 'configuration'} machines={platform.machines} sessions={allSessions} events={platform.eventsBySession} /></LazyBoundary></div> : null}
      {visitedSections.has('information') ? <div className="primary-section" id="section-information" tabIndex={-1} hidden={section !== 'information'} key={`${identityKey}:information`}><LazyBoundary fallback={<ModuleLoadingFallback />}><MemoryWorkspace api={api} active={section === 'information'} enableUnifiedDrive={true} machines={platform.machines} residentAgents={residentAgents} devices={ownerDevices} onDirtyChange={markMemoryDirty} sessions={allSessions} projects={projects} projectDetails={projectDetails} currentUserId={activeUser?.id} events={platform.eventsBySession} focusTarget={memoryFocusTarget} tableFocusTarget={tableFocusTarget} driveFocusTarget={driveFocusTarget} onOpenSession={(sessionId) => open({ kind: 'session', sessionId })} onOpenResource={handleOpenResource} onCloudSkillsChanged={refreshCloudSkills} onTablesChanged={references.invalidateTableReferences} onLibrariesChanged={() => {
        loadMemoryCatalog(true)
        void refreshProjects()
        for (const pid of projectLoadedRef.current) {
          void loadProject(pid, true)
        }
      }} /></LazyBoundary></div> : null}
      <div className="primary-section" id="section-account" tabIndex={-1} hidden={section !== 'account'}>
        <main className="module-main account-canvas" aria-label="账户">
          <div className="module-body">
            <header className="account-titlebar">
              <h1>账户</h1>
              <div className="account-title-actions">
                {!api.hasLegacyCredential ? (
                  <UIButton variant="outline" size="sm" onClick={() => setView('accept-invite')}>
                    <Ticket size={13} />接受项目邀请
                  </UIButton>
                ) : null}
                <UIButton variant="outline" size="sm" onClick={() => requestAccountAction('connect')}>
                  <Settings2 size={13} />高级连接设置
                </UIButton>
              </div>
            </header>

            <section className="account-group" aria-label="个人资料">
              <div className="account-group-row">
                <AccountProfileHeader
                  user={activeUser}
                  fallbackHost={new URL(api.origin).host}
                  canEditAvatar={!api.hasLegacyCredential && Boolean(activeUser)}
                  onEditAvatar={() => setView('avatar')}
                />
              </div>
              {api.hasLegacyCredential ? (
                <div className="account-group-row">
                  <p className="m-0 text-xs text-muted-foreground">信息、脚本与配置需要使用本地账户登录。</p>
                </div>
              ) : null}
            </section>

            {!api.hasLegacyCredential && Boolean(activeUser) ? (
              <LazyBoundary fallback={null}>
              <AccountTokensPanel
                key={`${identityKey}:account-tokens`}
                api={api}
                active={section === 'account'}
                projects={projects}
              />
              </LazyBoundary>
            ) : null}

            <section className="account-group" aria-label="退出登录">
              <div className="account-group-row account-danger-row">
                <div className="account-danger-copy">
                  <strong>{api.hasLegacyCredential ? '断开当前连接' : '退出登录'}</strong>
                  <span>{api.hasLegacyCredential ? '清除当前管理令牌并返回登录页。' : '退出当前账号并返回登录页。'}</span>
                </div>
                <UIButton variant="destructive" size="sm" onClick={railProps.onLogout}>
                  <LogOut size={13} />{api.hasLegacyCredential ? '断开直连' : '退出登录'}
                </UIButton>
              </div>
            </section>
          </div>
        </main>
      </div>

      {mobileRail && section === 'workspace' ? (
        <Modal title="工作区导航" className="workspace-drawer" dismissOnBackdrop close={() => setMobileRail(false)}>
          <WorkspaceRail {...railProps} />
        </Modal>
      ) : null}
      {renderWindowClosePrompt()}
      <DiscardConfirmDialog
        open={Boolean(pendingLayoutClose)}
        title="放弃未发送的新对话草稿？"
        description="关闭此工作区视图会丢弃尚未发送的新对话草稿。已建立的会话不会被结束，会话内草稿仍可通过重新打开会话恢复。"
        cancelLabel="保留草稿"
        confirmLabel="丢弃草稿并关闭"
        onCancel={() => setPendingLayoutClose(null)}
        onConfirm={confirmLayoutClose}
      />
      {pendingAccountAction === 'connect' ? (
        <DiscardConfirmDialog
          title="放弃未保存的修改？"
          description="切换连接会清除本页未保存内容，请先确认是否需要保存。"
          cancelLabel="继续编辑"
          confirmLabel="继续连接设置"
          onCancel={() => setPendingAccountAction(null)}
          onConfirm={() => {
            setPendingAccountAction(null)
            runAccountAction('connect')
          }}
        />
      ) : null}
      {pendingAccountAction === 'logout' ? (
        <ConfirmDialog
          title={hasUnsavedWork ? '放弃未保存的修改并退出？' : api.hasLegacyCredential ? '确认断开直连？' : '确认退出登录？'}
          description={
            hasUnsavedWork
              ? '退出后，本页未发送的消息、未保存编辑和待重试操作会被清除。'
              : api.hasLegacyCredential
                ? '断开后将返回登录页，当前内存中的管理令牌会被清除。'
                : '退出后将返回登录页，需要重新登录以继续使用。'
          }
          cancelLabel={hasUnsavedWork ? '继续编辑' : '取消'}
          confirmLabel={hasUnsavedWork ? '丢弃并退出' : api.hasLegacyCredential ? '断开直连' : '退出登录'}
          variant="danger"
          onCancel={() => setPendingAccountAction(null)}
          onConfirm={() => {
            setPendingAccountAction(null)
            runAccountAction('logout')
          }}
        />
      ) : null}

      {view === 'connect' ? (
        <ConnectionDialog
          current={api.hasLegacyCredential ? api : null}
          close={() => setView(null)}
          onConnect={(next) => {
            resetScopedState()
            setApi(next)
            setAuthPhase('authenticated')
            setView(null)
          }}
          onDisconnect={() => {
            resetScopedState()
            setApi(initialApi ?? new PlatformApi())
            setAuthPhase('unauthenticated')
            setView(null)
          }}
        />
      ) : null}

      {view === 'enroll' ? (
        <EnrollmentDialog
          api={api}
          initialMode={enrollInitialMode}
          close={() => setView(null)}
          onClusterCreated={(created) => {
            void platform.refresh().catch(() => {})
            open({ kind: 'machine', machineId: created.id })
          }}
        />
      ) : null}

      {view === 'machine' && dialogMachine ? (
        <MachineDialog
          machine={dialogMachine}
          sessions={allSessions}
          canManage={!api.currentUser || !dialogMachine.ownerId || dialogMachine.ownerId === api.currentUser.id}
          close={() => setView(null)}
          revoke={async () => {
            await api.revoke(dialogMachine.id)
            setView(null)
            void platform.refresh().catch(() => {})
            void refreshProjects().catch(() => {})
          }}
          busy={busy}
        />
      ) : null}

      {view === 'avatar' && activeUser && !api.hasLegacyCredential ? (
        <AvatarEditorModal
          user={activeUser}
          close={() => setView(null)}
          onSave={async (avatar) => {
            const expectedKey = api.identityKey
            const updated = await api.updateAvatar(avatar)
            setProfileOverride({ key: expectedKey, user: updated })
          }}
        />
      ) : null}

      {view === 'create-project' ? (
        <LazyBoundary fallback={null}>
        <CreateProjectModal
          close={() => setView(null)}
          machines={platform.machines}
          currentUserId={activeUser?.id}
          onProbeWorkspace={(targetMachineId, input, signal) => api.probeMachineWorkspace(targetMachineId, input, signal)}
          onCreate={async (name, extra) => {
            const project = await api.createProject({ name, ...extra })
            setView(null)
            await refreshProjects()
            open({ kind: 'project', projectId: project.id })
          }}
        />
        </LazyBoundary>
      ) : null}

      {(view === 'accept-invite' || (pendingInviteToken && !api.hasLegacyCredential)) ? (
        <LazyBoundary fallback={null}>
        <AcceptInviteModal
          initialToken={pendingInviteToken}
          currentUserEmail={api.currentUser?.email}
          onPreview={previewInvite}
          onAccept={async (token) => {
            const project = await api.acceptInvitation(token)
            setPendingInviteToken(null)
            setView(null)
            await refreshProjects()
            open({ kind: 'project', projectId: project.id })
          }}
          close={() => {
            setPendingInviteToken(null)
            setView(null)
          }}
        />
        </LazyBoundary>
      ) : null}
      {residentAgentModal ? (() => {
        const scope = residentAgentModal.mode === 'edit' ? residentAgentModal.agent.scope : residentAgentModal.scope
        const targetProjectId = residentAgentModal.mode === 'edit' ? residentAgentModal.agent.projectId : residentAgentModal.projectId
        const targetProject = targetProjectId ? projects.find((item) => item.id === targetProjectId) : undefined
        const targetProjectLocations = targetProjectId ? (projectDetails[targetProjectId]?.locations ?? []) : []
        const siblings = residentAgents.filter(
          (item) => item.scope === scope && (scope !== 'project' || item.projectId === targetProjectId),
        )
        return (
          <ResidentAgentModal
            scope={scope}
            projectId={targetProjectId}
            projectName={targetProject?.name}
            editingAgent={residentAgentModal.mode === 'edit' ? residentAgentModal.agent : null}
            initialParentAgentId={residentAgentModal.mode === 'create' ? residentAgentModal.parentAgentId : undefined}
            siblingAgents={siblings}
            machines={platform.machines}
            devices={ownerDevices}
            scripts={dutyModalScripts}
            channels={dutyModalChannels}
            defaultMachineId={targetProject?.defaultMachineId}
            defaultHarnessId={targetProject?.defaultHarnessId}
            defaultModelId={targetProject?.defaultModelId}
            defaultCwd={targetProjectLocations[0]?.cwd}
            onInspectCatalog={(targetMachineId, targetHarnessId, cwd, signal) =>
              runInspect(
                targetMachineId,
                targetHarnessId,
                { kind: 'catalog', cwd, ...(targetProjectId ? { projectId: targetProjectId } : {}) },
                signal,
              )
            }
            onProbeWorkspace={(targetMachineId, input, signal) =>
              api.probeMachineWorkspace(targetMachineId, input, signal)
            }
            onDryRunCases={!api.hasLegacyCredential ? (input) => api.dryRunCases(input) : undefined}
            onClose={() => setResidentAgentModal(null)}
            onSubmit={handleSaveResidentAgent}
          />
        )
      })() : null}

      {caseHandoffTarget ? (() => {
        const sourceSession = allSessions.find((item) => item.id === caseHandoffTarget.sessionId)
        if (!sourceSession) return null
        return (
          <CaseHandoffModal
            session={sourceSession}
            upToSequence={caseHandoffTarget.upToSequence}
            initialObjective={caseHandoffTarget.initialObjective}
            onSubmit={handleHandoffCaseSubmit}
            onClose={() => setCaseHandoffTarget(null)}
          />
        )
      })() : null}

      {inspectCaseTarget ? (
        <CaseDetailModal
          caseId={inspectCaseTarget.caseId}
          initialCase={inspectCaseTarget.initialCase}
          onLoadDetail={(caseId, signal) => api.getCase(caseId, signal)}
          onDecide={handleDecideCase}
          onTakeover={handleTakeoverCase}
          onOpenSession={(sessionId) => open({ kind: 'session', sessionId })}
          onOpenScriptRun={(runId, title) => open({ kind: 'script-run', runId, title }, 'right')}
          onCaseUpdated={handleCaseUpdated}
          onClose={() => setInspectCaseTarget(null)}
        />
      ) : null}

      {rolloverAgentTarget ? (
        <RolloverResidentAgentModal
          agent={rolloverAgentTarget}
          onClose={() => setRolloverAgentTarget(null)}
          onConfirm={(note) => handleConfirmRolloverResidentAgent(rolloverAgentTarget, note)}
        />
      ) : null}

      <AppDangerConfirmDialogs
        deleteAgentTarget={deleteAgentTarget}
        deletingAgent={deletingAgent}
        onCancelDeleteAgent={() => { if (!deletingAgent) setDeleteAgentTarget(null) }}
        onConfirmDeleteAgent={() => void handleConfirmDeleteResidentAgent()}
        deleteSessionTarget={deleteSessionTarget}
        deletingSession={deletingSession}
        onCancelDeleteSession={() => { if (!deletingSession) setDeleteSessionTarget(null) }}
        onConfirmDeleteSession={() => void handleConfirmDeleteSession()}
        purgeArchivedTargets={purgeArchivedTargets}
        purgingArchived={purgingArchived}
        onCancelPurgeArchived={() => { if (!purgingArchived) setPurgeArchivedTargets(null) }}
        onConfirmPurgeArchived={() => void handleConfirmPurgeArchivedSessions()}
      />
    </div><RemoteDialogs remote={remote} />{renderMemorySaveDialog()}{renderShareDialog()}{renderHandoffDialog()}</ModelPreferencesProvider></AccountBoundaryGate>
  )
}
