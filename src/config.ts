import { z } from "zod";

export const identity = z.object({
  name: z.literal("parallax-mcp"),
  version: z.string().trim().min(1),
});
