import { Agent, type IncomingMessage, request } from "node:http";
import { z } from "zod";
import { failure, type WriteStage } from "../tools/upload-contract.js";

const statusCodes: Record<number, readonly string[]> = {
  400: [
    "INVALID_REQUEST",
    "INVALID_CREDENTIAL_HEADERS",
    "INVALID_MARKDOWN_BASE64",
    "UPLOAD_DIGEST_MISMATCH",
    "INVALID_MARKDOWN_UTF8",
  ],
  401: ["AUTHENTICATION_REQUIRED"],
  403: ["REQUEST_FORBIDDEN"],
  404: ["NOT_FOUND"],
  409: ["PROJECT_NAME_EXISTS", "PROPOSAL_NAME_EXISTS"],
  413: ["BODY_TOO_LARGE", "MARKDOWN_TOO_LARGE"],
  415: ["UNSUPPORTED_MEDIA_TYPE"],
  429: ["RATE_LIMIT", "IP_RATE_LIMIT", "IDENTITY_RATE_LIMIT"],
  503: ["CREDENTIAL_VERIFICATION_UNAVAILABLE", "WRITE_NOT_COMMITTED"],
};
const uploadOnlyCodes = new Set([
  "INVALID_MARKDOWN_BASE64",
  "UPLOAD_DIGEST_MISMATCH",
  "INVALID_MARKDOWN_UTF8",
  "MARKDOWN_TOO_LARGE",
]);
const problem = z.object({
  title: z.string().min(1),
  status: z.int(),
  code: z.string(),
  detail: z.string(),
});
const mappedFailures = new Map([
  [
    "CREDENTIAL_VERIFICATION_UNAVAILABLE",
    failure(
      "credential_verification_unavailable",
      "Retry in a new call when the development API can verify credentials.",
    ),
  ],
  [
    "WRITE_NOT_COMMITTED",
    failure(
      "write_not_committed",
      "The API confirmed the write did not commit. Start a new call when ready.",
    ),
  ],
  [
    "AUTHENTICATION_REQUIRED",
    failure(
      "credential_rejected",
      "Check the current local PAT, configure a valid token in Keychain and start a fresh session.",
    ),
  ],
  [
    "INVALID_CREDENTIAL_HEADERS",
    failure(
      "credential_rejected",
      "Check the local PAT configuration and start a fresh session.",
    ),
  ],
  [
    "PROJECT_NAME_EXISTS",
    failure(
      "project_name_exists",
      "Choose a new confirmed project name or explicitly select an existing project in a later call.",
    ),
  ],
  [
    "PROPOSAL_NAME_EXISTS",
    failure(
      "proposal_name_exists",
      "Choose a new confirmed proposal name or explicitly select an existing proposal in a later call.",
    ),
  ],
  [
    "INVALID_MARKDOWN_UTF8",
    failure(
      "invalid_markdown_utf8",
      "Save the selected file as UTF-8 and try again.",
    ),
  ],
  [
    "BODY_TOO_LARGE",
    failure(
      "request_body_too_large",
      "Reduce the upload request to at most 1,572,864 bytes.",
    ),
  ],
  [
    "MARKDOWN_TOO_LARGE",
    failure(
      "markdown_too_large",
      "Reduce the Markdown file to at most 1,048,576 bytes.",
    ),
  ],
]);

function readFailure() {
  return failure(
    "destination_lookup_failed",
    "Check that the development API is available and try again.",
  );
}

export function savedProposalFailure() {
  return failure(
    "saved_proposal_inaccessible",
    "The current token cannot access the saved proposal. Check that the local token belongs to its owner.",
  );
}

export function canceled() {
  return failure("canceled", "Start a new upload when ready.");
}

function unknownWrite(stage: WriteStage) {
  const operation =
    stage === "upload"
      ? "upload"
      : stage === "create_project"
        ? "project creation"
        : "proposal creation";
  return {
    status: "uncertain" as const,
    stage,
    guidance: `The ${operation} may have succeeded. No replay was attempted.`,
  };
}

type RequestOptions<T> = {
  path: string;
  schema: z.ZodType<T>;
  validate?: (value: T) => boolean;
  savedProposal?: boolean;
  write?: { stage: WriteStage; body: object };
};

// An explicit agent keeps the PAT on loopback even if Node's global agent uses a proxy.
const directAgent = new Agent();

const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

async function responseJson(response: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of response) {
    bytes += chunk.length;
    if (bytes > MAX_RESPONSE_BYTES) {
      response.destroy();
      throw new Error("API response exceeds the byte limit");
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks, bytes).toString("utf8"));
}

export class ApiClient {
  constructor(
    private readonly origin: string,
    private readonly token: string,
    private readonly signal: AbortSignal,
  ) {}

  async request<T>({
    path,
    schema,
    validate,
    savedProposal,
    write,
  }: RequestOptions<T>) {
    if (this.signal.aborted) return canceled();
    const expected = write && write.stage !== "upload" ? 201 : 200;
    const signal = AbortSignal.any([this.signal, AbortSignal.timeout(10_000)]);
    try {
      const body = write ? JSON.stringify(write.body) : undefined;
      const response = await new Promise<IncomingMessage>((resolve, reject) => {
        const call = request(
          `${this.origin}${path}`,
          {
            agent: directAgent,
            method: write ? "POST" : "GET",
            headers: {
              authorization: `Bearer ${this.token}`,
              accept: "application/json, application/problem+json",
              ...(body === undefined
                ? {}
                : {
                    "content-type": "application/json",
                    "content-length": Buffer.byteLength(body),
                  }),
            },
            signal,
          },
          resolve,
        );
        call.on("error", reject);
        call.end(body);
      });
      const mediaType = response.headers["content-type"]
        ?.split(";")[0]
        ?.trim()
        .toLowerCase();
      const status = response.statusCode ?? 0;
      if (status === expected && mediaType === "application/json") {
        const result = schema.safeParse(await responseJson(response));
        if (
          !signal.aborted &&
          result.success &&
          (!validate || validate(result.data))
        ) {
          return { status: "ok" as const, value: result.data };
        }
      } else if (mediaType === "application/problem+json") {
        const parsed = problem.safeParse(await responseJson(response));
        if (
          !signal.aborted &&
          parsed.success &&
          parsed.data.status === status
        ) {
          const { code } = parsed.data;
          const validConflict =
            (code === "PROJECT_NAME_EXISTS" &&
              write?.stage === "create_project") ||
            (code === "PROPOSAL_NAME_EXISTS" &&
              write?.stage === "create_proposal");
          if (
            statusCodes[status]?.includes(code) &&
            (status !== 409 || validConflict) &&
            (!uploadOnlyCodes.has(code) || write?.stage === "upload") &&
            (code !== "WRITE_NOT_COMMITTED" || write !== undefined)
          ) {
            if (savedProposal && (status === 403 || status === 404))
              return savedProposalFailure();
            const mapped = mappedFailures.get(code);
            if (mapped) return mapped;
            return write
              ? failure(
                  "api_request_rejected",
                  "The API rejected the request. Verify the selected file and destination before trying again.",
                )
              : readFailure();
          }
        }
      } else {
        response.destroy();
      }
    } catch {
      // The API may have committed a write even if its response could not be read.
    }
    return write
      ? unknownWrite(write.stage)
      : this.signal.aborted
        ? canceled()
        : readFailure();
  }
}
