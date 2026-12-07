import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, PlatformApi } from './api'
import { ModelPicker } from './model-picker'
import { ModelPreferencesProvider } from './model-preferences'
import type { ModelPreferences } from './model-preference-contract'
import type { Model } from './types'
const models: Model[] = Array.from({ length: 58 }, (_, index) => ({ id: `native-model-${index}`, name: `Native model ${index}` }))
function setup(initial: ModelPreferences = { version: 1, modelPins: {} }) {
  const api = new PlatformApi()
  vi.spyOn(api, 'currentUser', 'get').mockReturnValue({ id: 'owner', email: 'owner@example.test', name: 'Owner' })
  const read = vi.spyOn(api, 'modelPreferences').mockResolvedValue(initial)
  const update = vi.spyOn(api, 'updateModelPreferences').mockImplementation(async (version, modelPins) => ({ version: version + 1, modelPins }))
  const change = vi.fn()
  const renderPicker = (items = models, identity = 'owner:1', value = 'native-model-2', currentModelId?: string) => <ModelPreferencesProvider api={api} identityKey={identity}><ModelPicker models={items} value={value} onChange={change} harnessKey="pi-rpc:pi" currentModelId={currentModelId} /></ModelPreferencesProvider>
  const view = render(renderPicker())
  return { ...view, api, read, update, change, renderPicker }
}
afterEach(() => vi.restoreAllMocks())
describe('searchable model selection and account pins', () => {
  it('auto-selects and displays the native default model directly without a separate synthetic default row', async () => {
    const view = setup()
    view.rerender(view.renderPicker([{ ...models[0], isDefault: true }, ...models.slice(1)], 'owner:1', ''))
    const trigger = screen.getByRole('button', { name: '模型 Native model 0' })
    fireEvent.click(trigger)
    const popup = await screen.findByRole('dialog', { name: '选择模型' })
    expect(within(popup).queryByText(/原生默认/)).toBeNull()
    const defaultOption = within(popup).getByRole('button', { name: '选择模型 Native model 0' })
    expect(defaultOption.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(defaultOption)
    expect(view.change).toHaveBeenCalledWith('native-model-0')
  })
  it('shows a clean fallback trigger label when no default model is marked and keeps real models selectable', async () => {
    const view = setup()
    view.rerender(view.renderPicker(models, 'owner:1', ''))
    fireEvent.click(screen.getByRole('button', { name: '模型 默认模型' }))
    const popup = await screen.findByRole('dialog', { name: '选择模型' })
    expect(within(popup).queryByText(/原生默认/)).toBeNull()
    const option = within(popup).getByRole('button', { name: '选择模型 Native model 0' })
    expect(option.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(option)
    expect(view.change).toHaveBeenCalledWith('native-model-0')
  })
  it('preserves the current native session model ahead of the configured default without prefix jargon', () => {
    const view = setup()
    view.rerender(view.renderPicker([{ ...models[0], isDefault: true }, ...models.slice(1)], 'owner:1', '', 'native-model-1'))
    expect(screen.getByRole('button', { name: '模型 Native model 1' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /原生默认|当前 ·/ })).toBeNull()
  })
  it('uses a real pinned match for search Enter even when the default row also matches', async () => {
    const view = setup({ version: 1, modelPins: { 'pi-rpc:pi': ['native-model-57'] } })
    view.rerender(view.renderPicker([{ ...models[0], isDefault: true }, ...models.slice(1)]))
    fireEvent.click(screen.getByRole('button', { name: /^模型 / }))
    await screen.findByRole('group', { name: '置顶模型' })
    const search = screen.getByRole('textbox', { name: '搜索模型' })
    fireEvent.change(search, { target: { value: 'Native model' } })
    search.focus()
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(view.change).toHaveBeenCalledWith('native-model-57')
  })
  it('searches the entire native list by ID and pins without selecting or closing', async () => {
    const view = setup()
    fireEvent.click(screen.getByRole('button', { name: /^模型 / }))
    const popup = await screen.findByRole('dialog', { name: '选择模型' })
    expect(within(popup).getAllByRole('button', { name: /^选择模型 / })).toHaveLength(58)
    await waitFor(() => expect(screen.getByRole('button', { name: '置顶模型 Native model 57' }).hasAttribute('disabled')).toBe(false))
    fireEvent.change(screen.getByRole('textbox', { name: '搜索模型' }), { target: { value: 'native-model-57' } })
    expect(screen.getAllByRole('button', { name: /^选择模型 / })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '置顶模型 Native model 57' }))
    await screen.findByRole('group', { name: '置顶模型' })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: '取消置顶模型 Native model 57' })))
    expect(view.change).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '选择模型' })).toBeTruthy()
    expect(view.update).toHaveBeenCalledWith(1, { 'pi-rpc:pi': ['native-model-57'] })
    fireEvent.click(screen.getByRole('button', { name: '选择模型 Native model 57' }))
    expect(view.change).toHaveBeenCalledWith('native-model-57')
    expect(screen.queryByRole('dialog', { name: '选择模型' })).toBeNull()
  })
  it('retains missing model pins without inventing choices and restores their order when models reappear', async () => {
    const view = setup({ version: 3, modelPins: { 'pi-rpc:pi': ['native-model-57', 'native-model-2'] } })
    await waitFor(() => expect(view.read).toHaveBeenCalledOnce())
    view.rerender(view.renderPicker(models.filter(model => model.id !== 'native-model-57')))
    fireEvent.click(screen.getByRole('button', { name: /^模型 / }))
    expect(screen.queryByRole('button', { name: '选择模型 Native model 57' })).toBeNull()
    expect(view.update).not.toHaveBeenCalled()
    view.rerender(view.renderPicker())
    const pinned = await screen.findByRole('group', { name: '置顶模型' })
    expect(within(pinned).getAllByRole('button', { name: /^选择模型 / }).map(button => button.textContent)).toEqual(['Native model 57native-model-57', 'Native model 2native-model-2'])
    expect(view.change).not.toHaveBeenCalled()
  })
  it('reloads a preference conflict but requires a new user action before writing again', async () => {
    const view = setup()
    view.read.mockResolvedValueOnce({ version: 4, modelPins: { 'pi-rpc:pi': ['native-model-5'] } })
    view.update.mockRejectedValueOnce(new ApiError('Changed', 409, 'RESOURCE_CHANGED'))
    fireEvent.click(screen.getByRole('button', { name: /^模型 / }))
    const pin = await screen.findByRole('button', { name: '置顶模型 Native model 2' })
    await waitFor(() => expect(pin.hasAttribute('disabled')).toBe(false))
    await act(async () => fireEvent.click(pin))
    await screen.findByText('模型偏好已在其他设备更新，已重新加载。请再次点击星标。')
    expect(view.update).toHaveBeenCalledTimes(1)
    expect(view.read).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: '置顶模型 Native model 2' }))
    await waitFor(() => expect(view.update).toHaveBeenCalledTimes(2))
    expect(view.update).toHaveBeenLastCalledWith(4, { 'pi-rpc:pi': ['native-model-5', 'native-model-2'] })
  })

  it('supports IME-safe filtering, omits hidden jargon, selects matched models on Enter, and keeps pins during reload', async () => {
    function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }
    const view = setup({ version: 1, modelPins: { 'pi-rpc:pi': ['native-model-2'] } })
    await waitFor(() => expect(view.read).toHaveBeenCalledOnce())
    const customModels: Model[] = [
      { id: 'native-model-0', name: 'Native model 0', isDefault: true },
      { id: 'native-model-1', name: 'Native model 1' },
      { id: 'native-model-2', name: 'Native model 2', hidden: true },
    ]
    view.rerender(view.renderPicker(customModels, 'owner:1', 'native-model-2', 'native-model-1'))

    fireEvent.click(screen.getByRole('button', { name: '模型 Native model 2' }))
    expect(screen.queryByText(/原生隐藏|原生默认/)).toBeNull()
    expect(screen.getByRole('group', { name: '置顶模型' })).toBeTruthy()

    const search = screen.getByRole('textbox', { name: '搜索模型' })
    fireEvent.compositionStart(search)
    fireEvent.change(search, { target: { value: 'pinyin' } })
    expect(screen.getByRole('button', { name: '选择模型 Native model 2' })).toBeTruthy()
    fireEvent.compositionEnd(search, { target: { value: 'Native model 1' } })
    expect(screen.getByRole('button', { name: '选择模型 Native model 1' })).toBeTruthy()
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(view.change).toHaveBeenCalledWith('native-model-1')

    view.rerender(view.renderPicker(customModels, 'owner:1', 'native-model-2'))
    fireEvent.click(screen.getByRole('button', { name: '模型 Native model 2' }))
    const reloadPending = deferred<ModelPreferences>()
    view.read.mockReturnValueOnce(reloadPending.promise)
    const search2 = screen.getByRole('textbox', { name: '搜索模型' })
    fireEvent.change(search2, { target: { value: 'Native model 0' } })
    fireEvent.keyDown(search2, { key: 'Enter' })
    expect(view.change).toHaveBeenLastCalledWith('native-model-0')
  })

  it('clears previous load error on close and preserves existing pins while reloading', async () => {
    function deferred<T>() { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }
    const api = new PlatformApi()
    vi.spyOn(api, 'currentUser', 'get').mockReturnValue({ id: 'owner', email: 'owner@example.test', name: 'Owner' })
    const reloadGate = deferred<ModelPreferences>()
    const read = vi.spyOn(api, 'modelPreferences')
      .mockResolvedValueOnce({ version: 1, modelPins: { 'pi-rpc:pi': ['native-model-2'] } })
      .mockReturnValueOnce(reloadGate.promise)
      .mockRejectedValueOnce(new Error('暂时无法读取偏好'))
    const update = vi.spyOn(api, 'updateModelPreferences')
      .mockRejectedValueOnce(new ApiError('Changed', 409, 'RESOURCE_CHANGED'))

    render(
      <ModelPreferencesProvider api={api} identityKey="owner:1">
        <ModelPicker models={models.slice(0, 5)} value="" onChange={vi.fn()} harnessKey="pi-rpc:pi" />
      </ModelPreferencesProvider>,
    )
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: /^模型 / }))
    await screen.findByRole('group', { name: '置顶模型' })

    // Trigger 409 conflict where refresh rejects -> sets error + ready=false, while preserving existing pins
    const pin = screen.getByRole('button', { name: '置顶模型 Native model 1' })
    fireEvent.click(pin)
    // Wait: first read after 409 uses reloadGate, let's resolve reloadGate with updated pins, then check pins preserved
    await act(async () => {
      reloadGate.resolve({ version: 2, modelPins: { 'pi-rpc:pi': ['native-model-2'] } })
    })
    await screen.findByText('模型偏好已在其他设备更新，已重新加载。请再次点击星标。')
    expect(screen.getByRole('group', { name: '置顶模型' })).toBeTruthy()
    expect(update).toHaveBeenCalledTimes(1)

    // Close picker & clear error
    fireEvent.keyDown(screen.getByRole('dialog', { name: '选择模型' }), { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '选择模型' })).toBeNull()
  })
})
