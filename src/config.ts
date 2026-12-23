import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";

const run = promisify(execFile);

export const identity = z.object({
  name: z.literal("parallax-mcp"),
  version: z.string().trim().min(1),
});

export function developmentOrigin(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(value)
  )
    return null;
  const port = Number(value.slice(value.lastIndexOf(":") + 1));
  // URL removes explicit default ports. Preserve the actual confirmed spelling.
  return port <= 65535 ? value : null;
}

export interface Runtime {
  token?: string;
  statePath: string;
  // null means the API was observed stopped. undefined means the probe was inconclusive.
  resolveEndpoint: (signal: AbortSignal) => Promise<string | null | undefined>;
}

export function startupRuntime(): Runtime {
  const token = process.env.PARALLAX_ACCESS_TOKEN;
  delete process.env.PARALLAX_ACCESS_TOKEN;
  const pnpm = process.env.PARALLAX_MCP_PNPM;
  const root = process.env.PARALLAX_MCP_API_WORKTREE;
  return {
    token,
    statePath: join(
      homedir(),
      ".local",
      "state",
      "parallax-mcp",
      "state.sqlite",
    ),
    async resolveEndpoint(signal) {
      if (!pnpm || !root || !isAbsolute(pnpm) || !isAbsolute(root))
        return undefined;
      try {
        const { stdout } = await run(
          pnpm,
          ["--silent", "dev:status", "--json"],
          {
            cwd: join(root, "api"),
            timeout: 5000,
            maxBuffer: 64 * 1024,
            signal,
          },
        );
        const state = JSON.parse(stdout);
        if (state?.running === false) return null;
        if (state?.running === true)
          return developmentOrigin(state.activeUrl) ?? undefined;
      } catch {
        return undefined;
      }
    },
  };
}
