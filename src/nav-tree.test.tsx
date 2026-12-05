import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { NavTree, NavTreeItem } from './nav-tree'

describe('NavTree', () => {
  it('keeps selection and expansion on separate click targets', () => {
    const select = vi.fn()
    const toggle = vi.fn()
    render(
      <NavTree label="资源">
        <NavTreeItem label="项目" selected onSelect={select} expandable onToggle={toggle} />
      </NavTree>,
    )

    const main = screen.getByRole('button', { name: '项目' })
    const twistie = screen.getByRole('button', { name: '展开 项目' })
    expect(main.getAttribute('aria-current')).toBe('page')
    expect(main.hasAttribute('aria-expanded')).toBe(false)
    expect(twistie.tabIndex).toBe(0)

    fireEvent.click(twistie)
    expect(toggle).toHaveBeenCalledOnce()
    expect(select).not.toHaveBeenCalled()

    fireEvent.click(main)
    expect(select).toHaveBeenCalledOnce()
    expect(toggle).toHaveBeenCalledOnce()

    fireEvent.doubleClick(main)
    expect(toggle).toHaveBeenCalledTimes(2)
  })

  it('puts the group toggle on the main button without marking it as the current page', () => {
    const toggle = vi.fn()
    const { container } = render(
      <NavTree label="资源">
        <NavTreeItem label="目录" selected expandable expanded onToggle={toggle}>
          <NavTreeItem label="条目" onSelect={vi.fn()} />
        </NavTreeItem>
      </NavTree>,
    )

    const main = screen.getByRole('button', { name: '目录' })
    expect(main.getAttribute('aria-expanded')).toBe('true')
    expect(main.querySelector('span.nav-tree-twistie.is-decorative')).toBeTruthy()
    expect(container.querySelector('button.nav-tree-twistie, [aria-current="page"]')).toBeNull()
    fireEvent.click(main)
    expect(toggle).toHaveBeenCalledOnce()
  })

  it('supports a standalone item including tooltip and nested content', () => {
    const select = vi.fn()
    const toggle = vi.fn()
    const { container } = render(
      <NavTreeItem label="分支" tooltip="分支详情" onSelect={select} expandable expanded onToggle={toggle}>
        <NavTreeItem label="子项" tooltip="子项详情" onSelect={vi.fn()} />
      </NavTreeItem>,
    )

    const main = screen.getByRole('button', { name: '分支' })
    expect(main.getAttribute('data-tooltip')).toBe('分支详情')
    expect(screen.getByRole('button', { name: '子项' })).toBeTruthy()
    expect(container.querySelector('[title]')).toBeNull()
    fireEvent.click(main)
    fireEvent.click(screen.getByRole('button', { name: '收起 分支' }))
    expect(select).toHaveBeenCalledOnce()
    expect(toggle).toHaveBeenCalledOnce()
  })

  it.each(['navigation', 'tree'] as const)('navigates and activates items by keyboard in %s mode', (semantics) => {
    const select = vi.fn()
    function Example() {
      const [expanded, setExpanded] = useState(false)
      return (
        <NavTree label="资源" semantics={semantics}>
          <NavTreeItem label="分支" tooltip="分支详情" expandable expanded={expanded} onToggle={() => setExpanded(value => !value)}>
            <NavTreeItem label="子项" onSelect={select} />
          </NavTreeItem>
          <NavTreeItem label="末项" tooltip="末项详情" onSelect={select} />
        </NavTree>
      )
    }
    const { container } = render(<Example />)
    const role = semantics === 'tree' ? 'treeitem' : 'button'
    const branch = screen.getByRole(role, { name: '分支' })
    const last = screen.getByRole(role, { name: '末项' })

    if (semantics === 'tree') {
      expect(screen.getByRole('tree', { name: '资源' })).toBeTruthy()
      expect(last.tabIndex).toBe(-1)
    }
    expect(branch.tabIndex).toBe(0)
    branch.focus()
    fireEvent.keyDown(branch, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(branch)
    fireEvent.keyDown(branch, { key: 'End' })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(last, { key: 'Home' })
    expect(document.activeElement).toBe(branch)

    fireEvent.keyDown(branch, { key: 'ArrowRight' })
    expect(branch.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(branch)
    const child = screen.getByRole(role, { name: '子项' })
    fireEvent.keyDown(branch, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(child)
    if (semantics === 'tree') {
      expect(branch.tabIndex).toBe(-1)
      expect(child.tabIndex).toBe(0)
      expect(child.getAttribute('aria-level')).toBe('2')
      expect(branch.getAttribute('aria-owns')).toBe(screen.getByRole('group').id)
    }
    fireEvent.keyDown(child, { key: 'Enter' })
    expect(select).toHaveBeenCalledOnce()
    fireEvent.keyDown(child, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(branch)
    fireEvent.keyDown(branch, { key: 'ArrowLeft' })
    expect(branch.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole(role, { name: '子项' })).toBeNull()

    fireEvent.keyDown(branch, { key: ' ' })
    expect(branch.getAttribute('aria-expanded')).toBe('true')
    expect(select).toHaveBeenCalledOnce()
    if (semantics === 'tree') {
      fireEvent.keyDown(branch, { key: 'End' })
      fireEvent.keyDown(last, { key: ' ' })
      expect(select).toHaveBeenCalledTimes(2)
    }
    expect(container.querySelector('[title]')).toBeNull()
  })
})
