# Document submission

- **Status** — Proposed for the first upload checkpoint.
- **Contract revision** — Experimental Parallax API v1, document submission revision 1.
- **Compatibility** — Node 24, pnpm 10, existing MCP SDK and stdio transport. First supported launcher is macOS Codex CLI. Record the Codex and negotiated protocol versions tested.

## Observable behavior

Register one tool, `upload_document`. Upload the single Markdown file the caller explicitly selected. The caller asks the engineer to choose between workspace-relative paths if a bare filename matches multiple files. A result with the exact link acknowledges an accepted revision. Host confirmation, project and proposal selection, and human-confirmed creation can require follow-ups. Each invocation repeats the context it relies on. Do not discover or upload unrelated files.

Advertise the following closed input object as the tool JSON Schema. Optional inputs allow the tool to request missing context. A path that is empty or contains NUL is invalid. Relative paths must stay relative. The server must still check containment of the actual resolved file and feature folder.

| Field | Type |
| --- | --- |
| `workspacePath` | Optional absolute path to the opened workspace. |
| `filePath` | Optional workspace-relative path to one selected file. |
| `planningFolderPath` | Optional workspace-relative path to the identified feature folder. |
| `confirmedApiOrigin` | Optional exact origin echoed only after the engineer affirmatively confirms it. |
| `destinationAction` | Optional single action from the variants below. |

The action is a closed discriminated object with `target` (`project` or `proposal`), `action` (`select` or `create`), and exactly `id` for select or `name` for create. All proposal actions also require `projectId`; project actions omit it. Use opaque identifiers from discovery. Use a name confirmed by the engineer for create. Tool annotations declare a mutating operation with possible external effects and no retry/idempotency guarantee.

The advertised output schema is a union of closed result variants:

| Status | Fields |
| --- | --- |
| `needs_input` | `missing` optionally lists missing path or destination inputs. For endpoint confirmation use `choice: {target:"api_endpoint",origin}` and omit `missing`. Path context requests use only `status` and a nonempty `missing` array drawn from `workspacePath`, `filePath`, and `planningFolderPath`. Project choice uses `missing:["project"]` with `choice:{options,canCreate}`; proposal uses `missing:["proposal"]` with `choice:{projectId,options,canCreate}`. Options are `{id,name}` objects. |
| `success` | `project`, `proposal`, `filename`, `worktree`, `revision` as in the upload receipt below. |
| `failure` | Required definitive `reason` string and actionable `guidance` string. Includes `createdDestination` when the API confirmed creation and saving the local assignment failed. |
| `uncertain` | `stage` is `create_project`, `create_proposal` or `upload`. `guidance` explains that the write may have succeeded and no replay was attempted. Both fields are required. |

Return the result object in `structuredContent` and its JSON serialization in one `content` item of type `text`. Omit `isError` for these application outcomes. Let the SDK handle malformed protocol messages. This checkpoint’s application-result envelope and no-automatic-reconciliation behavior supersede the older batch examples in the implementation guide for this capability. Update that guidance in the implementation.

For definitive failures keep at least these distinctions stable:
`credential_missing`, `credential_rejected`, `saved_proposal_inaccessible`,
`destination_lookup_failed`, `api_endpoint_unavailable`,
`project_name_exists`, `proposal_name_exists`, `file_missing`,
`file_unreadable`, `file_not_regular`, `file_outside_workspace`,
`file_too_large`, `invalid_markdown_utf8`, `request_body_too_large`,
`markdown_too_large` and a reason for other verified rejections.
Use a consistent result reason for each class and avoid exposing payloads. Synthetic post-initialization call and response for protocol 2025-11-25. Preserve the envelope and request metadata required by the foundation for newer negotiated versions:

```json
{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"upload_document","arguments":{"workspacePath":"/work/example"}}}
```

```json
{"jsonrpc":"2.0","id":1,"result":{"structuredContent":{"status":"needs_input","missing":["filePath"]},"content":[{"type":"text","text":"{\"status\":\"needs_input\",\"missing\":[\"filePath\"]}"}]}}
```

Resolve project before proposal. Save each confirmed assignment before asking the next choice. If saving fails after the API confirms creation, stop with `local_state_unavailable` and return the confirmed `createdDestination`. A project uses `{target:"project",id,name}` and a proposal uses `{target:"proposal",projectId,id,name}`. After restoring local state access, select the existing destination by ID using the same context. An empty list can still offer creation via `canCreate`. Revalidate explicit select against current discovery before saving it. If a proposal action names a different project from the current assignment, return the current project's proposal choice rather than writing. Hold a validated resolved project fixed within that call. Before sending source on every upload, verify the proposal is in the complete owner-eligible list in the pinned project. A confirmed owner denial or missing saved proposal returns a failure and preserves local state; a credential rejection or temporary read failure is distinct. Dedicated reassignment and cross-chat reconciliation of conflicting proposal selections within the same project and feature are deferred.

## Permissions and data handling

Configure the launcher with absolute paths to the built checkout, the Node and pnpm binaries and the Parallax development API worktree. Build using `pnpm install --frozen-lockfile` and `pnpm build`. The launcher executes Node with `dist/index.js`, keeps diagnostics on stderr and sends only MCP frames to stdout. Read the PAT from the local `com.parallax.mcp.pat` Keychain item at launch. Pass it only to the child in `PARALLAX_ACCESS_TOKEN`; read once, remove it from inherited environment and retain in memory. Keep it out of args, tool traffic and logs. Without a credential, list the tool normally and return setup guidance from a call with no authenticated traffic.

Install `scripts/parallax-mcp-launch` as an executable and point Codex to
it in `~/.codex/config.toml`. Adapt the synthetic paths below. In Keychain Access, create the
password item under service `com.parallax.mcp.pat` for the macOS
account running Codex. Start a fresh Codex session after configuration.

```toml
[mcp_servers.parallax]
command = "/work/bin/parallax-mcp-launch"
args = [
  "--node", "/opt/homebrew/bin/node",
  "--pnpm", "/opt/homebrew/bin/pnpm",
  "--mcp-root", "/work/parallax-mcp",
  "--parallax-root", "/work/parallax-dev",
]
```

For the isolated fixture, launch built `dist/index.js` with Node over
stdin/stdout using temporary state storage and synthetic credentials.
Inject the scripted loopback resolver via a test-only harness or a test
composition that launches the same built server. The production launcher
accepts no freeform API origin.

Resolve the active URL with configured pnpm running `dev:status --json` from the configured API worktree's `api/` directory. Require `running: true` and an `activeUrl` containing only `http://127.0.0.1:<port>`. Never take the API origin from a file or user-supplied workspace. Propose the exact resolved endpoint using `needs_input`, require explicit engineer confirmation, and compare the echoed origin with the current endpoint before authenticated calls. Reuse confirmation in this MCP session only; require it in a new session, after observing the API stopped, or when the endpoint changes. Block the current call on unavailable or invalid status. An inconclusive probe preserves the previous confirmation for a later call that resolves the same active endpoint. Do not follow redirects or allow custom hosts. Tests may inject only an isolated loopback fixture through test setup.

Store project ID per opened workspace, proposal ID per validated feature folder in workspace and project, and one stable opaque worktree ID per opened workspace. Validated feature-folder context takes precedence over a saved ancestor. Verify the feature folder is a directory inside the workspace containing the selected file. With only path context, reuse an exact parent assignment if applicable; ask for the feature folder before assuming a more distant ancestor without reliable authoring context. Brief-first and nested-draft-first both use the same confirmed feature folder. Keep all paths local. Save an opaque document key before first submission for workspace, assigned project and proposal, and normalized relative file path. Equivalent spellings reuse the key, and overlapping local calls for the same tuple obtain one key. Renames and different workspaces get independent histories. Missing saved key results in fresh history; never recover a key by filename or digest. Moves and symlink alias identity are deferred. The key is neither a write-attempt ID nor authorization.

Markdown is validated as UTF-8 source. The wire contract imposes no filename-extension allowlist. Before any creation and again before the final upload, verify the selected file is readable, regular, inside the opened workspace and at most 1,048,576 bytes. On the final call capture from the verified open handle, with a hard cap of 1,048,577 bytes read to detect growth. Hash and Base64-encode the same capture. Reject oversize or invalid paths before sending content. Do not log credentials, source or absolute paths. Default worktree label to workspace basename. Display the label and short worktree ID from the receipt unchanged. Display collision handling and divergent labels are deferred.

## API interactions

Use the owner PAT as `Authorization: Bearer` for API business operations with validated JSON responses.

| Request | Response |
| --- | --- |
| `GET /v1/projects` | 200 `{projects:[{id,name}],canCreate}`. |
| `POST /v1/projects` with `{name}` | 201 `{project:{id,name}}` after commit. |
| `GET /v1/projects/{projectId}/proposals` | 200 `{projectId,proposals:[{id,name}],canCreate}`, all eligible proposals. |
| `POST /v1/projects/{projectId}/proposals` with `{name}` | 201 `{projectId,proposal:{id,name}}` after commit. |
| `POST /v1/document-uploads` | 200 exact accepted receipt, including reuse for identical current bytes. |

The names on creation are bounded at 255 UTF-8 bytes after API normalization, nonblank and without NUL. Project names are case-insensitively unique per owner; proposal names per project. Keep original display capitalization and leave comparison to the API. Use these exact upload fields:

```json
{
  "projectId":"019b4a1c-83d0-7000-8000-000000000010",
  "proposalId":"019b4a1c-83d0-7000-8000-000000000011",
  "documentKey":"doc_example",
  "filename":"concepts_brief.md",
  "worktreeId":"worktree_example",
  "worktreeLabel":"example",
  "sha256":"1a2036951819553b36c38faad3aa3eb4aa9421072cb9ea61ea67ab7ada105f10",
  "contentBase64":"IyBCcmllZgo="
}
```

Project and proposal IDs use canonical lowercase UUIDv7. Treat the values as opaque resource identifiers. Document keys and full worktree IDs allow 1–128 ASCII letters, digits, underscores or hyphens. Send a filename basename and label of 1–255 UTF-8 bytes, without NUL. Use 64 lowercase hex SHA-256 characters and standard padded Base64 when padding is needed (empty bytes yield empty Base64). Preserve exact bytes including optional UTF-8 BOM, CRLF and final newline. The API enforces strict UTF-8 and a separate inclusive decoded cap of 1,048,576 bytes. The inclusive upload-only HTTP body cap is 1,572,864 bytes. Maximum standard Base64 content is 1,398,104 characters.

```json
{
  "project":{"id":"019b4a1c-83d0-7000-8000-000000000010","name":"Example"},
  "proposal":{"id":"019b4a1c-83d0-7000-8000-000000000011","name":"Brief"},
  "filename":"concepts_brief.md",
  "worktree":{"label":"example","shortId":"worktr"},
  "revision":{"id":"019b4a1c-83d0-7000-8000-000000000001","number":1,"url":"https://parallax.example/revisions/019b4a1c-83d0-7000-8000-000000000001"}
}
```

Revision URLs are assigned by the API; pass through the validated canonical URL. Validate lowercase UUIDv7 revision references, positive safe integer numbers, a website HTTP(S) origin with the exact canonical revision path, and matching destination/filename. A new revision is not guaranteed by success: identical current bytes reuse the reference.

Classify a definitive rejection only from a matching expected status and stable Problem Details code in a valid `application/problem+json` response. Known examples are 400 `INVALID_REQUEST`, `INVALID_CREDENTIAL_HEADERS`, `INVALID_MARKDOWN_BASE64`, `UPLOAD_DIGEST_MISMATCH`, `INVALID_MARKDOWN_UTF8`; 401 `AUTHENTICATION_REQUIRED`; 403 `REQUEST_FORBIDDEN`; 404 `NOT_FOUND`; 409 `PROJECT_NAME_EXISTS` or `PROPOSAL_NAME_EXISTS` at its creation stage; 413 `BODY_TOO_LARGE` (complete HTTP request) or `MARKDOWN_TOO_LARGE` (decoded content); 415 `UNSUPPORTED_MEDIA_TYPE`; 429 with `RATE_LIMIT`, `IP_RATE_LIMIT` or `IDENTITY_RATE_LIMIT`; and 503 `CREDENTIAL_VERIFICATION_UNAVAILABLE` or explicit `WRITE_NOT_COMMITTED`. For invalid UTF-8 advise saving as UTF-8. Name conflict guidance offers a new confirmed name or explicit later selection; save nothing from that attempt. A failure before sending a write, including a failed read, is definitive for the attempted invocation. Propagate client cancellation and enforce bounded upstream request deadlines. Cap JSON and Problem Details response bodies at 4 MiB (4,194,304 bytes). Close the stream as soon as it exceeds the cap and classify the reply as unreadable. Stop before dispatch when already canceled. After an attempted POST, cancellation or an unreadable or inconsistent response, invalid success, disconnect, timeout or ambiguous error means `uncertain`. Preserve earlier confirmed assignments and the saved document key. Do not replay, recover receipts automatically or match names to guess an outcome. The engineer can later initiate a fresh invocation normally.

## Verification

Use isolated synthetic loopback HTTP and real stdio. Test the four result variants plus schema/discovery and protocol behavior; no PAT; endpoint confirmation, same-session reuse, inconclusive probe and recovery, stopped API and recovery, changed port and new process; absolute and relative containment, regular-file growth, file replacement and size limit; both feature-artifact orders, nested override, saved destination reuse; same-worktree account switch with no upload POST, stale proposal action project mismatch and project pinning, duplicate create, failed local assignment after confirmed project or proposal creation, lost and malformed write replies, oversized read and write replies, and no automatic replay; local document key overlap and fresh history when state is absent; payload cap and digest verification with explicit UTF-8/BOM/CRLF fixtures; canonical exact link pass-through and neutral success wording.

Run `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm inspect`. Record which checks ran, the actual Codex/SDK/protocol versions, and anything not verified against the real development API.

## Contributor context

Read the [implementation guide](../implementation.md), [stdio contract](foundation.md), and [submission byte fixtures](../submission-checks.md). Keep this specification and fixtures self-contained.
