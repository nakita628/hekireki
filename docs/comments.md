# Comments

A `///` comment on a model, a field or an enum is read two ways.

A `///` comment on a field can carry a line for a validation generator, which uses it as it is.
The prefix says which: `@z.` Zod, `@v.` Valibot, `@a.` ArkType, `@e.` Effect Schema, `@t.`
TypeBox, `@j.` AJV, `@p.` Pydantic, `@ar.` Active Record, `@ecto.` Ecto.

```prisma
model User {
    /// @z.email()
    /// @v.pipe(v.string(), v.email())
    email String @unique
}
```

The rest of a `///` comment, the prose without those lines, is written into the code each
generator emits, above the model, the field or the enum it documents, as a comment of that
language: JSDoc in TypeScript, docstrings in Python, `//` in Go, `///` in Rust, `<summary>` in C#,
KDoc in Kotlin, PHPDoc in PHP (a column's as its `@property` tag), `@moduledoc` and `#` in Elixir,
and `#` in Ruby (a column's as an entry `name:: prose` above the class) and in Atlas HCL.
