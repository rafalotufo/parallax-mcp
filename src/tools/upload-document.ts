import { createHash } from "node:crypto";
import { dirname } from "node:path";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ApiClient, canceled, savedProposalFailure } from "../api/client.js";
import { developmentOrigin, type Runtime } from "../config.js";
import { LocalState } from "../documents/local-state.js";
import {
  featureFolder,
  inspectFile,
  readFile,
} from "../documents/selected-file.js";
import {
  type CreatedDestination,
  destination,
  failure,
  type PathInput,
  projects,
  proposals,
  receipt,
  type UploadInput,
  type UploadResult,
  uploadInput,
  uploadResult,
} from "./upload-contract.js";

const createdProject = z.strictObject({ project: destination });
const createdProposal = z.strictObject({
  projectId: destination.shape.id,
  proposal: destination,
});
const utf8 = new TextDecoder("utf-8", { fatal: true });

function choiceUnavailable() {
  return failure(
    "destination_choice_unavailable",
    "Choose an available destination from the current API options.",
  );
}

function saveCreatedAssignment(
  state: LocalState,
  binding: string[],
  createdDestination: CreatedDestination,
) {
  try {
    state.save(binding, createdDestination.id);
  } catch {
    return {
      ...failure(
        "local_state_unavailable",
        "The API confirmed creation. Restore access to local Parallax MCP state, then select the created destination by ID in a new call.",
      ),
      createdDestination,
    };
  }
}

function createUpload(runtime: Runtime) {
  let confirmedOrigin: string | undefined;
  const state = new LocalState(runtime.statePath);
  return async (
    input: UploadInput,
    signal: AbortSignal,
  ): Promise<UploadResult> => {
    if (signal.aborted) return canceled();
    if (!runtime.token) {
      return failure(
        "credential_missing",
        "Configure com.parallax.mcp.pat in Keychain Access and start a fresh Codex session using the Parallax MCP launcher.",
      );
    }
    const missing: PathInput[] = [];
    if (!input.workspacePath) missing.push("workspacePath");
    if (!input.filePath) missing.push("filePath");
    if (!input.workspacePath || !input.filePath)
      return { status: "needs_input", missing };

    const file = await inspectFile(input.workspacePath, input.filePath);
    if ("status" in file) return file;
    const folder = input.planningFolderPath
      ? await featureFolder(file, input.planningFolderPath)
      : null;
    if (input.planningFolderPath && folder === null) {
      return failure(
        "invalid_planning_folder",
        "Choose a directory inside the opened workspace that contains the selected file.",
      );
    }

    const endpoint = await runtime.resolveEndpoint(signal);
    if (signal.aborted) return canceled();
    const origin = developmentOrigin(endpoint);
    if (endpoint === null || (origin && origin !== confirmedOrigin))
      confirmedOrigin = undefined;
    if (!origin) {
      return failure(
        "api_endpoint_unavailable",
        "Start the API in the launcher-configured Parallax worktree and check its development status.",
      );
    }
    if (input.confirmedApiOrigin === origin) confirmedOrigin = origin;
    if (
      confirmedOrigin !== origin ||
      (input.confirmedApiOrigin !== undefined &&
        input.confirmedApiOrigin !== origin)
    )
      return {
        status: "needs_input",
        choice: { target: "api_endpoint", origin },
      };

    const api = new ApiClient(origin, runtime.token, signal);
    const action = input.destinationAction;
    const projectBinding = ["project", file.workspace];
    let projectId = state.get(projectBinding);
    if (!projectId) {
      const result = await api.request({
        path: "/v1/projects",
        schema: projects,
      });
      if (result.status !== "ok") return result;
      const { projects: options, canCreate } = result.value;
      if (action?.target !== "project")
        return {
          status: "needs_input",
          missing: ["project"],
          choice: { options, canCreate },
        };
      if (action.action === "select") {
        if (!options.some(({ id }) => id === action.id))
          return choiceUnavailable();
        projectId = action.id;
        state.save(projectBinding, projectId);
      } else {
        if (!canCreate) return choiceUnavailable();
        const checked = await readFile(file, false);
        if (!Buffer.isBuffer(checked)) return checked;
        const created = await api.request({
          path: "/v1/projects",
          schema: createdProject,
          write: { stage: "create_project", body: { name: action.name } },
        });
        if (created.status !== "ok") return created;
        const saveFailure = saveCreatedAssignment(state, projectBinding, {
          ...created.value.project,
          target: "project",
        });
        if (saveFailure) return saveFailure;
        projectId = created.value.project.id;
      }
    }

    const proposalPath = `/v1/projects/${projectId}/proposals`;
    const parent = dirname(file.filePath);
    const proposalBinding = [
      "proposal",
      file.workspace,
      projectId,
      folder ?? parent,
    ];
    let proposalId = state.get(proposalBinding);
    if (folder === null && !proposalId)
      return { status: "needs_input", missing: ["planningFolderPath"] };

    if (
      !proposalId ||
      (action?.target === "proposal" && action.projectId !== projectId)
    ) {
      const result = await api.request({
        path: proposalPath,
        schema: proposals,
        validate: (value) => value.projectId === projectId,
      });
      if (result.status !== "ok") return result;
      const { proposals: options, canCreate } = result.value;
      if (action?.target !== "proposal" || action.projectId !== projectId) {
        return {
          status: "needs_input",
          missing: ["proposal"],
          choice: { projectId, options, canCreate },
        };
      }
      if (action.action === "select") {
        if (!options.some(({ id }) => id === action.id))
          return choiceUnavailable();
        proposalId = action.id;
        state.save(proposalBinding, proposalId);
      } else {
        if (!canCreate) return choiceUnavailable();
        const checked = await readFile(file, false);
        if (!Buffer.isBuffer(checked)) return checked;
        const created = await api.request({
          path: proposalPath,
          schema: createdProposal,
          validate: (value) => value.projectId === projectId,
          write: { stage: "create_proposal", body: { name: action.name } },
        });
        if (created.status !== "ok") return created;
        const saveFailure = saveCreatedAssignment(state, proposalBinding, {
          ...created.value.proposal,
          target: "proposal",
          projectId,
        });
        if (saveFailure) return saveFailure;
        proposalId = created.value.proposal.id;
      }
    }

    const eligible = await api.request({
      path: proposalPath,
      schema: proposals,
      validate: (value) => value.projectId === projectId,
      savedProposal: true,
    });
    if (eligible.status !== "ok") return eligible;
    if (!eligible.value.proposals.some(({ id }) => id === proposalId))
      return savedProposalFailure();

    const bytes = await readFile(file, true);
    if (!Buffer.isBuffer(bytes)) return bytes;
    try {
      utf8.decode(bytes);
    } catch {
      return failure(
        "invalid_markdown_utf8",
        "Save the selected file as UTF-8 and try again.",
      );
    }
    if (signal.aborted) return canceled();
    const documentKey = state.stableId([
      "document",
      file.workspace,
      projectId,
      proposalId,
      file.filePath,
    ]);
    const worktreeId = state.stableId(["worktree", file.workspace]);
    const result = await api.request({
      path: "/v1/document-uploads",
      schema: receipt,
      validate: (value) =>
        value.project.id === projectId &&
        value.proposal.id === proposalId &&
        value.filename === file.filename,
      write: {
        stage: "upload",
        body: {
          projectId,
          proposalId,
          documentKey,
          filename: file.filename,
          worktreeId,
          worktreeLabel: file.label,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          contentBase64: bytes.toString("base64"),
        },
      },
    });
    return result.status === "ok"
      ? { status: "success", ...result.value }
      : result;
  };
}

export function registerUpload(server: McpServer, runtime: Runtime) {
  const upload = createUpload(runtime);
  server.registerTool(
    "upload_document",
    {
      description:
        "Upload one explicitly selected Markdown file to Parallax and return its exact revision URL. Ask the engineer to resolve ambiguous paths, confirm the API endpoint, and make destination choices. Repeat the selected context on follow-up calls. This can create projects, proposals, and revisions. Do not automatically retry uncertain writes.",
      inputSchema: uploadInput,
      outputSchema: uploadResult,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (input, context) => {
      let result: UploadResult;
      try {
        result = await upload(input, context.mcpReq.signal);
      } catch {
        result = failure(
          "local_state_unavailable",
          "Check access to the local Parallax MCP state directory before initiating a new upload.",
        );
      }
      return {
        structuredContent: result,
        content: [{ type: "text", text: JSON.stringify(result) }],
      };
    },
  );
}
