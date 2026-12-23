import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import { z } from "zod";
import { ApiClient } from "../../src/api/client.js";

const project = {
  id: "019b4a1c-83d0-7000-8000-000000000010",
  name: "Payments",
};
const otherProject = { ...project, id: "019b4a1c-83d0-7000-8000-000000000020" };
const proposal = {
  id: "019b4a1c-83d0-7000-8000-000000000011",
  name: "Refunds",
};
const revId = "019b4a1c-83d0-7000-8000-000000000001";
const revision = {
  id: revId,
  number: 1,
  url: `https://parallax.example/revisions/${revId}`,
};
const token = "synthetic_owner_token";
const first = "docs/planning/refunds/concepts_brief.md";
const nested = "docs/planning/refunds/api/design_draft.md";
const planningFolderPath = "docs/planning/refunds";
const source = Buffer.from("\uFEFF# Remboursement 💳\r\nRésumé\r\n");

interface Wire {
  projectId: string;
  proposalId: string;
  documentKey: string;
  filename: string;
  worktreeId: string;
  worktreeLabel: string;
  sha256: string;
  contentBase64: string;
}
type Override = (
  req: IncomingMessage,
  res: ServerResponse,
) => boolean | Promise<boolean>;

let dir: string;
let workspacePath: string;
let origin: string;
let endpointFile: string;
let override: Override | undefined;
let ownedProjects: (typeof project)[];
let ownedProposals: (typeof proposal)[];
let requests: string[];
let submissions: Wire[];
let cleanups: Array<() => Promise<unknown>>;

function json(
  res: ServerResponse,
  status: number,
  value: object,
  media = "application/json",
) {
  res.writeHead(status, { "content-type": media }).end(JSON.stringify(value));
}

function problem(res: ServerResponse, status: number, code: string) {
  json(
    res,
    status,
    {
      status,
      code,
      title: "Synthetic response",
      detail: "private fixture detail",
    },
    "application/problem+json; charset=utf-8",
  );
}

async function fixtureApi() {
  const server = createServer(async (req, res) => {
    const route = `${req.method} ${req.url}`;
    requests.push(route);
    if (await override?.(req, res)) return;
    if (req.headers.authorization !== `Bearer ${token}`) {
      problem(res, 401, "AUTHENTICATION_REQUIRED");
      return;
    }
    if (route === "GET /v1/projects")
      json(res, 200, { projects: ownedProjects, canCreate: true });
    else if (route === "POST /v1/projects") {
      ownedProjects = [project];
      json(res, 201, { project });
    } else if (route === `GET /v1/projects/${project.id}/proposals`) {
      json(res, 200, {
        projectId: project.id,
        proposals: ownedProposals,
        canCreate: true,
      });
    } else if (route === `POST /v1/projects/${project.id}/proposals`) {
      ownedProposals = [proposal];
      json(res, 201, { projectId: project.id, proposal });
    } else if (route === "POST /v1/document-uploads") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const body: Wire = JSON.parse(Buffer.concat(chunks).toString());
      submissions.push(body);
      json(res, 200, {
        project,
        proposal,
        filename: body.filename,
        worktree: { label: body.worktreeLabel, shortId: "mock-id" },
        revision,
      });
    } else problem(res, 404, "NOT_FOUND");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  cleanups.push(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const addr = server.address();
  if (!addr || typeof addr === "string")
    throw new Error("Fixture failed to bind");
  return `http://127.0.0.1:${addr.port}`;
}

beforeEach(async () => {
  cleanups = [];
  requests = [];
  submissions = [];
  ownedProjects = [project];
  ownedProposals = [proposal];
  override = undefined;
  dir = await mkdtemp(join(tmpdir(), "parallax-upload-"));
  workspacePath = join(dir, "worktree");
  await mkdir(join(workspacePath, planningFolderPath, "api"), {
    recursive: true,
  });
  await writeFile(join(workspacePath, first), source);
  await writeFile(join(workspacePath, nested), "# API\n");
  origin = await fixtureApi();
  endpointFile = join(dir, "endpoint");
  await writeFile(endpointFile, origin);
});

afterEach(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
  await rm(dir, { recursive: true, force: true });
});

async function stdio(credentials = token, stateFile = "state.sqlite") {
  const child = spawn(
    process.execPath,
    [
      "tests/fixtures/stdio-server.mjs",
      origin,
      join(dir, stateFile),
      endpointFile,
    ],
    {
      stdio: "pipe",
      env: { ...process.env, PARALLAX_ACCESS_TOKEN: credentials },
    },
  );
  const closed = once(child, "close");
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  let errors = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (data) => {
    errors += data;
  });
  let id = 0;
  function send(message: object) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  }
  async function request(method: string, params: object) {
    const requestId = ++id;
    send({ id: requestId, method, params });
    const line = await lines.next();
    if (line.done)
      throw new Error("Fixture subprocess closed before responding");
    const reply = JSON.parse(line.value);
    expect(reply).toMatchObject({ jsonrpc: "2.0", id: requestId });
    return reply;
  }
  const killTimer = setTimeout(() => child.kill("SIGKILL"), 12000);
  let ended = false;
  async function close() {
    if (ended) return;
    ended = true;
    child.stdin.end();
    expect(await closed).toEqual([0, null]);
    clearTimeout(killTimer);
    expect((await lines.next()).done).toBe(true);
    expect(errors).not.toContain(token);
    expect(errors).not.toContain(workspacePath);
    expect(errors).not.toContain(source.toString());
  }
  cleanups.push(close);
  const initialize = await request("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "fixture", version: "1" },
  });
  expect(initialize.result.protocolVersion).toBe("2025-11-25");
  send({ method: "notifications/initialized" });
  return {
    close,
    async upload(input: object = {}) {
      const { result, error } = await request("tools/call", {
        name: "upload_document",
        arguments: input,
      });
      expect(error).toBeUndefined();
      expect(result.isError).toBeUndefined();
      expect(result.content).toEqual([
        { type: "text", text: JSON.stringify(result.structuredContent) },
      ]);
      expect(JSON.stringify(result)).not.toContain("private fixture detail");
      return result.structuredContent;
    },
  };
}

const projectChoice = { target: "project", action: "select", id: project.id };
const proposalChoice = {
  target: "proposal",
  action: "select",
  projectId: project.id,
  id: proposal.id,
};
function context(filePath = first) {
  return { workspacePath, filePath, planningFolderPath };
}

async function assign(
  client: Awaited<ReturnType<typeof stdio>>,
  filePath = first,
) {
  const current = context(filePath);
  expect(
    await client.upload({
      ...current,
      confirmedApiOrigin: origin,
      destinationAction: projectChoice,
    }),
  ).toMatchObject({ status: "needs_input", missing: ["proposal"] });
  expect(
    await client.upload({ ...current, destinationAction: proposalChoice }),
  ).toMatchObject({ status: "success", revision });
}

it.each([
  [first, nested],
  [nested, first],
])(
  "reuses the proposal and keeps separate histories for %s then %s across chats",
  async (initial, later) => {
    const client = await stdio();
    expect(await client.upload({ workspacePath })).toEqual({
      status: "needs_input",
      missing: ["filePath"],
    });
    expect(await client.upload(context(initial))).toEqual({
      status: "needs_input",
      choice: { target: "api_endpoint", origin },
    });
    expect(requests).toEqual([]);
    expect(
      await client.upload({ ...context(initial), confirmedApiOrigin: origin }),
    ).toMatchObject({
      status: "needs_input",
      missing: ["project"],
      choice: { options: [project], canCreate: true },
    });
    await assign(client, initial);
    expect(submissions).toHaveLength(1);
    await client.close();
    const fresh = await stdio();
    const count = requests.length;
    expect(await fresh.upload(context(later))).toMatchObject({
      status: "needs_input",
      choice: { origin },
    });
    expect(requests).toHaveLength(count);
    expect(
      await fresh.upload({ ...context(later), confirmedApiOrigin: origin }),
    ).toMatchObject({ status: "success", revision });
    expect(submissions).toHaveLength(2);
    const brief = submissions[initial === first ? 0 : 1];
    expect(Buffer.from(brief.contentBase64, "base64")).toEqual(source);
    expect(brief.sha256).toBe(
      createHash("sha256").update(source).digest("hex"),
    );
    expect(Object.keys(brief).sort()).toEqual(
      [
        "contentBase64",
        "documentKey",
        "filename",
        "projectId",
        "proposalId",
        "sha256",
        "worktreeId",
        "worktreeLabel",
      ].sort(),
    );
    const equivalent = await fresh.upload(context(`./${later}`));
    expect(equivalent).toMatchObject({
      status: "success",
      revision,
      worktree: { label: "worktree", shortId: "mock-id" },
    });
    expect(submissions[0].worktreeId).toBe(submissions[1].worktreeId);
    expect(submissions[0].documentKey).not.toBe(submissions[1].documentKey);
    expect(submissions[1].documentKey).toBe(submissions[2].documentKey);
  },
);

it.each([
  ["probe failed", "success"],
  ["stopped", "needs_input"],
])(
  "blocks uploads while endpoint status is %s and handles recovery",
  async (status, recoveredStatus) => {
    const client = await stdio();
    await assign(client);
    const before = requests.length;
    await writeFile(endpointFile, status);
    expect(await client.upload(context())).toMatchObject({
      status: "failure",
      reason: "api_endpoint_unavailable",
    });
    expect(requests).toHaveLength(before);

    await writeFile(endpointFile, origin);
    const recovered = await client.upload(context());
    if (recoveredStatus === "success") {
      expect(recovered).toMatchObject({ status: "success", revision });
      expect(submissions).toHaveLength(2);
    } else {
      expect(recovered).toEqual({
        status: "needs_input",
        choice: { target: "api_endpoint", origin },
      });
      expect(requests).toHaveLength(before);
    }
  },
);

it("reconfirms a changed loopback port before sending authenticated requests", async () => {
  const client = await stdio();
  await assign(client);
  const next = await fixtureApi();
  await writeFile(endpointFile, next);
  const before = requests.length;
  expect(
    await client.upload({ ...context(), confirmedApiOrigin: origin }),
  ).toEqual({
    status: "needs_input",
    choice: { target: "api_endpoint", origin: next },
  });
  expect(requests).toHaveLength(before);
  expect(
    await client.upload({ ...context(), confirmedApiOrigin: next }),
  ).toMatchObject({ status: "success" });
});

it("persists confirmed creation before the next prompt and revalidates changed files", async () => {
  ownedProjects = [];
  ownedProposals = [];
  const client = await stdio();
  expect(
    await client.upload({ ...context(), confirmedApiOrigin: origin }),
  ).toMatchObject({
    status: "needs_input",
    choice: { options: [], canCreate: true },
  });
  const createProject = {
    target: "project",
    action: "create",
    name: project.name,
  };
  const createProposal = {
    target: "proposal",
    action: "create",
    name: proposal.name,
    projectId: project.id,
  };
  expect(
    await client.upload({
      ...context("missing.md"),
      destinationAction: createProject,
    }),
  ).toMatchObject({ status: "failure", reason: "file_missing" });
  expect(
    await client.upload({ ...context(), destinationAction: createProject }),
  ).toMatchObject({
    status: "needs_input",
    missing: ["proposal"],
    choice: { options: [], canCreate: true },
  });
  expect(requests.filter((route) => route.startsWith("POST"))).toEqual([
    "POST /v1/projects",
  ]);
  await writeFile(join(workspacePath, first), Buffer.alloc(1_048_577));
  expect(
    await client.upload({ ...context(), destinationAction: createProposal }),
  ).toMatchObject({
    status: "failure",
    reason: "file_too_large",
    guidance: expect.stringContaining("1048577"),
  });
  expect(requests.filter((route) => route.startsWith("POST"))).toEqual([
    "POST /v1/projects",
  ]);
  await writeFile(join(workspacePath, first), Buffer.alloc(1_048_576, 65));
  expect(
    await client.upload({ ...context(), destinationAction: createProposal }),
  ).toMatchObject({ status: "success" });
  expect(submissions[0].contentBase64).toHaveLength(1_398_104);
});

it.each([
  {
    target: "project",
    path: "/v1/projects",
    destination: { target: "project", ...project },
    create: { target: "project", action: "create", name: project.name },
    select: projectChoice,
    recovered: { status: "needs_input", missing: ["proposal"] },
  },
  {
    target: "proposal",
    path: `/v1/projects/${project.id}/proposals`,
    destination: { target: "proposal", projectId: project.id, ...proposal },
    create: {
      target: "proposal",
      action: "create",
      projectId: project.id,
      name: proposal.name,
    },
    select: proposalChoice,
    recovered: { status: "success", revision },
  },
])(
  "reports confirmed $target creation when local assignment fails",
  async ({ target, path, destination, create, select, recovered }) => {
    const stateFile = "state.sqlite";
    const client = await stdio(token, stateFile);
    expect(
      await client.upload({ ...context(), confirmedApiOrigin: origin }),
    ).toMatchObject({
      status: "needs_input",
      missing: ["project"],
    });
    if (target === "proposal") {
      expect(
        await client.upload({ ...context(), destinationAction: projectChoice }),
      ).toMatchObject({
        status: "needs_input",
        missing: ["proposal"],
      });
      ownedProposals = [];
    } else {
      ownedProjects = [];
    }

    const database = new DatabaseSync(join(dir, stateFile));
    try {
      database.exec(`
      CREATE TRIGGER reject_assignment BEFORE INSERT ON bindings
      BEGIN
        SELECT RAISE(ABORT, 'synthetic assignment failure');
      END;
    `);
      const before = requests.length;
      expect(
        await client.upload({ ...context(), destinationAction: create }),
      ).toEqual({
        status: "failure",
        reason: "local_state_unavailable",
        guidance: expect.stringContaining(
          "select the created destination by ID",
        ),
        createdDestination: destination,
      });
      expect(requests.slice(before)).toEqual([`GET ${path}`, `POST ${path}`]);
      expect(submissions).toHaveLength(0);
      database.exec("DROP TRIGGER reject_assignment");
    } finally {
      database.close();
    }

    expect(
      await client.upload({ ...context(), destinationAction: select }),
    ).toMatchObject(recovered);
    expect(
      requests.filter((request) => request === `POST ${path}`),
    ).toHaveLength(1);
  },
);

it("does not send the file for a valid token without saved proposal access", async () => {
  const client = await stdio();
  await assign(client);
  override = (req, res) => {
    if (req.headers.authorization !== "Bearer synthetic_other_owner")
      return false;
    problem(res, 404, "NOT_FOUND");
    return true;
  };
  const other = await stdio("synthetic_other_owner");
  const count = requests.length;
  expect(
    await other.upload({ ...context(), confirmedApiOrigin: origin }),
  ).toMatchObject({ status: "failure", reason: "saved_proposal_inaccessible" });
  expect(requests.slice(count)).toEqual([
    `GET /v1/projects/${project.id}/proposals`,
  ]);
  expect(await client.upload(context())).toMatchObject({ status: "success" });
});

it("reports a rejected credential separately from a transient destination read", async () => {
  const client = await stdio();
  await assign(client);
  const rejected = await stdio("synthetic_revoked");
  expect(
    await rejected.upload({ ...context(), confirmedApiOrigin: origin }),
  ).toMatchObject({ status: "failure", reason: "credential_rejected" });
  override = (_req, res) => {
    res.destroy();
    return true;
  };
  expect(await client.upload(context())).toMatchObject({
    status: "failure",
    reason: "destination_lookup_failed",
  });
  expect(submissions).toHaveLength(1);
});

it("classifies definitive problems and uncertain writes without replay", async () => {
  const client = await stdio();
  ownedProjects = [];
  const input = {
    ...context(),
    confirmedApiOrigin: origin,
    destinationAction: {
      target: "project",
      action: "create",
      name: "payments",
    },
  };
  override = (req, res) => {
    if (req.method !== "POST") return false;
    problem(res, 409, "PROJECT_NAME_EXISTS");
    return true;
  };
  expect(await client.upload(input)).toMatchObject({
    status: "failure",
    reason: "project_name_exists",
  });
  override = (req, res) => {
    if (req.method !== "POST") return false;
    res.destroy();
    return true;
  };
  expect(await client.upload(input)).toMatchObject({
    status: "uncertain",
    stage: "create_project",
    guidance: expect.stringContaining("may have succeeded"),
  });
  expect(requests.filter((route) => route.startsWith("POST"))).toEqual([
    "POST /v1/projects",
    "POST /v1/projects",
  ]);
  override = undefined;
  ownedProjects = [project];
  await assign(client);
  override = (req, res) => {
    if (req.method !== "POST") return false;
    json(res, 200, { revision });
    return true;
  };
  expect(await client.upload(context())).toMatchObject({
    status: "uncertain",
    stage: "upload",
  });
  expect(
    requests.filter((route) => route === "POST /v1/document-uploads"),
  ).toHaveLength(2);
});

it("accepts a destination response at the byte limit", async () => {
  const client = await stdio();
  override = (_req, res) => {
    const body = JSON.stringify({ projects: [project], canCreate: true });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(body.padEnd(4 * 1024 * 1024));
    return true;
  };
  expect(
    await client.upload({ ...context(), confirmedApiOrigin: origin }),
  ).toMatchObject({
    status: "needs_input",
    missing: ["project"],
    choice: { options: [project], canCreate: true },
  });
});

it.each([
  {
    method: "GET",
    status: 200,
    media: "application/json",
    result: { status: "failure", reason: "destination_lookup_failed" },
  },
  {
    method: "POST",
    status: 409,
    media: "application/problem+json",
    result: { status: "uncertain", stage: "create_project" },
  },
])(
  "aborts an oversized chunked $method response",
  async ({ method, status, media, result }) => {
    const client = await stdio();
    ownedProjects = [];
    let disconnected: Promise<unknown> | undefined;
    override = (req, res) => {
      if (req.method !== method) return false;
      disconnected = once(res, "close");
      res.writeHead(status, { "content-type": media });
      res.write(Buffer.alloc(4 * 1024 * 1024, 0x20));
      res.write(" ");
      return true;
    };

    expect(
      await client.upload({
        ...context(),
        confirmedApiOrigin: origin,
        destinationAction: {
          target: "project",
          action: "create",
          name: project.name,
        },
      }),
    ).toMatchObject(result);
    expect(disconnected).toBeDefined();
    await disconnected;
    expect(requests).toEqual(
      method === "GET"
        ? ["GET /v1/projects"]
        : ["GET /v1/projects", "POST /v1/projects"],
    );
  },
);

it("replaces a stale project-bound proposal prompt without writing", async () => {
  const client = await stdio();
  expect(
    await client.upload({
      ...context(),
      confirmedApiOrigin: origin,
      destinationAction: projectChoice,
    }),
  ).toMatchObject({
    status: "needs_input",
    missing: ["proposal"],
    choice: { projectId: project.id },
  });
  expect(
    await client.upload({
      ...context(),
      destinationAction: {
        target: "proposal",
        action: "create",
        projectId: otherProject.id,
        name: "Refunds",
      },
    }),
  ).toMatchObject({
    status: "needs_input",
    missing: ["proposal"],
    choice: { projectId: project.id },
  });
  expect(requests.every((request) => request.startsWith("GET"))).toBe(true);
});

it("rejects out-of-workspace paths, nonregular files and invalid UTF-8 before content dispatch", async () => {
  const client = await stdio();
  await assign(client);
  const outside = join(dir, "outside.md");
  await writeFile(outside, "outside");
  await symlink(outside, join(workspacePath, "alias.md"));
  expect(await client.upload(context("alias.md"))).toMatchObject({
    status: "failure",
    reason: "file_outside_workspace",
  });
  expect(await client.upload(context("../outside.md"))).toMatchObject({
    status: "failure",
    reason: "file_outside_workspace",
  });
  expect(await client.upload(context(planningFolderPath))).toMatchObject({
    status: "failure",
    reason: "file_not_regular",
  });
  await writeFile(join(workspacePath, first), Buffer.from([0xc0, 0x80]));
  expect(await client.upload(context())).toMatchObject({
    status: "failure",
    reason: "invalid_markdown_utf8",
  });
  expect(submissions).toHaveLength(1);
});

it("shares a new key across overlapping calls and does not infer a lost key from names or bytes", async () => {
  const firstChat = await stdio();
  await assign(firstChat);
  const secondChat = await stdio();
  expect(
    await secondChat.upload({ ...context(), confirmedApiOrigin: origin }),
  ).toMatchObject({ status: "success" });
  const [a, b] = await Promise.all([
    firstChat.upload(context(nested)),
    secondChat.upload(context(nested)),
  ]);
  expect([a.status, b.status]).toEqual(["success", "success"]);
  expect(submissions[2].documentKey).toBe(submissions[3].documentKey);
  const clean = await stdio(token, "clean.sqlite");
  await assign(clean, nested);
  expect(submissions[4].documentKey).not.toBe(submissions[2].documentKey);
});

it("uses the explicitly validated nested feature folder over a saved ancestor", async () => {
  const client = await stdio();
  const ancestor = "docs/planning";
  const nestedProposal = {
    ...proposal,
    id: "019b4a1c-83d0-7000-8000-000000000012",
    name: "Nested feature",
  };
  ownedProposals.push(nestedProposal);
  const original = { ...context(), planningFolderPath: ancestor };
  await client.upload({
    ...original,
    confirmedApiOrigin: origin,
    destinationAction: projectChoice,
  });
  expect(
    await client.upload({ ...original, destinationAction: proposalChoice }),
  ).toMatchObject({ status: "success" });

  expect(await client.upload({ workspacePath, filePath: nested })).toEqual({
    status: "needs_input",
    missing: ["planningFolderPath"],
  });
  expect(await client.upload(context(nested))).toMatchObject({
    status: "needs_input",
    missing: ["proposal"],
  });
  // Return the receipt for the explicitly selected proposal.
  override = async (req, res) => {
    if (req.method !== "POST") return false;
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body: Wire = JSON.parse(Buffer.concat(chunks).toString());
    submissions.push(body);
    json(res, 200, {
      project,
      proposal: nestedProposal,
      filename: body.filename,
      worktree: { label: body.worktreeLabel, shortId: "mock-id" },
      revision,
    });
    return true;
  };
  expect(
    await client.upload({
      ...context(nested),
      destinationAction: { ...proposalChoice, id: nestedProposal.id },
    }),
  ).toMatchObject({ status: "success", proposal: nestedProposal });
  expect(submissions.map(({ proposalId }) => proposalId)).toEqual([
    proposal.id,
    nestedProposal.id,
  ]);
});

it("cancels before dispatch and treats cancellation after a POST as uncertain", async () => {
  const controller = new AbortController();
  const request = {
    path: "/v1/document-uploads",
    schema: z.object({}),
    write: { stage: "upload" as const, body: {} },
  };
  const stopped = new AbortController();
  stopped.abort();
  expect(
    await new ApiClient(origin, token, stopped.signal).request(request),
  ).toMatchObject({ status: "failure", reason: "canceled" });
  expect(requests).toEqual([]);

  override = (_req) => {
    controller.abort();
    return true;
  };
  expect(
    await new ApiClient(origin, token, controller.signal).request(request),
  ).toMatchObject({ status: "uncertain", stage: "upload" });
  expect(requests).toEqual(["POST /v1/document-uploads"]);
});

it("does not follow a redirect from the confirmed API endpoint", async () => {
  const alternate = await fixtureApi();
  const client = await stdio();
  await assign(client);
  override = (req, res) => {
    if (req.method !== "POST") return false;
    res.writeHead(307, { location: `${alternate}/redirected` }).end();
    return true;
  };
  const count = requests.length;
  expect(await client.upload(context())).toMatchObject({
    status: "uncertain",
    stage: "upload",
  });
  expect(requests.slice(count)).toEqual([
    `GET /v1/projects/${project.id}/proposals`,
    "POST /v1/document-uploads",
  ]);
});
