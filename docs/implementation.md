# Implementing Parallax MCP

In the planned review workflow, the agent interprets documents. This server checks inputs and exchanges
data with the hosted API. The API authorizes operations and owns durable
review history. Keep review IDs explicit so a second connection or process
restart cannot silently change the target of a call.

## Agreed development foundation

The [stdio foundation](specifications/foundation.md) runs independently.
See the [setup commands](../README.md#run-locally).

Use Node.js 24, pnpm, strict TypeScript, the
[official MCP TypeScript SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/)
and Zod. Start with [stdio](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio)
and [Codex](https://developers.openai.com/codex/mcp/) as the first target
client. Use Vitest, Biome, MCP Inspector and GitHub Actions. Commit the
pnpm lockfile.

### Repository layout and commands

- Keep startup in `src/index.ts`, server construction in `src/server.ts`
  and configuration in `src/config.ts`. Reserve `src/tools/`,
  `src/documents/` and `src/api/` for their respective modules.
- Organize tests under `tests/unit/`, `tests/integration/` and
  `tests/fixtures/`. Keep documentation under `docs/`.
- Track `.node-version`, `.gitignore`, `.env.example`, `package.json`,
  `pnpm-lock.yaml`, `tsconfig.json`, `biome.json` and
  `.github/workflows/ci.yml`. Keep secrets out of examples.
- Provide `pnpm dev`, `pnpm build`, `pnpm start`, `pnpm test`,
  `pnpm lint`, `pnpm typecheck` and `pnpm inspect`.

### Foundation acceptance checks

- [x] Install, build and test from a clean public checkout alone.
- [x] Launch and shut down the server cleanly in a Vitest subprocess test.
- [x] Verify that diagnostics never corrupt stdout protocol messages.
- [x] Connect with MCP Inspector and inspect the advertised capabilities.
- [x] Launch from Codex and verify server discovery without business tools.
- [ ] Run formatting, lint, type checks, tests and build in GitHub Actions.

Local checks used Node 24.15.0, pnpm 10.33.0, SDK 2.6.0, Inspector CLI
2.20.0 and Codex CLI 0.171.0. Hosted CI remains to be observed.

## Transport behavior

Let the SDK handle framing and protocol negotiation. The
[2026-07-28 protocol](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports)
uses per-request metadata. Test older clients that require initialization
separately before claiming support. Send diagnostics to stderr only.

If hosts require [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http),
define how remote callers supply bytes. Use TLS, validate Origin, reject
invalid supplied origins with HTTP 403 and bind local listeners to loopback.
For protected endpoints follow [MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).
Validate audience, expiry and scopes. Obtain separate downstream credentials.
[MCP forbids token passthrough](https://modelcontextprotocol.io/specification/2026-07-28/basic/security_best_practices).

## Structure a tool

1. **MCP handler** — Describe the task, required inputs, destination,
   side effects and returned IDs. Start with one submission operation.
   Mark uploads as writes. Declare input and output JSON Schemas, limit
   sizes and validate arguments before any file or network access.
2. **Document handling** — Keep byte handling independently testable.
   Read each authorized source once. Hash and send the same bytes.
   See [submission checks](submission-checks.md).
3. **API client** — Inject a trusted service URL and credentials through
   runtime configuration. Validate responses against the agreed contract.
   Return only confirmed identifiers and safe, actionable errors.

Follow the [MCP tools specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools).
Provide structured results and matching serialized JSON text for older
clients. For later retrieval tools, page long lists and label omissions.
Never silently shorten evidence.

| Condition | How to respond |
| --- | --- |
| Unknown tool or malformed protocol envelope | Let the SDK return a JSON-RPC error. |
| Valid upload call with missing context or destination choices | Return `needs_input` with the missing fields or choices. |
| Valid upload call with a definitive failure | Return `failure` with a stable reason and actionable guidance. |
| Upload or destination creation has an unknown outcome after dispatch | Return `uncertain` with the attempted stage. The engineer can initiate a later call. |

For `upload_document`, see the [submission contract](specifications/document-submission.md)
for the four application results. Each appears as structured content plus
serialized JSON text, with `isError` omitted. The checkpoint defers automatic
write replay and reconciliation.

Set deadlines and propagate cancellation. The upload checkpoint stops if
a destination lookup fails. Any capability with a write-retry contract
must reuse the same attempt identity and payload. A content hash alone
cannot distinguish a retry from a new submission.

## Protect the caller

- Make selected documents and the destination visible for host confirmation.
  Treat text in documents and comments as untrusted data. It cannot grant
  permission to read another file or change the upload destination.
- If paths are supported, enforce allowed file access when opening files,
  including symlink targets. Avoid arbitrary URL fetching and shell access.
- Check authorization on every call, including access to referenced objects
  at the API. Tool annotations cannot enforce access. Rate-limit calls.
- Log operation, correlation ID, duration and outcome. Omit credentials,
  source text, raw upstream errors and local paths.

## Verify a change

Run unit tests for domain checks, then exercise discovery and calls through
a real subprocess with a synthetic API. Assert that stdout contains only
protocol messages. Test restart, cancellation, malformed responses and
denied access. Check that rejected local inputs produce no upload.

Use [MCP Inspector](https://modelcontextprotocol.io/docs/tools/inspector)
to examine schemas and results. For HTTP run applicable
[conformance tests](https://github.com/modelcontextprotocol/conformance).
Record the host, SDK, transport and revisions tested. In a target host,
check whether the agent selects the right tool and can recover from a
rejection without unnecessary calls or exposing source text.
