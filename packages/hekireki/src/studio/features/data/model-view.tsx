import { Button, buttonVariants, SearchField, Tabs, Tooltip } from '@heroui/react'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import type { SchemaRelation } from 'er-chart-react'
import { DataGrid } from 'er-data-react'
import type { DataRow } from 'er-data-react'
import { DetailsPanel, FieldsTable, relationsOf, useDebounced } from 'er-studio-react'
import type { StudioField } from 'er-studio-react'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { LuFileText, LuGitCompare, LuInfo } from 'react-icons/lu'

import { studioLink } from '../../components/studio-link.js'
import {
  getDbRowsModelNameQueryOptions,
  useDb,
  useDeleteDbRowsModelName,
  usePatchDbRowsModelName,
  usePostDbRowsModelName,
} from '../../hooks/index.js'
import { useUiStore } from '../../lib/index.js'
import { dataFields } from './fields.js'

type Field = StudioField & {
  readonly default: string | null
  readonly documentation: string | null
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
  readonly relations: readonly (SchemaRelation & { readonly id: string })[]
}

/** How long the box may go on being typed in before the query behind it is worth a round trip. */
const SEARCH_DELAY_MS = 250

/** The rows a page of the grid holds: er-data-react's own page size, asked of the server. */
const PAGE_SIZE = 100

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
      {model.documentation !== null && model.documentation !== '' ? (
        <p className="m-0 border-b border-line bg-surface-2 px-6 py-2.5 whitespace-pre-wrap text-muted">
          {model.documentation}
        </p>
      ) : null}
      <FieldsTable names={schema} model={model} query={query} highlight={field} link={studioLink} />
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

function ModelTitle({ model }: { readonly model: Model }) {
  return (
    <>
      <h1 className="page-title">{model.name}</h1>
      {model.dbName !== null && model.dbName !== '' ? (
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

/**
 * A model's page: its rows on er-data-react's grid (read, searched, edited, added and deleted
 * there), its fields on er-studio-react's table, and everything else about it in the panel beside.
 */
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
  const theme = useUiStore((state) => state.theme)
  const database = useDb().data ?? null
  const connected = database?.connected ?? false
  // A link that names a field means the fields, whichever tab the database would have opened.
  const activeTab = openingTab(tab, field, connected)
  const [search, setSearch] = useState('')
  const [fieldQuery, setFieldQuery] = useState('')
  const [skip, setSkip] = useState(0)
  const [details, setDetails] = useState(true)
  // The grid's box holds what is being typed; the query behind it settles first, so a table of a
  // million rows is read once per pause rather than once per letter.
  const applied = useDebounced(search, SEARCH_DELAY_MS)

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
  const insert = usePostDbRowsModelName()
  const update = usePatchDbRowsModelName()
  const remove = useDeleteDbRowsModelName()
  const param = { modelName: model.name }
  const page = rows.data ?? null
  const fields = useMemo(() => dataFields(model, schema.enums), [model, schema.enums])
  const relations = useMemo(
    () => relationsOf(model.name, schema.relations),
    [model.name, schema.relations],
  )

  const grid =
    page === null ? null : (
      <DataGrid
        table={model.name}
        fields={fields}
        rows={page.rows}
        total={page.total}
        skip={page.skip}
        pageSize={PAGE_SIZE}
        onPage={setSkip}
        search={search}
        onSearchChange={(value) => {
          setSearch(value)
          setSkip(0)
        }}
        loading={rows.isFetching}
        // The columns folded away are remembered per model, and the page is downloaded under its name.
        storageKey={`hekireki-studio:columns:${model.name}`}
        fileName={model.name}
        theme={theme}
        // A failed write rejects, and the grid says so; what was written is read again.
        onInsert={async (values: DataRow) => {
          await insert.mutateAsync({ param, json: { values } })
          await invalidate()
        }}
        onUpdate={async (where: DataRow, values: DataRow) => {
          await update.mutateAsync({ param, json: { where, values } })
          await invalidate()
        }}
        onDelete={async (keys: readonly DataRow[]) => {
          const settled = await Promise.allSettled(
            keys.map((where) => remove.mutateAsync({ param, json: { where } })),
          )
          await invalidate()
          const failed = settled.filter((result) => result.status === 'rejected').length
          if (failed > 0) {
            throw new Error(`${failed} ${failed === 1 ? 'row' : 'rows'} could not be deleted.`)
          }
        }}
      />
    )

  return (
    <section
      className={`grid min-h-0 flex-1 overflow-hidden ${details ? 'grid-cols-[minmax(0,1fr)_320px]' : 'grid-cols-[minmax(0,1fr)]'}`}
    >
      <div className="flex min-h-0 min-w-0 flex-col">
        <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-6 py-3">
          <ModelTitle model={model} />
          {activeTab === 'fields' ? (
            <SearchField
              className="min-w-[200px] flex-1"
              aria-label="Search every field"
              value={fieldQuery}
              onChange={setFieldQuery}
            >
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input placeholder="Search every field…" />
                <SearchField.ClearButton />
              </SearchField.Group>
            </SearchField>
          ) : null}
          <ModelLinks name={model.name} />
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
        </div>
        {activeTab === 'data' ? (
          <RowsPane
            connected={connected}
            error={database?.error ?? null}
            failed={rows.isError}
            grid={grid}
          />
        ) : (
          <FieldsPane schema={schema} model={model} query={fieldQuery} field={field} />
        )}
      </div>
      {details ? (
        <DetailsPanel
          model={model}
          relations={relations}
          indexes={model.indexes.map((index) => index.attribute)}
          attributes={model.attributes}
          annotations={model.annotations}
          link={studioLink}
        />
      ) : null}
    </section>
  )
}
