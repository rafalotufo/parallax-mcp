import {
  mkdir,
  mkdtemp,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  inspectFile,
  markdownLimit,
  readFile,
} from "../../src/documents/selected-file.js";

const hooks = vi.hoisted(() => ({
  onOpen: undefined as
    | ((handle: import("node:fs/promises").FileHandle) => Promise<void>)
    | undefined,
}));

vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof import("node:fs/promises")>();
  const open: typeof fs.open = async (...args) => {
    const handle = await fs.open(...args);
    await hooks.onOpen?.(handle);
    return handle;
  };
  return { ...fs, open };
});

let root: string;
let workspace: string;
let filename: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "parallax-file-"));
  workspace = join(root, "workspace");
  filename = join(workspace, "brief.md");
  await mkdir(workspace);
  await writeFile(filename, "# Brief\n");
});

afterEach(async () => {
  hooks.onOpen = undefined;
  await rm(root, { recursive: true, force: true });
});

async function selected() {
  const file = await inspectFile(workspace, "brief.md");
  if ("status" in file) throw new Error(file.reason);
  return file;
}

it("limits reads when a verified file grows after checking its size", async () => {
  const file = await selected();
  let bytesRequested = 0;
  hooks.onOpen = async (handle) => {
    const read = handle.read.bind(handle);
    handle.read = (async (
      buffer: Buffer,
      offset: number,
      length: number,
      position: number,
    ) => {
      await writeFile(filename, Buffer.alloc(markdownLimit + 12, 65));
      bytesRequested += length;
      return read(buffer, offset, length, position);
    }) as typeof handle.read;
  };
  expect(await readFile(file, true)).toMatchObject({
    status: "failure",
    reason: "file_too_large",
  });
  expect(bytesRequested).toBe(markdownLimit + 1);
});

it("rejects a file replaced with an escaping path after open without reading the handle", async () => {
  const file = await selected();
  const outside = join(root, "outside.md");
  await writeFile(outside, "outside");
  const readSpy = vi.fn();
  hooks.onOpen = async (handle) => {
    await rename(filename, join(workspace, "old.md"));
    await symlink(outside, filename);
    handle.read = readSpy as typeof handle.read;
  };
  expect(await readFile(file, true)).toMatchObject({
    status: "failure",
    reason: "file_outside_workspace",
  });
  expect(readSpy).not.toHaveBeenCalled();
});
