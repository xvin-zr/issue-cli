- Use `rg` instead of Glob or Grep.
- Use vitest for testing
- Use `bunx tsgo` for type checking
- Use Effect, Option, Schema, Result, etc. as much as possible
- Use ServiceMap & Layer for service management and dependency injection

Default to using Bun instead of Node.js.

- Use `bun <file>` instead of `node <file>` or `ts-node <file>`
- Use `bun install` instead of `npm install` or `yarn install` or `pnpm install`
- Use `bun run <script>` instead of `npm run <script>` or `yarn run <script>` or `pnpm run <script>`
- Use `bunx <package> <command>` instead of `npx <package> <command>`
- Bun automatically loads .env, so don't use dotenv.

## Repo-specific guardrails

- Business/domain errors must use `Schema.TaggedErrorClass` instead of hand-rolled `class ... extends Error`.
- Create business errors with `BusinessError.makeUnsafe(...)`; do not add helper factories like `businessError(...)`.
- Inside `Effect.gen`, prefer `yield* BusinessError.makeUnsafe(...)` over wrapping the error in `Effect.fail(...)`.
- Inside `Effect.gen` or `Effect.fn`, when an error branch is a definitive exit, use `return yield* BusinessError.makeUnsafe(...)` for clearer type narrowing and tooling support.
- Effectful validation helpers such as `validateIssueId` should be defined with `Effect.fn`.
- Domain string constraints backed by regexes should be expressed as `Schema` values, not only as loose `RegExp` constants.
- Success and error envelopes must be defined with `Schema`.
- When converting schema-defined data to JSON strings, use `Schema.toCodecJson` at the boundary instead of raw `JSON.stringify`.
- Do not use dangerous type assertions such as `as unknown`, `as any`, or double-casts to force types through. Prefer schema-driven decoding, type guards, or explicit helper types that preserve soundness.
- Do not use `node:fs`, `node:path`, or `node:crypto`; use Effect's `FileSystem`, `Path`, and `Random.nextUUIDv4` APIs instead.
- Do not use built-in `Set` or `Map`; use Effect `HashSet` and `HashMap` instead.
- 使用 `ServiceMap` 实现 interfaces, deep modules, and dependency injection
- Do not use an immediately-invoked `Effect.fn` IIFE (`Effect.fn(...)()`, aka `effect(effectFnIife)`). Reserve `Effect.fn` for reusable effectful functions that take arguments. For one-off effects, use `Effect.gen(...)` and pipe `Effect.withSpan("...")` at the end to preserve tracing spans.

## APIs

- `Bun.serve()` supports WebSockets, HTTPS, and routes. Don't use `express`.
- `bun:sqlite` for SQLite. Don't use `better-sqlite3`.
- `Bun.redis` for Redis. Don't use `ioredis`.
- `Bun.sql` for Postgres. Don't use `pg` or `postgres.js`.
- `WebSocket` is built-in. Don't use `ws`.
- Prefer `Bun.file` over `node:fs`'s readFile/writeFile
- Prefer Effect `FileSystem` / `Path` services over Node built-ins for filesystem and path work.
- Bun.$`ls` instead of execa.
