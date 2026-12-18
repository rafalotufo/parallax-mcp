import { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { identity } from "./config.js";

export function createServer(info: z.infer<typeof identity>) {
  // Codex queries both resource catalogs even when no resources are registered.
  return new McpServer(info, { capabilities: { tools: {}, resources: {} } });
}
