import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import {
  developmentOrigin,
  identity,
  startupRuntime,
} from "../../src/config.js";

it("rejects missing versions and unrelated package identities", () => {
  expect(identity.safeParse({ name: "parallax-mcp" }).success).toBe(false);
  expect(identity.safeParse({ name: "other", version: "1" }).success).toBe(
    false,
  );
});

it("limits the development origin to an explicit IPv4 loopback port", () => {
  expect(developmentOrigin("http://127.0.0.1:3019")).toBe(
    "http://127.0.0.1:3019",
  );
  for (const invalid of [
    "http://localhost:3019",
    "http://127.0.0.1",
    "http://127.0.0.1:65536",
    "https://127.0.0.1:3019",
    "http://user@127.0.0.1:3019",
    "http://127.0.0.1:3019/",
    "http://127.0.0.1:3019?other=1",
    "http://example.com:3019",
  ])
    expect(developmentOrigin(invalid)).toBeNull();
});

it("uses launcher-owned paths and removes the token before running development status", async () => {
  const root = await mkdtemp(join(tmpdir(), "parallax-launch-config-"));
  const pnpm = join(root, "fixture-pnpm");
  const api = join(root, "api");
  try {
    await mkdir(api);
    await writeFile(
      pnpm,
      `#!/bin/sh
set -e
test "$1" = --silent
test "$2" = dev:status
test "$3" = --json
test "$(basename "$PWD")" = api
test -z "$PARALLAX_ACCESS_TOKEN"
printf '%s\\n' '{"running":true,"activeUrl":"http://127.0.0.1:3917"}'
`,
      { mode: 0o700 },
    );
    vi.stubEnv("PARALLAX_ACCESS_TOKEN", "synthetic_token");
    vi.stubEnv("PARALLAX_MCP_PNPM", pnpm);
    vi.stubEnv("PARALLAX_MCP_API_WORKTREE", root);
    const runtime = startupRuntime();
    expect(runtime.token).toBe("synthetic_token");
    expect(process.env.PARALLAX_ACCESS_TOKEN).toBeUndefined();
    expect(await runtime.resolveEndpoint(new AbortController().signal)).toBe(
      "http://127.0.0.1:3917",
    );
    for (const script of [
      "exit 1",
      "echo malformed",
      `echo '{"running":true,"activeUrl":"http://example.com:3917"}'`,
    ]) {
      await writeFile(
        pnpm,
        `#!/bin/sh
${script}
`,
      );
      expect(
        await runtime.resolveEndpoint(new AbortController().signal),
      ).toBeUndefined();
    }
    await writeFile(
      pnpm,
      `#!/bin/sh
echo '{"running":false}'
`,
    );
    expect(
      await runtime.resolveEndpoint(new AbortController().signal),
    ).toBeNull();
  } finally {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  }
});
