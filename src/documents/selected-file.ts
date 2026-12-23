import { constants } from "node:fs";
import { lstat, open, realpath, stat } from "node:fs/promises";
import {
  basename,
  isAbsolute,
  normalize,
  relative,
  resolve,
  sep,
} from "node:path";
import { displayName, failure } from "../tools/upload-contract.js";

export const markdownLimit = 1_048_576;
type LocalFailure = ReturnType<typeof failure>;

export function contains(root: string, path: string) {
  const part = relative(root, path);
  return !isAbsolute(part) && part !== ".." && !part.startsWith(`..${sep}`);
}

function outside() {
  return failure(
    "file_outside_workspace",
    "Choose a file that resolves inside the opened workspace.",
  );
}

function unreadable() {
  return failure(
    "file_unreadable",
    "Check the selected file permissions and choose a readable file.",
  );
}

function notRegular() {
  return failure("file_not_regular", "Choose a readable regular file.");
}

function oversize(bytes: number) {
  return failure(
    "file_too_large",
    `The selected file is ${bytes} bytes or larger. Reduce it to at most ${markdownLimit} bytes.`,
  );
}

export async function inspectFile(
  workspacePath: string,
  requestedPath: string,
) {
  const filePath = normalize(requestedPath).replace(/\/$/, "");
  const workspace = resolve(workspacePath);
  const path = `${workspace}${sep}${requestedPath}`;
  if (!contains(workspace, resolve(path))) return outside();
  try {
    const root = await realpath(workspace);
    const target = await realpath(path);
    if (!contains(root, target)) return outside();
    const info = await lstat(target, { bigint: true });
    if (!info.isFile()) return notRegular();
    const filename = basename(filePath);
    const label = basename(workspace);
    if (
      !displayName.safeParse(filename).success ||
      !displayName.safeParse(label).success
    ) {
      return failure(
        "invalid_display_name",
        "Use a filename and workspace basename of 1–255 UTF-8 bytes.",
      );
    }
    return { root, workspace, path, filePath, filename, label };
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? failure(
          "file_missing",
          "Choose an existing file in the opened workspace.",
        )
      : unreadable();
  }
}

export type SelectedFile = Exclude<
  Awaited<ReturnType<typeof inspectFile>>,
  LocalFailure
>;

export async function featureFolder(file: SelectedFile, requestedPath: string) {
  const folder = resolve(file.workspace, requestedPath);
  if (!contains(file.workspace, folder)) return null;
  try {
    const target = await realpath(`${file.workspace}${sep}${requestedPath}`);
    const selected = await realpath(file.path);
    return contains(file.root, target) &&
      contains(target, selected) &&
      contains(folder, file.path) &&
      (await stat(target)).isDirectory()
      ? relative(file.workspace, folder) || "."
      : null;
  } catch {
    return null;
  }
}

export async function readFile(file: SelectedFile, capture: boolean) {
  try {
    const target = await realpath(file.path);
    if (!contains(file.root, target)) return outside();
    const expected = await lstat(target, { bigint: true });
    if (!expected.isFile()) return notRegular();
    const handle = await open(
      target,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const current = await handle.stat({ bigint: true });
      if (!current.isFile()) return notRegular();
      const resolved = await realpath(file.path);
      if (!contains(file.root, resolved)) return outside();
      const named = await lstat(resolved, { bigint: true });
      if (
        resolved !== target ||
        named.dev !== current.dev ||
        named.ino !== current.ino ||
        current.dev !== expected.dev ||
        current.ino !== expected.ino
      ) {
        return failure(
          "file_changed",
          "The file was replaced during validation. Select it again.",
        );
      }
      if (current.size > markdownLimit) return oversize(Number(current.size));
      if (!capture) return Buffer.alloc(0);

      const bytes = Buffer.alloc(markdownLimit + 1);
      let length = 0;
      while (length < bytes.length) {
        const { bytesRead } = await handle.read(
          bytes,
          length,
          bytes.length - length,
          length,
        );
        if (!bytesRead) break;
        length += bytesRead;
      }
      if (length > markdownLimit) {
        const actual = await handle.stat();
        return oversize(Math.max(actual.size, length));
      }
      return bytes.subarray(0, length);
    } finally {
      await handle.close();
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT")
      return failure(
        "file_missing",
        "Choose an existing file in the opened workspace.",
      );
    return unreadable();
  }
}
