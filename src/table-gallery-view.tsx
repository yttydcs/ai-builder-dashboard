import { useEffect, useMemo, useRef } from 'react'
import { Columns2, Expand, ImageOff, Loader2, Maximize2, Minimize2, Plus } from 'lucide-react'
import {
  extractImageRefs,
  formatCellDisplayText,
  optionColorStyle,
  resolveTableImageUrl,
} from './table-contract'
import type {
  PublicTableAssetScope,
  TableColumn,
  TableNumberFormat,
  TableRow,
  TableSummary,
} from './table-contract'
import type { GalleryCardSize, GalleryImageFit } from './table-layout-helpers'
import { Button, Tooltip } from './ui'

export type TableGalleryPublicScopeBase = Omit<PublicTableAssetScope, 'rowId'>

type SelectBadge = {
  key: string
  label: string
  color?: string
}

function collectSelectBadges(
  row: TableRow,
  columns: readonly TableColumn[],
  maxBadges = 4,
): SelectBadge[] {
  const badges: SelectBadge[] = []
  for (const col of columns) {
    if (badges.length >= maxBadges) break
    if (col.type !== 'single_select' && col.type !== 'multi_select') continue
    const raw = row.cells[col.id]
    if (raw === undefined || raw === null || raw === '') continue
    const options = col.config.options ?? []
    const ids = col.type === 'multi_select'
      ? (Array.isArray(raw) ? raw.map((item) => String(item)) : [])
      : [String(raw)]
    for (const id of ids) {
      if (badges.length >= maxBadges) break
      const opt = options.find((item) => item.id === id || item.label === id)
      const label = opt?.label ?? id
      if (!label) continue
      badges.push({ key: `${col.id}:${id}`, label, color: opt?.color })
    }
  }
  return badges
}

function collectSummaryFields(
  row: TableRow,
  columns: readonly TableColumn[],
  primaryColId: string,
  numberFormats: Readonly<Record<string, TableNumberFormat>>,
  maxFields = 2,
): Array<{ colId: string; name: string; value: string; isLong: boolean }> {
  const result: Array<{ colId: string; name: string; value: string; isLong: boolean }> = []
  for (const col of columns) {
    if (result.length >= maxFields) break
    if (col.id === primaryColId) continue
    if (
      col.type === 'image' ||
      col.type === 'attachment' ||
      col.type === 'single_select' ||
      col.type === 'multi_select'
    ) {
      continue
    }
    const text = formatCellDisplayText(col, row.cells[col.id], numberFormats[col.id])
    if (!text.trim()) continue
    result.push({
      colId: col.id,
      name: col.name,
      value: text.trim(),
      isLong: col.type === 'long_text' || text.trim().length > 48,
    })
  }
  return result
}

export function TableGalleryView({
  origin,
  table,
  rows,
  visibleColumns,
  allColumns,
  numberFormats,
  effectiveTotal,
  loading,
  loadingMore,
  hasActiveFilters,
  canWriteRows,
  isPublic,
  publicScopeBase,
  selectedRowIds,
  coverColumnId,
  compareEnabled,
  compareColumnId,
  cardSize,
  imageFit,
  onCoverColumnChange,
  onCompareToggle,
  onCompareColumnChange,
  onCardSizeChange,
  onImageFitChange,
  onToggleRowSelect,
  onOpenRowDrawer,
  onOpenLightbox,
  onLoadMore,
  onAppendRow,
}: {
  origin: string
  table: TableSummary
  rows: readonly TableRow[]
  visibleColumns: readonly TableColumn[]
  allColumns: readonly TableColumn[]
  numberFormats: Readonly<Record<string, TableNumberFormat>>
  effectiveTotal: number
  loading: boolean
  loadingMore?: boolean
  hasActiveFilters: boolean
  canWriteRows: boolean
  isPublic: boolean
  publicScopeBase?: TableGalleryPublicScopeBase
  selectedRowIds: ReadonlySet<string>
  coverColumnId?: string
  compareEnabled: boolean
  compareColumnId?: string
  cardSize: GalleryCardSize
  imageFit: GalleryImageFit
  onCoverColumnChange: (colId: string) => void
  onCompareToggle: (enabled: boolean) => void
  onCompareColumnChange: (colId: string) => void
  onCardSizeChange: (size: GalleryCardSize) => void
  onImageFitChange: (fit: GalleryImageFit) => void
  onToggleRowSelect: (rowId: string, checked: boolean) => void
  onOpenRowDrawer: (rowId: string) => void
  onOpenLightbox: (payload: { refs: string[]; index: number; columnName: string; rowId: string }) => void
  onLoadMore?: () => void
  onAppendRow?: () => void
}) {
  const sentinelRef = useRef<HTMLDivElement>(null)
  const imageColumns = useMemo(
    () => allColumns.filter((col) => col.type === 'image'),
    [allColumns],
  )
  const primaryCol = useMemo(
    () => allColumns.find((col) => col.id === table.primaryColId) ?? visibleColumns[0] ?? allColumns[0],
    [allColumns, table.primaryColId, visibleColumns],
  )
  const coverCol = useMemo(
    () => imageColumns.find((col) => col.id === coverColumnId) ?? imageColumns[0],
    [imageColumns, coverColumnId],
  )
  const compareCandidates = useMemo(
    () => imageColumns.filter((col) => col.id !== coverCol?.id),
    [imageColumns, coverCol?.id],
  )
  const compareCol = useMemo(
    () => compareCandidates.find((col) => col.id === compareColumnId) ?? compareCandidates[0],
    [compareCandidates, compareColumnId],
  )
  const showCompare = Boolean(compareEnabled && coverCol && compareCol)
  const hasMore = rows.length < effectiveTotal

  useEffect(() => {
    if (!hasMore || !onLoadMore || typeof IntersectionObserver === 'undefined') return
    const node = sentinelRef.current
    if (!node) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          onLoadMore()
        }
      },
      { rootMargin: '240px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, onLoadMore, rows.length])

  const buildPublicScope = (rowId: string): PublicTableAssetScope | undefined =>
    publicScopeBase ? { ...publicScopeBase, rowId } : undefined

  const renderImageSlot = (
    row: TableRow,
    col: TableColumn,
    labelOverlay?: string,
  ) => {
    const refs = extractImageRefs(row.cells[col.id])
    const firstRef = refs[0]
    if (!firstRef) {
      return (
        <div className="data-table-gallery-empty-img" aria-label={`${col.name}：暂无图片`}>
          <ImageOff size={18} aria-hidden="true" />
          <span>{labelOverlay ? `${labelOverlay} · 暂无图片` : '暂无图片'}</span>
        </div>
      )
    }
    const thumbUrl = resolveTableImageUrl(origin, firstRef, true, buildPublicScope(row.id))
    return (
      <button
        type="button"
        className="data-table-gallery-img-btn"
        aria-label={`放大查看 ${col.name}`}
        onClick={(event) => {
          event.stopPropagation()
          onOpenLightbox({ refs, index: 0, columnName: col.name, rowId: row.id })
        }}
      >
        <img
          src={thumbUrl}
          alt={col.name}
          loading="lazy"
          className={`data-table-gallery-img${imageFit === 'contain' ? ' is-contain' : ''}`}
        />
        {labelOverlay ? <span className="data-table-gallery-slot-label">{labelOverlay}</span> : null}
        {refs.length > 1 ? <span className="data-table-gallery-count-badge">+{refs.length - 1}</span> : null}
        <span className="data-table-gallery-zoom-hint" aria-hidden="true">
          <Expand size={13} />
        </span>
      </button>
    )
  }

  return (
    <div className="data-table-gallery-shell" aria-label={`画册视图 · ${table.name}`}>
      <div className="data-table-gallery-bar" role="region" aria-label="画册视图选项">
        <div className="data-table-gallery-bar-group">
          {imageColumns.length > 0 && coverCol ? (
            <>
              <label className="data-table-gallery-select-wrap">
                <span>封面</span>
                <select
                  aria-label="画册封面图片列"
                  value={coverCol.id}
                  onChange={(event) => onCoverColumnChange(event.target.value)}
                >
                  {imageColumns.map((col) => (
                    <option key={col.id} value={col.id}>
                      {col.name}
                    </option>
                  ))}
                </select>
              </label>

              {compareCandidates.length > 0 ? (
                <>
                  <Button
                    variant={showCompare ? 'default' : 'quiet'}
                    size="sm"
                    aria-pressed={showCompare}
                    onClick={() => onCompareToggle(!showCompare)}
                  >
                    <Columns2 size={13} />
                    双图对比
                  </Button>
                  {showCompare && compareCol && compareCandidates.length > 1 ? (
                    <label className="data-table-gallery-select-wrap">
                      <span>对比列</span>
                      <select
                        aria-label="画册对比图片列"
                        value={compareCol.id}
                        onChange={(event) => onCompareColumnChange(event.target.value)}
                      >
                        {compareCandidates.map((col) => (
                          <option key={col.id} value={col.id}>
                            {col.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                </>
              ) : null}

              <Tooltip content={imageFit === 'cover' ? '切换为完整适应（不裁切边缘）' : '切换为裁切铺满卡片'}>
                <Button
                  variant="quiet"
                  size="sm"
                  aria-label={imageFit === 'cover' ? '图片显示方式：铺满' : '图片显示方式：适应'}
                  onClick={() => onImageFitChange(imageFit === 'cover' ? 'contain' : 'cover')}
                >
                  {imageFit === 'cover' ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
                  {imageFit === 'cover' ? '铺满' : '适应'}
                </Button>
              </Tooltip>
            </>
          ) : (
            <span className="data-table-gallery-hint">当前表暂无图片列，以等高卡片展示字段</span>
          )}
        </div>

        <div className="data-table-gallery-bar-group">
          <div className="segment-control data-table-gallery-size-switch" role="group" aria-label="画册卡片尺寸">
            {(
              [
                ['sm', '小'],
                ['md', '中'],
                ['lg', '大'],
              ] as const
            ).map(([sizeId, label]) => (
              <button
                key={sizeId}
                type="button"
                className={cardSize === sizeId ? 'is-active' : undefined}
                aria-pressed={cardSize === sizeId}
                onClick={() => onCardSizeChange(sizeId)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="data-table-gallery-scroll">
        {loading && rows.length === 0 ? (
          <div className={`data-table-gallery-grid is-${cardSize}`} aria-busy="true">
            {Array.from({ length: 8 }, (_, idx) => (
              <div key={idx} className="data-table-gallery-card is-skeleton">
                {imageColumns.length > 0 ? <div className="data-table-gallery-cover is-skeleton-block" /> : null}
                <div className="data-table-gallery-body">
                  <div className="data-table-gallery-skeleton-line is-title" />
                  <div className="data-table-gallery-skeleton-line is-meta" />
                </div>
              </div>
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="data-table-gallery-empty-state">
            <p>{hasActiveFilters ? '没有符合当前搜索或筛选条件的记录。' : '当前数据表还没有记录。'}</p>
            {!hasActiveFilters && canWriteRows && onAppendRow ? (
              <Button variant="primary" size="sm" onClick={onAppendRow}>
                <Plus size={14} />新增第一行
              </Button>
            ) : null}
          </div>
        ) : (
          <>
            <div className={`data-table-gallery-grid is-${cardSize}${showCompare ? ' is-compare' : ''}`}>
              {rows.map((row) => {
                const isSelected = selectedRowIds.has(row.id)
                const titleText = primaryCol
                  ? formatCellDisplayText(primaryCol, row.cells[primaryCol.id], numberFormats[primaryCol.id]).trim()
                  : ''
                const displayTitle = titleText || '未命名行'
                const badges = collectSelectBadges(row, visibleColumns, 4)
                const summaryFields = collectSummaryFields(
                  row,
                  visibleColumns,
                  primaryCol?.id ?? '',
                  numberFormats,
                  2,
                )

                return (
                  <article
                    key={row.id}
                    className={`data-table-gallery-card${isSelected ? ' is-selected' : ''}${coverCol ? '' : ' is-text-only'}`}
                  >
                    {canWriteRows && !isPublic ? (
                      <label
                        className={`data-table-gallery-check${isSelected ? ' is-checked' : ''}`}
                        onClick={(event) => event.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`选择 ${displayTitle}`}
                          checked={isSelected}
                          onChange={(event) => onToggleRowSelect(row.id, event.target.checked)}
                        />
                      </label>
                    ) : null}

                    {coverCol ? (
                      <div className={`data-table-gallery-cover${showCompare ? ' is-compare' : ''}`}>
                        {showCompare && compareCol ? (
                          <div className="data-table-gallery-compare-split">
                            <div className="data-table-gallery-compare-pane">
                              {renderImageSlot(row, coverCol, coverCol.name)}
                            </div>
                            <div className="data-table-gallery-compare-pane">
                              {renderImageSlot(row, compareCol, compareCol.name)}
                            </div>
                          </div>
                        ) : (
                          renderImageSlot(row, coverCol)
                        )}
                      </div>
                    ) : null}

                    <div
                      className="data-table-gallery-body"
                      role="button"
                      tabIndex={0}
                      aria-label={`查看详情 · ${displayTitle}`}
                      onClick={() => onOpenRowDrawer(row.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          onOpenRowDrawer(row.id)
                        }
                      }}
                    >
                      <h3 className="data-table-gallery-title" title={displayTitle}>
                        {displayTitle}
                      </h3>

                      {badges.length > 0 ? (
                        <div className="data-table-gallery-badges">
                          {badges.map((badge) => {
                            const colorStyle = optionColorStyle(badge.color)
                            return (
                              <span
                                key={badge.key}
                                className="data-table-gallery-badge"
                                title={badge.label}
                                style={{
                                  background: colorStyle.bg,
                                  borderColor: colorStyle.border,
                                  color: colorStyle.fg,
                                }}
                              >
                                {badge.label}
                              </span>
                            )
                          })}
                        </div>
                      ) : null}

                      <div className="data-table-gallery-meta">
                        {summaryFields.map((field) => (
                          <p
                            key={field.colId}
                            className={`data-table-gallery-meta-line${field.isLong ? ' is-clamp-2' : ''}`}
                            title={`${field.name}：${field.value}`}
                          >
                            <span className="data-table-gallery-meta-key">{field.name}</span>
                            <span className="data-table-gallery-meta-val">{field.value}</span>
                          </p>
                        ))}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>

            {hasMore ? (
              <div ref={sentinelRef} className="data-table-gallery-more">
                <Button
                  variant="quiet"
                  size="sm"
                  disabled={Boolean(loadingMore)}
                  onClick={() => onLoadMore?.()}
                >
                  {loadingMore ? <Loader2 size={13} className="is-spinning" /> : null}
                  {loadingMore
                    ? '正在加载更多…'
                    : `加载更多（已加载 ${rows.length.toLocaleString('zh-CN')} / ${effectiveTotal.toLocaleString('zh-CN')} 条）`}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
