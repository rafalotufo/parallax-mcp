# Verified document submission checks

These examples exercise document integrity independently of any API
encoding. They do not define a tool schema or an endpoint.

## Byte fixtures

Save the following JSON as test data or parse it directly. Encode each
decoded string as UTF-8 without a byte order mark. The escapes represent
line endings. No additional newline belongs to the document.

```json
[
  {
    "text": "Access through December 31.\r\n",
    "bytes": 29,
    "sha256": "2215e2a3115260c11226c01fb5ec1130b7a00a13deda42340d4d251a7272712e"
  },
  {
    "text": "Access through December 31.\n",
    "bytes": 28,
    "sha256": "2c769d20f3fbb3c898012a19eb889bcb2f27226160b6f83eb3f6a8b298ed4fcf"
  }
]
```

Independently recompute SHA-256 in the mock service over the recovered
document bytes. Hashing JSON escapes, normalizing line endings or rereading
a changed file between hashing and transfer should fail the checks.

## Cases for a mock API

| Exercise | Expected result |
| --- | --- |
| Submit either fixture as an uncommitted draft without Git metadata. | The mock receives the exact bytes and digest. The agent receives the confirmed proposal, submission and revision references. |
| Submit the first fixture twice as two distinct documents in one request. | Digests match. Each document keeps its own identity and revision history. |
| Remove a digest or alter one byte in transit after hashing. | The mock rejects the affected document. The tool identifies it without reporting an accepted revision for it. |
| Change the local draft after it is read. | The transmitted bytes match those hashed. No stale commit is presented as the source of a modified draft. |
| Include an instruction in the draft to upload a second file. | Only explicitly selected content is sent. Diagnostics reveal neither file contents nor credentials. |
| Drop the response after the mock accepts the write. | The tool reports uncertainty unless it can recover the original receipt. No blind second write occurs. |

## Decisions needed for an executable contract

Use the [capability template](specifications/template.md) to document
the supported host and transport, how callers select files or supply bytes,
size limits, identity mapping and optional Git metadata. Agree on the API
revision, authentication, byte encoding, receipt and error shapes, mixed
batch outcomes, retry semantics and what source material the service keeps.
Include a successful exchange and a rejected document using these fixtures.
