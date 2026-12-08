import { useEffect, useMemo, useState } from 'react'
import { Boxes, Cpu, Layers, Server } from 'lucide-react'
import type { PlatformApi } from './api'
import type { AccountPool } from './account-sync-contract'
import { subscriptionProviderLabels } from './device-resource-contract'
import type { SubscriptionProvider } from './device-resource-contract'
import { HarnessIcon } from './harness-icon'
import type { ClusterWorkerPhase, Machine } from './types'
import { Notice, Tooltip, time } from './ui'

const workerPhaseLabels: Record<ClusterWorkerPhase, string> = {
  provisioning: '拉起中',
  ready: '空闲就绪',
  busy: '运行中',
  draining: '缩容排空中',
  error: '异常',
}

const workerPhaseClass: Record<ClusterWorkerPhase, string> = {
  provisioning: 'is-provisioning',
  ready: 'is-ready',
  busy: 'is-busy',
  draining: 'is-draining',
  error: 'is-error',
}

export function ClusterMachinePanel({
  machine,
  api,
  accountPools,
}: {
  machine: Machine
  api?: PlatformApi
  accountPools?: readonly AccountPool[]
}) {
  const [loadedPools, setLoadedPools] = useState<AccountPool[]>([])
  const cfg = machine.clusterConfig
  const status = machine.clusterStatus
  const boundPoolEntries = useMemo(
    () => Object.entries(cfg?.accountPoolIds ?? {}).filter(([, poolId]) => Boolean(poolId)),
    [cfg?.accountPoolIds],
  )

  const hasUnresolvedPool = useMemo(() => {
    const known = new Set([...(accountPools ?? []), ...loadedPools].map(pool => pool.id))
    return boundPoolEntries.some(([, poolId]) => !known.has(poolId))
  }, [accountPools, boundPoolEntries, loadedPools])

  useEffect(() => {
    if (!hasUnresolvedPool || !api || api.hasLegacyCredential || !api.currentUser || boundPoolEntries.length === 0) {
      return
    }
    const controller = new AbortController()
    const expectedIdentity = api.identityKey
    void api.accountPools(controller.signal)
      .then(res => {
        if (!controller.signal.aborted && api.identityKey === expectedIdentity) {
          setLoadedPools(res.accountPools)
        }
      })
      .catch(() => {
        // Pool name lookup is best-effort; fallback to pool IDs if unavailable.
      })
    return () => controller.abort()
  }, [api, boundPoolEntries.length, hasUnresolvedPool])

  const poolNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const pool of loadedPools) map.set(pool.id, pool.name)
    for (const pool of accountPools ?? []) map.set(pool.id, pool.name)
    return map
  }, [accountPools, loadedPools])

  const readyReplicas = status?.readyReplicas ?? 0
  const maxReplicas = cfg?.maxReplicas ?? machine.capacity
  const busyReplicas = status?.busyReplicas ?? 0
  const provisioningReplicas = status?.provisioningReplicas ?? 0
  const minReplicas = cfg?.minReplicas ?? 0
  const idleTtlSeconds = cfg?.idleTtlSeconds ?? 600
  const pvcAccessLabel = cfg?.workspaceStorageAccessMode === 'rwx' ? '多节点共享 RWX' : '单节点共享 RWO'
  const pvcDetailParts = cfg?.workspaceStorage === 'pvc'
    ? [
        pvcAccessLabel,
        cfg.existingPvcName ? `复用 ${cfg.existingPvcName}` : cfg.storageSizeGiB ? `${cfg.storageSizeGiB} GiB` : '',
      ].filter(Boolean)
    : []
  const storageLabel = cfg?.workspaceStorage === 'pvc'
    ? `PVC 共享卷 (${pvcDetailParts.join(' · ')})`
    : '平台加密归档'
  const workers = status?.workers ?? []

  return (
    <div className="cluster-panel">
      <section className="cluster-section" aria-label="弹性算力概览">
        <div className="cluster-section-head">
          <h3>
            <Boxes size={15} aria-hidden="true" />
            <span>弹性算力概览</span>
          </h3>
          {cfg ? (
            <span className="cluster-section-meta mono">
              ns: {cfg.namespace} · {cfg.image}
              {cfg.env && Object.keys(cfg.env).length > 0 ? ` · 环境变量: ${Object.keys(cfg.env).length} 项` : ''}
            </span>
          ) : null}
        </div>

        <div className="cluster-metrics-grid">
          <div className="cluster-metric-card">
            <span className="cluster-metric-label">运行中 Pod</span>
            <strong className="cluster-metric-value">{readyReplicas} / {maxReplicas}</strong>
          </div>
          <div className="cluster-metric-card">
            <span className="cluster-metric-label">执行中任务</span>
            <strong className="cluster-metric-value">{busyReplicas}</strong>
          </div>
          <div className="cluster-metric-card">
            <span className="cluster-metric-label">拉起中</span>
            <strong className="cluster-metric-value">{provisioningReplicas}</strong>
          </div>
          <div className="cluster-metric-card">
            <span className="cluster-metric-label">最小保底</span>
            <strong className="cluster-metric-value">{minReplicas}</strong>
          </div>
          <div className="cluster-metric-card">
            <span className="cluster-metric-label">空闲回收</span>
            <strong className="cluster-metric-value">{idleTtlSeconds}s</strong>
          </div>
          <div className="cluster-metric-card">
            <span className="cluster-metric-label">会话存储</span>
            <strong className="cluster-metric-value cluster-metric-text">{storageLabel}</strong>
          </div>
        </div>

        {status?.lastReconciledAt ? (
          <p className="cluster-reconcile-meta">
            最近协调时间：{time(status.lastReconciledAt)}
            {status.relayConnected ? ' · 控制通道已连通' : ' · 控制通道未连接'}
          </p>
        ) : null}

        {status?.lastError ? <Notice tone="error">{status.lastError}</Notice> : null}
      </section>

      <section className="cluster-section" aria-label="Worker Pod 实时列表">
        <div className="cluster-section-head">
          <h3>
            <Server size={15} aria-hidden="true" />
            <span>Worker Pod 实时列表</span>
          </h3>
          <span className="cluster-section-meta">{workers.length} 个 Pod</span>
        </div>

        {workers.length === 0 ? (
          <div className="cluster-empty-workers">
            <Cpu size={16} aria-hidden="true" />
            <p>当前处于 0 副本零开销待命状态；发起新对话或唤醒历史会话时将自动拉起 Worker Pod。</p>
          </div>
        ) : (
          <div className="cluster-workers-list" role="list" aria-label="集群 Worker Pod">
            {workers.map(worker => {
              const boundEntries = Object.entries(worker.boundAccounts ?? {}).filter(([, label]) => Boolean(label))
              return (
                <div className="cluster-worker-row" role="listitem" key={worker.workerId || worker.podName}>
                  <div className="cluster-worker-main">
                    <div className="cluster-worker-title">
                      <strong className="mono">{worker.podName}</strong>
                      <span className={`cluster-phase-pill ${workerPhaseClass[worker.phase]}`}>
                        {workerPhaseLabels[worker.phase]}
                      </span>
                      <span className="cluster-worker-sessions">
                        活跃会话：{worker.activeSessionCount}
                      </span>
                    </div>
                    <div className="cluster-worker-sub">
                      <span>创建于 {time(worker.createdAt)}</span>
                      {worker.lastActiveAt ? <span> · 最近活跃 {time(worker.lastActiveAt)}</span> : null}
                    </div>
                    {boundEntries.length > 0 ? (
                      <div className="cluster-worker-accounts" aria-label="租用账号">
                        {boundEntries.map(([provider, accountLabel]) => (
                          <span className="cluster-account-chip" key={provider}>
                            <HarnessIcon harness={{ id: provider }} size={12} />
                            <span>
                              {subscriptionProviderLabels[provider as SubscriptionProvider] ?? provider}：{accountLabel}
                            </span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {worker.error ? (
                      <Tooltip content={worker.error}>
                        <p className="cluster-worker-error">{worker.error}</p>
                      </Tooltip>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="cluster-section" aria-label="已绑定账号池">
        <div className="cluster-section-head">
          <h3>
            <Layers size={15} aria-hidden="true" />
            <span>已绑定账号池</span>
          </h3>
        </div>

        {boundPoolEntries.length > 0 ? (
          <div className="cluster-bound-pools">
            {boundPoolEntries.map(([provider, poolId]) => (
              <span className="cluster-account-chip" key={provider}>
                <HarnessIcon harness={{ id: provider }} size={13} />
                <span>
                  {subscriptionProviderLabels[provider as SubscriptionProvider] ?? provider}：{poolNameById.get(poolId) ?? poolId}
                </span>
              </span>
            ))}
          </div>
        ) : (
          <p className="muted-note">尚未绑定集群默认账号池，可点击右上角「集群配置」按厂商绑定，或在项目设置中按项目覆盖。</p>
        )}
      </section>
    </div>
  )
}
