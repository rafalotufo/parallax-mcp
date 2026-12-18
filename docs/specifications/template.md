# MCP capability name

- **Status** — Proposed
- **Contract revision** — _Identify the public API contract and revision._
- **Compatibility** — _List host, transport, protocol and SDK versions.
  Identify prerequisites and changes to existing behavior._

## Observable behavior

_Describe the caller's task, tool name, when to use it, side effects and
exclusions. Distinguish proposed behavior from released support. Include
input and output JSON Schemas, bounds, annotations and a complete example
call with its structured result._

## Permissions and data handling

_Identify trusted configuration, required access, user-visible confirmation,
data sent and retained, and log redactions. Explain how untrusted input,
oversized requests and unauthorized references are handled._

## API interactions

_Show synthetic requests and responses for success and failure. Explain
encoding, identifiers, validation, protocol versus tool errors, partial
success, timeouts, cancellation and safe recovery after a lost response._

## Verification

_Give concrete acceptance cases and expected results. Include fixture setup,
mock API expectations, real transport and compatibility checks, and commands
that work from this checkout. State what remains unverified._

## Contributor context

_Link the [implementation guide](../implementation.md) and relevant public
fixtures. Include enough information to implement and test independently._
