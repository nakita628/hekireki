import { Button, buttonVariants, Dropdown, SearchField, Tabs, toast, Tooltip } from '@heroui/react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  LuCopy,
  LuDownload,
  LuFileText,
  LuGitCompare,
  LuInfo,
  LuPlus,
  LuTrash2,
  LuX,
} from 'react-icons/lu'

import type { Cardinality, RelationOrigin } from '../../../../types/index.js'
import { ColumnsPicker } from '../../components/columns-picker.js'
import { ConfirmDialog } from '../../components/confirm-dialog.js'
import { DataGrid } from '../../components/data-grid.js'
import { DetailsPanel } from '../../components/details-panel.js'
import { FieldsTable } from '../../components/fields-table.js'
import { copyText } from '../../hooks/copy.js'
import { useDebounced } from '../../hooks/debounce.js'
import {
  getDbRowsModelNameQueryOptions,
  useDb,
  useDeleteDbRowsModelName,
  usePatchDbRowsModelName,
  usePostDbRowsModelName,
} from '../../hooks/index.js'
import { downloadFile } from '../../lib/index.js'
import { keyLabel, keyOf, rowId, toCsv, toJson, toTsv } from './cells.js'
import { loadHiddenColumns, saveHiddenColumns } from './columns.js'
import { PAGE_SIZE } from './paging.js'

type Row = Record<string, string | number | boolean | null>

type Field = {
  readonly name: string
  readonly dbName: string | null
  readonly kind: 'scalar' | 'object' | 'enum' | 'unsupported'
  readonly type: string
  readonly isList: boolean
  readonly isRequired: boolean
  readonly isId: boolean
  readonly isForeignKey: boolean
  readonly default: string | null
  readonly documentation: string | null
  readonly annotations: readonly string[]
  readonly attributes: readonly string[]
}

type Model = {
  readonly name: string
  readonly dbName: string | null
  readonly documentation: string | null
  readonly annotations: readonly string[]
  readonly fields: readonly Field[]
  readonly primaryKey: readonly string[] | null
  readonly indexes: readonly { readonly attribute: string }[]
  readonly attributes: readonly string[]
}

type Schema = {
  readonly models: readonly { readonly name: string }[]
  readonly enums: readonly {
    readonly name: string
    readonly values: readonly { readonly name: string }[]
  }[]
  readonly relations: readonly {
    readonly id: string
    readonly origin: RelationOrigin
    readonly onDelete: string | null
    readonly from: {
      readonly model: string
      readonly field: string
      readonly cardinality: Cardinality
    }
    readonly to: {
      readonly model: string
      readonly field: string
      readonly cardinality: Cardinality
    }
  }[]
}

/** How long the box may go on being typed in before the query behind it is worth a round trip. */
const SEARCH_DELAY_MS = 250

function plural(count: number) {
  return count === 1 ? 'row' : 'rows'
}

/** The tab a page opens on: the one asked for, the fields for a named field, else the data. */
function openingTab(
  tab: 'data' | 'fields' | null,
  field: string | null,
  connected: boolean,
): 'data' | 'fields' {
  if (tab !== null) return tab
  if (field !== null) return 'fields'
  return connected ? 'data' : 'fields'
}

/** What the data tab shows: why there are no rows, or the grid once there are. */
function RowsPane({
  connected,
  error,
  failed,
  grid,
}: {
  readonly connected: boolean
  readonly error: string | null
  readonly failed: boolean
  readonly grid: ReactNode
}) {
  if (!connected) {
    return (
      <div className="m-6 rounded-[10px] border border-line bg-surface p-5 text-muted">
        <div className="mb-1 font-semibold text-ink">No database connected</div>
        <pre className="m-0 font-mono text-code whitespace-pre-wrap">
          {error ?? 'Start Studio with --url <connection string> or set DATABASE_URL.'}
        </pre>
      </div>
    )
  }
  if (failed) return <div className="error-box m-6">The rows could not be loaded.</div>
  if (grid === null) return <div className="p-6 text-muted">Loading rows…</div>
  return grid
}

/** The fields tab: the model's description over its fields. */
function FieldsPane({
  schema,
  model,
  query,
  field,
}: {
  readonly schema: Schema
  readonly model: Model
  readonly query: string
  readonly field: string | null
}) {
  return (
    <>
      {(model.documentation ?? '') !== '' ? (
        <p className="m-0 border-b border-line bg-surface-2 px-6 py-2.5 whitespace-pre-wrap text-muted">
          {model.documentation}
        </p>
      ) : null}
      <FieldsTable schema={schema} model={model} query={query} highlight={field} />
    </>
  )
}

/** What the data tab can do from the header: add a row, export the page, fold columns away. */
function DataActions({
  connected,
  exportable,
  onAdd,
  onExport,
  columns,
  hidden,
  onHiddenChange,
}: {
  readonly connected: boolean
  readonly exportable: boolean
  readonly onAdd: () => void
  readonly onExport: (action: string | number) => void
  readonly columns: readonly string[]
  readonly hidden: ReadonlySet<string>
  readonly onHiddenChange: (next: ReadonlySet<string>) => void
}) {
  return (
    <>
      <Button variant="outline" isDisabled={!connected} onPress={onAdd}>
        <LuPlus size={15} />
        Add row
      </Button>
      <Dropdown>
        <Button variant="outline" isDisabled={!exportable}>
          <LuDownload size={15} />
          Export
        </Button>
        <Dropdown.Popover placement="bottom start">
          <Dropdown.Menu aria-label="Export this page of rows" onAction={onExport}>
            <Dropdown.Item id="csv" textValue="Download CSV">
              <LuDownload size={14} />
              Download CSV
            </Dropdown.Item>
            <Dropdown.Item id="json" textValue="Download JSON">
              <LuDownload size={14} />
              Download JSON
            </Dropdown.Item>
            <Dropdown.Item id="copy-tsv" textValue="Copy this page">
              <LuCopy size={14} />
              Copy this page
            </Dropdown.Item>
            <Dropdown.Item id="copy-csv" textValue="Copy this page as CSV">
              <LuCopy size={14} />
              Copy this page as CSV
            </Dropdown.Item>
            <Dropdown.Item id="copy-json" textValue="Copy this page as JSON">
              <LuCopy size={14} />
              Copy this page as JSON
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
      <ColumnsPicker columns={columns} hidden={hidden} onHiddenChange={onHiddenChange} />
    </>
  )
}

/** Where else the model is shown: the diagram and the schema file. */
function ModelLinks({ name }: { readonly name: string }) {
  return (
    <>
      <Link className={buttonVariants({ variant: 'ghost' })} to="/" search={{ focus: name }}>
        <LuGitCompare size={15} />
        Show in diagram
      </Link>
      <Link className={buttonVariants({ variant: 'ghost' })} to="/prisma" search={{ focus: name }}>
        <LuFileText size={15} />
        Prisma schema
      </Link>
    </>
  )
}

/**
 * What the ticked rows can have done to them, next to the count of them. Nothing here is
 * reachable any other way, so the strip only exists while a row is ticked.
 */
function SelectionStrip({
  chosen,
  columns,
  saving,
  onDelete,
  onClear,
}: {
  readonly chosen: readonly Row[]
  readonly columns: readonly string[]
  readonly saving: boolean
  readonly onDelete: () => void
  readonly onClear: () => void
}) {
  if (chosen.length === 0) return null
  return (
    <div className="ml-auto flex items-center gap-2">
      <span className="text-ui text-muted">
        {chosen.length.toLocaleString()} {plural(chosen.length)} selected
      </span>
      <Button
        variant="outline"
        onPress={() => {
          copyText(toTsv(columns, chosen), `${chosen.length} ${plural(chosen.length)}`)
        }}
      >
        <LuCopy size={15} />
        Copy
      </Button>
      <Button variant="danger" isDisabled={saving} onPress={onDelete}>
        <LuTrash2 size={15} />
        Delete
      </Button>
      <Button variant="ghost" isIconOnly aria-label="Clear selection" onPress={onClear}>
        <LuX size={15} />
      </Button>
    </div>
  )
}

/** What the search box searches, by tab. */
const SEARCH_LABELS = { data: 'Search every column', fields: 'Search every field' } as const

/** The rows of the page that came back, and the columns that tell them apart. */
function pageView(page: { readonly key: readonly string[]; readonly rows: readonly Row[] } | null) {
  if (page === null) return { rowKey: [], pageRows: [] }
  return { rowKey: page.key, pageRows: page.rows }
}

function ModelTitle({ model }: { readonly model: Model }) {
  return (
    <>
      <h1 className="page-title">{model.name}</h1>
      {(model.dbName ?? '') !== '' ? (
        <span className="font-mono text-ui text-muted">{model.dbName}</span>
      ) : null}
    </>
  )
}

function DetailsToggle({
  details,
  onToggle,
}: {
  readonly details: boolean
  readonly onToggle: () => void
}) {
  return (
    <Tooltip>
      <Button
        variant={details ? 'secondary' : 'ghost'}
        isIconOnly
        className="ml-auto"
        aria-label="Toggle details"
        onPress={onToggle}
      >
        <LuInfo />
      </Button>
      <Tooltip.Content>Toggle details</Tooltip.Content>
    </Tooltip>
  )
}

/** Asks before the picked rows are deleted, naming the first few. */
function DeleteDialog({
  pending,
  modelName,
  rowKey,
  deleting,
  onConfirm,
  onCancel,
}: {
  readonly pending: readonly Row[] | null
  readonly modelName: string
  readonly rowKey: readonly string[]
  readonly deleting: boolean
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  const doomed = pending ?? []
  return (
    <ConfirmDialog
      isOpen={pending !== null}
      title={`Delete ${doomed.length} ${plural(doomed.length)} from ${modelName}?`}
      detail={
        <>
          <p className="m-0">This writes to the database and cannot be undone.</p>
          <ul className="mt-2 mb-0 list-none space-y-1 p-0 font-mono text-code text-ink">
            {doomed.slice(0, 5).map((row) => (
              <li key={rowId(row, rowKey)}>{keyLabel(row, rowKey)}</li>
            ))}
            {doomed.length > 5 ? (
              <li className="text-muted">and {doomed.length - 5} more</li>
            ) : null}
          </ul>
        </>
      }
      confirmLabel={`Delete ${doomed.length} ${plural(doomed.length)}`}
      isPending={deleting}
      onConfirm={onConfirm}
      onOpenChange={(open) => {
        if (!open) onCancel()
      }}
    />
  )
}

export function ModelView({
  schema,
  model,
  tab,
  field,
}: {
  readonly schema: Schema
  readonly model: Model
  readonly tab: 'data' | 'fields' | null
  /** A field to open on and point at, as the palette hands one over. */
  readonly field: string | null
}) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const database = useDb().data ?? null
  const connected = database?.connected ?? false
  // A link that names a field means the fields, whichever tab the database would have opened.
  const activeTab = openingTab(tab, field, connected)
  const [query, setQuery] = useState('')
  const [skip, setSkip] = useState(0)
  const [details, setDetails] = useState(true)
  const [adding, setAdding] = useState(false)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [pending, setPending] = useState<readonly Row[] | null>(null)
  // Which columns are folded away, per model and remembered. Everything that copies or exports
  // takes what is on screen, so this is also how a copy is narrowed to two columns of forty.
  const [hidden, setHidden] = useState(() => loadHiddenColumns(model.name))
  const searchBox = useRef<HTMLInputElement>(null)
  // The box holds what is being typed; the query behind it settles first, so a table of a million
  // rows is read once per pause rather than once per letter.
  const applied = useDebounced(query, SEARCH_DELAY_MS)

  // `/` is the search key of every list on the web. It only counts where nothing else is taking
  // letters — a cell editor, the SQL box and the palette all read a slash as a slash.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target
      const typing =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      if (typing) return
      event.preventDefault()
      searchBox.current?.focus()
    }
    globalThis.addEventListener('keydown', onKeyDown)
    return () => {
      globalThis.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const rows = useQuery({
    ...getDbRowsModelNameQueryOptions({
      param: { modelName: model.name },
      query: { skip: String(skip), take: String(PAGE_SIZE), search: applied },
    }),
    enabled: connected && activeTab === 'data',
    placeholderData: keepPreviousData,
  })
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['db', '/db/rows/:modelName'] })
  }
  const insert = usePostDbRowsModelName({
    mutation: {
      onSuccess: async () => {
        setAdding(false)
        await invalidate()
        toast.success('Row added')
      },
      onError: () => {
        toast.danger('The row could not be written.')
      },
    },
  })
  const update = usePatchDbRowsModelName({
    mutation: {
      onSuccess: invalidate,
      onError: () => {
        toast.danger('The row could not be written.')
      },
    },
  })
  // Deleting is the one mutation that runs in batches, so it reports once for the batch instead
  // of once per row: the toasts and the refetch are driven from `confirmDelete` below.
  const remove = useDeleteDbRowsModelName()
  const saving = insert.isPending || update.isPending || remove.isPending
  const page = rows.data ?? null
  const { rowKey, pageRows } = pageView(page)
  const scalars = model.fields.filter((f) => f.kind !== 'object').map((f) => f.name)
  const columns = scalars.filter((name) => !hidden.has(name))
  const param = { modelName: model.name }
  const chosen = pageRows.filter((row) => selected.has(rowId(row, rowKey)))

  const clearSelection = () => {
    setSelected(new Set())
  }

  const hideColumns = (next: ReadonlySet<string>) => {
    setHidden(next)
    saveHiddenColumns(model.name, next)
  }

  const search = (value: string) => {
    setQuery(value)
    setSkip(0)
    clearSelection()
  }

  const goToPage = (next: number) => {
    setSkip(next)
    clearSelection()
  }

  const confirmDelete = () => {
    const doomed = pending ?? []
    const run = async () => {
      const settled = await Promise.allSettled(
        doomed.map((row) => remove.mutateAsync({ param, json: { where: keyOf(row, rowKey) } })),
      )
      const failed = settled.filter((result) => result.status === 'rejected').length
      const deleted = doomed.length - failed
      setPending(null)
      clearSelection()
      await invalidate()
      if (deleted > 0) toast.success(`${deleted} ${plural(deleted)} deleted`)
      if (failed > 0) toast.danger(`${failed} ${plural(failed)} could not be deleted.`)
    }
    void run()
  }

  const exportRows = (action: string | number) => {
    if (page === null) return
    if (action === 'csv') {
      downloadFile(`${model.name}.csv`, new Blob([toCsv(columns, page.rows)], { type: 'text/csv' }))
    }
    if (action === 'json') {
      downloadFile(
        `${model.name}.json`,
        new Blob([toJson(columns, page.rows)], { type: 'application/json' }),
      )
    }
    if (action === 'copy-csv') copyText(toCsv(columns, page.rows), 'This page (CSV)')
    if (action === 'copy-json') copyText(toJson(columns, page.rows), 'This page (JSON)')
    if (action === 'copy-tsv') copyText(toTsv(columns, page.rows), 'This page')
  }

  const grid =
    page === null ? null : (
      <DataGrid
        schema={schema}
        model={model}
        rows={page.rows}
        rowKey={page.key}
        hiddenColumns={hidden}
        total={page.total}
        skip={page.skip}
        search={applied}
        loading={rows.isFetching}
        saving={saving}
        adding={adding}
        selected={selected}
        onSelectedChange={setSelected}
        onAddingChange={setAdding}
        onPage={goToPage}
        onClearSearch={() => {
          search('')
        }}
        onInsert={(values: Row) => {
          insert.mutate({ param, json: { values } })
        }}
        onUpdate={(where, values) => {
          update.mutate({ param, json: { where, values } })
        }}
        onDeleteRequest={setPending}
      />
    )

  return (
    <section
      className={`grid min-h-0 flex-1 overflow-hidden ${details ? 'grid-cols-[minmax(0,1fr)_320px]' : 'grid-cols-[minmax(0,1fr)]'}`}
    >
      <div className="flex min-h-0 min-w-0 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-6 py-3">
          <ModelTitle model={model} />
          <SearchField
            className="min-w-[200px] flex-1"
            aria-label={SEARCH_LABELS[activeTab]}
            value={query}
            onChange={search}
          >
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input ref={searchBox} placeholder={`${SEARCH_LABELS[activeTab]}…`} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
          {activeTab === 'data' ? (
            <DataActions
              connected={connected}
              exportable={page !== null}
              onAdd={() => {
                setAdding(true)
              }}
              onExport={exportRows}
              columns={scalars}
              hidden={hidden}
              onHiddenChange={hideColumns}
            />
          ) : (
            <ModelLinks name={model.name} />
          )}
          <DetailsToggle
            details={details}
            onToggle={() => {
              setDetails((d) => !d)
            }}
          />
        </header>
        <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-6 py-2">
          <Tabs
            selectedKey={activeTab}
            onSelectionChange={(key) => {
              void navigate({
                to: '/models/$name',
                params: { name: model.name },
                search: { tab: key === 'fields' ? 'fields' : 'data' },
              })
            }}
          >
            <Tabs.ListContainer className="w-fit">
              <Tabs.List aria-label={`${model.name} views`}>
                <Tabs.Tab id="data">Data</Tabs.Tab>
                <Tabs.Tab id="fields">Fields</Tabs.Tab>
              </Tabs.List>
            </Tabs.ListContainer>
          </Tabs>
          <SelectionStrip
            chosen={chosen}
            columns={columns}
            saving={saving}
            onDelete={() => {
              setPending(chosen)
            }}
            onClear={clearSelection}
          />
        </div>
        {activeTab === 'data' ? (
          <RowsPane
            connected={connected}
            error={database?.error ?? null}
            failed={rows.isError}
            grid={grid}
          />
        ) : (
          <FieldsPane schema={schema} model={model} query={query} field={field} />
        )}
      </div>
      {details ? <DetailsPanel schema={schema} model={model} /> : null}
      <DeleteDialog
        pending={pending}
        modelName={model.name}
        rowKey={rowKey}
        deleting={remove.isPending}
        onConfirm={confirmDelete}
        onCancel={() => {
          setPending(null)
        }}
      />
    </section>
  )
}
