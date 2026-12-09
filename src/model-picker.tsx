import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Brain, Check, ChevronDown, Compass, Cpu, Gauge, Search, Shield, ShieldOff, SlidersHorizontal, Star } from 'lucide-react'
import type { Model, NativeConfigOption } from './types'
import { Button, Tooltip, useFloatingPosition } from './ui'
import { useModelPreferences } from './model-preferences'
import './model-picker.css'

export type ModelPickerNativeOption = {
  option: NativeConfigOption
  value: string
  onChange: (value: string) => void
}

export type ModelPickerAutoApproveControl = {
  enabled: boolean
  disabled?: boolean
  onChange: (next: boolean) => void
}

type NativeOptionRole = 'thought' | 'mode' | 'other'

function classifyNativeOption(option: Pick<NativeConfigOption, 'id' | 'category' | 'name'>): NativeOptionRole {
  const key = `${option.category ?? ''} ${option.id} ${option.name}`.toLowerCase()
  if (option.category === 'thought_level' || /thought|think|reason|effort|思考|推理|强度/.test(key)) return 'thought'
  if (option.category === 'mode' || /mode|模式/.test(key)) return 'mode'
  return 'other'
}

function nativeOptionIcon(option: Pick<NativeConfigOption, 'id' | 'category' | 'name'>): ReactNode {
  const key = `${option.category ?? ''} ${option.id} ${option.name}`.toLowerCase()
  if (/thought|think|reason|思考|推理/.test(key)) return <Brain size={12} />
  if (/mode|模式/.test(key)) return <Compass size={12} />
  if (/approv|permiss|sandbox|safety|安全|权限|审批/.test(key)) return <Shield size={12} />
  if (/effort|speed|budget|verbos|速度|强度/.test(key)) return <Gauge size={12} />
  return <SlidersHorizontal size={12} />
}

const DEFAULT_MODE_VALUES = new Set(['', 'default', 'code', 'normal', 'standard', 'auto', 'agent'])

function choiceDisplayName(entry: ModelPickerNativeOption): string {
  return entry.option.options.find(choice => choice.value === entry.value)?.name ?? entry.value
}

export function ModelPicker({
  models,
  value,
  onChange,
  harnessKey,
  currentModelId,
  disabled = false,
  optionsDisabled = false,
  showModelList = true,
  nativeOptions = [],
  settingsLoading = false,
  autoApproveControl,
}: {
  models: readonly Model[]
  value: string
  onChange: (value: string) => void
  harnessKey?: string
  currentModelId?: string
  disabled?: boolean
  optionsDisabled?: boolean
  showModelList?: boolean
  nativeOptions?: readonly ModelPickerNativeOption[]
  settingsLoading?: boolean
  autoApproveControl?: ModelPickerAutoApproveControl
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [filterQuery, setFilterQuery] = useState('')
  const wrapper = useRef<HTMLDivElement>(null), trigger = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null), search = useRef<HTMLInputElement>(null)
  const composingRef = useRef(false)
  const wasOpenRef = useRef(false)
  const prevHarnessKeyRef = useRef(harnessKey)
  const popupId = useId()
  const pendingPinFocus = useRef<string | null>(null)
  const preference = useModelPreferences()
  const pins = harnessKey ? preference.preferences.modelPins[harnessKey] ?? [] : []
  const defaultModel = currentModelId ? models.find(model => model.id === currentModelId) : models.find(model => model.isDefault)
  const activeModelId = value || defaultModel?.id || currentModelId || ''
  const selected = models.find(model => model.id === activeModelId)
  const label = selected?.name ?? (activeModelId || '默认模型')

  const triggerDisabled = disabled || (optionsDisabled && !autoApproveControl)
  const autoApproveEnabled = Boolean(autoApproveControl?.enabled)
  const hasAutoApprove = Boolean(autoApproveControl)
  const firstModeIndex = nativeOptions.findIndex(entry => classifyNativeOption(entry.option) === 'mode')

  const hasThoughtOption = nativeOptions.some(entry => classifyNativeOption(entry.option) === 'thought')
  const summaryParts: Array<{ id: string; role: NativeOptionRole; text: string }> = []
  for (const entry of nativeOptions) {
    const role = classifyNativeOption(entry.option)
    const text = choiceDisplayName(entry)
    if (!text) continue
    if (role === 'thought') {
      summaryParts.push({ id: entry.option.id, role, text })
    } else if (role === 'mode') {
      const isNonDefault = entry.value !== entry.option.currentValue || !DEFAULT_MODE_VALUES.has(entry.value.toLowerCase())
      if (isNonDefault || (!showModelList && !hasThoughtOption)) {
        summaryParts.push({ id: entry.option.id, role, text })
      }
    } else if (entry.value !== entry.option.currentValue || (!showModelList && summaryParts.length === 0)) {
      summaryParts.push({ id: entry.option.id, role, text })
    }
  }
  const hasNativeOptions = nativeOptions.length > 0
  const hasReasoningPanel = hasNativeOptions || settingsLoading || hasAutoApprove
  const baseAriaLabel = showModelList
    ? (summaryParts.length > 0 ? `模型 ${label} · ${summaryParts.map(part => part.text).join(' · ')}` : `模型 ${label}`)
    : (nativeOptions.map(entry => `${entry.option.name} ${choiceDisplayName(entry)}`).join(' · ') || '推理与设置')
  const triggerAriaLabel = autoApproveEnabled ? `${baseAriaLabel} · 已开启跳过审批` : baseAriaLabel
  const tooltipParts: string[] = []
  if (showModelList) tooltipParts.push(`模型：${label}`)
  for (const entry of nativeOptions) {
    tooltipParts.push(`${entry.option.name}：${choiceDisplayName(entry)}`)
  }
  if (autoApproveEnabled) {
    tooltipParts.push('跳过审批：已开启')
  }
  const tooltipContent = tooltipParts.join(' · ') || '模型与推理设置'
  const triggerIcon = showModelList
    ? <Cpu size={13} />
    : (nativeOptions[0] ? nativeOptionIcon(nativeOptions[0].option) : <SlidersHorizontal size={13} />)

  function closePicker(restoreFocus: boolean) {
    composingRef.current = false
    setOpen(false)
    preference.clearError()
    if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }

  const { host, position, prepareHost } = useFloatingPosition({ open, triggerRef: trigger, popupRef: popup, wrapperRef: wrapper, align: 'start', preferredSide: 'above', onClose: closePicker })
  const term = filterQuery.trim().toLowerCase()
  const matching = models.filter(model => !term || `${model.name} ${model.id} ${model.description ?? ''}`.toLowerCase().includes(term))
  const matchingById = new Map(matching.map(model => [model.id, model]))
  const pinSet = new Set(pins)
  const pinned = pins.flatMap(id => { const model = matchingById.get(id); return model ? [model] : [] })
  const ordinary = matching.filter(model => !pinSet.has(model.id))
  const unlistedActiveId = activeModelId && !selected ? activeModelId : ''
  const showUnlistedActive = Boolean(unlistedActiveId && (!term || unlistedActiveId.toLowerCase().includes(term)))

  useEffect(() => {
    if (prevHarnessKeyRef.current !== harnessKey) {
      prevHarnessKeyRef.current = harnessKey
      if (open) preference.clearError()
    }
  }, [harnessKey, open, preference])

  useEffect(() => {
    if (wasOpenRef.current && !open) {
      composingRef.current = false
      preference.clearError()
    }
    wasOpenRef.current = open
  }, [open, preference])

  useLayoutEffect(() => {
    if (!open || !position) return
    if (showModelList && !optionsDisabled) {
      search.current?.focus({ preventScroll: true })
    } else {
      const firstControl = popup.current?.querySelector<HTMLElement>(
        '.model-picker-slider-input:not(:disabled), .model-picker-segment.is-active:not(:disabled), .model-picker-segment:not(:disabled), .model-picker-auto-approve:not(:disabled)',
      )
      if (firstControl) firstControl.focus({ preventScroll: true })
      else if (showModelList) search.current?.focus({ preventScroll: true })
    }
  }, [open, Boolean(position), showModelList, optionsDisabled])

  useLayoutEffect(() => {
    if (!open) { pendingPinFocus.current = null; return }
    if (preference.busy || !pendingPinFocus.current) return
    const button = [...(popup.current?.querySelectorAll<HTMLButtonElement>('[data-pin-model]') ?? [])].find(element => element.dataset.pinModel === pendingPinFocus.current)
    if (button) { button.focus({ preventScroll: true }); pendingPinFocus.current = null }
  }, [open, preference.busy, preference.preferences])

  function reveal() {
    if (triggerDisabled) return
    composingRef.current = false
    setQuery('')
    setFilterQuery('')
    if (showModelList && preference.available && !preference.ready && !preference.loading) preference.reload()
    prepareHost()
    setOpen(true)
  }
  function choose(next: string) {
    if (optionsDisabled) return
    onChange(next)
    closePicker(true)
  }
  function navigate(event: KeyboardEvent) {
    if (composingRef.current || event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closePicker(true); return }
    const active = document.activeElement as HTMLElement | null
    if (active instanceof HTMLInputElement && active.type === 'range') return
    if (active?.classList.contains('model-picker-segment')) {
      const group = active.closest('.model-picker-segments')
      const segments = [...(group?.querySelectorAll<HTMLButtonElement>('.model-picker-segment:not(:disabled)') ?? [])]
      const segIndex = segments.indexOf(active as HTMLButtonElement)
      if (segments.length > 0 && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
        event.preventDefault()
        const delta = event.key === 'ArrowRight' ? 1 : -1
        const nextSeg = segments[(segIndex + delta + segments.length) % segments.length]
        nextSeg?.focus({ preventScroll: true })
      }
      return
    }
    if (!showModelList) return
    const options = [...(popup.current?.querySelectorAll<HTMLButtonElement>('[data-model-choice]:not(:disabled)') ?? [])]
    const pinFocused = Boolean(active?.classList.contains('model-pin-button'))
    const index = options.indexOf((pinFocused ? active?.closest('.model-picker-row')?.querySelector('[data-model-choice]') : active) as HTMLButtonElement)
    if (event.key === 'Enter' && document.activeElement === search.current) {
      event.preventDefault()
      event.stopPropagation()
      const target = term ? (popup.current?.querySelector<HTMLButtonElement>('[data-native-model-choice]:not(:disabled)') ?? options[0]) : options[0]
      target?.click()
      return
    }
    const next = event.key === 'Home' && (!query || document.activeElement !== search.current) ? 0 : event.key === 'End' && (!query || document.activeElement !== search.current) ? options.length - 1 : event.key === 'ArrowDown' ? (index + 1) % options.length : event.key === 'ArrowUp' ? index < 0 ? options.length - 1 : (index + options.length - 1) % options.length : -1
    if (next < 0 || !options[next]) return
    event.preventDefault(); const target = pinFocused ? options[next].closest('.model-picker-row')?.querySelector<HTMLButtonElement>('.model-pin-button') ?? options[next] : options[next]; target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest' })
  }
  function row(model: Model) {
    const isPinned = pins.includes(model.id)
    const isSelected = activeModelId === model.id
    return <div className="model-picker-row" key={model.id}>
      <button type="button" data-model-choice data-native-model-choice data-return-candidate={Boolean(term && model.id === (pinned[0] ?? ordinary[0])?.id)} aria-label={`选择模型 ${model.name}`} aria-pressed={isSelected} className="model-picker-choice" disabled={optionsDisabled} onClick={() => choose(model.id)}><span><strong>{model.name}</strong><small>{model.description ?? model.id}</small></span>{isSelected ? <Check size={14} aria-hidden="true" /> : null}</button>
      {harnessKey && preference.available ? <Tooltip content={isPinned ? '取消置顶' : '置顶'}><button type="button" className="model-pin-button" data-pin-model={model.id} aria-label={`${isPinned ? '取消置顶' : '置顶'}模型 ${model.name}`} aria-pressed={isPinned} disabled={!preference.ready || preference.busy} onClick={event => { event.stopPropagation(); pendingPinFocus.current = model.id; void preference.toggle(harnessKey, model.id) }}><Star size={15} fill={isPinned ? 'currentColor' : 'none'} aria-hidden="true" /></button></Tooltip> : null}
    </div>
  }
  function renderAutoApproveSwitch(nextToMode: boolean) {
    if (!autoApproveControl) return null
    const scopeHint = nextToMode ? '独立于左侧 Harness 原生模式' : '独立于原生模式'
    const tooltipText = autoApproveControl.enabled
      ? `已开启平台自动审批：AI Builder 平台将自动允许（allow）当前及后续权限请求，${scopeHint}`
      : `平台自动审批：由 AI Builder 平台自动回复允许（allow）工具与权限请求，${scopeHint}，随时可切换`
    return (
      <Tooltip content={tooltipText}>
        <button
          type="button"
          role="switch"
          aria-checked={autoApproveControl.enabled}
          aria-label="跳过审批"
          className={`model-picker-auto-approve${autoApproveControl.enabled ? ' is-active' : ''}`}
          disabled={autoApproveControl.disabled}
          onClick={() => autoApproveControl.onChange(!autoApproveControl.enabled)}
        >
          <ShieldOff size={12} aria-hidden="true" />
          <span>跳过审批</span>
          <span className="model-picker-switch-track" aria-hidden="true">
            <span className="model-picker-switch-thumb" />
          </span>
        </button>
      </Tooltip>
    )
  }
  function renderPlatformGroup(nextToMode: boolean, hasTopDivider = false) {
    if (!autoApproveControl) return null
    return (
      <div
        className={`model-picker-option-group model-picker-platform-group${nextToMode ? ' is-split' : ' is-standalone'}${hasTopDivider ? ' has-divider' : ''}`}
      >
        <div className="model-picker-option-head">
          <span className="model-picker-option-title">
            <span className="model-picker-option-icon" aria-hidden="true"><Shield size={12} /></span>
            <span className="model-picker-option-label">平台</span>
          </span>
        </div>
        {renderAutoApproveSwitch(nextToMode)}
      </div>
    )
  }
  return <div ref={wrapper} className={`choice-picker choice-picker-compact model-picker${hasNativeOptions ? ' has-native-options' : ''}`} data-compact-tier="model">
    <Tooltip content={tooltipContent} disabled={open}>
      <button
        ref={trigger}
        type="button"
        className="choice-picker-trigger"
        aria-label={triggerAriaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popupId : undefined}
        disabled={triggerDisabled}
        onClick={() => open ? closePicker(true) : reveal()}
        onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); reveal() } }}
      >
        <span className="choice-picker-trigger-icon" aria-hidden="true">{triggerIcon}</span>
        <span className="choice-picker-trigger-value model-picker-trigger-summary">
          {showModelList ? (
            <>
              <span className="model-picker-trigger-name">{label}</span>
              {summaryParts.map(part => (
                <span key={part.id} className="model-picker-trigger-suffix">
                  <span className="model-picker-trigger-sep" aria-hidden="true">·</span>
                  <span className={`model-picker-trigger-meta${part.role === 'mode' ? ' is-mode' : ''}`}>{part.text}</span>
                </span>
              ))}
            </>
          ) : (
            <span className="model-picker-trigger-name">
              {summaryParts.map(part => part.text).join(' · ') || nativeOptions[0]?.option.name || '推理设置'}
            </span>
          )}
          {autoApproveEnabled ? (
            <span className="model-picker-trigger-auto-approve">
              <ShieldOff size={11} aria-hidden="true" />
              <span>跳过审批</span>
            </span>
          ) : null}
        </span>
        <ChevronDown size={12} className="choice-picker-chevron" aria-hidden="true" />
      </button>
    </Tooltip>
    {open && host ? createPortal(<div ref={popup} id={popupId} role="dialog" aria-label={showModelList ? '选择模型' : '推理与运行设置'} className={`model-picker-popup${hasReasoningPanel ? ' has-reasoning-panel' : ''}`} style={{ position: 'fixed', left: position?.left ?? 0, top: position?.top ?? 0, maxWidth: position?.maxWidth ?? 'calc(100vw - 16px)', maxHeight: position?.maxHeight ?? 'calc(100dvh - 16px)', visibility: position ? 'visible' : 'hidden' }} onKeyDown={navigate}>
      {showModelList ? (
        <>
          <div className="model-picker-search">
            <Search size={14} aria-hidden="true" />
            <input
              ref={search}
              aria-label="搜索模型"
              value={query}
              placeholder="搜索名称或模型 ID…"
              onCompositionStart={() => { composingRef.current = true }}
              onCompositionEnd={event => {
                composingRef.current = false
                const next = event.currentTarget.value
                setQuery(next)
                setFilterQuery(next)
              }}
              onChange={event => {
                const next = event.target.value
                setQuery(next)
                if (!composingRef.current) setFilterQuery(next)
              }}
            />
          </div>
          <div className="model-picker-results">
            {showUnlistedActive ? <div className="model-picker-row"><button type="button" data-model-choice data-return-candidate={Boolean(term && !pinned.length && !ordinary.length)} className="model-picker-choice" aria-label={`选择模型 ${unlistedActiveId}`} aria-pressed disabled={optionsDisabled} onClick={() => choose(value || '')}><span><strong>{unlistedActiveId}</strong><small>当前会话模型</small></span><Check size={14} aria-hidden="true" /></button></div> : null}
            {pinned.length ? <div role="group" aria-label="置顶模型"><p className="model-picker-group-label">置顶</p>{pinned.map(row)}</div> : null}
            {ordinary.length ? <div role="group" aria-label="其他模型">{pinned.length ? <p className="model-picker-group-label">其他模型</p> : null}{ordinary.map(row)}</div> : null}
            {!matching.length && !showUnlistedActive ? <p className="model-picker-empty">没有匹配的模型。</p> : null}
          </div>
          {preference.error && harnessKey ? <div className="model-picker-warning" role="alert"><span>{preference.error}</span>{!preference.ready ? <Button variant="quiet" size="sm" onClick={preference.reload}>重试读取偏好</Button> : null}</div> : null}
        </>
      ) : null}
      {hasReasoningPanel ? (
        <div className={`model-picker-reasoning${showModelList ? ' has-divider' : ''}`} role="region" aria-label="推理与运行设置">
          {nativeOptions.map((entry, index) => {
            const role = classifyNativeOption(entry.option)
            const isThoughtSlider = role === 'thought' && entry.option.options.length >= 2
            const isSplitMode = index === firstModeIndex && Boolean(autoApproveControl)
            const matchedIndex = entry.option.options.findIndex(choice => choice.value === entry.value)
            const activeIndex = matchedIndex >= 0 ? matchedIndex : 0
            const activeChoice = entry.option.options[activeIndex]
            const maxIndex = Math.max(1, entry.option.options.length - 1)
            const pct = (activeIndex / maxIndex) * 100
            const group = (
              <div className={`model-picker-option-group${isSplitMode ? ' model-picker-mode-native' : ''}`} key={isSplitMode ? undefined : entry.option.id}>
                <div className="model-picker-option-head">
                  <span className="model-picker-option-title">
                    <span className="model-picker-option-icon" aria-hidden="true">{nativeOptionIcon(entry.option)}</span>
                    <span className="model-picker-option-label">{entry.option.name}</span>
                  </span>
                  {isThoughtSlider ? (
                    <span className="model-picker-option-value">{activeChoice?.name ?? entry.value}</span>
                  ) : null}
                </div>
                {isThoughtSlider ? (
                  <div
                    className={`model-picker-slider${optionsDisabled ? ' is-disabled' : ''}`}
                    role="group"
                    aria-label={entry.option.name}
                  >
                    <div className="model-picker-slider-track-wrap" style={{ '--slider-pct': `${pct}%` } as CSSProperties}>
                      <input
                        type="range"
                        className="model-picker-slider-input"
                        min={0}
                        max={entry.option.options.length - 1}
                        step={1}
                        value={activeIndex}
                        disabled={optionsDisabled}
                        aria-label={entry.option.name}
                        aria-valuetext={activeChoice?.name ?? entry.value}
                        onChange={event => {
                          const nextChoice = entry.option.options[Number(event.target.value)]
                          if (nextChoice && nextChoice.value !== entry.value) entry.onChange(nextChoice.value)
                        }}
                      />
                      <div className="model-picker-slider-rail" aria-hidden="true">
                        <div className="model-picker-slider-fill" />
                        {entry.option.options.map((choice, idx) => (
                          <span
                            key={choice.value}
                            className={`model-picker-slider-stop${idx <= activeIndex ? ' is-filled' : ''}${idx === activeIndex ? ' is-current' : ''}`}
                            style={{ left: `${(idx / maxIndex) * 100}%` }}
                          />
                        ))}
                        <div className="model-picker-slider-thumb" />
                      </div>
                    </div>
                    <div className="model-picker-slider-labels">
                      {entry.option.options.map((choice, idx) => {
                        const isActive = idx === activeIndex
                        const labelBtn = (
                          <button
                            key={choice.value}
                            type="button"
                            className={`model-picker-slider-label${isActive ? ' is-active' : ''}`}
                            aria-pressed={isActive}
                            disabled={optionsDisabled}
                            onClick={() => entry.onChange(choice.value)}
                          >
                            {choice.name}
                          </button>
                        )
                        return choice.description ? <Tooltip key={choice.value} content={choice.description}>{labelBtn}</Tooltip> : labelBtn
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="model-picker-segments" role="group" aria-label={entry.option.name}>
                    {entry.option.options.map(choice => {
                      const isActive = entry.value === choice.value
                      const btn = (
                        <button
                          key={choice.value}
                          type="button"
                          className={`model-picker-segment${isActive ? ' is-active' : ''}`}
                          aria-pressed={isActive}
                          disabled={optionsDisabled}
                          onClick={() => entry.onChange(choice.value)}
                        >
                          {choice.name}
                        </button>
                      )
                      return choice.description ? <Tooltip key={choice.value} content={choice.description}>{btn}</Tooltip> : btn
                    })}
                  </div>
                )}
              </div>
            )
            if (isSplitMode) {
              return (
                <div className="model-picker-mode-split" key={entry.option.id}>
                  {group}
                  {renderPlatformGroup(true)}
                </div>
              )
            }
            return group
          })}
          {!hasNativeOptions && settingsLoading ? (
            <div className="model-picker-reasoning-loading">
              <span className="text-shimmer">正在读取推理设置…</span>
            </div>
          ) : null}
          {autoApproveControl && firstModeIndex < 0 ? renderPlatformGroup(false, hasNativeOptions || settingsLoading) : null}
        </div>
      ) : null}
    </div>, host) : null}
  </div>
}
