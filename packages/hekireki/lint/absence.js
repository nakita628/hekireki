// Rules about a value that is not there: null and undefined say so, and nothing else stands in.

export const absenceRules = {
  // Why: an empty string in place of a missing value hides the missing case behind whatever the
  //      receiver happens to do with `''`: the code no longer says what happens when the value is
  //      not there. `(value ?? '') === ''` asks two questions as one, and reads as neither.
  //   NG: readModel({ name: c.req.query('model') ?? '' })   // relies on '' being refused later
  //   NG: if ((model.dbName ?? '') !== '') { ... }
  //   OK: const name = c.req.query('model') ?? null         // the receiver handles null by type
  //   OK: if (model.dbName !== null && model.dbName !== '') { ... }
  // Enabled for the Studio server; the generators and the client's labels build text, where
  // nothing to write is the empty string.
  'no-empty-string-fallback': {
    meta: { docs: { description: 'do not turn a missing value into an empty string' } },
    create(context) {
      return {
        LogicalExpression(node) {
          if (node.operator !== '??') return
          if (node.right.type !== 'Literal' || node.right.value !== '') return
          context.report({
            node: node.right,
            message:
              "Do not replace a missing value with `''`. Say what the missing case is (`value === null`, `value === undefined`), or pass `null` on so the receiver handles it by type. An empty string hides the missing case behind whatever the receiver happens to do with it.",
          })
        },
      }
    },
  },
}
