import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { Menu, RefreshCw } from 'lucide-react'
import type { PlatformApi } from '@/api'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  UIButton,
} from '@/components/ui'
import { subscribeKernelHints } from '@/kernel-hints'
import type {
  AutomationDraft,
  AutomationInventoryItem,
  AutomationReleaseRecord,
  ScopeRef,
} from '@/kernel-contract'
import { useToast } from '@/toast'
import type { Project } from '@/types'
import { Notice, SegmentedControl } from '@/ui'
import { errorMessage } from '@/use-platform'
import { AutomationDraftsSection } from './AutomationDraftsSection'
import { AutomationReleasesSection } from './AutomationReleasesSection'
import { PersonalDelegationPanel } from './PersonalDelegationPanel'
import './automation-workbench.css'

type AutomationTab = 'releases' | 'drafts' | 'personal'

export type AutomationWorkbenchProps = {
  api: PlatformApi
  active: boolean
  isAdmin?: boolean
  projects?: readonly Project[]
  onOpenNavigation?: () => void
  onOpenSession?: (sessionId: string) => void
}

export const AutomationWorkbench = memo(function AutomationWorkbench({
  api,
  active,
  isAdmin = false,
  projects = [],
  onOpenNavigation,
  onOpenSession,
}: AutomationWorkbenchProps) {
  const toast = useToast()
  const [tab, setTab] = useState<AutomationTab>('releases')
  const [scopeKey, setScopeKey] = useState<string>('personal')

  const [configVersion, setConfigVersion] = useState(0)
  const [profiles, setProfiles] = useState<AutomationInventoryItem[]>([])
  const [protocols, setProtocols] = useState<AutomationInventoryItem[]>([])
  const [routes, setRoutes] = useState<AutomationInventoryItem[]>([])
  const [disabledKinds, setDisabledKinds] = useState<string[]>([])
  const [drafts, setDrafts] = useState<AutomationDraft[]>([])
  const [releases, setReleases] = useState<AutomationReleaseRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const scopeOptions = useMemo(() => {
    const items: Array<{ value: string; label: string }> = [
      { value: 'personal', label: '个人空间' },
      ...projects.map((p) => ({ value: `project:${p.id}`, label: `项目 · ${p.name}` })),
    ]
    if (isAdmin) items.push({ value: 'system', label: '系统全局' })
    return items
  }, [projects, isAdmin])

  const effectiveScopeKey = scopeOptions.some((o) => o.value === scopeKey) ? scopeKey : 'personal'

  const activeScope: ScopeRef = useMemo(() => {
    if (effectiveScopeKey === 'system') return { scope: 'system' }
    if (effectiveScopeKey.startsWith('project:')) {
      return { scope: 'project', id: effectiveScopeKey.slice('project:'.length) }
    }
    return { scope: 'personal' }
  }, [effectiveScopeKey])

  const canPublish = useMemo(() => {
    if (activeScope.scope === 'personal') return true
    if (activeScope.scope === 'system') return isAdmin
    const proj = projects.find((p) => p.id === activeScope.id)
    return proj?.myRole === 'owner'
  }, [activeScope, isAdmin, projects])

  const loadScopeData = useCallback(
    async (signal?: AbortSignal) => {
      if (api.hasLegacyCredential) return
      setLoading(true)
      setLoadError(null)
      const params = {
        scope: activeScope.scope,
        ...(activeScope.id ? { scopeId: activeScope.id } : {}),
      }
      try {
        const [profInv, protoInv, routeInv, draftRes, relRes] = await Promise.all([
          api.discoverAutomation({ ...params, kind: 'profiles' }, signal),
          api.discoverAutomation({ ...params, kind: 'protocols' }, signal),
          api.discoverAutomation({ ...params, kind: 'routes' }, signal),
          api.listAutomationDrafts({ ...params, limit: 50 }, signal),
          api.listAutomationReleases({ ...params, limit: 50 }, signal),
        ])
        if (signal?.aborted) return
        setConfigVersion(protoInv.configVersion)
        setProfiles(profInv.items)
        setProtocols(protoInv.items)
        setRoutes(routeInv.items)
        setDisabledKinds(protoInv.disabledKinds)
        setDrafts(draftRes.items)
        setReleases(relRes.items)
      } catch (caught) {
        if (!signal?.aborted) setLoadError(errorMessage(caught))
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [api, activeScope],
  )

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    void loadScopeData(controller.signal)
    return () => controller.abort()
  }, [active, loadScopeData])

  useEffect(() => {
    if (!active) return
    return subscribeKernelHints((batch) => {
      if (batch.reconnect || batch.hints.some((hint) => hint.kind === 'draft')) {
        void loadScopeData()
      }
    })
  }, [active, loadScopeData])

  const handleRollback = useCallback(
    async (targetVersion: number) => {
      const res = await api.rollbackAutomation({
        scope: activeScope,
        expectedVersion: configVersion,
        targetVersion,
      })
      toast.success(`已回滚并发布新版本 v${res.version}`)
      await loadScopeData()
    },
    [api, activeScope, configVersion, loadScopeData, toast],
  )

  const handleDecideDraft = useCallback(
    async (draft: AutomationDraft, optionId: 'approve' | 'reject') => {
      await api.decideAutomationDraft(draft.draftId, {
        candidateHash: draft.candidateHash,
        expectedVersion: draft.baseVersion,
        optionId,
      })
      toast.success(optionId === 'approve' ? '已批准草案并发布生效' : '已拒绝该配置草案')
      await loadScopeData()
    },
    [api, loadScopeData, toast],
  )

  return (
    <div className="automation-shell">
      <header className="automation-header">
        <div className="automation-header-left">
          {onOpenNavigation ? (
            <UIButton
              type="button"
              variant="ghost"
              size="icon-sm"
              className="module-context-toggle"
              aria-label="打开配置导航"
              onClick={onOpenNavigation}
            >
              <Menu size={16} />
            </UIButton>
          ) : null}
          <h1>自动化配置</h1>
          {tab !== 'personal' ? (
            <Select value={effectiveScopeKey} onValueChange={setScopeKey}>
              <SelectTrigger size="sm" aria-label="配置作用域" className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {scopeOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
        <div className="automation-header-actions">
          <SegmentedControl<AutomationTab>
            ariaLabel="自动化视图切换"
            size="sm"
            value={tab}
            options={[
              { value: 'releases', label: '已发布与历史' },
              { value: 'drafts', label: '草案审批' },
              { value: 'personal', label: '个人委派' },
            ]}
            onChange={setTab}
          />
          {tab !== 'personal' ? (
            <UIButton
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="刷新自动化配置"
              disabled={loading}
              onClick={() => void loadScopeData()}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} />
            </UIButton>
          ) : null}
        </div>
      </header>

      <div className="automation-scroll">
        <div className="automation-inner">
          {tab !== 'personal' && loadError ? (
            <Notice tone="error">
              <span>加载自动化配置失败：{loadError}</span>
              <UIButton type="button" variant="ghost" size="sm" onClick={() => void loadScopeData()}>重试</UIButton>
            </Notice>
          ) : null}

          {tab === 'releases' ? (
            <AutomationReleasesSection
              configVersion={configVersion}
              profiles={profiles}
              protocols={protocols}
              routes={routes}
              disabledKinds={disabledKinds}
              releases={releases}
              canPublish={canPublish}
              loading={loading}
              onRollback={handleRollback}
            />
          ) : tab === 'drafts' ? (
            <AutomationDraftsSection
              scope={activeScope}
              configVersion={configVersion}
              drafts={drafts}
              canPublish={canPublish}
              loading={loading}
              onInspectDraft={(id) => api.getAutomationDraft(id)}
              onDecideDraft={handleDecideDraft}
              onValidate={(changes) =>
                api.validateAutomation({ scope: activeScope, baseVersion: configVersion, changes })
              }
              onDryRun={(input) =>
                api.dryRunAutomation({ scope: activeScope, baseVersion: configVersion, ...input })
              }
              onApply={async (changes) => {
                const created = await api.applyAutomation({
                  scope: activeScope,
                  baseVersion: configVersion,
                  changes,
                })
                toast.success('已创建待审批配置草案')
                await loadScopeData()
                return created
              }}
            />
          ) : (
            <PersonalDelegationPanel api={api} active={active} onOpenSession={onOpenSession} />
          )}
        </div>
      </div>
    </div>
  )
})
