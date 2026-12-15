import { Link } from '@tanstack/react-router'
import type { LinkProps, LinkRenderer } from 'er-studio-react'

/** The pages er-studio-react's parts link to by id, and the route each one is. */
const PAGES = {
  schema: '/',
  prisma: '/prisma',
  sql: '/sql',
  client: '/client',
  docs: '/docs',
} as const

function isPage(id: string): id is keyof typeof PAGES {
  return Object.hasOwn(PAGES, id)
}

/** The attributes a link carries only when it was given them. */
function labelsOf(props: LinkProps) {
  return {
    ...(props.title === undefined ? {} : { title: props.title }),
    ...(props['aria-label'] === undefined ? {} : { 'aria-label': props['aria-label'] }),
  }
}

/**
 * The link er-studio-react's parts draw, as a route of this Studio: a model's page (on its fields,
 * at the field, when one is named), an enum's page, or one of the pages of the sidebar.
 */
export const studioLink: LinkRenderer = (props) => {
  const { target, className, children } = props
  const labels = labelsOf(props)
  if (target.kind === 'model') {
    return (
      <Link
        to="/models/$name"
        params={{ name: target.name }}
        search={target.field === undefined ? {} : { tab: 'fields', field: target.field }}
        className={className}
        {...labels}
      >
        {children}
      </Link>
    )
  }
  if (target.kind === 'enum') {
    return (
      <Link to="/enums/$name" params={{ name: target.name }} className={className} {...labels}>
        {children}
      </Link>
    )
  }
  return (
    <Link
      to={isPage(target.id) ? PAGES[target.id] : '/'}
      {...(target.hash === undefined ? {} : { hash: target.hash })}
      className={className}
      {...labels}
    >
      {children}
    </Link>
  )
}
