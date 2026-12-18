import { expect, it } from "vitest";
import { identity } from "../../src/config.js";

it("rejects missing versions and unrelated package identities", () => {
  expect(identity.safeParse({ name: "parallax-mcp" }).success).toBe(false);
  expect(identity.safeParse({ name: "other", version: "1" }).success).toBe(
    false,
  );
});
