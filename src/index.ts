import { serveStdio } from "@modelcontextprotocol/server/stdio";
import metadata from "../package.json" with { type: "json" };
import { identity } from "./config.js";
import { createServer } from "./server.js";

const info = identity.safeParse(metadata);
if (!info.success) {
  console.error("Invalid MCP server identity");
  process.exitCode = 1;
} else {
  serveStdio(() => createServer(info.data), {
    onerror: () => console.error("MCP transport error"),
  });
}
