// Rules for the markup of the Studio client.

function jsxName(node) {
  return node.name.type === 'JSXIdentifier' ? node.name.name : null
}

// The text of `className="…"` or of `` className={`…`} `` outside its `${}`.
function classText(value) {
  if (value?.type === 'Literal' && typeof value.value === 'string') return value.value
  if (value?.type === 'JSXExpressionContainer' && value.expression.type === 'TemplateLiteral') {
    return value.expression.quasis.map((quasi) => quasi.value.raw).join(' ')
  }
  return null
}

const HIDDEN = new Set(['opacity-0', 'invisible'])
const SHOWN_ON_HOVER = /^(group|peer)?(\/[\w-]+)?-?hover(\/[\w-]+)?:(opacity-100|visible)$/u

function enclosingLink(node) {
  for (let current = node.parent?.parent; current; current = current.parent) {
    if (current.type !== 'JSXElement') continue
    const outer = jsxName(current.openingElement)
    if (outer === 'Link' || outer === 'a') return outer
  }
  return null
}

export const clientRules = {
  // Why: a button inside a link is invalid HTML, takes two stops of the Tab key and is read out
  //      twice.
  //   NG: <Link to="/prisma"><Button>Open the schema</Button></Link>
  //   OK: <Link to="/prisma" className={buttonVariants({ variant: 'outline' })}>Open the schema</Link>
  'client-no-interactive-nesting': {
    meta: { docs: { description: 'disallow buttons inside links' } },
    create(context) {
      return {
        JSXOpeningElement(node) {
          const name = jsxName(node)
          if (name !== 'Button' && name !== 'button') return
          const outer = enclosingLink(node)
          if (outer === null) return
          context.report({
            node,
            message: `Do not put a <${name}> inside a <${outer}>. Nested interactive elements are invalid HTML and are announced and focused twice. Style the link itself as a button instead.`,
          })
        },
      }
    },
  },

  // Why: a touch screen has no hover, so an action that only shows on hover is never found there;
  //      showing it on keyboard focus as well does not help a finger.
  //   NG: className="opacity-0 group-hover:opacity-100"
  //   NG: className="invisible hover:visible"
  //   OK: className="text-faint hover:text-accent-text"   // always there; hover changes its look
  'client-hover-only-visibility': {
    meta: { docs: { description: 'do not show elements only on hover' } },
    create(context) {
      return {
        JSXAttribute(node) {
          if (node.name.type !== 'JSXIdentifier' || node.name.name !== 'className') return
          const text = classText(node.value)
          if (text === null) return
          const classes = text.split(/\s+/u)
          if (!classes.some((name) => HIDDEN.has(name))) return
          if (!classes.some((name) => SHOWN_ON_HOVER.test(name))) return
          context.report({
            node,
            message:
              'This element is only shown on hover. Touch screens have no hover (and keyboard focus does not help there), so the action stays undiscoverable. Show it all the time and use hover only to change its look.',
          })
        },
      }
    },
  },
}
