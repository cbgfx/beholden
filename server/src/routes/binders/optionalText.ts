import { z } from "zod";

export function optionalText(max = 200_000, preserveWhitespace = false) {
  return z.string().max(max).nullable().optional().transform((value) => {
    if (value == null) return value;
    const trimmed = value.trim();
    return trimmed ? (preserveWhitespace ? value : trimmed) : null;
  });
}
