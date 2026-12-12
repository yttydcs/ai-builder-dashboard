import { memo, useState } from 'react'
import { Bot, GitBranch, RotateCcw, Workflow } from 'lucide-react'
import { Badge, UIButton } from '@/components/ui'
import type {
  AutomationInventoryItem,
  AutomationReleaseRecord,
} from '@/kernel-contract'
import { ConfirmDialog, Notice, time } from '@/ui'
import { errorMessage } from '@/use-platform'

export type AutomationReleasesSectionProps = {
  configVersion: number
  profiles: readonly AutomationInventoryItem[]
  protocols: readonly AutomationInventoryItem[]
  routes: readonly AutomationInventoryItem[]
  disabledKinds: readonly string[]
  releases: readonly AutomationReleaseRecord[]
  canPublish: boolean
  loading: boolean
  onRollback: (targetVersion: number) => Promise<void>
}

export const AutomationReleasesSection = memo(function AutomationReleasesSection({
  configVersion,
  profiles,
  protocols,
  routes,
  disabledKinds,
  releases,
  canPublish,
  loading,
  onRollback,
}: AutomationReleasesSectionProps) {
  const [rollbackTarget, setRollbackTarget] = useState<AutomationReleaseRecord | null>(null)
  const [rollingBack, setRollingBack] = useState(false)
  const [rollbackError, setRollbackError] = useState<string | null>(null)

  const disabledSet = new Set(disabledKinds)

  async function confirmRollback() {
    if (!rollbackTarget || rollingBack) return
    setRollingBack(true)
    setRollbackError(null)
    try {
      await onRollback(rollbackTarget.version)
      setRollbackTarget(null)
    } catch (caught) {
      setRollbackError(errorMessage(caught))
    } finally {
      setRollingBack(false)
    }
  }

  return (
    <>
      <section className="automation-section" aria-label="已发布自动化配置">
        <div className="automation-section-head">
          <h2>当前生效配置</h2>
          <span className="text-xs text-muted-foreground">
            {configVersion > 0 ? `当前版本 v${configVersion}` : '尚未发布配置版本'}
          </span>
        </div>
        <div className="automation-inventory-grid">
          {!disabledSet.has('profiles') ? (
            <div className="automation-panel">
              <div className="automation-panel-body">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <Bot size={14} aria-hidden="true" />岗位模板
                  </span>
                  <Badge variant="secondary">{profiles.length}</Badge>
                </div>
                {profiles.length > 0 ? (
                  <div className="grid gap-1.5">
                    {profiles.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-foreground">{item.name}</span>
                        {item.version ? <span className="text-muted-foreground">v{item.version}</span> : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted-note">暂无已发布岗位模板</p>
                )}
              </div>
            </div>
          ) : null}

          {!disabledSet.has('protocols') ? (
            <div className="automation-panel">
              <div className="automation-panel-body">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <Workflow size={14} aria-hidden="true" />自动化协议
                  </span>
                  <Badge variant="secondary">{protocols.length}</Badge>
                </div>
                {protocols.length > 0 ? (
                  <div className="grid gap-1.5">
                    {protocols.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-foreground">{item.name || item.id}</span>
                        {item.version ? <span className="text-muted-foreground">v{item.version}</span> : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted-note">暂无已发布协议</p>
                )}
              </div>
            </div>
          ) : null}

          {!disabledSet.has('routes') ? (
            <div className="automation-panel">
              <div className="automation-panel-body">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <GitBranch size={14} aria-hidden="true" />触发路由
                  </span>
                  <Badge variant="secondary">{routes.length}</Badge>
                </div>
                {routes.length > 0 ? (
                  <div className="grid gap-1.5">
                    {routes.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium text-foreground">{item.name || item.id}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted-note">暂无已发布触发路由</p>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section className="automation-section" aria-label="发布历史与版本回滚">
        <div className="automation-section-head">
          <h2>发布历史</h2>
        </div>
        {rollbackError ? <Notice tone="error">{rollbackError}</Notice> : null}
        <div className="automation-panel">
          {loading && releases.length === 0 ? (
            <div className="automation-panel-body">
              <p className="muted-note" role="status">正在加载发布历史…</p>
            </div>
          ) : releases.length > 0 ? (
            <div className="automation-divided-list" role="list" aria-label="发布版本列表">
              {releases.map((rel) => {
                const isCurrent = rel.version === configVersion
                const profileCount = Object.keys(rel.manifest.profiles).length
                const protocolCount = Object.keys(rel.manifest.protocols).length
                const routeCount = Object.keys(rel.manifest.routes).length
                return (
                  <div key={rel.version} role="listitem" className="automation-row">
                    <div className="automation-row-main">
                      <div className="automation-row-title">
                        <span>版本 v{rel.version}</span>
                        {isCurrent ? <Badge variant="success">当前生效</Badge> : null}
                        {rel.rollbackOf !== undefined && rel.rollbackOf !== null ? (
                          <Badge variant="outline">回滚自 v{rel.rollbackOf}</Badge>
                        ) : null}
                      </div>
                      <span className="automation-row-sub">
                        {profileCount} 个岗位模板 · {protocolCount} 条协议 · {routeCount} 条触发路由
                        {rel.recordedAt ? ` · 发布于 ${time(rel.recordedAt)}` : ''}
                      </span>
                    </div>
                    <div className="automation-row-actions">
                      {canPublish && !isCurrent ? (
                        <UIButton
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={rollingBack}
                          onClick={() => {
                            setRollbackError(null)
                            setRollbackTarget(rel)
                          }}
                        >
                          <RotateCcw size={13} />回滚到此版本
                        </UIButton>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="automation-panel-body">
              <p className="muted-note">当前空间暂无配置发布记录。</p>
            </div>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(rollbackTarget)}
        title={rollbackTarget ? `回滚至配置版本 v${rollbackTarget.version}？` : '确认回滚配置？'}
        description="回滚会生成一个新的发布版本并原子恢复该版本的触发路由，正在运行中的后台事项会继续按原有快照执行。"
        confirmLabel="确认回滚"
        busyLabel="正在回滚…"
        busy={rollingBack}
        onCancel={() => { if (!rollingBack) setRollbackTarget(null) }}
        onConfirm={() => void confirmRollback()}
      />
    </>
  )
})
