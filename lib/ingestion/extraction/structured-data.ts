import type { StructuredRecord } from "./types";

const MAX_JSON_LD_BLOCK = 100_000;
const MAX_RECORDS = 20;

function records(value: unknown): StructuredRecord[] {
  if (Array.isArray(value)) return value.filter((item): item is StructuredRecord => !!item && typeof item === "object").slice(0, MAX_RECORDS);
  return value && typeof value === "object" ? [value as StructuredRecord] : [];
}

export function parseJsonLd(rawBlocks: string[]): StructuredRecord[] {
  const output: StructuredRecord[] = [];
  for (const raw of rawBlocks.slice(0, MAX_RECORDS)) {
    if (raw.length > MAX_JSON_LD_BLOCK) continue;
    try {
      const parsed = JSON.parse(raw);
      for (const item of records(parsed)) {
        if (output.length >= MAX_RECORDS) return output;
        output.push(item);
      }
    } catch {
      // Malformed structured data must not abort page extraction.
    }
  }
  return output;
}

export function classifyStructuredData(data: StructuredRecord[]) {
  const types = (item: StructuredRecord) => {
    const value = item["@type"];
    return Array.isArray(value) ? value : [value];
  };
  return {
    jsonLd: data,
    product: data.filter((item) => types(item).includes("Product")),
    article: data.filter((item) => types(item).some((type) => ["Article", "NewsArticle", "BlogPosting"].includes(String(type)))),
  };
}
