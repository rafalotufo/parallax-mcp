# Implementing Parallax MCP

The agent interprets documents. This server checks inputs and exchanges
data with the hosted API. The API authorizes operations and owns durable
review history. Keep review IDs explicit so a second connection or process
restart cannot silently change the target of a call.

## Proposed starting point

Evaluate the [official TypeScript SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/)
with [stdio](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio)
in a host that can launch local processes. Pin dependencies with a lockfile.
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
| Valid call with an invalid document or rejected digest | Return a tool result with `isError: true`, a safe document reference and a corrective action. |
| Write timed out after dispatch | Explain that acceptance is unknown. Reconcile with the API before retrying. Never claim failure or success without evidence. |

Set deadlines and propagate cancellation. Bound transient read retries
with backoff and jitter. Retry writes only under a documented deduplication
contract, reusing the same key and payload for the same logical operation.
A content hash alone cannot distinguish a retry from a new submission.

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
