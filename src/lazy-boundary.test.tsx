import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LazyBoundary } from './lazy-boundary'

describe('LazyBoundary', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('catches chunk load failures without crashing the app and recovers on retry', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let shouldFail = true

    function FlakyModule() {
      if (shouldFail) {
        throw new Error('Failed to fetch dynamically imported module: /assets/memory.js')
      }
      return <div>模块已恢复</div>
    }

    render(
      <LazyBoundary fallback={<div>加载中…</div>} label="知识库">
        <FlakyModule />
      </LazyBoundary>,
    )

    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('知识库加载失败')).toBeTruthy()
    expect(screen.getByText(/刚发布了新版本或网络短暂波动/)).toBeTruthy()

    shouldFail = false
    fireEvent.click(screen.getByRole('button', { name: '重新加载模块' }))
    expect(screen.getByText('模块已恢复')).toBeTruthy()
  })
})
