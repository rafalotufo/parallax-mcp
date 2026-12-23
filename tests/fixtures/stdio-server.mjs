import { readFile } from "node:fs/promises";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { developmentOrigin, identity } from "../../dist/config.js";
import { createServer } from "../../dist/server.js";
import metadata from "../../package.json" with { type: "json" };

const [, , endpoint, statePath, endpointFile] = process.argv;
const token = process.env.PARALLAX_ACCESS_TOKEN;
delete process.env.PARALLAX_ACCESS_TOKEN;
if (!developmentOrigin(endpoint) || !statePath)
  throw new Error("Expected a loopback fixture and temporary state path");
serveStdio(() =>
  createServer(identity.parse(metadata), {
    token,
    statePath,
    async resolveEndpoint() {
      if (!endpointFile) return endpoint;
      const status = (await readFile(endpointFile, "utf8")).trim();
      if (status === "stopped") return null;
      return developmentOrigin(status) ?? undefined;
    },
  }),
);
