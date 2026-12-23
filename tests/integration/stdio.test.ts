import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { expect, it } from "vitest";
import metadata from "../../package.json" with { type: "json" };

const info = { name: "parallax-mcp", version: metadata.version };

it.each(["2025-11-25", "2026-07-28"])(
  "discovers the upload tool and empty resource catalogs and exits on EOF (%s)",
  async (version) => {
    const child = spawn(process.execPath, ["dist/index.js"], {
      stdio: "pipe",
      env: { ...process.env, PARALLAX_ACCESS_TOKEN: "" },
    });
    const closed = once(child, "close");
    const lines = createInterface({ input: child.stdout })[
      Symbol.asyncIterator
    ]();
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    let id = 0;
    const modern = version === "2026-07-28";
    const envelope = modern
      ? {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        }
      : {};
    function send(message: object) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    }
    async function request(method: string, params: object = {}) {
      send({ id: ++id, method, params: { ...envelope, ...params } });
      const line = await lines.next();
      if (line.done) throw new Error(stderr || "Server closed before replying");
      const message = JSON.parse(line.value);
      expect(message).toMatchObject({ jsonrpc: "2.0", id });
      return message;
    }
    try {
      if (modern) {
        const { result } = await request("server/discover");
        expect(result.supportedVersions).toContain(version);
        expect(result._meta["io.modelcontextprotocol/serverInfo"]).toEqual(
          info,
        );
        expect(result.capabilities.tools).toBeDefined();
      } else {
        const { result } = await request("initialize", {
          protocolVersion: version,
          capabilities: {},
          clientInfo: { name: "test", version: "1" },
        });
        expect(result).toMatchObject({
          protocolVersion: version,
          serverInfo: info,
          capabilities: { tools: {} },
        });
        send({ method: "notifications/initialized" });
        expect((await request("ping")).result).toEqual({});
      }
      expect((await request("tools/list")).result.tools).toMatchObject([
        {
          name: "upload_document",
          inputSchema: { type: "object", additionalProperties: false },
          annotations: {
            readOnlyHint: false,
            idempotentHint: false,
            openWorldHint: true,
          },
        },
      ]);
      const { result } = await request("tools/call", {
        name: "upload_document",
        arguments: {},
      });
      expect(result.structuredContent).toMatchObject({
        status: "failure",
        reason: "credential_missing",
      });
      expect(result.isError).toBeUndefined();
      expect(JSON.parse(result.content[0].text)).toEqual(
        result.structuredContent,
      );
      expect((await request("resources/list")).result.resources).toEqual([]);
      expect(
        (await request("resources/templates/list")).result.resourceTemplates,
      ).toEqual([]);
      expect((await request("unknown")).error.code).toBe(-32601);
      child.stdin.end();
      expect(await closed).toEqual([0, null]);
      expect((await lines.next()).done).toBe(true);
      expect(stderr).toBe("");
    } finally {
      clearTimeout(timer);
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
    }
  },
  8000,
);
