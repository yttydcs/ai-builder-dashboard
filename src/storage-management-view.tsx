import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderOpen,
  FolderSymlink,
  FolderTree,
  Globe,
  HardDrive,
  Layers,
  Lock,
  Menu,
  Pencil,
  PlugZap,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react'
import { storageMirrorUrl, storageWebdavUrl } from './api'
import type { PlatformApi } from './api'
import { SwitchControl } from './form-controls'
import type {
  MirrorPublication,
  StorageDevice,
  StorageDriverDescriptor,
  StorageImplementation,
  StorageOverview,
  StoragePolicy,
  StorageScope,
  StorageVolume,
} from './storage-contract'
import {
  AGGREGATION_META,
  DEVICE_STATUS_LABELS,
  DIR_MODE_META,
  VOLUME_KIND_LABELS,
  copyTextToClipboard,
  driverVisualMeta,
  formatBytes,
  resolveQuotaSummary,
  summarizeDeviceLocation,
} from './storage-helpers'
import type { StorageManagementTab } from './storage-helpers'
import {
  DriverIcon,
  StorageDeviceModal,
  StorageImplementationModal,
  StorageMirrorModal,
  StoragePolicyModal,
  StorageVolumeModal,
} from './storage-modals'
import { useToast } from './toast'
import type { Machine } from './types'
import { Button, ConfirmDialog, Notice, Tooltip } from './ui'
import { errorMessage } from './use-platform'
import './storage-workbench.css'

export type StorageManagementViewProps = {
  api: PlatformApi
  active: boolean
  overview: StorageOverview | null
  loading: boolean
  error: string | null
  machines: readonly Machine[]
  currentUserId?: string
  initialTab?: StorageManagementTab
  onRefreshOverview: () => void
  onOpenVolume: (volumeId: string) => void
  onOpenDrawer?: () => void
}

type DeleteTarget =
  | { kind: 'device'; item: StorageDevice }
  | { kind: 'policy'; item: StoragePolicy }
  | { kind: 'implementation'; item: StorageImplementation }
  | { kind: 'volume'; item: StorageVolume }
  | { kind: 'mirror'; item: MirrorPublication }

export function StorageManagementView({
  api,
  active,
  overview,
  loading,
  error,
  machines,
  currentUserId,
  initialTab = 'devices',
  onRefreshOverview,
  onOpenVolume,
  onOpenDrawer,
}: StorageManagementViewProps) {
  const toast = useToast()
  const isSiteAdmin = Boolean(overview?.isSiteAdmin)
  const [scope, setScope] = useState<StorageScope>('personal')
  const [tab, setTab] = useState<StorageManagementTab>(initialTab)
  const [drivers, setDrivers] = useState<StorageDriverDescriptor[]>([])
  const [testingDeviceId, setTestingDeviceId] = useState<string | null>(null)
  const [syncingPolicyId, setSyncingPolicyId] = useState<string | null>(null)
  const [togglingMirrorId, setTogglingMirrorId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Modals
  const [deviceModal, setDeviceModal] = useState<{ open: boolean; device?: StorageDevice; initialDriverId?: string }>({ open: false })
  const [policyModal, setPolicyModal] = useState<{ open: boolean; policy?: StoragePolicy }>({ open: false })
  const [implModal, setImplModal] = useState<{ open: boolean; implementation?: StorageImplementation }>({ open: false })
  const [volumeModal, setVolumeModal] = useState<{ open: boolean; volume?: StorageVolume }>({ open: false })
  const [mirrorModal, setMirrorModal] = useState<{ open: boolean; mirror?: MirrorPublication }>({ open: false })
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  useEffect(() => {
    if (!isSiteAdmin && scope === 'global') setScope('personal')
  }, [isSiteAdmin, scope])

  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])

  useEffect(() => {
    if (!active || api.hasLegacyCredential) return
    const controller = new AbortController()
    void api
      .storageDrivers(controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setDrivers(list)
      })
      .catch(() => {
        // Modals have built-in fallback descriptors when drivers endpoint is unavailable.
      })
    return () => controller.abort()
  }, [api, active])

  const allDevices = useMemo(() => overview?.devices ?? [], [overview])
  const allPolicies = useMemo(() => overview?.policies ?? [], [overview])
  const allImpls = useMemo(() => overview?.implementations ?? [], [overview])
  const allVolumes = useMemo(() => overview?.volumes ?? [], [overview])
  const allMirrors = useMemo(() => overview?.mirrors ?? [], [overview])

  const machineNameById = useMemo(() => new Map(machines.map((m) => [m.id, m.name])), [machines])
  const deviceById = useMemo(() => new Map(allDevices.map((d) => [d.id, d])), [allDevices])
  const policyById = useMemo(() => new Map(allPolicies.map((p) => [p.id, p])), [allPolicies])
  const implById = useMemo(() => new Map(allImpls.map((i) => [i.id, i])), [allImpls])
  const volumeById = useMemo(() => new Map(allVolumes.map((v) => [v.id, v])), [allVolumes])

  const scopedDevices = useMemo(() => allDevices.filter((d) => d.scope === scope), [allDevices, scope])
  const scopedPolicies = useMemo(() => allPolicies.filter((p) => p.scope === scope), [allPolicies, scope])
  const scopedImpls = useMemo(() => allImpls.filter((i) => i.scope === scope), [allImpls, scope])
  const scopedVolumes = useMemo(() => {
    if (scope === 'global') {
      return allVolumes.filter((v) => v.kind === 'global_root' || v.kind === 'project_shared' || v.scope === 'global')
    }
    return allVolumes.filter((v) => v.kind === 'personal_volume' || v.kind === 'allocated_home')
  }, [allVolumes, scope])
  const scopedMirrors = useMemo(() => allMirrors.filter((m) => m.scope === scope), [allMirrors, scope])
  const globalRootVolume = useMemo(() => allVolumes.find((v) => v.kind === 'global_root'), [allVolumes])

  async function copyValue(key: string, text: string, label: string) {
    const ok = await copyTextToClipboard(text)
    if (!alive.current) return
    if (ok) {
      setCopiedId(key)
      toast.success(`已复制${label}。`)
      window.setTimeout(() => {
        if (alive.current) setCopiedId((curr) => (curr === key ? null : curr))
      }, 1800)
    } else {
      toast.error('剪贴板不可用，请手动复制。')
    }
  }

  async function handleTestDevice(device: StorageDevice) {
    if (testingDeviceId) return
    setTestingDeviceId(device.id)
    try {
      const tested = await api.testStorageDevice(device.id)
      if (!alive.current) return
      if (tested.status === 'online') {
        const capHint = tested.quota?.totalBytes ? `，可用 ${formatBytes(tested.quota.freeBytes)} / 共 ${formatBytes(tested.quota.totalBytes)}` : ''
        toast.success(`「${tested.name}」连接正常${capHint}。`)
      } else {
        toast.warning(`「${tested.name}」状态：${DEVICE_STATUS_LABELS[tested.status]}${tested.statusMessage ? ` · ${tested.statusMessage}` : ''}`)
      }
      onRefreshOverview()
    } catch (caught) {
      if (alive.current) toast.error(errorMessage(caught))
    } finally {
      if (alive.current) setTestingDeviceId(null)
    }
  }

  async function handleSyncPolicy(policy: StoragePolicy) {
    if (syncingPolicyId) return
    setSyncingPolicyId(policy.id)
    try {
      await api.syncStoragePolicy(policy.id)
      if (!alive.current) return
      toast.success(`已触发策略「${policy.name}」副本巡检与后台同步。`)
      onRefreshOverview()
    } catch (caught) {
      if (alive.current) toast.error(errorMessage(caught))
    } finally {
      if (alive.current) setSyncingPolicyId(null)
    }
  }

  async function handleToggleMirror(mirror: MirrorPublication, enabled: boolean) {
    if (togglingMirrorId) return
    setTogglingMirrorId(mirror.id)
    try {
      await api.updateStorageMirror(mirror.id, { enabled })
      if (!alive.current) return
      toast.success(enabled ? `已启用镜像站「${mirror.title}」。` : `已暂停镜像站「${mirror.title}」。`)
      onRefreshOverview()
    } catch (caught) {
      if (alive.current) toast.error(errorMessage(caught))
    } finally {
      if (alive.current) setTogglingMirrorId(null)
    }
  }

  async function handleExecuteDelete() {
    if (!deleteTarget || deleteBusy) return
    setDeleteBusy(true)
    setDeleteError(null)
    try {
      if (deleteTarget.kind === 'device') {
        await api.deleteStorageDevice(deleteTarget.item.id)
        toast.success(`已移除存储设备「${deleteTarget.item.name}」。`)
      } else if (deleteTarget.kind === 'policy') {
        await api.deleteStoragePolicy(deleteTarget.item.id)
        toast.success(`已删除存储策略「${deleteTarget.item.name}」。`)
      } else if (deleteTarget.kind === 'implementation') {
        await api.deleteStorageImplementation(deleteTarget.item.id)
        toast.success(`已删除目录实现「${deleteTarget.item.name}」。`)
      } else if (deleteTarget.kind === 'volume') {
        await api.deleteStorageVolume(deleteTarget.item.id)
        toast.success(`已删除存储卷「${deleteTarget.item.name}」。`)
      } else {
        await api.deleteStorageMirror(deleteTarget.item.id)
        toast.success(`已删除镜像站「${deleteTarget.item.title}」。`)
      }
      if (!alive.current) return
      setDeleteTarget(null)
      onRefreshOverview()
    } catch (caught) {
      if (alive.current) setDeleteError(errorMessage(caught))
    } finally {
      if (alive.current) setDeleteBusy(false)
    }
  }

  function renderPrimaryCta() {
    if (tab === 'devices') {
      return (
        <Button size="sm" variant="primary" onClick={() => setDeviceModal({ open: true })}>
          <Plus size={14} aria-hidden="true" />添加存储设备
        </Button>
      )
    }
    if (tab === 'policies') {
      return (
        <Button size="sm" variant="primary" onClick={() => setPolicyModal({ open: true })}>
          <Plus size={14} aria-hidden="true" />新建存储策略
        </Button>
      )
    }
    if (tab === 'volumes') {
      return (
        <Button size="sm" variant="primary" onClick={() => setVolumeModal({ open: true })}>
          <Plus size={14} aria-hidden="true" />{scope === 'personal' ? '新建私人存储卷' : '新建全局存储卷'}
        </Button>
      )
    }
    return (
      <Button size="sm" variant="primary" disabled={!allVolumes.length} onClick={() => setMirrorModal({ open: true })}>
        <Plus size={14} aria-hidden="true" />发布镜像目录
      </Button>
    )
  }

  const quickstartDrivers = [
    { id: 'node_storage', label: 'Node 节点存储', desc: '复用个人电脑或服务器本地硬盘' },
    { id: 'google_drive', label: 'Google Drive (30TB)', desc: '独立目录隔离，OAuth 长期授权' },
    { id: 's3', label: 'MinIO / S3 对象存储', desc: '内网 MinIO、R2、OSS、S3' },
    { id: 'webdav', label: 'WebDAV / Alist 网盘', desc: 'NAS、Alist、OpenList、Nextcloud' },
  ]

  const tabs: { id: StorageManagementTab; label: string; count: number; shortDesc: string }[] = [
    { id: 'devices', label: '存储设备', count: scopedDevices.length, shortDesc: '接入硬盘与云网盘' },
    { id: 'policies', label: '存储与备份策略', count: scopedPolicies.length, shortDesc: '扩容汇聚与多副本' },
    { id: 'volumes', label: '空间卷与目录', count: scopedVolumes.length, shortDesc: '虚拟/原生盘与挂载' },
    { id: 'mirrors', label: '镜像下载站', count: scopedMirrors.length, shortDesc: 'HTTP 公开/受控分发' },
  ]

  return (
    <div className="storage-mgmt">
      {/* Centered Full-Bleed Header */}
      <header className="storage-mgmt-header">
        <div className="storage-mgmt-header-left">
          {onOpenDrawer ? (
            <Button
              variant="quiet"
              className="icon-button module-context-toggle"
              aria-label="打开信息导航"
              onClick={onOpenDrawer}
            >
              <Menu size={18} aria-hidden="true" />
            </Button>
          ) : null}
          <h1>存储与镜像管理</h1>
        </div>
        <div className="storage-mgmt-header-actions">
          <Tooltip content="刷新存储设备与同步状态">
            <Button
              size="sm"
              variant="quiet"
              className="icon-button"
              aria-label="刷新存储概览"
              disabled={loading}
              onClick={onRefreshOverview}
            >
              <RefreshCw size={15} className={loading ? 'storage-spin' : undefined} aria-hidden="true" />
            </Button>
          </Tooltip>
          {renderPrimaryCta()}
        </div>
      </header>

      {/* Site Admin Scope Switcher */}
      {isSiteAdmin ? (
        <div className="storage-mgmt-scope-bar">
          <div className="storage-scope-switch" role="group" aria-label="存储管理视角">
            <button
              type="button"
              aria-pressed={scope === 'personal'}
              onClick={() => setScope('personal')}
            >
              <UserRound size={14} aria-hidden="true" />我的私人存储
            </button>
            <button
              type="button"
              aria-pressed={scope === 'global'}
              onClick={() => setScope('global')}
            >
              <Shield size={14} aria-hidden="true" />全局存储管理 · 网站管理员
            </button>
          </div>
          <p className="storage-scope-caption">
            {scope === 'personal'
              ? '使用你自己的 Node 节点或个人网盘创建仅自己可见的私有空间。'
              : '管理全站共享存储池、Google 30TB / MinIO 备份策略，并为每位注册用户自动分配个人空间。'}
          </p>
        </div>
      ) : null}

      {/* Centered Tabs Bar */}
      <div className="storage-mgmt-tabs" role="tablist" aria-label="存储架构分层">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            <span>{item.label}</span>
            <span className="storage-tab-count">{item.count}</span>
          </button>
        ))}
      </div>

      {/* Scrollable Centered Body */}
      <div className="storage-mgmt-scroll">
        <div className="storage-mgmt-inner">
          {error ? (
            <Notice tone="error">
              <span>{error}</span>
              <Button size="sm" variant="quiet" onClick={onRefreshOverview}>重新加载</Button>
            </Notice>
          ) : null}

          {/* Visual 4-Layer Architecture Flow Strip */}
          <nav className="storage-arch-flow" aria-label="四层存储架构导览">
            {tabs.map((step, index) => (
              <button
                key={step.id}
                type="button"
                className={`storage-arch-step${tab === step.id ? ' is-active' : ''}`}
                onClick={() => setTab(step.id)}
              >
                <span className="storage-arch-num">{index + 1}</span>
                <span className="storage-arch-copy">
                  <strong>{step.label}</strong>
                  <span>{step.shortDesc}</span>
                </span>
              </button>
            ))}
          </nav>

          {/* TAB 1: DEVICES */}
          {tab === 'devices' ? (
            <section className="storage-section" aria-label="存储设备列表">
              <div className="storage-section-head">
                <div>
                  <h2>{scope === 'global' ? '全局存储设备池' : '我的私人存储设备'}</h2>
                  <p>接入本地 Node 硬盘、Google Drive 30TB 网盘、MinIO / S3 对象存储或 WebDAV 服务。</p>
                </div>
              </div>

              {scopedDevices.length === 0 ? (
                <div className="storage-card">
                  <div className="storage-card-title">
                    <h3>尚未接入{scope === 'global' ? '全局' : '私人'}存储设备</h3>
                    <p className="storage-card-desc">选择一种常用的存储后端开始，几步即可完成接入并用于网盘扩容或自动备份。</p>
                  </div>
                  <div className="storage-quickstart-grid">
                    {quickstartDrivers.map((qd) => {
                      const meta = driverVisualMeta(qd.id)
                      return (
                        <button
                          key={qd.id}
                          type="button"
                          className="storage-quickstart-btn"
                          onClick={() => setDeviceModal({ open: true, initialDriverId: qd.id })}
                        >
                          <span className={`storage-card-icon accent-${meta.accent}`}>
                            <DriverIcon driver={qd.id} size={17} />
                          </span>
                          <span>
                            <strong>{qd.label}</strong>
                            <span>{qd.desc}</span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div className="storage-card-grid">
                  {scopedDevices.map((dev) => {
                    const meta = driverVisualMeta(dev.driver)
                    const quota = resolveQuotaSummary(dev.quota)
                    const location = summarizeDeviceLocation(dev, machineNameById)
                    const statusTone = dev.status === 'online' ? 'is-online' : dev.status === 'error' ? 'is-error' : ''
                    const testing = testingDeviceId === dev.id
                    return (
                      <article key={dev.id} className="storage-card">
                        <div className="storage-card-head">
                          <div className="storage-card-identity">
                            <span className={`storage-card-icon accent-${meta.accent}`}>
                              <DriverIcon driver={dev.driver} size={18} />
                            </span>
                            <div className="storage-card-title">
                              <h3>{dev.name}</h3>
                              <p className="storage-card-subtitle">{meta.shortName} · {location}</p>
                            </div>
                          </div>
                          <Tooltip content={dev.statusMessage || `当前状态：${DEVICE_STATUS_LABELS[dev.status]}`}>
                            <span className={`storage-pill ${statusTone}`}>
                              <span className="storage-pill-dot" aria-hidden="true" />
                              {DEVICE_STATUS_LABELS[dev.status]}
                            </span>
                          </Tooltip>
                        </div>

                        {dev.description ? <p className="storage-card-desc">{dev.description}</p> : null}

                        {quota ? (
                          <div className="storage-capacity">
                            <div className="storage-capacity-meta">
                              <span>已用 <strong>{formatBytes(quota.used)}</strong> / {formatBytes(quota.total)}</span>
                              <span>剩余 {formatBytes(quota.free)}</span>
                            </div>
                            <div className="storage-capacity-track" role="progressbar" aria-valuenow={quota.percent} aria-valuemin={0} aria-valuemax={100}>
                              <div
                                className={`storage-capacity-fill${quota.tone === 'warning' ? ' is-warning' : quota.tone === 'danger' ? ' is-danger' : ''}`}
                                style={{ width: `${quota.percent}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <p className="storage-card-subtitle">点击「测试连接」可实时检测连通性与可用容量。</p>
                        )}

                        <div className="storage-card-footer">
                          <div className="storage-chip-row">
                            {dev.isSystemDefault ? <span className="storage-pill is-accent">系统默认</span> : null}
                            {Object.values(dev.secretSet).some(Boolean) ? (
                              <span className="storage-pill"><ShieldCheck size={11} aria-hidden="true" />凭据已加密</span>
                            ) : null}
                          </div>
                          <div className="storage-card-actions">
                            <Button
                              size="sm"
                              variant="quiet"
                              disabled={testing}
                              onClick={() => void handleTestDevice(dev)}
                            >
                              <PlugZap size={13} className={testing ? 'storage-spin' : undefined} aria-hidden="true" />
                              {testing ? '测试中…' : '测试连接'}
                            </Button>
                            <Tooltip content="编辑设备配置">
                              <Button
                                size="sm"
                                variant="quiet"
                                className="icon-button"
                                aria-label={`编辑 ${dev.name}`}
                                onClick={() => setDeviceModal({ open: true, device: dev })}
                              >
                                <Pencil size={14} aria-hidden="true" />
                              </Button>
                            </Tooltip>
                            <Tooltip content={dev.isSystemDefault ? '系统默认存储设备不可删除' : '删除设备'}>
                              <Button
                                size="sm"
                                variant="quiet"
                                className="icon-button"
                                aria-label={`删除 ${dev.name}`}
                                disabled={Boolean(dev.isSystemDefault)}
                                onClick={() => {
                                  setDeleteError(null)
                                  setDeleteTarget({ kind: 'device', item: dev })
                                }}
                              >
                                <Trash2 size={14} aria-hidden="true" />
                              </Button>
                            </Tooltip>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>
          ) : null}

          {/* TAB 2: POLICIES */}
          {tab === 'policies' ? (
            <section className="storage-section" aria-label="存储与备份策略列表">
              <div className="storage-section-head">
                <div>
                  <h2>{scope === 'global' ? '全局存储与备份策略' : '我的存储与备份策略'}</h2>
                  <p>将多台设备合并扩容，或配置「本地盘实时落盘 + Google 30TB 后台异步备份」等高可靠规则。</p>
                </div>
              </div>

              {scopedPolicies.length === 0 ? (
                <div className="storage-card">
                  <div className="storage-card-title">
                    <h3>暂无存储策略</h3>
                    <p className="storage-card-desc">
                      {scopedDevices.length === 0
                        ? '请先在「存储设备」页添加至少一台设备，再创建存储与备份策略。'
                        : '创建一条存储策略来决定文件写入哪台设备以及需要保留几份副本。'}
                    </p>
                  </div>
                  <div className="storage-chip-row">
                    {scopedDevices.length === 0 ? (
                      <Button size="sm" variant="primary" onClick={() => setTab('devices')}>前往添加存储设备</Button>
                    ) : (
                      <Button size="sm" variant="primary" onClick={() => setPolicyModal({ open: true })}>
                        <Plus size={14} aria-hidden="true" />新建存储策略
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="storage-card-grid">
                  {scopedPolicies.map((policy) => {
                    const agg = AGGREGATION_META[policy.aggregation]
                    const health = policy.health
                    const syncing = syncingPolicyId === policy.id
                    const hasFailed = Boolean(health && health.failedReplicas > 0)
                    const hasPending = Boolean(health && health.pendingReplicas > 0)
                    return (
                      <article key={policy.id} className="storage-card">
                        <div className="storage-card-head">
                          <div className="storage-card-identity">
                            <span className="storage-card-icon">
                              <Layers size={18} aria-hidden="true" />
                            </span>
                            <div className="storage-card-title">
                              <h3>{policy.name}</h3>
                              <p className="storage-card-subtitle">{agg.label} · 最少保留 {policy.minTotalReplicas} 份副本</p>
                            </div>
                          </div>
                          {policy.isSystemDefault ? <span className="storage-pill is-accent">系统默认</span> : null}
                        </div>

                        {policy.description ? <p className="storage-card-desc">{policy.description}</p> : null}

                        <div className="storage-chip-row" aria-label="候选设备池">
                          {policy.deviceIds.map((devId) => {
                            const dev = deviceById.get(devId)
                            const devOnline = dev?.status === 'online'
                            return (
                              <span key={devId} className={`storage-pill${devOnline ? ' is-online' : ''}`}>
                                <span className="storage-pill-dot" aria-hidden="true" />
                                {dev?.name ?? '未知设备'}
                              </span>
                            )
                          })}
                        </div>

                        {policy.rules.length > 0 ? (
                          <div className="storage-rule-summary-list">
                            {policy.rules.map((rule) => {
                              const names = rule.deviceIds.map((id) => deviceById.get(id)?.name ?? '未知设备').join('、')
                              return (
                                <div key={rule.id} className="storage-rule-summary-item">
                                  <div>
                                    <strong>{rule.name}</strong>
                                    <span> · {names} 中至少 {rule.minReplicas} 份</span>
                                  </div>
                                  <span className={`storage-pill${rule.writeMode === 'sync' ? ' is-accent' : ''}`}>
                                    {rule.writeMode === 'sync' ? '实时同步' : '后台异步'}
                                  </span>
                                </div>
                              )
                            })}
                          </div>
                        ) : null}

                        <div className="storage-card-footer">
                          {health ? (
                            <span className={`storage-pill ${hasFailed ? 'is-error' : hasPending ? 'is-syncing' : 'is-healthy'}`}>
                              {hasFailed ? (
                                <>
                                  <AlertCircle size={12} aria-hidden="true" />
                                  {health.failedReplicas} 个副本异常
                                </>
                              ) : hasPending ? (
                                <>
                                  <span className="storage-pill-dot storage-pulse-dot" aria-hidden="true" />
                                  {health.pendingReplicas} 个副本同步中
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 size={12} aria-hidden="true" />
                                  全部就绪 ({health.onlineDevices}/{health.totalDevices} 在线)
                                </>
                              )}
                            </span>
                          ) : (
                            <span className="storage-pill is-healthy"><CheckCircle2 size={12} aria-hidden="true" />运行正常</span>
                          )}

                          <div className="storage-card-actions">
                            <Button
                              size="sm"
                              variant="quiet"
                              disabled={syncing}
                              onClick={() => void handleSyncPolicy(policy)}
                            >
                              <RefreshCw size={13} className={syncing ? 'storage-spin' : undefined} aria-hidden="true" />
                              {syncing ? '巡检中…' : '立即巡检同步'}
                            </Button>
                            <Tooltip content="编辑存储策略">
                              <Button
                                size="sm"
                                variant="quiet"
                                className="icon-button"
                                aria-label={`编辑策略 ${policy.name}`}
                                onClick={() => setPolicyModal({ open: true, policy })}
                              >
                                <Pencil size={14} aria-hidden="true" />
                              </Button>
                            </Tooltip>
                            <Tooltip content={policy.isSystemDefault ? '系统默认策略不可删除' : '删除策略'}>
                              <Button
                                size="sm"
                                variant="quiet"
                                className="icon-button"
                                aria-label={`删除策略 ${policy.name}`}
                                disabled={Boolean(policy.isSystemDefault)}
                                onClick={() => {
                                  setDeleteError(null)
                                  setDeleteTarget({ kind: 'policy', item: policy })
                                }}
                              >
                                <Trash2 size={14} aria-hidden="true" />
                              </Button>
                            </Tooltip>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>
          ) : null}

          {/* TAB 3: VOLUMES & IMPLEMENTATIONS */}
          {tab === 'volumes' ? (
            <>
              {scope === 'global' && isSiteAdmin ? (
                <div className="storage-global-banner">
                  <div className="storage-global-banner-copy">
                    <h3>全站根存储与用户个人空间自动分配</h3>
                    <p>
                      平台自动为每位注册用户在全局根空间的 <code>/users/</code> 下创建隔离个人空间，并为每个协作项目在 <code>/projects/</code> 下创建项目共享空间。
                      你可以直接打开全局根空间查看或投递文件。
                    </p>
                  </div>
                  {globalRootVolume ? (
                    <Button size="sm" variant="primary" onClick={() => onOpenVolume(globalRootVolume.id)}>
                      <FolderOpen size={14} aria-hidden="true" />浏览全局根空间
                    </Button>
                  ) : null}
                </div>
              ) : null}

              <section className="storage-section" aria-label="空间卷列表">
                <div className="storage-section-head">
                  <div>
                    <h2>{scope === 'global' ? '全局与项目空间卷' : '我的可用空间卷'}</h2>
                    <p>每个空间卷在左侧「文件」中显示为独立网盘，同时支持独立 WebDAV 盘符与子目录挂载。</p>
                  </div>
                </div>

                {scopedVolumes.length === 0 ? (
                  <div className="storage-card">
                    <div className="storage-card-title">
                      <h3>暂无空间卷</h3>
                      <p className="storage-card-desc">基于存储策略创建你的专属私人存储卷，支持虚拟多盘扩容或原生硬盘直通。</p>
                    </div>
                    <div>
                      <Button size="sm" variant="primary" onClick={() => setVolumeModal({ open: true })}>
                        <Plus size={14} aria-hidden="true" />新建存储卷
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="storage-card-grid">
                    {scopedVolumes.map((vol) => {
                      const impl = implById.get(vol.rootImplId)
                      const pol = impl ? policyById.get(impl.policyId) : undefined
                      const quota = resolveQuotaSummary(vol.quota)
                      const davUrl = storageWebdavUrl(api.origin, vol.slug)
                      const removable = vol.kind === 'personal_volume'
                      const editable = vol.kind === 'personal_volume' || (isSiteAdmin && scope === 'global')
                      return (
                        <article key={vol.id} className="storage-card">
                          <div className="storage-card-head">
                            <div className="storage-card-identity">
                              <span className="storage-card-icon accent-webdav">
                                <HardDrive size={18} aria-hidden="true" />
                              </span>
                              <div className="storage-card-title">
                                <h3>{vol.name}</h3>
                                <p className="storage-card-subtitle">
                                  {VOLUME_KIND_LABELS[vol.kind]}
                                  {impl ? ` · ${DIR_MODE_META[impl.dirMode].label}` : ''}
                                  {pol ? ` · 策略：${pol.name}` : ''}
                                </p>
                              </div>
                            </div>
                            <span className="storage-pill">{vol.writable ? '可读写' : '只读'}</span>
                          </div>

                          {vol.description ? <p className="storage-card-desc">{vol.description}</p> : null}

                          {quota ? (
                            <div className="storage-capacity">
                              <div className="storage-capacity-meta">
                                <span>已用 <strong>{formatBytes(quota.used)}</strong> / {formatBytes(quota.total)}</span>
                                <span>剩余 {formatBytes(quota.free)}</span>
                              </div>
                              <div className="storage-capacity-track">
                                <div className={`storage-capacity-fill${quota.tone === 'warning' ? ' is-warning' : quota.tone === 'danger' ? ' is-danger' : ''}`} style={{ width: `${quota.percent}%` }} />
                              </div>
                            </div>
                          ) : null}

                          <div className="storage-chip-row">
                            <Tooltip content="点击复制 WebDAV 挂载地址">
                              <button
                                type="button"
                                className="storage-copy-pill"
                                onClick={() => void copyValue(`dav:${vol.id}`, davUrl, 'WebDAV 地址')}
                              >
                                <span>WebDAV: {vol.webdavPath}</span>
                                {copiedId === `dav:${vol.id}` ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                              </button>
                            </Tooltip>
                          </div>

                          {vol.mounts.length > 0 ? (
                            <div className="storage-rule-summary-list">
                              {vol.mounts.map((mount) => (
                                <div key={mount.id} className="storage-rule-summary-item">
                                  <div>
                                    <FolderSymlink size={12} aria-hidden="true" style={{ verticalAlign: '-1px', marginRight: 5 }} />
                                    <code className="mono">{mount.mountPath}</code>
                                    <span> → {implById.get(mount.implId)?.name ?? '外部存储实现'}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : null}

                          <div className="storage-card-footer">
                            <Button size="sm" variant="default" onClick={() => onOpenVolume(vol.id)}>
                              <FolderOpen size={14} aria-hidden="true" />打开浏览
                            </Button>
                            <div className="storage-card-actions">
                              {editable ? (
                                <Button
                                  size="sm"
                                  variant="quiet"
                                  onClick={() => setVolumeModal({ open: true, volume: vol })}
                                >
                                  <Pencil size={13} aria-hidden="true" />编辑与挂载
                                </Button>
                              ) : null}
                              {removable ? (
                                <Tooltip content="删除此私人存储卷">
                                  <Button
                                    size="sm"
                                    variant="quiet"
                                    className="icon-button"
                                    aria-label={`删除存储卷 ${vol.name}`}
                                    onClick={() => {
                                      setDeleteError(null)
                                      setDeleteTarget({ kind: 'volume', item: vol })
                                    }}
                                  >
                                    <Trash2 size={14} aria-hidden="true" />
                                  </Button>
                                </Tooltip>
                              ) : null}
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Secondary Progressive Disclosure: Underlying Directory Implementations */}
              <details className="storage-advanced-disclosure" open={scopedImpls.length > 0}>
                <summary>
                  <FolderTree size={14} aria-hidden="true" />
                  <span>底层目录实现管理（{scopedImpls.length} 个 · 高级配置）</span>
                </summary>
                <div className="storage-advanced-body">
                  <div className="storage-section-head">
                    <p>目录实现定义了文件是采用「平台虚拟目录」还是「原生目录直通」存放在存储策略上，并可作为子目录挂载到多个空间卷。</p>
                    <Button
                      size="sm"
                      variant="default"
                      disabled={scopedPolicies.length === 0}
                      onClick={() => setImplModal({ open: true })}
                    >
                      <Plus size={14} aria-hidden="true" />新建目录实现
                    </Button>
                  </div>
                  {scopedImpls.length > 0 ? (
                    <div className="storage-card-grid">
                      {scopedImpls.map((impl) => {
                        const pol = policyById.get(impl.policyId)
                        return (
                          <article key={impl.id} className="storage-card">
                            <div className="storage-card-head">
                              <div className="storage-card-title">
                                <h3>{impl.name}</h3>
                                <p className="storage-card-subtitle">
                                  {DIR_MODE_META[impl.dirMode].label} · 绑定策略：{pol?.name ?? '未知策略'}
                                </p>
                              </div>
                              {impl.isSystemDefault ? <span className="storage-pill is-accent">系统默认</span> : null}
                            </div>
                            {impl.description ? <p className="storage-card-desc">{impl.description}</p> : null}
                            <div className="storage-card-footer">
                              <span className="storage-pill">{DIR_MODE_META[impl.dirMode].shortLabel}</span>
                              <div className="storage-card-actions">
                                <Tooltip content="编辑目录实现">
                                  <Button
                                    size="sm"
                                    variant="quiet"
                                    className="icon-button"
                                    aria-label={`编辑目录实现 ${impl.name}`}
                                    onClick={() => setImplModal({ open: true, implementation: impl })}
                                  >
                                    <Pencil size={14} aria-hidden="true" />
                                  </Button>
                                </Tooltip>
                                <Tooltip content={impl.isSystemDefault ? '系统默认实现不可删除' : '删除目录实现'}>
                                  <Button
                                    size="sm"
                                    variant="quiet"
                                    className="icon-button"
                                    aria-label={`删除目录实现 ${impl.name}`}
                                    disabled={Boolean(impl.isSystemDefault)}
                                    onClick={() => {
                                      setDeleteError(null)
                                      setDeleteTarget({ kind: 'implementation', item: impl })
                                    }}
                                  >
                                    <Trash2 size={14} aria-hidden="true" />
                                  </Button>
                                </Tooltip>
                              </div>
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="storage-card-subtitle">暂无独立目录实现。</p>
                  )}
                </div>
              </details>
            </>
          ) : null}

          {/* TAB 4: MIRRORS */}
          {tab === 'mirrors' ? (
            <section className="storage-section" aria-label="HTTP 镜像下载站列表">
              <div className="storage-section-head">
                <div>
                  <h2>HTTP 镜像下载站</h2>
                  <p>将任意存储目录发布为支持目录索引、断点续传与 .sha256 自动校验的高速 HTTP 下载镜像站。</p>
                </div>
              </div>

              {scopedMirrors.length === 0 ? (
                <div className="storage-card">
                  <div className="storage-card-title">
                    <h3>尚未发布任何镜像下载站</h3>
                    <p className="storage-card-desc">
                      你可以点击右上角「发布镜像目录」，或在文件浏览器中右键任意文件夹选择「发布至镜像站」。
                    </p>
                  </div>
                  <div>
                    <Button size="sm" variant="primary" disabled={!allVolumes.length} onClick={() => setMirrorModal({ open: true })}>
                      <Plus size={14} aria-hidden="true" />发布第一个镜像站
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="storage-card-grid">
                  {scopedMirrors.map((mirror) => {
                    const vol = volumeById.get(mirror.volumeId)
                    const url = storageMirrorUrl(api.origin, mirror.slug, '/')
                    const toggling = togglingMirrorId === mirror.id
                    return (
                      <article key={mirror.id} className="storage-card">
                        <div className="storage-card-head">
                          <div className="storage-card-identity">
                            <span className={`storage-card-icon${mirror.visibility === 'public' ? ' accent-node' : ''}`}>
                              {mirror.visibility === 'public' ? <Globe size={18} aria-hidden="true" /> : <Lock size={18} aria-hidden="true" />}
                            </span>
                            <div className="storage-card-title">
                              <h3>{mirror.title}</h3>
                              <p className="storage-card-subtitle">
                                来源：{vol?.name ?? '已绑定空间'} · <code className="mono">{mirror.basePath}</code>
                              </p>
                            </div>
                          </div>
                          <span className={`storage-pill${mirror.visibility === 'public' ? ' is-online' : ''}`}>
                            {mirror.visibility === 'public' ? '公开免登录' : '需账号或令牌'}
                          </span>
                        </div>

                        {mirror.description ? <p className="storage-card-desc">{mirror.description}</p> : null}

                        <div className="storage-chip-row">
                          <Tooltip content="点击复制镜像站链接">
                            <button
                              type="button"
                              className="storage-copy-pill"
                              onClick={() => void copyValue(`mirror:${mirror.id}`, url, '镜像站链接')}
                            >
                              <span>{url}</span>
                              {copiedId === `mirror:${mirror.id}` ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                            </button>
                          </Tooltip>
                        </div>

                        <div className="storage-card-footer">
                          <SwitchControl
                            checked={mirror.enabled}
                            disabled={toggling}
                            onChange={(e) => void handleToggleMirror(mirror, e.target.checked)}
                          >
                            {mirror.enabled ? '已启用' : '已暂停'}
                          </SwitchControl>
                          <div className="storage-card-actions">
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="button button-sm button-quiet"
                            >
                              <ExternalLink size={13} aria-hidden="true" />打开镜像站
                            </a>
                            <Tooltip content="编辑镜像站">
                              <Button
                                size="sm"
                                variant="quiet"
                                className="icon-button"
                                aria-label={`编辑镜像站 ${mirror.title}`}
                                onClick={() => setMirrorModal({ open: true, mirror })}
                              >
                                <Pencil size={14} aria-hidden="true" />
                              </Button>
                            </Tooltip>
                            <Tooltip content="删除镜像站">
                              <Button
                                size="sm"
                                variant="quiet"
                                className="icon-button"
                                aria-label={`删除镜像站 ${mirror.title}`}
                                onClick={() => {
                                  setDeleteError(null)
                                  setDeleteTarget({ kind: 'mirror', item: mirror })
                                }}
                              >
                                <Trash2 size={14} aria-hidden="true" />
                              </Button>
                            </Tooltip>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>
          ) : null}
        </div>
      </div>

      {/* Modals */}
      {deviceModal.open ? (
        <StorageDeviceModal
          api={api}
          scope={scope}
          isSiteAdmin={isSiteAdmin}
          drivers={drivers}
          machines={machines}
          currentUserId={currentUserId}
          device={deviceModal.device}
          initialDriverId={deviceModal.initialDriverId}
          onClose={() => setDeviceModal({ open: false })}
          onSaved={() => {
            setDeviceModal({ open: false })
            onRefreshOverview()
          }}
        />
      ) : null}

      {policyModal.open ? (
        <StoragePolicyModal
          api={api}
          scope={scope}
          devices={allDevices}
          policy={policyModal.policy}
          onClose={() => setPolicyModal({ open: false })}
          onSaved={() => {
            setPolicyModal({ open: false })
            onRefreshOverview()
          }}
        />
      ) : null}

      {implModal.open ? (
        <StorageImplementationModal
          api={api}
          scope={scope}
          policies={allPolicies}
          implementation={implModal.implementation}
          onClose={() => setImplModal({ open: false })}
          onSaved={() => {
            setImplModal({ open: false })
            onRefreshOverview()
          }}
        />
      ) : null}

      {volumeModal.open ? (
        <StorageVolumeModal
          api={api}
          scope={scope}
          policies={allPolicies}
          implementations={allImpls}
          volume={volumeModal.volume}
          onClose={() => setVolumeModal({ open: false })}
          onSaved={() => {
            setVolumeModal({ open: false })
            onRefreshOverview()
          }}
          onJumpToDevices={() => setTab('devices')}
        />
      ) : null}

      {mirrorModal.open ? (
        <StorageMirrorModal
          api={api}
          scope={scope}
          volumes={allVolumes}
          mirror={mirrorModal.mirror}
          onClose={() => setMirrorModal({ open: false })}
          onSaved={() => {
            setMirrorModal({ open: false })
            onRefreshOverview()
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteTarget?.kind === 'device'
            ? '移除存储设备？'
            : deleteTarget?.kind === 'policy'
              ? '删除存储策略？'
              : deleteTarget?.kind === 'implementation'
                ? '删除目录实现？'
                : deleteTarget?.kind === 'volume'
                  ? '删除存储卷？'
                  : '删除镜像下载站？'
        }
        description={
          deleteTarget
            ? deleteTarget.kind === 'device'
              ? `确认移除存储设备「${deleteTarget.item.name}」？不会删除外部网盘或本地硬盘中的真实文件，但不再被平台调度。`
              : deleteTarget.kind === 'policy'
                ? `确认删除存储策略「${deleteTarget.item.name}」？请先确保没有目录实现仍在使用该策略。`
                : deleteTarget.kind === 'implementation'
                  ? `确认删除目录实现「${deleteTarget.item.name}」？请先解除关联的空间卷或挂载点。`
                  : deleteTarget.kind === 'volume'
                    ? `确认删除私人存储卷「${deleteTarget.item.name}」？`
                    : `确认删除镜像下载站「${deleteTarget.item.title}」？原存储空间中的文件不会被删除。`
            : undefined
        }
        confirmLabel="确认删除"
        busyLabel="删除中…"
        variant="danger"
        busy={deleteBusy}
        error={deleteError}
        onCancel={() => { if (!deleteBusy) { setDeleteTarget(null); setDeleteError(null) } }}
        onConfirm={handleExecuteDelete}
      />
    </div>
  )
}
