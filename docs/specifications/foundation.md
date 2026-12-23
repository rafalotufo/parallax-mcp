# Local stdio foundation

Revision 1 · Local implementation · No hosted API contract

This is the original scaffolding contract. The current tool catalog and
upload behavior are specified in [document submission](document-submission.md).
The transport and resource catalog checks below still apply.

With Node.js 24 and pnpm 10, install with `pnpm install --frozen-lockfile`
and run `pnpm build`. A client launches `node dist/index.js` with no
arguments, environment secrets or user files. No external requests,
document processing, business tools, prompts or resources are required.

Use SDK v2 stdio negotiation. Clients using the 2025-11-25 handshake send
`initialize` with their protocol version, capabilities and clientInfo.
Expect serverInfo.name `parallax-mcp`, the package version and a tools
capability. Send `notifications/initialized` before subsequent requests.
Support modern discovery through the SDK's 2026-07-28 binding as well.

For example, after initialization send one JSON message per line.

```json
{ "jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {} }
```

Expect the following result, allowing extra SDK metadata.

```json
{ "jsonrpc": "2.0", "id": 2, "result": { "tools": [] } }
```

For 2026-07-28 send `server/discover` with protocolVersion and
clientCapabilities under the SDK's namespaced request metadata. Check
`result.supportedVersions` and the serverInfo entry in `result._meta`.
In both modes
expect empty resource and resource template lists for Codex discovery.

Legacy ping succeeds. Unknown methods yield JSON-RPC error -32601. No request
performs a write or needs retry logic. Keep diagnostics on stderr and
omit request contents. Close stdin after reading replies. Expect exit
code zero within five seconds.

## Checks

Follow the [implementation guide](../implementation.md).
Run `pnpm lint`, `pnpm typecheck`, `pnpm build` and `pnpm test` with
a real subprocess. Inspect tools/list using MCP Inspector. Check Codex
reports the server identity, the current tools map and no discovery error.
Repeat from a clean checkout without private packages or credentials.
