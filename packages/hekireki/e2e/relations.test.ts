// The diagram of a schema with every relation shape, so the IE (crow's foot) notation is checked
// on all four cardinalities at once. The workspace fixture is deliberately small; this test swaps
// the schema in through the API and puts it back afterwards.
import { readFileSync } from 'node:fs'
import path from 'node:path'

import type { Page } from '@playwright/test'

import { expect, loadedFiles, present, resetSchema, test } from './studio.js'
import { FIXTURES_DIR } from './workspace.js'

test.afterEach(async ({ request }) => {
  await resetSchema(request)
})

/** The wires behind cards and the captions over them, read in the browser. */
function readHidden() {
  const boxOf = (element: Element) => {
    const rect = element.getBoundingClientRect()
    return { x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom }
  }
  const overlaps = (a: ReturnType<typeof boxOf>, b: ReturnType<typeof boxOf>) =>
    a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom
  const cards = [...document.querySelectorAll('.react-flow__node')].map((node) => ({
    id: node.getAttribute('data-id') ?? '',
    box: boxOf(node),
  }))
  // A card's own border is where its edges begin, so the last few pixels do not count.
  const inset = (box: ReturnType<typeof boxOf>) => ({
    x: box.x + 3,
    y: box.y + 3,
    right: box.right - 3,
    bottom: box.bottom - 3,
  })
  const wires = [...document.querySelectorAll('.react-flow__edge')].map((edge) => {
    const wire = edge.querySelector('.react-flow__edge-path')
    const geometry = wire as SVGPathElement | null
    const length = geometry?.getTotalLength() ?? 0
    const matrix = geometry?.getScreenCTM() ?? null
    const points = Array.from({ length: 201 }, (_, step) => {
      const at = geometry?.getPointAtLength((length * step) / 200) ?? { x: 0, y: 0 }
      return {
        x: at.x * (matrix?.a ?? 1) + (matrix?.e ?? 0),
        y: at.y * (matrix?.d ?? 1) + (matrix?.f ?? 0),
      }
    })
    return { id: edge.getAttribute('data-id') ?? '', points }
  })
  const inside = (point: { x: number; y: number }, box: ReturnType<typeof boxOf>) =>
    point.x > box.x && point.x < box.right && point.y > box.y && point.y < box.bottom
  return {
    wiresBehindCards: wires.flatMap((wire) =>
      cards
        .filter((card) => wire.points.some((point) => inside(point, inset(card.box))))
        .map((card) => `${wire.id} behind ${card.id}`),
    ),
    captionsOverCards: [
      ...document.querySelectorAll('.react-flow__edgelabel-renderer > div'),
    ].flatMap((label) =>
      cards
        .filter((card) => overlaps(boxOf(label), card.box))
        .map((card) => `${label.textContent} over ${card.id}`),
    ),
  }
}

/**
 * What the drawing hides from a reader, read back off the rendered page: the wires that run
 * behind a model, and the captions that sit on one. Both are empty in a diagram that can be
 * followed.
 */
async function hidden(page: Page) {
  return page.evaluate(readHidden)
}

/**
 * Each edge's id, the symbols at its two ends and how its wire is dashed, sorted by id, read in the
 * browser. A canvas names its markers under a prefix of its own (`erk-<id>-zero-one`), so a
 * symbol is read by what its marker's name ends in; an enum link has none.
 */
function edgeEnds(edges: Element[]) {
  const symbol = (marker: string) =>
    /-(?<symbol>zero-one|zero-many|one|many)['"]?\)$/u.exec(marker)?.groups?.['symbol'] ?? ''
  return edges
    .map((edge) => {
      const wire = edge.querySelector('.react-flow__edge-path')
      return [
        edge.getAttribute('data-id') ?? '',
        symbol(wire?.getAttribute('marker-start') ?? ''),
        symbol(wire?.getAttribute('marker-end') ?? ''),
        wire === null ? '' : (document.defaultView?.getComputedStyle(wire).strokeDasharray ?? ''),
      ]
    })
    .toSorted((a, b) => ((a[0] ?? '') < (b[0] ?? '') ? -1 : 1))
}

test('the diagram draws every cardinality in IE notation', async ({ page, request }) => {
  const files = await loadedFiles(request)
  const write = async (name: string, content: string) => {
    const file = present(
      files.find((loaded) => path.basename(loaded.path) === name),
      `${name} is not loaded`,
    )
    const response = await request.put('/api/schema/files', { data: { path: file.path, content } })
    expect(response.ok()).toBe(true)
  }
  // The one schema file holds every model, so the other is emptied first: between the two writes
  // the models would otherwise be declared twice.
  await write('post.prisma', '')
  await write('base.prisma', readFileSync(path.join(FIXTURES_DIR, 'relations.prisma'), 'utf8'))

  await page.goto('/')
  await expect(page.getByText('8 models · 8 relations · 1 enums')).toBeVisible()
  // Eight models, the Role enum, and one edge per relation plus one per enum-typed field.
  await expect(page.locator('.react-flow__node')).toHaveCount(9)
  await expect(page.locator('.react-flow__edge')).toHaveCount(10)

  // Both ends of every edge, as the browser resolved them: the parent end says whether the
  // foreign key may be null, and the child end whether the back relation is a list. The dashed
  // wires are the ones Prisma did not derive from a foreign key; an enum-typed field is linked to
  // the card that lists its values by a finer dotted one, with no symbol at either end.
  const ends = await page.locator('.react-flow__edge').evaluateAll(edgeEnds)
  expect(ends).toStrictEqual([
    ['Category.id->Category.parentId', 'zero-one', 'zero-many', 'none'],
    ['Membership.role->Role', '', '', '2px, 4px'],
    ['Post.id->Comment.postId', 'one', 'zero-many', 'none'],
    ['Post.tags->Tag.posts', 'zero-many', 'zero-many', '5px, 4px'],
    ['User.id->Comment.authorId', 'zero-one', 'zero-many', 'none'],
    ['User.id->Membership.userId', 'one', 'many', '5px, 4px'],
    ['User.id->Post.authorId', 'one', 'zero-many', 'none'],
    ['User.id->Profile.userId', 'one', 'zero-one', 'none'],
    ['User.id->Settings.userId', 'zero-one', 'zero-one', 'none'],
    ['User.role->Role', '', '', '2px, 4px'],
  ])

  // Every relation says what it is, in the label layer that is lifted over the models, so a
  // caption can no longer end up behind a card.
  const captions = page.locator('.react-flow__edgelabel-renderer > div')
  await expect(captions).toHaveCount(8)
  await expect(captions.first()).toBeVisible()

  // The enum is a card of its own.
  const role = page.locator('.react-flow__node-enum')
  await expect(role).toHaveCount(1)
  await expect(role.getByText('VIEWER')).toBeVisible()

  // The wires are curves until someone asks for the other kind: a curve runs from field to field
  // and is routed round nothing.
  await expect(page).toHaveScreenshot('relations.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.02,
  })

  // Along the grid every relation has to be followable. A wire that runs behind a card and a chip
  // that sits across one both break that, and the screenshot alone would not say so. The choice
  // is kept, so it is put back for the tests that follow.
  await page.getByRole('button', { name: 'Straight wires' }).click()
  await expect(page.getByRole('button', { name: 'Curved wires' })).toBeVisible()
  await expect
    .poll(() => hidden(page))
    .toStrictEqual({ wiresBehindCards: [], captionsOverCards: [] })
  await expect(page).toHaveScreenshot('relations-orthogonal.png', {
    animations: 'disabled',
    maxDiffPixelRatio: 0.02,
  })
  await page.getByRole('button', { name: 'Curved wires' }).click()
  await expect(page.getByRole('button', { name: 'Straight wires' })).toBeVisible()
})
