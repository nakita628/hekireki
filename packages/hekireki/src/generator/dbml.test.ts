import type { DMMF } from '@prisma/generator-helper'
import { describe, expect, it } from 'vite-plus/test'

import { dbmlContent, erDiagramPng, erDiagramSvg } from './dbml.js'

function makeField(overrides: Partial<DMMF.Field> & { name: string; type: string }): DMMF.Field {
  return {
    kind: 'scalar',
    isList: false,
    isRequired: true,
    isUnique: false,
    isId: false,
    isReadOnly: false,
    isGenerated: false,
    isUpdatedAt: false,
    hasDefaultValue: false,
    ...overrides,
  }
}

function makeModel(overrides: Partial<DMMF.Model> & { name: string }): DMMF.Model {
  return {
    dbName: null,
    fields: [],
    uniqueFields: [],
    uniqueIndexes: [],
    primaryKey: null,
    isGenerated: false,
    schema: null,
    ...overrides,
  }
}

const datamodel: DMMF.Datamodel = {
  types: [],
  enums: [],
  indexes: [],
  models: [
    makeModel({
      name: 'User',
      dbName: 'users',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({
          name: 'posts',
          type: 'Post',
          kind: 'object',
          isList: true,
          relationName: 'PostToUser',
        }),
      ],
    }),
    makeModel({
      name: 'Post',
      fields: [
        makeField({ name: 'id', type: 'Int', isId: true }),
        makeField({ name: 'authorId', type: 'Int', isReadOnly: true }),
        makeField({
          name: 'author',
          type: 'User',
          kind: 'object',
          relationName: 'PostToUser',
          relationFromFields: ['authorId'],
          relationToFields: ['id'],
          relationOnDelete: 'Cascade',
        }),
      ],
    }),
  ],
}

describe('dbmlContent', () => {
  it('writes the tables under their database names', () => {
    expect(dbmlContent(datamodel)).toBe(`Table users {
  id Int [pk]
}

Table Post {
  id Int [pk]
  authorId Int [not null]
}

Ref Post_authorId_fk: Post.authorId > users.id [delete: cascade]`)
  })
})

describe('erDiagramSvg', () => {
  // The wire is a curve from field to field unless the drawing is asked for another.
  it('draws both models, the foreign key edge as a curve and its delete rule', () => {
    expect(erDiagramSvg(datamodel))
      .toBe(`<svg xmlns="http://www.w3.org/2000/svg" width="1160" height="180" viewBox="0 0 1160 180">
<defs>
<pattern id="dots" x="-0.7" y="-0.7" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="0.7" cy="0.7" r="0.7" fill="#d4d4dc"/></pattern>
<filter id="node-shadow" x="-5%" y="-5%" width="110%" height="115%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000000" flood-opacity="0.08"/></filter>
</defs>
<rect x="0" y="0" width="1160" height="180" fill="#f7f8fb"/>
<rect x="0" y="0" width="1160" height="180" fill="url(#dots)"/>
<g class="relation-edge"><path d="M380 115L400 115C580 115 580 117 760 117L780 117" fill="none" stroke="#9095ab" stroke-width="1.4"/><g transform="translate(380 115) scale(-1 1)" fill="none" stroke="#9095ab" stroke-width="1.4"><path d="M-6 -6 L-6 6"/><path d="M-15 -6 L-15 6"/></g><g transform="translate(780 117)" fill="none" stroke="#9095ab" stroke-width="1.4"><path d="M0 -8 L-12 0 L0 8 M-12 0 L0 0"/><circle cx="-16" cy="0" r="3.2" fill="#ffffff"/></g></g>
<g class="model-node"><clipPath id="node-clip-0"><rect x="40" y="60" width="340" height="74" rx="8"/></clipPath><rect x="40" y="60" width="340" height="74" rx="8" fill="#ffffff" stroke="#cfd3e0" filter="url(#node-shadow)"/><rect x="40" y="60" width="340" height="36" fill="#1f2233" clip-path="url(#node-clip-0)"/><text x="50" y="82.68" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="13" font-weight="700" fill="#f4f5fa">User<tspan dx="8" font-size="11" font-weight="400" opacity="0.6">users</tspan></text><g transform="translate(50 109.5) scale(0.46)" fill="none" stroke="#b45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></g><text x="67" y="119.32" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="12" fill="#16181f">id</text><text x="370" y="118.96" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="11" text-anchor="end" fill="#6b7084">Int</text></g>
<g class="model-node"><clipPath id="node-clip-1"><rect x="780" y="40" width="340" height="96" rx="8"/></clipPath><rect x="780" y="40" width="340" height="96" rx="8" fill="#ffffff" stroke="#cfd3e0" filter="url(#node-shadow)"/><rect x="780" y="40" width="340" height="36" fill="#1f2233" clip-path="url(#node-clip-1)"/><text x="790" y="62.68" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="13" font-weight="700" fill="#f4f5fa">Post</text><g transform="translate(790 89.5) scale(0.46)" fill="none" stroke="#b45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></g><text x="807" y="99.32" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="12" fill="#16181f">id</text><text x="1110" y="98.96" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="11" text-anchor="end" fill="#6b7084">Int</text><g transform="translate(790 111.5) scale(0.46)" fill="none" stroke="#4f46e5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></g><text x="807" y="121.32" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="12" fill="#16181f">authorId</text><text x="1110" y="120.96" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="11" text-anchor="end" fill="#6b7084">Int</text></g>
<g class="relation-label"><rect x="526.55" y="102" width="106.9" height="28" rx="3" fill="#ffffff" stroke="#cfd3e0" stroke-width="0.8"/><text x="580" y="113.42" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="9.5" text-anchor="middle" fill="#6b7084">one to many</text><text x="580" y="125.42" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="9.5" text-anchor="middle" fill="#9a9fb3">on delete cascade</text></g>
</svg>`)
  })

  it('runs the edge along the grid when the wires are orthogonal', () => {
    expect(erDiagramSvg(datamodel, { wireStyle: 'orthogonal' }))
      .toBe(`<svg xmlns="http://www.w3.org/2000/svg" width="1160" height="180" viewBox="0 0 1160 180">
<defs>
<pattern id="dots" x="-0.7" y="-0.7" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="0.7" cy="0.7" r="0.7" fill="#d4d4dc"/></pattern>
<filter id="node-shadow" x="-5%" y="-5%" width="110%" height="115%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000000" flood-opacity="0.08"/></filter>
</defs>
<rect x="0" y="0" width="1160" height="180" fill="#f7f8fb"/>
<rect x="0" y="0" width="1160" height="180" fill="url(#dots)"/>
<g class="relation-edge"><path d="M380 115L400 115L 419,115Q 420,115 420,116L 420,116Q 420,117 421,117L760 117L780 117" fill="none" stroke="#9095ab" stroke-width="1.4"/><g transform="translate(380 115) scale(-1 1)" fill="none" stroke="#9095ab" stroke-width="1.4"><path d="M-6 -6 L-6 6"/><path d="M-15 -6 L-15 6"/></g><g transform="translate(780 117)" fill="none" stroke="#9095ab" stroke-width="1.4"><path d="M0 -8 L-12 0 L0 8 M-12 0 L0 0"/><circle cx="-16" cy="0" r="3.2" fill="#ffffff"/></g></g>
<g class="model-node"><clipPath id="node-clip-0"><rect x="40" y="60" width="340" height="74" rx="8"/></clipPath><rect x="40" y="60" width="340" height="74" rx="8" fill="#ffffff" stroke="#cfd3e0" filter="url(#node-shadow)"/><rect x="40" y="60" width="340" height="36" fill="#1f2233" clip-path="url(#node-clip-0)"/><text x="50" y="82.68" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="13" font-weight="700" fill="#f4f5fa">User<tspan dx="8" font-size="11" font-weight="400" opacity="0.6">users</tspan></text><g transform="translate(50 109.5) scale(0.46)" fill="none" stroke="#b45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></g><text x="67" y="119.32" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="12" fill="#16181f">id</text><text x="370" y="118.96" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="11" text-anchor="end" fill="#6b7084">Int</text></g>
<g class="model-node"><clipPath id="node-clip-1"><rect x="780" y="40" width="340" height="96" rx="8"/></clipPath><rect x="780" y="40" width="340" height="96" rx="8" fill="#ffffff" stroke="#cfd3e0" filter="url(#node-shadow)"/><rect x="780" y="40" width="340" height="36" fill="#1f2233" clip-path="url(#node-clip-1)"/><text x="790" y="62.68" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="13" font-weight="700" fill="#f4f5fa">Post</text><g transform="translate(790 89.5) scale(0.46)" fill="none" stroke="#b45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></g><text x="807" y="99.32" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="12" fill="#16181f">id</text><text x="1110" y="98.96" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="11" text-anchor="end" fill="#6b7084">Int</text><g transform="translate(790 111.5) scale(0.46)" fill="none" stroke="#4f46e5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></g><text x="807" y="121.32" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="12" fill="#16181f">authorId</text><text x="1110" y="120.96" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="11" text-anchor="end" fill="#6b7084">Int</text></g>
<g class="relation-label"><rect x="647.1" y="103" width="106.9" height="28" rx="3" fill="#ffffff" stroke="#cfd3e0" stroke-width="0.8"/><text x="700.55" y="114.42" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="9.5" text-anchor="middle" fill="#6b7084">one to many</text><text x="700.55" y="126.42" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="9.5" text-anchor="middle" fill="#9a9fb3">on delete cascade</text></g>
</svg>`)
  })

  it('switches palettes with the theme', () => {
    const single: DMMF.Datamodel = {
      types: [],
      enums: [],
      indexes: [],
      models: [
        makeModel({ name: 'User', fields: [makeField({ name: 'id', type: 'Int', isId: true })] }),
      ],
    }
    expect(erDiagramSvg(single, { theme: 'light' }))
      .toBe(`<svg xmlns="http://www.w3.org/2000/svg" width="420" height="160" viewBox="0 0 420 160">
<defs>
<pattern id="dots" x="-0.7" y="-0.7" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="0.7" cy="0.7" r="0.7" fill="#d4d4dc"/></pattern>
<filter id="node-shadow" x="-5%" y="-5%" width="110%" height="115%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000000" flood-opacity="0.08"/></filter>
</defs>
<rect x="0" y="0" width="420" height="160" fill="#f7f8fb"/>
<rect x="0" y="0" width="420" height="160" fill="url(#dots)"/>
<g class="model-node"><clipPath id="node-clip-0"><rect x="40" y="40" width="340" height="74" rx="8"/></clipPath><rect x="40" y="40" width="340" height="74" rx="8" fill="#ffffff" stroke="#cfd3e0" filter="url(#node-shadow)"/><rect x="40" y="40" width="340" height="36" fill="#1f2233" clip-path="url(#node-clip-0)"/><text x="50" y="62.68" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="13" font-weight="700" fill="#f4f5fa">User</text><g transform="translate(50 89.5) scale(0.46)" fill="none" stroke="#b45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></g><text x="67" y="99.32" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="12" fill="#16181f">id</text><text x="370" y="98.96" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="11" text-anchor="end" fill="#6b7084">Int</text></g>
</svg>`)
    expect(erDiagramSvg(single, { theme: 'dark' }))
      .toBe(`<svg xmlns="http://www.w3.org/2000/svg" width="420" height="160" viewBox="0 0 420 160">
<defs>
<pattern id="dots" x="-0.7" y="-0.7" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="0.7" cy="0.7" r="0.7" fill="#2a2f3d"/></pattern>
<filter id="node-shadow" x="-5%" y="-5%" width="110%" height="115%"><feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000000" flood-opacity="0.08"/></filter>
</defs>
<rect x="0" y="0" width="420" height="160" fill="#0f1117"/>
<rect x="0" y="0" width="420" height="160" fill="url(#dots)"/>
<g class="model-node"><clipPath id="node-clip-0"><rect x="40" y="40" width="340" height="74" rx="8"/></clipPath><rect x="40" y="40" width="340" height="74" rx="8" fill="#171a23" stroke="#343a4a" filter="url(#node-shadow)"/><rect x="40" y="40" width="340" height="36" fill="#2a2f45" clip-path="url(#node-clip-0)"/><text x="50" y="62.68" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="13" font-weight="700" fill="#f4f5fa">User</text><g transform="translate(50 89.5) scale(0.46)" fill="none" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="4.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></g><text x="67" y="99.32" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="12" fill="#e6e8ef">id</text><text x="370" y="98.96" font-family="ui-monospace, SF Mono, Menlo, Consolas, Liberation Mono, DejaVu Sans Mono, monospace" font-size="11" text-anchor="end" fill="#9aa0b4">Int</text></g>
</svg>`)
  })
})

describe('erDiagramPng', () => {
  it('rasterises the diagram at 2x', () => {
    const png = erDiagramPng(datamodel)
    // PNG signature, then the IHDR chunk with the pixel size: twice the 1160x180 of the SVG.
    expect([...png.subarray(0, 8)]).toStrictEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
    expect(view.getUint32(16)).toBe(2320)
    expect(view.getUint32(20)).toBe(360)
  })
})
