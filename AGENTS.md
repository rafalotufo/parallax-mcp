# Working on Parallax MCP

This public repository contains the MCP server, tests, public documentation
and tooling. The hosted API, database and website are maintained separately.

- Check Git status and preserve unrelated edits. Confirm the intended
  checkout before working across repositories.
- Start implementation on an explicit user request or a scoped assignment
  relaying that request from the coordinating agent. No second request is
  needed. Planning, approval and review alone do not authorize code changes.
  Stay within the assigned checkout and report contract conflicts, changed
  files and test results to the coordinator.
- Use the reviewed specification under `docs/specifications/` for the
  assigned capability. Check that its contract revision, examples and
  acceptance checks agree. Report missing details before dependent work.
  Keep the specification current when behavior changes. Distinguish
  proposed behavior from released support.
- Use public interface descriptions and synthetic fixtures. Keep private
  plans, internal links, local paths and credentials out of public changes.
- Keep setup, builds and tests usable without a private checkout. Document
  setup and verification commands here when the server is scaffolded.
- Run available checks and report results, compatibility changes and any
  unverified behavior. Keep commits scoped to this repository.

## Implementing a capability

- Read the [implementation guide](docs/implementation.md) and the relevant
  capability specification. Keep proposed defaults distinct from supported
  behavior. For submissions, use the [byte fixtures](docs/submission-checks.md).
- Keep protocol handling, domain checks and hosted API access separable.
  Validate inputs and API responses. Keep credentials, local paths and
  document contents out of diagnostics. Reserve stdio stdout for MCP.
- Exercise the public interface with a mock API and a real transport.
  Cover rejected inputs, permissions, timeouts and uncertain writes.
  Report which host and protocol versions were actually exercised.

## Local checks

Use Node 24 and pnpm 10. Run `pnpm install --frozen-lockfile`, `pnpm lint`,
`pnpm typecheck` and `pnpm test` (builds first). Run `pnpm inspect` for
a live Inspector check. Follow the [stdio contract](docs/specifications/foundation.md).
Launch clients with Node and the absolute built entry path to keep package
manager output off the protocol channel.
