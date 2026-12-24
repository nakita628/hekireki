import { buttonVariants } from '@heroui/react'
import { Link } from '@tanstack/react-router'
import type { SchemaEnum } from 'er-chart-react'
import { CopyButton, enumUses, EnumView as EnumPage } from 'er-studio-react'
import { LuFileText } from 'react-icons/lu'

import { studioLink } from '../../components/studio-link.js'

type Schema = {
  readonly models: readonly {
    readonly name: string
    readonly fields: readonly {
      readonly name: string
      readonly kind: string
      readonly type: string
    }[]
  }[]
}

function copyButton(text: string, what: string) {
  return <CopyButton text={text} what={what} />
}

/** An enum's page, on er-studio-react's: its values, the fields that use it, and the way to its block. */
export function EnumView({
  schema,
  value,
}: {
  readonly schema: Schema
  readonly value: SchemaEnum
}) {
  return (
    <EnumPage
      value={value}
      uses={enumUses(schema.models, value.name)}
      link={studioLink}
      copy={copyButton}
      action={
        <Link
          className={buttonVariants({ variant: 'ghost' })}
          to="/prisma"
          search={{ focus: value.name }}
        >
          <LuFileText size={15} />
          Prisma schema
        </Link>
      }
    />
  )
}
