import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Cpu, Search, Star } from 'lucide-react'
import type { Model } from './types'
import { Button, Tooltip, useFloatingPosition } from './ui'
import { useModelPreferences } from './model-preferences'
import './model-picker.css'

const defaultValue = '__harness_default__'
export function ModelPicker({ models, value, onChange, harnessKey, currentModelId, disabled = false }: { models: readonly Model[]; value: string; onChange: (value: string) => void; harnessKey?: string; currentModelId?: string; disabled?: boolean }) {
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
  const selected = models.find(model => model.id === value)
  const defaultLabel = defaultModel ? `${currentModelId ? '当前' : '原生默认'} · ${defaultModel.name}` : currentModelId ? `当前 · ${currentModelId}` : '原生默认'
  const label = value ? selected?.name ?? value : defaultLabel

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
  const defaultSearchText = `${defaultLabel} ${currentModelId ? '当前' : '原生默认'} ${defaultModel ? `${defaultModel.name} ${defaultModel.id}` : currentModelId ?? ''}`.toLowerCase()
  const showDefault = !term || defaultSearchText.includes(term)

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

  useLayoutEffect(() => { if (open && position) search.current?.focus({ preventScroll: true }) }, [open, Boolean(position)])
  useLayoutEffect(() => {
    if (!open) { pendingPinFocus.current = null; return }
    if (preference.busy || !pendingPinFocus.current) return
    const button = [...(popup.current?.querySelectorAll<HTMLButtonElement>('[data-pin-model]') ?? [])].find(element => element.dataset.pinModel === pendingPinFocus.current)
    if (button) { button.focus({ preventScroll: true }); pendingPinFocus.current = null }
  }, [open, preference.busy, preference.preferences])

  function reveal() {
    if (disabled) return
    composingRef.current = false
    setQuery('')
    setFilterQuery('')
    if (preference.available && !preference.ready && !preference.loading) preference.reload()
    prepareHost()
    setOpen(true)
  }
  function choose(next: string) {
    onChange(next === defaultValue ? '' : next)
    closePicker(true)
  }
  function navigate(event: KeyboardEvent) {
    if (composingRef.current || event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closePicker(true); return }
    const options = [...(popup.current?.querySelectorAll<HTMLButtonElement>('[data-model-choice]') ?? [])]
    const active = document.activeElement as HTMLElement | null
    const pinFocused = Boolean(active?.classList.contains('model-pin-button'))
    const index = options.indexOf((pinFocused ? active?.closest('.model-picker-row')?.querySelector('[data-model-choice]') : active) as HTMLButtonElement)
    if (event.key === 'Enter' && document.activeElement === search.current) {
      event.preventDefault()
      event.stopPropagation()
      const target = term ? (popup.current?.querySelector<HTMLButtonElement>('[data-native-model-choice]') ?? options[0]) : options[0]
      target?.click()
      return
    }
    const next = event.key === 'Home' && (!query || document.activeElement !== search.current) ? 0 : event.key === 'End' && (!query || document.activeElement !== search.current) ? options.length - 1 : event.key === 'ArrowDown' ? (index + 1) % options.length : event.key === 'ArrowUp' ? index < 0 ? options.length - 1 : (index + options.length - 1) % options.length : -1
    if (next < 0 || !options[next]) return
    event.preventDefault(); const target = pinFocused ? options[next].closest('.model-picker-row')?.querySelector<HTMLButtonElement>('.model-pin-button') ?? options[next] : options[next]; target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest' })
  }
  function row(model: Model) {
    const isPinned = pins.includes(model.id)
    return <div className="model-picker-row" key={model.id}>
      <button type="button" data-model-choice data-native-model-choice data-return-candidate={Boolean(term && model.id === (pinned[0] ?? ordinary[0])?.id)} aria-label={`选择模型 ${model.name}`} aria-pressed={value === model.id} className="model-picker-choice" onClick={() => choose(model.id)}><span><strong>{model.name}</strong><small>{model.description ?? model.id}</small></span>{value === model.id ? <Check size={14} aria-hidden="true" /> : null}</button>
      {harnessKey && preference.available ? <Tooltip content={isPinned ? '取消置顶' : '置顶'}><button type="button" className="model-pin-button" data-pin-model={model.id} aria-label={`${isPinned ? '取消置顶' : '置顶'}模型 ${model.name}`} aria-pressed={isPinned} disabled={!preference.ready || preference.busy} onClick={event => { event.stopPropagation(); pendingPinFocus.current = model.id; void preference.toggle(harnessKey, model.id) }}><Star size={15} fill={isPinned ? 'currentColor' : 'none'} aria-hidden="true" /></button></Tooltip> : null}
    </div>
  }
  return <div ref={wrapper} className="choice-picker choice-picker-compact model-picker" data-compact-tier="model">
    <Tooltip content={`模型：${label}`} disabled={open}>
      <button ref={trigger} type="button" className="choice-picker-trigger" aria-label={`模型 ${label}`} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popupId : undefined} disabled={disabled} onClick={() => open ? closePicker(true) : reveal()} onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); reveal() } }}><span className="choice-picker-trigger-icon" aria-hidden="true"><Cpu size={13} /></span><span className="choice-picker-trigger-value">{label}</span><ChevronDown size={12} className="choice-picker-chevron" aria-hidden="true" /></button>
    </Tooltip>
    {open && host ? createPortal(<div ref={popup} id={popupId} role="dialog" aria-label="选择模型" className="model-picker-popup" style={{ position: 'fixed', left: position?.left ?? 0, top: position?.top ?? 0, maxWidth: position?.maxWidth ?? 'calc(100vw - 16px)', maxHeight: position?.maxHeight ?? 'calc(100dvh - 16px)', visibility: position ? 'visible' : 'hidden' }} onKeyDown={navigate}>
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
        {showDefault ? <div className="model-picker-row"><button type="button" data-model-choice data-return-candidate={Boolean(term && !pinned.length && !ordinary.length)} className="model-picker-choice" aria-label={`选择${currentModelId ? '当前原生配置' : defaultModel ? `原生默认 ${defaultModel.name}` : '原生默认'}`} aria-pressed={!value} onClick={() => choose(defaultValue)}><span><strong>{defaultLabel}</strong><small>{currentModelId ? '保持当前原生会话设置' : '使用 Harness 原生默认配置'}</small></span>{!value ? <Check size={14} /> : null}</button></div> : null}
        {pinned.length ? <div role="group" aria-label="置顶模型"><p className="model-picker-group-label">置顶</p>{pinned.map(row)}</div> : null}
        {ordinary.length ? <div role="group" aria-label="其他模型">{pinned.length ? <p className="model-picker-group-label">其他模型</p> : null}{ordinary.map(row)}</div> : null}
        {!matching.length && !showDefault ? <p className="model-picker-empty">没有匹配的模型。</p> : null}
      </div>
      {preference.error && harnessKey ? <div className="model-picker-warning" role="alert"><span>{preference.error}</span>{!preference.ready ? <Button variant="quiet" size="sm" onClick={preference.reload}>重试读取偏好</Button> : null}</div> : null}
    </div>, host) : null}
  </div>
}
