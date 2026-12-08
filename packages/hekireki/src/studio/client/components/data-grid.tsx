import { Button, Checkbox, Dropdown, Kbd, Pagination, Table } from '@heroui/react'
import { useState } from 'react'
import {
  LuCheck,
  LuChevronsLeft,
  LuChevronsRight,
  LuCopy,
  LuEllipsis,
  LuPencil,
  LuTrash2,
  LuX,
} from 'react-icons/lu'

import {
  displayCell,
  editableText,
  keyOf,
  parseCellInput,
  rowId,
  toJson,
  toTsv,
} from '../features/data/cells.js'
import { PAGE_SIZE } from '../features/data/paging.js'
import { copyText } from '../hooks/copy.js'
import { FieldIcon } from './field-icon.js'
import { fieldTypeLabel } from './labels.js'
import { MarkedText } from './marked-text.js'

type Row = Record<string, string | number | boolean | null>

type Field = {
  readonly name: string
  readonly kind: 'scalar' | 'object' | 'enum' | 'unsupported'
  readonly type: string
  readonly isList: boolean
  readonly isRequired: boolean
  readonly isId: boolean
  readonly isForeignKey: boolean
  readonly default: string | null
  readonly documentation: string | null
}

type Model = {
  readonly name: string
  readonly primaryKey: readonly string[] | null
  readonly fields: readonly Field[]
}

type Schema = {
  readonly enums: readonly {
    readonly name: string
    readonly values: readonly { readonly name: string }[]
  }[]
}

/** The key of the row being typed in, which is the one row that has no key of its own yet. */
const NEW_ROW = '__new__'

/** Where a cell sits on the page, which is how the grid says which one it means. */
type CellAt = { readonly row: number; readonly column: number }

/**
 * One of the two buttons drawn on a value cell. A plain button rather than the design system's:
 * a page draws two thousand of them, and they are shown and hidden by CSS alone (`.cell-actions`
 * in styles.css) so that pointing at a cell never re-renders the table.
 */
function CellButton({
  label,
  onClick,
  children,
}: {
  readonly label: string
  readonly onClick: () => void
  readonly children: React.ReactNode
}) {
  return (
    <button
      type="button"
      className="inline-flex h-5 w-5 items-center justify-center rounded text-faint hover:bg-accent-soft hover:text-accent-text focus-visible:bg-accent-soft focus-visible:text-accent-text focus-visible:outline-none"
      aria-label={label}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function enumValues(schema: Schema, field: Field) {
  return schema.enums.find((e) => e.name === field.type)?.values.map((value) => value.name) ?? []
}

function optionsFor(schema: Schema, field: Field) {
  if (field.kind === 'enum') return enumValues(schema, field)
  return field.type === 'Boolean' && !field.isList ? ['true', 'false'] : null
}

/** What an empty input stands for: the column's default, or whether it may be left NULL. */
function placeholderOf(field: Field) {
  if (field.default !== null) return `default: ${field.default}`
  return field.isRequired ? 'required' : 'NULL'
}

function CellEditor({
  field,
  schema,
  initial,
  onCommit,
  onCancel,
}: {
  readonly field: Field
  readonly schema: Schema
  readonly initial: string
  readonly onCommit: (text: string) => void
  readonly onCancel: () => void
}) {
  const [text, setText] = useState(initial)
  const options = optionsFor(schema, field)
  // The table reads arrow keys, Home/End and plain letters as navigation and type-ahead. An open
  // editor is a text box first: every key it sees stops here, and only Enter and Escape act.
  const onKeyDown = (event: React.KeyboardEvent) => {
    event.stopPropagation()
    if (event.key === 'Enter') onCommit(text)
    if (event.key === 'Escape') onCancel()
  }
  if (options !== null) {
    return (
      <select
        autoFocus
        className="cell-input"
        value={text}
        onChange={(event) => {
          setText(event.target.value)
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          onCommit(text)
        }}
      >
        {field.isRequired ? null : <option value="">NULL</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    )
  }
  return (
    <input
      autoFocus
      className="cell-input"
      value={text}
      placeholder={field.isRequired ? '' : 'NULL'}
      onChange={(event) => {
        setText(event.target.value)
      }}
      onKeyDown={onKeyDown}
      onBlur={() => {
        onCommit(text)
      }}
    />
  )
}

function NewRowCells({
  fields,
  schema,
  draft,
  onDraftChange,
  onSubmit,
}: {
  readonly fields: readonly Field[]
  readonly schema: Schema
  readonly draft: Readonly<Record<string, string>>
  readonly onDraftChange: (draft: Readonly<Record<string, string>>) => void
  readonly onSubmit: () => void
}) {
  return fields.map((field) => {
    const options = optionsFor(schema, field)
    return (
      <Table.Cell key={field.name}>
        {options !== null ? (
          <select
            className="cell-input"
            aria-label={field.name}
            value={draft[field.name] ?? ''}
            onKeyDown={(event) => {
              event.stopPropagation()
            }}
            onChange={(event) => {
              onDraftChange({ ...draft, [field.name]: event.target.value })
            }}
          >
            <option value="">
              {field.default === null ? 'NULL' : `default (${field.default})`}
            </option>
            {options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        ) : (
          <input
            className="cell-input"
            aria-label={field.name}
            placeholder={placeholderOf(field)}
            value={draft[field.name] ?? ''}
            onChange={(event) => {
              onDraftChange({ ...draft, [field.name]: event.target.value })
            }}
            onKeyDown={(event) => {
              event.stopPropagation()
              if (event.key === 'Enter') onSubmit()
            }}
          />
        )}
      </Table.Cell>
    )
  })
}

function RowMenu({
  label,
  names,
  row,
  isDisabled,
  onDelete,
}: {
  readonly label: string
  readonly names: readonly string[]
  readonly row: Row
  readonly isDisabled: boolean
  readonly onDelete: () => void
}) {
  return (
    <Dropdown>
      <Button
        variant="ghost"
        size="sm"
        isIconOnly
        className="text-faint"
        aria-label={`Actions for ${label}`}
      >
        <LuEllipsis size={15} />
      </Button>
      <Dropdown.Popover placement="bottom start">
        <Dropdown.Menu
          aria-label={`Actions for ${label}`}
          onAction={(key) => {
            // Written out when asked for: every row's menu is rendered, few are ever opened.
            if (key === 'json') copyText(toJson(names, [row]), 'Row (JSON)')
            if (key === 'tsv') copyText(toTsv(names, [row]), 'Row')
            if (key === 'delete') onDelete()
          }}
        >
          <Dropdown.Item id="tsv" textValue="Copy row">
            <LuCopy size={14} />
            Copy row
          </Dropdown.Item>
          <Dropdown.Item id="json" textValue="Copy row as JSON">
            <LuCopy size={14} />
            Copy row as JSON
          </Dropdown.Item>
          <Dropdown.Item
            id="delete"
            variant="danger"
            className="text-danger"
            isDisabled={isDisabled}
            textValue="Delete row"
          >
            <LuTrash2 size={14} />
            Delete row
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}

type DataGridProps = {
  readonly schema: Schema
  readonly model: Model
  readonly rows: readonly Row[]
  readonly rowKey: readonly string[]
  /** The columns folded away by the picker; the grid draws and copies the rest. */
  readonly hiddenColumns: ReadonlySet<string>
  readonly total: number
  readonly skip: number
  readonly search: string
  readonly loading: boolean
  readonly saving: boolean
  readonly adding: boolean
  readonly selected: ReadonlySet<string>
  readonly onSelectedChange: (selected: ReadonlySet<string>) => void
  readonly onAddingChange: (adding: boolean) => void
  readonly onPage: (skip: number) => void
  readonly onClearSearch: () => void
  readonly onInsert: (values: Row) => void
  readonly onUpdate: (where: Row, values: Row) => void
  readonly onDeleteRequest: (rows: readonly Row[]) => void
}

// Presents one page of rows and turns clicks into the callbacks above; it never fetches.
export function DataGrid({
  schema,
  model,
  rows,
  rowKey,
  hiddenColumns,
  total,
  skip,
  search,
  loading,
  saving,
  adding,
  selected,
  onSelectedChange,
  onAddingChange,
  onPage,
  onClearSearch,
  onInsert,
  onUpdate,
  onDeleteRequest,
}: DataGridProps) {
  const [editing, setEditing] = useState<{ readonly row: string; readonly field: string } | null>(
    null,
  )
  // Which cell is picked is never state: a page of a hundred rows is redrawn whole for every
  // change of state here, and the pointer changes cells many times a second. The picked cell is
  // the one holding the focus, read off the DOM when a key asks for it, and drawn by CSS.
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>({})
  const columns = model.fields.filter((f) => f.kind !== 'object')
  // A row being typed in is a whole row, so the form shows every column while it is open: the
  // one required field somebody folded away is not a row that cannot be saved.
  const fields = adding ? columns : columns.filter((f) => !hiddenColumns.has(f.name))
  const names = fields.map((f) => f.name)
  const primaryKey = new Set(model.primaryKey)
  const editable = rowKey.length > 0
  // A model without a key still has to draw without two rows colliding, so it is identified by
  // everything it holds — enough for React and for the grid, not enough to write back through.
  const identity = editable ? rowKey : columns.map((f) => f.name)
  const from = total === 0 ? 0 : skip + 1
  const to = Math.min(skip + rows.length, total)
  // With a table of any size the two arrows matter more than the two steps: the last page is
  // otherwise fifty clicks away.
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const page = Math.floor(skip / PAGE_SIZE) + 1

  const commitEdit = (row: Row, field: Field, text: string) => {
    setEditing(null)
    const next = parseCellInput(field, text)
    if (next === (row[field.name] ?? null)) return
    onUpdate(keyOf(row, rowKey), { [field.name]: next })
  }

  const submitNewRow = () => {
    onInsert(
      Object.fromEntries(
        fields.flatMap((field) => {
          const text = draft[field.name] ?? ''
          return text === '' ? [] : [[field.name, parseCellInput(field, text)]]
        }),
      ),
    )
  }

  const cancelNewRow = () => {
    setDraft({})
    onAddingChange(false)
  }

  /** Where in the grid an event landed, in row and column of the page. */
  const cellAt = (target: EventTarget | null) => {
    const cell =
      target instanceof HTMLElement ? target.closest('[role="gridcell"], [role="rowheader"]') : null
    const line = cell?.parentElement ?? null
    const body = line?.parentElement ?? null
    if (cell === null || line === null || body === null) return null
    const at = [...body.children].indexOf(line) - (adding ? 1 : 0)
    const column = [...line.children].indexOf(cell) - (editable ? 1 : 0)
    return at < 0 || column < 0 ? null : { row: at, column }
  }

  /** The cell holding the focus — itself, or one of its buttons. */
  const picked = () => cellAt(document.activeElement)

  const openEditor = (at: CellAt | null) => {
    const row = at === null ? undefined : rows[at.row]
    const field = at === null ? undefined : fields[at.column]
    if (!editable || row === undefined || field === undefined) return false
    setEditing({ row: rowId(row, identity), field: field.name })
    return true
  }

  const copyCell = (at: CellAt) => {
    const row = rows[at.row]
    const field = fields[at.column]
    if (row === undefined || field === undefined) return false
    copyText(displayCell(row[field.name] ?? null), field.name)
    return true
  }

  // ⌘/Ctrl+C over the grid takes the picked cell, one value and nothing around it. That is not
  // text the browser would have copied on its own, so the chord is only taken when a cell is
  // picked; the ticked rows have the selection bar's own Copy.
  const copyPicked = () => {
    const at = picked()
    return at !== null && copyCell(at)
  }

  return (
    <Table
      variant="secondary"
      className="studio-table min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto]"
      // Taken on the way down: React Aria reads Enter on a cell as a press and stops it there, so
      // a handler on the way back up never hears it. A key typed into a text box — the cell
      // editor, the new-row form — is that box's own, and Enter on a button presses the button;
      // the arrow keys walk into a cell's own buttons, and ⌘C from one still copies its cell.
      onKeyDownCapture={(event: React.KeyboardEvent) => {
        const target = event.target instanceof HTMLElement ? event.target : null
        if (target !== null && target.closest('input, select, textarea') !== null) return
        if (event.key === 'Enter') {
          if (
            editing !== null ||
            (target !== null && target.closest('button, [role="menuitem"]') !== null)
          ) {
            return
          }
          if (openEditor(picked())) {
            event.preventDefault()
            event.stopPropagation()
          }
          return
        }
        if (event.key !== 'c' || !(event.metaKey || event.ctrlKey)) return
        if (copyPicked()) event.preventDefault()
      }}
    >
      <Table.ScrollContainer className={`min-h-0 overflow-auto${loading ? ' opacity-60' : ''}`}>
        {!editable ? (
          <div className="border-b border-line bg-surface-2 px-6 py-2 text-code text-muted">
            This model has no @id or @unique field, so rows are read-only.
          </div>
        ) : null}
        {/* The rows are not React Aria's to select: with a `selectionMode` it makes a click
            anywhere on a row tick it, and a click here picks the value under the pointer. The
            ticks are the checkbox column's alone, and its checkboxes step out of the table's
            `selection` slot (`slot={null}`) since nothing is providing it. */}
        {/* HeroUI's Table defaults to `tab` from 3.2.6, where the arrow keys skip a cell's own
            buttons; `arrow` is React Aria's own, and what the key handling above relies on. */}
        <Table.Content
          aria-label={`${model.name} rows`}
          className="font-mono text-code"
          keyboardNavigationBehavior="arrow"
        >
          <Table.Header>
            {/* The checkbox and the row menu share one column, and it leads. A wide table scrolls
                sideways, and what a row can have done to it has to stay where it can be reached. */}
            {editable ? (
              <Table.Column className="w-[72px]">
                <Checkbox
                  slot={null}
                  aria-label="Select every row on this page"
                  isSelected={selected.size > 0 && selected.size === rows.length}
                  isIndeterminate={selected.size > 0 && selected.size < rows.length}
                  onChange={(isSelected) => {
                    onSelectedChange(
                      isSelected ? new Set(rows.map((row) => rowId(row, identity))) : new Set(),
                    )
                  }}
                >
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                  </Checkbox.Content>
                </Checkbox>
              </Table.Column>
            ) : null}
            {fields.map((field, index) => (
              <Table.Column key={field.name} id={field.name} isRowHeader={index === 0}>
                <span
                  className="inline-flex items-center gap-1.5"
                  title={field.documentation ?? undefined}
                >
                  <FieldIcon field={field} primaryKey={primaryKey} size={12} />
                  <span className="font-mono font-bold text-ink">{field.name}</span>
                  <span className="font-sans text-meta font-normal text-faint">
                    {fieldTypeLabel(field)}
                  </span>
                </span>
              </Table.Column>
            ))}
          </Table.Header>
          <Table.Body
            renderEmptyState={() => (
              <div className="flex flex-col items-center gap-3 px-6 py-12 font-sans text-muted">
                {search === '' ? (
                  <>
                    <p className="m-0">This table is empty.</p>
                    {editable ? (
                      <Button
                        variant="outline"
                        onPress={() => {
                          onAddingChange(true)
                        }}
                      >
                        Add the first row
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <>
                    <p className="m-0">
                      No row matches <span className="font-mono text-ink">{search}</span>.
                    </p>
                    <Button variant="outline" onPress={onClearSearch}>
                      Clear the search
                    </Button>
                  </>
                )}
              </div>
            )}
          >
            {[
              ...(adding
                ? [
                    <Table.Row
                      key={NEW_ROW}
                      id={NEW_ROW}
                      className="[&>.table__cell]:bg-accent-soft"
                    >
                      <Table.Cell>
                        <div className="flex gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            isIconOnly
                            className="text-ok"
                            aria-label="Save row"
                            isDisabled={saving}
                            onPress={submitNewRow}
                          >
                            <LuCheck size={14} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            isIconOnly
                            className="text-muted"
                            aria-label="Cancel"
                            onPress={cancelNewRow}
                          >
                            <LuX size={14} />
                          </Button>
                        </div>
                      </Table.Cell>
                      <NewRowCells
                        fields={fields}
                        schema={schema}
                        draft={draft}
                        onDraftChange={setDraft}
                        onSubmit={submitNewRow}
                      />
                    </Table.Row>,
                  ]
                : []),
              ...rows.map((row, rowIndex) => {
                const id = rowId(row, identity)
                const label = `${model.name} ${rowId(row, editable ? rowKey : identity)}`
                return (
                  <Table.Row
                    key={id}
                    id={id}
                    className={selected.has(id) ? '[&>.table__cell]:bg-accent-soft/50' : ''}
                  >
                    {[
                      ...(editable
                        ? [
                            <Table.Cell key="__row">
                              <div className="flex items-center gap-0.5">
                                <Checkbox
                                  slot={null}
                                  aria-label={`Select ${label}`}
                                  isSelected={selected.has(id)}
                                  onChange={(isSelected) => {
                                    onSelectedChange(
                                      isSelected
                                        ? new Set([...selected, id])
                                        : new Set([...selected].filter((key) => key !== id)),
                                    )
                                  }}
                                >
                                  <Checkbox.Content>
                                    <Checkbox.Control>
                                      <Checkbox.Indicator />
                                    </Checkbox.Control>
                                  </Checkbox.Content>
                                </Checkbox>
                                <RowMenu
                                  label={label}
                                  names={names}
                                  row={row}
                                  isDisabled={saving}
                                  onDelete={() => {
                                    onDeleteRequest([row])
                                  }}
                                />
                              </div>
                            </Table.Cell>,
                          ]
                        : []),
                      ...fields.map((field, columnIndex) => {
                        const at = { row: rowIndex, column: columnIndex }
                        const value = row[field.name] ?? null
                        const isEditing = editing?.row === id && editing.field === field.name
                        // Clicking a value picks it out and nothing more: the editor opens from
                        // the pencil (or Enter), never from the click that meant to read.
                        return (
                          <Table.Cell
                            key={field.name}
                            // React Aria otherwise hands the cell's focus to its first button — the
                            // copy button drawn on it — and Enter would then press that, not edit.
                            focusMode="cell"
                            textValue={displayCell(value)}
                            // The cell is named by its value alone, so the two buttons drawn on it
                            // do not become part of what a screen reader (or a test) calls it.
                            // React Aria's `Cell` drops an `aria-label` prop, so it goes on the DOM.
                            ref={(element: HTMLTableCellElement | null) => {
                              element?.setAttribute('aria-label', displayCell(value))
                            }}
                            className="max-w-[360px]"
                          >
                            {isEditing ? (
                              <CellEditor
                                field={field}
                                schema={schema}
                                initial={editableText(value)}
                                onCommit={(text) => {
                                  commitEdit(row, field, text)
                                }}
                                onCancel={() => {
                                  setEditing(null)
                                }}
                              />
                            ) : (
                              // The buttons have a slot of their own at the cell's end, kept
                              // whether or not they are shown: a value is never covered by them,
                              // and a column does not widen or a row grow when they appear.
                              <span className="flex items-center gap-1">
                                <span
                                  className={`min-w-0 flex-1 truncate ${value === null ? 'text-faint italic' : ''}`}
                                  title={value === null ? undefined : String(value)}
                                >
                                  <MarkedText text={displayCell(value)} query={search} />
                                </span>
                                <span className="cell-actions flex h-5 w-11 shrink-0 items-center justify-end gap-0.5">
                                  <CellButton
                                    label={`Copy ${field.name}`}
                                    onClick={() => {
                                      copyCell(at)
                                    }}
                                  >
                                    <LuCopy size={13} />
                                  </CellButton>
                                  {editable ? (
                                    <CellButton
                                      label={`Edit ${field.name}`}
                                      onClick={() => {
                                        openEditor(at)
                                      }}
                                    >
                                      <LuPencil size={13} />
                                    </CellButton>
                                  ) : null}
                                </span>
                              </span>
                            )}
                          </Table.Cell>
                        )
                      }),
                    ]}
                  </Table.Row>
                )
              }),
            ]}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
      <Table.Footer className="gap-3 border-t border-line bg-surface px-6 py-2 text-code text-muted">
        <Pagination size="sm" className="flex w-full items-center gap-3">
          <Pagination.Summary>
            {from.toLocaleString()}–{to.toLocaleString()} of {total.toLocaleString()}{' '}
            {total === 1 ? 'row' : 'rows'}
            {pages > 1 ? ` · page ${page.toLocaleString()} / ${pages.toLocaleString()}` : ''}
          </Pagination.Summary>
          <span className="hidden items-center gap-1.5 text-faint xl:flex">
            ·<Kbd>⌘/Ctrl</Kbd>
            <Kbd>C</Kbd>
            copies the picked cell
          </span>
          <Pagination.Content className="ml-auto">
            <Pagination.Item>
              <Pagination.Link
                isDisabled={skip === 0}
                aria-label="First page"
                onPress={() => {
                  onPage(0)
                }}
              >
                <LuChevronsLeft />
              </Pagination.Link>
            </Pagination.Item>
            <Pagination.Item>
              <Pagination.Previous
                isDisabled={skip === 0}
                onPress={() => {
                  onPage(Math.max(0, skip - PAGE_SIZE))
                }}
              >
                Previous
              </Pagination.Previous>
            </Pagination.Item>
            <Pagination.Item>
              <Pagination.Next
                isDisabled={to >= total}
                onPress={() => {
                  onPage(skip + PAGE_SIZE)
                }}
              >
                Next
              </Pagination.Next>
            </Pagination.Item>
            <Pagination.Item>
              <Pagination.Link
                isDisabled={to >= total}
                aria-label="Last page"
                onPress={() => {
                  onPage((pages - 1) * PAGE_SIZE)
                }}
              >
                <LuChevronsRight />
              </Pagination.Link>
            </Pagination.Item>
          </Pagination.Content>
        </Pagination>
      </Table.Footer>
    </Table>
  )
}
