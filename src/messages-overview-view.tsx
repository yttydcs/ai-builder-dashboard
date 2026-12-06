import { useMemo } from 'react'
import {
  ArrowRight,
  GitBranch,
  Inbox,
  Menu,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Zap,
} from 'lucide-react'
import type {
  EventSource,
  LegacyTopologyEdge,
  MessageBatchRun,
  MessageChannel,
  MessageRoute,
  MessageSelection,
} from './message-contract'
import { batchRunStatusLabels } from './message-contract'
import { MessagesFlowGraph } from './messages-flow-graph'
import { DeliveryClassBadge, StatusDot, formatScopeBadge } from './messages-icons'
import type { Project } from './types'
import { Button, Notice } from './ui'

type Props = {
  routes: readonly MessageRoute[]
  legacyEdges: readonly LegacyTopologyEdge[]
  sources: readonly EventSource[]
  channels: readonly MessageChannel[]
  runs: readonly MessageBatchRun[]
  openInteractionCount: number
  projects: readonly Project[]
  loading: boolean
  loadError: string | null
  onRefresh: () => void
  onOpenDrawer?: () => void
  onSelect: (next: MessageSelection) => void
}

export function MessagesOverviewView({
  routes,
  legacyEdges,
  sources,
  channels,
  runs,
  openInteractionCount,
  projects,
  loading,
  loadError,
  onRefresh,
  onOpenDrawer,
  onSelect,
}: Props) {
  const projectNames = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const connectedChannels = channels.filter((c) => c.connected || c.status === 'connected').length

  return (
    <>
      <header className="module-toolbar messages-toolbar">
        <div className="messages-toolbar-left">
          {onOpenDrawer ? (
            <Button variant="quiet" className="icon-button module-context-toggle" aria-label="打开信息导航" onClick={onOpenDrawer}>
              <Menu size={18} />
            </Button>
          ) : null}
          <h1>消息流向全景</h1>
        </div>
        <div className="messages-toolbar-actions">
          <Button variant="quiet" size="sm" className="icon-button" aria-label="刷新消息全景" title="刷新消息全景" disabled={loading} onClick={onRefresh}>
            <RefreshCw size={15} className={loading ? 'is-spinning' : undefined} />
          </Button>
          <Button variant="default" size="sm" onClick={() => onSelect({ view: 'channels' })}>
            <Plus size={13} />新建渠道
          </Button>
          <Button variant="primary" size="sm" onClick={() => onSelect({ view: 'routes' })}>
            <Plus size={13} />新建路由
          </Button>
        </div>
      </header>

      <div className="messages-scroll">
        <div className="messages-detail-inner">
          {loadError ? (
            <Notice tone="error">
              <span>部分消息数据加载失败：{loadError}</span>
              <Button variant="quiet" size="sm" onClick={onRefresh}>重试</Button>
            </Notice>
          ) : null}

          {/* Pending Approvals Banner */}
          {openInteractionCount > 0 ? (
            <div className="msg-pending-banner" role="region" aria-label="待处理提醒">
              <div className="msg-pending-banner-main">
                <Inbox size={16} aria-hidden="true" />
                <span>
                  当前有 <strong>{openInteractionCount}</strong> 项跨端待处理审批或提问等待确认
                </span>
              </div>
              <Button variant="primary" size="sm" onClick={() => onSelect({ view: 'inbox' })}>
                前往处理 <ArrowRight size={13} />
              </Button>
            </div>
          ) : null}

          {/* Quick KPI strip */}
          <div className="msg-kpi-grid">
            <button type="button" className="msg-kpi-card" onClick={() => onSelect({ view: 'inbox' })}>
              <Inbox size={15} aria-hidden="true" />
              <div>
                <strong>{openInteractionCount}</strong>
                <span>待处理</span>
              </div>
            </button>
            <button type="button" className="msg-kpi-card" onClick={() => onSelect({ view: 'routes' })}>
              <GitBranch size={15} aria-hidden="true" />
              <div>
                <strong>{routes.length}</strong>
                <span>路由{legacyEdges.length > 0 ? ` (+${legacyEdges.length} 直连)` : ''}</span>
              </div>
            </button>
            <button type="button" className="msg-kpi-card" onClick={() => onSelect({ view: 'sources' })}>
              <Radio size={15} aria-hidden="true" />
              <div>
                <strong>{sources.length}</strong>
                <span>事件源</span>
              </div>
            </button>
            <button type="button" className="msg-kpi-card" onClick={() => onSelect({ view: 'channels' })}>
              <Send size={15} aria-hidden="true" />
              <div>
                <strong>{connectedChannels}/{channels.length}</strong>
                <span>渠道在线</span>
              </div>
            </button>
          </div>

          {/* 3-Column Fixed-Lane Flow Graph */}
          <section className="messages-card" aria-label="全局消息流向图">
            <div className="messages-card-head">
              <h2 className="messages-card-title">
                <GitBranch size={15} aria-hidden="true" />
                <span>消息源 ──▶ 路由 ──▶ 消费端 / 渠道</span>
              </h2>
              <span className="muted-note">悬停或点击任意节点可高亮完整上下游路径</span>
            </div>
            <MessagesFlowGraph
              routes={routes}
              legacyEdges={legacyEdges}
              mode="global"
              onSelectRoute={(routeId) => onSelect({ view: 'routes', routeId })}
              onSelectSource={(sourceId) => onSelect({ view: 'sources', sourceId })}
              onSelectChannel={(channelId) => onSelect({ view: 'channels', channelId })}
            />
          </section>

          {/* Recent Routes & Batch Runs */}
          <div className="messages-form-grid">
            <section className="messages-card" aria-label="最近路由">
              <div className="messages-card-head">
                <h2 className="messages-card-title">
                  <GitBranch size={14} aria-hidden="true" />
                  <span>活跃路由（{routes.length}）</span>
                </h2>
                <Button variant="quiet" size="sm" onClick={() => onSelect({ view: 'routes' })}>
                  管理路由
                </Button>
              </div>
              {routes.length === 0 ? (
                <p className="muted-note">尚未配置 M:N 路由。</p>
              ) : (
                <div className="flat-list">
                  {routes.slice(0, 5).map((route) => (
                    <div className="flat-row" key={route.id}>
                      <div className="flat-row-main">
                        <div className="flat-row-title">
                          <StatusDot tone={route.enabled ? 'online' : 'idle'} label={route.enabled ? '已启用' : '已停用'} />
                          <strong>{route.name}</strong>
                          <DeliveryClassBadge deliveryClass={route.deliveryClass} />
                        </div>
                        <span className="flat-row-sub">
                          {formatScopeBadge(route.scope, route.projectId, projectNames)} · {route.sources.length} 源 → {route.targets.length} 目标
                        </span>
                      </div>
                      <div className="flat-row-actions">
                        <Button variant="quiet" size="sm" onClick={() => onSelect({ view: 'routes', routeId: route.id })}>
                          编辑
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="messages-card" aria-label="最近批量运行">
              <div className="messages-card-head">
                <h2 className="messages-card-title">
                  <Zap size={14} aria-hidden="true" />
                  <span>最近批量运行（{runs.length}）</span>
                </h2>
                <Button variant="quiet" size="sm" onClick={() => onSelect({ view: 'runs' })}>
                  新建批次
                </Button>
              </div>
              {runs.length === 0 ? (
                <p className="muted-note">暂无批量运行记录。</p>
              ) : (
                <div className="flat-list">
                  {runs.slice(0, 5).map((run) => (
                    <div className="flat-row" key={run.id}>
                      <div className="flat-row-main">
                        <div className="flat-row-title">
                          <strong>{run.name}</strong>
                          <span className="muted-tag">{batchRunStatusLabels[run.status]}</span>
                        </div>
                        <span className="flat-row-sub">
                          成功 {run.succeededItems} / 失败 {run.failedItems} / 共 {run.totalItems} 项
                        </span>
                      </div>
                      <div className="flat-row-actions">
                        <Button variant="quiet" size="sm" onClick={() => onSelect({ view: 'runs', runId: run.id })}>
                          详情
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </>
  )
}
