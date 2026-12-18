# Parallax MCP

Parallax helps engineers review software plans and specifications before
implementation. The goal is to make consequential decisions easy to find
and give reviewers the source passages they need to check them.

Parallax MCP is the open-source Model Context Protocol (MCP) server planned
for Parallax. It will connect your AI agent to the hosted review service
so a review can continue across sessions as new documents arrive.

**Project status** — This repository currently contains documentation only.
There is no server to install or run yet.

## How a review would work

A requirement promises customers access through December 31. A later
design ends access on December 15. Your agent retrieves the requirement
through Parallax MCP, compares the dates and submits a finding that cites
both passages. A reviewer can see who would lose access early and check
the wording in each document.

Even after the agent disconnects, the reviewer can ask whether the change
also affects enterprise accounts. A connected agent can later retrieve
the question through MCP and post an answer in the same discussion.

## What the server will do

- Retrieve earlier submissions and findings so agents can compare new
  material with previous decisions.
- Check the structure of submissions and their citations before sending
  them to the hosted API.
- Compute a SHA-256 hash of the exact bytes of each submitted document
  and send it with the content. This lets the API verify the revision
  even for an uncommitted draft.
- Publish findings, fetch pending questions and return answers to the
  relevant discussions.

## Who does what

Your agent uses your model access to interpret documents, explain
consequences and answer questions. Authors keep control of the original
documents and make edits in their existing tools.

The hosted API verifies document hashes and preserves review history.
The review website lets people inspect evidence, discuss findings and
record outcomes. Both are maintained separately from this repository.

The MCP server is open source so contributors can inspect and improve
how agents prepare documents, check citations and exchange review data.
See the [specification template](docs/specifications/template.md) for how
to describe a proposed capability and its acceptance checks.

## Preparing the first feature

Start with [verified document submissions](docs/submission-checks.md).
The first milestone is for an agent to send an uncommitted draft and
receive a verified revision ID, or learn which document failed verification.
A local MCP process will still transmit the selected content to the hosted
service. Use synthetic documents for development.

Read the [implementation guide](docs/implementation.md) for tool design,
permissions, error handling and testing. The submission checks include
reproducible SHA-256 examples. The tool schema and hosted API contract
are still open. No released tool names or endpoints exist yet.
