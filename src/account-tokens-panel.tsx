import { useEffect, useId, useRef, useState } from 'react'
import { Check, Copy, KeyRound, Lock, Plus, RefreshCw, X } from 'lucide-react'
import type { PlatformApi } from './api'
import { toSaveVariableInput } from './configuration-variables-contract'
import { CheckboxControl, FieldHelpTooltip, FormField } from './form-controls'
import { tokenScopes } from './memory-contract'
import type { AccountTokenLimits, CreatedMemoryToken, MemoryTokenMode, PersonalAccessToken, TokenScope } from './memory-contract'
import { SelectControl } from './select-control'
import type { ChoiceOption } from './select-control'
import { EnsureToastProvider, useToast } from './toast'
import type { Project } from './types'
import { Button, ConfirmDialog, Modal, Notice, time } from './ui'
import { errorMessage } from './use-platform'
import './account-tokens-panel.css'

type Props = {
  api: PlatformApi
  active: boolean
  projects?: readonly Project[]
}

type TokenDraft = {
  name: string
  mode: MemoryTokenMode
  allowDelete: boolean
  scopes: TokenScope[]
  allScopes: boolean
  includeGlobal: boolean
  projectIds: string[]
}

const emptyDraft: TokenDraft = {
  name: '',
  mode: 'write',
  allowDelete: false,
  scopes: ['memory'],
  allScopes: true,
  includeGlobal: true,
  projectIds: [],
}

const modeLabels: Record<MemoryTokenMode, string> = {
  write: '读写',
  read: '只读',
}

const modeOptions: ChoiceOption<MemoryTokenMode>[] = [
  { value: 'write', label: '读写' },
  { value: 'read', label: '只读' },
]

export const tokenScopeLabels: Record<TokenScope, string> = {
  memory: '记忆',
  files: '文件',
  tables: '数据表格',
  messages: '消息',
  scripts: '脚本',
}

function formatProjectScopes(token: PersonalAccessToken, projects: readonly Project[]): string {
  if (token.allScopes) return '全部范围'
  const parts: string[] = []
  if (token.includeGlobal) parts.push('全局与个人')
  for (const projectId of token.projectIds) {
    const matched = projects.find((project) => project.id === projectId)
    parts.push(matched ? matched.name : '不可访问的项目')
  }
  return parts.length ? parts.join('、') : '未指定范围'
}

export function AccountTokensPanel(props: Props) {
  return (
    <EnsureToastProvider>
      <AccountTokensPanelInner {...props} />
    </EnsureToastProvider>
  )
}

function AccountTokensPanelInner({ api, active, projects = [] }: Props) {
  const toast = useToast()
  const [hasActivated, setHasActivated] = useState(active)
  const [tokens, setTokens] = useState<PersonalAccessToken[]>([])
  const [limits, setLimits] = useState<AccountTokenLimits | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  const [createOpen, setCreateOpen] = useState(false)
  const [draft, setDraft] = useState<TokenDraft>(emptyDraft)
  const [createError, setCreateError] = useState<string | null>(null)

  const [createdBanner, setCreatedBanner] = useState<CreatedMemoryToken | null>(null)
  const [secretCopied, setSecretCopied] = useState(false)
  const [secretSavedToVar, setSecretSavedToVar] = useState(false)
  const [bannerError, setBannerError] = useState<string | null>(null)
  const [confirmDismissBanner, setConfirmDismissBanner] = useState(false)

  const [revokeTarget, setRevokeTarget] = useState<PersonalAccessToken | null>(null)
  const [revokeError, setRevokeError] = useState<string | null>(null)

  const formId = useId()
  const alive = useRef(true)
  const identity = api.identityKey

  useEffect(() => {
    if (active) setHasActivated(true)
  }, [active])

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  useEffect(() => {
    if (!hasActivated || api.hasLegacyCredential) return
    const controller = new AbortController()
    setLoading(true)
    setError(null)
    void api.accountTokens(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setTokens(result.tokens)
        setLimits(result.limits)
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(errorMessage(caught))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [api, hasActivated, revision])

  const activeTokenCount = tokens.filter((token) => !token.revokedAt).length
  const tokenLimitReached = Boolean(limits && activeTokenCount >= limits.maxTokensPerUser)

  async function copySecret(secret: string) {
    try {
      await navigator.clipboard.writeText(secret)
      if (!alive.current) return
      setSecretCopied(true)
      setBannerError(null)
      toast.success('已复制明文令牌。')
    } catch {
      if (alive.current) toast.error('剪贴板不可用，请手动选择文本复制。')
    }
  }

  async function saveSecretToVariable() {
    if (!createdBanner || busy) return
    setBusy(true)
    setBannerError(null)
    try {
      const current = await api.configurationVariables()
      if (!alive.current || api.identityKey !== identity) return
      const existing = current.variables.find((entry) => entry.name === 'memory_token')
      const nextEntry = {
        name: 'memory_token',
        secret: true,
        value: createdBanner.secret,
        ...(existing?.secret && existing.overrideMachines?.length ? { keepOverrideMachines: [...existing.overrideMachines] } : {}),
      }
      const nextVariables = existing
        ? current.variables.map((entry) => (entry.name === 'memory_token' ? nextEntry : toSaveVariableInput(entry)))
        : [...current.variables.map(toSaveVariableInput), nextEntry]
      await api.saveConfigurationVariables({ expectedVersion: current.version, variables: nextVariables })
      if (!alive.current || api.identityKey !== identity) return
      setSecretSavedToVar(true)
      toast.success('已加密保存到配置变量 secret.memory_token。')
    } catch (caught) {
      if (alive.current && api.identityKey === identity) setBannerError(errorMessage(caught))
    } finally {
      if (alive.current && api.identityKey === identity) setBusy(false)
    }
  }

  async function createToken() {
    if (busy) return
    setCreateError(null)
    const name = draft.name.trim()
    if (!name) { setCreateError('请填写令牌名称。'); return }
    if (!draft.scopes.length) { setCreateError('请至少选择一个权限模块。'); return }
    if (!draft.allScopes && !draft.includeGlobal && !draft.projectIds.length) {
      setCreateError('请至少选择一个项目或勾选全局范围。')
      return
    }
    setBusy(true)
    try {
      const result = await api.createAccountToken({
        name,
        mode: draft.mode,
        scopes: [...draft.scopes],
        allowDelete: draft.mode === 'write' ? draft.allowDelete : false,
        allScopes: draft.allScopes,
        includeGlobal: draft.allScopes || draft.includeGlobal,
        projectIds: draft.allScopes ? [] : [...draft.projectIds],
      })
      if (!alive.current || api.identityKey !== identity) return
      setCreatedBanner(result)
      setSecretCopied(false)
      setSecretSavedToVar(false)
      setBannerError(null)
      setCreateOpen(false)
      setCreateError(null)
      setDraft(emptyDraft)
      setTokens((current) => [result.token, ...current.filter((item) => item.id !== result.token.id)])
      setRevision((current) => current + 1)
      toast.success('个人访问令牌已创建。')
    } catch (caught) {
      if (alive.current && api.identityKey === identity) setCreateError(errorMessage(caught))
    } finally {
      if (alive.current && api.identityKey === identity) setBusy(false)
    }
  }

  async function executeRevoke(target: PersonalAccessToken) {
    if (busy) return
    setBusy(true)
    setRevokeError(null)
    try {
      const result = await api.revokeAccountToken(target.id)
      if (!alive.current || api.identityKey !== identity) return
      setTokens((current) => current.map((item) => (item.id === result.token.id ? result.token : item)))
      setRevokeTarget(null)
      setRevokeError(null)
      if (createdBanner?.token.id === target.id) {
        setCreatedBanner(null)
        setConfirmDismissBanner(false)
      }
      setRevision((current) => current + 1)
      toast.success(`已吊销「${target.name}」。`)
    } catch (caught) {
      if (alive.current && api.identityKey === identity) setRevokeError(errorMessage(caught))
    } finally {
      if (alive.current && api.identityKey === identity) setBusy(false)
    }
  }

  function dismissBannerImmediate() {
    setConfirmDismissBanner(false)
    setCreatedBanner(null)
    setSecretCopied(false)
    setSecretSavedToVar(false)
    setBannerError(null)
  }

  function requestDismissBanner() {
    if (busy) return
    if (createdBanner && !secretCopied && !secretSavedToVar) {
      setConfirmDismissBanner(true)
      return
    }
    dismissBannerImmediate()
  }

  function toggleScope(scope: TokenScope, checked: boolean) {
    setDraft((current) => {
      const next = checked
        ? [...current.scopes.filter((item) => item !== scope), scope]
        : current.scopes.filter((item) => item !== scope)
      return { ...current, scopes: next }
    })
    setCreateError(null)
  }

  return (
    <section className="account-tokens-section" aria-label="个人访问令牌">
      <header className="account-tokens-header">
        <div className="account-tokens-heading">
          <KeyRound size={17} strokeWidth={1.7} aria-hidden="true" />
          <h2>个人访问令牌</h2>
          <FieldHelpTooltip
            label="查看个人访问令牌说明"
            content="用于外部 Agent、MCP 与 CLI 按权限模块访问平台资源；明文仅在创建后显示一次。"
          />
        </div>
        <div className="account-tokens-actions">
          <Button
            variant="quiet"
            className="icon-button"
            aria-label="刷新令牌"
            title="刷新令牌"
            disabled={busy || loading}
            onClick={() => setRevision((current) => current + 1)}
          >
            <RefreshCw size={15} />
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || loading || tokenLimitReached}
            title={tokenLimitReached ? `已达到令牌上限（${activeTokenCount}/${limits?.maxTokensPerUser}）` : undefined}
            onClick={() => {
              setDraft(emptyDraft)
              setCreateError(null)
              setCreateOpen(true)
            }}
          >
            <Plus size={15} />新建令牌
          </Button>
        </div>
      </header>

      {error ? <Notice tone="error">{error}</Notice> : null}

      {tokenLimitReached ? (
        <p className="account-tokens-limit">
          已达到有效访问令牌上限（{activeTokenCount}/{limits?.maxTokensPerUser}），吊销不用的令牌后可继续新建。
        </p>
      ) : null}

      {createdBanner ? (
        <div className="account-token-secret-banner" role="region" aria-label="新创建的访问令牌">
          <div className="account-token-secret-head">
            <span className="success-line">
              <Check size={16} aria-hidden="true" />
              访问令牌「{createdBanner.token.name}」已创建
            </span>
            <Button
              variant="quiet"
              className="icon-button"
              aria-label="关闭明文提示"
              title="关闭明文提示"
              disabled={busy}
              onClick={requestDismissBanner}
            >
              <X size={15} />
            </Button>
          </div>
          <Notice tone="warning">明文令牌仅显示这一次，关闭或刷新后无法再次查看，请立即复制保存。</Notice>
          {bannerError ? <Notice tone="error">{bannerError}</Notice> : null}
          <div className="token-field">
            <input
              readOnly
              value={createdBanner.secret}
              aria-label="明文访问令牌"
              autoComplete="off"
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button disabled={busy} onClick={() => void copySecret(createdBanner.secret)}>
              {secretCopied ? <Check size={15} /> : <Copy size={15} />}
              {secretCopied ? '已复制' : '复制明文'}
            </Button>
          </div>
          <div className="account-token-secret-footer">
            <span className="account-token-secret-meta">
              前缀：{createdBanner.token.prefix} · 模式：{modeLabels[createdBanner.token.mode]}
            </span>
            <div className="account-token-secret-actions">
              {createdBanner.token.scopes.includes('memory') ? (
                <Button variant="quiet" size="sm" disabled={busy || secretSavedToVar} onClick={() => void saveSecretToVariable()}>
                  {secretSavedToVar ? <Check size={14} /> : <Lock size={14} />}
                  {secretSavedToVar ? '已保存到 secret.memory_token' : '保存到 secret.memory_token'}
                </Button>
              ) : null}
              <Button variant="quiet" size="sm" disabled={busy} onClick={requestDismissBanner}>
                {secretCopied || secretSavedToVar ? '我已保存，收起' : '关闭提示'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {loading && !tokens.length ? <p className="rail-hint" role="status">正在加载令牌…</p> : null}
      {!loading && !tokens.length ? <p className="account-tokens-empty">暂无个人访问令牌。</p> : null}

      {tokens.length > 0 ? (
        <div className="account-tokens-list">
          {tokens.map((token) => (
            <article className={`account-token-card${token.revokedAt ? ' is-revoked' : ''}`} key={token.id}>
              <div className="account-token-main">
                <strong>{token.name}</strong>
                <code>{token.prefix}…</code>
                <span className="account-token-badges">
                  <span className="account-token-badge">{modeLabels[token.mode]}</span>
                  {token.allowDelete ? <span className="account-token-badge">允许永久删除</span> : null}
                  {token.revokedAt ? (
                    <span className="account-token-badge is-revoked">已吊销</span>
                  ) : (
                    <span className="account-token-badge is-active">可用</span>
                  )}
                </span>
              </div>
              <div className="account-token-scopes" aria-label="权限模块">
                {token.scopes.map((scope) => (
                  <span className="account-token-scope-tag" key={scope}>
                    {tokenScopeLabels[scope]}
                  </span>
                ))}
              </div>
              <div className="account-token-meta">
                <span>{formatProjectScopes(token, projects)}</span>
                <span>{token.lastUsedAt ? `最后使用 ${time(token.lastUsedAt)}` : '尚未使用'}</span>
                <span>创建于 {time(token.createdAt)}</span>
              </div>
              {!token.revokedAt ? (
                <Button
                  variant="quiet"
                  size="sm"
                  className="account-token-revoke"
                  disabled={busy}
                  onClick={() => { setRevokeError(null); setRevokeTarget(token) }}
                >
                  吊销
                </Button>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}

      {createOpen ? (
        <Modal
          title="新建令牌"
          wide
          preventClose={busy}
          close={() => { if (!busy) { setCreateOpen(false); setCreateError(null) } }}
        >
          <form
            className="dialog-body account-token-form"
            onSubmit={(event) => {
              event.preventDefault()
              void createToken()
            }}
          >
            {createError ? <Notice tone="error">{createError}</Notice> : null}
            <FormField label="名称" htmlFor={`${formId}-name`} required>
              <input
                id={`${formId}-name`}
                aria-label="名称"
                autoFocus
                placeholder="例如：Codex Desktop"
                value={draft.name}
                onChange={(event) => { setDraft((current) => ({ ...current, name: event.target.value })); setCreateError(null) }}
                disabled={busy}
              />
            </FormField>

            <div className="account-token-form-row">
              <FormField label="访问模式">
                <SelectControl
                  label="访问模式"
                  value={draft.mode}
                  options={modeOptions}
                  onChange={(value) => {
                    setDraft((current) => ({
                      ...current,
                      mode: value,
                      allowDelete: value === 'write' ? current.allowDelete : false,
                    }))
                    setCreateError(null)
                  }}
                  disabled={busy}
                />
              </FormField>
              {draft.mode === 'write' ? (
                <CheckboxControl
                  checked={draft.allowDelete}
                  onChange={(event) => setDraft((current) => ({ ...current, allowDelete: event.target.checked }))}
                  disabled={busy}
                >
                  允许永久删除
                </CheckboxControl>
              ) : null}
            </div>

            <fieldset className="account-token-fieldset">
              <legend>权限模块</legend>
              <div className="account-token-scope-grid">
                {tokenScopes.map((scope) => (
                  <CheckboxControl
                    key={scope}
                    checked={draft.scopes.includes(scope)}
                    onChange={(event) => toggleScope(scope, event.target.checked)}
                    disabled={busy}
                  >
                    {tokenScopeLabels[scope]}
                  </CheckboxControl>
                ))}
              </div>
              {draft.scopes.length === 0 ? (
                <span className="form-field-error" role="alert">请至少选择一个权限模块。</span>
              ) : null}
            </fieldset>

            <fieldset className="account-token-fieldset">
              <legend>项目范围</legend>
              <CheckboxControl
                checked={draft.allScopes}
                onChange={(event) => {
                  const checked = event.target.checked
                  setDraft((current) => ({
                    ...current,
                    allScopes: checked,
                    ...(checked ? { includeGlobal: true } : {}),
                  }))
                  setCreateError(null)
                }}
                disabled={busy}
              >
                允许访问全部可见范围（含全局与所有项目）
              </CheckboxControl>
              {!draft.allScopes ? (
                <div className="account-token-project-list">
                  <CheckboxControl
                    checked={draft.includeGlobal}
                    onChange={(event) => {
                      setDraft((current) => ({ ...current, includeGlobal: event.target.checked }))
                      setCreateError(null)
                    }}
                    disabled={busy}
                  >
                    包含全局与个人资源
                  </CheckboxControl>
                  {projects.map((project) => (
                    <CheckboxControl
                      key={project.id}
                      checked={draft.projectIds.includes(project.id)}
                      onChange={(event) => {
                        const checked = event.target.checked
                        setDraft((current) => ({
                          ...current,
                          projectIds: checked
                            ? [...current.projectIds, project.id]
                            : current.projectIds.filter((id) => id !== project.id),
                        }))
                        setCreateError(null)
                      }}
                      disabled={busy}
                    >
                      {project.name}
                    </CheckboxControl>
                  ))}
                </div>
              ) : null}
            </fieldset>

            <div className="dialog-actions">
              <Button variant="quiet" disabled={busy} onClick={() => { setCreateOpen(false); setCreateError(null) }}>
                取消
              </Button>
              <Button type="submit" variant="primary" disabled={busy || !draft.name.trim() || draft.scopes.length === 0}>
                {busy ? '创建中…' : '创建令牌'}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      <ConfirmDialog
        open={confirmDismissBanner}
        title="确认关闭明文令牌提示？"
        description="关闭后将无法再次查看该明文令牌。"
        cancelLabel="返回复制"
        confirmLabel="确认关闭"
        variant="danger"
        onCancel={() => setConfirmDismissBanner(false)}
        onConfirm={dismissBannerImmediate}
      />

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="吊销访问令牌？"
        description={
          revokeTarget
            ? <>吊销后，使用「{revokeTarget.name}」的外部工具将立即失效，此操作无法恢复。</>
            : undefined
        }
        confirmLabel="确认吊销"
        busyLabel="吊销中…"
        variant="danger"
        busy={busy}
        error={revokeError}
        onCancel={() => { if (!busy) { setRevokeTarget(null); setRevokeError(null) } }}
        onConfirm={() => { if (revokeTarget) void executeRevoke(revokeTarget) }}
      />
    </section>
  )
}
