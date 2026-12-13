import { z } from "zod";

export const authSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(80).optional(),
});
export const websiteSchema = z.object({
  name: z.string().trim().min(1).max(100),
  url: z.string().trim().url().max(2_000),
});
