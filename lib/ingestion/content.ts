import * as cheerio from "cheerio";
import { createHash } from "node:crypto";

export type ExtractedPage = {
  title?: string;
  text: string;
  metadata: Record<string, string>;
};

export function extractContent(html: string): ExtractedPage {
  const $ = cheerio.load(html);
  $(
    "script, style, noscript, nav, footer, header, aside, form, svg, iframe",
  ).remove();
  const title = $("title").first().text().trim() || undefined;
  const description = $("meta[name='description']").attr("content")?.trim();
  const text = $("main, article").first().text() || $("body").text();
  return {
    title,
    text: cleanText(text),
    metadata: description ? { description } : {},
  };
}

export function cleanText(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/\u00a0/g, " ")
    .trim();
}

export function chunkText(text: string, size = 1200, overlap = 180): string[] {
  const words = text.split(" ").filter(Boolean);
  const chunks: string[] = [];
  for (
    let start = 0;
    start < words.length;
    start += Math.max(1, size - overlap)
  ) {
    const chunk = words.slice(start, start + size).join(" ");
    if (chunk) chunks.push(chunk);
    if (start + size >= words.length) break;
  }
  return chunks;
}

export function contentHash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
