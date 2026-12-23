import { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { identity, Runtime } from "./config.js";
import { registerUpload } from "./tools/upload-document.js";

export function createServer(info: z.infer<typeof identity>, runtime: Runtime) {
  // Codex queries both resource catalogs even when no resources are registered.
  const server = new McpServer(info, {
    capabilities: { tools: {}, resources: {} },
  });
  registerUpload(server, runtime);
  return server;
}
