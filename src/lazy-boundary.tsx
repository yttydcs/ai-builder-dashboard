import { Component, Suspense } from 'react'
import type { ErrorInfo, ReactNode } from 'react'
import { AlertTriangle, RotateCw } from 'lucide-react'
import { Button } from './ui'

type LazyErrorBoundaryProps = {
  children: ReactNode
  label?: string
  compact?: boolean
}

type LazyErrorBoundaryState = {
  error: Error | null
  retryKey: number
}

function isChunkLoadError(error: Error | null): boolean {
  if (!error) return false
  const msg = `${error.name} ${error.message}`.toLowerCase()
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('loading chunk') ||
    msg.includes('chunkloaderror') ||
    msg.includes('unable to preload css')
  )
}

export class LazyErrorBoundary extends Component<LazyErrorBoundaryProps, LazyErrorBoundaryState> {
  state: LazyErrorBoundaryState = { error: null, retryKey: 0 }

  static getDerivedStateFromError(error: Error): Partial<LazyErrorBoundaryState> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[LazyErrorBoundary]', error, info.componentStack)
  }

  private handleRetry = () => {
    this.setState((prev) => ({ error: null, retryKey: prev.retryKey + 1 }))
  }

  private handleReload = () => {
    window.location.reload()
  }

  render() {
    const { error, retryKey } = this.state
    if (error) {
      const chunkError = isChunkLoadError(error)
      const heading = this.props.label
        ? `${this.props.label}加载失败`
        : chunkError
          ? '页面资源已更新或加载中断'
          : '模块加载失败'
      const detail = chunkError
        ? '可能是刚发布了新版本或网络短暂波动，可先重试当前模块，或刷新页面拉取最新资源。'
        : error.message || '发生了意外错误，可尝试重新加载该模块。'

      return (
        <div
          className={`lazy-error-fallback${this.props.compact ? ' is-compact' : ''}`}
          role="alert"
        >
          <div className="lazy-error-card">
            <div className="lazy-error-head">
              <AlertTriangle size={16} aria-hidden="true" />
              <strong>{heading}</strong>
            </div>
            <p className="lazy-error-detail">{detail}</p>
            <div className="lazy-error-actions">
              <Button variant="primary" size="sm" onClick={this.handleRetry}>
                <RotateCw size={13} aria-hidden="true" />
                重新加载模块
              </Button>
              <Button variant="default" size="sm" onClick={this.handleReload}>
                刷新页面
              </Button>
            </div>
          </div>
        </div>
      )
    }

    return <div key={retryKey} style={{ display: 'contents' }}>{this.props.children}</div>
  }
}

export function LazyBoundary({
  fallback,
  label,
  compact,
  children,
}: {
  fallback: ReactNode
  label?: string
  compact?: boolean
  children: ReactNode
}) {
  return (
    <LazyErrorBoundary label={label} compact={compact}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </LazyErrorBoundary>
  )
}
