import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  AlignLeft,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Braces,
  Calendar,
  Check,
  CheckSquare,
  CircleDot,
  ClipboardPaste,
  Clock,
  Columns2,
  Columns3,
  Copy,
  Download,
  Edit3,
  EyeOff,
  ExternalLink,
  Filter,
  GripVertical,
  Hash,
  Image as ImageIcon,
  KeyRound,
  LayoutGrid,
  Link2,
  Loader2,
  Lock,
  Mail,
  Maximize2,
  Menu,
  Minimize2,
  MoreHorizontal,
  MoveVertical,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  Sparkles,
  Table2,
  Tags,
  Trash2,
  Type,
  Upload,
  X,
  Zap,
} from 'lucide-react'
import { ApiError } from './api'
import type { PlatformApi } from './api'
import {
  applyTableRowScalarPatch,
  coerceImportedCellValue,
  columnSupportsSort,
  extractAttachmentIds,
  extractImageRefs,
  extractRelationLinks,
  formatCellDisplayText,
  operatorsForColumnType,
  serializeRowsToCsv,
  tableFilterOperatorLabels,
} from './table-contract'
import type {
  TableCollabMutatedEvent,
  TableColumn,
  TableColumnType,
  TableFilterCondition,
  TableFilterOperator,
  TableNumberFormat,
  TablePermissions,
  TablePresenceViewer,
  TableQueryFilter,
  TableQueryInput,
  TableQueryResponse,
  TableRow,
  TableRowPatchInput,
  TableSortSpec,
  TableSummary,
} from './table-contract'
import type { Member } from './types'
import { ActionMenu, Button, ConfirmDialog, Modal, Notice, SegmentedControl, Tooltip } from './ui'
import type { ActionMenuItem } from './ui'
import {
  Badge,
  Checkbox,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  SearchInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  UIButton,
} from '@/components/ui'
import { FormField } from './form-controls'
import { useToast } from './toast'
import { errorMessage } from './use-platform'
import {
  CanvasImagePool,
  CanvasTextCache,
  collaboratorColor,
  columnScreenX,
  computeColumnTargetPositions,
  drawTableCanvas,
  drawTableOverlayCanvas,
  hitTestTableCanvas,
  resolveCanvasTheme,
  resolvePreviewOrderForDrag,
  stepColumnSprings,
} from './table-canvas-engine'
import type {
  ActiveColumnDragVisual,
  CanvasGridRenderParams,
  CanvasCursorMotion,
  CanvasHitTarget,
  CanvasRect,
  CanvasVisibleRow,
  CellFlashPulse,
  ColumnVisualMetric,
  PendingCellSave,
} from './table-canvas-engine'
import {
  TableCellEditorOverlay,
  TableContextMenu,
  TableSelectCapsuleOverlay,
} from './table-cell-overlay'
import type { OverlayMoveDirection, TableContextMenuEntry } from './table-cell-overlay'
import { TableColumnModal } from './table-column-modal'
import {
  TableAttachmentPickerModal,
  TableCsvImportModal,
  TableRelationPickerModal,
  TableRowDrawer,
  chunkImportedRows,
} from './table-row-drawer'
import type { TableRowDrawerHandle } from './table-row-drawer'
import type { CsvImportProgress } from './table-row-drawer'
import { TableImageLightboxModal, TableImagePickerModal } from './table-image-widgets'
import { TableGalleryView } from './table-gallery-view'
import {
  DEFAULT_ROW_HEIGHT,
  buildSparseRowMetrics,
  clampColWidth,
  clampRowHeight,
  defaultColumnWidth,
  effectiveColumnWidth,
  readStoredTableLayout,
  unscaledFirstRowFloat,
  unscaledRowTop,
  writeStoredTableLayout,
} from './table-layout-helpers'
import type { GalleryCardSize, GalleryImageFit, TableViewMode } from './table-layout-helpers'
import { TableColumnsPopover, TableRowHeightPopover } from './table-layout-popovers'
import { TablePresenceBar, useShareTableFocus } from './table-presence-bar'
import { TableShareModal } from './table-share-modal'
import { useTableCollab } from './use-table-collab'
import './data-table.css'

export const DATA_TABLE_ROW_HEIGHT = DEFAULT_ROW_HEIGHT
const DATA_TABLE_OVERSCAN = 8
const PAGE_LIMIT = 100
export const MAX_VIRTUAL_SCROLL_HEIGHT = 16_000_000
const MAX_CACHED_PAGES = 32
const JUMP_FETCH_DEBOUNCE_MS = 90
const NUMBER_FORMAT_STORAGE_KEY = 'aibuilder.tableNumberFormats.v1'

type FilterDraftRow = {
  id: string
  columnId: string
  op: TableFilterOperator
  value: string
  valueTo: string
}

type SortDraftRow = {
  id: string
  columnId: string
  direction: 'asc' | 'desc'
}

type QueuedRowPatch = {
  patch: TableRowPatchInput
  saves: Map<string, PendingCellSave>
  callers: { resolve: () => void; reject: (reason: unknown) => void }[]
}

function queryColumnKeys(filter: TableQueryFilter | undefined, sort: TableSortSpec[] | undefined): Set<string> {
  const keys = new Set(sort?.map(({ columnId }) => columnId))
  function visit(condition: TableQueryFilter) {
    if ('conditions' in condition) condition.conditions.forEach(visit)
    else keys.add(condition.columnId)
  }
  if (filter) visit(filter)
  return keys
}

function isCanonicalPatchValue(column: TableColumn, value: unknown): boolean {
  if (value === null) return true
  const isOptionId = (id: unknown) => column.config.options?.some((option) => option.id === id)
  switch (column.type) {
    case 'single_select':
      return Boolean(isOptionId(value))
    case 'multi_select':
    case 'attachment':
    case 'image':
      return Array.isArray(value) && value.length > 0 && new Set(value).size === value.length &&
        value.every((id) => typeof id === 'string' && (column.type !== 'multi_select' || isOptionId(id)))
    case 'datetime':
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{0,8}[1-9])?Z$/.test(value)
    case 'json':
      if (value && typeof value === 'object') return Object.keys(value).length > 0
      return value !== ''
    default:
      return value !== ''
  }
}

export type PublicTableShareAdapter = {
  shareToken: string
  viewToken: string
  visitorId: string
  visitorName: string
  isSnapshot: boolean
  readOnly: boolean
  onExpired: () => void
  onViewersChange?: (viewers: TablePresenceViewer[]) => void
  onRegisterPresenceActions?: (actions: {
    rowLabelForId: (rowId: string) => string | undefined
    colLabelForId?: (colId: string) => string | undefined
    jumpToRow: (rowId: string) => void
    jumpToRowIndex?: (rowIndex: number) => void
  } | null) => void
}

function readStoredNumberFormats(tableId: string): Record<string, TableNumberFormat> {
  try {
    const raw = window.localStorage.getItem(NUMBER_FORMAT_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, Record<string, TableNumberFormat>>
    return parsed[tableId] ?? {}
  } catch {
    return {}
  }
}

function saveStoredNumberFormat(tableId: string, colId: string, format: TableNumberFormat) {
  try {
    const raw = window.localStorage.getItem(NUMBER_FORMAT_STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as Record<string, Record<string, TableNumberFormat>>) : {}
    parsed[tableId] = { ...(parsed[tableId] ?? {}), [colId]: format }
    window.localStorage.setItem(NUMBER_FORMAT_STORAGE_KEY, JSON.stringify(parsed))
  } catch {
    // Ignore storage errors.
  }
}

function columnIcon(type: TableColumnType): ReactNode {
  switch (type) {
    case 'primary_text':
      return <KeyRound size={13} aria-hidden="true" />
    case 'text':
      return <Type size={13} aria-hidden="true" />
    case 'long_text':
      return <AlignLeft size={13} aria-hidden="true" />
    case 'number':
      return <Hash size={13} aria-hidden="true" />
    case 'boolean':
      return <CheckSquare size={13} aria-hidden="true" />
    case 'single_select':
      return <CircleDot size={13} aria-hidden="true" />
    case 'multi_select':
      return <Tags size={13} aria-hidden="true" />
    case 'date':
      return <Calendar size={13} aria-hidden="true" />
    case 'datetime':
      return <Clock size={13} aria-hidden="true" />
    case 'url':
      return <ExternalLink size={13} aria-hidden="true" />
    case 'email':
      return <Mail size={13} aria-hidden="true" />
    case 'json':
      return <Braces size={13} aria-hidden="true" />
    case 'image':
      return <ImageIcon size={13} aria-hidden="true" />
    case 'attachment':
      return <Paperclip size={13} aria-hidden="true" />
    case 'relation':
      return <Link2 size={13} aria-hidden="true" />
    case 'lookup':
      return <Sparkles size={13} aria-hidden="true" />
  }
}

function isoToDatetimeLocal(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function buildCondition(row: FilterDraftRow, columns: readonly TableColumn[]): TableFilterCondition | null {
  const column = columns.find((col) => col.id === row.columnId)
  if (!column) return null
  if (row.op === 'is_empty' || row.op === 'is_not_empty') {
    return { columnId: column.id, op: row.op }
  }
  const raw = row.value.trim()
  if (!raw) return null
  if (row.op === 'between') {
    const rawTo = row.valueTo.trim()
    if (!rawTo) return null
    if (column.type === 'number') {
      const a = Number(raw)
      const b = Number(rawTo)
      if (!Number.isFinite(a) || !Number.isFinite(b)) return null
      return { columnId: column.id, op: 'between', values: [a, b] }
    }
    return { columnId: column.id, op: 'between', values: [raw, rawTo] }
  }
  if (row.op === 'in' || row.op === 'has_any' || row.op === 'has_all' || row.op === 'links_to') {
    const parts = raw.split(/[,，\s]+/).map((part) => part.trim()).filter(Boolean)
    if (parts.length === 0) return null
    if (column.type === 'number') {
      const nums = parts.map(Number).filter(Number.isFinite)
      if (nums.length === 0) return null
      return { columnId: column.id, op: row.op, values: nums }
    }
    return { columnId: column.id, op: row.op, values: parts }
  }
  if (column.type === 'number') {
    const num = Number(raw)
    if (!Number.isFinite(num)) return null
    return { columnId: column.id, op: row.op, value: num }
  }
  if (column.type === 'boolean') {
    return { columnId: column.id, op: row.op, value: raw === 'true' }
  }
  return { columnId: column.id, op: row.op, value: raw }
}

function isShareExpiredError(caught: unknown): boolean {
  return caught instanceof ApiError && (caught.status === 410 || caught.code === 'SHARE_EXPIRED')
}

function sameCanvasHitTarget(a: CanvasHitTarget | null, b: CanvasHitTarget | null): boolean {
  if (a === b) return true
  if (!a || !b || a.kind !== b.kind) return false
  switch (a.kind) {
    case 'empty':
      return true
    case 'col-resize':
      return b.kind === 'col-resize' && a.col.id === b.col.id
    case 'row-resize':
      return b.kind === 'row-resize' && a.rowIndex === b.rowIndex && a.row.id === b.row.id
    case 'row-checkbox':
      return b.kind === 'row-checkbox' && a.rowIndex === b.rowIndex && a.row.id === b.row.id
    case 'row-expand':
      return b.kind === 'row-expand' && a.rowIndex === b.rowIndex && a.row.id === b.row.id
    case 'boolean-toggle':
      return b.kind === 'boolean-toggle' && a.rowIndex === b.rowIndex && a.row.id === b.row.id && a.col.id === b.col.id
    case 'relation-chip':
      return b.kind === 'relation-chip' && a.rowIndex === b.rowIndex && a.row.id === b.row.id && a.col.id === b.col.id && a.link.id === b.link.id
    case 'relation-overflow':
      return b.kind === 'relation-overflow' && a.rowIndex === b.rowIndex && a.row.id === b.row.id && a.col.id === b.col.id
    case 'image-thumb':
      return b.kind === 'image-thumb' && a.rowIndex === b.rowIndex && a.row.id === b.row.id && a.col.id === b.col.id && a.thumbIndex === b.thumbIndex
    case 'attachment-chip':
      return b.kind === 'attachment-chip' && a.rowIndex === b.rowIndex && a.row.id === b.row.id && a.col.id === b.col.id && a.assetId === b.assetId
    case 'url-link':
      return b.kind === 'url-link' && a.rowIndex === b.rowIndex && a.row.id === b.row.id && a.col.id === b.col.id && a.href === b.href
    case 'cell-action':
      return b.kind === 'cell-action' && a.rowIndex === b.rowIndex && a.row.id === b.row.id && a.col.id === b.col.id && a.action === b.action
    case 'cell':
      return b.kind === 'cell' && a.rowIndex === b.rowIndex && a.row?.id === b.row?.id && a.col.id === b.col.id
    case 'gutter':
      return b.kind === 'gutter' && a.rowIndex === b.rowIndex && a.row?.id === b.row?.id
  }
}

export function DataTableView({
  api,
  table: initialTable,
  permissions: initialPermissions,
  availableTables = [],
  projectMembers = [],
  currentUserId,
  active = true,
  publicShare,
  hideHeader = false,
  hidePresenceBar = false,
  onTableChanged,
  onTableDeleted,
  onOpenDrawer,
  onNavigateToTable,
  onBatchRun,
}: {
  api: PlatformApi
  table: TableSummary
  permissions?: TablePermissions
  availableTables?: readonly TableSummary[]
  projectMembers?: readonly Member[]
  currentUserId?: string
  active?: boolean
  publicShare?: PublicTableShareAdapter
  hideHeader?: boolean
  hidePresenceBar?: boolean
  onTableChanged?: (table: TableSummary) => void
  onTableDeleted?: (tableId: string) => void
  onOpenDrawer?: () => void
  onNavigateToTable?: (tableId: string) => void
  onBatchRun?: (table: TableSummary) => void
}) {
  const toast = useToast()
  const isPublic = Boolean(publicShare)
  const isSnapshot = Boolean(publicShare?.isSnapshot)
  const actorStorageKey = publicShare ? `public:${publicShare.visitorId}` : currentUserId || 'anon'

  const [table, setTable] = useState<TableSummary>(initialTable)
  const [permissions, setPermissions] = useState<TablePermissions>(
    initialPermissions ?? {
      canWriteRows: !publicShare?.readOnly,
      canManageSchema: !isPublic,
      canShare: !isPublic,
    },
  )
  const [total, setTotal] = useState<number>(initialTable.rowEstimate)
  const [totalExact, setTotalExact] = useState<boolean>(true)
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [cacheVersion, setCacheVersion] = useState(0)

  // Sparse LRU Page Cache (`pageIndex -> 100-row slice`) + adjacent cursor index
  const pageCacheRef = useRef<Map<number, TableRow[]>>(new Map())
  const rowLocationMapRef = useRef<Map<string, { pageIndex: number; index: number }>>(new Map())
  const pageEndCursorsRef = useRef<Map<number, string>>(new Map())
  const inFlightPagesRef = useRef<Set<number>>(new Set())
  const jumpFetchTimerRef = useRef<number | null>(null)
  const scrollBadgeTimerRef = useRef<number | null>(null)

  const [numberFormats, setNumberFormats] = useState<Record<string, TableNumberFormat>>(() =>
    readStoredNumberFormats(initialTable.id),
  )

  // Layered layout preferences: table-level defaultRowHeight/columnWidths/columnOrder + per-user local overrides & custom row heights
  const initialStoredLayout = useMemo(
    () => readStoredTableLayout(initialTable.id, actorStorageKey),
    [initialTable.id, actorStorageKey],
  )
  const [localDefaultRowHeight, setLocalDefaultRowHeight] = useState<number | undefined>(() => initialStoredLayout.defaultRowHeight)
  const [customRowHeights, setCustomRowHeights] = useState<Record<string, number>>(() => initialStoredLayout.rowHeights ?? {})
  const [rowIndicesMap, setRowIndicesMap] = useState<Record<string, number>>(() => initialStoredLayout.rowIndices ?? {})
  const [hiddenColumnIds, setHiddenColumnIds] = useState<Set<string>>(() => new Set(initialStoredLayout.hiddenColumnIds ?? []))
  const [localColumnWidths, setLocalColumnWidths] = useState<Record<string, number>>(() => initialStoredLayout.columnWidths ?? {})
  const [localColumnOrder, setLocalColumnOrder] = useState<string[]>(() => initialStoredLayout.columnOrder ?? [])
  const [viewMode, setViewMode] = useState<TableViewMode>(() =>
    initialStoredLayout.viewMode === 'gallery' ? 'gallery' : 'table',
  )
  const [galleryCoverColumnId, setGalleryCoverColumnId] = useState<string | undefined>(
    () => initialStoredLayout.galleryCoverColumnId,
  )
  const [galleryCompare, setGalleryCompare] = useState<boolean>(() => Boolean(initialStoredLayout.galleryCompare))
  const [galleryCompareColumnId, setGalleryCompareColumnId] = useState<string | undefined>(
    () => initialStoredLayout.galleryCompareColumnId,
  )
  const [galleryCardSize, setGalleryCardSize] = useState<GalleryCardSize>(() =>
    initialStoredLayout.galleryCardSize === 'sm' || initialStoredLayout.galleryCardSize === 'lg'
      ? initialStoredLayout.galleryCardSize
      : 'md',
  )
  const [galleryImageFit, setGalleryImageFit] = useState<GalleryImageFit>(() =>
    initialStoredLayout.galleryImageFit === 'contain' ? 'contain' : 'cover',
  )
  const [galleryLoadingMore, setGalleryLoadingMore] = useState(false)

  // Query filter / sort / quick search / layout popovers
  const [quickSearch, setQuickSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [filterLogic, setFilterLogic] = useState<'and' | 'or'>('and')
  const [filterDrafts, setFilterDrafts] = useState<FilterDraftRow[]>([])
  const [appliedFilter, setAppliedFilter] = useState<{ logic: 'and' | 'or'; conditions: TableFilterCondition[] }>({
    logic: 'and',
    conditions: [],
  })
  const [sortDrafts, setSortDrafts] = useState<SortDraftRow[]>([])
  const [appliedSort, setAppliedSort] = useState<TableSortSpec[]>([])
  const [filterOpen, setFilterOpen] = useState(false)
  const [sortOpen, setSortOpen] = useState(false)
  const [columnsPopoverOpen, setColumnsPopoverOpen] = useState(false)
  const [rowHeightPopoverOpen, setRowHeightPopoverOpen] = useState(false)

  // Smooth pointer column drag-reorder, spring settle & resize state
  const [activeColDrag, setActiveColDrag] = useState<{
    colId: string
    liveLogicalLeft: number
    previewOrderIds: string[]
  } | null>(null)
  const [settlingColId, setSettlingColId] = useState<string | null>(null)
  const [colAnimTick, setColAnimTick] = useState(0)
  const colSpringRef = useRef<{
    x: Record<string, number>
    v: Record<string, number>
    prevGutter: number
    prevWidthsKey: string
  }>({ x: {}, v: {}, prevGutter: 0, prevWidthsKey: '' })
  const [activeColResizeId, setActiveColResizeId] = useState<string | null>(null)
  const [hoveredColResizeId, setHoveredColResizeId] = useState<string | null>(null)
  const [savingCells, setSavingCells] = useState<Record<string, PendingCellSave>>({})
  const rowPatchQueueRef = useRef({ draining: false, pending: new Map<string, QueuedRowPatch>() })
  const [contextMenu, setContextMenu] = useState<{
    clientX: number
    clientY: number
    headerLabel?: string
    entries: TableContextMenuEntry[]
  } | null>(null)
  const toolbarPopoverRef = useRef<HTMLDivElement>(null)

  // Split Header + Canvas 2D High-Performance Viewport state
  const gridFrameRef = useRef<HTMLDivElement>(null)
  const theadWrapRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null)
  const cursorMotionRef = useRef(new Map<string, CanvasCursorMotion>())
  const overlayFrameRef = useRef<number | null>(null)
  const paintOverlayRef = useRef<(() => void) | null>(null)
  const requestOverlayDraw = useCallback(() => {
    if (overlayFrameRef.current !== null || !paintOverlayRef.current) return
    overlayFrameRef.current = window.requestAnimationFrame(() => {
      overlayFrameRef.current = null
      paintOverlayRef.current?.()
    })
  }, [])
  const textCacheRef = useRef<CanvasTextCache | null>(null)
  if (!textCacheRef.current) textCacheRef.current = new CanvasTextCache()
  const [canvasAssetTick, setCanvasAssetTick] = useState(0)
  const imagePoolRef = useRef<CanvasImagePool | null>(null)
  if (!imagePoolRef.current) {
    imagePoolRef.current = new CanvasImagePool(() => setCanvasAssetTick((n) => n + 1))
  }
  const [themeTick, setThemeTick] = useState(0)

  const [scrollTop, setScrollTop] = useState(0)
  const [scrollLeft, setScrollLeft] = useState(0)
  const [viewportWidth, setViewportWidth] = useState(960)
  const [viewportHeight, setViewportHeight] = useState(540)
  const [scrollbarSpacerWidth, setScrollbarSpacerWidth] = useState(0)
  const [scrollBadgeVisible, setScrollBadgeVisible] = useState(false)
  const scrollGeometryRef = useRef({
    isScaledScroll: false,
    virtualHeight: 0,
    effectiveTotal: initialTable.rowEstimate,
    maxScrollTop: 0,
    maxFirstRowFloat: 0,
    firstRowFloat: 0,
    viewportHeight: 540,
    baseRowHeight: initialTable.defaultRowHeight || DEFAULT_ROW_HEIGHT,
  })

  // Canvas hover, single-layer selection & overlay editing
  const [hoveredRowIndex, setHoveredRowIndex] = useState<number | null>(null)
  const [hoveredColId, setHoveredColId] = useState<string | null>(null)
  const [hoveredTarget, setHoveredTarget] = useState<CanvasHitTarget | null>(null)
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set())
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null)
  const [focusedColId, setFocusedColId] = useState<string | null>(null)
  const [jumpHighlightRowId, setJumpHighlightRowId] = useState<string | null>(null)
  const [editingCell, setEditingCell] = useState<{
    rowId: string
    colId: string
    draft: string
    selectAll: boolean
  } | null>(null)
  const [selectOverlay, setSelectOverlay] = useState<{ rowId: string; colId: string } | null>(null)
  const [richTextEditor, setRichTextEditor] = useState<{ row: TableRow; col: TableColumn; draft: string } | null>(null)
  const [relationPickerTarget, setRelationPickerTarget] = useState<{ row: TableRow; col: TableColumn } | null>(null)
  const [attachmentPickerTarget, setAttachmentPickerTarget] = useState<{ row: TableRow; col: TableColumn } | null>(null)
  const [imagePickerTarget, setImagePickerTarget] = useState<{ row: TableRow; col: TableColumn } | null>(null)
  const [lightboxState, setLightboxState] = useState<{ refs: string[]; index: number; columnName: string; rowId?: string } | null>(null)
  const [drawerTarget, setDrawerTarget] = useState<{ tableId: string; rowId: string } | null>(null)
  const drawerRef = useRef<TableRowDrawerHandle>(null)
  const [drawerRefreshKey, setDrawerRefreshKey] = useState(0)

  // Real-time collaborator edit highlight flashes
  const cellFlashesRef = useRef<Map<string, CellFlashPulse>>(new Map())
  const remoteReloadTimerRef = useRef<number | null>(null)
  const remoteReloadFirstQueuedAtRef = useRef<number | null>(null)
  const windowAbortRef = useRef<AbortController | null>(null)
  const isDraggingLayoutRef = useRef(false)
  const [layoutCommitTick, setLayoutCommitTick] = useState(0)

  // Modals
  const [columnModal, setColumnModal] = useState<{ existing?: TableColumn; insertOrd?: number } | null>(null)
  const [deleteColumnTarget, setDeleteColumnTarget] = useState<TableColumn | null>(null)
  const [deleteRowsOpen, setDeleteRowsOpen] = useState(false)
  const [csvImportOpen, setCsvImportOpen] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [renameTableOpen, setRenameTableOpen] = useState(false)
  const [renameTableName, setRenameTableName] = useState(initialTable.name)
  const [renameTableDesc, setRenameTableDesc] = useState(initialTable.description)
  const [deleteTableOpen, setDeleteTableOpen] = useState(false)
  const [mutating, setMutating] = useState(false)

  // Presence focus preference
  const [shareFocus, setShareFocus] = useShareTableFocus()

  // Causal Read-Your-Own-Writes revision tracker
  const minRevisionRef = useRef<number>(0)
  const queryEpochRef = useRef<number>(0)
  const queryAbortRef = useRef<AbortController | null>(null)
  const filterBtnRef = useRef<HTMLSpanElement>(null)
  const sortBtnRef = useRef<HTMLSpanElement>(null)
  const columnsBtnRef = useRef<HTMLSpanElement>(null)
  const rowHeightBtnRef = useRef<HTMLSpanElement>(null)
  const renameFormId = useId()

  const canWriteRows = isPublic ? !publicShare?.readOnly && !isSnapshot : permissions.canWriteRows
  const canManageSchema = !isPublic && permissions.canManageSchema
  const canShare = !isPublic && permissions.canShare

  // Reset when switching tables
  useEffect(() => {
    setTable(initialTable)
    setPermissions(
      initialPermissions ?? {
        canWriteRows: !publicShare?.readOnly,
        canManageSchema: !isPublic,
        canShare: !isPublic,
      },
    )
    const stored = readStoredTableLayout(initialTable.id, actorStorageKey)
    setLocalDefaultRowHeight(stored.defaultRowHeight)
    setCustomRowHeights(stored.rowHeights ?? {})
    setRowIndicesMap(stored.rowIndices ?? {})
    setHiddenColumnIds(new Set(stored.hiddenColumnIds ?? []))
    setLocalColumnWidths(stored.columnWidths ?? {})
    setLocalColumnOrder(stored.columnOrder ?? [])
    setViewMode(stored.viewMode === 'gallery' ? 'gallery' : 'table')
    setGalleryCoverColumnId(stored.galleryCoverColumnId)
    setGalleryCompare(Boolean(stored.galleryCompare))
    setGalleryCompareColumnId(stored.galleryCompareColumnId)
    setGalleryCardSize(
      stored.galleryCardSize === 'sm' || stored.galleryCardSize === 'lg' ? stored.galleryCardSize : 'md',
    )
    setGalleryImageFit(stored.galleryImageFit === 'contain' ? 'contain' : 'cover')
    setGalleryLoadingMore(false)
    pageCacheRef.current.clear()
    rowLocationMapRef.current.clear()
    pageEndCursorsRef.current.clear()
    inFlightPagesRef.current.clear()
    setCacheVersion((v) => v + 1)
    setTotal(initialTable.rowEstimate)
    setNumberFormats(readStoredNumberFormats(initialTable.id))
    setQuickSearch('')
    setDebouncedSearch('')
    setFilterDrafts([])
    setAppliedFilter({ logic: 'and', conditions: [] })
    setSortDrafts([])
    setAppliedSort([])
    setFilterOpen(false)
    setSortOpen(false)
    setColumnsPopoverOpen(false)
    setRowHeightPopoverOpen(false)
    setSelectedRowIds(new Set())
    setEditingCell(null)
    setSelectOverlay(null)
    setActiveColDrag(null)
    setSettlingColId(null)
    setHoveredColResizeId(null)
    setSavingCells({})
    rowPatchQueueRef.current = { draining: false, pending: new Map() }
    setContextMenu(null)
    colSpringRef.current = { x: {}, v: {}, prevGutter: 0, prevWidthsKey: '' }
    cellFlashesRef.current.clear()
    cursorMotionRef.current.clear()
    setFocusedRowId(null)
    setFocusedColId(null)
    setHoveredRowIndex(null)
    setHoveredColId(null)
    setHoveredTarget(null)
    setImagePickerTarget(null)
    setLightboxState(null)
    setDrawerTarget(null)
    if (remoteReloadTimerRef.current !== null) {
      window.clearTimeout(remoteReloadTimerRef.current)
      remoteReloadTimerRef.current = null
    }
    remoteReloadFirstQueuedAtRef.current = null
    windowAbortRef.current?.abort()
    windowAbortRef.current = null
    setError(null)
    setScrollTop(0)
    setScrollLeft(0)
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0
      viewportRef.current.scrollLeft = 0
    }
    if (theadWrapRef.current) {
      theadWrapRef.current.scrollLeft = 0
    }
    minRevisionRef.current = 0
  }, [initialTable.id])

  // Persist local layout preferences whenever they change (deferred until pointerup while dragging)
  useEffect(() => {
    if (isDraggingLayoutRef.current) return
    writeStoredTableLayout(table.id, actorStorageKey, {
      ...(localDefaultRowHeight !== undefined ? { defaultRowHeight: localDefaultRowHeight } : {}),
      rowHeights: customRowHeights,
      rowIndices: rowIndicesMap,
      hiddenColumnIds: [...hiddenColumnIds],
      columnWidths: localColumnWidths,
      columnOrder: localColumnOrder,
      viewMode,
      ...(galleryCoverColumnId ? { galleryCoverColumnId } : {}),
      galleryCompare,
      ...(galleryCompareColumnId ? { galleryCompareColumnId } : {}),
      galleryCardSize,
      galleryImageFit,
    })
  }, [
    table.id,
    actorStorageKey,
    localDefaultRowHeight,
    customRowHeights,
    rowIndicesMap,
    hiddenColumnIds,
    localColumnWidths,
    localColumnOrder,
    viewMode,
    galleryCoverColumnId,
    galleryCompare,
    galleryCompareColumnId,
    galleryCardSize,
    galleryImageFit,
    layoutCommitTick,
  ])

  // Cleanup timers on unmount & observe root dark/light theme switches for Canvas palette
  useEffect(() => {
    let observer: MutationObserver | undefined
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
      observer = new MutationObserver(() => setThemeTick((t) => t + 1))
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    }
    return () => {
      observer?.disconnect()
      rowPatchQueueRef.current = { draining: false, pending: new Map() }
      if (jumpFetchTimerRef.current !== null) window.clearTimeout(jumpFetchTimerRef.current)
      if (scrollBadgeTimerRef.current !== null) window.clearTimeout(scrollBadgeTimerRef.current)
      if (remoteReloadTimerRef.current !== null) window.clearTimeout(remoteReloadTimerRef.current)
      windowAbortRef.current?.abort()
    }
  }, [])

  // Sync external table/permission updates for same table
  useEffect(() => {
    if (initialTable.id === table.id && initialTable.columns.length > 0 && table.columns.length === 0) {
      setTable(initialTable)
    }
    if (initialPermissions) setPermissions(initialPermissions)
  }, [initialTable, initialPermissions, table.id, table.columns.length])

  // Debounce quick search
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(quickSearch.trim()), 200)
    return () => window.clearTimeout(timer)
  }, [quickSearch])

  // Dismiss open toolbar popovers (Filter / Sort / Columns / RowHeight) on outside pointerdown or Escape
  const anyToolbarPopoverOpen = filterOpen || sortOpen || columnsPopoverOpen || rowHeightPopoverOpen
  useEffect(() => {
    if (!anyToolbarPopoverOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (toolbarPopoverRef.current?.contains(target)) return
      if (
        target instanceof Element &&
        target.closest('[data-slot="select-content"], [data-slot="popover-content"], [data-slot="dropdown-menu-content"]')
      ) {
        return
      }
      if (
        filterBtnRef.current?.contains(target) ||
        sortBtnRef.current?.contains(target) ||
        columnsBtnRef.current?.contains(target) ||
        rowHeightBtnRef.current?.contains(target)
      ) {
        return
      }
      setFilterOpen(false)
      setSortOpen(false)
      setColumnsPopoverOpen(false)
      setRowHeightPopoverOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setFilterOpen(false)
        setSortOpen(false)
        setColumnsPopoverOpen(false)
        setRowHeightPopoverOpen(false)
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [anyToolbarPopoverOpen])

  // Track viewport size & vertical scrollbar width for split header & HiDPI Canvas alignment
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    let prevMeasuredH = el.clientHeight
    const updateMetrics = () => {
      const measuredW = el.clientWidth
      const measuredH = el.clientHeight
      if (measuredW > 0) setViewportWidth((prev) => (prev === measuredW ? prev : measuredW))
      if (measuredH > 0) {
        const geo = scrollGeometryRef.current
        if (
          prevMeasuredH > 0 &&
          measuredH !== prevMeasuredH &&
          geo.isScaledScroll &&
          geo.effectiveTotal > 0 &&
          geo.baseRowHeight > 0 &&
          el.scrollTop > 0
        ) {
          const nextMaxScrollTop = Math.max(0, geo.virtualHeight - measuredH)
          const nextVisibleCapacity = Math.max(1, measuredH / geo.baseRowHeight)
          const nextMaxFirstRow = Math.max(0, geo.effectiveTotal - nextVisibleCapacity)
          if (nextMaxScrollTop > 0 && nextMaxFirstRow > 0) {
            const anchoredRow = Math.min(nextMaxFirstRow, Math.max(0, geo.firstRowFloat))
            const anchoredTop = (anchoredRow / nextMaxFirstRow) * nextMaxScrollTop
            if (Math.abs(anchoredTop - el.scrollTop) >= 0.5) {
              el.scrollTop = anchoredTop
              setScrollTop(el.scrollTop)
            }
          }
        }
        prevMeasuredH = measuredH
        setViewportHeight((prev) => (prev === measuredH ? prev : measuredH))
      }
      const sbWidth = Math.max(0, el.offsetWidth - el.clientWidth)
      setScrollbarSpacerWidth((prev) => (prev === sbWidth ? prev : sbWidth))
    }
    updateMetrics()
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateMetrics)
      observer.observe(el)
      return () => observer.disconnect()
    }
    window.addEventListener('resize', updateMetrics)
    return () => window.removeEventListener('resize', updateMetrics)
  }, [])

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const sbWidth = Math.max(0, el.offsetWidth - el.clientWidth)
    setScrollbarSpacerWidth((prev) => (prev === sbWidth ? prev : sbWidth))
  }, [total > 0, loading])

  // Load full table metadata + permissions in authenticated mode
  useEffect(() => {
    if (isPublic || !active) return
    const controller = new AbortController()
    const loadMeta = async () => {
      try {
        const detail = await api.table(initialTable.id, controller.signal)
        if (controller.signal.aborted) return
        setTable(detail.table)
        setPermissions(detail.permissions)
        onTableChanged?.(detail.table)
      } catch (caught) {
        if (controller.signal.aborted) return
        if (caught instanceof ApiError && (caught.status === 428 || caught.code === 'SHARE_OPEN_REQUIRED')) {
          try {
            await api.openSharedTable(initialTable.id, undefined, controller.signal)
            const detail = await api.table(initialTable.id, controller.signal)
            if (controller.signal.aborted) return
            setTable(detail.table)
            setPermissions(detail.permissions)
            onTableChanged?.(detail.table)
            return
          } catch (retryErr) {
            if (!controller.signal.aborted) setError(errorMessage(retryErr))
            return
          }
        }
        setError(errorMessage(caught))
      }
    }
    void loadMeta()
    return () => controller.abort()
  }, [api, initialTable.id, isPublic, active])

  const effectiveFilter = useMemo<TableQueryFilter | undefined>(() => {
    if (isSnapshot) return undefined
    const conditions: TableQueryFilter[] = []
    if (debouncedSearch && table.primaryColId) {
      conditions.push({ columnId: table.primaryColId, op: 'contains', value: debouncedSearch })
    }
    if (appliedFilter.conditions.length > 0) {
      if (appliedFilter.conditions.length === 1 && !debouncedSearch) {
        return appliedFilter.conditions[0]
      }
      conditions.push({
        logic: appliedFilter.logic,
        conditions: appliedFilter.conditions,
      })
    }
    if (conditions.length === 0) return undefined
    if (conditions.length === 1) return conditions[0]
    return { logic: 'and', conditions }
  }, [isSnapshot, debouncedSearch, table.primaryColId, appliedFilter])

  const effectiveSort = useMemo<TableSortSpec[] | undefined>(() => {
    if (isSnapshot || appliedSort.length === 0) return undefined
    return appliedSort
  }, [isSnapshot, appliedSort])

  const scalarPatchColumns = useMemo(() => {
    // Quick search is already included in effectiveFilter as a primary-column condition.
    const blocked = queryColumnKeys(effectiveFilter, effectiveSort)
    const selfRelations = new Set(
      table.columns.filter((col) => col.type === 'relation' && col.config.targetTableId === table.id).map((col) => col.id),
    )
    if (selfRelations.size > 0) blocked.add(table.primaryColId)
    for (const col of table.columns) {
      if (col.type !== 'lookup' || !col.config.relationColId) continue
      blocked.add(col.config.relationColId)
      if (selfRelations.has(col.config.relationColId) && col.config.targetColumnId) {
        blocked.add(col.config.targetColumnId)
      }
    }
    const safe = new Map<string, TableColumn>()
    for (const col of table.columns) {
      if (col.type === 'relation' || col.type === 'lookup' || blocked.has(col.id) || blocked.has(col.name)) continue
      safe.set(col.id, col)
    }
    return safe
  }, [effectiveFilter, effectiveSort, table.columns, table.id, table.primaryColId])
  const scalarPatchColumnsRef = useRef(scalarPatchColumns)
  scalarPatchColumnsRef.current = scalarPatchColumns

  const putCachedPage = useCallback((pageIndex: number, pageRows: TableRow[], nextCursorStr?: string, protectedPages?: ReadonlySet<number>) => {
    const map = pageCacheRef.current
    const locMap = rowLocationMapRef.current
    const previousPage = map.get(pageIndex)
    if (previousPage) {
      // A confirmed edit can arrive while a refresh of this page is in flight.
      const rowsById = new Map(previousPage.map((row) => [row.id, row]))
      pageRows = pageRows.map((row) => {
        const previous = rowsById.get(row.id)
        return previous && previous.version > row.version ? previous : row
      })
      for (const oldRow of previousPage) {
        const cur = locMap.get(oldRow.id)
        if (cur && cur.pageIndex === pageIndex) locMap.delete(oldRow.id)
      }
    }
    map.delete(pageIndex)
    map.set(pageIndex, pageRows)
    for (let idx = 0; idx < pageRows.length; idx += 1) {
      locMap.set(pageRows[idx].id, { pageIndex, index: idx })
    }
    if (nextCursorStr) {
      pageEndCursorsRef.current.set(pageIndex, nextCursorStr)
    } else {
      pageEndCursorsRef.current.delete(pageIndex)
    }
    while (map.size > MAX_CACHED_PAGES) {
      let evicted = false
      for (const oldestKey of map.keys()) {
        if (oldestKey !== 0 && !protectedPages?.has(oldestKey)) {
          const evictedRows = map.get(oldestKey)
          if (evictedRows) {
            for (const oldRow of evictedRows) {
              const cur = locMap.get(oldRow.id)
              if (cur && cur.pageIndex === oldestKey) locMap.delete(oldRow.id)
            }
          }
          map.delete(oldestKey)
          pageEndCursorsRef.current.delete(oldestKey)
          evicted = true
          break
        }
      }
      if (!evicted) break
    }
    setCacheVersion((v) => v + 1)
  }, [])

  const cachedRows = useMemo<TableRow[]>(() => {
    void cacheVersion
    const entries = [...pageCacheRef.current.entries()].sort((a, b) => a[0] - b[0])
    const seen = new Set<string>()
    const list: TableRow[] = []
    for (const [, pageRows] of entries) {
      for (const r of pageRows) {
        if (!seen.has(r.id)) {
          seen.add(r.id)
          list.push(r)
        }
      }
    }
    return list
  }, [cacheVersion])

  // Ordered & visible columns (with hidden-column backend projection optimization)
  const orderedColumns = useMemo<TableColumn[]>(() => {
    const base = [...table.columns]
    if (localColumnOrder.length === 0) return base
    const rank = new Map<string, number>()
    localColumnOrder.forEach((id, idx) => rank.set(id, idx))
    return base.sort((a, b) => {
      const ra = rank.get(a.id)
      const rb = rank.get(b.id)
      if (ra !== undefined && rb !== undefined) return ra - rb
      if (ra !== undefined) return -1
      if (rb !== undefined) return 1
      return a.ord !== b.ord ? a.ord - b.ord : a.id.localeCompare(b.id)
    })
  }, [table.columns, localColumnOrder])

  const effectiveHiddenIds = useMemo<Set<string>>(() => {
    if (orderedColumns.length === 0 || hiddenColumnIds.size === 0) return new Set()
    const valid = new Set(orderedColumns.filter((c) => hiddenColumnIds.has(c.id)).map((c) => c.id))
    if (valid.size >= orderedColumns.length && orderedColumns[0]) {
      valid.delete(orderedColumns[0].id)
    }
    return valid
  }, [orderedColumns, hiddenColumnIds])

  const visibleColumns = useMemo<TableColumn[]>(
    () => orderedColumns.filter((col) => !effectiveHiddenIds.has(col.id)),
    [orderedColumns, effectiveHiddenIds],
  )

  const selectColumnsRef = useRef<string[] | undefined>(undefined)
  const omittedColsInCacheRef = useRef<Set<string>>(new Set())
  selectColumnsRef.current = (() => {
    if (effectiveHiddenIds.size === 0 || visibleColumns.length === 0) return undefined
    const ids = new Set(visibleColumns.map((col) => col.id))
    if (viewMode === 'gallery') {
      if (table.primaryColId) ids.add(table.primaryColId)
      for (const col of orderedColumns) {
        if (col.type === 'image') ids.add(col.id)
      }
      if (ids.size >= orderedColumns.length) return undefined
    }
    return [...ids]
  })()

  const executeQuery = useCallback(
    async (options: { cursor?: string; offset?: number; minRevision?: number; signal?: AbortSignal } = {}) => {
      const projectedCols = selectColumnsRef.current
      if (projectedCols) {
        const projectedSet = new Set(projectedCols)
        for (const col of table.columns) {
          if (!projectedSet.has(col.id)) omittedColsInCacheRef.current.add(col.id)
        }
      } else {
        omittedColsInCacheRef.current.clear()
      }
      const payload: TableQueryInput = {
        ...(effectiveFilter ? { filter: effectiveFilter } : {}),
        ...(effectiveSort ? { sort: effectiveSort } : {}),
        ...(projectedCols ? { selectColumns: projectedCols } : {}),
        limit: PAGE_LIMIT,
        ...(options.cursor ? { cursor: options.cursor } : options.offset && options.offset > 0 ? { offset: options.offset } : {}),
        ...(!isSnapshot && options.minRevision && options.minRevision > 0 ? { minRevision: options.minRevision } : {}),
      }

      if (publicShare) {
        return api.queryPublicTableShare(
          publicShare.shareToken,
          {
            visitorId: publicShare.visitorId,
            visitorName: publicShare.visitorName,
            viewToken: publicShare.viewToken,
            ...payload,
          },
          options.signal,
        )
      }

      try {
        return await api.queryTableRows(table.id, payload, options.signal)
      } catch (caught) {
        if (caught instanceof ApiError && (caught.status === 428 || caught.code === 'SHARE_OPEN_REQUIRED')) {
          await api.openSharedTable(table.id, undefined, options.signal)
          return api.queryTableRows(table.id, payload, options.signal)
        }
        throw caught
      }
    },
    [api, table.id, effectiveFilter, effectiveSort, isSnapshot, publicShare],
  )

  const currentCenterPageRef = useRef<number>(0)
  const visiblePageRangeRef = useRef<{ first: number; last: number }>({ first: 0, last: 0 })
  const programmaticScrollTopRef = useRef<number | null>(null)
  const sparseDeltaRef = useRef<number>(0)

  // Update total row count while anchoring firstRowFloat in >444k scaled-scroll mode
  // so bottom-scrolled viewports never leap forward into uncached skeleton pages.
  const applyTotalPreservingViewport = useCallback((nextTotal: number, nextTotalExact: boolean) => {
    const geo = scrollGeometryRef.current
    if (nextTotal > 0 && nextTotal !== geo.effectiveTotal) {
      const nextNaturalHeight = nextTotal * geo.baseRowHeight + sparseDeltaRef.current
      if (nextNaturalHeight > MAX_VIRTUAL_SCROLL_HEIGHT) {
        const nextVirtualHeight = Math.min(nextNaturalHeight, MAX_VIRTUAL_SCROLL_HEIGHT)
        const nextMaxScrollTop = Math.max(0, nextVirtualHeight - geo.viewportHeight)
        const nextVisibleCap = Math.max(1, geo.viewportHeight / geo.baseRowHeight)
        const nextMaxFirstRowFloat = Math.max(0, nextTotal - nextVisibleCap)
        const clampedAnchor = Math.max(0, Math.min(nextMaxFirstRowFloat, geo.firstRowFloat))
        const anchoredTop = nextMaxFirstRowFloat > 0 ? (clampedAnchor / nextMaxFirstRowFloat) * nextMaxScrollTop : 0
        programmaticScrollTopRef.current = anchoredTop
        if (viewportRef.current) {
          viewportRef.current.scrollTop = anchoredTop
        }
        setScrollTop(anchoredTop)
      }
    }
    setTotal(nextTotal)
    setTotalExact(nextTotalExact)
  }, [])

  const reloadRows = useCallback(
    async (explicitMinRevision?: number, preserveViewport = false) => {
      queryAbortRef.current?.abort()
      windowAbortRef.current?.abort()
      windowAbortRef.current = new AbortController()
      if (jumpFetchTimerRef.current !== null) {
        window.clearTimeout(jumpFetchTimerRef.current)
        jumpFetchTimerRef.current = null
      }
      if (remoteReloadTimerRef.current !== null) {
        window.clearTimeout(remoteReloadTimerRef.current)
        remoteReloadTimerRef.current = null
      }
      remoteReloadFirstQueuedAtRef.current = null
      const abortController = new AbortController()
      queryAbortRef.current = abortController
      const epoch = ++queryEpochRef.current
      const minRev = Math.max(explicitMinRevision ?? 0, minRevisionRef.current)

      const anchorPage = preserveViewport ? currentCenterPageRef.current : 0
      const targetPages: number[] = []
      if (preserveViewport) {
        const { first, last } = visiblePageRangeRef.current
        const spanStart = Math.max(0, Math.min(first, anchorPage))
        const spanEnd = Math.min(spanStart + 3, Math.max(last, anchorPage))
        for (let p = spanStart; p <= spanEnd; p += 1) {
          targetPages.push(p)
        }
        if (!targetPages.includes(anchorPage)) targetPages.push(anchorPage)
      } else {
        targetPages.push(0)
      }

      if (!preserveViewport) {
        pageCacheRef.current.clear()
    rowLocationMapRef.current.clear()
        pageEndCursorsRef.current.clear()
        inFlightPagesRef.current.clear()
        setCacheVersion((v) => v + 1)
      } else {
        pageEndCursorsRef.current.clear()
        inFlightPagesRef.current.clear()
      }

      const showLoadingState = !preserveViewport || pageCacheRef.current.size === 0
      if (showLoadingState) {
        setLoading(true)
      }
      setError(null)
      try {
        const fetched = await Promise.all(
          targetPages.map(async (pageIdx) => {
            const pageRes: TableQueryResponse = await executeQuery({
              ...(pageIdx > 0 ? { offset: pageIdx * PAGE_LIMIT } : {}),
              minRevision: minRev,
              signal: abortController.signal,
            })
            return [pageIdx, pageRes] as const
          }),
        )
        if (queryEpochRef.current !== epoch || abortController.signal.aborted) return
        const keepPages = new Set(targetPages)
        if (preserveViewport) {
          for (const [pageIndex, oldRows] of pageCacheRef.current.entries()) {
            if (!keepPages.has(pageIndex)) {
              for (const oldRow of oldRows) {
                const cur = rowLocationMapRef.current.get(oldRow.id)
                if (cur && cur.pageIndex === pageIndex) rowLocationMapRef.current.delete(oldRow.id)
              }
              pageCacheRef.current.delete(pageIndex)
            }
          }
        }
        for (const [pageIdx, pageRes] of fetched) {
          putCachedPage(pageIdx, pageRes.rows, pageRes.nextCursor, keepPages)
        }
        const primaryEntry = fetched.find(([pageIdx]) => pageIdx === anchorPage) ?? fetched[0]
        const res = primaryEntry[1]
        if (drawerRef.current && drawerTarget?.tableId === table.id) setDrawerRefreshKey(epoch)
        if (preserveViewport) {
          applyTotalPreservingViewport(res.total, res.totalExact)
        } else {
          setTotal(res.total)
          setTotalExact(res.totalExact)
          if (viewportRef.current) {
            viewportRef.current.scrollTop = 0
            setScrollTop(0)
          }
        }
        if (res.revision > minRevisionRef.current) {
          minRevisionRef.current = res.revision
        }
        if (res.columns && res.columns.length > 0) {
          setTable((prev) => ({ ...prev, revision: Math.max(prev.revision, res.revision), columns: res.columns! }))
        }
      } catch (caught) {
        if (queryEpochRef.current !== epoch || abortController.signal.aborted) return
        if (publicShare && isShareExpiredError(caught)) {
          publicShare.onExpired()
          return
        }
        setError(errorMessage(caught))
      } finally {
        if (showLoadingState && queryEpochRef.current === epoch) setLoading(false)
      }
    },
    [applyTotalPreservingViewport, executeQuery, publicShare, putCachedPage],
  )

  const reloadRowsRef = useRef(reloadRows)
  useEffect(() => {
    reloadRowsRef.current = reloadRows
    if (!active) return
    void reloadRows()
    return () => {
      queryAbortRef.current?.abort()
    }
  }, [active, reloadRows])

  const fetchWindowPage = useCallback(
    async (pageIndex: number, protectedPages?: ReadonlySet<number>) => {
      if (pageCacheRef.current.has(pageIndex) || inFlightPagesRef.current.has(pageIndex)) return
      const epoch = queryEpochRef.current
      const windowSignal = windowAbortRef.current?.signal
      inFlightPagesRef.current.add(pageIndex)
      try {
        const prevCursor = pageIndex > 0 ? pageEndCursorsRef.current.get(pageIndex - 1) : undefined
        const res = await executeQuery({
          ...(prevCursor ? { cursor: prevCursor } : { offset: pageIndex * PAGE_LIMIT }),
          minRevision: minRevisionRef.current,
          ...(windowSignal ? { signal: windowSignal } : {}),
        })
        if (queryEpochRef.current !== epoch || windowSignal?.aborted) return
        putCachedPage(pageIndex, res.rows, res.nextCursor, protectedPages)
        if (res.total > 0) {
          applyTotalPreservingViewport(res.total, res.totalExact)
        }
      } catch (caught) {
        if (queryEpochRef.current !== epoch || windowSignal?.aborted) return
        if (publicShare && isShareExpiredError(caught)) {
          publicShare.onExpired()
          return
        }
        toast.error(errorMessage(caught))
      } finally {
        inFlightPagesRef.current.delete(pageIndex)
      }
    },
    [applyTotalPreservingViewport, executeQuery, publicShare, putCachedPage, toast],
  )

  const handleLoadMoreGalleryRows = useCallback(async () => {
    if (galleryLoadingMore || loading) return
    const nextPageIndex = Math.floor(cachedRows.length / PAGE_LIMIT)
    if (cachedRows.length >= total) return
    setGalleryLoadingMore(true)
    try {
      await fetchWindowPage(nextPageIndex)
    } finally {
      setGalleryLoadingMore(false)
    }
  }, [cachedRows.length, fetchWindowPage, galleryLoadingMore, loading, total])

  const handleSwitchViewMode = useCallback(
    (nextMode: TableViewMode) => {
      setViewMode(nextMode)
      if (nextMode === 'gallery') {
        setRowHeightPopoverOpen(false)
        setEditingCell(null)
        setSelectOverlay(null)
        // If any image column was omitted from cached pages while hidden in table mode, reload so gallery covers appear immediately.
        const missingImage = orderedColumns.some(
          (col) => col.type === 'image' && omittedColsInCacheRef.current.has(col.id),
        )
        if (missingImage) {
          window.setTimeout(() => void reloadRowsRef.current(), 0)
        }
      }
    },
    [orderedColumns],
  )

  const refreshTailPageInPlace = useCallback(
    async (pageIndex: number, minRev: number) => {
      if (inFlightPagesRef.current.has(pageIndex)) return
      const epoch = queryEpochRef.current
      const windowSignal = windowAbortRef.current?.signal
      inFlightPagesRef.current.add(pageIndex)
      try {
        const res = await executeQuery({
          ...(pageIndex > 0 ? { offset: pageIndex * PAGE_LIMIT } : {}),
          minRevision: minRev,
          ...(windowSignal ? { signal: windowSignal } : {}),
        })
        if (queryEpochRef.current !== epoch || windowSignal?.aborted) return
        const { first, last } = visiblePageRangeRef.current
        const keep = new Set<number>()
        for (let p = first; p <= last; p += 1) keep.add(p)
        putCachedPage(pageIndex, res.rows, res.nextCursor, keep)
        if (res.total > 0) {
          applyTotalPreservingViewport(res.total, res.totalExact)
        }
      } catch {
        // Transient tail refresh errors fall back naturally on subsequent scroll or mutation.
      } finally {
        inFlightPagesRef.current.delete(pageIndex)
      }
    },
    [applyTotalPreservingViewport, executeQuery, putCachedPage],
  )

  const flushRowPatches = useCallback(async (queue: typeof rowPatchQueueRef.current) => {
    queue.draining = true
    let latestRevision: number | undefined
    let hadConflictOrError = false
    let needsReload = false
    const changedColumns = new Set<string>()
    while (queue.pending.size > 0) {
      const batch = queue.pending
      queue.pending = new Map()
      const patches = Array.from(batch.values(), ({ patch }) => patch)
      for (const patch of patches) {
        if (patch.expectedVersion === undefined) needsReload = true
        for (const [colId, value] of Object.entries(patch.cells)) {
          changedColumns.add(colId)
          const column = scalarPatchColumnsRef.current.get(colId)
          // The response only confirms a revision. Some input values are normalized on write.
          if (!column || !isCanonicalPatchValue(column, value)) needsReload = true
        }
      }
      try {
        const res = publicShare
          ? await api.patchPublicTableShareRows(publicShare.shareToken, {
              visitorId: publicShare.visitorId,
              visitorName: publicShare.visitorName,
              viewToken: publicShare.viewToken,
              patches,
            })
          : await api.patchTableRows(table.id, patches)
        latestRevision = res.revision

        // Advance only versions that match a write this queue just confirmed.
        for (const { rowId, expectedVersion } of patches) {
          const queued = queue.pending.get(rowId)?.patch
          if (expectedVersion !== undefined && queued?.expectedVersion === expectedVersion) {
            queued.expectedVersion = expectedVersion + 1
          }
        }

        if (rowPatchQueueRef.current === queue) {
          minRevisionRef.current = Math.max(minRevisionRef.current, res.revision)
          setTable((prev) => res.revision > prev.revision ? { ...prev, revision: res.revision } : prev)
          const confirmedAt = performance.now()
          const updatedAt = new Date().toISOString()
          for (const { saves } of batch.values()) {
            for (const key of saves.keys()) {
              cellFlashesRef.current.set(key, {
                color: '#10b981',
                startedAt: confirmedAt,
                expiresAt: confirmedAt + 560,
              })
            }
          }
          for (const [pageIndex, rows] of pageCacheRef.current) {
            if (!rows.some((row) => batch.has(row.id))) continue
            pageCacheRef.current.set(pageIndex, rows.map((row) => {
              const patch = batch.get(row.id)?.patch
              if (!patch) return row
              const version = (patch.expectedVersion ?? row.version) + 1
              const updated = applyTableRowScalarPatch(row, { rowId: row.id, version, cells: patch.cells })
              return updated === row ? row : { ...updated, updatedAt }
            }))
          }
          setCacheVersion((v) => v + 1)
          requestOverlayDraw()
        }
        for (const { callers } of batch.values()) {
          for (const { resolve } of callers) resolve()
        }
      } catch (caught) {
        hadConflictOrError = true
        for (const { callers } of batch.values()) {
          for (const { reject } of callers) reject(caught)
        }
      } finally {
        if (rowPatchQueueRef.current === queue) {
          setSavingCells((prev) => {
            const next = { ...prev }
            for (const { saves } of batch.values()) {
              for (const [key, save] of saves) {
                if (next[key] === save) delete next[key]
              }
            }
            return next
          })
        }
      }
    }
    queue.draining = false
    if (rowPatchQueueRef.current === queue && (
      hadConflictOrError || needsReload || [...changedColumns].some((colId) => !scalarPatchColumnsRef.current.has(colId))
    )) {
      void reloadRowsRef.current(latestRevision, true)
    }
  }, [api, table.id, publicShare, requestOverlayDraw])

  const handlePatchRow = useCallback(
    async (rowId: string, cells: Record<string, unknown>, expectedVersion?: number) => {
      if (!canWriteRows) return
      const startedAt = performance.now()
      const saves = Object.entries(cells).map(([colId, value]) => [`${rowId}:${colId}`, { value, startedAt }] as const)
      setSavingCells((prev) => ({ ...prev, ...Object.fromEntries(saves) }))

      const queue = rowPatchQueueRef.current
      return new Promise<void>((resolve, reject) => {
        const entry = queue.pending.get(rowId)
        if (entry) {
          entry.patch.cells = { ...entry.patch.cells, ...cells }
          if (expectedVersion !== undefined && expectedVersion > (entry.patch.expectedVersion ?? 0)) {
            entry.patch.expectedVersion = expectedVersion
          }
          for (const [key, save] of saves) entry.saves.set(key, save)
          entry.callers.push({ resolve, reject })
        } else {
          queue.pending.set(rowId, {
            patch: { rowId, ...(expectedVersion ? { expectedVersion } : {}), cells },
            saves: new Map(saves),
            callers: [{ resolve, reject }],
          })
        }
        if (!queue.draining) void flushRowPatches(queue)
      })
    },
    [canWriteRows, flushRowPatches],
  )

  const baseRowHeight = clampRowHeight(
    canManageSchema
      ? (table.defaultRowHeight ?? localDefaultRowHeight ?? DEFAULT_ROW_HEIGHT)
      : (localDefaultRowHeight ?? table.defaultRowHeight ?? DEFAULT_ROW_HEIGHT),
  )

  const handleAppendRow = useCallback(async () => {
    if (!canWriteRows || mutating) return
    setMutating(true)
    setError(null)
    try {
      const primaryColId = table.primaryColId || table.columns[0]?.id
      const defaultTitle = `新记录 #${total + 1}-${Date.now().toString(36).slice(-3)}`
      const initialCells: Record<string, unknown> = primaryColId ? { [primaryColId]: defaultTitle } : {}
      const res = publicShare
        ? await api.appendPublicTableShareRows(publicShare.shareToken, {
            visitorId: publicShare.visitorId,
            visitorName: publicShare.visitorName,
            viewToken: publicShare.viewToken,
            rows: [{ cells: initialCells }],
          })
        : await api.appendTableRows(table.id, [{ cells: initialCells }])
      const rev = res.revision
      minRevisionRef.current = Math.max(minRevisionRef.current, rev)
      const createdId = res.rowIds[0]
      const hasFilterNow = appliedFilter.conditions.length > 0 || Boolean(debouncedSearch)

      if (!hasFilterNow && createdId) {
        // Appended rows receive the highest row_seq (and missing sort keys sort _last), so jump directly to the bottom page!
        const estLastPage = Math.floor(Math.max(0, total) / PAGE_LIMIT)
        let pageIdx = estLastPage
        let pageRes = await executeQuery({
          ...(pageIdx > 0 ? { offset: pageIdx * PAGE_LIMIT } : {}),
          minRevision: rev,
        })
        const actualLastPage = Math.floor(Math.max(0, pageRes.total - 1) / PAGE_LIMIT)
        if (actualLastPage !== pageIdx) {
          pageIdx = actualLastPage
          pageRes = await executeQuery({
            ...(pageIdx > 0 ? { offset: pageIdx * PAGE_LIMIT } : {}),
            minRevision: rev,
          })
        }
        // If custom sort placed the new row on page 0 instead of lastPage, fallback to page 0
        if (!pageRes.rows.some((r) => r.id === createdId) && pageIdx > 0) {
          const p0 = await executeQuery({ minRevision: rev })
          if (p0.rows.some((r) => r.id === createdId)) {
            pageIdx = 0
            pageRes = p0
          }
        }
        pageCacheRef.current.clear()
    rowLocationMapRef.current.clear()
        pageEndCursorsRef.current.clear()
        inFlightPagesRef.current.clear()
        putCachedPage(pageIdx, pageRes.rows, pageRes.nextCursor)
        setTotal(pageRes.total)
        setTotalExact(pageRes.totalExact)
        if (pageRes.columns && pageRes.columns.length > 0) {
          setTable((prev) => ({ ...prev, revision: Math.max(prev.revision, pageRes.revision), columns: pageRes.columns! }))
        }

        const idxInPage = pageRes.rows.findIndex((r) => r.id === createdId)
        const targetGlobalIdx = idxInPage >= 0 ? pageIdx * PAGE_LIMIT + idxInPage : Math.max(0, pageRes.total - 1)
        const el = viewportRef.current
        const vpH = el?.clientHeight || viewportHeight
        const nextNatural = pageRes.total * baseRowHeight
        const nextVirtual = Math.min(nextNatural, MAX_VIRTUAL_SCROLL_HEIGHT)
        const nextMaxScroll = Math.max(0, nextVirtual - vpH)
        const nextCap = Math.max(1, vpH / baseRowHeight)
        const nextMaxFirst = Math.max(0, pageRes.total - nextCap)
        const desiredFirst = Math.max(0, Math.min(nextMaxFirst, targetGlobalIdx - Math.max(0, Math.floor(nextCap) - 2)))
        const nextScrollTop =
          pageIdx === actualLastPage && idxInPage >= pageRes.rows.length - 2
            ? nextMaxScroll
            : nextNatural > MAX_VIRTUAL_SCROLL_HEIGHT && nextMaxFirst > 0
              ? (desiredFirst / nextMaxFirst) * nextMaxScroll
              : Math.min(nextMaxScroll, desiredFirst * baseRowHeight)
        if (el) {
          el.scrollTop = nextScrollTop
        }
        setScrollTop(nextScrollTop)
        window.requestAnimationFrame(() => {
          const vp = viewportRef.current
          if (vp) {
            vp.scrollTop = nextScrollTop
            setScrollTop(vp.scrollTop)
          }
        })
      } else {
        await reloadRows(rev, true)
        if (createdId && !findGlobalRowIndex(createdId) && !isPublic) {
          setDrawerTarget({ tableId: table.id, rowId: createdId })
        }
      }

      if (createdId) {
        const editCol =
          (primaryColId && !effectiveHiddenIds.has(primaryColId) ? primaryColId : visibleColumns.find((c) => c.type !== 'lookup')?.id) ||
          primaryColId
        setFocusedRowId(createdId)
        if (editCol) {
          setFocusedColId(editCol)
          if (editCol === primaryColId) {
            setEditingCell({ rowId: createdId, colId: editCol, draft: defaultTitle, selectAll: true })
          }
        }
        setJumpHighlightRowId(createdId)
        window.setTimeout(() => {
          setJumpHighlightRowId((cur) => (cur === createdId ? null : cur))
        }, 1600)
      }
      toast.success('已新增一行并定位到新记录')
    } catch (caught) {
      if (publicShare && isShareExpiredError(caught)) {
        publicShare.onExpired()
        return
      }
      toast.error(errorMessage(caught))
    } finally {
      setMutating(false)
    }
  }, [
    api,
    table.id,
    table.primaryColId,
    table.columns,
    total,
    canWriteRows,
    mutating,
    publicShare,
    isPublic,
    appliedFilter.conditions.length,
    debouncedSearch,
    baseRowHeight,
    viewportHeight,
    effectiveHiddenIds,
    visibleColumns,
    executeQuery,
    putCachedPage,
    reloadRows,
    toast,
  ])

  const handleBulkDeleteRows = useCallback(async () => {
    if (!canWriteRows || isPublic || selectedRowIds.size === 0 || mutating) return
    setMutating(true)
    try {
      const ids = [...selectedRowIds]
      const res = await api.deleteTableRows(table.id, ids)
      minRevisionRef.current = Math.max(minRevisionRef.current, res.revision)
      setSelectedRowIds(new Set())
      setDeleteRowsOpen(false)
      await reloadRows(res.revision)
      toast.success(`已删除 ${res.deleted} 行记录`)
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setMutating(false)
    }
  }, [api, table.id, canWriteRows, isPublic, selectedRowIds, mutating, reloadRows, toast])

  const handleImportRows = useCallback(
    async (
      importedRows: Record<string, unknown>[],
      onProgress?: (progress: CsvImportProgress) => void,
    ) => {
      // Shrink batch size when other collaborators are online so interactive cell edits are never starved.
      const adaptiveMaxRows = viewersRef.current.length > 1 ? 5000 : undefined
      const batches = chunkImportedRows(importedRows, adaptiveMaxRows ? { maxRows: adaptiveMaxRows } : {})
      const totalRows = importedRows.length
      const totalBatches = batches.length
      let committedRows = 0
      let latestRevision = minRevisionRef.current

      const newBatchKey = () =>
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `csv_${Date.now()}_${Math.random().toString(16).slice(2)}`

      for (let i = 0; i < batches.length; i += 1) {
        const batch = batches[i]
        const idempotencyKey = newBatchKey()
        onProgress?.({
          importedRows: committedRows,
          totalRows,
          batchIndex: i + 1,
          totalBatches,
        })
        try {
          let res: { inserted: number; rowIds: string[]; revision: number } | undefined
          for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
              res = publicShare
                ? await api.appendPublicTableShareRows(
                    publicShare.shareToken,
                    {
                      visitorId: publicShare.visitorId,
                      visitorName: publicShare.visitorName,
                      viewToken: publicShare.viewToken,
                      rows: batch.map((cells) => ({ cells })),
                    },
                    undefined,
                    { idempotencyKey },
                  )
                : await api.appendTableRows(
                    table.id,
                    batch.map((cells) => ({ cells })),
                    undefined,
                    { idempotencyKey },
                  )
              break
            } catch (err) {
              const retryable =
                attempt === 0 &&
                err instanceof ApiError &&
                (err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504)
              if (!retryable) throw err
            }
          }
          if (!res) throw new Error('导入批次未返回结果')
          committedRows += res.inserted || batch.length
          latestRevision = Math.max(latestRevision, res.revision)
          minRevisionRef.current = latestRevision
          onProgress?.({
            importedRows: Math.min(committedRows, totalRows),
            totalRows,
            batchIndex: i + 1,
            totalBatches,
          })
        } catch (caught) {
          if (committedRows > 0) {
            minRevisionRef.current = latestRevision
            await reloadRows(latestRevision, true).catch(() => {
              // Keep the partial-import error message as primary feedback.
            })
            const remainingRows = Math.max(0, totalRows - committedRows)
            throw new Error(
              `第 ${i + 1}/${totalBatches} 批导入失败：已成功提交 ${committedRows.toLocaleString('en-US')} 行，剩余 ${remainingRows.toLocaleString('en-US')} 行未导入（${errorMessage(caught)}）`,
              { cause: caught },
            )
          }
          throw caught
        }
      }

      minRevisionRef.current = latestRevision
      await reloadRows(latestRevision, true)
      toast.success(`已导入 ${committedRows.toLocaleString('en-US')} 行数据`)
    },
    [api, table.id, publicShare, reloadRows, toast],
  )

  function handleExportCsv() {
    const csv = serializeRowsToCsv(visibleColumns, cachedRows, numberFormats)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${table.name.replace(/[\\/:*?"<>|]/g, '_') || 'table'}.csv`
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    toast.success(`已导出当前已缓存的 ${cachedRows.length} 行 CSV`)
  }

  async function commitInlineEdit(row: TableRow, column: TableColumn, rawValue: string) {
    setEditingCell(null)
    let nextValue: unknown = rawValue
    if (rawValue === '') {
      nextValue = null
    } else if (column.type === 'number') {
      const n = Number(rawValue)
      if (!Number.isFinite(n)) {
        toast.error(`「${column.name}」须为有效数字`)
        return
      }
      nextValue = n
    } else if (column.type === 'datetime') {
      const parsed = new Date(rawValue)
      if (Number.isNaN(parsed.getTime())) {
        toast.error('日期时间格式无效')
        return
      }
      nextValue = parsed.toISOString().replace(/\.?0+Z$/, 'Z')
    }
    const prevValue = row.cells[column.id]
    if ((prevValue === undefined || prevValue === null || prevValue === '') && nextValue === null) return
    if (prevValue === nextValue) return
    try {
      await handlePatchRow(row.id, { [column.id]: nextValue }, row.version)
    } catch (caught) {
      if (publicShare && isShareExpiredError(caught)) {
        publicShare.onExpired()
        return
      }
      toast.error(errorMessage(caught))
    }
  }

  async function handleDeleteColumn(column: TableColumn) {
    if (!canManageSchema || mutating) return
    setMutating(true)
    try {
      const res = await api.deleteTableColumn(table.id, column.id)
      minRevisionRef.current = Math.max(minRevisionRef.current, res.revision)
      setTable(res.table)
      onTableChanged?.(res.table)
      setDeleteColumnTarget(null)
      setAppliedFilter((prev) => ({
        ...prev,
        conditions: prev.conditions.filter((c) => c.columnId !== column.id),
      }))
      setAppliedSort((prev) => prev.filter((s) => s.columnId !== column.id))
      await reloadRows(res.revision)
      toast.success(`已删除列「${column.name}」`)
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setMutating(false)
    }
  }

  async function handleRenameTable(event: FormEvent) {
    event.preventDefault()
    if (!canManageSchema || mutating) return
    const nextName = renameTableName.trim()
    if (!nextName) return
    setMutating(true)
    try {
      const res = await api.updateTable(table.id, { name: nextName, description: renameTableDesc.trim() })
      setTable(res.table)
      onTableChanged?.(res.table)
      setRenameTableOpen(false)
      toast.success('已更新表格信息')
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setMutating(false)
    }
  }

  async function handleDeleteTable() {
    if (!canManageSchema || mutating) return
    setMutating(true)
    try {
      await api.deleteTable(table.id)
      setDeleteTableOpen(false)
      toast.success(`已删除表格「${table.name}」`)
      onTableDeleted?.(table.id)
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setMutating(false)
    }
  }

  function applyQuickColumnSort(columnId: string, direction: 'asc' | 'desc') {
    const nextSort: TableSortSpec[] = [{ columnId, direction }]
    setAppliedSort(nextSort)
    setSortDrafts([{ id: `sort-${columnId}`, columnId, direction }])
  }

  function openColumnFilter(column: TableColumn) {
    const ops = operatorsForColumnType(column.type)
    if (ops.length === 0) return
    setFilterDrafts((prev) => {
      if (prev.some((item) => item.columnId === column.id)) return prev
      return [...prev, { id: `flt-${Date.now()}`, columnId: column.id, op: ops[0], value: '', valueTo: '' }]
    })
    setSortOpen(false)
    setFilterOpen(true)
  }

  function applyFilterDrafts() {
    const built = filterDrafts
      .map((row) => buildCondition(row, table.columns))
      .filter((item): item is TableFilterCondition => item !== null)
    setAppliedFilter({ logic: filterLogic, conditions: built })
    setFilterOpen(false)
  }

  function clearAllFilters() {
    setFilterDrafts([])
    setAppliedFilter({ logic: 'and', conditions: [] })
    setFilterOpen(false)
  }

  function applySortDrafts() {
    const seen = new Set<string>()
    const next: TableSortSpec[] = []
    for (const draft of sortDrafts) {
      if (!draft.columnId || seen.has(draft.columnId)) continue
      seen.add(draft.columnId)
      next.push({ columnId: draft.columnId, direction: draft.direction })
    }
    setAppliedSort(next)
    setSortOpen(false)
  }

  function findGlobalRowIndex(targetRowId: string): { globalIndex: number; row: TableRow } | null {
    for (const [pageIdx, pageRows] of pageCacheRef.current.entries()) {
      const idx = pageRows.findIndex((item) => item.id === targetRowId)
      if (idx >= 0) {
        return { globalIndex: pageIdx * PAGE_LIMIT + idx, row: pageRows[idx] }
      }
    }
    return null
  }

  // Global Proportional Virtual Window + Sparse Per-Row Height computation
  const pageZeroLen = pageCacheRef.current.get(0)?.length ?? 0
  const effectiveTotal = Math.max(total, pageZeroLen)

  // Merge live cached page indices with persisted rowIndicesMap so custom row heights resolve accurately
  const mergedRowIndices = useMemo<Record<string, number>>(() => {
    void cacheVersion
    const customIds = Object.keys(customRowHeights)
    if (customIds.length === 0) return rowIndicesMap
    const out: Record<string, number> = { ...rowIndicesMap }
    for (const [pageIdx, pageRows] of pageCacheRef.current.entries()) {
      for (let i = 0; i < pageRows.length; i += 1) {
        const rid = pageRows[i].id
        if (customRowHeights[rid] !== undefined) {
          out[rid] = pageIdx * PAGE_LIMIT + i
        }
      }
    }
    return out
  }, [cacheVersion, customRowHeights, rowIndicesMap])

  const sparseRowMetrics = useMemo(
    () => buildSparseRowMetrics(baseRowHeight, effectiveTotal, customRowHeights, mergedRowIndices),
    [baseRowHeight, effectiveTotal, customRowHeights, mergedRowIndices],
  )
  sparseDeltaRef.current = sparseRowMetrics.totalDelta

  const naturalHeight = effectiveTotal * baseRowHeight + sparseRowMetrics.totalDelta
  const virtualHeight = Math.min(naturalHeight, MAX_VIRTUAL_SCROLL_HEIGHT)
  const isScaledScroll = naturalHeight > MAX_VIRTUAL_SCROLL_HEIGHT
  const maxScrollTop = Math.max(0, virtualHeight - viewportHeight)
  const visibleCapacity = Math.max(1, viewportHeight / baseRowHeight)
  const maxFirstRowFloat = Math.max(0, effectiveTotal - visibleCapacity)
  const firstRowFloat = isScaledScroll
    ? maxScrollTop > 0
      ? Math.min(1, Math.max(0, scrollTop / maxScrollTop)) * maxFirstRowFloat
      : 0
    : unscaledFirstRowFloat(sparseRowMetrics, effectiveTotal, scrollTop)

  const startIndex = Math.max(0, Math.floor(firstRowFloat) - DATA_TABLE_OVERSCAN)
  const endIndex = Math.min(effectiveTotal, Math.ceil(firstRowFloat + visibleCapacity) + DATA_TABLE_OVERSCAN)
  const firstNeededPage = Math.floor(startIndex / PAGE_LIMIT)
  const lastNeededPage = Math.floor(Math.max(0, endIndex - 1) / PAGE_LIMIT)
  currentCenterPageRef.current = Math.floor(Math.max(0, Math.round(firstRowFloat)) / PAGE_LIMIT)
  visiblePageRangeRef.current = { first: firstNeededPage, last: lastNeededPage }

  function rowHeightFor(rowIndex: number, row?: TableRow): number {
    if (row && customRowHeights[row.id] !== undefined) {
      return clampRowHeight(customRowHeights[row.id])
    }
    return sparseRowMetrics.byIndex.get(rowIndex) ?? baseRowHeight
  }

  // Precompute exact non-overlapping tops for visible window in scaled >444k mode
  const scaledWindowTops = useMemo<Map<number, number>>(() => {
    void cacheVersion
    const map = new Map<number, number>()
    if (!isScaledScroll || endIndex <= startIndex) return map
    const anchorIdx = Math.min(endIndex - 1, Math.max(startIndex, Math.floor(firstRowFloat)))
    const anchorRow = pageCacheRef.current.get(Math.floor(anchorIdx / PAGE_LIMIT))?.[anchorIdx % PAGE_LIMIT]
    const anchorH = rowHeightFor(anchorIdx, anchorRow)
    const anchorFrac = Math.max(0, firstRowFloat - anchorIdx)
    const anchorTop = Math.round(scrollTop - anchorFrac * anchorH)
    map.set(anchorIdx, anchorTop)
    let cursorDown = anchorTop + anchorH
    for (let i = anchorIdx + 1; i < endIndex; i += 1) {
      map.set(i, cursorDown)
      const r = pageCacheRef.current.get(Math.floor(i / PAGE_LIMIT))?.[i % PAGE_LIMIT]
      cursorDown += rowHeightFor(i, r)
    }
    let cursorUp = anchorTop
    for (let i = anchorIdx - 1; i >= startIndex; i -= 1) {
      const r = pageCacheRef.current.get(Math.floor(i / PAGE_LIMIT))?.[i % PAGE_LIMIT]
      cursorUp -= rowHeightFor(i, r)
      map.set(i, cursorUp)
    }
    return map
  }, [isScaledScroll, startIndex, endIndex, firstRowFloat, scrollTop, cacheVersion, customRowHeights, sparseRowMetrics, baseRowHeight])

  scrollGeometryRef.current = {
    isScaledScroll,
    virtualHeight,
    effectiveTotal,
    maxScrollTop,
    maxFirstRowFloat,
    firstRowFloat,
    viewportHeight,
    baseRowHeight,
  }

  // Normalize mouse-wheel step on >444k-row scaled virtual scroll so 1 wheel notch moves ~3 rows instead of 60+ rows
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      const geo = scrollGeometryRef.current
      if (!geo.isScaledScroll || event.ctrlKey || event.shiftKey || event.deltaY === 0 || geo.maxFirstRowFloat <= 0 || geo.maxScrollTop <= 0) {
        return
      }
      event.preventDefault()
      const pixelDeltaY =
        event.deltaMode === 1
          ? event.deltaY * geo.baseRowHeight
          : event.deltaMode === 2
            ? event.deltaY * geo.viewportHeight
            : event.deltaY
      const deltaRows = pixelDeltaY / geo.baseRowHeight
      const nextFirstRow = Math.min(geo.maxFirstRowFloat, Math.max(0, geo.firstRowFloat + deltaRows))
      el.scrollTop = (nextFirstRow / geo.maxFirstRowFloat) * geo.maxScrollTop
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // On-demand sparse window fetcher (0ms immediate for sequential cursor pages, 90ms debounced for scrollbar jumps)
  useEffect(() => {
    if (!active || loading || effectiveTotal <= 0) return
    const protectedPages = new Set<number>()
    const missingPages: number[] = []
    for (let p = firstNeededPage; p <= lastNeededPage; p += 1) {
      protectedPages.add(p)
      if (!pageCacheRef.current.has(p) && !inFlightPagesRef.current.has(p)) {
        missingPages.push(p)
      }
    }
    if (missingPages.length === 0) return

    const isSequential = missingPages.every((p) => p === 0 || pageEndCursorsRef.current.has(p - 1))
    if (isSequential) {
      for (const p of missingPages) {
        void fetchWindowPage(p, protectedPages)
      }
      return
    }

    if (jumpFetchTimerRef.current !== null) {
      window.clearTimeout(jumpFetchTimerRef.current)
    }
    jumpFetchTimerRef.current = window.setTimeout(() => {
      jumpFetchTimerRef.current = null
      for (let p = firstNeededPage; p <= lastNeededPage; p += 1) {
        if (!pageCacheRef.current.has(p) && !inFlightPagesRef.current.has(p)) {
          void fetchWindowPage(p, protectedPages)
        }
      }
    }, JUMP_FETCH_DEBOUNCE_MS)

    return () => {
      if (jumpFetchTimerRef.current !== null) {
        window.clearTimeout(jumpFetchTimerRef.current)
        jumpFetchTimerRef.current = null
      }
    }
  }, [active, loading, effectiveTotal, firstNeededPage, lastNeededPage, cacheVersion, fetchWindowPage])

  function scrollViewportToRowIndex(targetIndex: number) {
    const el = viewportRef.current
    if (!el || effectiveTotal <= 0) return
    const clampedIdx = Math.max(0, Math.min(effectiveTotal - 1, targetIndex))
    const targetFirstRow = Math.max(0, Math.min(maxFirstRowFloat, clampedIdx - Math.floor(visibleCapacity / 3)))
    const nextScrollTop = isScaledScroll && maxFirstRowFloat > 0
      ? (targetFirstRow / maxFirstRowFloat) * maxScrollTop
      : unscaledRowTop(sparseRowMetrics, Math.floor(targetFirstRow))
    el.scrollTop = nextScrollTop
    setScrollTop(nextScrollTop)
  }

  function handleJumpToRow(targetRowId: string) {
    const found = findGlobalRowIndex(targetRowId)
    if (!found) {
      toast.info('该协作者所在行尚未加载到当前缓存窗口。')
      return
    }
    scrollViewportToRowIndex(found.globalIndex)
    setFocusedRowId(targetRowId)
    setJumpHighlightRowId(targetRowId)
    window.setTimeout(() => {
      setJumpHighlightRowId((cur) => (cur === targetRowId ? null : cur))
    }, 1500)
  }

  function handleJumpToRowIndex(targetRowIndex: number) {
    scrollViewportToRowIndex(targetRowIndex)
  }

  // Row height, column width, column reorder & column visibility handlers
  function handleChangeDefaultRowHeight(nextPx: number) {
    const clamped = clampRowHeight(nextPx)
    setLocalDefaultRowHeight(clamped)
    if (canManageSchema) {
      setTable((prev) => ({ ...prev, defaultRowHeight: clamped }))
    }
  }

  async function handleCommitDefaultRowHeight(nextPx: number) {
    const clamped = clampRowHeight(nextPx)
    setLocalDefaultRowHeight(clamped)
    if (!canManageSchema) return
    try {
      const res = await api.updateTable(table.id, { defaultRowHeight: clamped })
      setTable(res.table)
      onTableChanged?.(res.table)
    } catch (caught) {
      toast.error(errorMessage(caught))
    }
  }

  function handleResetCustomRowHeights() {
    setCustomRowHeights({})
    setRowIndicesMap({})
  }

  function startCanvasRowResize(startClientY: number, row: TableRow, rowIndex: number, initialHeight: number) {
    isDraggingLayoutRef.current = true
    setRowIndicesMap((prev) => (prev[row.id] === rowIndex ? prev : { ...prev, [row.id]: rowIndex }))
    const onMove = (moveEv: PointerEvent) => {
      const nextH = clampRowHeight(initialHeight + (moveEv.clientY - startClientY))
      setCustomRowHeights((prev) => (prev[row.id] === nextH ? prev : { ...prev, [row.id]: nextH }))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      isDraggingLayoutRef.current = false
      setLayoutCommitTick((t) => t + 1)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function resetSingleRowHeight(rowId: string) {
    setCustomRowHeights((prev) => {
      if (prev[rowId] === undefined) return prev
      const next = { ...prev }
      delete next[rowId]
      return next
    })
  }

  function startColumnResizeAtClientX(startX: number, column: TableColumn, initialWidth: number) {
    let latestWidth = initialWidth
    isDraggingLayoutRef.current = true
    setContextMenu(null)
    setActiveColResizeId(column.id)

    const onMove = (moveEv: PointerEvent) => {
      latestWidth = clampColWidth(initialWidth + (moveEv.clientX - startX))
      setLocalColumnWidths((prev) => (prev[column.id] === latestWidth ? prev : { ...prev, [column.id]: latestWidth }))
    }
    const onUp = () => {
      setActiveColResizeId(null)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      isDraggingLayoutRef.current = false
      setLayoutCommitTick((t) => t + 1)
      if (canManageSchema && latestWidth !== initialWidth) {
        void api
          .updateTable(table.id, { columnWidths: { [column.id]: latestWidth } })
          .then((res) => {
            setTable(res.table)
            onTableChanged?.(res.table)
          })
          .catch((caught) => toast.error(errorMessage(caught)))
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function startColumnResize(event: React.PointerEvent<HTMLDivElement>, column: TableColumn, initialWidth: number) {
    event.preventDefault()
    event.stopPropagation()
    startColumnResizeAtClientX(event.clientX, column, initialWidth)
  }

  function resetColumnWidth(column: TableColumn) {
    const defW = defaultColumnWidth(column.type)
    setLocalColumnWidths((prev) => {
      if (prev[column.id] === undefined) return prev
      const next = { ...prev }
      delete next[column.id]
      return next
    })
    if (canManageSchema && column.config.width) {
      setTable((prev) => ({
        ...prev,
        columns: prev.columns.map((c) => (c.id === column.id ? { ...c, config: { ...c.config, width: undefined } } : c)),
      }))
      void api
        .updateTable(table.id, { columnWidths: { [column.id]: 0 } })
        .then((res) => {
          setTable(res.table)
          onTableChanged?.(res.table)
        })
        .catch((caught) => toast.error(errorMessage(caught)))
    } else if (!canManageSchema) {
      setLocalColumnWidths((prev) => ({ ...prev, [column.id]: defW }))
    }
  }

  function applyColumnOrder(nextOrderIds: string[]) {
    setLocalColumnOrder(nextOrderIds)
    const rank = new Map<string, number>()
    nextOrderIds.forEach((id, idx) => rank.set(id, idx))
    setTable((prev) => ({
      ...prev,
      columns: [...prev.columns]
        .map((c) => ({ ...c, ord: rank.get(c.id) ?? c.ord }))
        .sort((a, b) => (a.ord !== b.ord ? a.ord - b.ord : a.id.localeCompare(b.id))),
    }))
    if (canManageSchema) {
      void api
        .updateTable(table.id, { columnOrder: nextOrderIds })
        .then((res) => {
          setTable(res.table)
          onTableChanged?.(res.table)
        })
        .catch((caught) => toast.error(errorMessage(caught)))
    }
  }

  function handleMoveColumn(colId: string, direction: -1 | 1) {
    const ids = orderedColumns.map((c) => c.id)
    const idx = ids.indexOf(colId)
    const targetIdx = idx + direction
    if (idx < 0 || targetIdx < 0 || targetIdx >= ids.length) return
    const next = [...ids]
    const [moved] = next.splice(idx, 1)
    next.splice(targetIdx, 0, moved)
    applyColumnOrder(next)
  }

  function handleToggleColumnVisibility(colId: string) {
    const currentlyHidden = effectiveHiddenIds.has(colId)
    if (!currentlyHidden && visibleColumns.length <= 1) {
      toast.info('至少需保留一列处于显示状态。')
      return
    }
    const nextHidden = new Set(effectiveHiddenIds)
    if (currentlyHidden) nextHidden.delete(colId)
    else nextHidden.add(colId)
    setHiddenColumnIds(nextHidden)

    if (currentlyHidden && omittedColsInCacheRef.current.has(colId)) {
      const nextVisible = orderedColumns.filter((c) => !nextHidden.has(c.id)).map((c) => c.id)
      selectColumnsRef.current = nextHidden.size > 0 ? nextVisible : undefined
      void reloadRows(undefined, true)
    }
  }

  function handleShowAllColumns() {
    if (effectiveHiddenIds.size === 0) return
    const hadOmitted = [...effectiveHiddenIds].some((id) => omittedColsInCacheRef.current.has(id))
    setHiddenColumnIds(new Set())
    selectColumnsRef.current = undefined
    if (hadOmitted) {
      void reloadRows(undefined, true)
    }
  }

  const isCompactGutter = viewportWidth > 0 && viewportWidth < 560
  const gutterWidth = isCompactGutter
    ? (effectiveTotal >= 1_000_000 ? 84 : effectiveTotal >= 10_000 ? 72 : 58)
    : (effectiveTotal >= 1_000_000 ? 102 : effectiveTotal >= 10_000 ? 86 : 72)
  const mobileGutterWidth = gutterWidth

  const columns = orderedColumns
  const totalGridWidth = useMemo(
    () =>
      gutterWidth +
      visibleColumns.reduce((sum, col) => sum + effectiveColumnWidth(col, localColumnWidths), 0) +
      (canManageSchema ? 116 : 0),
    [gutterWidth, visibleColumns, localColumnWidths, canManageSchema],
  )

  const allLoadedSelected = cachedRows.length > 0 && selectedRowIds.size === cachedRows.length
  const hasActiveFilter = appliedFilter.conditions.length > 0 || Boolean(debouncedSearch)

  function handleViewportScroll() {
    const el = viewportRef.current
    if (!el) return
    if (theadWrapRef.current && theadWrapRef.current.scrollLeft !== el.scrollLeft) {
      theadWrapRef.current.scrollLeft = el.scrollLeft
    }
    if (el.scrollLeft !== scrollLeft) {
      setScrollLeft(el.scrollLeft)
    }
    const nextTop = el.scrollTop
    if (nextTop !== scrollTop) {
      setScrollTop(nextTop)
      const progTop = programmaticScrollTopRef.current
      if (progTop !== null && Math.abs(nextTop - progTop) <= 1) {
        programmaticScrollTopRef.current = null
      } else if (effectiveTotal > 200) {
        setScrollBadgeVisible(true)
        if (scrollBadgeTimerRef.current !== null) {
          window.clearTimeout(scrollBadgeTimerRef.current)
        }
        scrollBadgeTimerRef.current = window.setTimeout(() => {
          setScrollBadgeVisible(false)
          scrollBadgeTimerRef.current = null
        }, 900)
      }
    }
  }

  const filterableColumns = useMemo(
    () => columns.filter((col) => operatorsForColumnType(col.type).length > 0),
    [columns],
  )
  const sortableColumns = useMemo(() => columns.filter((col) => columnSupportsSort(col)), [columns])

  const rowLabelForId = useCallback(
    (rowId: string) => {
      void cacheVersion
      const found = findGlobalRowIndex(rowId)
      if (!found) return undefined
      const title = found.row.cells[table.primaryColId]
      return typeof title === 'string' && title.trim() ? `第 ${found.globalIndex + 1} 行 · ${title}` : `第 ${found.globalIndex + 1} 行`
    },
    [cacheVersion, table.primaryColId],
  )

  const colLabelForId = useCallback(
    (colId: string) => columns.find((c) => c.id === colId)?.name,
    [columns],
  )

  const selfViewerId = publicShare ? `public:${publicShare.visitorId}` : currentUserId

  // Real-time WebSocket collaboration handler: instant in-place scalar sync + cell flash pulse + causal reconciliation
  const handleRemoteMutation = useCallback(
    (event: TableCollabMutatedEvent) => {
      const prevMinRevision = minRevisionRef.current
      minRevisionRef.current = Math.max(prevMinRevision, event.revision)
      const { scalarPatches, rowIds, colIds } = event
      const canApplyPurelyInPlace =
        event.kind === 'rows_patch' &&
        scalarPatches && scalarPatches.length > 0 &&
        rowIds?.length === scalarPatches.length &&
        colIds && colIds.length > 0 && colIds.every((colId) => scalarPatchColumns.has(colId)) &&
        event.schemaVersion === table.schemaVersion &&
        event.defaultRowHeight === table.defaultRowHeight

      if (event.defaultRowHeight && event.defaultRowHeight !== table.defaultRowHeight) {
        setTable((prev) => event.revision >= prev.revision
          ? { ...prev, defaultRowHeight: event.defaultRowHeight, revision: event.revision }
          : prev)
      }
      if (!isPublic && event.schemaVersion > table.schemaVersion) {
        void api
          .table(table.id)
          .then((detail) => {
            setTable(detail.table)
            setPermissions(detail.permissions)
            onTableChanged?.(detail.table)
          })
          .catch(() => {
            // Ignore transient metadata error; row reload below also refreshes columns.
          })
      }

      let patchedInPlace = false
      if (scalarPatches?.length) {
        const nowMs = performance.now()
        const flashColor = collaboratorColor(event.actorId || 'peer')
        const patchesByRowId = new Map(scalarPatches.map((patch) => [patch.rowId, patch]))
        const dirtyPages = new Map<number, TableRow[]>()
        for (const patch of scalarPatches) {
          const loc = rowLocationMapRef.current.get(patch.rowId)
          if (!loc) continue
          const basePage = dirtyPages.get(loc.pageIndex) ?? pageCacheRef.current.get(loc.pageIndex)
          if (!basePage) continue
          const row = basePage[loc.index]
          if (!row || row.id !== patch.rowId || patch.version <= row.version) continue
          const updatedPage = dirtyPages.get(loc.pageIndex) ?? [...basePage]
          updatedPage[loc.index] = applyTableRowScalarPatch(row, patch)
          dirtyPages.set(loc.pageIndex, updatedPage)
          if (event.actorId !== selfViewerId) {
            for (const colId of Object.keys(patch.cells)) {
              cellFlashesRef.current.set(`${row.id}:${colId}`, {
                color: flashColor,
                startedAt: nowMs,
                expiresAt: nowMs + 1350,
              })
            }
          }
        }
        for (const [pageIndex, updatedPage] of dirtyPages) {
          pageCacheRef.current.set(pageIndex, updatedPage)
          patchedInPlace = true
        }
        if (patchedInPlace) {
          setCacheVersion((v) => v + 1)
          requestOverlayDraw()
        }
        if (drawerTarget?.tableId === table.id) {
          const patch = patchesByRowId.get(drawerTarget.rowId)
          if (patch) drawerRef.current?.applyScalarPatch(patch)
        }
      }

      if (canApplyPurelyInPlace) {
        setTable((prev) => event.revision > prev.revision ? { ...prev, revision: event.revision } : prev)
        return
      }

      // Append-only fast path (unfiltered + natural row_seq order): existing full pages are immutable,
      // so preserve cached pages & anchor firstRowFloat in >444k scaled mode with zero skeleton flash.
      const prevTotal = scrollGeometryRef.current.effectiveTotal
      const canApplyAppendWithoutEviction =
        event.kind === 'rows_append' &&
        !hasActiveFilter &&
        appliedSort.length === 0 &&
        event.schemaVersion === table.schemaVersion &&
        (!event.defaultRowHeight || event.defaultRowHeight === table.defaultRowHeight) &&
        event.rowEstimate > prevTotal &&
        pageCacheRef.current.size > 0

      if (canApplyAppendWithoutEviction) {
        setTable((prev) =>
          event.revision > prev.revision
            ? { ...prev, revision: event.revision, rowEstimate: Math.max(prev.rowEstimate, event.rowEstimate) }
            : prev,
        )
        applyTotalPreservingViewport(event.rowEstimate, true)
        const oldTailPage = Math.floor(Math.max(0, prevTotal) / PAGE_LIMIT)
        const cachedTail = pageCacheRef.current.get(oldTailPage)
        if (cachedTail && cachedTail.length < PAGE_LIMIT) {
          void refreshTailPageInPlace(oldTailPage, event.revision)
        }
        return
      }

      // Skip redundant full reload for our own mutation echo already reconciled locally.
      if (
        event.actorId &&
        event.actorId === selfViewerId &&
        event.revision <= prevMinRevision &&
        event.schemaVersion <= table.schemaVersion &&
        (!event.defaultRowHeight || event.defaultRowHeight === table.defaultRowHeight)
      ) {
        return
      }

      const nowMs = Date.now()
      if (remoteReloadFirstQueuedAtRef.current === null) {
        remoteReloadFirstQueuedAtRef.current = nowMs
      }
      const maxWaitMs = 1000
      const remainingMaxWait = Math.max(0, maxWaitMs - (nowMs - remoteReloadFirstQueuedAtRef.current))
      if (remoteReloadTimerRef.current !== null && remainingMaxWait === 0) {
        return
      }
      if (remoteReloadTimerRef.current !== null) {
        window.clearTimeout(remoteReloadTimerRef.current)
      }
      const desiredDelay = (patchedInPlace ? 240 : 60) + Math.floor(Math.random() * 160)
      remoteReloadTimerRef.current = window.setTimeout(() => {
        remoteReloadTimerRef.current = null
        remoteReloadFirstQueuedAtRef.current = null
        void reloadRowsRef.current(minRevisionRef.current, true)
      }, Math.min(desiredDelay, remainingMaxWait))
    },
    [
      api,
      table.id,
      table.defaultRowHeight,
      table.schemaVersion,
      scalarPatchColumns,
      isPublic,
      selfViewerId,
      onTableChanged,
      drawerTarget,
      requestOverlayDraw,
      hasActiveFilter,
      appliedSort.length,
      applyTotalPreservingViewport,
      refreshTailPageInPlace,
    ],
  )

  const handleWelcomeRevision = useCallback((revision: number) => {
    if (minRevisionRef.current > 0 && revision > minRevisionRef.current) {
      void reloadRowsRef.current(revision, true)
    }
  }, [])

  const { viewers, viewersRef, updateLocalCursor } = useTableCollab({
    api,
    tableId: table.id,
    active,
    shareFocus,
    focusedRowId,
    focusedColId,
    editing: Boolean(editingCell || selectOverlay || richTextEditor || relationPickerTarget || imagePickerTarget || attachmentPickerTarget),
    viewportFirstRow: Math.max(0, Math.floor(firstRowFloat)),
    publicShare: publicShare
      ? {
          shareToken: publicShare.shareToken,
          viewToken: publicShare.viewToken,
          visitorId: publicShare.visitorId,
          visitorName: publicShare.visitorName,
          isSnapshot: publicShare.isSnapshot,
          onExpired: publicShare.onExpired,
          onViewersChange: publicShare.onViewersChange,
        }
      : undefined,
    onRemoteMutation: handleRemoteMutation,
    onWelcomeRevision: handleWelcomeRevision,
    onOverlayPresenceChange: requestOverlayDraw,
  })

  const presenceCallbacksRef = useRef({ rowLabelForId, colLabelForId, handleJumpToRow, handleJumpToRowIndex })
  presenceCallbacksRef.current = { rowLabelForId, colLabelForId, handleJumpToRow, handleJumpToRowIndex }

  useEffect(() => {
    const reg = publicShare?.onRegisterPresenceActions
    if (!reg) return
    reg({
      rowLabelForId: (rowId: string) => presenceCallbacksRef.current.rowLabelForId(rowId),
      colLabelForId: (colId: string) => presenceCallbacksRef.current.colLabelForId(colId),
      jumpToRow: (rowId: string) => presenceCallbacksRef.current.handleJumpToRow(rowId),
      jumpToRowIndex: (rowIndex: number) => presenceCallbacksRef.current.handleJumpToRowIndex(rowIndex),
    })
    return () => {
      reg(null)
    }
  }, [publicShare?.onRegisterPresenceActions])

  const tableActionItems = useMemo<ActionMenuItem[]>(() => {
    if (!canManageSchema) return []
    return [
      {
        id: 'rename-table',
        label: '重命名 / 编辑说明',
        icon: <Edit3 size={14} />,
        onSelect: () => {
          setRenameTableName(table.name)
          setRenameTableDesc(table.description)
          setRenameTableOpen(true)
        },
      },
      {
        id: 'delete-table',
        label: '删除表格',
        icon: <Trash2 size={14} />,
        danger: true,
        onSelect: () => setDeleteTableOpen(true),
      },
    ]
  }, [canManageSchema, table.name, table.description])

  // =========================================================================
  // Animated Column Layout & Smooth Pointer Column Reorder (Zero-1-Frame-Snap Spring!)
  // =========================================================================
  const { baseLeftById, targetLeftById, widthById } = useMemo(
    () =>
      computeColumnTargetPositions(
        gutterWidth,
        visibleColumns,
        localColumnWidths,
        activeColDrag?.previewOrderIds ?? null,
      ),
    [gutterWidth, visibleColumns, localColumnWidths, activeColDrag?.previewOrderIds],
  )

  const widthsKey = useMemo(
    () => visibleColumns.map((c) => `${c.id}:${widthById[c.id] ?? 0}`).join('|'),
    [visibleColumns, widthById],
  )

  // Synchronize non-reorder geometry (initial mount, gutter width change, or live column width resize) with 0ms lag,
  // while preserving exact pre-shift coordinates whenever column order changes so Frame 0 never snaps!
  const springState = colSpringRef.current
  if (springState.prevGutter === 0) {
    springState.x = { ...targetLeftById }
    springState.v = {}
    springState.prevGutter = gutterWidth
    springState.prevWidthsKey = widthsKey
  } else if (
    (springState.prevGutter !== gutterWidth || springState.prevWidthsKey !== widthsKey) &&
    !activeColDrag &&
    !settlingColId
  ) {
    springState.x = { ...targetLeftById }
    springState.v = {}
    springState.prevGutter = gutterWidth
    springState.prevWidthsKey = widthsKey
  } else {
    for (const col of visibleColumns) {
      if (springState.x[col.id] === undefined) {
        springState.x[col.id] = targetLeftById[col.id] ?? gutterWidth
      }
    }
    springState.prevGutter = gutterWidth
    springState.prevWidthsKey = widthsKey
  }

  // Run critically-damped spring whenever any column needs to slide aside or settle into its drop slot
  useEffect(() => {
    const state = colSpringRef.current
    const pinnedId = activeColDrag?.colId ?? null
    const reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (reduceMotion) {
      state.x = { ...targetLeftById }
      state.v = {}
      setSettlingColId(null)
      setColAnimTick((t) => t + 1)
      return
    }

    const needsMotion = Object.entries(targetLeftById).some(([id, targetX]) => {
      if (id === pinnedId) return false
      const curX = state.x[id] ?? targetX
      const curV = state.v[id] ?? 0
      return Math.abs(targetX - curX) > 0.3 || Math.abs(curV) > 4
    })

    if (!needsMotion) {
      if (settlingColId && !pinnedId) {
        setSettlingColId(null)
      }
      return
    }

    let rafId: number | null = null
    let prevTs = typeof performance !== 'undefined' ? performance.now() : Date.now()

    const tick = (nowTs: number) => {
      const dt = nowTs - prevTs
      prevTs = nowTs
      const stepped = stepColumnSprings(state.x, state.v, targetLeftById, dt, pinnedId)
      state.x = stepped.positions
      state.v = stepped.velocities
      setColAnimTick((t) => t + 1)
      if (stepped.moving) {
        rafId = window.requestAnimationFrame(tick)
      } else if (!pinnedId) {
        setSettlingColId(null)
      }
    }

    rafId = window.requestAnimationFrame(tick)
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId)
    }
  }, [targetLeftById, activeColDrag?.colId, settlingColId])

  const columnVisualMetrics = useMemo<ColumnVisualMetric[]>(() => {
    void colAnimTick
    const curXMap = colSpringRef.current.x
    return visibleColumns.map((column, colIndex) => {
      const baseLeft = baseLeftById[column.id] ?? gutterWidth
      const targetLeft = targetLeftById[column.id] ?? baseLeft
      const visualLeft = curXMap[column.id] ?? targetLeft
      return {
        column,
        colIndex,
        isPinnedFirst: colIndex === 0,
        width: widthById[column.id] ?? effectiveColumnWidth(column, localColumnWidths),
        baseLeft,
        targetLeft,
        visualLeft,
      }
    })
  }, [visibleColumns, baseLeftById, targetLeftById, colAnimTick, widthById, gutterWidth, localColumnWidths])

  function startHeaderColumnDrag(event: React.PointerEvent<HTMLDivElement>, column: TableColumn) {
    if (event.button !== 0 || activeColResizeId) return
    const targetEl = event.target as HTMLElement | null
    if (targetEl?.closest('button, input, [role="separator"], .action-menu')) return
    const isPinnedFirst = visibleColumns[0]?.id === column.id
    if (isPinnedFirst && scrollLeft > 2) return

    const startClientX = event.clientX
    const startScrollLeft = viewportRef.current?.scrollLeft ?? 0
    const initialOriginLeft = colSpringRef.current.x[column.id] ?? baseLeftById[column.id] ?? gutterWidth
    const colWidth = widthById[column.id] ?? effectiveColumnWidth(column, localColumnWidths)
    const allIds = orderedColumns.map((c) => c.id)
    const visIds = visibleColumns.map((c) => c.id)
    const allowMovePrimary = startScrollLeft <= 2

    let started = false
    let latestPreview = allIds
    let latestLiveLeft = initialOriginLeft
    let lastClientX = startClientX
    let autoScrollRaf: number | null = null

    const updateDragAtClientX = (clientX: number) => {
      const dxScreen = clientX - startClientX
      const curScrollLeft = viewportRef.current?.scrollLeft ?? startScrollLeft
      const scrollDelta = isPinnedFirst ? 0 : curScrollLeft - startScrollLeft
      const minLeft = allowMovePrimary ? gutterWidth : gutterWidth + (widthById[visIds[0]!] ?? 200)
      const maxLeft = Math.max(minLeft, totalGridWidth - colWidth)
      latestLiveLeft = Math.max(minLeft, Math.min(maxLeft, initialOriginLeft + dxScreen + scrollDelta))
      const liveCenter = latestLiveLeft + colWidth * 0.5

      latestPreview = resolvePreviewOrderForDrag(
        allIds,
        visIds,
        column.id,
        liveCenter,
        widthById,
        gutterWidth,
        allowMovePrimary,
        latestPreview,
      )
      setActiveColDrag({
        colId: column.id,
        liveLogicalLeft: latestLiveLeft,
        previewOrderIds: latestPreview,
      })
    }

    const stepEdgeAutoScroll = () => {
      const vp = viewportRef.current
      if (!vp || !started) {
        autoScrollRaf = null
        return
      }
      const rect = vp.getBoundingClientRect()
      const edgeZone = 52
      let speed = 0
      if (lastClientX > rect.right - edgeZone) {
        speed = Math.min(18, ((lastClientX - (rect.right - edgeZone)) / edgeZone) * 14)
      } else if (lastClientX < rect.left + gutterWidth + edgeZone) {
        speed = -Math.min(18, ((rect.left + gutterWidth + edgeZone - lastClientX) / edgeZone) * 14)
      }
      if (Math.abs(speed) > 0.5) {
        const prevSl = vp.scrollLeft
        vp.scrollLeft = Math.max(0, prevSl + speed)
        if (vp.scrollLeft !== prevSl) {
          if (theadWrapRef.current) theadWrapRef.current.scrollLeft = vp.scrollLeft
          setScrollLeft(vp.scrollLeft)
          updateDragAtClientX(lastClientX)
        }
        autoScrollRaf = window.requestAnimationFrame(stepEdgeAutoScroll)
      } else {
        autoScrollRaf = null
      }
    }

    const onMove = (moveEv: PointerEvent) => {
      lastClientX = moveEv.clientX
      const dxScreen = moveEv.clientX - startClientX
      if (!started) {
        if (Math.abs(dxScreen) < 4) return
        started = true
        setSettlingColId(null)
        setEditingCell(null)
        setSelectOverlay(null)
      }
      updateDragAtClientX(moveEv.clientX)
      if (autoScrollRaf === null) {
        autoScrollRaf = window.requestAnimationFrame(stepEdgeAutoScroll)
      }
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (autoScrollRaf !== null) {
        window.cancelAnimationFrame(autoScrollRaf)
        autoScrollRaf = null
      }
      if (!started) return
      // Seed exact release position into spring so the dropped column glides smoothly into its landing slot!
      colSpringRef.current.x[column.id] = latestLiveLeft
      colSpringRef.current.v[column.id] = 0
      setSettlingColId(column.id)
      setActiveColDrag(null)
      const unchanged = latestPreview.length === allIds.length && latestPreview.every((id, i) => id === allIds[i])
      if (!unchanged) {
        applyColumnOrder(latestPreview)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const canvasVisibleRows = useMemo<CanvasVisibleRow[]>(() => {
    void cacheVersion
    if (effectiveTotal <= 0 || endIndex <= startIndex) return []
    const list: CanvasVisibleRow[] = []
    for (let rowIndex = startIndex; rowIndex < endIndex; rowIndex += 1) {
      const pageIdx = Math.floor(rowIndex / PAGE_LIMIT)
      const row = pageCacheRef.current.get(pageIdx)?.[rowIndex % PAGE_LIMIT]
      const height = rowHeightFor(rowIndex, row)
      const absTop = isScaledScroll
        ? (scaledWindowTops.get(rowIndex) ?? Math.round(scrollTop + (rowIndex - firstRowFloat) * baseRowHeight))
        : unscaledRowTop(sparseRowMetrics, rowIndex)
      list.push({
        rowIndex,
        row,
        viewportY: absTop - scrollTop,
        height,
      })
    }
    return list
  }, [
    cacheVersion,
    effectiveTotal,
    startIndex,
    endIndex,
    isScaledScroll,
    scaledWindowTops,
    scrollTop,
    firstRowFloat,
    baseRowHeight,
    sparseRowMetrics,
    customRowHeights,
  ])

  const activeColDragVisual = useMemo<ActiveColumnDragVisual | null>(() => {
    if (!activeColDrag) return null
    return {
      colId: activeColDrag.colId,
      liveLogicalLeft: activeColDrag.liveLogicalLeft,
      targetLogicalLeft: targetLeftById[activeColDrag.colId] ?? activeColDrag.liveLogicalLeft,
      width: widthById[activeColDrag.colId] ?? 160,
    }
  }, [activeColDrag, targetLeftById, widthById])

  const { shareToken, viewToken, visitorId } = publicShare ?? {}
  const publicAssetScopeBase = useMemo(
    () => shareToken && viewToken && visitorId ? { shareToken, viewToken, visitorId } : undefined,
    [shareToken, viewToken, visitorId],
  )

  const editingOverlayKey = editingCell
    ? `${editingCell.rowId}:${editingCell.colId}`
    : selectOverlay
      ? `${selectOverlay.rowId}:${selectOverlay.colId}`
      : null

  const canvasRenderParams = useMemo<CanvasGridRenderParams>(
    () => ({
      viewportWidth,
      viewportHeight,
      scrollLeft,
      gutterWidth,
      columns: columnVisualMetrics,
      rows: canvasVisibleRows,
      selectedRowIds,
      focusedRowId,
      focusedColId,
      editingCellKey: editingOverlayKey,
      hoveredRowIndex,
      hoveredColId,
      hoveredTarget,
      jumpHighlightRowId,
      canWriteRows,
      isPublic,
      apiOrigin: api.origin,
      publicAssetScopeBase,
      numberFormats,
      savingCells,
      activeColumnDrag: activeColDragVisual,
      settlingColId,
      activeColResizeId,
    }),
    [
      viewportWidth,
      viewportHeight,
      scrollLeft,
      gutterWidth,
      columnVisualMetrics,
      canvasVisibleRows,
      selectedRowIds,
      focusedRowId,
      focusedColId,
      editingOverlayKey,
      hoveredRowIndex,
      hoveredColId,
      hoveredTarget,
      jumpHighlightRowId,
      canWriteRows,
      isPublic,
      api.origin,
      publicAssetScopeBase,
      numberFormats,
      savingCells,
      activeColDragVisual,
      settlingColId,
      activeColResizeId,
    ],
  )

  const savingCellCount = Object.keys(savingCells).length
  const showCanvas = effectiveTotal > 0 && (!loading || cachedRows.length > 0)

  useEffect(() => {
    void canvasAssetTick
    const canvas = canvasRef.current
    const overlay = overlayCanvasRef.current
    const host = gridFrameRef.current
    if (!showCanvas || !canvas || !overlay || !host) return

    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
    const pxW = Math.max(1, Math.round(viewportWidth * dpr))
    const pxH = Math.max(1, Math.round(viewportHeight * dpr))
    for (const layer of [canvas, overlay]) {
      if (layer.width !== pxW) layer.width = pxW
      if (layer.height !== pxH) layer.height = pxH
    }

    const theme = resolveCanvasTheme(host, themeTick)
    const textCache = textCacheRef.current!
    const imagePool = imagePoolRef.current!
    const ctx = canvas.getContext('2d')
    if (ctx) drawTableCanvas(ctx, dpr, theme, canvasRenderParams, textCache, imagePool)

    const overlayCtx = overlay.getContext('2d')
    if (!overlayCtx) return
    const paintOverlay = () => {
      const animating = drawTableOverlayCanvas(overlayCtx, dpr, theme, {
        grid: canvasRenderParams,
        collaborators: viewersRef.current,
        selfViewerId,
        cellFlashes: cellFlashesRef.current,
        cursors: cursorMotionRef.current,
        firstRowFloat,
        baseRowHeight,
        nowMs: performance.now(),
      }, textCache, imagePool)
      if (animating) requestOverlayDraw()
    }
    paintOverlayRef.current = paintOverlay
    paintOverlay()
    return () => {
      paintOverlayRef.current = null
      if (overlayFrameRef.current !== null) {
        window.cancelAnimationFrame(overlayFrameRef.current)
        overlayFrameRef.current = null
      }
    }
  }, [showCanvas, canvasRenderParams, viewportWidth, viewportHeight, canvasAssetTick, themeTick,
    viewersRef, selfViewerId, firstRowFloat, baseRowHeight, requestOverlayDraw])

  function startInlineEdit(
    row: TableRow,
    column: TableColumn,
    options?: { seedChar?: string; selectAll?: boolean },
  ) {
    setFocusedRowId(row.id)
    setFocusedColId(column.id)
    if (!canWriteRows) return
    if (column.type === 'lookup') return
    if (column.type === 'boolean') {
      const cur = row.cells[column.id] === true
      void handlePatchRow(row.id, { [column.id]: !cur }, row.version).catch((caught) =>
        toast.error(errorMessage(caught)),
      )
      return
    }
    if (column.type === 'relation') {
      if (!isPublic && column.config.targetTableId) setRelationPickerTarget({ row, col: column })
      return
    }
    if (column.type === 'image') {
      if (!isPublic) setImagePickerTarget({ row, col: column })
      return
    }
    if (column.type === 'attachment') {
      if (!isPublic) setAttachmentPickerTarget({ row, col: column })
      return
    }
    if (column.type === 'single_select' || column.type === 'multi_select') {
      setEditingCell(null)
      setSelectOverlay({ rowId: row.id, colId: column.id })
      return
    }
    if (column.type === 'json') {
      const val = row.cells[column.id]
      setRichTextEditor({
        row,
        col: column,
        draft: val !== undefined && val !== null ? (typeof val === 'string' ? val : JSON.stringify(val, null, 2)) : '{}',
      })
      return
    }
    const raw = row.cells[column.id]
    const draft =
      options?.seedChar !== undefined
        ? options.seedChar
        : column.type === 'datetime'
          ? isoToDatetimeLocal(raw)
          : raw === undefined || raw === null
            ? ''
            : String(raw)
    setSelectOverlay(null)
    setEditingCell({
      rowId: row.id,
      colId: column.id,
      draft,
      selectAll: options?.selectAll ?? options?.seedChar === undefined,
    })
  }

  function moveFocusRelative(dRow: number, dCol: number) {
    if (visibleColumns.length === 0 || effectiveTotal <= 0) return
    const curFound = focusedRowId ? findGlobalRowIndex(focusedRowId) : null
    const curRowIdx = curFound ? curFound.globalIndex : Math.max(0, Math.floor(firstRowFloat))
    const curColIdx = Math.max(
      0,
      focusedColId ? visibleColumns.findIndex((c) => c.id === focusedColId) : 0,
    )

    let nextColIdx = curColIdx + dCol
    let nextRowIdx = curRowIdx + dRow
    if (nextColIdx >= visibleColumns.length) {
      nextColIdx = 0
      nextRowIdx += 1
    } else if (nextColIdx < 0) {
      nextColIdx = visibleColumns.length - 1
      nextRowIdx -= 1
    }
    nextRowIdx = Math.max(0, Math.min(effectiveTotal - 1, nextRowIdx))

    const nextCol = visibleColumns[nextColIdx]
    if (nextCol) {
      setFocusedColId(nextCol.id)
      const vp = viewportRef.current
      const metric = columnVisualMetrics[nextColIdx]
      const pinnedW = columnVisualMetrics[0]?.isPinnedFirst
        ? gutterWidth + columnVisualMetrics[0].width
        : gutterWidth
      if (vp && metric && !metric.isPinnedFirst) {
        if (metric.targetLeft - vp.scrollLeft < pinnedW) {
          vp.scrollLeft = Math.max(0, metric.targetLeft - pinnedW)
        } else if (metric.targetLeft + metric.width - vp.scrollLeft > viewportWidth) {
          vp.scrollLeft = metric.targetLeft + metric.width - viewportWidth + 12
        }
      }
    }

    const pageIdx = Math.floor(nextRowIdx / PAGE_LIMIT)
    const targetRow = pageCacheRef.current.get(pageIdx)?.[nextRowIdx % PAGE_LIMIT]
    if (targetRow) {
      setFocusedRowId(targetRow.id)
    }
    if (nextRowIdx < Math.ceil(firstRowFloat) || nextRowIdx >= Math.floor(firstRowFloat + visibleCapacity) - 1) {
      scrollViewportToRowIndex(nextRowIdx)
    }
  }

  function handleOverlayAfterCommitMove(move: OverlayMoveDirection) {
    if (move === 'down') moveFocusRelative(1, 0)
    else if (move === 'next') moveFocusRelative(0, 1)
    else if (move === 'prev') moveFocusRelative(0, -1)
    gridFrameRef.current?.focus({ preventScroll: true })
  }

  function resolveCanvasLocalCoords(event: React.MouseEvent<HTMLElement>): { vx: number; vy: number } {
    const el = canvasRef.current ?? event.currentTarget
    const rect = el.getBoundingClientRect()
    return {
      vx: event.clientX - rect.left,
      vy: event.clientY - rect.top,
    }
  }

  function reportCursorAtViewportXY(vx: number, vy: number, hit: ReturnType<typeof hitTestTableCanvas>) {
    if (hit.kind === 'empty') {
      updateLocalCursor(undefined)
    } else if (hit.kind === 'gutter' || hit.kind === 'row-checkbox' || hit.kind === 'row-expand' || hit.kind === 'row-resize') {
      const visRow = canvasVisibleRows.find((r) => r.rowIndex === hit.rowIndex)
      updateLocalCursor({
        ...(visRow?.row ? { rowId: visRow.row.id } : {}),
        rowIndex: hit.rowIndex,
        colId: '__gutter__',
        relX: Math.max(0, Math.min(1, vx / Math.max(1, gutterWidth))),
        relY: visRow ? Math.max(0, Math.min(1, (vy - visRow.viewportY) / Math.max(1, visRow.height))) : 0.5,
      })
    } else if ('col' in hit && 'rowIndex' in hit) {
      const visRow = canvasVisibleRows.find((r) => r.rowIndex === hit.rowIndex)
      const colMetric = columnVisualMetrics.find((c) => c.column.id === hit.col.id)
      const sx = colMetric ? columnScreenX(colMetric, scrollLeft, activeColDragVisual) : 0
      const cw = colMetric?.width ?? 160
      updateLocalCursor({
        ...(visRow?.row ? { rowId: visRow.row.id } : {}),
        rowIndex: hit.rowIndex,
        colId: hit.col.id,
        relX: Math.max(0, Math.min(1, (vx - sx) / Math.max(1, cw))),
        relY: visRow ? Math.max(0, Math.min(1, (vy - visRow.viewportY) / Math.max(1, visRow.height))) : 0.5,
      })
    }
  }

  function handleCanvasPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const { vx, vy } = resolveCanvasLocalCoords(event)
    const ctx = canvasRef.current?.getContext('2d')
    const hit = hitTestTableCanvas(vx, vy, canvasRenderParams, textCacheRef.current!, ctx)

    let nextRowIdx: number | null = null
    let nextColId: string | null = null
    if (hit.kind !== 'empty' && hit.kind !== 'col-resize') {
      nextRowIdx = hit.rowIndex
      if ('col' in hit) nextColId = hit.col.id
    }
    if (nextRowIdx !== hoveredRowIndex) setHoveredRowIndex(nextRowIdx)
    if (nextColId !== hoveredColId) setHoveredColId(nextColId)
    const nextTarget = hit.kind === 'empty' ? null : hit
    setHoveredTarget((prev) => (sameCanvasHitTarget(prev, nextTarget) ? prev : nextTarget))
    if (hit.kind !== 'col-resize') {
      reportCursorAtViewportXY(vx, vy, hit)
    }
  }

  function handleStickySurfacePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (event.target === canvasRef.current) return
    const { vx, vy } = resolveCanvasLocalCoords(event)
    const ctx = canvasRef.current?.getContext('2d')
    const hit = hitTestTableCanvas(vx, vy, canvasRenderParams, textCacheRef.current!, ctx)
    reportCursorAtViewportXY(vx, vy, hit)
  }

  function handleCanvasPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    if (event.button !== 0) return
    const { vx, vy } = resolveCanvasLocalCoords(event)
    const ctx = canvasRef.current?.getContext('2d')
    const hit = hitTestTableCanvas(vx, vy, canvasRenderParams, textCacheRef.current!, ctx)
    if (hit.kind === 'col-resize') {
      event.preventDefault()
      startColumnResizeAtClientX(event.clientX, hit.col, hit.initialWidth)
      return
    }
    if (hit.kind === 'row-resize') {
      event.preventDefault()
      startCanvasRowResize(event.clientY, hit.row, hit.rowIndex, hit.initialHeight)
    }
  }

  function handleCanvasClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const { vx, vy } = resolveCanvasLocalCoords(event)
    const ctx = canvasRef.current?.getContext('2d')
    const hit = hitTestTableCanvas(vx, vy, canvasRenderParams, textCacheRef.current!, ctx)

    if (hit.kind === 'empty' || hit.kind === 'row-resize' || hit.kind === 'col-resize') return

    if (hit.kind === 'row-checkbox') {
      setSelectedRowIds((prev) => {
        const next = new Set(prev)
        if (next.has(hit.row.id)) next.delete(hit.row.id)
        else next.add(hit.row.id)
        return next
      })
      gridFrameRef.current?.focus({ preventScroll: true })
      return
    }

    if (hit.kind === 'row-expand') {
      setFocusedRowId(hit.row.id)
      setDrawerTarget({ tableId: table.id, rowId: hit.row.id })
      return
    }

    if (hit.kind === 'gutter') {
      if (hit.row) setFocusedRowId(hit.row.id)
      gridFrameRef.current?.focus({ preventScroll: true })
      return
    }

    if (hit.kind === 'boolean-toggle') {
      setFocusedRowId(hit.row.id)
      setFocusedColId(hit.col.id)
      const cur = hit.row.cells[hit.col.id] === true
      void handlePatchRow(hit.row.id, { [hit.col.id]: !cur }, hit.row.version).catch((caught) =>
        toast.error(errorMessage(caught)),
      )
      gridFrameRef.current?.focus({ preventScroll: true })
      return
    }

    if (hit.kind === 'relation-chip') {
      setFocusedRowId(hit.row.id)
      setFocusedColId(hit.col.id)
      const targetTableId = hit.link.tableId ?? hit.col.config.targetTableId ?? table.id
      if (hit.link.id) {
        setDrawerTarget({ tableId: targetTableId, rowId: hit.link.id })
      }
      return
    }

    if (hit.kind === 'relation-overflow') {
      setFocusedRowId(hit.row.id)
      setFocusedColId(hit.col.id)
      setDrawerTarget({ tableId: table.id, rowId: hit.row.id })
      return
    }

    if (hit.kind === 'image-thumb') {
      setFocusedRowId(hit.row.id)
      setFocusedColId(hit.col.id)
      setLightboxState({
        refs: hit.refs,
        index: hit.thumbIndex,
        columnName: hit.col.name,
        rowId: hit.row.id,
      })
      return
    }

    if (hit.kind === 'attachment-chip' || hit.kind === 'url-link') {
      setFocusedRowId(hit.row.id)
      setFocusedColId(hit.col.id)
      window.open(hit.href, '_blank', 'noopener,noreferrer')
      return
    }

    if (hit.kind === 'cell-action') {
      setFocusedRowId(hit.row.id)
      setFocusedColId(hit.col.id)
      if (hit.action === 'edit-relation') setRelationPickerTarget({ row: hit.row, col: hit.col })
      else if (hit.action === 'edit-image') setImagePickerTarget({ row: hit.row, col: hit.col })
      else if (hit.action === 'edit-attachment') setAttachmentPickerTarget({ row: hit.row, col: hit.col })
      else if (hit.action === 'edit-multi-select') setSelectOverlay({ rowId: hit.row.id, colId: hit.col.id })
      else if (hit.action === 'edit-long-text') {
        const text = typeof hit.row.cells[hit.col.id] === 'string' ? String(hit.row.cells[hit.col.id]) : ''
        setRichTextEditor({ row: hit.row, col: hit.col, draft: text })
      } else if (hit.action === 'edit-json') {
        const val = hit.row.cells[hit.col.id]
        setRichTextEditor({
          row: hit.row,
          col: hit.col,
          draft: val !== undefined && val !== null ? (typeof val === 'string' ? val : JSON.stringify(val, null, 2)) : '{}',
        })
      }
      return
    }

    if (hit.kind === 'cell') {
      const alreadyFocused = Boolean(hit.row && focusedRowId === hit.row.id && focusedColId === hit.col.id)
      if (hit.row) setFocusedRowId(hit.row.id)
      setFocusedColId(hit.col.id)
      setEditingCell(null)
      if (
        alreadyFocused &&
        hit.row &&
        canWriteRows &&
        (hit.col.type === 'single_select' || hit.col.type === 'multi_select')
      ) {
        setSelectOverlay({ rowId: hit.row.id, colId: hit.col.id })
        return
      }
      setSelectOverlay(null)
      gridFrameRef.current?.focus({ preventScroll: true })
    }
  }

  function handleCanvasDoubleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const { vx, vy } = resolveCanvasLocalCoords(event)
    const ctx = canvasRef.current?.getContext('2d')
    const hit = hitTestTableCanvas(vx, vy, canvasRenderParams, textCacheRef.current!, ctx)
    if (hit.kind === 'col-resize') {
      resetColumnWidth(hit.col)
      return
    }
    if (hit.kind === 'row-resize') {
      resetSingleRowHeight(hit.row.id)
      return
    }
    if ('row' in hit && hit.row && 'col' in hit) {
      startInlineEdit(hit.row, hit.col)
    }
  }

  async function handleDuplicateRow(sourceRow: TableRow) {
    if (!canWriteRows || mutating) return
    setMutating(true)
    try {
      const clonedCells: Record<string, unknown> = {}
      for (const col of table.columns) {
        if (col.type === 'lookup') continue
        const raw = sourceRow.cells[col.id]
        if (raw === undefined || raw === null) continue
        if (col.type === 'relation') {
          const ids = extractRelationLinks(raw)
            .filter((l) => !l.restricted && l.id)
            .map((l) => l.id)
          if (ids.length > 0) clonedCells[col.id] = ids
          continue
        }
        if (col.id === table.primaryColId || col.unique) {
          if (typeof raw === 'string') {
            const suffix = Math.random().toString(36).slice(2, 6)
            clonedCells[col.id] = col.unique ? `${raw}（副本 ${suffix}）` : `${raw}（副本）`
          } else if (typeof raw === 'number' && !col.unique) {
            clonedCells[col.id] = raw
          }
          continue
        }
        clonedCells[col.id] = raw
      }
      if (table.primaryColId && clonedCells[table.primaryColId] === undefined) {
        clonedCells[table.primaryColId] = `记录副本 ${total + 1}`
      }
      const res = publicShare
        ? await api.appendPublicTableShareRows(publicShare.shareToken, {
            visitorId: publicShare.visitorId,
            visitorName: publicShare.visitorName,
            viewToken: publicShare.viewToken,
            rows: [{ cells: clonedCells }],
          })
        : await api.appendTableRows(table.id, [{ cells: clonedCells }])
      minRevisionRef.current = Math.max(minRevisionRef.current, res.revision)
      const createdId = res.rowIds[0]
      await reloadRows(res.revision, true)
      if (createdId) {
        setFocusedRowId(createdId)
        setJumpHighlightRowId(createdId)
        window.setTimeout(() => {
          setJumpHighlightRowId((cur) => (cur === createdId ? null : cur))
        }, 1600)
      }
      toast.success('已创建行副本')
    } catch (caught) {
      toast.error(errorMessage(caught))
    } finally {
      setMutating(false)
    }
  }

  function handleCanvasContextMenu(event: React.MouseEvent<HTMLCanvasElement>) {
    event.preventDefault()
    event.stopPropagation()
    const { vx, vy } = resolveCanvasLocalCoords(event)
    const ctx = canvasRef.current?.getContext('2d')
    const hit = hitTestTableCanvas(vx, vy, canvasRenderParams, textCacheRef.current!, ctx)

    const hitRow: TableRow | undefined = 'row' in hit ? hit.row : undefined
    const hitCol: TableColumn | undefined =
      'col' in hit ? hit.col : visibleColumns[0]

    if (hitRow) {
      setFocusedRowId(hitRow.id)
    }
    if (hitCol) {
      setFocusedColId(hitCol.id)
    }
    setEditingCell(null)
    setSelectOverlay(null)

    const entries: TableContextMenuEntry[] = []

    if (hitRow && hitCol) {
      const displayVal = formatCellDisplayText(hitCol, hitRow.cells[hitCol.id], numberFormats[hitCol.id])
      const hasVal = hitRow.cells[hitCol.id] !== undefined && hitRow.cells[hitCol.id] !== null && hitRow.cells[hitCol.id] !== ''

      if (canWriteRows && hitCol.type !== 'lookup') {
        entries.push({
          id: 'ctx-edit-cell',
          label: `编辑「${hitCol.name}」`,
          icon: <Edit3 size={14} />,
          shortcut: 'Enter',
          onSelect: () => startInlineEdit(hitRow, hitCol),
        })
      }
      if (!isPublic) {
        entries.push({
          id: 'ctx-open-drawer',
          label: '展开记录详情',
          icon: <Maximize2 size={14} />,
          onSelect: () => setDrawerTarget({ tableId: table.id, rowId: hitRow.id }),
        })
      }
      if (entries.length > 0) {
        entries.push({ kind: 'divider', id: 'div-cell-clip' })
      }
      entries.push({
        id: 'ctx-copy-cell',
        label: '复制单元格内容',
        icon: <Copy size={14} />,
        shortcut: 'Ctrl+C',
        onSelect: () => {
          if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(displayVal).then(() => toast.success('已复制单元格内容'))
          }
        },
      })
      if (canWriteRows && hitCol.type !== 'lookup' && hitCol.type !== 'relation') {
        entries.push({
          id: 'ctx-paste-cell',
          label: '粘贴到单元格',
          icon: <ClipboardPaste size={14} />,
          shortcut: 'Ctrl+V',
          onSelect: () => {
            if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
              toast.info('请直接使用快捷键 Ctrl+V 粘贴')
              return
            }
            void navigator.clipboard
              .readText()
              .then((txt) => {
                const coerced = txt.trim() === '' ? null : coerceImportedCellValue(hitCol, txt)
                if (coerced === undefined && txt.trim() !== '') {
                  toast.error(`剪贴板内容与列「${hitCol.name}」类型不匹配`)
                  return
                }
                return handlePatchRow(hitRow.id, { [hitCol.id]: coerced ?? null }, hitRow.version)
              })
              .catch(() => toast.info('浏览器未授权剪贴板读取，请使用 Ctrl+V 粘贴'))
          },
        })
      }
      if (canWriteRows && hitCol.type !== 'lookup' && hitCol.id !== table.primaryColId && hasVal) {
        entries.push({
          id: 'ctx-clear-cell',
          label: '清空单元格',
          icon: <X size={14} />,
          shortcut: 'Del',
          onSelect: () => {
            void handlePatchRow(hitRow.id, { [hitCol.id]: null }, hitRow.version).catch((caught) =>
              toast.error(errorMessage(caught)),
            )
          },
        })
      }
    }

    if (canWriteRows) {
      if (entries.length > 0) entries.push({ kind: 'divider', id: 'div-row-ops' })
      if (hitRow) {
        entries.push({
          id: 'ctx-dup-row',
          label: '复制此行（创建副本）',
          icon: <Copy size={14} />,
          onSelect: () => void handleDuplicateRow(hitRow),
        })
      }
      entries.push({
        id: 'ctx-append-row',
        label: '新增一行',
        icon: <Plus size={14} />,
        onSelect: () => void handleAppendRow(),
      })
    }

    if (hitRow && customRowHeights[hitRow.id] !== undefined) {
      entries.push({
        id: 'ctx-reset-row-h',
        label: '恢复此行默认高度',
        icon: <RotateCcw size={14} />,
        onSelect: () => resetSingleRowHeight(hitRow.id),
      })
    }

    if (hitRow && canWriteRows && !isPublic) {
      entries.push({ kind: 'divider', id: 'div-row-danger' })
      const multiSelected = selectedRowIds.has(hitRow.id) && selectedRowIds.size > 1
      entries.push({
        id: 'ctx-delete-row',
        label: multiSelected ? `删除已选的 ${selectedRowIds.size} 行` : '删除此行',
        icon: <Trash2 size={14} />,
        danger: true,
        onSelect: () => {
          if (!multiSelected) {
            setSelectedRowIds(new Set([hitRow.id]))
          }
          setDeleteRowsOpen(true)
        },
      })
    }

    if (entries.length === 0) return
    const rowIdxLabel = 'rowIndex' in hit && typeof hit.rowIndex === 'number' ? `第 ${hit.rowIndex + 1} 行` : undefined
    const headerLabel = rowIdxLabel && hitCol ? `${rowIdxLabel} · ${hitCol.name}` : rowIdxLabel
    setContextMenu({
      clientX: event.clientX,
      clientY: event.clientY,
      headerLabel,
      entries,
    })
  }

  function handleGridKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (editingCell || selectOverlay) return
    const targetTag = (event.target as HTMLElement | null)?.tagName
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA' || targetTag === 'SELECT') return
    if (event.target !== gridFrameRef.current && (event.target as HTMLElement | null)?.closest('button, .data-table-popover')) {
      return
    }

    const found = focusedRowId ? findGlobalRowIndex(focusedRowId) : null
    const activeRow = found?.row
    const activeCol = focusedColId ? visibleColumns.find((c) => c.id === focusedColId) : visibleColumns[0]

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveFocusRelative(1, 0)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveFocusRelative(-1, 0)
      return
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      moveFocusRelative(0, 1)
      return
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      moveFocusRelative(0, -1)
      return
    }
    if (event.key === 'Tab') {
      event.preventDefault()
      moveFocusRelative(0, event.shiftKey ? -1 : 1)
      return
    }
    if ((event.key === 'Enter' || event.key === 'F2') && activeRow && activeCol) {
      event.preventDefault()
      startInlineEdit(activeRow, activeCol)
      return
    }
    if (event.key === ' ' && activeRow && activeCol && canWriteRows) {
      if (activeCol.type === 'boolean' || activeCol.type === 'single_select' || activeCol.type === 'multi_select') {
        event.preventDefault()
        startInlineEdit(activeRow, activeCol)
        return
      }
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && activeRow && activeCol && canWriteRows) {
      if (activeCol.type !== 'lookup' && activeCol.id !== table.primaryColId) {
        event.preventDefault()
        void handlePatchRow(activeRow.id, { [activeCol.id]: null }, activeRow.version).catch((caught) =>
          toast.error(errorMessage(caught)),
        )
      }
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && activeRow && activeCol) {
      const text = formatCellDisplayText(activeCol, activeRow.cells[activeCol.id], numberFormats[activeCol.id])
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        event.preventDefault()
        void navigator.clipboard.writeText(text)
      }
      return
    }
    if (
      canWriteRows &&
      activeRow &&
      activeCol &&
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      ['primary_text', 'text', 'long_text', 'number', 'url', 'email'].includes(activeCol.type)
    ) {
      if (activeCol.type === 'number' && !/^[0-9.-]$/.test(event.key)) return
      event.preventDefault()
      startInlineEdit(activeRow, activeCol, { seedChar: event.key, selectAll: false })
    }
  }

  function handleGridPaste(event: React.ClipboardEvent<HTMLDivElement>) {
    if (editingCell || selectOverlay || !canWriteRows) return
    const targetTag = (event.target as HTMLElement | null)?.tagName
    if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') return
    const found = focusedRowId ? findGlobalRowIndex(focusedRowId) : null
    const activeRow = found?.row
    const activeCol = focusedColId ? visibleColumns.find((c) => c.id === focusedColId) : undefined
    if (!activeRow || !activeCol || activeCol.type === 'lookup' || activeCol.type === 'relation') return

    const pasted = event.clipboardData?.getData('text/plain')
    if (pasted === undefined) return
    event.preventDefault()
    const coerced = pasted.trim() === '' ? null : coerceImportedCellValue(activeCol, pasted)
    if (coerced === undefined && pasted.trim() !== '') {
      toast.error(`粘贴内容与列「${activeCol.name}」类型不匹配`)
      return
    }
    void handlePatchRow(activeRow.id, { [activeCol.id]: coerced ?? null }, activeRow.version).catch((caught) =>
      toast.error(errorMessage(caught)),
    )
  }

  const resolveCellViewportRect = (rowId: string, colId: string): { row: TableRow; col: TableColumn; rect: CanvasRect } | null => {
    const found = findGlobalRowIndex(rowId)
    const colMetric = columnVisualMetrics.find((c) => c.column.id === colId)
    if (!found || !colMetric) return null
    const visRow = canvasVisibleRows.find((r) => r.row?.id === rowId)
    const sx = columnScreenX(colMetric, scrollLeft, activeColDragVisual)
    const vy = visRow ? visRow.viewportY : Math.max(0, Math.min(viewportHeight - baseRowHeight, 0))
    const h = visRow ? visRow.height : rowHeightFor(found.globalIndex, found.row)
    return {
      row: found.row,
      col: colMetric.column,
      rect: { x: sx, y: vy, width: colMetric.width, height: h },
    }
  }

  const activeEditorResolved = editingCell ? resolveCellViewportRect(editingCell.rowId, editingCell.colId) : null
  const activeSelectResolved = selectOverlay ? resolveCellViewportRect(selectOverlay.rowId, selectOverlay.colId) : null

  const canvasCursorStyle = useMemo(() => {
    if (activeColResizeId) return 'col-resize'
    if (!hoveredTarget) return 'default'
    switch (hoveredTarget.kind) {
      case 'col-resize':
        return 'col-resize'
      case 'row-resize':
        return 'row-resize'
      case 'row-checkbox':
      case 'row-expand':
      case 'boolean-toggle':
      case 'relation-chip':
      case 'relation-overflow':
      case 'image-thumb':
      case 'attachment-chip':
      case 'url-link':
      case 'cell-action':
        return 'pointer'
      default:
        return 'default'
    }
  }, [hoveredTarget, activeColResizeId])

  // Continuous single-DOM column resize rail spanning both header & viewport (0.0px seam misalignment!)
  const resizeGuideColId =
    activeColDrag
      ? null
      : activeColResizeId ?? hoveredColResizeId ?? (hoveredTarget?.kind === 'col-resize' ? hoveredTarget.col.id : null)
  const resizeGuideLeftPx = useMemo<number | null>(() => {
    if (!resizeGuideColId) return null
    const metric = columnVisualMetrics.find((c) => c.column.id === resizeGuideColId)
    if (!metric) return null
    const rightEdge = Math.round(columnScreenX(metric, scrollLeft, null) + metric.width)
    if (rightEdge < gutterWidth || rightEdge > viewportWidth + 1) return null
    return rightEdge - 1
  }, [resizeGuideColId, columnVisualMetrics, scrollLeft, gutterWidth, viewportWidth])

  const hoverTooltipSpec = useMemo<{ text: string; left: number; top: number } | null>(() => {
    if (!hoveredTarget || editingCell || selectOverlay || activeColDrag) return null
    if (
      hoveredTarget.kind === 'relation-chip' ||
      hoveredTarget.kind === 'relation-overflow' ||
      hoveredTarget.kind === 'image-thumb' ||
      hoveredTarget.kind === 'cell-action'
    ) {
      const r = hoveredTarget.rect
      const top = r.y >= 32 ? r.y - 28 : r.y + r.height + 5
      const left = Math.max(8, Math.min(viewportWidth - 220, r.x))
      return { text: hoveredTarget.tooltip, left, top }
    }
    return null
  }, [hoveredTarget, editingCell, selectOverlay, activeColDrag, viewportWidth])

  const customRowCount = Object.keys(customRowHeights).length

  // Schema-driven gallery image column slots (100% generic across any table)
  const galleryImageColumns = useMemo(
    () => orderedColumns.filter((col) => col.type === 'image'),
    [orderedColumns],
  )
  const activeGalleryCoverCol = useMemo(
    () => galleryImageColumns.find((col) => col.id === galleryCoverColumnId) ?? galleryImageColumns[0],
    [galleryImageColumns, galleryCoverColumnId],
  )
  const galleryCompareCandidates = useMemo(
    () => galleryImageColumns.filter((col) => col.id !== activeGalleryCoverCol?.id),
    [galleryImageColumns, activeGalleryCoverCol?.id],
  )
  const activeGalleryCompareCol = useMemo(
    () => galleryCompareCandidates.find((col) => col.id === galleryCompareColumnId) ?? galleryCompareCandidates[0],
    [galleryCompareCandidates, galleryCompareColumnId],
  )
  const showGalleryCompare = Boolean(galleryCompare && activeGalleryCoverCol && activeGalleryCompareCol)

  const navToggleNode = onOpenDrawer ? (
    <Tooltip content="打开信息导航">
      <UIButton
        variant="ghost"
        size="icon-sm"
        className="module-context-toggle data-table-nav-toggle"
        aria-label="打开信息导航"
        onClick={onOpenDrawer}
      >
        <Menu size={16} />
      </UIButton>
    </Tooltip>
  ) : null

  const viewModeSwitchNode = (
    <SegmentedControl
      ariaLabel="数据视图切换"
      size="sm"
      className="data-table-view-switch"
      value={viewMode}
      onChange={handleSwitchViewMode}
      options={[
        {
          value: 'table',
          label: (
            <>
              <Table2 size={13} aria-hidden="true" />
              <span>表格</span>
            </>
          ),
        },
        {
          value: 'gallery',
          label: (
            <>
              <LayoutGrid size={13} aria-hidden="true" />
              <span>画册</span>
            </>
          ),
        },
      ]}
    />
  )

  const presenceNode = !hidePresenceBar ? (
    <TablePresenceBar
      viewers={viewers}
      selfViewerId={selfViewerId}
      shareFocus={shareFocus}
      onShareFocusChange={setShareFocus}
      rowLabelForId={rowLabelForId}
      colLabelForId={colLabelForId}
      onJumpToRow={handleJumpToRow}
      onJumpToRowIndex={handleJumpToRowIndex}
    />
  ) : null

  const readonlyBadgeNode = !canWriteRows && !isSnapshot && !isPublic ? (
    <Badge variant="secondary" className="gap-1 rounded-full px-2">
      <Lock size={11} aria-hidden="true" />
      只读
    </Badge>
  ) : null

  const tableActionControlsNode = (
    <>
      <Tooltip content="刷新表格数据">
        <UIButton
          variant="ghost"
          size="icon-sm"
          aria-label="刷新表格数据"
          disabled={loading}
          onClick={() => void reloadRows()}
        >
          <RefreshCw size={14} className={loading && cachedRows.length > 0 ? 'is-spinning' : undefined} />
        </UIButton>
      </Tooltip>
      {canShare ? (
        <UIButton variant="ghost" size="sm" onClick={() => setShareModalOpen(true)}>
          <Share2 size={13} />分享
        </UIButton>
      ) : null}
      {canWriteRows ? (
        <UIButton variant="ghost" size="sm" disabled={mutating} onClick={() => setCsvImportOpen(true)}>
          <Upload size={13} />导入 CSV
        </UIButton>
      ) : null}
      <UIButton variant="ghost" size="sm" disabled={cachedRows.length === 0} onClick={handleExportCsv}>
        <Download size={13} />导出 CSV
      </UIButton>
      {onBatchRun && !isPublic && !isSnapshot ? (
        <UIButton variant="ghost" size="sm" onClick={() => onBatchRun(table)}>
          <Zap size={13} />批量运行
        </UIButton>
      ) : null}
      {tableActionItems.length > 0 ? (
        <DropdownMenu>
          <Tooltip content="表格操作">
            <DropdownMenuTrigger asChild>
              <UIButton variant="ghost" size="icon-sm" aria-label="表格操作">
                <MoreHorizontal size={15} />
              </UIButton>
            </DropdownMenuTrigger>
          </Tooltip>
          <DropdownMenuContent align="end">
            {tableActionItems.map((item, idx) => (
              <div key={item.id}>
                {item.danger && idx > 0 ? <DropdownMenuSeparator /> : null}
                <DropdownMenuItem
                  variant={item.danger ? 'destructive' : 'default'}
                  disabled={item.disabled}
                  onSelect={() => item.onSelect?.()}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </DropdownMenuItem>
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {canWriteRows ? (
        <UIButton variant="default" size="sm" disabled={mutating} onClick={() => void handleAppendRow()}>
          <Plus size={14} />新增行
        </UIButton>
      ) : null}
    </>
  )

  const galleryControlsNode = viewMode === 'gallery' ? (
    <div className="data-table-gallery-controls" role="region" aria-label="画册视图选项">
      {galleryImageColumns.length > 0 && activeGalleryCoverCol ? (
        <>
          <div className="inline-flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground whitespace-nowrap">封面</span>
            <Select
              value={activeGalleryCoverCol.id}
              onValueChange={(colId) => {
                setGalleryCoverColumnId(colId)
                if (galleryCompareColumnId === colId) {
                  setGalleryCompareColumnId(undefined)
                }
              }}
            >
              <SelectTrigger size="sm" aria-label="画册封面图片列" className="min-w-[104px] max-w-[164px]">
                <SelectValue placeholder="选择图片列" />
              </SelectTrigger>
              <SelectContent align="end">
                {galleryImageColumns.map((col) => (
                  <SelectItem key={col.id} value={col.id}>
                    {col.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {galleryCompareCandidates.length > 0 ? (
            <>
              <UIButton
                variant={showGalleryCompare ? 'outline' : 'ghost'}
                size="sm"
                aria-pressed={showGalleryCompare}
                className={showGalleryCompare ? 'bg-surface-subtle text-foreground font-medium' : undefined}
                onClick={() => setGalleryCompare(!showGalleryCompare)}
              >
                <Columns2 size={13} />
                双图对比
              </UIButton>
              {showGalleryCompare && activeGalleryCompareCol && galleryCompareCandidates.length > 1 ? (
                <div className="inline-flex items-center gap-1.5">
                  <span className="text-xs text-muted-foreground whitespace-nowrap">对比列</span>
                  <Select
                    value={activeGalleryCompareCol.id}
                    onValueChange={(colId) => setGalleryCompareColumnId(colId)}
                  >
                    <SelectTrigger size="sm" aria-label="画册对比图片列" className="min-w-[104px] max-w-[164px]">
                      <SelectValue placeholder="选择对比列" />
                    </SelectTrigger>
                    <SelectContent align="end">
                      {galleryCompareCandidates.map((col) => (
                        <SelectItem key={col.id} value={col.id}>
                          {col.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </>
          ) : null}

          <Tooltip content={galleryImageFit === 'cover' ? '切换为完整适应（不裁切边缘）' : '切换为裁切铺满卡片'}>
            <UIButton
              variant="ghost"
              size="sm"
              aria-label={galleryImageFit === 'cover' ? '图片显示方式：铺满' : '图片显示方式：适应'}
              onClick={() => setGalleryImageFit(galleryImageFit === 'cover' ? 'contain' : 'cover')}
            >
              {galleryImageFit === 'cover' ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
              {galleryImageFit === 'cover' ? '铺满' : '适应'}
            </UIButton>
          </Tooltip>
          <Separator orientation="vertical" className="h-4 mx-0.5" />
        </>
      ) : null}

      <SegmentedControl
        ariaLabel="画册卡片尺寸"
        size="sm"
        className="data-table-gallery-size-switch"
        value={galleryCardSize}
        onChange={setGalleryCardSize}
        options={[
          { value: 'sm', label: '小' },
          { value: 'md', label: '中' },
          { value: 'lg', label: '大' },
        ]}
      />
    </div>
  ) : null

  return (
    <section
      className="data-table-shell"
      aria-label={`数据表格 · ${table.name}`}
      data-saving-count={savingCellCount > 0 ? savingCellCount : undefined}
    >
      {!hideHeader ? (
        <header className="data-table-header">
          <div className="data-table-header-left">
            {navToggleNode}
            <div className="data-table-title-group">
              <h1 title={table.name}>{table.name}</h1>
              {readonlyBadgeNode}
            </div>
            {presenceNode}
          </div>
          <div className="data-table-header-actions">
            {viewModeSwitchNode}
            <Separator orientation="vertical" className="h-4 mx-0.5" />
            {tableActionControlsNode}
          </div>
        </header>
      ) : null}

      <div className="data-table-toolbar" role="toolbar" aria-label="表格工具栏">
        <div className="data-table-toolbar-group">
          {hideHeader ? (
            <>
              {navToggleNode}
              {viewModeSwitchNode}
            </>
          ) : null}

          {!isSnapshot ? (
            <>
              <SearchInput
                ariaLabel="快速搜索主列"
                placeholder="搜索主列…"
                value={quickSearch}
                onChange={setQuickSearch}
                onClear={() => {
                  setQuickSearch('')
                  setDebouncedSearch('')
                }}
                className="w-[clamp(160px,18vw,224px)]"
              />

              <span ref={filterBtnRef}>
                <UIButton
                  variant={appliedFilter.conditions.length > 0 ? 'outline' : 'ghost'}
                  size="sm"
                  aria-expanded={filterOpen}
                  onClick={() => {
                    setSortOpen(false)
                    setColumnsPopoverOpen(false)
                    setRowHeightPopoverOpen(false)
                    setFilterOpen((open) => !open)
                  }}
                >
                  <Filter size={13} />
                  筛选
                  {appliedFilter.conditions.length > 0 ? (
                    <Badge variant="pill" className="ml-0.5 px-1.5 py-0 text-[10.5px]">
                      {appliedFilter.conditions.length}
                    </Badge>
                  ) : null}
                </UIButton>
              </span>

              <span ref={sortBtnRef}>
                <UIButton
                  variant={appliedSort.length > 0 ? 'outline' : 'ghost'}
                  size="sm"
                  aria-expanded={sortOpen}
                  onClick={() => {
                    setFilterOpen(false)
                    setColumnsPopoverOpen(false)
                    setRowHeightPopoverOpen(false)
                    setSortOpen((open) => !open)
                  }}
                >
                  <ArrowUpDown size={13} />
                  排序
                  {appliedSort.length > 0 ? (
                    <Badge variant="pill" className="ml-0.5 px-1.5 py-0 text-[10.5px]">
                      {appliedSort.length}
                    </Badge>
                  ) : null}
                </UIButton>
              </span>
            </>
          ) : null}

          <span ref={columnsBtnRef}>
            <UIButton
              variant={effectiveHiddenIds.size > 0 ? 'outline' : 'ghost'}
              size="sm"
              aria-expanded={columnsPopoverOpen}
              onClick={() => {
                setFilterOpen(false)
                setSortOpen(false)
                setRowHeightPopoverOpen(false)
                setColumnsPopoverOpen((open) => !open)
              }}
            >
              <Columns3 size={13} />
              字段
              {effectiveHiddenIds.size > 0 ? (
                <Badge variant="pill" className="ml-0.5 px-1.5 py-0 text-[10.5px]">
                  {visibleColumns.length}/{columns.length}
                </Badge>
              ) : null}
            </UIButton>
          </span>

          {viewMode === 'table' ? (
            <span ref={rowHeightBtnRef}>
              <UIButton
                variant={baseRowHeight !== DEFAULT_ROW_HEIGHT || customRowCount > 0 ? 'outline' : 'ghost'}
                size="sm"
                aria-expanded={rowHeightPopoverOpen}
                onClick={() => {
                  setFilterOpen(false)
                  setSortOpen(false)
                  setColumnsPopoverOpen(false)
                  setRowHeightPopoverOpen((open) => !open)
                }}
              >
                <MoveVertical size={13} />
                行高
                {baseRowHeight !== DEFAULT_ROW_HEIGHT || customRowCount > 0 ? (
                  <Badge variant="pill" className="ml-0.5 px-1.5 py-0 text-[10.5px]">
                    {baseRowHeight}px
                  </Badge>
                ) : null}
              </UIButton>
            </span>
          ) : null}

          {selectedRowIds.size > 0 && canWriteRows && !isPublic ? (
            <UIButton variant="destructive" size="sm" disabled={mutating} onClick={() => setDeleteRowsOpen(true)}>
              <Trash2 size={13} />删除已选（{selectedRowIds.size}）
            </UIButton>
          ) : null}
        </div>

        {galleryControlsNode || hideHeader ? (
          <div className="data-table-toolbar-group data-table-toolbar-end">
            {galleryControlsNode}
            {hideHeader ? (
              <>
                {presenceNode}
                {readonlyBadgeNode}
                {tableActionControlsNode}
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="data-table-feedback">
          <Notice tone="error">{error}</Notice>
        </div>
      ) : null}

      {viewMode === 'gallery' ? (
        <TableGalleryView
          origin={api.origin}
          table={table}
          rows={cachedRows}
          visibleColumns={visibleColumns}
          allColumns={orderedColumns}
          numberFormats={numberFormats}
          effectiveTotal={effectiveTotal}
          loading={loading}
          loadingMore={galleryLoadingMore}
          hasActiveFilters={hasActiveFilter}
          canWriteRows={canWriteRows}
          isPublic={isPublic}
          publicScopeBase={
            publicShare
              ? {
                  shareToken: publicShare.shareToken,
                  viewToken: publicShare.viewToken,
                  visitorId: publicShare.visitorId,
                }
              : undefined
          }
          selectedRowIds={selectedRowIds}
          coverCol={activeGalleryCoverCol}
          compareCol={activeGalleryCompareCol}
          showCompare={showGalleryCompare}
          cardSize={galleryCardSize}
          imageFit={galleryImageFit}
          onToggleRowSelect={(rowId, checked) => {
            setSelectedRowIds((prev) => {
              const next = new Set(prev)
              if (checked) next.add(rowId)
              else next.delete(rowId)
              return next
            })
          }}
          onOpenRowDrawer={(rowId) => setDrawerTarget({ tableId: table.id, rowId })}
          onOpenLightbox={(payload) => setLightboxState(payload)}
          onLoadMore={() => void handleLoadMoreGalleryRows()}
          onAppendRow={canWriteRows ? () => void handleAppendRow() : undefined}
        />
      ) : (
      <div
        ref={gridFrameRef}
        className="data-table-grid-frame"
        role="grid"
        tabIndex={0}
        aria-label={table.name}
        aria-rowcount={effectiveTotal}
        aria-colcount={visibleColumns.length + 1}
        onKeyDown={handleGridKeyDown}
        onPaste={handleGridPaste}
        style={
          {
            '--table-gutter-width': `${gutterWidth}px`,
            '--table-gutter-mobile-width': `${mobileGutterWidth}px`,
          } as React.CSSProperties
        }
      >
        {resizeGuideLeftPx !== null ? (
          <div
            aria-hidden="true"
            className={`data-table-col-resize-rail${activeColResizeId ? ' is-dragging' : ''}`}
            style={{ transform: `translate3d(${resizeGuideLeftPx}px, 0, 0)` }}
          />
        ) : null}

        <div
          ref={theadWrapRef}
          className="data-table-thead-wrap"
          onWheel={(event) => {
            if (event.deltaX !== 0 && viewportRef.current) {
              viewportRef.current.scrollLeft += event.deltaX
            }
          }}
        >
          <div className="data-table-thead" role="row" style={{ width: totalGridWidth + scrollbarSpacerWidth }}>
            <div className="data-table-th data-table-th-gutter" role="columnheader">
              <Checkbox
                aria-label="全选已缓存行"
                checked={allLoadedSelected}
                disabled={cachedRows.length === 0 || !canWriteRows || isPublic}
                onCheckedChange={(checked) => {
                  if (checked === true) setSelectedRowIds(new Set(cachedRows.map((r) => r.id)))
                  else setSelectedRowIds(new Set())
                }}
              />
              <span>#</span>
            </div>

            {activeColDragVisual ? (
              <div
                aria-hidden="true"
                className="data-table-th-drop-slot"
                style={{
                  width: Math.round(activeColDragVisual.width),
                  transform: `translate3d(${Math.round(activeColDragVisual.targetLogicalLeft)}px, 0, 0)`,
                }}
              />
            ) : null}

            {visibleColumns.map((column, colIndex) => {
              const isPinnedFirst = colIndex === 0
              const colMetric = columnVisualMetrics[colIndex]
              const width = colMetric?.width ?? effectiveColumnWidth(column, localColumnWidths)
              const baseLeft = colMetric?.baseLeft ?? gutterWidth
              const targetLeft = colMetric?.targetLeft ?? baseLeft
              const visualLeft = colMetric?.visualLeft ?? baseLeft
              const isColDragging = activeColDrag?.colId === column.id
              const isColSettling = !isColDragging && settlingColId === column.id
              const isColShifting = !isColDragging && !isColSettling && Math.abs(visualLeft - targetLeft) > 0.6
              const isColFocused = focusedColId === column.id
              const isColResizing = activeColResizeId === column.id
              const translateX = isColDragging
                ? Math.round(activeColDrag.liveLogicalLeft) - baseLeft
                : Math.round(visualLeft) - baseLeft

              const fullIdx = columns.findIndex((c) => c.id === column.id)
              const sortIndex = appliedSort.findIndex((s) => s.columnId === column.id)
              const sortSpec = sortIndex >= 0 ? appliedSort[sortIndex] : undefined

              const colMenuItems: ActionMenuItem[] = []
              if (canManageSchema) {
                colMenuItems.push(
                  {
                    id: `edit-${column.id}`,
                    label: '编辑列配置 / 重命名',
                    icon: <Edit3 size={14} />,
                    onSelect: () => setColumnModal({ existing: column }),
                  },
                  {
                    id: `insert-before-${column.id}`,
                    label: '前插列',
                    icon: <Plus size={14} />,
                    onSelect: () => setColumnModal({ insertOrd: Math.max(0, column.ord) }),
                  },
                  {
                    id: `insert-after-${column.id}`,
                    label: '后插列',
                    icon: <Plus size={14} />,
                    onSelect: () => setColumnModal({ insertOrd: column.ord + 1 }),
                  },
                )
              }
              if (fullIdx > 0) {
                colMenuItems.push({
                  id: `move-left-${column.id}`,
                  label: '左移一列',
                  icon: <ArrowLeft size={14} />,
                  onSelect: () => handleMoveColumn(column.id, -1),
                })
              }
              if (fullIdx >= 0 && fullIdx < columns.length - 1) {
                colMenuItems.push({
                  id: `move-right-${column.id}`,
                  label: '右移一列',
                  icon: <ArrowRight size={14} />,
                  onSelect: () => handleMoveColumn(column.id, 1),
                })
              }
              if (visibleColumns.length > 1) {
                colMenuItems.push({
                  id: `hide-${column.id}`,
                  label: '隐藏此列',
                  icon: <EyeOff size={14} />,
                  onSelect: () => handleToggleColumnVisibility(column.id),
                })
              }
              if (width !== defaultColumnWidth(column.type)) {
                colMenuItems.push({
                  id: `reset-width-${column.id}`,
                  label: '恢复默认列宽',
                  icon: <RotateCcw size={14} />,
                  onSelect: () => resetColumnWidth(column),
                })
              }
              if (!isSnapshot && columnSupportsSort(column)) {
                colMenuItems.push(
                  {
                    id: `sort-asc-${column.id}`,
                    label: '按此列升序',
                    icon: <ArrowUp size={14} />,
                    onSelect: () => applyQuickColumnSort(column.id, 'asc'),
                  },
                  {
                    id: `sort-desc-${column.id}`,
                    label: '按此列降序',
                    icon: <ArrowDown size={14} />,
                    onSelect: () => applyQuickColumnSort(column.id, 'desc'),
                  },
                )
              }
              if (!isSnapshot && operatorsForColumnType(column.type).length > 0) {
                colMenuItems.push({
                  id: `filter-${column.id}`,
                  label: '按此列筛选',
                  icon: <Filter size={14} />,
                  onSelect: () => openColumnFilter(column),
                })
              }
              if (canManageSchema && column.id !== table.primaryColId) {
                colMenuItems.push({
                  id: `delete-${column.id}`,
                  label: '删除列',
                  icon: <Trash2 size={14} />,
                  danger: true,
                  onSelect: () => setDeleteColumnTarget(column),
                })
              }

              return (
                <div
                  key={column.id}
                  role="columnheader"
                  onPointerDown={(event) => startHeaderColumnDrag(event, column)}
                  onContextMenu={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    if (colMenuItems.length === 0) return
                    const ctxEntries: TableContextMenuEntry[] = []
                    colMenuItems.forEach((item, idx) => {
                      if (item.danger && idx > 0) {
                        ctxEntries.push({ kind: 'divider', id: `div-${item.id}` })
                      }
                      ctxEntries.push({
                        id: item.id,
                        label: item.label,
                        icon: item.icon,
                        danger: item.danger,
                        disabled: item.disabled,
                        onSelect: () => item.onSelect?.(),
                      })
                    })
                    setContextMenu({
                      clientX: event.clientX,
                      clientY: event.clientY,
                      headerLabel: `列 · ${column.name}`,
                      entries: ctxEntries,
                    })
                  }}
                  onPointerMove={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect()
                    updateLocalCursor({
                      rowIndex: -1,
                      colId: column.id,
                      relX: Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width))),
                      relY: Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height))),
                    })
                  }}
                  onPointerLeave={() => updateLocalCursor(undefined)}
                  className={`data-table-th${isPinnedFirst && !isColDragging && !isColSettling ? ' data-table-th-primary' : ''}${isColDragging ? ' is-col-dragging' : ''}${isColSettling ? ' is-col-settling' : ''}${isColShifting ? ' is-col-shifting' : ''}${isColFocused ? ' is-col-focused' : ''}${isColResizing ? ' is-col-resizing' : ''}`}
                  style={{
                    width,
                    ...(Math.abs(translateX) > 0.25 || isColDragging || isColSettling
                      ? { transform: `translate3d(${translateX}px, 0, 0)` }
                      : {}),
                  }}
                >
                  <GripVertical size={12} className="data-table-th-grip" aria-hidden="true" />
                  <span className="data-table-th-icon">{columnIcon(column.type)}</span>
                  <Tooltip content={`${column.name}${column.unique ? ' · 唯一' : ''}`}>
                    <span className="data-table-th-label">{column.name}</span>
                  </Tooltip>
                  {sortSpec ? (
                    <span className="data-table-th-sort" aria-label={sortSpec.direction === 'asc' ? '升序' : '降序'}>
                      {sortSpec.direction === 'asc' ? <ArrowUp size={11} aria-hidden="true" /> : <ArrowDown size={11} aria-hidden="true" />}
                      {appliedSort.length > 1 ? sortIndex + 1 : null}
                    </span>
                  ) : null}
                  {colMenuItems.length > 0 ? (
                    <ActionMenu
                      label={`列 ${column.name} 操作`}
                      title="列操作"
                      className="data-table-th-menu"
                      icon={<MoreHorizontal size={13} />}
                      items={colMenuItems}
                    />
                  ) : null}
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`调整列 ${column.name} 宽度`}
                    className={`data-table-col-resize-handle${activeColResizeId === column.id ? ' is-active' : ''}`}
                    onPointerEnter={() => setHoveredColResizeId(column.id)}
                    onPointerLeave={() => setHoveredColResizeId((cur) => (cur === column.id ? null : cur))}
                    onPointerDown={(event) => startColumnResize(event, column, width)}
                    onDoubleClick={(event) => {
                      event.stopPropagation()
                      resetColumnWidth(column)
                    }}
                    onClick={(event) => event.stopPropagation()}
                  />
                </div>
              )
            })}

            {canManageSchema ? (
              <div className="data-table-th-add" role="columnheader">
                <button
                  type="button"
                  className="data-table-add-col-btn"
                  onClick={() => setColumnModal({})}
                >
                  <Plus size={13} aria-hidden="true" />
                  <span>添加列</span>
                </button>
              </div>
            ) : null}

            {scrollbarSpacerWidth > 0 ? (
              <div className="data-table-th-scrollbar-spacer" aria-hidden="true" style={{ width: scrollbarSpacerWidth }} />
            ) : null}
          </div>
        </div>

        <div
          ref={viewportRef}
          className="data-table-viewport"
          onScroll={handleViewportScroll}
        >
          <div className="data-table-canvas" style={{ width: totalGridWidth }}>
            {loading && cachedRows.length === 0 ? (
              <div className="data-table-grid-empty" role="status">
                正在加载数据行…
              </div>
            ) : effectiveTotal === 0 ? (
              <div className="data-table-grid-empty">
                <p>{hasActiveFilter ? '没有符合当前筛选条件的记录。' : '此表格尚无数据行。'}</p>
                {hasActiveFilter ? (
                  <Button variant="quiet" size="sm" onClick={() => { setQuickSearch(''); setDebouncedSearch(''); clearAllFilters() }}>
                    清空筛选条件
                  </Button>
                ) : canWriteRows ? (
                  <Button variant="primary" size="sm" disabled={mutating} onClick={() => void handleAppendRow()}>
                    <Plus size={14} />新增第一行
                  </Button>
                ) : null}
              </div>
            ) : (
              <>
                <div
                  className="data-table-canvas-sticky"
                  onPointerMove={handleStickySurfacePointerMove}
                  onPointerLeave={() => {
                    updateLocalCursor(undefined)
                  }}
                >
                  <canvas
                    ref={canvasRef}
                    className="data-table-canvas-surface"
                    style={{
                      width: viewportWidth,
                      height: viewportHeight,
                      cursor: canvasCursorStyle,
                    }}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerLeave={() => {
                      setHoveredRowIndex(null)
                      setHoveredColId(null)
                      setHoveredTarget(null)
                    }}
                    onClick={handleCanvasClick}
                    onDoubleClick={handleCanvasDoubleClick}
                    onContextMenu={handleCanvasContextMenu}
                  />

                  <canvas
                    ref={overlayCanvasRef}
                    className="data-table-canvas-overlay"
                    aria-hidden="true"
                    style={{ width: viewportWidth, height: viewportHeight }}
                  />

                  {editingCell && activeEditorResolved && canWriteRows ? (
                    <TableCellEditorOverlay
                      key={`${editingCell.rowId}:${editingCell.colId}`}
                      row={activeEditorResolved.row}
                      column={activeEditorResolved.col}
                      rect={activeEditorResolved.rect}
                      initialDraft={editingCell.draft}
                      selectAllOnMount={editingCell.selectAll}
                      onDraftChange={(nextDraft) => {
                        setEditingCell((cur) => (cur ? { ...cur, draft: nextDraft } : cur))
                      }}
                      onCommit={(finalDraft, move) => {
                        void commitInlineEdit(activeEditorResolved.row, activeEditorResolved.col, finalDraft)
                        handleOverlayAfterCommitMove(move)
                      }}
                      onCancel={() => {
                        setEditingCell(null)
                        gridFrameRef.current?.focus({ preventScroll: true })
                      }}
                    />
                  ) : null}

                  {selectOverlay && activeSelectResolved && canWriteRows ? (
                    <TableSelectCapsuleOverlay
                      key={`${selectOverlay.rowId}:${selectOverlay.colId}`}
                      row={activeSelectResolved.row}
                      column={activeSelectResolved.col}
                      rect={activeSelectResolved.rect}
                      viewportWidth={viewportWidth}
                      viewportHeight={viewportHeight}
                      onCommitSingle={(nextOptionId, move) => {
                        setSelectOverlay(null)
                        void handlePatchRow(
                          activeSelectResolved.row.id,
                          { [activeSelectResolved.col.id]: nextOptionId },
                          activeSelectResolved.row.version,
                        ).catch((caught) => toast.error(errorMessage(caught)))
                        handleOverlayAfterCommitMove(move)
                      }}
                      onCommitMulti={(nextOptionIds, move) => {
                        setSelectOverlay(null)
                        const prevArr = Array.isArray(activeSelectResolved.row.cells[activeSelectResolved.col.id])
                          ? (activeSelectResolved.row.cells[activeSelectResolved.col.id] as unknown[]).map(String)
                          : []
                        const unchanged =
                          prevArr.length === nextOptionIds.length &&
                          prevArr.every((v, i) => v === nextOptionIds[i])
                        if (!unchanged) {
                          void handlePatchRow(
                            activeSelectResolved.row.id,
                            { [activeSelectResolved.col.id]: nextOptionIds.length > 0 ? nextOptionIds : null },
                            activeSelectResolved.row.version,
                          ).catch((caught) => toast.error(errorMessage(caught)))
                        }
                        handleOverlayAfterCommitMove(move)
                      }}
                      onClose={() => {
                        setSelectOverlay(null)
                        gridFrameRef.current?.focus({ preventScroll: true })
                      }}
                    />
                  ) : null}

                  {hoverTooltipSpec ? (
                    <div
                      className="data-table-canvas-tooltip"
                      style={{ left: hoverTooltipSpec.left, top: hoverTooltipSpec.top }}
                    >
                      {hoverTooltipSpec.text}
                    </div>
                  ) : null}
                </div>

                <div className="data-table-tbody" role="rowgroup" style={{ height: virtualHeight }} />
              </>
            )}
          </div>
        </div>

        {scrollBadgeVisible && effectiveTotal > 0 ? (
          <div className="data-table-scroll-indicator" aria-hidden="true">
            第 {(Math.min(effectiveTotal, Math.max(1, Math.floor(firstRowFloat) + 1))).toLocaleString('zh-CN')} / {effectiveTotal.toLocaleString('zh-CN')} 行
          </div>
        ) : null}
      </div>
      )}

      <footer className="data-table-footer">
        <div className="data-table-footer-meta">
          <span>
            {hasActiveFilter ? '已筛选' : '共'} <strong>{total.toLocaleString('zh-CN')}{totalExact ? '' : '+'}</strong> 行
          </span>
          {viewMode === 'table' && effectiveTotal > 0 ? (
            <span>
              当前第 {(Math.min(effectiveTotal, Math.max(1, Math.floor(firstRowFloat) + 1))).toLocaleString('zh-CN')}–
              {(Math.min(effectiveTotal, Math.max(1, Math.ceil(firstRowFloat + visibleCapacity)))).toLocaleString('zh-CN')} 行
            </span>
          ) : null}
          {viewMode === 'gallery' && cachedRows.length > 0 ? (
            <span>画册已加载 {cachedRows.length.toLocaleString('zh-CN')} 张</span>
          ) : null}
          {cachedRows.length > 0 && cachedRows.length < total ? (
            <span>缓存 {cachedRows.length.toLocaleString('zh-CN')} 行</span>
          ) : null}
          <span>
            {effectiveHiddenIds.size > 0 ? `显示 ${visibleColumns.length}/${columns.length} 列` : `${columns.length} 列`}
          </span>
        </div>
        {savingCellCount > 0 ? (
          <span className="data-table-saving-pill" role="status">
            <Loader2 size={12} className="is-spinning" aria-hidden="true" />
            正在保存修改…
          </span>
        ) : null}
      </footer>

      {contextMenu ? (
        <TableContextMenu
          clientX={contextMenu.clientX}
          clientY={contextMenu.clientY}
          headerLabel={contextMenu.headerLabel}
          entries={contextMenu.entries}
          onClose={() => setContextMenu(null)}
        />
      ) : null}

      <div ref={toolbarPopoverRef}>
        {/* Filter Popover */}
        {filterOpen ? (
        <div
          className="data-table-popover"
          role="dialog"
          aria-label="表格筛选条件"
          style={{
            top: (filterBtnRef.current?.getBoundingClientRect().bottom ?? 120) + 6,
            left: Math.max(12, Math.min(filterBtnRef.current?.getBoundingClientRect().left ?? 20, window.innerWidth - 580)),
          }}
        >
          <div className="data-table-popover-head">
            <strong>按列筛选</strong>
            <div className="segment-control" role="group" aria-label="条件组合方式">
              <button
                type="button"
                className={filterLogic === 'and' ? 'is-active' : undefined}
                aria-pressed={filterLogic === 'and'}
                onClick={() => setFilterLogic('and')}
              >
                满足全部 (AND)
              </button>
              <button
                type="button"
                className={filterLogic === 'or' ? 'is-active' : undefined}
                aria-pressed={filterLogic === 'or'}
                onClick={() => setFilterLogic('or')}
              >
                满足任一 (OR)
              </button>
            </div>
          </div>

          {filterDrafts.length === 0 ? (
            <p className="muted-note">尚未添加筛选条件，点击下方「添加条件」。</p>
          ) : (
            filterDrafts.map((item, idx) => {
              const col = columns.find((c) => c.id === item.columnId) ?? filterableColumns[0]
              const ops = col ? operatorsForColumnType(col.type) : []
              const noValue = item.op === 'is_empty' || item.op === 'is_not_empty'
              return (
                <div className="data-table-filter-row" key={item.id}>
                  <Select
                    value={item.columnId}
                    onValueChange={(nextColId) => {
                      const nextCol = columns.find((c) => c.id === nextColId)
                      const nextOps = nextCol ? operatorsForColumnType(nextCol.type) : []
                      setFilterDrafts((prev) =>
                        prev.map((entry) =>
                          entry.id === item.id
                            ? { ...entry, columnId: nextColId, op: nextOps[0] ?? 'eq', value: '', valueTo: '' }
                            : entry,
                        ),
                      )
                    }}
                  >
                    <SelectTrigger size="sm" aria-label={`条件 ${idx + 1} 列`} className="w-full min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {filterableColumns.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}{effectiveHiddenIds.has(c.id) ? '（已隐藏）' : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={item.op}
                    onValueChange={(val) => {
                      const nextOp = val as TableFilterOperator
                      setFilterDrafts((prev) =>
                        prev.map((entry) => (entry.id === item.id ? { ...entry, op: nextOp } : entry)),
                      )
                    }}
                  >
                    <SelectTrigger size="sm" aria-label={`条件 ${idx + 1} 操作符`} className="w-full min-w-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ops.map((op) => (
                        <SelectItem key={op} value={op}>{tableFilterOperatorLabels[op]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {noValue ? (
                    <span className="muted-note">无需输入值</span>
                  ) : col?.type === 'boolean' ? (
                    <Select
                      value={item.value || 'true'}
                      onValueChange={(val) =>
                        setFilterDrafts((prev) =>
                          prev.map((entry) => (entry.id === item.id ? { ...entry, value: val } : entry)),
                        )
                      }
                    >
                      <SelectTrigger size="sm" aria-label={`条件 ${idx + 1} 值`} className="w-full min-w-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="true">是 (true)</SelectItem>
                        <SelectItem value="false">否 (false)</SelectItem>
                      </SelectContent>
                    </Select>
                  ) : item.op === 'between' ? (
                    <div className="flex gap-1">
                      <Input
                        aria-label={`条件 ${idx + 1} 起始值`}
                        placeholder="起始"
                        className="h-7 text-xs"
                        value={item.value}
                        onChange={(event) =>
                          setFilterDrafts((prev) =>
                            prev.map((entry) => (entry.id === item.id ? { ...entry, value: event.target.value } : entry)),
                          )
                        }
                      />
                      <Input
                        aria-label={`条件 ${idx + 1} 结束值`}
                        placeholder="结束"
                        className="h-7 text-xs"
                        value={item.valueTo}
                        onChange={(event) =>
                          setFilterDrafts((prev) =>
                            prev.map((entry) => (entry.id === item.id ? { ...entry, valueTo: event.target.value } : entry)),
                          )
                        }
                      />
                    </div>
                  ) : (
                    <Input
                      aria-label={`条件 ${idx + 1} 值`}
                      className="h-7 text-xs"
                      placeholder={
                        item.op === 'in' || item.op === 'has_any' || item.op === 'has_all' || item.op === 'links_to'
                          ? '多个值用逗号分隔'
                          : '输入筛选值…'
                      }
                      value={item.value}
                      onChange={(event) =>
                        setFilterDrafts((prev) =>
                          prev.map((entry) => (entry.id === item.id ? { ...entry, value: event.target.value } : entry)),
                        )
                      }
                    />
                  )}

                  <UIButton
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`移除条件 ${idx + 1}`}
                    onClick={() => setFilterDrafts((prev) => prev.filter((entry) => entry.id !== item.id))}
                  >
                    <Trash2 size={13} />
                  </UIButton>
                </div>
              )
            })
          )}

          <div className="data-table-popover-foot">
            <UIButton
              variant="ghost"
              size="sm"
              disabled={filterableColumns.length === 0}
              onClick={() => {
                const firstCol = filterableColumns[0]
                if (!firstCol) return
                const firstOp = operatorsForColumnType(firstCol.type)[0] ?? 'eq'
                setFilterDrafts((prev) => [
                  ...prev,
                  {
                    id: `flt-${Date.now()}-${prev.length}`,
                    columnId: firstCol.id,
                    op: firstOp,
                    value: firstCol.type === 'boolean' ? 'true' : '',
                    valueTo: '',
                  },
                ])
              }}
            >
              <Plus size={13} />添加条件
            </UIButton>
            <div className="flex gap-1.5">
              <UIButton variant="ghost" size="sm" onClick={clearAllFilters}>清空</UIButton>
              <UIButton variant="ghost" size="sm" onClick={() => setFilterOpen(false)}>关闭</UIButton>
              <UIButton variant="default" size="sm" onClick={applyFilterDrafts}>应用筛选</UIButton>
            </div>
          </div>
        </div>
      ) : null}

      {/* Multi-Sort Popover */}
      {sortOpen ? (
        <div
          className="data-table-popover"
          role="dialog"
          aria-label="表格多列排序"
          style={{
            top: (sortBtnRef.current?.getBoundingClientRect().bottom ?? 120) + 6,
            left: Math.max(12, Math.min(sortBtnRef.current?.getBoundingClientRect().left ?? 120, window.innerWidth - 580)),
          }}
        >
          <div className="data-table-popover-head">
            <strong>多列排序</strong>
          </div>
          {sortDrafts.length === 0 ? (
            <p className="muted-note">默认按行序排列，点击下方「添加排序」。</p>
          ) : (
            sortDrafts.map((item, idx) => (
              <div className="data-table-sort-row" key={item.id}>
                <Select
                  value={item.columnId}
                  onValueChange={(colId) =>
                    setSortDrafts((prev) =>
                      prev.map((entry) => (entry.id === item.id ? { ...entry, columnId: colId } : entry)),
                    )
                  }
                >
                  <SelectTrigger size="sm" aria-label={`排序 ${idx + 1} 列`} className="w-full min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sortableColumns.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}{effectiveHiddenIds.has(c.id) ? '（已隐藏）' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={item.direction}
                  onValueChange={(dir) =>
                    setSortDrafts((prev) =>
                      prev.map((entry) =>
                        entry.id === item.id ? { ...entry, direction: dir as 'asc' | 'desc' } : entry,
                      ),
                    )
                  }
                >
                  <SelectTrigger size="sm" aria-label={`排序 ${idx + 1} 方向`} className="w-full min-w-0">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="asc">升序 (A → Z / 0 → 9)</SelectItem>
                    <SelectItem value="desc">降序 (Z → A / 9 → 0)</SelectItem>
                  </SelectContent>
                </Select>
                <UIButton
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`移除排序 ${idx + 1}`}
                  onClick={() => setSortDrafts((prev) => prev.filter((entry) => entry.id !== item.id))}
                >
                  <Trash2 size={13} />
                </UIButton>
              </div>
            ))
          )}
          <div className="data-table-popover-foot">
            <Button
              variant="quiet"
              size="sm"
              disabled={sortableColumns.length === 0}
              onClick={() => {
                const nextCol = sortableColumns.find((c) => !sortDrafts.some((s) => s.columnId === c.id)) ?? sortableColumns[0]
                if (!nextCol) return
                setSortDrafts((prev) => [...prev, { id: `sort-${Date.now()}-${prev.length}`, columnId: nextCol.id, direction: 'asc' }])
              }}
            >
              <Plus size={13} />添加排序
            </Button>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button variant="quiet" size="sm" onClick={() => { setSortDrafts([]); setAppliedSort([]); setSortOpen(false) }}>清空</Button>
              <Button variant="quiet" size="sm" onClick={() => setSortOpen(false)}>关闭</Button>
              <Button variant="primary" size="sm" onClick={applySortDrafts}>应用排序</Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Columns Visibility & Order Popover */}
      {columnsPopoverOpen ? (
        <TableColumnsPopover
          anchorRect={columnsBtnRef.current?.getBoundingClientRect()}
          columns={columns}
          hiddenColumnIds={effectiveHiddenIds}
          columnIcon={columnIcon}
          onToggleColumn={handleToggleColumnVisibility}
          onShowAll={handleShowAllColumns}
          onMoveColumn={handleMoveColumn}
          onClose={() => setColumnsPopoverOpen(false)}
        />
      ) : null}

      {/* Global Default & Per-Row Height Popover */}
      {rowHeightPopoverOpen ? (
        <TableRowHeightPopover
          anchorRect={rowHeightBtnRef.current?.getBoundingClientRect()}
          defaultRowHeight={baseRowHeight}
          customRowCount={customRowCount}
          canPersistTableDefault={canManageSchema}
          onChangeDefaultHeight={handleChangeDefaultRowHeight}
          onCommitDefaultHeight={(px) => void handleCommitDefaultRowHeight(px)}
          onResetCustomRows={handleResetCustomRowHeights}
          onClose={() => setRowHeightPopoverOpen(false)}
        />
      ) : null}
      </div>

      {/* Column Create/Edit Modal */}
      {columnModal ? (
        <TableColumnModal
          api={api}
          table={table}
          existingColumn={columnModal.existing}
          insertOrd={columnModal.insertOrd}
          availableTables={availableTables}
          initialNumberFormat={columnModal.existing ? numberFormats[columnModal.existing.id] : 'number'}
          onClose={() => setColumnModal(null)}
          onSaved={({ table: updatedTable, column: savedCol, numberFormat }) => {
            setTable(updatedTable)
            onTableChanged?.(updatedTable)
            minRevisionRef.current = Math.max(minRevisionRef.current, updatedTable.revision)
            if (savedCol && numberFormat) {
              saveStoredNumberFormat(updatedTable.id, savedCol.id, numberFormat)
              setNumberFormats((prev) => ({ ...prev, [savedCol.id]: numberFormat }))
            }
            setColumnModal(null)
            void reloadRows(updatedTable.revision)
            toast.success(columnModal.existing ? '列配置已更新' : '已添加新列')
          }}
        />
      ) : null}

      {/* Long Text / JSON Viewer & Editor Modal */}
      {richTextEditor ? (
        <Modal title={`${richTextEditor.col.type === 'json' ? 'JSON 编辑器' : '长文本'} · ${richTextEditor.col.name}`} wide close={() => setRichTextEditor(null)}>
          <div className="dialog-body">
            <textarea
              className={`table-drawer-textarea${richTextEditor.col.type === 'json' ? ' table-drawer-json' : ''}`}
              aria-label={richTextEditor.col.name}
              rows={10}
              readOnly={!canWriteRows}
              value={richTextEditor.draft}
              onChange={(event) => setRichTextEditor((cur) => (cur ? { ...cur, draft: event.target.value } : cur))}
            />
            <div className="dialog-actions">
              <Button variant="quiet" onClick={() => setRichTextEditor(null)}>{canWriteRows ? '取消' : '关闭'}</Button>
              {canWriteRows ? (
                <Button
                  variant="primary"
                  onClick={() => {
                    const target = richTextEditor
                    let payload: unknown = target.draft
                    if (target.draft.trim() === '') {
                      payload = null
                    } else if (target.col.type === 'json') {
                      try {
                        payload = JSON.parse(target.draft)
                      } catch {
                        toast.error('JSON 格式无效，请检查括号与引号。')
                        return
                      }
                    }
                    setRichTextEditor(null)
                    void handlePatchRow(target.row.id, { [target.col.id]: payload }, target.row.version).catch((caught) =>
                      toast.error(errorMessage(caught)),
                    )
                  }}
                >
                  <Check size={14} />保存
                </Button>
              ) : null}
            </div>
          </div>
        </Modal>
      ) : null}

      {/* Relation Picker Modal */}
      {relationPickerTarget && relationPickerTarget.col.config.targetTableId ? (
        <TableRelationPickerModal
          api={api}
          targetTableId={relationPickerTarget.col.config.targetTableId}
          targetTableName={availableTables.find((t) => t.id === relationPickerTarget.col.config.targetTableId)?.name}
          initialLinks={extractRelationLinks(relationPickerTarget.row.cells[relationPickerTarget.col.id])}
          onClose={() => setRelationPickerTarget(null)}
          onSave={async (rowIds) => {
            await handlePatchRow(
              relationPickerTarget.row.id,
              { [relationPickerTarget.col.id]: rowIds.length > 0 ? rowIds : null },
              relationPickerTarget.row.version,
            )
          }}
        />
      ) : null}

      {/* Attachment Picker Modal */}
      {attachmentPickerTarget ? (
        <TableAttachmentPickerModal
          api={api}
          projectId={table.projectId}
          initialAssetIds={extractAttachmentIds(attachmentPickerTarget.row.cells[attachmentPickerTarget.col.id])}
          onClose={() => setAttachmentPickerTarget(null)}
          onSave={async (assetIds) => {
            await handlePatchRow(
              attachmentPickerTarget.row.id,
              { [attachmentPickerTarget.col.id]: assetIds.length > 0 ? assetIds : null },
              attachmentPickerTarget.row.version,
            )
          }}
        />
      ) : null}

      {/* Image Picker Modal */}
      {imagePickerTarget ? (
        <TableImagePickerModal
          api={api}
          projectId={table.projectId}
          columnName={imagePickerTarget.col.name}
          initialRefs={extractImageRefs(imagePickerTarget.row.cells[imagePickerTarget.col.id])}
          onClose={() => setImagePickerTarget(null)}
          onSave={async (refs) => {
            await handlePatchRow(
              imagePickerTarget.row.id,
              { [imagePickerTarget.col.id]: refs.length > 0 ? refs : null },
              imagePickerTarget.row.version,
            )
          }}
        />
      ) : null}

      {/* Fullscreen Image Lightbox */}
      {lightboxState ? (
        <TableImageLightboxModal
          origin={api.origin}
          refs={lightboxState.refs}
          initialIndex={lightboxState.index}
          columnName={lightboxState.columnName}
          publicScope={
            publicShare && lightboxState.rowId
              ? {
                  shareToken: publicShare.shareToken,
                  viewToken: publicShare.viewToken,
                  visitorId: publicShare.visitorId,
                  rowId: lightboxState.rowId,
                }
              : undefined
          }
          onClose={() => setLightboxState(null)}
        />
      ) : null}

      {/* Row Detail & Backlinks Drawer */}
      {drawerTarget ? (() => {
        const isCurrentTableDrawer = drawerTarget.tableId === table.id
        const curIdx = isCurrentTableDrawer ? cachedRows.findIndex((r) => r.id === drawerTarget.rowId) : -1
        const prevRowId = curIdx > 0 ? cachedRows[curIdx - 1]?.id : undefined
        const nextRowId = curIdx >= 0 && curIdx < cachedRows.length - 1 ? cachedRows[curIdx + 1]?.id : undefined
        return (
          <TableRowDrawer
            key={`${drawerTarget.tableId}:${drawerTarget.rowId}`}
            ref={drawerRef}
            api={api}
            tableId={drawerTarget.tableId}
            rowId={drawerTarget.rowId}
            refreshKey={drawerRefreshKey}
            initialTable={isCurrentTableDrawer ? table : undefined}
            initialRow={curIdx >= 0 ? cachedRows[curIdx] : undefined}
            canWrite={isCurrentTableDrawer && canWriteRows}
            numberFormats={isCurrentTableDrawer ? numberFormats : undefined}
            isPublicShare={isPublic}
            previousRowId={prevRowId}
            nextRowId={nextRowId}
            onNavigateRow={(targetId) => {
              setFocusedRowId(targetId)
              setDrawerTarget({ tableId: table.id, rowId: targetId })
            }}
            onClose={() => setDrawerTarget(null)}
            onPatchRow={isCurrentTableDrawer ? handlePatchRow : undefined}
            onOpenLinkedRow={(nextTableId, nextRowIdTarget) => {
              if (nextTableId === table.id) {
                setDrawerTarget({ tableId: nextTableId, rowId: nextRowIdTarget })
              } else {
                setDrawerTarget({ tableId: nextTableId, rowId: nextRowIdTarget })
                onNavigateToTable?.(nextTableId)
              }
            }}
            onOpenRelationPicker={(row, col) => setRelationPickerTarget({ row, col })}
            onOpenAttachmentPicker={(row, col) => setAttachmentPickerTarget({ row, col })}
            onOpenImagePicker={(row, col) => setImagePickerTarget({ row, col })}
            onPreviewImages={(refs, index, columnName) => setLightboxState({ refs, index, columnName })}
          />
        )
      })() : null}

      {/* CSV Import Modal */}
      {csvImportOpen ? (
        <TableCsvImportModal columns={columns} onClose={() => setCsvImportOpen(false)} onImportRows={handleImportRows} />
      ) : null}

      {/* Share Modal */}
      {shareModalOpen && canShare ? (
        <TableShareModal
          api={api}
          table={table}
          origin={api.origin}
          currentUserId={currentUserId}
          members={projectMembers}
          onClose={() => setShareModalOpen(false)}
        />
      ) : null}

      {/* Rename Table Modal */}
      {renameTableOpen ? (
        <Modal title="编辑表格信息" close={() => setRenameTableOpen(false)} preventClose={mutating}>
          <form className="dialog-body" onSubmit={(event) => void handleRenameTable(event)}>
            <FormField label="表格名称" htmlFor={`${renameFormId}-name`} required>
              <input
                id={`${renameFormId}-name`}
                autoFocus
                required
                maxLength={120}
                value={renameTableName}
                disabled={mutating}
                onChange={(event) => setRenameTableName(event.target.value)}
              />
            </FormField>
            <FormField label="说明" htmlFor={`${renameFormId}-desc`}>
              <input
                id={`${renameFormId}-desc`}
                maxLength={240}
                value={renameTableDesc}
                disabled={mutating}
                onChange={(event) => setRenameTableDesc(event.target.value)}
              />
            </FormField>
            <div className="dialog-actions">
              <Button variant="quiet" disabled={mutating} onClick={() => setRenameTableOpen(false)}>取消</Button>
              <Button type="submit" variant="primary" disabled={mutating || !renameTableName.trim()}>
                {mutating ? '保存中…' : '保存'}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {/* Confirm Delete Column */}
      <ConfirmDialog
        open={Boolean(deleteColumnTarget)}
        title={`删除列「${deleteColumnTarget?.name ?? ''}」？`}
        description="删除后该列的所有单元格数据将被清除且无法恢复。"
        confirmLabel="确认删除"
        busyLabel="删除中…"
        variant="danger"
        busy={mutating}
        onCancel={() => { if (!mutating) setDeleteColumnTarget(null) }}
        onConfirm={() => { if (deleteColumnTarget) void handleDeleteColumn(deleteColumnTarget) }}
      />

      {/* Confirm Bulk Delete Rows */}
      <ConfirmDialog
        open={deleteRowsOpen}
        title={`删除已选的 ${selectedRowIds.size} 行记录？`}
        description="删除后所选记录及关联引用将无法恢复。"
        confirmLabel="确认删除"
        busyLabel="删除中…"
        variant="danger"
        busy={mutating}
        onCancel={() => { if (!mutating) setDeleteRowsOpen(false) }}
        onConfirm={() => void handleBulkDeleteRows()}
      />

      {/* Confirm Delete Table */}
      <ConfirmDialog
        open={deleteTableOpen}
        title={`删除表格「${table.name}」？`}
        description="将永久删除此数据表格及其所有数据行、快照与分享链接。"
        confirmLabel="永久删除"
        busyLabel="删除中…"
        variant="danger"
        busy={mutating}
        onCancel={() => { if (!mutating) setDeleteTableOpen(false) }}
        onConfirm={() => void handleDeleteTable()}
      />
    </section>
  )
}
