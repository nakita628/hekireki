// The Data tab and the SQL page against the SQLite workspace database.
import type { Locator, Page } from '@playwright/test'

import {
  expect,
  expectNoHorizontalOverflow,
  expectTexts,
  fieldHeaders,
  present,
  test,
} from './studio.js'
import { runSql } from './workspace.js'

/**
 * A row's tick box as it is drawn: the label, which is what React Aria listens to. The input is
 * clipped away under it and cannot be clicked without `force`, which also skips waiting for the row
 * to hold still and be the thing under the pointer. Playwright reads a label's state off its input.
 */
function tickBox(row: Locator) {
  return row.locator('label', { has: row.page().getByRole('checkbox') })
}

test('the grid shows the rows and the pager counts them', async ({ page }) => {
  await page.goto('/models/User?tab=data')
  const grid = page.getByRole('grid')
  await expectTexts(grid, ['id', 'email', 'name', 'role'])
  await expect(grid.getByRole('row')).toHaveCount(4)
  await expectTexts(grid, ['ada@example.com', 'bob@example.com', 'cy@example.com'])
  await expect(page.getByText('1–3 of 3 rows')).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

/** The box over the grid that searches the whole table. */
function tableSearch(page: Page) {
  return page.getByRole('searchbox', { name: 'Search the table' })
}

/** Adds a row through the form: the email is the one column that must be typed in. */
async function addUser(page: Page, email: string) {
  await page.getByRole('button', { name: 'Add row' }).click()
  const form = page.getByRole('dialog', { name: 'Add a row to User' })
  await form.getByRole('textbox', { name: /^email/u }).fill(email)
  await form.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(form).toBeHidden()
}

/** Deletes the ticked rows: the button that counts them, then the dialog that names them. */
async function deleteTicked(page: Page, count: number) {
  await page.getByRole('button', { name: `Delete ${count}`, exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('alertdialog')).toBeHidden()
}

/**
 * Opens the editor of a row's `name` cell with the pencil on it. The cell is found by what it
 * shows: once it has the focus its pencil is part of its name.
 */
async function editName(row: Locator, shown: string) {
  await row
    .getByRole('gridcell')
    .filter({ hasText: new RegExp(`^${shown}$`, 'u') })
    .hover()
  await row.getByRole('button', { name: 'Edit name' }).click()
}

test('searches, edits a cell, adds and deletes a row', async ({ page }) => {
  await page.goto('/models/User?tab=data')
  const grid = page.getByRole('grid')
  const bob = grid.getByRole('row').filter({ hasText: 'bob@example.com' })
  const editor = grid.getByRole('textbox', { name: 'name' })
  await tableSearch(page).fill('bob')
  await expect(grid.getByRole('row')).toHaveCount(2)
  await expect(grid).toContainText('bob@example.com')
  // What put the row on screen is marked in it, whichever column it was found in.
  await expect(grid.locator('mark')).toHaveText(['bob', 'Bob'])

  // Clicking a value picks it, and picks it only: no editor opens on a click that meant to read.
  await grid.getByRole('gridcell', { name: 'Bob', exact: true }).click()
  await expect(editor).toHaveCount(0)
  // Editing a cell: the pencil on it, type, Enter.
  await editName(bob, 'Bob')
  await expect(editor).toHaveValue('Bob')
  await editor.fill('Robert')
  await editor.press('Enter')
  await expect(grid).toContainText('Robert')
  await tableSearch(page).fill('')
  await expect(grid.getByRole('row')).toHaveCount(4)

  // Adding a row: the form takes the required columns and saves.
  await addUser(page, 'dee@example.com')
  await expect(page.getByText('1–4 of 4 rows')).toBeVisible()
  await expect(grid).toContainText('dee@example.com')

  // Deleting it again: ticked, then the dialog that names the row.
  await tickBox(grid.getByRole('row').filter({ hasText: 'dee@example.com' })).check()
  await deleteTicked(page, 1)
  await expect(page.getByText('1–3 of 3 rows')).toBeVisible()
  await expect(grid).not.toContainText('dee@example.com')

  // Put Bob's name back for the other tests.
  await editName(grid.getByRole('row').filter({ hasText: 'bob@example.com' }), 'Robert')
  await editor.fill('Bob')
  await editor.press('Enter')
  await expect(grid).toContainText('Bob')
})

test('ticking rows deletes them together', async ({ page }) => {
  const emails = ['eve@example.com', 'fay@example.com']
  try {
    await page.goto('/models/User?tab=data')
    const grid = page.getByRole('grid')
    for (const email of emails) {
      await addUser(page, email)
      await expect(grid).toContainText(email)
    }
    await expect(page.getByText('1–5 of 5 rows')).toBeVisible()

    for (const email of emails) {
      await tickBox(grid.getByRole('row').filter({ hasText: email })).check()
    }
    await deleteTicked(page, 2)
    await expect(page.getByText('1–3 of 3 rows')).toBeVisible()
    await expect(page.getByRole('button', { name: /^Delete \d/u })).toBeHidden()
  } finally {
    // A run that stops half way would leave the two rows behind, and a retry would then fail on
    // the unique email instead of on what went wrong.
    runSql(`DELETE FROM "User" WHERE "email" IN ('${emails.join("', '")}');`)
  }
})

test('folds columns away, and still asks for every column of a new row', async ({ page }) => {
  await page.goto('/models/User?tab=data')
  const grid = page.getByRole('grid')
  await expect(fieldHeaders(grid)).toHaveCount(4)

  await page.getByRole('button', { name: 'Columns' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'name' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'role' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(fieldHeaders(grid)).toHaveCount(2)
  await expect(grid).toContainText('bob@example.com')
  await expect(grid).not.toContainText('Bob')

  // A row is still written whole, so the form has the columns that are folded away.
  await page.getByRole('button', { name: 'Add row' }).click()
  const form = page.getByRole('dialog', { name: 'Add a row to User' })
  await expect(form.getByRole('textbox', { name: /^name/u })).toBeVisible()
  await expect(form.getByRole('combobox', { name: /^role/u })).toBeVisible()
  await form.getByRole('button', { name: 'Cancel' }).click()
  await expect(fieldHeaders(grid)).toHaveCount(2)
})

test('a double click opens an edit, and Escape throws it away', async ({ page }) => {
  await page.goto('/models/User?tab=data')
  const grid = page.getByRole('grid')
  const bob = grid.getByRole('row').filter({ hasText: 'bob@example.com' })
  const editor = grid.getByRole('textbox', { name: 'name' })

  await bob.getByRole('gridcell', { name: 'Bob', exact: true }).dblclick()
  await expect(editor).toHaveValue('Bob')

  // What was typed and then abandoned never reaches the database.
  await editor.fill('Nope')
  await editor.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(bob).toContainText('Bob')
  await expect(bob).not.toContainText('Nope')
  await page.reload()
  await expect(grid.getByRole('row').filter({ hasText: 'bob@example.com' })).toContainText('Bob')
  await expect(grid).not.toContainText('Nope')
})

/** A row's cell by what it shows: once it has the focus its buttons are part of its name. */
function cellShowing(row: Locator, shown: string) {
  return row.getByRole('gridcell').filter({ hasText: new RegExp(`^${shown}$`, 'u') })
}

test('copies one cell, and the page as it is on screen', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText())
  await page.goto('/models/User?tab=data')
  const grid = page.getByRole('grid')
  const bob = grid.getByRole('row').filter({ hasText: 'bob@example.com' })

  // ⌘C on the picked cell takes that one value, and so does the cell's own copy button.
  await cellShowing(bob, 'bob@example.com').click()
  await page.keyboard.press('ControlOrMeta+c')
  await expect.poll(clipboard).toBe('bob@example.com')
  await cellShowing(bob, 'Bob').hover()
  await bob.getByRole('button', { name: 'Copy name' }).click()
  await expect.poll(clipboard).toBe('Bob')

  // What the picker leaves on screen is what a copy of the page takes.
  await page.getByRole('button', { name: 'Columns' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'name' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'role' }).click()
  await page.keyboard.press('Escape')
  await expect(fieldHeaders(grid)).toHaveCount(2)
  await page.getByRole('button', { name: 'Copy', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Copy rows', exact: true }).click()
  await expect
    .poll(async () => {
      const copied = await clipboard()
      return copied.split('\n')[0]
    })
    .toBe('id\temail')

  // A download is named after the model.
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Copy', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Download CSV' }).click()
  const download = await downloading
  expect(download.suggestedFilename()).toBe('User.csv')
})

test('the keyboard opens an edit and goes to the search', async ({ page }) => {
  await page.goto('/models/User?tab=data')
  const grid = page.getByRole('grid')
  const bob = grid.getByRole('row').filter({ hasText: 'bob@example.com' })
  const editor = grid.getByRole('textbox', { name: 'name' })

  // Enter on the picked cell is the keyboard's pencil.
  await cellShowing(bob, 'Bob').click()
  await page.keyboard.press('Enter')
  await expect(editor).toHaveValue('Bob')
  await editor.press('Escape')
  await expect(editor).toHaveCount(0)

  // `/` from a cell moves to the search of the table.
  await cellShowing(bob, 'Bob').click()
  await page.keyboard.press('/')
  await expect(tableSearch(page)).toBeFocused()
  await expect(tableSearch(page)).toHaveValue('')
})

test('folded-away columns stay folded across a reload', async ({ page }) => {
  await page.goto('/models/User?tab=data')
  const grid = page.getByRole('grid')
  await expect(fieldHeaders(grid)).toHaveCount(4)

  await page.getByRole('button', { name: 'Columns' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'name' }).click()
  await page.keyboard.press('Escape')
  await expect(fieldHeaders(grid)).toHaveCount(3)
  await expect(grid).not.toContainText('Bob')

  await page.reload()
  await expect(fieldHeaders(grid)).toHaveCount(3)
  await expect(grid).toContainText('bob@example.com')
  await expect(grid).not.toContainText('Bob')

  // Showing it again is remembered the same way.
  await page.getByRole('button', { name: 'Columns' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'name' }).click()
  await page.keyboard.press('Escape')
  await page.reload()
  await expect(fieldHeaders(grid)).toHaveCount(4)
  await expect(grid).toContainText('Bob')
})

test('a click elsewhere saves the edit in progress', async ({ page }) => {
  await page.goto('/models/User?tab=data')
  const grid = page.getByRole('grid')
  const bob = grid.getByRole('row').filter({ hasText: 'bob@example.com' })
  const editor = grid.getByRole('textbox', { name: 'name' })

  await editName(bob, 'Bob')
  await editor.fill('Rob')
  await grid.getByRole('gridcell', { name: 'ada@example.com' }).click()
  await expect(editor).toHaveCount(0)
  await expect(bob).toContainText('Rob')
  await page.reload()
  await expect(grid.getByRole('row').filter({ hasText: 'bob@example.com' })).toContainText('Rob')

  // Put Bob's name back for the other tests.
  await editName(grid.getByRole('row').filter({ hasText: 'bob@example.com' }), 'Rob')
  await editor.fill('Bob')
  await editor.press('Enter')
  await expect(grid).toContainText('Bob')
})

test('pages through a table larger than one page', async ({ page }) => {
  // A hundred and twenty more users, seeded behind Studio's back and taken away again after.
  const values = Array.from({ length: 120 }, (_, i) => {
    const n = String(i + 1).padStart(3, '0')
    return `('u${n}@paging.test', 'User ${n}', 'VIEWER')`
  })
  runSql(`INSERT INTO "User" ("email", "name", "role") VALUES ${values.join(', ')};`)
  try {
    await page.goto('/models/User?tab=data')
    const grid = page.getByRole('grid')
    const pager = page.getByRole('navigation', { name: 'pagination' })
    await expect(pager).toContainText('1–100 of 123 rows')
    await expect(grid.getByRole('row')).toHaveCount(101)
    await expect(grid).toContainText('ada@example.com')

    await pager.getByRole('button', { name: 'Next' }).click()
    await expect(pager).toContainText('101–123 of 123 rows')
    await expect(grid.getByRole('row')).toHaveCount(24)
    await expect(grid).toContainText('u120@paging.test')
    await expect(grid).not.toContainText('ada@example.com')

    await pager.getByRole('button', { name: 'First page' }).click()
    await expect(pager).toContainText('1–100 of 123 rows')
    await pager.getByRole('button', { name: 'Last page' }).click()
    await expect(pager).toContainText('101–123 of 123 rows')
    await pager.getByRole('button', { name: 'Previous' }).click()
    await expect(pager).toContainText('1–100 of 123 rows')

    // A search starts over from the first page.
    await pager.getByRole('button', { name: 'Next' }).click()
    await tableSearch(page).fill('paging')
    await expect(pager).toContainText('1–100 of 120 rows')
  } finally {
    runSql(`DELETE FROM "User" WHERE "email" LIKE '%@paging.test';`)
  }
})

test('picks an enum value and clears an optional one back to NULL', async ({ page }) => {
  await page.goto('/models/User?tab=data')
  const grid = page.getByRole('grid')
  const bob = grid.getByRole('row').filter({ hasText: 'bob@example.com' })
  const cy = grid.getByRole('row').filter({ hasText: 'cy@example.com' })
  const select = grid.getByRole('combobox', { name: 'role' })
  const input = grid.getByRole('textbox', { name: 'name' })

  // An enum is edited from a list of its values, not typed.
  await bob.getByRole('gridcell', { name: 'VIEWER', exact: true }).hover()
  await bob.getByRole('button', { name: 'Edit role' }).click()
  await expect(select).toHaveValue('VIEWER')
  await select.selectOption('ADMIN')
  await select.press('Enter')
  await expect(select).toHaveCount(0)
  await expect(bob).toContainText('ADMIN')

  // An optional column takes a value, and an emptied editor puts NULL back.
  await expect(cy.getByRole('gridcell', { name: 'NULL' })).toBeVisible()
  await editName(cy, 'NULL')
  await expect(input).toHaveValue('')
  await input.fill('Cy')
  await input.press('Enter')
  await expect(cy).toContainText('Cy')
  await editName(cy, 'Cy')
  await input.fill('')
  await input.press('Enter')
  await expect(cy.getByRole('gridcell', { name: 'NULL' })).toBeVisible()

  // Put Bob's role back for the other tests.
  await bob
    .getByRole('gridcell')
    .filter({ hasText: /^ADMIN$/u })
    .hover()
  await bob.getByRole('button', { name: 'Edit role' }).click()
  await select.selectOption('VIEWER')
  await select.press('Enter')
  await expect(bob).toContainText('VIEWER')
})

// The SQL editor is CodeMirror: `fill` on its content replaces the whole buffer.
/** Where the first `User` in the editor is drawn, read in the browser. */
function centreOfUser(content: Element) {
  // 4 is NodeFilter.SHOW_TEXT, a global the browser has and the lint environment does not.
  const walker = document.createTreeWalker(content, 4)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const at = node.textContent?.indexOf('User') ?? -1
    if (at < 0) continue
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + 4)
    const rect = range.getBoundingClientRect()
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
  }
  return null
}

function sqlEditor(page: Page) {
  return page.locator('.cm-content')
}

test('the SQL page runs a query and tabulates the result', async ({ page }) => {
  await page.goto('/sql')
  await expect(page.getByRole('heading', { level: 1, name: 'SQL' })).toBeVisible()
  await expect(page.getByText(/sqlite ·/u).first()).toBeVisible()
  const sql = sqlEditor(page)
  await sql.fill('SELECT title, published FROM "Post" ORDER BY id')
  await page.getByRole('button', { name: 'Run' }).click()
  const result = page.getByRole('grid')
  await expect(result.getByRole('columnheader')).toHaveText(['title', 'published'])
  await expect(result.getByRole('row')).toHaveCount(4)
  await expectTexts(result, ['Hello', 'Draft', 'Notes'])

  // The result is already in the browser, so ordering and narrowing it asks nothing of the server.
  await result.getByRole('columnheader', { name: 'title' }).click()
  await expect(result.getByRole('rowheader')).toHaveText(['Draft', 'Hello', 'Notes'])
  const filter = page.getByRole('searchbox', { name: 'Filter the rows' })
  await filter.fill('draft')
  await expect(result.getByRole('rowheader')).toHaveText(['Draft'])
  await expect(page.getByText('1 of 3', { exact: true })).toBeVisible()
  await filter.fill('')

  await sql.fill('SELECT count(*) AS n FROM "User"')
  await sql.press('Control+Enter')
  await expect(result.getByRole('columnheader')).toHaveText(['n'])
  await expect(result).toContainText('3')
  await expectNoHorizontalOverflow(page)
})

test('the SQL page draws the statement, lights up the models it touches and types it', async ({
  page,
}) => {
  await page.goto('/sql')
  await sqlEditor(page).fill(
    'SELECT u.email, p.title FROM "User" u LEFT JOIN "Post" p ON p."authorId" = u.id WHERE u.role = ?',
  )

  // Flow: one node per table, the join, the filter and the projection.
  const flow = page.locator('.react-flow').first()
  await expect(flow.getByText(/User.* AS u/u)).toBeVisible()
  await expect(flow.getByText('LEFT JOIN')).toBeVisible()
  await expect(flow.getByText('WHERE', { exact: true })).toBeVisible()
  await expect(page.getByText('select · 5 nodes')).toBeVisible()

  // The schema beside it says which tables the statement reads, and marks the columns.
  await expect(page.getByText('2 tables touched · the columns read are marked')).toBeVisible()
  const schema = page.locator('.react-flow').nth(1)
  await expect(schema.getByTitle('Read by the statement')).toHaveCount(5)

  // The placeholder is typed from the column it is compared with.
  const parameter = page.getByLabel('Parameter ?')
  await expect(parameter).toContainText('string')
  await expect(parameter).toContainText('u.role = ?')

  // Type: the LEFT JOIN makes the post title nullable.
  await page.getByRole('tab', { name: 'Type' }).click()
  await expect(page.locator('pre')).toContainText('title: string | null')
  await expect(page.locator('pre')).toContainText('type Params = [string]')

  // Columns: lineage back to the base tables, each one a way to its model page.
  await page.getByRole('tab', { name: 'Columns' }).click()
  await expect(page.getByRole('button', { name: 'User.email' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Post.title' })).toBeVisible()

  // Run with the parameter filled in.
  await parameter.getByRole('textbox').fill('ADMIN')
  await page.getByRole('button', { name: 'Run' }).click()
  await expect(page.getByText('2 rows · ')).toBeVisible()
  await expect(page.getByRole('grid')).toContainText('ada@example.com')

  // Plan: what SQLite chose to answer it.
  await page.getByRole('tab', { name: 'Plan' }).click()
  await page.getByRole('button', { name: 'Explain' }).click()
  await expect(page.getByText(/SCAN u|SEARCH u/u).first()).toBeVisible()
  await expect(page.getByText(/sqlite · \d+ steps?/u)).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('the SQL page points at a mistake', async ({ page }) => {
  await page.goto('/sql')
  await sqlEditor(page).fill('SELECT nmae FROM "User"')
  await expect(page.getByRole('button', { name: 'Unknown column "nmae"' })).toBeVisible()
  await expect(page.getByText('1 table touched · the columns read are marked')).toBeVisible()
})

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox()
  if (box === null) throw new Error('the element is not on screen')
  return box
}

test('the SQL page is shared out by its handles, and a click anywhere in the editor starts typing', async ({
  page,
}) => {
  await page.goto('/sql')
  const editor = page.locator('.cm-editor')
  const before = await boxOf(editor)

  // Dragging the handle under the editor gives it more of the column, and the share is kept.
  const handle = page.getByRole('button', { name: 'Resize the editor' })
  const grip = await boxOf(handle)
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 150, { steps: 5 })
  await page.mouse.up()
  const taller = await boxOf(editor)
  expect(taller.height).toBeGreaterThan(before.height + 100)
  await page.reload()
  const reloaded = await boxOf(editor)
  expect(reloaded.height).toBeGreaterThan(before.height + 100)

  // The editor is a few lines in a tall pane: a click on the empty space under them still
  // puts the cursor in the text.
  await page.getByRole('heading', { level: 1, name: 'SQL' }).click()
  await expect(page.locator('.cm-content')).not.toBeFocused()
  const area = await boxOf(editor)
  await page.mouse.click(area.x + area.width / 2, area.y + area.height - 20)
  await page.keyboard.type('SELECT 1')
  await expect(page.locator('.cm-content')).toHaveText('SELECT 1')

  // A double click on the handle puts the share back.
  await handle.dblclick()
  const reset = await boxOf(editor)
  expect(reset.height).toBeLessThan(taller.height - 100)
})

test('the SQL page keeps a wide result inside its pane when the pane is narrowed, scrolling it instead', async ({
  page,
}) => {
  await page.goto('/sql')
  await sqlEditor(page).fill('SELECT * FROM "User" u JOIN "Post" p ON p."authorId" = u.id')
  await page.getByRole('button', { name: 'Run' }).click()
  await expect(page.getByRole('grid')).toContainText('ada@example.com')

  // Narrowed after the result is drawn: the pane shrinks around the table, which scrolls.
  const handle = page.getByRole('button', { name: 'Resize the schema' })
  await handle.press('Home')
  const split = await boxOf(handle)
  const filter = await boxOf(page.getByRole('searchbox', { name: 'Filter the rows' }))
  expect(filter.x + filter.width).toBeLessThanOrEqual(split.x)
  await expect(page.getByText('ada@example.com').first()).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('a column of the SQL page opens the model it comes from', async ({ page }) => {
  await page.goto('/sql')
  await sqlEditor(page).fill('SELECT p.title FROM "Post" p')
  await page.getByRole('tab', { name: 'Columns' }).click()
  await page.getByRole('button', { name: 'Post.title' }).click()
  await expect(page).toHaveURL(/\/models\/Post$/u)
  await expect(page.getByRole('heading', { level: 1, name: 'Post' })).toBeVisible()
})

test('the SQL editor completes columns with their types after an alias, and explains a name on hover', async ({
  page,
}) => {
  await page.goto('/sql')
  const editor = sqlEditor(page)
  await editor.fill('SELECT * FROM "User" u WHERE u.')
  await page.keyboard.press('End')
  await page.keyboard.type('r')
  // After a dot only the columns of that table are offered, each with its Prisma type; Tab takes one.
  const popup = page.locator('.cm-tooltip-autocomplete')
  await expect(popup.locator('li[aria-selected]')).toContainText('role')
  await expect(popup).toContainText('Role')
  await expect(popup).not.toContainText('READ')
  // A key that lands within CodeMirror's interaction delay (75 ms) of the popup opening is taken
  // as typing, not as an answer to it; a person is slower than the runner.
  // oxlint-disable-next-line no-restricted-properties -- the delay shows in nothing the page can be asked for
  await page.waitForTimeout(150)
  await page.keyboard.press('Tab')
  await expect(editor).toHaveText('SELECT * FROM "User" u WHERE u.role')

  // Resting the pointer on a table names its model and lists its columns.
  const word = present(await editor.evaluate(centreOfUser), 'the table name is not in the editor')
  // The hover watches the pointer travel, so it moves onto the word rather than appearing on it.
  await page.mouse.move(word.x - 40, word.y)
  await page.mouse.move(word.x, word.y, { steps: 6 })
  const hover = page.locator('.cm-tooltip-hover')
  await expect(hover).toContainText('model User')
  await expect(hover).toContainText('email  String')
})
