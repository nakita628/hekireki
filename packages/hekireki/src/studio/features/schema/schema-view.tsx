import { Button, Tooltip } from '@heroui/react'
import { useNavigate } from '@tanstack/react-router'
import { DiagramToolbar, SchemaCanvas as DiagramCanvas } from 'er-chart-react'
import type {
  CanvasSchema,
  DiagramNodeRef,
  LayoutPositions,
  SchemaCanvasActions,
  SchemaHighlight,
} from 'er-chart-react'
import { loadPositions, savePositions } from 'er-studio-react'
import { useCallback, useMemo } from 'react'
import { LuCornerDownRight, LuLayoutGrid, LuRefreshCw, LuSpline } from 'react-icons/lu'

import { layoutStorageKey, useUiStore } from '../../lib/index.js'

type Schema = CanvasSchema & { readonly files: readonly { readonly path: string }[] }

// What the wire button says for the style the canvas is drawn in: it names the other one.
const WIRE_SWITCH = {
  curved: {
    label: 'Straight wires',
    hint: 'Run the wires along the grid',
    Icon: LuCornerDownRight,
  },
  orthogonal: { label: 'Curved wires', hint: 'Draw the wires as curves', Icon: LuSpline },
} as const

/**
 * The ER diagram of the schema, on er-chart-react's canvas: the cards, the wires, Auto layout and
 * the downloads are its own, drawn by the same er-chart the `hekireki-er` generator writes with.
 * What Studio adds is where the cards were left (per schema file, in localStorage), the theme and
 * the wire style it is set to, and the way from a card to its page.
 */
export function SchemaCanvas({
  schema,
  focus,
  highlight = null,
  touched = null,
  compact = false,
  onRefresh = null,
}: {
  readonly schema: Schema
  readonly focus: string | null
  /** The card to select, as a click would. */
  readonly highlight?: string | null
  /** The tables a statement touches; the cards it leaves alone fade, the columns it reads are marked. */
  readonly touched?: SchemaHighlight | null
  /** Beside an editor: no minimap, no downloads, and always the diagram. */
  readonly compact?: boolean
  readonly onRefresh?: (() => void) | null
}) {
  const storageKey = layoutStorageKey(schema.files[0]?.path ?? 'schema')
  const theme = useUiStore((s) => s.theme)
  const wireStyle = useUiStore((s) => s.wireStyle)
  const toggleWireStyle = useUiStore((s) => s.toggleWireStyle)
  const navigate = useNavigate()
  const { models, relations, enums } = schema
  // Every autosave produces a new snapshot; the canvas is handed the models, relations and enums
  // alone, so it draws again only when one of them changed, not on every keystroke in a file.
  const drawn = useMemo(() => ({ models, relations, enums }), [models, relations, enums])
  // Read again whenever the schema is: the canvas takes the positions of the cards it has not
  // drawn yet from here, and keeps the ones it has where they are.
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- `drawn` is what makes the stored layout worth reading again
  const positions = useMemo(() => loadPositions(storageKey), [storageKey, drawn])
  const onPositionsChange = useCallback(
    (next: LayoutPositions) => {
      savePositions(storageKey, next)
    },
    [storageKey],
  )
  const onOpenNode = useCallback(
    ({ kind, name }: DiagramNodeRef) => {
      void navigate({ to: kind === 'model' ? '/models/$name' : '/enums/$name', params: { name } })
    },
    [navigate],
  )
  const toolbar = useCallback(
    (actions: SchemaCanvasActions) => {
      if (compact) {
        return (
          <Button variant="outline" size="sm" onPress={actions.onRelayout}>
            <LuLayoutGrid size={15} aria-hidden="true" />
            Auto layout
          </Button>
        )
      }
      const { label, hint, Icon } = WIRE_SWITCH[wireStyle]
      return (
        <div className="flex gap-2">
          {onRefresh === null ? null : (
            <Button variant="ghost" className="bg-surface" onPress={onRefresh}>
              <LuRefreshCw size={15} aria-hidden="true" />
              Refresh
            </Button>
          )}
          <Tooltip>
            <Button variant="outline" onPress={toggleWireStyle}>
              <Icon size={15} aria-hidden="true" />
              {label}
            </Button>
            <Tooltip.Content>{hint}</Tooltip.Content>
          </Tooltip>
          <DiagramToolbar
            onExportPng={actions.onExportPng}
            onExportSvg={actions.onExportSvg}
            onRelayout={actions.onRelayout}
            isEmpty={actions.isEmpty}
            isExporting={actions.isExporting}
          />
        </div>
      )
    },
    [compact, onRefresh, toggleWireStyle, wireStyle],
  )
  return (
    <div className="relative min-h-0 flex-1">
      <DiagramCanvas
        // The layout of another schema file is another canvas: the cards start where that file's
        // were left, not where this one's are.
        key={storageKey}
        schema={drawn}
        positions={positions}
        onPositionsChange={onPositionsChange}
        theme={theme}
        wireStyle={wireStyle}
        focus={focus}
        selected={highlight}
        touched={touched}
        onOpenNode={onOpenNode}
        toolbar={toolbar}
        minimap={!compact}
        view={compact ? 'diagram' : 'auto'}
      />
    </div>
  )
}

export function SchemaView({
  schema,
  focus,
  onRefresh,
}: {
  readonly schema: Schema
  readonly focus: string | null
  readonly onRefresh: () => void
}) {
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-3.5 border-b border-line bg-surface px-6 py-3.5">
        <h1 className="page-title">Schema</h1>
        <span className="text-lead text-muted">
          {schema.models.length} {schema.models.length === 1 ? 'model' : 'models'} ·{' '}
          {schema.relations.length} {schema.relations.length === 1 ? 'relation' : 'relations'}
          {schema.enums.length > 0 ? ` · ${schema.enums.length} enums` : ''}
        </span>
      </header>
      <SchemaCanvas schema={schema} focus={focus} onRefresh={onRefresh} />
    </section>
  )
}
