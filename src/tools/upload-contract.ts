import { isAbsolute } from "node:path";
import { z } from "zod";

const resourceId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const apiId = z.uuidv7().regex(/^[0-9a-f-]+$/);
const text = z
  .string()
  .min(1)
  .refine((value) => !value.includes("\0"));
export const displayName = text.refine(
  (value) => Buffer.byteLength(value) <= 255,
);
const createName = text.refine((value) => {
  const name = value.normalize("NFC").trim();
  return name.length > 0 && Buffer.byteLength(name) <= 255;
});
const relativePath = text.refine((value) => !isAbsolute(value));
export const destination = z.strictObject({ id: apiId, name: displayName });
export const uploadInput = z.strictObject({
  workspacePath: text.refine(isAbsolute).optional(),
  filePath: relativePath.optional(),
  planningFolderPath: relativePath.optional(),
  confirmedApiOrigin: text.optional(),
  destinationAction: z
    .union([
      z.strictObject({
        target: z.literal("project"),
        action: z.literal("select"),
        id: apiId,
      }),
      z.strictObject({
        target: z.literal("project"),
        action: z.literal("create"),
        name: createName,
      }),
      z.strictObject({
        target: z.literal("proposal"),
        action: z.literal("select"),
        id: apiId,
        projectId: apiId,
      }),
      z.strictObject({
        target: z.literal("proposal"),
        action: z.literal("create"),
        name: createName,
        projectId: apiId,
      }),
    ])
    .optional(),
});

export const revision = z
  .strictObject({
    id: apiId,
    number: z.int().positive(),
    url: z.url(),
  })
  .refine(({ id, url }) => {
    const parsed = new URL(url);
    return (
      ["http:", "https:"].includes(parsed.protocol) &&
      url === `${parsed.origin}/revisions/${id}`
    );
  });
export const receipt = z.strictObject({
  project: destination,
  proposal: destination,
  filename: displayName,
  worktree: z.strictObject({ label: displayName, shortId: resourceId }),
  revision,
});
const options = { options: z.array(destination), canCreate: z.boolean() };
export const projects = z.strictObject({
  projects: z.array(destination),
  canCreate: z.boolean(),
});
export const proposals = z.strictObject({
  projectId: apiId,
  proposals: z.array(destination),
  canCreate: z.boolean(),
});
const needsInput = z.literal("needs_input");
export const writeStage = z.enum([
  "create_project",
  "create_proposal",
  "upload",
]);
const createdDestination = z.discriminatedUnion("target", [
  destination.extend({ target: z.literal("project") }),
  destination.extend({ target: z.literal("proposal"), projectId: apiId }),
]);
export type CreatedDestination = z.infer<typeof createdDestination>;

export const uploadResult = z.union([
  z.strictObject({
    status: needsInput,
    missing: z
      .array(z.enum(["workspacePath", "filePath", "planningFolderPath"]))
      .min(1),
  }),
  z.strictObject({
    status: needsInput,
    choice: z.strictObject({
      target: z.literal("api_endpoint"),
      origin: z.string(),
    }),
  }),
  z.strictObject({
    status: needsInput,
    missing: z.array(z.literal("project")).length(1),
    choice: z.strictObject(options),
  }),
  z.strictObject({
    status: needsInput,
    missing: z.array(z.literal("proposal")).length(1),
    choice: z.strictObject({ projectId: apiId, ...options }),
  }),
  receipt.extend({ status: z.literal("success") }),
  z.strictObject({
    status: z.literal("failure"),
    reason: z.string(),
    guidance: z.string(),
    createdDestination: createdDestination.optional(),
  }),
  z.strictObject({
    status: z.literal("uncertain"),
    stage: writeStage,
    guidance: z.string(),
  }),
]);
export type UploadInput = z.infer<typeof uploadInput>;
export type UploadResult = z.infer<typeof uploadResult>;
export type Destination = z.infer<typeof destination>;
export type WriteStage = z.infer<typeof writeStage>;
export type PathInput = "workspacePath" | "filePath" | "planningFolderPath";

export function failure(reason: string, guidance: string) {
  return { status: "failure" as const, reason, guidance };
}
