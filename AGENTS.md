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
