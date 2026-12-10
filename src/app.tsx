import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { DragEvent as ReactDragEvent, ReactNode } from 'react'
import { AppWindow, ArrowLeft, ArrowRight, ExternalLink, Layers, LayoutDashboard, LogOut, Menu, Plus, Settings2, SquarePen, Ticket, X } from 'lucide-react'
import { ApiError, ConversationStartError, PlatformApi, sessionAttachmentUrl } from './api'
import type { AccountBoundary } from './api'
import type {
  AuthStatus,
  ComposerAttachmentItem,
  CreateResidentAgentInput,
  CreateWorkspaceInput,
  InspectInput,
  InspectResult,
  Machine,
  MessageAttachment,
  MessageInput,
  MessageReference,
  Operation,
  OpenSession,
  PresenceViewer,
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
  WorkspaceFileEntry,
} from './types'
import type { Credential, DeviceProfile, DeviceType } from './device-resource-contract'
import type { AccountPool } from './account-sync-contract'
import type { CloudSkillSummary } from './cloud-skill-contract'
import { buildCloudSkillTokens, canCreateProjectSession, canManageProject, consumeInviteFragment, encodeFileToBase64, mergeComposerTokens } from './composer-helpers'
import type { ComposerReferenceOption } from './composer-helpers'
import { catalogAutoRefreshSignal, catalogMachineVersion, isClusterOwner } from './catalog-status'
import type { CatalogCacheEntry, EnsureCatalogFn, EnsureCatalogOptions, EnsureCatalogParams, ModelSettingsEntryState } from './catalog-status'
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
import { useSessionPresence, useShareReadingPosition } from './session-presence'
import { SessionShareModal } from './session-share-modal'
import { ConnectionDialog, EnrollmentDialog, MachineDialog } from './dialogs'
import type { DeviceResource } from './machine-view'
import type { DriveFocusTarget, MemoryFocusTarget, TableFocusTarget } from './memory-workspace'
import { formatBytes } from './storage-helpers'
import type { MemoryScope, MemoryScopeInfo } from './memory-contract'
import type { TableSummary } from './table-contract'
import { NewConversationPage } from './new-conversation'
import type { NewConversationSnapshot } from './new-conversation'
import { Overview } from './overview'
import { WorkspaceCanvas } from './workspace-canvas'
import type { ActiveCanvasDrag } from './workspace-canvas'
import { WorkspaceRail } from './workspace-rail'
import { ResidentAgentModal, RolloverResidentAgentModal } from './resident-agent-modal'
import { bootstrapProjectResidentTeam } from './resident-agent-bootstrap'
import { useRemoteWorkspace } from './use-remote-workspace'
import { RemoteDialogs } from './remote-settings'
import { KubernetesPane } from './kubernetes-workspace'
import { buildRemoteWindowUrl, parseRemoteWindow } from './remote-navigation'

const AccountTokensPanel = lazy(() => import('./account-tokens-panel').then((m) => ({ default: m.AccountTokensPanel })))
const ConfigurationWorkspace = lazy(() => import('./configuration-workspace').then((m) => ({ default: m.ConfigurationWorkspace })))
const DeviceWorkspace = lazy(() => import('./device-workspace').then((m) => ({ default: m.DeviceWorkspace })))
const ScriptsWorkspace = lazy(() => import('./scripts-workspace').then((m) => ({ default: m.ScriptsWorkspace })))
const ScriptRunPane = lazy(() => import('./script-run-console').then((m) => ({ default: m.ScriptRunPane })))
const MemorySplitPane = lazy(() => import('./workspace-resource-panes').then((m) => ({ default: m.MemorySplitPane })))
const TableSplitPane = lazy(() => import('./workspace-resource-panes').then((m) => ({ default: m.TableSplitPane })))
const PublicShareView = lazy(() => import('./public-share-view').then((m) => ({ default: m.PublicShareView })))
const PublicTableShareView = lazy(() => import('./public-table-share-view').then((m) => ({ default: m.PublicTableShareView })))
const EmailActionConfirmView = lazy(() => import('./email-action-confirm-view').then((m) => ({ default: m.EmailActionConfirmView })))
const MachineView = lazy(() => import('./machine-view').then((m) => ({ default: m.MachineView })))
const MemoryWorkspace = lazy(() => import('./memory-workspace').then((m) => ({ default: m.MemoryWorkspace })))
const ProjectView = lazy(() => import('./project-view').then((m) => ({ default: m.ProjectView })))
const CreateProjectModal = lazy(() => import('./project-view').then((m) => ({ default: m.CreateProjectModal })))
const AcceptInviteModal = lazy(() => import('./project-view').then((m) => ({ default: m.AcceptInviteModal })))
const RemoteSessionPane = lazy(() => import('./remote-session-pane').then((m) => ({ default: m.RemoteSessionPane })))

function ModuleLoadingFallback() {
  return (
    <div className="flex h-full min-h-[240px] w-full items-center justify-center text-sm text-muted-foreground" role="status" aria-live="polite">
      正在加载模块…
    </div>
  )
}
import type { RemoteResource } from './workspace-state'
import type { RemoteSession as ExternalSession } from './remote-contract'
import {
  activateTab,
  activeWorkspace,
  closeOtherTabs,
  closePane,
  closeTab,
  createWorkspaceState,
  detachPaneToTab,
  dockResourceAtPane,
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
  mergeTabIntoPane,
  movePaneToPane,
  openResource,
  openResourceAtTabIndex,
  panesOf,
  reorderTabs,
  resizeSplit,
  resolveMachineSection,
  splitPane,
  workspaceTitleResource,
} from './workspace-state'
import type { DockPosition, LayoutNode, OpenPlacement, Pane, Resource, WorkspaceState } from './workspace-state'
import {
  WORKSPACE_DRAG_MIME,
  buildAccountViewScope,
  buildPopoutSessionUrl,
  createRandomToken,
  hasNonTextDropPayload,
  hasWorkspaceDragType,
  openAccountWindowChannel,
  parseAndValidateWorkspaceDrag,
  parsePopoutLaunchParams,
  serializeWorkspaceDrag,
} from './workspace-window-sync'
import type { ParsedPopoutLaunch, WindowChannelHandle, WorkspaceDragSource } from './workspace-window-sync'

type AuthPhase = 'checking' | 'unauthenticated' | 'authenticated'
type ModalView = 'connect' | 'enroll' | 'machine' | 'create-project' | 'accept-invite' | 'avatar' | null
type CatalogEntry = CatalogCacheEntry
type PendingLayoutClose =
  | { kind: 'tab'; tabId: string }
  | { kind: 'pane'; paneId: string }
  | { kind: 'other-tabs'; keepTabId: string }
type RemoteSessionView = { windowId: string; sessionId: string; hasDirtyDraft: boolean }

function replacePaneResourceInNode(node: LayoutNode, paneId: string, resource: Resource): LayoutNode {
  if (node.type === 'pane') return node.id === paneId ? { ...node, resource } : node
  const first = replacePaneResourceInNode(node.first, paneId, resource)
  const second = replacePaneResourceInNode(node.second, paneId, resource)
  return first === node.first && second === node.second ? node : { ...node, first, second }
}

function replacePaneResourceIfMatch(state: WorkspaceState, paneId: string, expectedResource: Resource, nextResource: Resource): WorkspaceState {
  let changed = false
  const tabs = state.tabs.map((tab) => {
    if (!tab.root) return tab
    const visit = (node: LayoutNode): LayoutNode => {
      if (node.type === 'pane') {
        if (node.id === paneId && node.resource === expectedResource) {
          changed = true
          return { ...node, resource: nextResource }
        }
        return node
      }
      const first = visit(node.first)
      const second = visit(node.second)
      return first === node.first && second === node.second ? node : { ...node, first, second }
    }
    const nextRoot = visit(tab.root)
    return nextRoot === tab.root ? tab : { ...tab, root: nextRoot }
  })
  return changed ? { ...state, tabs } : state
}

function replacePaneResource(state: WorkspaceState, paneId: string, resource: Resource): WorkspaceState {
  let changed = false
  const tabs = state.tabs.map((tab) => {
    if (!tab.root) return tab
    const nextRoot = replacePaneResourceInNode(tab.root, paneId, resource)
    if (nextRoot === tab.root) return tab
    changed = true
    return { ...tab, root: nextRoot }
  })
  return changed ? { ...state, tabs } : state
}

export function catalogCacheKey(machineId: string, harnessId: string, cwd: string, projectId?: string, sessionId?: string): string {
  const base = `${machineId}::${harnessId}::${cwd}::${projectId ?? ''}`
  return sessionId ? `${base}::session:${sessionId}` : base
}

export function pruneModelStatesAfterBase(
  prevStates: Record<string, ModelSettingsEntryState> | undefined,
  prevResult: InspectResult | undefined,
  incomingResult: InspectResult,
  nextResult: InspectResult,
  clearLoading: boolean,
): Record<string, ModelSettingsEntryState> | undefined {
  if (!prevStates) return undefined
  const incomingSucceeded = Boolean(
    incomingResult.catalog?.state === 'ready' &&
    (!incomingResult.catalog.activity || incomingResult.catalog.activity === 'idle') &&
    !incomingResult.catalog.error &&
    !incomingResult.catalog.errorCode,
  )
  const prevModelsById = new Map((prevResult?.models ?? []).map((model) => [model.id, model]))
  const incomingModelsById = new Map((incomingResult.models ?? []).map((model) => [model.id, model]))
  const nextModelsById = new Map((nextResult.models ?? []).map((model) => [model.id, model]))
  let changed = false
  const next: Record<string, ModelSettingsEntryState> = {}
  for (const [modelId, state] of Object.entries(prevStates)) {
    const nextModel = nextModelsById.get(modelId)
    const incomingModel = incomingModelsById.get(modelId)
    const prevModel = prevModelsById.get(modelId)
    const isFailure = state.activity === 'failed' || Boolean(state.error?.trim()) || Boolean(state.errorCode)
    const incomingProbedThisModel = Boolean(
      incomingSucceeded &&
      incomingResult.catalog?.modelId === modelId &&
      (incomingModel?.configOptions !== undefined || incomingResult.configOptions !== undefined),
    )
    const incomingBroughtFreshOptions = incomingSucceeded && incomingModel?.configOptions !== undefined && prevModel?.configOptions === undefined
    if (!nextModel || incomingProbedThisModel || incomingBroughtFreshOptions || (incomingSucceeded && incomingModel?.configOptions !== undefined && !isFailure)) {
      changed = true
      continue
    }
    if (clearLoading && state.loading) {
      changed = true
      if (state.activity || state.error || state.errorCode || state.warnings?.length) {
        next[modelId] = { ...state, loading: false }
      }
      continue
    }
    next[modelId] = state
  }
  const keys = Object.keys(next)
  if (!keys.length) return undefined
  return changed ? next : prevStates
}

export function mergeModelCatalogResult(existing: InspectResult | undefined, incoming: InspectResult, modelId: string): InspectResult {
  const incomingModel = incoming.models?.find((model) => model.id === modelId)
  const resolvedConfigOptions = incomingModel?.configOptions ?? incoming.configOptions
  const incomingModelNotSucceeded =
    incoming.catalog?.activity === 'failed' ||
    incoming.catalog?.activity === 'awaiting_worker' ||
    incoming.catalog?.activity === 'awaiting_credentials' ||
    Boolean(incoming.catalog?.error) ||
    Boolean(incoming.catalog?.errorCode)
  if (!existing || !existing.models?.length) {
    if (resolvedConfigOptions === undefined) return incoming
    const models = incoming.models?.map((model) => (model.id === modelId ? { ...model, configOptions: resolvedConfigOptions } : model))
    return {
      ...incoming,
      ...(models ? { models } : {}),
      configOptions: resolvedConfigOptions,
    }
  }
  if (!existing.models.some((model) => model.id === modelId)) {
    return existing
  }
  const mergedModels = existing.models.map((model) => {
    const fromIncoming = incoming.models?.find((item) => item.id === model.id)
    if (model.id === modelId) {
      return {
        ...model,
        ...(resolvedConfigOptions !== undefined ? { configOptions: resolvedConfigOptions } : {}),
      }
    }
    if (fromIncoming?.configOptions !== undefined && model.configOptions === undefined) {
      return { ...model, configOptions: fromIncoming.configOptions }
    }
    return model
  })
  if (resolvedConfigOptions === undefined || incomingModelNotSucceeded) {
    return {
      ...existing,
      models: mergedModels,
    }
  }
  const nextCatalog = incoming.catalog
    ? {
        ...(existing.catalog ?? incoming.catalog),
        state: incoming.catalog.state === 'unloaded' && existing.catalog?.state ? existing.catalog.state : incoming.catalog.state,
        modelId,
        ...(incoming.catalog.fetchedAt !== undefined ? { fetchedAt: incoming.catalog.fetchedAt } : {}),
        ...(incoming.catalog.lastAttemptAt !== undefined ? { lastAttemptAt: incoming.catalog.lastAttemptAt } : {}),
        ...(incoming.catalog.revision !== undefined ? { revision: incoming.catalog.revision } : {}),
        activity: incoming.catalog.activity ?? 'idle',
        error: incoming.catalog.error,
        errorCode: incoming.catalog.errorCode,
      }
    : existing.catalog
  return {
    ...existing,
    models: mergedModels,
    configOptions: resolvedConfigOptions,
    ...(incoming.warnings !== undefined ? { warnings: incoming.warnings } : {}),
    ...(nextCatalog ? { catalog: nextCatalog } : {}),
  }
}

export function mergeBaseCatalogResult(existing: InspectResult | undefined, incoming: InspectResult, preserveExistingOptions: boolean): InspectResult {
  const incomingFailedOrUnloaded =
    incoming.catalog?.state === 'unloaded' ||
    incoming.catalog?.activity === 'failed' ||
    incoming.catalog?.activity === 'awaiting_worker' ||
    incoming.catalog?.activity === 'awaiting_credentials' ||
    Boolean(incoming.catalog?.error) ||
    Boolean(incoming.catalog?.errorCode)
  if (existing?.models?.length && !incoming.models?.length && incomingFailedOrUnloaded) {
    const incomingCatalog = incoming.catalog
    return {
      ...existing,
      ...(incoming.tokens !== undefined ? { tokens: incoming.tokens } : {}),
      ...(incoming.warnings !== undefined ? { warnings: incoming.warnings } : {}),
      catalog: {
        state: 'stale',
        ...(existing.catalog?.modelId !== undefined ? { modelId: existing.catalog.modelId } : {}),
        ...(existing.catalog?.fetchedAt !== undefined ? { fetchedAt: existing.catalog.fetchedAt } : {}),
        ...(incomingCatalog?.revision !== undefined
          ? { revision: incomingCatalog.revision }
          : existing.catalog?.revision !== undefined
            ? { revision: existing.catalog.revision }
            : {}),
        ...(incomingCatalog?.activity !== undefined ? { activity: incomingCatalog.activity } : {}),
        ...(incomingCatalog?.error !== undefined ? { error: incomingCatalog.error } : {}),
        ...(incomingCatalog?.errorCode !== undefined ? { errorCode: incomingCatalog.errorCode } : {}),
        ...(incomingCatalog?.lastAttemptAt !== undefined
          ? { lastAttemptAt: incomingCatalog.lastAttemptAt }
          : existing.catalog?.lastAttemptAt !== undefined
            ? { lastAttemptAt: existing.catalog.lastAttemptAt }
            : {}),
      },
    }
  }
  const preservedTokens =
    incoming.tokens === undefined && existing?.tokens !== undefined
      ? {
          tokens: existing.tokens,
          capabilities: {
            ...incoming.capabilities,
            skills: incoming.capabilities.skills || existing.capabilities.skills,
            commands: incoming.capabilities.commands || existing.capabilities.commands,
          },
        }
      : {}
  const revisionAdvanced = Boolean(
    incoming.catalog?.revision !== undefined &&
    existing?.catalog?.revision !== undefined &&
    incoming.catalog.revision > existing.catalog.revision,
  )
  if (!preserveExistingOptions || revisionAdvanced || !existing?.models?.length || !incoming.models?.length) {
    return { ...incoming, ...preservedTokens }
  }
  const existingById = new Map(existing.models.map((model) => [model.id, model]))
  const mergedModels = incoming.models.map((model) => {
    if (model.configOptions !== undefined) return model
    const prev = existingById.get(model.id)
    return prev?.configOptions !== undefined ? { ...model, configOptions: prev.configOptions } : model
  })
  return { ...incoming, ...preservedTokens, models: mergedModels }
}

function computeClosedWorkspace(state: WorkspaceState, action: PendingLayoutClose): WorkspaceState {
  if (action.kind === 'tab') return closeTab(state, action.tabId)
  if (action.kind === 'other-tabs') return closeOtherTabs(state, action.keepTabId)
  const ownerTab = state.tabs.find((tab) => panesOf(tab.root).some((pane) => pane.id === action.paneId))
  if (!ownerTab) return state
  if (panesOf(ownerTab.root).length <= 1) return closeTab(state, ownerTab.id)
  return closePane(state, action.paneId)
}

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
  const [managedWindowSessionId] = useState(() => { const route = parsePopoutLaunchParams(window.location.search); return route.mode === 'session' || route.mode === 'workspace' ? route.sessionId : null })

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

  const [activeDrag, setActiveDrag] = useState<WorkspaceDragSource | null>(null)
  const [movingPane, setMovingPane] = useState<{ paneId: string; identity: string } | null>(null)
  const [tabDropIndex, setTabDropIndex] = useState<number | null>(null)
  const [remoteViews, setRemoteViews] = useState<Record<string, RemoteSessionView>>({})
  const [popoutClosePrompt, setPopoutClosePrompt] = useState(false)
  const [popoutHighlight, setPopoutHighlight] = useState(false)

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
  const [catalogCache, setCatalogCache] = useState<Record<string, CatalogEntry>>({})
  const catalogCacheRef = useRef(catalogCache)
  catalogCacheRef.current = catalogCache
  const [referenceMemories, setReferenceMemories] = useState<Array<{ id: string; title: string; summary: string; scope: MemoryScope; projectId?: string; libraryId?: string }>>([])
  const [referenceTables, setReferenceTables] = useState<TableSummary[]>([])
  const [referenceDriveFiles, setReferenceDriveFiles] = useState<Array<{ volumeId: string; volumeName: string; projectId?: string; path: string; name: string; size: number }>>([])
  const [memoryScopes, setMemoryScopes] = useState<MemoryScopeInfo[]>([])
  const [memoryFocusTarget, setMemoryFocusTarget] = useState<MemoryFocusTarget | null>(null)
  const [tableFocusTarget, setTableFocusTarget] = useState<TableFocusTarget | null>(null)
  const [driveFocusTarget, setDriveFocusTarget] = useState<DriveFocusTarget | null>(null)
  const memoryScopesFetchedRef = useRef(false)
  const [referenceDevices, setReferenceDevices] = useState<Array<{ id: string; name: string; type: DeviceType; endpoint: string }>>([])
  const [ownerCredentials, setOwnerCredentials] = useState<Credential[]>([])
  const [ownerDevices, setOwnerDevices] = useState<DeviceProfile[]>([])
  const [ownerAccountPools, setOwnerAccountPools] = useState<AccountPool[]>([])
  const [injectedComposerRef, setInjectedComposerRef] = useState<{
    targetKey: string
    nonce: number
    option: ComposerReferenceOption
  } | null>(null)
  const injectRefNonce = useRef(0)
  const referenceFetchedRef = useRef<Set<string>>(new Set())
  const [workspaceFilesCache, setWorkspaceFilesCache] = useState<Record<string, { files: WorkspaceFileEntry[]; truncated: boolean }>>({})
  const workspaceFilesCacheRef = useRef(workspaceFilesCache)
  workspaceFilesCacheRef.current = workspaceFilesCache
  const workspaceFilesFlightRef = useRef<Set<string>>(new Set())
  const workspaceFilesDebounceRef = useRef<Map<string, number>>(new Map())
  const workspaceFilesPendingQueryRef = useRef<Map<string, string>>(new Map())
  const inFlightStartUrlsRef = useRef<Map<string, number>>(new Map())
  const splitAttachmentSeqRef = useRef(0)
  const credentialsFetchedRef = useRef(false)
  const ownerDevicesFetchedRef = useRef(false)

  const identityAbortRef = useRef<AbortController>(new AbortController())
  const dragInstanceIdRef = useRef<string>(createRandomToken())
  const selfWindowIdRef = useRef<string>(createRandomToken())
  const windowChannelRef = useRef<WindowChannelHandle | null>(null)
  const launchTimersRef = useRef<Map<string, number>>(new Map())
  const catalogFlightRef = useRef<Map<string, {
    request: symbol
    version: string
    stableScope: string
    force: boolean
    expectedIdentity: string
    expectedInstance?: string
    signal: AbortSignal
    settled: boolean
    baseEpoch: number
    pendingFollowup?: { params: EnsureCatalogParams; version: string }
  }>>(new Map())
  const ensureCatalogRef = useRef<EnsureCatalogFn | null>(null)
  const catalogGenerationRef = useRef<Map<string, symbol>>(new Map())
  const catalogBaseEpochRef = useRef<Map<string, number>>(new Map())
  const catalogAttemptedRef = useRef<Map<string, string>>(new Map())
  const projectFlightRef = useRef<Set<string>>(new Set())
  const projectLoadedRef = useRef<Set<string>>(new Set())
  const sharedOpenInFlightRef = useRef<Set<string>>(new Set())
  const trackedSharedIdsRef = useRef<Set<string>>(new Set())
  const openSessionIdSetRef = useRef<ReadonlySet<string>>(new Set())
  const submittingPaneLocksRef = useRef<Set<string>>(new Set())
  const machinesRef = useRef<typeof platform.machines>([])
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
  const moveGeneration = useRef(0)
  const moveChoice = useRef<symbol | null>(null)
  const cancelMoveMode = useCallback(() => { moveGeneration.current++; moveChoice.current = null; setMovingPane(null) }, [])

  const bumpPaneRevision = useCallback((paneId: string) => {
    paneRevisionRef.current.set(paneId, (paneRevisionRef.current.get(paneId) ?? 0) + 1)
  }, [])

  const clearLaunchTimers = useCallback(() => {
    for (const timer of launchTimersRef.current.values()) window.clearTimeout(timer)
    launchTimersRef.current.clear()
    for (const timer of workspaceFilesDebounceRef.current.values()) window.clearTimeout(timer)
    workspaceFilesDebounceRef.current.clear()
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
    moveGeneration.current++; moveChoice.current = null
    setMovingPane(current => current && removed.has(current.paneId) ? null : current)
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

  const resetScopedState = useCallback(() => {
    identityAbortRef.current.abort()
    identityAbortRef.current = new AbortController()
    dragInstanceIdRef.current = createRandomToken()
    windowChannelRef.current?.close()
    windowChannelRef.current = null
    clearLaunchTimers()
    catalogFlightRef.current.clear()
    catalogGenerationRef.current.clear()
    catalogBaseEpochRef.current.clear()
    catalogAttemptedRef.current.clear()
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
    setActiveDrag(null)
    cancelMoveMode()
    setTabDropIndex(null)
    setRemoteViews({})
    setPopoutClosePrompt(false)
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
    setCatalogCache({})
    setReferenceMemories([])
    setReferenceTables([])
    setReferenceDriveFiles([])
    setMemoryScopes([])
    setMemoryFocusTarget(null)
    setTableFocusTarget(null)
    setDriveFocusTarget(null)
    setReferenceDevices([])
    setOwnerCredentials([])
    setOwnerDevices([])
    setOwnerAccountPools([])
    setInjectedComposerRef(null)
    referenceFetchedRef.current.clear()
    workspaceFilesFlightRef.current.clear()
    workspaceFilesPendingQueryRef.current.clear()
    workspaceFilesCacheRef.current = {}
    setWorkspaceFilesCache({})
    memoryScopesFetchedRef.current = false
    credentialsFetchedRef.current = false
    ownerDevicesFetchedRef.current = false
  }, [clearLaunchTimers, cancelMoveMode, toast])

  useEffect(() => () => clearLaunchTimers(), [clearLaunchTimers])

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
  const authorizedPopoutSession = useMemo(() => {
    if (popoutLaunch.mode !== 'session' || api.hasLegacyCredential || !api.currentUser || !platform.sessionsLoaded) return null
    return platform.sessions.find((item) => item.id === popoutLaunch.sessionId)
      ?? (api.getShareViewToken(popoutLaunch.sessionId) ? retainedSharedSessions[popoutLaunch.sessionId] : undefined)
      ?? null
  }, [popoutLaunch, api, platform.sessionsLoaded, platform.sessions, retainedSharedSessions])
  const managedWindowSession = platform.sessionsLoaded && !api.hasLegacyCredential && api.currentUser ? platform.sessions.find(session => session.id === managedWindowSessionId) : undefined
  const managedSessionId = managedWindowSession?.id ?? null
  const managedLaunchId = popoutLaunch.mode === 'session' ? popoutLaunch.launchId : undefined
  useEffect(() => {
    if (popoutLaunch.mode !== 'workspace' || !platform.sessionsLoaded) return
    const routed = platform.sessions.find(session => session.id === popoutLaunch.sessionId)
    if (routed) { setWorkspace(current => openResource(current, { kind: 'session', sessionId: routed.id })); setPopoutLaunch({ mode: 'none' }) }
    else setPopoutLaunch({ mode: 'invalid' })
  }, [popoutLaunch, platform.sessionsLoaded, platform.sessions])

  const activeUnreadSessionId = accountLocked || memorySaveTarget || handoffTarget ? null : isPopoutMode
    ? (authorizedPopoutSession && !view && !popoutClosePrompt ? authorizedPopoutSession.id : null)
    : (section === 'workspace' && !view && !mobileRail ? workspaceSelectedId : null)
  const unread = useSessionUnread(liveApi, platform.identityVersion, platform.sessions, platform.sessionsLoaded, platform.eventsBySession, platform.eventHistoryReady, activeUnreadSessionId)
  machinesRef.current = platform.machines

  useEffect(() => {
    if (unread.warning) toast.warning(unread.warning, { id: 'unread-warning' })
    else toast.dismiss('unread-warning')
  }, [unread.warning, toast])

  useEffect(() => {
    if (isPopoutMode) return
    const tabElement = document.getElementById(`tab-${active.id}`)
    tabElement?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [active.id, isPopoutMode])

  useEffect(() => {
    if (!activeDrag) return
    const clear = () => {
      setActiveDrag(null)
      setTabDropIndex(null)
    }
    window.addEventListener('dragend', clear)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('dragend', clear)
      window.removeEventListener('blur', clear)
    }
  }, [activeDrag])

  const accountViewScope = authPhase === 'authenticated' && !accountLocked
    ? buildAccountViewScope(api.origin, api.currentUser?.id, api.hasLegacyCredential)
    : null
  const dragAccountScope = accountViewScope ?? `local::${identityKey}`

  useEffect(() => {
    if (!accountViewScope || !api.currentUser?.id) return
    const currentOrigin = api.origin
    const currentAccountId = api.currentUser.id
    const currentIdentity = api.identityKey
    const selfWindowId = selfWindowIdRef.current
    let disposed = false
    const channel = openAccountWindowChannel(currentOrigin, currentAccountId, selfWindowId, async (msg) => {
      if (!await api.confirmAccountActor() || disposed || !api.accountVerified || api.identityKey !== currentIdentity || api.currentUser?.id !== currentAccountId) return
      if (msg.type === 'child-ready' || msg.type === 'view-state') {
        if (msg.type === 'child-ready' && msg.launchId) {
          const timer = launchTimersRef.current.get(msg.launchId)
          if (timer !== undefined) {
            window.clearTimeout(timer)
            launchTimersRef.current.delete(msg.launchId)
          }
        }
        toast.dismiss(`popout-${msg.sessionId}`)
        if (!isPopoutMode) {
          setRemoteViews((current) => ({
            ...current,
            [msg.senderWindowId]: {
              windowId: msg.senderWindowId,
              sessionId: msg.sessionId,
              hasDirtyDraft: msg.hasDirtyDraft,
            },
          }))
        }
      } else if (msg.type === 'view-closed') {
        setRemoteViews((current) => {
          if (!(msg.senderWindowId in current)) return current
          const next = { ...current }
          delete next[msg.senderWindowId]
          return next
        })
      } else if (msg.type === 'ping-views' && managedSessionId) {
        channel.send({
          version: 1,
          type: 'view-state',
          origin: currentOrigin,
          accountId: currentAccountId,
          senderWindowId: selfWindowId,
          sessionId: managedSessionId,
          hasDirtyDraft: unsavedWorkRef.current,
        })
      } else if (msg.type === 'request-focus' && msg.targetWindowId === selfWindowId && managedSessionId === msg.sessionId) {
        try { window.focus() } catch { /* Browser focus policy may ignore script requests. */ }
        setPopoutHighlight(true)
        window.setTimeout(() => setPopoutHighlight(false), 1200)
        channel.send({
          version: 1,
          type: 'focus-ack',
          origin: currentOrigin,
          accountId: currentAccountId,
          senderWindowId: selfWindowId,
          targetWindowId: msg.senderWindowId,
          sessionId: msg.sessionId,
          focused: typeof document.hasFocus === 'function' ? document.hasFocus() : false,
        })
      } else if (msg.type === 'focus-ack' && !isPopoutMode && msg.targetWindowId === selfWindowId) {
        if (!msg.focused) {
          toast.info('已通知独立会话视图高亮；若浏览器限制切换焦点，请手动切至对应窗口。')
        }
      } else if (msg.type === 'request-close' && msg.targetWindowId === selfWindowId && managedSessionId === msg.sessionId) {
        if (unsavedWorkRef.current) {
          setPopoutClosePrompt(true)
          channel.send({
            version: 1,
            type: 'close-result',
            origin: currentOrigin,
            accountId: currentAccountId,
            senderWindowId: selfWindowId,
            targetWindowId: msg.senderWindowId,
            sessionId: msg.sessionId,
            outcome: 'dirty_blocked',
          })
          return
        }
        try { window.close() } catch { /* Ignore */ }
        window.setTimeout(() => {
          if (!window.closed) {
            toast.info('浏览器限制脚本关闭此标签页，请手动关闭。')
            channel.send({
              version: 1,
              type: 'close-result',
              origin: currentOrigin,
              accountId: currentAccountId,
              senderWindowId: selfWindowId,
              targetWindowId: msg.senderWindowId,
              sessionId: msg.sessionId,
              outcome: 'manual_close_needed',
            })
          }
        }, 80)
      } else if (msg.type === 'close-result' && !isPopoutMode && msg.targetWindowId === selfWindowId) {
        if (msg.outcome === 'dirty_blocked') {
          toast.info('该独立视图包含未发送的草稿，已保留视图，请切至对应窗口确认。')
        } else if (msg.outcome === 'manual_close_needed') {
          toast.info('已移除独立视图关联；浏览器限制脚本关闭标签页，请手动关闭。')
        }
      }
    })
    windowChannelRef.current = channel
    if (!isPopoutMode) {
      channel.send({
        version: 1,
        type: 'ping-views',
        origin: currentOrigin,
        accountId: currentAccountId,
        senderWindowId: selfWindowId,
      })
    }
    return () => {
      disposed = true
      if (windowChannelRef.current === channel) windowChannelRef.current = null
      channel.close()
    }
  }, [accountViewScope, api, api.origin, api.currentUser?.id, identityKey, isPopoutMode, managedSessionId, toast])

  const popoutDirty = configurationDirty || Object.values(newDrafts).some(Boolean) || Object.values(sessionDrafts).some(Boolean) || Object.values(sessionAttachments).some((list) => list.length > 0)
  useEffect(() => {
    if (!managedSessionId || !accountViewScope || !api.currentUser?.id) return
    const currentOrigin = api.origin
    const currentAccountId = api.currentUser.id
    const currentIdentity = api.identityKey
    const selfWindowId = selfWindowIdRef.current
    let disposed = false
    void api.confirmAccountActor().then(confirmed => { if (confirmed && !disposed && api.accountVerified && api.identityKey === currentIdentity && api.currentUser?.id === currentAccountId) windowChannelRef.current?.send({
      version: 1,
      type: 'child-ready',
      origin: currentOrigin,
      accountId: currentAccountId,
      senderWindowId: selfWindowId,
      ...(managedLaunchId ? { launchId: managedLaunchId } : {}),
      sessionId: managedSessionId,
      hasDirtyDraft: popoutDirty,
    }) })
    const onPageHide = () => {
      windowChannelRef.current?.send({
        version: 1,
        type: 'view-closed',
        origin: currentOrigin,
        accountId: currentAccountId,
        senderWindowId: selfWindowId,
        sessionId: managedSessionId,
      })
    }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      disposed = true
      window.removeEventListener('pagehide', onPageHide)
    }
  }, [managedSessionId, accountViewScope, api, api.origin, api.currentUser?.id, identityKey, managedLaunchId, popoutDirty])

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

  const hasReachableNewDraft = useMemo(
    () => !isPopoutMode && workspace.tabs.some((tab) => panesOf(tab.root).some((pane) => pane.resource.kind === 'new' && (Boolean(newDrafts[pane.id]?.trim()) || Boolean(newComposeByPane[pane.id]?.attachments?.length)))),
    [isPopoutMode, workspace.tabs, newDrafts, newComposeByPane],
  )
  const hasUnsavedWork = remote.dirty || configurationDirty || scriptsDirty || deviceDirty || memoryDirty || memorySaveDirty || hasReachableNewDraft || Object.values(sessionDrafts).some((value) => Boolean(value.trim())) || Object.values(sessionAttachments).some((list) => list.length > 0)
  unsavedWorkRef.current = hasUnsavedWork
  useEffect(() => {
    if (!accountLocked) return
    identityAbortRef.current.abort()
    identityAbortRef.current = new AbortController()
    dragInstanceIdRef.current = createRandomToken()
    setActiveDrag(null); cancelMoveMode(); setRemoteViews({}); clearLaunchTimers()
  }, [accountLocked, clearLaunchTimers, cancelMoveMode])
  useEffect(() => {
    if (!api.currentUser || api.hasLegacyCredential) return
    const verify = () => { if (document.visibilityState !== 'hidden') void api.checkAccountInBackground() }
    window.addEventListener('focus', verify)
    window.addEventListener('pageshow', verify)
    document.addEventListener('visibilitychange', verify)
    return () => { window.removeEventListener('focus', verify); window.removeEventListener('pageshow', verify); document.removeEventListener('visibilitychange', verify) }
  }, [api, identityKey])
  useEffect(() => {
    if (!movingPane) return
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); cancelMoveMode() }
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [movingPane, cancelMoveMode])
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

  const lastResidentSyncSigRef = useRef('')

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

  const ensureCatalog = useCallback((params: EnsureCatalogParams, options?: EnsureCatalogOptions) => {
    if (authPhase !== 'authenticated' || !api.accountVerified) return
    const force = typeof options === 'boolean' ? options : Boolean(options?.force)
    const sessionId = params.sessionId ?? (typeof options === 'object' ? options?.sessionId : undefined)
    const warmCluster = Boolean(params.warmCluster || (typeof options === 'object' ? options?.warmCluster : false))
    const baseKey = catalogCacheKey(params.machineId, params.harnessId, params.cwd, params.projectId, sessionId)
    const attemptKey = params.modelId ? `${baseKey}::model:${params.modelId}` : baseKey
    const machine = machinesRef.current.find((item) => item.id === params.machineId)
    const harness = machine?.harnesses.find((item) => item.id === params.harnessId)
    const baseVersion = catalogMachineVersion(machine, params.harnessId)
    const linkedSession = sessionId ? sessionsRef.current.find((item) => item.id === sessionId) : undefined
    const sessionPhase = linkedSession ? (linkedSession.status === 'opening' ? 'opening' : 'settled') : ''
    const version = linkedSession
      ? `${baseVersion}:session:${linkedSession.id}:${sessionPhase}:${linkedSession.modelId ?? ''}`
      : baseVersion
    const baseStableScope = machine
      ? `${machine.instanceId}:${machine.online}:${machine.revoked}:${harness?.available}:${harness?.capabilities.inspect}:${harness?.catalogRevision ?? 0}`
      : 'unknown'
    const stableScope = linkedSession
      ? `${baseStableScope}:session:${linkedSession.id}:${sessionPhase}:${linkedSession.modelId ?? ''}`
      : baseStableScope
    const activeFlight = catalogFlightRef.current.get(attemptKey)
    const inFlightSameVersion = Boolean(activeFlight && !activeFlight.settled && activeFlight.version === version)
    const inFlightSameStableScope = Boolean(
      activeFlight &&
      !activeFlight.settled &&
      !activeFlight.force &&
      activeFlight.stableScope === stableScope,
    )
    const alreadyAttempted = catalogAttemptedRef.current.get(attemptKey) === version
    const cachedResult = catalogCacheRef.current[baseKey]?.result
    const unloadedNeedsWarmup = !params.modelId && cachedResult?.catalog?.state === 'unloaded' && !alreadyAttempted
    if (!force) {
      if (inFlightSameVersion) return
      if (inFlightSameStableScope && activeFlight) {
        activeFlight.pendingFollowup = { params, version }
        return
      }
      if (alreadyAttempted && !unloadedNeedsWarmup) return
    }
    const expectedIdentity = api.identityKey
    const expectedInstance = machine?.instanceId
    const request = Symbol(attemptKey)
    const signal = identityAbortRef.current.signal
    const flight: {
      request: symbol
      version: string
      stableScope: string
      force: boolean
      expectedIdentity: string
      expectedInstance?: string
      signal: AbortSignal
      settled: boolean
      baseEpoch: number
      pendingFollowup?: { params: EnsureCatalogParams; version: string }
    } = {
      request,
      version,
      stableScope,
      force,
      expectedIdentity,
      expectedInstance,
      signal,
      settled: false,
      baseEpoch: catalogBaseEpochRef.current.get(baseKey) ?? 0,
    }
    const finishFlight = () => {
      flight.settled = true
      if (catalogFlightRef.current.get(attemptKey)?.request === request) catalogFlightRef.current.delete(attemptKey)
    }
    const clearLoadingIfOwner = () => {
      setCatalogCache((current) => {
        const entry = current[baseKey]
        if (!entry) return current
        if (params.modelId) {
          const modelState = entry.modelStates?.[params.modelId]
          if (!modelState || modelState.owner !== request || !modelState.loading) return current
          return {
            ...current,
            [baseKey]: {
              ...entry,
              modelStates: {
                ...entry.modelStates,
                [params.modelId]: { ...modelState, loading: false },
              },
            },
          }
        }
        if (entry.owner !== request || !entry.loading) return current
        return { ...current, [baseKey]: { ...entry, loading: false } }
      })
    }
    const syncSameVersionModelFlights = (nextEpoch: number) => {
      if (force) return
      for (const [flightKey, itemFlight] of catalogFlightRef.current.entries()) {
        if (flightKey.startsWith(`${baseKey}::model:`) && !itemFlight.settled && itemFlight.version === version) {
          itemFlight.baseEpoch = nextEpoch
        }
      }
    }
    if (!params.modelId) {
      const nextEpoch = (catalogBaseEpochRef.current.get(baseKey) ?? 0) + 1
      catalogBaseEpochRef.current.set(baseKey, nextEpoch)
      flight.baseEpoch = nextEpoch
      syncSameVersionModelFlights(nextEpoch)
      if (force) {
        for (const attemptedKey of catalogAttemptedRef.current.keys()) {
          if (attemptedKey.startsWith(`${baseKey}::model:`)) catalogAttemptedRef.current.delete(attemptedKey)
        }
      }
    }
    catalogGenerationRef.current.set(attemptKey, request)
    catalogFlightRef.current.set(attemptKey, flight)
    catalogAttemptedRef.current.set(attemptKey, version)
    setCatalogCache((current) => {
      const existing = current[baseKey]
      if (params.modelId) {
        return {
          ...current,
          [baseKey]: {
            ...(existing ?? { loading: false }),
            modelStates: {
              ...existing?.modelStates,
              [params.modelId]: {
                ...existing?.modelStates?.[params.modelId],
                loading: true,
                error: null,
                owner: request,
              },
            },
          },
        }
      }
      return {
        ...current,
        [baseKey]: {
          ...existing,
          loading: true,
          error: null,
          owner: request,
        },
      }
    })
    void api.inspectAndWait(
      params.machineId,
      params.harnessId,
      {
        kind: 'catalog',
        cwd: params.cwd,
        ...(params.projectId ? { projectId: params.projectId } : {}),
        ...(params.modelId ? { modelId: params.modelId } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(warmCluster ? { warmCluster: true } : {}),
        refreshPolicy: force ? 'force' : 'auto',
      },
      { signal },
    ).then(
      (result) => {
        finishFlight()
        if (
          api.identityKey !== expectedIdentity ||
          signal.aborted ||
          catalogGenerationRef.current.get(attemptKey) !== request ||
          (params.modelId && (catalogBaseEpochRef.current.get(baseKey) ?? 0) !== flight.baseEpoch) ||
          machinesRef.current.find((item) => item.id === params.machineId)?.instanceId !== expectedInstance
        ) {
          clearLoadingIfOwner()
          return
        }
        if (!params.modelId) {
          const nextEpoch = (catalogBaseEpochRef.current.get(baseKey) ?? 0) + 1
          catalogBaseEpochRef.current.set(baseKey, nextEpoch)
          syncSameVersionModelFlights(nextEpoch)
        }
        const incomingModel = params.modelId ? result.models?.find((item) => item.id === params.modelId) : undefined
        const loadedOptions = Boolean(params.modelId && (incomingModel?.configOptions !== undefined || result.configOptions !== undefined))
        const resultNotSucceeded =
          result.catalog?.activity === 'failed' ||
          result.catalog?.activity === 'awaiting_worker' ||
          result.catalog?.activity === 'awaiting_credentials' ||
          Boolean(result.catalog?.error) ||
          Boolean(result.catalog?.errorCode)
        const resultStillUnsettled = params.modelId
          ? (!loadedOptions || resultNotSucceeded || result.catalog?.state === 'stale')
          : (result.catalog?.state === 'unloaded' || result.catalog?.state === 'stale' || resultNotSucceeded)
        setCatalogCache((current) => {
          const existing = current[baseKey]
          if (params.modelId) {
            const nextModelStates = { ...existing?.modelStates }
            if (loadedOptions && !resultNotSucceeded) {
              delete nextModelStates[params.modelId]
            } else {
              nextModelStates[params.modelId] = {
                loading: false,
                activity: result.catalog?.activity ?? (result.catalog?.error || result.catalog?.errorCode ? 'failed' : undefined),
                error: result.catalog?.error ?? null,
                errorCode: result.catalog?.errorCode,
                warnings: result.warnings,
                owner: request,
              }
            }
            return {
              ...current,
              [baseKey]: {
                ...(existing ?? { loading: false }),
                result: mergeModelCatalogResult(existing?.result, result, params.modelId),
                modelStates: Object.keys(nextModelStates).length ? nextModelStates : undefined,
              },
            }
          }
          const keepOtherLoading = Boolean(existing?.loading && existing.owner !== request)
          const nextResult = mergeBaseCatalogResult(existing?.result, result, !force)
          const nextModelStates = pruneModelStatesAfterBase(existing?.modelStates, existing?.result, result, nextResult, force)
          return {
            ...current,
            [baseKey]: {
              result: nextResult,
              loading: keepOtherLoading,
              error: null,
              owner: keepOtherLoading ? existing?.owner : request,
              ...(nextModelStates ? { modelStates: nextModelStates } : {}),
            },
          }
        })
        if (flight.pendingFollowup && flight.pendingFollowup.version !== version) {
          if (resultStillUnsettled) {
            const followupParams = flight.pendingFollowup.params
            queueMicrotask(() => {
              ensureCatalogRef.current?.(followupParams)
            })
          } else if (catalogAttemptedRef.current.get(attemptKey) === version) {
            catalogAttemptedRef.current.set(attemptKey, flight.pendingFollowup.version)
          }
        }
      },
      (caught) => {
        finishFlight()
        if (
          caught instanceof ApiError &&
          (caught.code === 'INSPECT_TIMEOUT' || caught.code === 'INSPECT_CANCELLED') &&
          catalogAttemptedRef.current.get(attemptKey) === version
        ) {
          catalogAttemptedRef.current.delete(attemptKey)
        }
        if (
          api.identityKey !== expectedIdentity ||
          catalogGenerationRef.current.get(attemptKey) !== request ||
          (params.modelId && (catalogBaseEpochRef.current.get(baseKey) ?? 0) !== flight.baseEpoch) ||
          machinesRef.current.find((item) => item.id === params.machineId)?.instanceId !== expectedInstance
        ) {
          clearLoadingIfOwner()
          return
        }
        if (signal.aborted) {
          clearLoadingIfOwner()
          return
        }
        setCatalogCache((current) => {
          const existing = current[baseKey]
          if (params.modelId) {
            return {
              ...current,
              [baseKey]: {
                ...(existing ?? { loading: false }),
                modelStates: {
                  ...existing?.modelStates,
                  [params.modelId]: {
                    ...existing?.modelStates?.[params.modelId],
                    loading: false,
                    error: errorMessage(caught),
                    owner: request,
                  },
                },
              },
            }
          }
          if (existing?.loading && existing.owner !== request) {
            return existing.error === null ? current : { ...current, [baseKey]: { ...existing, error: null } }
          }
          return { ...current, [baseKey]: { ...existing, loading: false, error: errorMessage(caught), owner: request } }
        })
        if (flight.pendingFollowup && flight.pendingFollowup.version !== version) {
          const followupParams = flight.pendingFollowup.params
          queueMicrotask(() => {
            ensureCatalogRef.current?.(followupParams)
          })
        }
      },
    )
  }, [api, authPhase])
  ensureCatalogRef.current = ensureCatalog

  const previewInvite = useCallback((token: string) => api.previewInvitation(token), [api])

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
  sessionsRef.current = allSessions

  const dialogMachine = platform.machines.find((machine) => machine.id === machineId)

  function isDisposableNewPane(pane: Pane | undefined): boolean {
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
  }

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

  function exitPopoutToWorkspace(focusSessionId?: string) {
    const url = new URL(window.location.href)
    url.search = ''; url.hash = ''
    if (focusSessionId) { url.searchParams.set('view', 'session'); url.searchParams.set('session', focusSessionId) }
    window.history.replaceState(null, '', url)
    setPopoutLaunch({ mode: 'none' })
    setPopoutClosePrompt(false)
    if (focusSessionId) {
      setWorkspace((current) => openResource(current, { kind: 'session', sessionId: focusSessionId }))
      setSection('workspace')
    }
  }

  function open(resource: Resource, placement?: OpenPlacement) {
    if (resource.kind === 'machine' || resource.kind === 'machines') {
      setDeviceResource(resource.kind === 'machine' ? { ...resource, section: resolveMachineSection(resource.section) } : resource)
      selectSection('devices')
      return
    }

    const currentWorkspace = workspaceRef.current
    if (!placement && remoteResourceKey(resource)) { const existing = findRemoteView(currentWorkspace, resource as RemoteResource); if (existing) { setWorkspace(current => focusView(current, existing.tabId, existing.paneId)); selectSection('workspace'); setMobileRail(false); return } }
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
  }

  function authorizedRemote(resource: RemoteResource) {
    if (!remote.enabled) return false
    if (resource.kind === 'kubernetes') return remote.devices.some(device => device.id === resource.deviceId && device.type === 'kubernetes')
    return remote.sessions.some(session => session.id === resource.sessionId && (resource.kind === 'kubernetes-logs' ? session.kind === 'kubernetes_logs' : session.kind !== 'kubernetes_logs'))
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

  function popoutSession(sessionId: string) {
    if (!allSessions.some((item) => item.id === sessionId)) {
      toast.error('无法打开独立视图：目标会话不存在或尚未加载。')
      return
    }
    if (api.hasLegacyCredential || !api.currentUser?.id) {
      toast.info('管理令牌直连不支持跨浏览器窗口共享，可在当前页新建标签查看。', {
        id: `popout-${sessionId}`,
        duration: 8000,
        action: { label: '在当前页新建标签打开', onClick: () => open({ kind: 'session', sessionId }, 'tab') },
      })
      return
    }
    const launchId = createRandomToken()
    const url = buildPopoutSessionUrl(window.location.href, sessionId, launchId)
    try {
      window.open(url, '_blank', 'noopener,noreferrer,popup=yes,width=980,height=740')
    } catch {
      toast.warning('浏览器阻止了打开新视图请求，请允许弹窗后重试。', {
        id: `popout-${sessionId}`,
        duration: 9000,
        action: { label: '在当前页新建标签打开', onClick: () => open({ kind: 'session', sessionId }, 'tab') },
      })
      return
    }
    toast.dismiss(`popout-${sessionId}`)
    const timeout = window.setTimeout(() => {
      launchTimersRef.current.delete(launchId)
      toast.warning('未确认新浏览器视图是否已打开，可能被浏览器弹窗策略拦截。', {
        id: `popout-${sessionId}`,
        duration: 9000,
        action: { label: '在当前页新建标签打开', onClick: () => open({ kind: 'session', sessionId }, 'tab') },
      })
    }, 2200)
    launchTimersRef.current.set(launchId, timeout)
  }

  function startWorkspaceDrag(event: ReactDragEvent<HTMLElement>, source: WorkspaceDragSource) {
    cancelMoveMode()
    const payload = serializeWorkspaceDrag({
      version: 1,
      instanceId: dragInstanceIdRef.current,
      accountScope: dragAccountScope,
      source,
    })
    event.dataTransfer.setData(WORKSPACE_DRAG_MIME, payload)
    event.dataTransfer.effectAllowed = source.kind === 'rail-session' || source.kind === 'rail-resource' ? 'copy' : 'move'
    setActiveDrag(source)
  }

  function endWorkspaceDrag() {
    setActiveDrag(null)
    setTabDropIndex(null)
  }

  function resolveValidatedDrop(event: ReactDragEvent<HTMLElement>): WorkspaceDragSource | null {
    const raw = event.dataTransfer.getData(WORKSPACE_DRAG_MIME)
    if (!raw) {
      if (hasNonTextDropPayload(event.dataTransfer)) {
        toast.error('无法放置外部内容：仅支持拖入当前账户内的会话或工作区面板。')
      }
      return null
    }
    const result = parseAndValidateWorkspaceDrag(raw, dragInstanceIdRef.current, dragAccountScope)
    if (!result.ok) {
      toast.error(result.reason)
      return null
    }
    return result.source
  }

  function resolveRailDropReference(source: Extract<WorkspaceDragSource, { kind: 'rail-session' | 'rail-resource' }>, excludeSessionId?: string): ComposerReferenceOption | null {
    if (source.kind === 'rail-session') {
      if (excludeSessionId && source.sessionId === excludeSessionId) {
        toast.info('当前对话无需引用自身。')
        return null
      }
      const target = allSessions.find((item) => item.id === source.sessionId)
      if (!target) {
        toast.error('无法引用该会话：会话不存在或当前账户无权访问。')
        return null
      }
      return { kind: 'session', id: target.id, label: target.title, sublabel: target.harnessId, harnessId: target.harnessId }
    }
    const remoteRes = source.resource
    if (!authorizedRemote(remoteRes)) {
      toast.error('远程资源不存在或当前账户无权访问。')
      return null
    }
    const deviceId = remoteRes.kind === 'kubernetes'
      ? remoteRes.deviceId
      : remote.sessions.find((s) => s.id === remoteRes.sessionId)?.deviceId
    const device = deviceId ? remote.devices.find((d) => d.id === deviceId) : undefined
    if (!device) {
      toast.error('无法引用该连接设备。')
      return null
    }
    return { kind: 'device', id: device.id, label: device.name, sublabel: device.type, deviceType: device.type }
  }

  async function handlePaneDrop(event: ReactDragEvent<HTMLElement>, targetPaneId: string, position: DockPosition) {
    const source = resolveValidatedDrop(event)
    endWorkspaceDrag()
    if (!source) return
    if (!await api.confirmAccountActor()) return
    const current = workspaceRef.current
    const activeTab = activeWorkspace(current)
    const targetPane = panesOf(activeTab.root).find((pane) => pane.id === targetPaneId)
    if (!targetPane) {
      toast.error('目标面板已不存在，请重新选择放置位置。')
      return
    }
    if (
      position === 'center' &&
      (source.kind === 'rail-session' || source.kind === 'rail-resource') &&
      (targetPane.resource.kind === 'new' || targetPane.resource.kind === 'session')
    ) {
      if (targetPane.resource.kind === 'session') {
        const targetSessionId = targetPane.resource.sessionId
        const hostSession = allSessions.find((item) => item.id === targetSessionId)
        const hostProject = hostSession?.projectId ? projects.find((item) => item.id === hostSession.projectId) : undefined
        const hostReadOnly = hostSession
          ? (hostSession.sharedAccess
              ? !(hostSession.sharedAccess.contentMode === 'live' && hostSession.sharedAccess.permission === 'write')
              : hostSession.ownerId && activeUser?.id && hostSession.ownerId !== activeUser.id
                ? true
                : hostSession.projectId
                  ? (!hostProject || !canCreateProjectSession(hostProject.myRole))
                  : false)
          : true
        if (!hostSession || hostReadOnly || Boolean(hostSession.archivedAt) || hostSession.status === 'closed' || hostSession.status === 'closing') {
          toast.info('当前对话不可输入，无法添加 @ 引用；请拖至面板边缘进行分屏。')
          return
        }
        const option = resolveRailDropReference(source, targetSessionId)
        if (!option) return
        setWorkspace((state) => focusPane(state, targetPane.id))
        setInjectedComposerRef({ targetKey: `pane:${targetPane.id}`, nonce: ++injectRefNonce.current, option })
        return
      }
      const option = resolveRailDropReference(source)
      if (!option) return
      setWorkspace((state) => focusPane(state, targetPane.id))
      setInjectedComposerRef({ targetKey: `pane:${targetPane.id}`, nonce: ++injectRefNonce.current, option })
      return
    }
    if (source.kind === 'rail-resource') {
      if (!authorizedRemote(source.resource)) { toast.error('远程资源不存在或当前账户无权访问。'); return }
      const centerMode = isDisposableNewPane(targetPane) ? 'replace' : 'new-tab'
      setWorkspace(state => dockResourceAtPane(state, source.resource, targetPaneId, position, centerMode)); return
    }
    if (source.kind === 'rail-session') {
      const targetSession = allSessions.find((item) => item.id === source.sessionId)
      if (!targetSession) {
        toast.error('无法打开该会话：会话不存在或当前账户无权访问。')
        return
      }
      const centerMode = isDisposableNewPane(targetPane) ? 'replace' : 'new-tab'
      if (position === 'center' && centerMode === 'replace') {
        bumpPaneRevision(targetPane.id)
        cleanupRemovedPanes([targetPane.id])
      }
      setWorkspace((state) => dockResourceAtPane(state, { kind: 'session', sessionId: targetSession.id }, targetPaneId, position, centerMode))
      return
    }
    if (source.kind === 'pane') {
      const exists = current.tabs.some((tab) => panesOf(tab.root).some((pane) => pane.id === source.paneId))
      if (!exists) {
        toast.error('拖动的面板已关闭或不可用。')
        return
      }
      setWorkspace((state) => movePaneToPane(state, source.paneId, targetPaneId, position))
      return
    }
    const sourceTab = current.tabs.find((tab) => tab.id === source.tabId)
    if (!sourceTab || !sourceTab.root) {
      toast.error('拖动的工作区标签已不存在。')
      return
    }
    if (sourceTab.id === activeTab.id) return
    if (panesOf(sourceTab.root).length > 1 && position === 'center') {
      toast.warning('包含多个分屏的标签不支持覆盖中心区域，请拖到标签栏排序或面板边缘分屏。')
      return
    }
    setWorkspace((state) => mergeTabIntoPane(state, source.tabId, targetPaneId, position))
  }

  async function handleTabBarDrop(event: ReactDragEvent<HTMLElement>, targetIndex?: number) {
    const source = resolveValidatedDrop(event)
    endWorkspaceDrag()
    if (!source) return
    if (!await api.confirmAccountActor()) return
    const current = workspaceRef.current
    if (source.kind === 'rail-resource') { if (!authorizedRemote(source.resource)) { toast.error('远程资源不存在或当前账户无权访问。'); return }; setWorkspace(state => openResourceAtTabIndex(state, source.resource, targetIndex)); return }
    if (source.kind === 'rail-session') {
      const targetSession = allSessions.find((item) => item.id === source.sessionId)
      if (!targetSession) {
        toast.error('无法打开该会话：会话不存在或当前账户无权访问。')
        return
      }
      setWorkspace((state) => openResourceAtTabIndex(state, { kind: 'session', sessionId: targetSession.id }, targetIndex))
      return
    }
    if (source.kind === 'tab') {
      if (!current.tabs.some((tab) => tab.id === source.tabId)) {
        toast.error('拖动的工作区标签已不存在。')
        return
      }
      setWorkspace((state) => {
        const reordered = targetIndex === undefined ? state : reorderTabs(state, source.tabId, targetIndex)
        return activateTab(reordered, source.tabId)
      })
      return
    }
    const exists = current.tabs.some((tab) => panesOf(tab.root).some((pane) => pane.id === source.paneId))
    if (!exists) {
      toast.error('拖动的面板已关闭或不可用。')
      return
    }
    setWorkspace((state) => detachPaneToTab(state, source.paneId, targetIndex))
  }

  function handleSplitWithDuplicatePreserve(paneId: string, direction: 'horizontal' | 'vertical') {
    const current = workspaceRef.current
    const sourcePane = panesOf(activeWorkspace(current).root).find((pane) => pane.id === paneId)
    const next = splitPane(current, paneId, direction)
    if (next === current) return
    const newFocusedId = activeWorkspace(next).focusedPaneId
    if (sourcePane?.resource.kind === 'new' && newFocusedId && newFocusedId !== paneId) {
      const sourceDraft = newDraftsRef.current[paneId]
      const sourceSnap = newComposeRef.current[paneId]
      if (sourceDraft) setNewDrafts((drafts) => ({ ...drafts, [newFocusedId]: sourceDraft }))
      if (sourceSnap) {
        const clonedAttachments = sourceSnap.attachments?.length
          ? sourceSnap.attachments.map((att) => {
              const independentPreview =
                att.file &&
                att.mediaType.startsWith('image/') &&
                typeof URL !== 'undefined' &&
                typeof URL.createObjectURL === 'function'
                  ? URL.createObjectURL(att.file)
                  : att.previewUrl
              return {
                ...att,
                localId: `att-split-${Date.now()}-${++splitAttachmentSeqRef.current}`,
                previewUrl: independentPreview,
              }
            })
          : undefined
        const clonedSnap: NewConversationSnapshot = {
          ...sourceSnap,
          ...(clonedAttachments ? { attachments: clonedAttachments } : {}),
        }
        newComposeRef.current = { ...newComposeRef.current, [newFocusedId]: clonedSnap }
        setNewComposeByPane((snaps) => ({ ...snaps, [newFocusedId]: clonedSnap }))
      }
    }
    setWorkspace(next)
  }

  function selectSection(next: PrimarySection) {
    setSection(next)
    setVisitedSections((current) => (current.has(next) ? current : new Set([...current, next])))
    setMobileRail(false)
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

  const runInspect = useCallback(
    async (targetMachineId: string, harnessId: string, input: InspectInput, signal?: AbortSignal, onCreated?: (operation: Operation) => void) => {
      const expected = api.identityKey
      const key = input.kind === 'catalog' ? catalogCacheKey(targetMachineId, harnessId, input.cwd, input.projectId, input.sessionId) : undefined
      const request = Symbol(key)
      const expectedInstance = machinesRef.current.find((item) => item.id === targetMachineId)?.instanceId
      const isForce = input.refreshPolicy === 'force' || Boolean(input.forceRefresh)
      let capturedBaseEpoch = key ? (catalogBaseEpochRef.current.get(key) ?? 0) : 0
      if (key) {
        if (!input.modelId) {
          capturedBaseEpoch += 1
          catalogBaseEpochRef.current.set(key, capturedBaseEpoch)
          if (isForce) {
            for (const attemptedKey of catalogAttemptedRef.current.keys()) {
              if (attemptedKey.startsWith(`${key}::model:`)) catalogAttemptedRef.current.delete(attemptedKey)
            }
          }
        }
        catalogGenerationRef.current.set(key, request)
        setCatalogCache((current) => ({ ...current, [key]: { ...current[key], loading: true, error: null, owner: request } }))
      }
      const isSameScopeOwner = () => Boolean(
        key &&
        expected === api.identityKey &&
        catalogGenerationRef.current.get(key) === request &&
        (!input.modelId || (catalogBaseEpochRef.current.get(key) ?? 0) === capturedBaseEpoch) &&
        machinesRef.current.find((item) => item.id === targetMachineId)?.instanceId === expectedInstance,
      )
      const releaseAbortedOwner = () => {
        if (!key || !isSameScopeOwner()) return
        const activeEnsure = catalogFlightRef.current.get(key)
        if (
          activeEnsure &&
          !activeEnsure.settled &&
          !activeEnsure.signal.aborted &&
          activeEnsure.expectedIdentity === expected &&
          activeEnsure.expectedInstance === expectedInstance
        ) {
          catalogGenerationRef.current.set(key, activeEnsure.request)
          setCatalogCache((current) => {
            const entry = current[key]
            if (!entry || entry.owner !== request) return current
            return { ...current, [key]: { ...entry, loading: true, owner: activeEnsure.request } }
          })
          return
        }
        setCatalogCache((current) => {
          const entry = current[key]
          if (!entry || entry.owner !== request) return current
          return {
            ...current,
            [key]: {
              ...entry,
              loading: false,
              error: entry.result ? entry.error ?? null : entry.error ?? '模型目录读取已取消，可前往设备刷新。',
            },
          }
        })
      }
      try {
        const result = await api.inspectAndWait(targetMachineId, harnessId, input, { signal, onCreated })
        if (signal?.aborted) releaseAbortedOwner()
        else if (key && isSameScopeOwner()) {
          if (!input.modelId) {
            catalogBaseEpochRef.current.set(key, (catalogBaseEpochRef.current.get(key) ?? 0) + 1)
          }
          setCatalogCache((current) => {
            const existing = current[key]
            const nextResult = input.modelId
              ? mergeModelCatalogResult(existing?.result, result, input.modelId)
              : mergeBaseCatalogResult(existing?.result, result, !isForce)
            const nextModelStates = input.modelId
              ? existing?.modelStates
              : pruneModelStatesAfterBase(existing?.modelStates, existing?.result, result, nextResult, true)
            return {
              ...current,
              [key]: {
                result: nextResult,
                loading: false,
                error: null,
                owner: request,
                ...(nextModelStates ? { modelStates: nextModelStates } : {}),
              },
            }
          })
        }
        return result
      } catch (caught) {
        if (key && isSameScopeOwner()) {
          if (signal?.aborted) releaseAbortedOwner()
          else setCatalogCache((current) => ({ ...current, [key]: { ...current[key], loading: false, error: errorMessage(caught), owner: request } }))
        }
        throw caught
      }
    },
    [api],
  )
  const cancelInspect = useCallback((id: string) => api.cancelInspection(id), [api])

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

  const ensureOwnerCredentials = useCallback(() => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential || !api.accountVerified) return
    if (credentialsFetchedRef.current) return
    credentialsFetchedRef.current = true
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    void api.credentials(signal)
      .then((result) => {
        if (api.identityKey !== expectedIdentity || signal.aborted) return
        setOwnerCredentials(result.entries)
      })
      .catch(() => {
        credentialsFetchedRef.current = false
      })
  }, [api, authPhase])

  const ensureOwnerDevices = useCallback((force = false) => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential || !api.accountVerified) return
    if (!force && ownerDevicesFetchedRef.current) return
    ownerDevicesFetchedRef.current = true
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    void api.deviceResources(signal)
      .then((result) => {
        if (api.identityKey !== expectedIdentity || signal.aborted) return
        setOwnerDevices(result.entries)
      })
      .catch(() => {
        ownerDevicesFetchedRef.current = false
      })
  }, [api, authPhase])

  const loadOwnerAccountPools = useCallback(() => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential || !api.accountVerified) return
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    void api.accountPools(signal)
      .then((result) => {
        if (api.identityKey !== expectedIdentity || signal.aborted) return
        setOwnerAccountPools(result.accountPools)
      })
      .catch(() => {
        // Account pools are optional in project settings; ignore transient failures cleanly.
      })
  }, [api, authPhase])

  const availableProjectDevices = useMemo(() => {
    const byId = new Map<string, DeviceProfile>()
    for (const dev of ownerDevices) byId.set(dev.id, dev)
    for (const dev of remote.devices) {
      const existing = byId.get(dev.id)
      if (!existing || dev.version >= existing.version) byId.set(dev.id, dev)
    }
    return [...byId.values()]
  }, [ownerDevices, remote.devices])

  const loadMemoryCatalog = useCallback((force = false) => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential || !api.accountVerified) return
    if (!force && memoryScopesFetchedRef.current) return
    memoryScopesFetchedRef.current = true
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    void api.memoryScopes(signal)
      .then((result) => {
        if (api.identityKey !== expectedIdentity || signal.aborted) return
        setMemoryScopes(result.scopes)
      })
      .catch(() => {
        if (!force) memoryScopesFetchedRef.current = false
      })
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

  const ensureReferenceData = useCallback((projectId?: string) => {
    if (authPhase !== 'authenticated' || api.hasLegacyCredential || !api.accountVerified) return
    const key = projectId ?? '__global__'
    if (referenceFetchedRef.current.has(key)) return
    referenceFetchedRef.current.add(key)
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    void api.memoryIndex({ ...(projectId ? { projectId } : {}), includeGlobal: true, limit: 30 }, signal)
      .then((result) => {
        if (api.identityKey !== expectedIdentity || signal.aborted) return
        setReferenceMemories((current) => {
          const byId = new Map(current.map((item) => [item.id, item]))
          for (const item of result.items) {
            byId.set(item.id, {
              id: item.id,
              title: item.title,
              summary: item.summary,
              scope: item.scope,
              projectId: item.projectId,
              libraryId: item.libraryId,
            })
          }
          return [...byId.values()]
        })
      })
      .catch(() => {
        referenceFetchedRef.current.delete(key)
      })
    if (!referenceFetchedRef.current.has('__devices__')) {
      referenceFetchedRef.current.add('__devices__')
      void api.deviceResources(signal)
        .then((result) => {
          if (api.identityKey !== expectedIdentity || signal.aborted) return
          setReferenceDevices(result.entries.map((dev) => ({
            id: dev.id,
            name: dev.name,
            type: dev.type,
            endpoint: dev.endpoint,
          })))
        })
        .catch(() => {
          referenceFetchedRef.current.delete('__devices__')
        })
    }
    const tableKey = projectId ? `__tables__:${projectId}` : '__tables__:personal'
    if (!referenceFetchedRef.current.has(tableKey)) {
      referenceFetchedRef.current.add(tableKey)
      const requests: Promise<{ tables: TableSummary[] }>[] = [
        api.tables({ scope: 'personal' }, signal),
        ...(projectId ? [api.tables({ scope: 'project', projectId }, signal)] : []),
      ]
      void Promise.allSettled(requests)
        .then((results) => {
          if (api.identityKey !== expectedIdentity || signal.aborted) return
          const loaded: TableSummary[] = []
          for (const entry of results) {
            if (entry.status === 'fulfilled') loaded.push(...entry.value.tables)
          }
          if (loaded.length === 0) return
          setReferenceTables((current) => {
            const byId = new Map(current.map((item) => [item.id, item]))
            for (const tbl of loaded) byId.set(tbl.id, tbl)
            return [...byId.values()]
          })
        })
        .catch(() => {
          referenceFetchedRef.current.delete(tableKey)
        })
    }
    const driveKey = projectId ? `__drive__:${projectId}` : '__drive__:personal'
    if (!referenceFetchedRef.current.has(driveKey)) {
      referenceFetchedRef.current.add(driveKey)
      void api.storageOverview(signal)
        .then(async (overview) => {
          if (api.identityKey !== expectedIdentity || signal.aborted) return
          const targetVolumes = overview.volumes.filter((v) =>
            v.kind === 'allocated_home' ||
            v.kind === 'personal_volume' ||
            (projectId && v.kind === 'project_shared' && v.projectId === projectId),
          ).slice(0, 4)
          const listings = await Promise.allSettled(
            targetVolumes.map((vol) => api.storageEntries(vol.id, '/', signal).then((res) => ({ vol, entries: res.entries }))),
          )
          if (api.identityKey !== expectedIdentity || signal.aborted) return
          const collected: Array<{ volumeId: string; volumeName: string; projectId?: string; path: string; name: string; size: number }> = []
          for (const item of listings) {
            if (item.status !== 'fulfilled') continue
            for (const entry of item.value.entries) {
              if (entry.isDir) continue
              collected.push({
                volumeId: item.value.vol.id,
                volumeName: item.value.vol.name,
                ...(item.value.vol.projectId ? { projectId: item.value.vol.projectId } : {}),
                path: entry.path,
                name: entry.name,
                size: entry.size,
              })
            }
          }
          if (!collected.length) return
          setReferenceDriveFiles((current) => {
            const byKey = new Map(current.map((entry) => [`${entry.volumeId}:${entry.path}`, entry]))
            for (const entry of collected) byKey.set(`${entry.volumeId}:${entry.path}`, entry)
            return [...byKey.values()]
          })
        })
        .catch(() => {
          // Ignore gracefully when storage endpoints are unavailable or mocked in tests.
        })
    }
  }, [api, authPhase])

  const uploadComposerAsset = useCallback(async (file: File): Promise<MessageAttachment> => {
    const startedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    if (signal.aborted || !api.accountVerified || api.hasLegacyCredential || !api.currentUser) {
      throw new ApiError('登录状态需要重新确认，已中止附件上传。', 0, 'AUTH_RECHECK_REQUIRED')
    }
    const contentBase64 = await encodeFileToBase64(file)
    if (signal.aborted || api.identityKey !== startedIdentity || !api.accountVerified) {
      throw new ApiError('账户已变化或登录状态已失效，已中止附件上传。', 0, 'AUTH_CONTEXT_CHANGED')
    }
    const asset = await api.createAsset({ name: file.name, contentBase64 }, signal)
    return {
      assetId: asset.id,
      name: asset.name,
      mediaType: asset.mediaType,
      size: asset.size,
      previewable: asset.previewable,
    }
  }, [api])

  const workspaceFilesKeyFor = useCallback((scope?: { machineId?: string; cwd?: string; projectId?: string }): string | null => {
    if (!scope?.machineId || !scope.cwd) return null
    const machine = platform.machines.find((item) => item.id === scope.machineId)
    if (!machine || !machine.online || machine.revoked) return null
    return `${machine.id}::${machine.instanceId}::${scope.cwd}::${scope.projectId ?? ''}`
  }, [platform.machines])

  const dispatchWorkspaceFileSearch = useCallback((
    key: string,
    scope: { machineId: string; cwd: string; projectId?: string },
    trimmedQuery: string,
    expectedIdentity: string,
    signal: AbortSignal,
  ) => {
    if (api.identityKey !== expectedIdentity || signal.aborted || !trimmedQuery) return
    void api.workspaceFiles(
      scope.machineId,
      { cwd: scope.cwd, ...(scope.projectId ? { projectId: scope.projectId } : {}), query: trimmedQuery, limit: 100 },
      signal,
    )
      .then((result) => {
        if (api.identityKey !== expectedIdentity || signal.aborted || !result.files.length) return
        setWorkspaceFilesCache((current) => {
          const prev = current[key]
          if (!prev) return current
          const byPath = new Map(prev.files.map((entry) => [entry.path, entry]))
          let changed = false
          for (const entry of result.files) {
            if (!byPath.has(entry.path)) {
              byPath.set(entry.path, entry)
              changed = true
            }
          }
          if (!changed) return current
          const next = { ...current, [key]: { ...prev, files: [...byPath.values()] } }
          workspaceFilesCacheRef.current = next
          return next
        })
      })
      .catch(() => {
        // Ignore transient search errors; cached entries remain usable.
      })
  }, [api])

  const ensureWorkspaceFiles = useCallback((scope?: { machineId?: string; cwd?: string; projectId?: string }) => {
    if (authPhase !== 'authenticated' || !scope?.machineId || !scope.cwd) return
    const key = workspaceFilesKeyFor(scope)
    if (!key) return
    if (workspaceFilesCacheRef.current[key] || workspaceFilesFlightRef.current.has(key)) return
    workspaceFilesFlightRef.current.add(key)
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    const resolvedScope = { machineId: scope.machineId, cwd: scope.cwd, projectId: scope.projectId }
    void api.workspaceFiles(
      resolvedScope.machineId,
      { cwd: resolvedScope.cwd, ...(resolvedScope.projectId ? { projectId: resolvedScope.projectId } : {}), limit: 1500 },
      signal,
    )
      .then((result) => {
        if (api.identityKey !== expectedIdentity || signal.aborted) return
        const truncated = Boolean(result.truncated)
        const pendingQuery = workspaceFilesPendingQueryRef.current.get(key)
        workspaceFilesPendingQueryRef.current.delete(key)
        setWorkspaceFilesCache((current) => {
          const next = {
            ...current,
            [key]: { files: result.files, truncated },
          }
          workspaceFilesCacheRef.current = next
          return next
        })
        if (truncated && pendingQuery) {
          dispatchWorkspaceFileSearch(key, resolvedScope, pendingQuery, expectedIdentity, signal)
        }
      })
      .catch(() => {
        workspaceFilesPendingQueryRef.current.delete(key)
      })
      .finally(() => {
        workspaceFilesFlightRef.current.delete(key)
      })
  }, [api, authPhase, workspaceFilesKeyFor, dispatchWorkspaceFileSearch])

  const searchWorkspaceFiles = useCallback((scope: { machineId?: string; cwd?: string; projectId?: string } | undefined, query: string) => {
    if (authPhase !== 'authenticated' || !scope?.machineId || !scope.cwd) return
    const key = workspaceFilesKeyFor(scope)
    if (!key) return
    const trimmed = query.trim()
    const cached = workspaceFilesCacheRef.current[key]
    if (!cached) {
      if (trimmed) workspaceFilesPendingQueryRef.current.set(key, trimmed)
      else workspaceFilesPendingQueryRef.current.delete(key)
      return
    }
    if (!cached.truncated) return
    const existingTimer = workspaceFilesDebounceRef.current.get(key)
    if (existingTimer !== undefined) window.clearTimeout(existingTimer)
    if (!trimmed) {
      workspaceFilesDebounceRef.current.delete(key)
      return
    }
    const expectedIdentity = api.identityKey
    const signal = identityAbortRef.current.signal
    const resolvedScope = { machineId: scope.machineId, cwd: scope.cwd, projectId: scope.projectId }
    const timer = window.setTimeout(() => {
      workspaceFilesDebounceRef.current.delete(key)
      dispatchWorkspaceFileSearch(key, resolvedScope, trimmed, expectedIdentity, signal)
    }, 180)
    workspaceFilesDebounceRef.current.set(key, timer)
  }, [api, authPhase, workspaceFilesKeyFor, dispatchWorkspaceFileSearch])

  const buildReferenceOptions = useCallback((
    contextProjectId?: string,
    excludeSessionId?: string,
    workspaceScope?: { machineId?: string; cwd?: string; projectId?: string },
  ): ComposerReferenceOption[] => {
    const machineNames = new Map(platform.machines.map((item) => [item.id, item.name]))
    const projectNames = new Map(projects.map((item) => [item.id, item.name]))
    const sessionRefs: ComposerReferenceOption[] = allSessions
      .filter((item) => !item.archivedAt && item.id !== excludeSessionId)
      .sort((a, b) => {
        const aMatch = contextProjectId && a.projectId === contextProjectId ? 0 : 1
        const bMatch = contextProjectId && b.projectId === contextProjectId ? 0 : 1
        if (aMatch !== bMatch) return aMatch - bMatch
        return b.updatedAt.localeCompare(a.updatedAt)
      })
      .map((item) => ({
        kind: 'session',
        id: item.id,
        label: item.title,
        sublabel: [item.projectId ? projectNames.get(item.projectId) : '个人会话', machineNames.get(item.machineId)].filter(Boolean).join(' · '),
        harnessId: item.harnessId,
        searchText: `${item.cwd} ${item.harnessId}`,
      }))

    const memoryRefs: ComposerReferenceOption[] = referenceMemories
      .filter((item) => item.scope === 'global' || item.scope === 'library' || !contextProjectId || item.projectId === contextProjectId)
      .map((item) => ({
        kind: 'memory',
        id: item.id,
        label: item.title,
        sublabel: item.summary,
        searchText: item.scope === 'global' ? '全局记忆' : item.scope === 'library' ? '记忆库' : '项目记忆',
      }))

    const tableRefs: ComposerReferenceOption[] = referenceTables
      .filter((tbl) => tbl.scope === 'personal' || !contextProjectId || tbl.projectId === contextProjectId)
      .map((tbl) => ({
        kind: 'table',
        id: tbl.id,
        label: tbl.name,
        sublabel: tbl.scope === 'personal'
          ? `个人表格 · ${tbl.rowEstimate} 行`
          : `${tbl.projectId ? (projectNames.get(tbl.projectId) ?? '项目表格') : '项目表格'} · ${tbl.rowEstimate} 行`,
        searchText: `表格 table ${tbl.description} ${tbl.id}`,
      }))

    const mergedDevices = new Map<string, { id: string; name: string; type: DeviceType; endpoint: string }>()
    for (const dev of remote.devices) mergedDevices.set(dev.id, { id: dev.id, name: dev.name, type: dev.type, endpoint: dev.endpoint })
    for (const dev of referenceDevices) if (!mergedDevices.has(dev.id)) mergedDevices.set(dev.id, dev)
    const deviceRefs: ComposerReferenceOption[] = [...mergedDevices.values()].map((dev) => ({
      kind: 'device',
      id: dev.id,
      label: dev.name,
      sublabel: dev.endpoint,
      deviceType: dev.type,
      searchText: dev.type,
    }))

    const machineRefs: ComposerReferenceOption[] = platform.machines
      .filter((item) => !item.revoked)
      .map((item) => ({
        kind: 'machine',
        id: item.id,
        label: item.name,
        sublabel: item.online ? '在线' : '离线',
        os: item.os,
        online: item.online,
        searchText: `${item.os} ${item.arch}`,
      }))

    const wsKey = workspaceFilesKeyFor(workspaceScope)
    const cachedFiles = wsKey ? (workspaceFilesCache[wsKey]?.files ?? []) : []
    const fileRefs: ComposerReferenceOption[] = cachedFiles.map((entry) => ({
      kind: 'file',
      id: entry.path,
      label: entry.path,
      sublabel: entry.isDir ? 'dir' : 'file',
      badge: entry.isDir ? '目录' : '文件',
      searchText: entry.isDir ? '目录 folder dir' : '文件 file',
    }))

    const driveRefs: ComposerReferenceOption[] = referenceDriveFiles
      .filter((entry) => !entry.projectId || !contextProjectId || entry.projectId === contextProjectId)
      .map((entry) => ({
        kind: 'drive_file',
        id: `${entry.volumeId}:${entry.path}`,
        label: `${entry.volumeName}:${entry.path}`,
        sublabel: formatBytes(entry.size),
        badge: '云盘',
        searchText: `云盘 网盘 drive ${entry.volumeName} ${entry.name} ${entry.path}`,
      }))

    return [...sessionRefs, ...memoryRefs, ...tableRefs, ...deviceRefs, ...machineRefs, ...fileRefs, ...driveRefs]
  }, [allSessions, platform.machines, projects, referenceMemories, referenceTables, referenceDriveFiles, remote.devices, referenceDevices, workspaceFilesCache, workspaceFilesKeyFor])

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
      <Suspense fallback={<ModuleLoadingFallback />}>
      <EmailActionConfirmView
        key={`${emailActionToken}:${activeUser?.id ?? 'anon'}`}
        api={api}
        token={emailActionToken}
        currentUser={activeUser}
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
      </Suspense>
    )
  }

  if (publicTableShareToken) {
    return (
      <Suspense fallback={<ModuleLoadingFallback />}>
      <PublicTableShareView
        api={api}
        shareToken={publicTableShareToken}
        currentUser={activeUser}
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
      </Suspense>
    )
  }

  if (publicShareToken) {
    return (
      <Suspense fallback={<ModuleLoadingFallback />}>
      <PublicShareView
        api={api}
        shareToken={publicShareToken}
        currentUser={activeUser}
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
      </Suspense>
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
                setInjectedComposerRef({
                  targetKey: `pane:${options.paneId}`,
                  nonce: ++injectRefNonce.current,
                  option: {
                    kind: item.resourceKind,
                    id: item.resourceId,
                    label: item.title,
                  },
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
        onConfirm={async () => {
          if (!await api.confirmAccountActor()) return
          setPopoutClosePrompt(false)
          explicitWindowCloseRef.current = true
          try { window.close() } catch { /* Browser policy can require manual close. */ }
          window.setTimeout(() => {
            explicitWindowCloseRef.current = false
            if (!window.closed) toast.info('浏览器限制脚本关闭此标签页，请手动关闭。')
          }, 80)
        }}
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
  ) {
    if (editingId) {
      const res = await api.updateResidentAgent(editingId, payload as UpdateResidentAgentInput)
      setResidentAgents((current) => current.map((item) => (item.id === res.agent.id ? res.agent : item)))
      toast.success(`已更新常驻节点「${res.agent.name}」`)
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
    toast.success(`已创建常驻节点「${res.agent.name}」`)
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
    const summaryParts = [
      result.createdAgents > 0 ? `新增 ${result.createdAgents} 个常驻节点` : null,
      result.createdRoutes > 0 ? `新增 ${result.createdRoutes} 条默认路由` : null,
      result.repairedRoutes > 0 ? `修复 ${result.repairedRoutes} 条失效路由` : null,
    ].filter(Boolean)
    toast.success(
      summaryParts.length > 0
        ? `已就绪标准路由组（${summaryParts.join('、')}）`
        : '标准路由组与默认消息路由已全部就绪',
    )
  }

  function renderPane(pane: Pane, actions?: ReactNode, isSplit = false, dragHandle?: ReactNode) {
    const resource = pane.resource
    if (resource.kind === 'terminal' || resource.kind === 'kubernetes-logs') return <Suspense fallback={<ModuleLoadingFallback />}><RemoteSessionPane key={`${identityKey}:${resource.sessionId}`} remote={remote} sessionId={resource.sessionId} active={section === 'workspace' && pane.id === active.focusedPaneId && !view && !mobileRail && !accountLocked} leadingAction={dragHandle} actions={actions} onPopout={() => popoutRemote(resource)} onNew={newRemoteTerminal} onReconnect={(targetSession) => reconnectRemoteTerminal(pane.id, targetSession)} /></Suspense>
    if (resource.kind === 'kubernetes') return <KubernetesPane key={`${identityKey}:${resource.deviceId}:${resource.namespace ?? ''}:${resource.target?.uid ?? ''}`} remote={remote} resource={resource} leadingAction={dragHandle} actions={actions} open={open} />
    if (resource.kind === 'script-run') {
      return (
        <Suspense fallback={<ModuleLoadingFallback />}>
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
        </Suspense>
      )
    }
    if (resource.kind === 'table') {
      return (
        <Suspense fallback={<ModuleLoadingFallback />}>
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
        </Suspense>
      )
    }
    if (resource.kind === 'memory') {
      return (
        <Suspense fallback={<ModuleLoadingFallback />}>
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
        </Suspense>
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
          onLoadScripts={!api.hasLegacyCredential ? loadProjectScripts : undefined}
        >
          <Suspense fallback={<ModuleLoadingFallback />}>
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
          />
          </Suspense>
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

  const moveSourceTab = movingPane ? workspace.tabs.find(tab => panesOf(tab.root).some(pane => pane.id === movingPane.paneId)) : undefined
  const canvasSource: WorkspaceDragSource | null = activeDrag ?? (movingPane && moveSourceTab ? { kind: 'pane', tabId: moveSourceTab.id, paneId: movingPane.paneId } : null)
  const activeCanvasDrag: ActiveCanvasDrag | null = !canvasSource
    ? null
    : canvasSource.kind === 'rail-session'
      ? { kind: 'rail-session', sessionId: canvasSource.sessionId }
      : canvasSource.kind === 'rail-resource'
        ? { kind: 'rail-resource' }
        : canvasSource.kind === 'pane'
        ? { kind: 'pane', sourceTabId: canvasSource.tabId, sourcePaneId: canvasSource.paneId }
        : {
            kind: 'tab',
            sourceTabId: canvasSource.tabId,
            multiPaneTab: panesOf(workspace.tabs.find((tab) => tab.id === canvasSource.tabId)?.root ?? null).length > 1,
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

  const remoteViewList = Object.values(remoteViews)
  const remoteMenuItems: ActionMenuItem[] = remoteViewList.flatMap((remote, index) => {
    const label = allSessions.find((item) => item.id === remote.sessionId)?.title ?? '会话视图'
    return [
      {
        id: `focus-${remote.windowId}`,
        label: `定位独立视图：${label}`,
        icon: <ExternalLink size={13} />,
        dividerBefore: index > 0,
        onSelect: () => {
          if (!api.currentUser?.id) return
          windowChannelRef.current?.send({
            version: 1,
            type: 'request-focus',
            origin: api.origin,
            accountId: api.currentUser.id,
            senderWindowId: selfWindowIdRef.current,
            targetWindowId: remote.windowId,
            sessionId: remote.sessionId,
          })
        },
      },
      {
        id: `open-here-${remote.windowId}`,
        label: `在此工作区打开：${label}`,
        icon: <LayoutDashboard size={13} />,
        onSelect: () => open({ kind: 'session', sessionId: remote.sessionId }),
      },
      {
        id: `close-remote-${remote.windowId}`,
        label: `请求关闭独立视图：${label}`,
        icon: <X size={13} />,
        onSelect: () => {
          if (!api.currentUser?.id) return
          windowChannelRef.current?.send({
            version: 1,
            type: 'request-close',
            origin: api.origin,
            accountId: api.currentUser.id,
            senderWindowId: selfWindowIdRef.current,
            targetWindowId: remote.windowId,
            sessionId: remote.sessionId,
          })
        },
      },
    ]
  })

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
                onMovePane={paneId => { moveGeneration.current++; moveChoice.current = null; setActiveDrag(null); setMovingPane({ paneId, identity: api.identityKey }) }}
                onChooseDockPosition={async (targetPaneId, position) => {
                  if (!movingPane || movingPane.identity !== api.identityKey) { toast.error('账户已变化，请重新选择需要移动的面板。'); cancelMoveMode(); return }
                  const generation = moveGeneration.current
                  const choice = Symbol()
                  moveChoice.current = choice
                  if (!await api.confirmAccountActor()) return
                  if (moveGeneration.current !== generation || moveChoice.current !== choice || movingPane.identity !== api.identityKey) return
                  const current = workspaceRef.current
                  const allPanes = current.tabs.flatMap(tab => panesOf(tab.root))
                  if (!allPanes.some(pane => pane.id === movingPane.paneId) || !allPanes.some(pane => pane.id === targetPaneId) || movingPane.paneId === targetPaneId) { toast.warning('请选择另一个可用面板作为目标。'); return }
                  setWorkspace(movePaneToPane(current, movingPane.paneId, targetPaneId, position))
                  cancelMoveMode()
                }}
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
        {visitedSections.has('devices') ? <Suspense fallback={<ModuleLoadingFallback />}><DeviceWorkspace key={`${identityKey}:devices`} api={api} active={section === 'devices'} machines={platform.machines} nodeTargetVersion={nodeTargetVersion} resource={deviceResource} onNodeSelect={next => open(next)} onEnroll={(initialMode) => { setEnrollInitialMode(initialMode ?? 'node'); setView('enroll') }} onMachineUpdated={platform.updateMachineMetadata} onRefreshMachines={platform.refresh} onConnectionSettings={remote.configure} onConnectionsChanged={() => { remote.refresh(); ensureOwnerDevices(true) }} onOpenConnection={device => { if (device.type === 'kubernetes') open({ kind: 'kubernetes', deviceId: device.id }); else void remote.start(device, 'ssh').then(session => open({ kind: 'terminal', sessionId: session.id }, 'tab')).catch(caught => toast.error(errorMessage(caught))) }} onDirtyChange={markDeviceDirty}>{(mobileDeviceNavButton, nodeActive, deviceContext) => (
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
            <Suspense fallback={<ModuleLoadingFallback />}>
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
            </Suspense>
          )}
        </main>
        )}</DeviceWorkspace></Suspense> : null}
      </div>
      {visitedSections.has('scripts') ? (
        <div className="primary-section" id="section-scripts" tabIndex={-1} hidden={section !== 'scripts'} key={`${identityKey}:scripts`}>
          <Suspense fallback={<ModuleLoadingFallback />}>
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
          </Suspense>
        </div>
      ) : null}
      {visitedSections.has('configuration') ? <div className="primary-section" id="section-configuration" tabIndex={-1} hidden={section !== 'configuration'} key={`${identityKey}:configuration`}><Suspense fallback={<ModuleLoadingFallback />}><ConfigurationWorkspace api={api} enableCloudSkills={cloudSkillsEnabled} isAdmin={isSiteAdmin} onSystemSettingsChanged={handleSystemSettingsChanged} projects={projects} onCloudSkillsChanged={setCloudSkills} onDirtyChange={markConfigurationDirty} active={section === 'configuration'} machines={platform.machines} sessions={allSessions} events={platform.eventsBySession} /></Suspense></div> : null}
      {visitedSections.has('information') ? <div className="primary-section" id="section-information" tabIndex={-1} hidden={section !== 'information'} key={`${identityKey}:information`}><Suspense fallback={<ModuleLoadingFallback />}><MemoryWorkspace api={api} active={section === 'information'} enableUnifiedDrive={true} machines={platform.machines} residentAgents={residentAgents} devices={ownerDevices} onDirtyChange={markMemoryDirty} sessions={allSessions} projects={projects} projectDetails={projectDetails} currentUserId={activeUser?.id} events={platform.eventsBySession} focusTarget={memoryFocusTarget} tableFocusTarget={tableFocusTarget} driveFocusTarget={driveFocusTarget} onOpenSession={(sessionId) => open({ kind: 'session', sessionId })} onOpenResource={handleOpenResource} onCloudSkillsChanged={refreshCloudSkills} onTablesChanged={() => {
        for (const key of [...referenceFetchedRef.current]) {
          if (key.startsWith('__tables__:')) referenceFetchedRef.current.delete(key)
        }
      }} onLibrariesChanged={() => {
        loadMemoryCatalog(true)
        void refreshProjects()
        for (const pid of projectLoadedRef.current) {
          void loadProject(pid, true)
        }
      }} /></Suspense></div> : null}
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
              <Suspense fallback={null}>
              <AccountTokensPanel
                key={`${identityKey}:account-tokens`}
                api={api}
                active={section === 'account'}
                projects={projects}
              />
              </Suspense>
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
        <Suspense fallback={null}>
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
        </Suspense>
      ) : null}

      {(view === 'accept-invite' || (pendingInviteToken && !api.hasLegacyCredential)) ? (
        <Suspense fallback={null}>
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
        </Suspense>
      ) : null}
      {residentAgentModal ? (() => {
        const scope = residentAgentModal.mode === 'edit' ? residentAgentModal.agent.scope : residentAgentModal.scope
        const targetProjectId = residentAgentModal.mode === 'edit' ? residentAgentModal.agent.projectId : residentAgentModal.projectId
        const targetProject = targetProjectId ? projects.find((item) => item.id === targetProjectId) : undefined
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
            defaultMachineId={targetProject?.defaultMachineId}
            defaultHarnessId={targetProject?.defaultHarnessId}
            defaultModelId={targetProject?.defaultModelId}
            onClose={() => setResidentAgentModal(null)}
            onSubmit={handleSaveResidentAgent}
          />
        )
      })() : null}

      {rolloverAgentTarget ? (
        <RolloverResidentAgentModal
          agent={rolloverAgentTarget}
          onClose={() => setRolloverAgentTarget(null)}
          onConfirm={(note) => handleConfirmRolloverResidentAgent(rolloverAgentTarget, note)}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteAgentTarget)}
        title={deleteAgentTarget ? `移除常驻槽位「${deleteAgentTarget.name}」？` : '移除常驻槽位？'}
        description="移除后将归档其当前活跃会话、暂停指向该节点的消息路由目标，并将其直接下级节点自动上移一级。"
        confirmLabel="确认移除"
        busyLabel="移除中…"
        variant="danger"
        busy={deletingAgent}
        onCancel={() => { if (!deletingAgent) setDeleteAgentTarget(null) }}
        onConfirm={() => void handleConfirmDeleteResidentAgent()}
      />

      <ConfirmDialog
        open={Boolean(deleteSessionTarget)}
        title={deleteSessionTarget ? `永久删除「${deleteSessionTarget.title}」？` : '永久删除会话？'}
        description="永久删除后将清除该会话的对话记录、分享链接与平台归档，且无法恢复。"
        confirmLabel="永久删除"
        busyLabel="删除中…"
        variant="danger"
        busy={deletingSession}
        onCancel={() => { if (!deletingSession) setDeleteSessionTarget(null) }}
        onConfirm={() => void handleConfirmDeleteSession()}
      />

      <ConfirmDialog
        open={Boolean(purgeArchivedTargets)}
        title="清空已归档会话？"
        description={
          purgeArchivedTargets && purgeArchivedTargets.length > 0
            ? `将永久删除当前账号下 ${purgeArchivedTargets.length} 条可清理的已归档会话及其记录与分享链接，且无法恢复（绑定活跃常驻节点或仍有未归档子会话的条目会自动跳过）。`
            : '将永久删除当前账号下所有可清理的已归档会话，且无法恢复。'
        }
        confirmLabel="确认清空"
        busyLabel="清空中…"
        variant="danger"
        busy={purgingArchived}
        onCancel={() => { if (!purgingArchived) setPurgeArchivedTargets(null) }}
        onConfirm={() => void handleConfirmPurgeArchivedSessions()}
      />
    </div><RemoteDialogs remote={remote} />{renderMemorySaveDialog()}{renderShareDialog()}{renderHandoffDialog()}</ModelPreferencesProvider></AccountBoundaryGate>
  )
}

function SessionLivePane({
  api,
  sessionId,
  currentUserId,
  presenceEnabled,
  children,
}: {
  api: PlatformApi
  sessionId: string
  currentUserId?: string
  presenceEnabled: boolean
  children: (state: {
    viewers: PresenceViewer[]
    shareFocus: boolean
    onShareFocusChange: (next: boolean) => void
    onFocusSequenceChange: (seq: number) => void
  }) => ReactNode
}) {
  const [focusState, setFocusState] = useState<{ sessionId: string; seq: number }>({ sessionId: '', seq: 0 })
  const [shareFocus, setShareFocus] = useShareReadingPosition()
  const focusSequence = focusState.sessionId === sessionId ? focusState.seq : 0
  const handleFocusSequenceChange = useCallback((seq: number) => {
    setFocusState((current) => (current.sessionId === sessionId && current.seq === seq ? current : { sessionId, seq }))
  }, [sessionId])
  const viewers = useSessionPresence({
    api,
    sessionId,
    enabled: presenceEnabled,
    currentUserId,
    focusSequence,
    shareFocus,
  })
  return (
    <>
      {children({
        viewers,
        shareFocus,
        onShareFocusChange: setShareFocus,
        onFocusSequenceChange: handleFocusSequenceChange,
      })}
    </>
  )
}

function ProjectLoader({ projectId, load, onLoadCredentials, onLoadDevices, onLoadAccountPools, onLoadMemories, onLoadScripts, children }: { projectId: string; load: (id: string) => void; onLoadCredentials?: () => void; onLoadDevices?: () => void; onLoadAccountPools?: () => void; onLoadMemories?: () => void; onLoadScripts?: (id: string) => void; children: ReactNode }) {
  useEffect(() => { load(projectId) }, [projectId, load])
  useEffect(() => { onLoadCredentials?.() }, [onLoadCredentials])
  useEffect(() => { onLoadDevices?.() }, [onLoadDevices])
  useEffect(() => { onLoadAccountPools?.() }, [projectId, onLoadAccountPools])
  useEffect(() => { onLoadMemories?.() }, [onLoadMemories])
  useEffect(() => { onLoadScripts?.(projectId) }, [projectId, onLoadScripts])
  return <>{children}</>
}

function AccountBoundaryGate({ api, boundary, dirty, children }: { api: PlatformApi; boundary: AccountBoundary; dirty: boolean; children: ReactNode }) {
  const [confirming, setConfirming] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const locked = Boolean(api.currentUser && boundary.status !== 'ready')
  const scope = useRef<HTMLDivElement>(null)
  const dialogs = useRef<HTMLDialogElement[]>([])
  const previousFocus = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (locked) {
      previousFocus.current = document.activeElement instanceof HTMLElement && scope.current?.contains(document.activeElement) ? document.activeElement : null
      dialogs.current = [...(scope.current?.querySelectorAll<HTMLDialogElement>('dialog[open]') ?? [])]
      for (const dialog of dialogs.current) dialog.close()
      window.dispatchEvent(new Event('aibuilder:account-suspended'))
    } else {
      for (const dialog of dialogs.current) if (dialog.isConnected && scope.current?.contains(dialog) && !dialog.open) dialog.showModal()
      dialogs.current = []
      if (previousFocus.current?.isConnected && scope.current?.contains(previousFocus.current)) previousFocus.current.focus({ preventScroll: true })
      previousFocus.current = null
    }
  }, [locked])
  return <>
    <div ref={scope} className="account-scope-content" hidden={locked} inert={locked}>{children}</div>
    {locked ? <main className="auth-shell account-verification" aria-label="确认当前登录"><section className="auth-card"><h1>确认当前登录</h1><p role="alert">{boundary.message || '正在确认账户…'}</p>{dirty ? <p>本页未保存的编辑仍保留在原账户内存中。恢复原账户后，可以继续编辑。</p> : null}<div className="account-verification-actions"><Button disabled={retrying || confirming} onClick={() => { setRetrying(true); void api.recheckAccount(true).finally(() => setRetrying(false)) }}>重新确认原账户</Button>{['changed', 'signed-out'].includes(boundary.status) ? <Button variant={dirty ? 'danger' : 'primary'} disabled={confirming || retrying} onClick={() => { setConfirming(true); void api.acceptAccountChange().finally(() => setConfirming(false)) }}>{dirty ? '丢弃本页编辑并继续' : '使用当前登录继续'}</Button> : null}</div></section></main> : null}
  </>
}

function SessionCatalogLoader({
  enabled,
  machineId,
  harnessId,
  cwd,
  projectId,
  sessionId,
  sessionStatus,
  sessionModelId,
  machineSignal,
  onEnsure,
}: {
  enabled: boolean
  machineId: string
  harnessId: string
  cwd: string
  projectId?: string
  sessionId: string
  sessionStatus: Session['status']
  sessionModelId?: string
  machineSignal: string
  onEnsure: EnsureCatalogFn
}) {
  const sessionPhase = sessionStatus === 'opening' ? 'opening' : 'settled'
  useEffect(() => {
    if (!enabled) return
    onEnsure({ machineId, harnessId, cwd, projectId, sessionId })
  }, [enabled, machineId, harnessId, cwd, projectId, sessionId, sessionPhase, sessionModelId, machineSignal, onEnsure])
  return null
}
