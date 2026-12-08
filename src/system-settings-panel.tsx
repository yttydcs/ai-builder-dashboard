import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AlertTriangle, Check, CloudDownload, Menu, Package, RefreshCw, RotateCcw, Save, Trash2, Upload } from 'lucide-react'
import type { PlatformApi } from './api'
import { FormField, SwitchControl } from './form-controls'
import { SectionRail } from './section-rail'
import { SelectControl } from './select-control'
import type { ChoiceOption } from './select-control'
import { formatBytes } from './storage-helpers'
import { EnsureToastProvider, useToast } from './toast'
import type {
  NodeReleaseSummary,
  NodeUpdateChannel,
  NodeUpdateRolloutMode,
  NodeUpdateSettings,
  NodeUpdateSettingsInput,
  SystemSettings,
} from './types'
import { Button, ConfirmDialog, Modal, Notice, Tooltip, time } from './ui'
import { errorMessage } from './use-platform'
import './system-settings-panel.css'

type Props = {
  api: PlatformApi
  active: boolean
  navigation: ReactNode
  railCollapsed?: boolean
  onToggleRailCollapse?: () => void
  collapsedNavigation?: ReactNode
  onSettingsChanged?: (settings: SystemSettings) => void
  onDirtyChange: (dirty: boolean) => void
  onBusyChange?: (busy: boolean) => void
}

const DEFAULT_NODE_UPDATE: NodeUpdateSettingsInput = {
  channel: 'dev',
  targetVersion: '',
  releaseSourceUrl: '',
  rolloutMode: 'manual',
  requireIdle: true,
  defaultWorkerImage: '',
  autoCheck: false,
  checkIntervalMinutes: 30,
  autoSetTarget: false,
}

function toEditableNodeUpdate(source: NodeUpdateSettings | NodeUpdateSettingsInput): NodeUpdateSettingsInput {
  return {
    channel: source.channel,
    targetVersion: source.targetVersion,
    releaseSourceUrl: source.releaseSourceUrl,
    rolloutMode: source.rolloutMode,
    requireIdle: source.requireIdle,
    defaultWorkerImage: source.defaultWorkerImage,
    autoCheck: source.autoCheck,
    checkIntervalMinutes: source.checkIntervalMinutes,
    autoSetTarget: source.autoSetTarget,
  }
}

const CHANNEL_OPTIONS: ChoiceOption<NodeUpdateChannel>[] = [
  { value: 'stable', label: '稳定版（stable）', description: '优先拉取正式稳定发布' },
  { value: 'dev', label: '开发版（dev）', description: '跟踪最新开发构建' },
  { value: 'pinned', label: '锁定版本（pinned）', description: '严格保持所指定的目标版本' },
]

const ROLLOUT_MODE_OPTIONS: ChoiceOption<NodeUpdateRolloutMode>[] = [
  { value: 'manual', label: '手动触发', description: '由管理员在设备页单机或批量下发更新' },
  { value: 'auto_when_idle', label: '空闲自动更新', description: '节点在线且空闲时自动升级到目标版本' },
]

const STANDARD_PLATFORMS = ['linux/amd64', 'linux/arm64', 'windows/amd64'] as const

const PLATFORM_OPTIONS: ChoiceOption<string>[] = [
  { value: 'linux/amd64', label: 'linux/amd64', description: 'Linux x86_64 宿主机' },
  { value: 'linux/arm64', label: 'linux/arm64', description: 'Linux ARM64 宿主机' },
  { value: 'windows/amd64', label: 'windows/amd64', description: 'Windows x86_64 宿主机' },
]

const SAFE_VERSION_RE = /^[A-Za-z0-9._-]+$/
const CUSTOM_TARGET_VALUE = '__custom__'

function sameNodeUpdate(left: NodeUpdateSettingsInput, right: NodeUpdateSettingsInput): boolean {
  return (
    left.channel === right.channel &&
    left.targetVersion === right.targetVersion &&
    left.releaseSourceUrl === right.releaseSourceUrl &&
    left.rolloutMode === right.rolloutMode &&
    left.requireIdle === right.requireIdle &&
    left.defaultWorkerImage === right.defaultWorkerImage &&
    left.autoCheck === right.autoCheck &&
    left.checkIntervalMinutes === right.checkIntervalMinutes &&
    left.autoSetTarget === right.autoSetTarget
  )
}

function shortSha(sha256: string): string {
  const trimmed = sha256.trim()
  return trimmed.length > 12 ? `${trimmed.slice(0, 12)}…` : trimmed
}

function orderedPlatforms(artifacts: Record<string, { filename: string; size: number; sha256: string }>): string[] {
  const keys = Object.keys(artifacts)
  const standard = STANDARD_PLATFORMS.filter(key => keys.includes(key))
  const extra = keys.filter(key => !(STANDARD_PLATFORMS as readonly string[]).includes(key)).sort()
  return [...standard, ...extra]
}

export function SystemSettingsPanel(props: Props) {
  return (
    <EnsureToastProvider>
      <SystemSettingsContent {...props} />
    </EnsureToastProvider>
  )
}

function SystemSettingsContent({
  api,
  active,
  navigation,
  railCollapsed,
  onToggleRailCollapse,
  collapsedNavigation,
  onSettingsChanged,
  onDirtyChange,
  onBusyChange,
}: Props) {
  const toast = useToast()
  const formId = useId()
  const identity = api.identityKey
  const alive = useRef(true)
  const onSettingsChangedRef = useRef(onSettingsChanged)
  onSettingsChangedRef.current = onSettingsChanged

  const [settings, setSettings] = useState<SystemSettings | null>(null)
  const [draft, setDraft] = useState<NodeUpdateSettingsInput>(DEFAULT_NODE_UPDATE)
  const [intervalInput, setIntervalInput] = useState('30')
  const [releases, setReleases] = useState<NodeReleaseSummary[]>([])
  const [releasesTargetVersion, setReleasesTargetVersion] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [drawer, setDrawer] = useState(false)

  // Sync from upstream modal
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncVersion, setSyncVersion] = useState('')
  const [syncChannel, setSyncChannel] = useState<NodeUpdateChannel>('dev')
  const [syncSourceUrl, setSyncSourceUrl] = useState('')
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)

  // Upload binary modal
  const [uploadOpen, setUploadOpen] = useState(false)
  const [uploadVersion, setUploadVersion] = useState('')
  const [uploadPlatform, setUploadPlatform] = useState<string>('linux/amd64')
  const [uploadSha256, setUploadSha256] = useState('')
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [uploadBusy, setUploadBusy] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<{ loaded: number; total: number } | null>(null)
  const [uploadError, setUploadError] = useState<string | null>(null)

  // Delete release dialog
  const [deleteTarget, setDeleteTarget] = useState<NodeReleaseSummary | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])
  useEffect(() => { if (!active) setDrawer(false) }, [active])
  useEffect(() => {
    setSettings(null)
    setDraft(DEFAULT_NODE_UPDATE)
    setIntervalInput('30')
    setReleases([])
    setReleasesTargetVersion('')
    setError(null)
    setSaveError(null)
    setSyncOpen(false)
    setUploadOpen(false)
    setDeleteTarget(null)
    setDrawer(false)
  }, [identity])

  const intervalDirty = Boolean(
    settings &&
    draft.autoCheck &&
    intervalInput.trim() !== String(settings.nodeUpdate.checkIntervalMinutes),
  )
  const isDirty = Boolean(settings && (!sameNodeUpdate(draft, settings.nodeUpdate) || intervalDirty))
  const busy = saving || syncBusy || uploadBusy || deleteBusy

  useEffect(() => { onDirtyChange(isDirty || busy); return () => onDirtyChange(false) }, [isDirty, busy, onDirtyChange])
  useEffect(() => { onBusyChange?.(busy); return () => onBusyChange?.(false) }, [busy, onBusyChange])

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setError(null)
    try {
      const [settingsRes, releasesRes] = await Promise.all([
        api.systemSettings(signal),
        api.nodeReleases(signal),
      ])
      if (signal?.aborted || !alive.current || api.identityKey !== identity) return
      setSettings(settingsRes.settings)
      const editable = toEditableNodeUpdate(settingsRes.settings.nodeUpdate)
      setDraft(editable)
      setIntervalInput(String(editable.checkIntervalMinutes))
      setReleases(releasesRes.releases)
      setReleasesTargetVersion(releasesRes.targetVersion)
      setSaveError(null)
      onSettingsChangedRef.current?.(settingsRes.settings)
    } catch (caught) {
      if (!signal?.aborted && alive.current && api.identityKey === identity) {
        setError(errorMessage(caught))
      }
    } finally {
      if (!signal?.aborted && alive.current && api.identityKey === identity) {
        setLoading(false)
      }
    }
  }, [api, identity])

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    void loadAll(controller.signal)
    return () => controller.abort()
  }, [active, revision, loadAll])

  const persistedTargetVersion = (settings?.nodeUpdate.targetVersion || releasesTargetVersion).trim()

  const releaseTargetOptions: ChoiceOption<string>[] = useMemo(() => {
    const items: ChoiceOption<string>[] = [
      { value: CUSTOM_TARGET_VALUE, label: '自定义输入', description: '在左侧直接输入任意版本号' },
      ...releases.map(release => ({
        value: release.version,
        label: release.version,
        description: `${Object.keys(release.artifacts).length} 个平台${release.channel ? ` · ${release.channel}` : ''}`,
      })),
    ]
    return items
  }, [releases])

  const selectedPresetTarget = releases.some(item => item.version === draft.targetVersion)
    ? draft.targetVersion
    : CUSTOM_TARGET_VALUE

  async function persistSettings(
    nextNodeUpdate: NodeUpdateSettingsInput,
    successText: string,
    preserveOtherDraftFields = false,
  ) {
    if (!settings || busy) return false
    const trimmedTarget = nextNodeUpdate.targetVersion.trim()
    if (trimmedTarget && !SAFE_VERSION_RE.test(trimmedTarget)) {
      setSaveError('目标版本号仅允许字母、数字、点、下划线或连字符。')
      return false
    }
    if (
      !Number.isInteger(nextNodeUpdate.checkIntervalMinutes) ||
      nextNodeUpdate.checkIntervalMinutes < 5 ||
      nextNodeUpdate.checkIntervalMinutes > 1440
    ) {
      setSaveError('检查间隔须为 5 到 1440 之间的整数（分钟）。')
      return false
    }
    setSaving(true)
    setSaveError(null)
    try {
      const payload: NodeUpdateSettingsInput = {
        ...toEditableNodeUpdate(nextNodeUpdate),
        targetVersion: trimmedTarget,
        releaseSourceUrl: nextNodeUpdate.releaseSourceUrl.trim(),
        defaultWorkerImage: nextNodeUpdate.defaultWorkerImage.trim(),
      }
      const res = await api.saveSystemSettings({
        expectedVersion: settings.version,
        nodeUpdate: payload,
      })
      if (!alive.current || api.identityKey !== identity) return false
      setSettings(res.settings)
      const editable = toEditableNodeUpdate(res.settings.nodeUpdate)
      setDraft(current =>
        preserveOtherDraftFields
          ? { ...current, targetVersion: editable.targetVersion }
          : editable,
      )
      if (!preserveOtherDraftFields) setIntervalInput(String(editable.checkIntervalMinutes))
      setReleasesTargetVersion(res.settings.nodeUpdate.targetVersion)
      onSettingsChangedRef.current?.(res.settings)
      toast.success(successText)
      return true
    } catch (caught) {
      if (alive.current && api.identityKey === identity) {
        setSaveError(errorMessage(caught))
      }
      return false
    } finally {
      if (alive.current && api.identityKey === identity) setSaving(false)
    }
  }

  async function handleFormSubmit(event: FormEvent) {
    event.preventDefault()
    if (!settings) return
    let checkIntervalMinutes = draft.checkIntervalMinutes
    if (draft.autoCheck) {
      const trimmedInterval = intervalInput.trim()
      if (!/^\d+$/.test(trimmedInterval)) {
        setSaveError('检查间隔须为 5 到 1440 之间的整数（分钟）。')
        return
      }
      checkIntervalMinutes = Number(trimmedInterval)
    } else if (!Number.isInteger(checkIntervalMinutes) || checkIntervalMinutes < 5 || checkIntervalMinutes > 1440) {
      checkIntervalMinutes = settings.nodeUpdate.checkIntervalMinutes || 30
    }
    await persistSettings({ ...draft, checkIntervalMinutes }, '系统设置已保存。')
  }

  async function handleSetReleaseTarget(version: string) {
    if (!settings) return
    await persistSettings({ ...toEditableNodeUpdate(settings.nodeUpdate), targetVersion: version }, `已将目标版本设为 ${version}。`, true)
  }

  function openSyncModal() {
    if (busy) return
    setSyncVersion('')
    setSyncChannel(draft.channel)
    setSyncSourceUrl('')
    setSyncError(null)
    setSyncOpen(true)
  }

  async function handleSyncSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const trimmedVersion = syncVersion.trim()
    if (trimmedVersion && !SAFE_VERSION_RE.test(trimmedVersion)) {
      setSyncError('版本号仅允许字母、数字、点、下划线或连字符。')
      return
    }
    setSyncBusy(true)
    setSyncError(null)
    try {
      const res = await api.syncNodeRelease({
        ...(trimmedVersion ? { version: trimmedVersion } : {}),
        channel: syncChannel,
        ...(syncSourceUrl.trim() ? { sourceUrl: syncSourceUrl.trim() } : {}),
      })
      if (!alive.current || api.identityKey !== identity) return
      setReleases(current => [res.release, ...current.filter(item => item.version !== res.release.version)])
      setSyncOpen(false)
      toast.success(`已从上游同步版本 ${res.release.version}。`)
    } catch (caught) {
      if (alive.current && api.identityKey === identity) {
        setSyncError(errorMessage(caught))
      }
    } finally {
      if (alive.current && api.identityKey === identity) setSyncBusy(false)
    }
  }

  function openUploadModal() {
    if (busy) return
    setUploadVersion('')
    setUploadPlatform('linux/amd64')
    setUploadSha256('')
    setUploadFile(null)
    setUploadProgress(null)
    setUploadError(null)
    setUploadOpen(true)
  }

  async function handleUploadSubmit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const trimmedVersion = uploadVersion.trim()
    if (!trimmedVersion || !SAFE_VERSION_RE.test(trimmedVersion)) {
      setUploadError('请输入有效的版本号（仅允许字母、数字、点、下划线或连字符）。')
      return
    }
    if (!uploadFile) {
      setUploadError('请选择要上传的 Node 二进制文件。')
      return
    }
    const [os, arch] = uploadPlatform.split('/')
    if (!os || !arch) {
      setUploadError('请选择有效的目标平台。')
      return
    }
    const formData = new FormData()
    formData.append('version', trimmedVersion)
    formData.append('os', os)
    formData.append('arch', arch)
    if (uploadSha256.trim()) formData.append('sha256', uploadSha256.trim())
    formData.append('file', uploadFile)

    setUploadBusy(true)
    setUploadError(null)
    setUploadProgress({ loaded: 0, total: uploadFile.size })
    try {
      const res = await api.uploadNodeRelease(formData, {
        onProgress: (loaded, total) => {
          if (alive.current) setUploadProgress({ loaded, total: total || uploadFile.size })
        },
      })
      if (!alive.current || api.identityKey !== identity) return
      setReleases(current => [res.release, ...current.filter(item => item.version !== res.release.version)])
      setUploadOpen(false)
      setUploadProgress(null)
      toast.success(`已上传 ${res.release.version}（${uploadPlatform}）。`)
    } catch (caught) {
      if (alive.current && api.identityKey === identity) {
        setUploadError(errorMessage(caught))
      }
    } finally {
      if (alive.current && api.identityKey === identity) setUploadBusy(false)
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || busy) return
    setDeleteBusy(true)
    setDeleteError(null)
    try {
      await api.deleteNodeRelease(deleteTarget.version)
      if (!alive.current || api.identityKey !== identity) return
      setReleases(current => current.filter(item => item.version !== deleteTarget.version))
      toast.success(`已删除发布包 ${deleteTarget.version}。`)
      setDeleteTarget(null)
    } catch (caught) {
      if (alive.current && api.identityKey === identity) {
        setDeleteError(errorMessage(caught))
      }
    } finally {
      if (alive.current && api.identityKey === identity) setDeleteBusy(false)
    }
  }

  const sidebar = (mobile = false) => (
    <SectionRail
      ariaLabel="配置分类"
      mobile={mobile}
      collapsed={mobile ? false : railCollapsed}
      onToggleCollapse={mobile ? undefined : onToggleRailCollapse}
      collapseLabel={{ expand: '展开配置导航', collapse: '收起配置导航' }}
      className="library-context"
      collapsedContent={collapsedNavigation}
      onClick={event => { if (!isDirty && !busy && event.target instanceof Element && event.target.closest('[role="treeitem"]') && !event.target.closest('.is-static, .nav-tree-twistie, .nav-tree-chevron')) setDrawer(false) }}
      onKeyDown={event => { if (!isDirty && !busy && (event.key === 'Enter' || event.key === ' ') && event.target instanceof Element && event.target.closest('[role="treeitem"]') && !event.target.closest('.is-static, .nav-tree-twistie, .nav-tree-chevron')) setDrawer(false) }}
    >
      {navigation}
    </SectionRail>
  )

  const uploadPercent = uploadProgress && uploadProgress.total > 0
    ? Math.min(100, Math.round((uploadProgress.loaded / uploadProgress.total) * 100))
    : 0

  return (
    <>
      {sidebar()}
      <main className="module-main configuration-workspace-main" aria-label="系统设置">
        <header className="module-toolbar">
          <Button variant="quiet" className="icon-button module-context-toggle" aria-label="打开配置分类" onClick={() => setDrawer(true)}>
            <Menu size={18} aria-hidden="true" />
          </Button>
          <h1>系统设置</h1>
          <div className="module-toolbar-actions">
            {isDirty ? <span className="system-settings-dirty-pill">有未保存修改</span> : null}
            <Button
              variant="quiet"
              className="icon-button"
              aria-label="刷新系统设置"
              title="刷新"
              disabled={busy || loading}
              onClick={() => setRevision(value => value + 1)}
            >
              <RefreshCw size={16} className={loading ? 'account-spin' : undefined} aria-hidden="true" />
            </Button>
          </div>
        </header>

        {error ? (
          <div className="library-feedback">
            <Notice tone="error">
              {error}
              <Button size="sm" variant="quiet" onClick={() => setRevision(value => value + 1)}>重新加载</Button>
            </Notice>
          </div>
        ) : null}

        <div className="system-settings-page">
          <section className="system-settings-section" aria-label="Node 版本与更新策略">
            <div className="system-settings-section-head">
              <div>
                <h2>Node 版本与更新策略</h2>
                <p>配置全平台 Node 节点的目标版本、上游发布源与 OTA 下发策略；修改仅对站点管理员可见并受乐观锁保护。</p>
              </div>
            </div>

            {loading && !settings ? (
              <p className="rail-hint" role="status">正在加载系统设置…</p>
            ) : (
              <form className="system-settings-card" aria-label="Node 版本与更新策略表单" noValidate onSubmit={event => void handleFormSubmit(event)}>
                {saveError ? (
                  <Notice tone="error">
                    {saveError}
                    <Button size="sm" variant="quiet" onClick={() => setRevision(value => value + 1)}>拉取最新配置</Button>
                  </Notice>
                ) : null}

                <div className="system-settings-form-grid">
                  <FormField label="版本通道" htmlFor={`${formId}-channel`} hint="决定上游同步默认跟踪的发布通道。">
                    <SelectControl
                      label="版本通道"
                      value={draft.channel}
                      options={CHANNEL_OPTIONS}
                      disabled={busy || !settings}
                      onChange={channel => setDraft(current => ({ ...current, channel }))}
                    />
                  </FormField>

                  <FormField label="下发模式" htmlFor={`${formId}-rollout`} hint="手动触发仅在管理员点击更新时下发；空闲自动更新会在心跳检测节点空闲时自动排队。">
                    <SelectControl
                      label="下发模式"
                      value={draft.rolloutMode}
                      options={ROLLOUT_MODE_OPTIONS}
                      disabled={busy || !settings}
                      onChange={rolloutMode => setDraft(current => ({ ...current, rolloutMode }))}
                    />
                  </FormField>

                  <FormField
                    className="system-settings-span-full"
                    label="目标版本"
                    htmlFor={`${formId}-target-version`}
                    hint="可从下方已托管发布包中选择，或手动输入目标版本号；留空表示暂不强制统一版本。"
                  >
                    <div className="system-settings-target-row">
                      <input
                        id={`${formId}-target-version`}
                        className="mono"
                        type="text"
                        placeholder="例如 dev-21-2b4851b 或 v1.4.0"
                        value={draft.targetVersion}
                        disabled={busy || !settings}
                        onChange={event => setDraft(current => ({ ...current, targetVersion: event.target.value }))}
                      />
                      <SelectControl
                        label="从已托管版本选择"
                        value={selectedPresetTarget}
                        options={releaseTargetOptions}
                        disabled={busy || !settings || releases.length === 0}
                        onChange={next => {
                          if (next !== CUSTOM_TARGET_VALUE) {
                            setDraft(current => ({ ...current, targetVersion: next }))
                          }
                        }}
                      />
                    </div>
                  </FormField>

                  <FormField
                    className="system-settings-span-full"
                    label="上游发布源 URL"
                    htmlFor={`${formId}-release-source`}
                    hint="支持 GitHub Releases API 或自定义镜像源地址，供 Controller 拉取 SHA256SUMS 与多平台二进制。"
                  >
                    <input
                      id={`${formId}-release-source`}
                      className="mono"
                      type="text"
                      placeholder="https://api.github.com/repos/yttydcs/ai-builder-node/releases"
                      value={draft.releaseSourceUrl}
                      disabled={busy || !settings}
                      onChange={event => setDraft(current => ({ ...current, releaseSourceUrl: event.target.value }))}
                    />
                  </FormField>

                  <FormField
                    className="system-settings-span-full"
                    label="集群默认 Worker 镜像"
                    htmlFor={`${formId}-worker-image`}
                    hint="新建 K8s 弹性计划或常用节点时默认使用的容器镜像，留空则沿用节点内置默认镜像。"
                  >
                    <input
                      id={`${formId}-worker-image`}
                      className="mono"
                      type="text"
                      placeholder="例如 ghcr.io/org/ai-builder-node:latest"
                      value={draft.defaultWorkerImage}
                      disabled={busy || !settings}
                      onChange={event => setDraft(current => ({ ...current, defaultWorkerImage: event.target.value }))}
                    />
                  </FormField>

                  <div className="system-settings-switch-card system-settings-span-full">
                    <div className="system-settings-switch-copy">
                      <strong>空闲保护（requireIdle）</strong>
                      <span>开启后，若节点存在活跃会话，将等待当前回合结束后再执行自更新与重启，避免打断运行中的任务。</span>
                    </div>
                    <SwitchControl
                      aria-label="空闲保护"
                      checked={draft.requireIdle}
                      disabled={busy || !settings}
                      onChange={event => setDraft(current => ({ ...current, requireIdle: event.target.checked }))}
                    />
                  </div>

                  <div className="system-settings-autocheck-card system-settings-span-full">
                    <div className="system-settings-switch-row">
                      <div className="system-settings-switch-copy">
                        <strong>定时自动检查上游更新</strong>
                        <span>开启后由 Controller 按间隔检查上游发布源，发现新版本时自动拉取并缓存到本地。</span>
                      </div>
                      <SwitchControl
                        aria-label="定时自动检查上游更新"
                        checked={draft.autoCheck}
                        disabled={busy || !settings}
                        onChange={event => {
                          const enabled = event.target.checked
                          setDraft(current => ({ ...current, autoCheck: enabled }))
                          if (enabled && (!intervalInput.trim() || !/^\d+$/.test(intervalInput.trim()))) {
                            setIntervalInput(String(draft.checkIntervalMinutes || 30))
                          }
                        }}
                      />
                    </div>

                    {draft.autoCheck ? (
                      <div className="system-settings-autocheck-options">
                        <FormField
                          className="system-settings-interval-field"
                          label="检查间隔（分钟）"
                          htmlFor={`${formId}-check-interval`}
                          hint="支持 5 到 1440 分钟，默认 30 分钟。"
                        >
                          <input
                            id={`${formId}-check-interval`}
                            className="mono"
                            type="number"
                            min={5}
                            max={1440}
                            step={1}
                            value={intervalInput}
                            disabled={busy || !settings}
                            onChange={event => {
                              const raw = event.target.value
                              setIntervalInput(raw)
                              const parsed = Number(raw)
                              if (raw.trim() !== '' && Number.isInteger(parsed)) {
                                setDraft(current => ({ ...current, checkIntervalMinutes: parsed }))
                              }
                            }}
                          />
                        </FormField>

                        <div className="system-settings-switch-row system-settings-sub-switch">
                          <div className="system-settings-switch-copy">
                            <strong>同步新版本后自动设为目标版本</strong>
                            <span>配合「空闲自动更新」可实现新版本自动入库并全网升级。</span>
                          </div>
                          <SwitchControl
                            aria-label="同步新版本后自动设为目标版本"
                            checked={draft.autoSetTarget}
                            disabled={busy || !settings}
                            onChange={event => setDraft(current => ({ ...current, autoSetTarget: event.target.checked }))}
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>

                {settings?.nodeUpdate.lastCheckError ? (
                  <div className="system-settings-check-warning" role="status">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>上次自动检查异常：{settings.nodeUpdate.lastCheckError}</span>
                  </div>
                ) : null}

                <div className="system-settings-form-footer">
                  <div className="system-settings-meta">
                    {settings ? <span className="mono">配置版本 v{settings.version}</span> : null}
                    {settings?.updatedAt ? <span>最近更新：{time(settings.updatedAt)}</span> : null}
                    {settings?.nodeUpdate.lastCheckedAt ? <span>上次检查：{time(settings.nodeUpdate.lastCheckedAt)}</span> : null}
                    {settings?.nodeUpdate.latestAvailableVersion ? (
                      <span>
                        上游最新：<code className="mono">{settings.nodeUpdate.latestAvailableVersion}</code>
                      </span>
                    ) : null}
                    {isDirty ? <span className="system-settings-dirty-pill">有未保存修改</span> : null}
                  </div>
                  <div className="system-settings-footer-actions">
                    {isDirty ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="quiet"
                        disabled={busy || !settings}
                        onClick={() => {
                          if (settings) {
                            const editable = toEditableNodeUpdate(settings.nodeUpdate)
                            setDraft(editable)
                            setIntervalInput(String(editable.checkIntervalMinutes))
                          }
                          setSaveError(null)
                        }}
                      >
                        <RotateCcw size={14} aria-hidden="true" />重置修改
                      </Button>
                    ) : null}
                    <Button type="submit" size="sm" variant="primary" disabled={busy || !settings || !isDirty}>
                      <Save size={14} aria-hidden="true" />{saving ? '保存中…' : '保存设置'}
                    </Button>
                  </div>
                </div>
              </form>
            )}
          </section>

          <section className="system-settings-section" aria-label="托管发布包管理">
            <div className="system-settings-section-head">
              <div>
                <h2>托管发布包管理</h2>
                <p>Controller 本地缓存的多平台 Node 二进制包（校验 SHA-256），供宿主机节点流式拉取升级。</p>
              </div>
              <div className="system-settings-head-actions">
                <Button size="sm" variant="default" disabled={busy} onClick={openSyncModal}>
                  <CloudDownload size={14} aria-hidden="true" />从上游同步版本
                </Button>
                <Button size="sm" variant="primary" disabled={busy} onClick={openUploadModal}>
                  <Upload size={14} aria-hidden="true" />上传二进制包
                </Button>
              </div>
            </div>

            {loading && releases.length === 0 && !settings ? (
              <p className="rail-hint" role="status">正在加载托管发布包…</p>
            ) : releases.length > 0 ? (
              <div className="system-releases-list">
                {releases.map(release => {
                  const isTarget = Boolean(persistedTargetVersion && release.version === persistedTargetVersion)
                  const platforms = orderedPlatforms(release.artifacts)
                  return (
                    <article
                      key={release.version}
                      className={`system-release-card${isTarget ? ' is-target' : ''}`}
                    >
                      <div className="system-release-head">
                        <div className="system-release-identity">
                          <div className="system-release-title-row">
                            <span className="system-release-version mono">{release.version}</span>
                            {isTarget ? (
                              <span className="system-release-badge system-release-badge-target">
                                <Check size={11} aria-hidden="true" />当前目标版本
                              </span>
                            ) : null}
                            {release.channel ? <span className="system-release-badge">{release.channel}</span> : null}
                            {release.commit ? <span className="system-release-badge mono">{release.commit.slice(0, 7)}</span> : null}
                          </div>
                          <div className="system-release-sub">
                            {release.builtAt ? <span>构建：{time(release.builtAt)}</span> : null}
                            {release.source ? <span>来源：{release.source}</span> : null}
                            <span>共 {platforms.length} 个平台构件</span>
                          </div>
                        </div>
                        <div className="system-release-actions">
                          <Button
                            size="sm"
                            variant={isTarget ? 'quiet' : 'default'}
                            disabled={busy || !settings || isTarget}
                            onClick={() => void handleSetReleaseTarget(release.version)}
                          >
                            {isTarget ? '已是目标版本' : '设为目标版本'}
                          </Button>
                          <Tooltip content={isTarget ? '当前目标版本不可删除，请先切换目标版本' : `删除发布包 ${release.version}`}>
                            <Button
                              size="sm"
                              variant="quiet"
                              className="icon-button"
                              aria-label={`删除发布包 ${release.version}`}
                              disabled={busy || isTarget}
                              onClick={() => {
                                setDeleteError(null)
                                setDeleteTarget(release)
                              }}
                            >
                              <Trash2 size={15} aria-hidden="true" />
                            </Button>
                          </Tooltip>
                        </div>
                      </div>

                      <div className="system-release-artifacts">
                        {platforms.length > 0 ? platforms.map(platform => {
                          const artifact = release.artifacts[platform]
                          return (
                            <Tooltip key={platform} content={`${artifact.filename} · SHA-256: ${artifact.sha256}`}>
                              <span className="system-artifact-pill">
                                <span className="system-artifact-platform mono">{platform}</span>
                                <span className="system-artifact-meta">{formatBytes(artifact.size)}</span>
                                <code className="system-artifact-sha mono">{shortSha(artifact.sha256)}</code>
                              </span>
                            </Tooltip>
                          )
                        }) : (
                          <span className="muted-note">暂无平台二进制构件</span>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="system-releases-empty">
                <Package size={24} aria-hidden="true" />
                <p>当前尚未缓存任何 Node 发布包。可点击「从上游同步版本」自动拉取多平台二进制，或通过「上传二进制包」手工托管离线构建产物。</p>
                <div className="system-settings-head-actions">
                  <Button size="sm" variant="default" disabled={busy} onClick={openSyncModal}>
                    <CloudDownload size={14} aria-hidden="true" />从上游同步版本
                  </Button>
                  <Button size="sm" variant="primary" disabled={busy} onClick={openUploadModal}>
                    <Upload size={14} aria-hidden="true" />上传二进制包
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>

        {drawer && active ? (
          <Modal title="配置分类" className="workspace-drawer" dismissOnBackdrop close={() => setDrawer(false)}>
            {sidebar(true)}
          </Modal>
        ) : null}

        {syncOpen ? (
          <Modal
            title="从上游同步版本"
            className="system-settings-modal"
            preventClose={syncBusy}
            close={() => { if (!syncBusy) setSyncOpen(false) }}
          >
            <form className="system-settings-modal-form" onSubmit={event => void handleSyncSubmit(event)}>
              {syncError ? <Notice tone="error">{syncError}</Notice> : null}
              <FormField label="版本号（可选）" htmlFor={`${formId}-sync-version`} hint="留空则按所选通道拉取上游最新发布版本。">
                <input
                  id={`${formId}-sync-version`}
                  className="mono"
                  type="text"
                  placeholder="留空拉取最新，例如 dev-21-2b4851b"
                  value={syncVersion}
                  disabled={syncBusy}
                  onChange={event => setSyncVersion(event.target.value)}
                />
              </FormField>
              <FormField label="同步通道" htmlFor={`${formId}-sync-channel`}>
                <SelectControl
                  label="同步通道"
                  value={syncChannel}
                  options={CHANNEL_OPTIONS}
                  disabled={syncBusy}
                  onChange={setSyncChannel}
                />
              </FormField>
              <FormField label="覆盖发布源 URL（可选）" htmlFor={`${formId}-sync-source`} hint="留空则使用当前系统设置中保存的上游发布源地址。">
                <input
                  id={`${formId}-sync-source`}
                  className="mono"
                  type="text"
                  placeholder={draft.releaseSourceUrl || 'https://api.github.com/repos/yttydcs/ai-builder-node/releases'}
                  value={syncSourceUrl}
                  disabled={syncBusy}
                  onChange={event => setSyncSourceUrl(event.target.value)}
                />
              </FormField>
              <div className="dialog-actions">
                <Button type="button" variant="quiet" disabled={syncBusy} onClick={() => setSyncOpen(false)}>取消</Button>
                <Button type="submit" variant="primary" disabled={syncBusy}>
                  <CloudDownload size={14} aria-hidden="true" />{syncBusy ? '同步中…' : '开始同步'}
                </Button>
              </div>
            </form>
          </Modal>
        ) : null}

        {uploadOpen ? (
          <Modal
            title="上传 Node 二进制包"
            className="system-settings-modal"
            preventClose={uploadBusy}
            close={() => { if (!uploadBusy) setUploadOpen(false) }}
          >
            <form className="system-settings-modal-form" onSubmit={event => void handleUploadSubmit(event)}>
              {uploadError ? <Notice tone="error">{uploadError}</Notice> : null}
              <FormField label="版本号" required htmlFor={`${formId}-upload-version`} hint="仅允许字母、数字、点、下划线或连字符，例如 v1.4.0 或 dev-22-abc1234。">
                <input
                  id={`${formId}-upload-version`}
                  className="mono"
                  type="text"
                  placeholder="例如 dev-22-abc1234"
                  value={uploadVersion}
                  disabled={uploadBusy}
                  onChange={event => setUploadVersion(event.target.value)}
                />
              </FormField>
              <FormField label="目标平台" required htmlFor={`${formId}-upload-platform`}>
                <SelectControl
                  label="目标平台"
                  value={uploadPlatform}
                  options={PLATFORM_OPTIONS}
                  disabled={uploadBusy}
                  onChange={setUploadPlatform}
                />
              </FormField>
              <FormField label="SHA-256 校验值（可选）" htmlFor={`${formId}-upload-sha`} hint="留空时由 Controller 服务端自动计算并写入 manifest.json。">
                <input
                  id={`${formId}-upload-sha`}
                  className="mono"
                  type="text"
                  placeholder="64 位十六进制 SHA-256，可留空自动计算"
                  value={uploadSha256}
                  disabled={uploadBusy}
                  onChange={event => setUploadSha256(event.target.value)}
                />
              </FormField>
              <FormField label="二进制文件" required htmlFor={`${formId}-upload-file`} hint="单文件最大 128 MiB。">
                <div className="system-upload-file-box">
                  <input
                    id={`${formId}-upload-file`}
                    type="file"
                    disabled={uploadBusy}
                    onChange={event => setUploadFile(event.target.files?.[0] ?? null)}
                  />
                  {uploadFile ? (
                    <span className="system-upload-file-meta mono">
                      已选择：{uploadFile.name}（{formatBytes(uploadFile.size)}）
                    </span>
                  ) : null}
                </div>
              </FormField>

              {uploadBusy && uploadProgress ? (
                <div className="system-upload-progress" role="status">
                  <div className="system-upload-progress-head">
                    <span>正在上传并校验…</span>
                    <span className="mono">{uploadPercent}%</span>
                  </div>
                  <div
                    className="system-upload-progress-track"
                    role="progressbar"
                    aria-valuenow={uploadPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div className="system-upload-progress-fill" style={{ width: `${uploadPercent}%` }} />
                  </div>
                </div>
              ) : null}

              <div className="dialog-actions">
                <Button type="button" variant="quiet" disabled={uploadBusy} onClick={() => setUploadOpen(false)}>取消</Button>
                <Button type="submit" variant="primary" disabled={uploadBusy}>
                  <Upload size={14} aria-hidden="true" />{uploadBusy ? '上传中…' : '确认上传'}
                </Button>
              </div>
            </form>
          </Modal>
        ) : null}

        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title={deleteTarget ? `删除发布包 ${deleteTarget.version}？` : '删除发布包？'}
          description="将从 Controller 磁盘删除该版本缓存的所有平台二进制构件，节点将无法再下载该版本。"
          confirmLabel="确认删除"
          variant="danger"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => { if (!deleteBusy) { setDeleteTarget(null); setDeleteError(null) } }}
          onConfirm={() => void handleConfirmDelete()}
        />
      </main>
    </>
  )
}
