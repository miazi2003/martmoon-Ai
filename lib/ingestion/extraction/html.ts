import * as cheerio from "cheerio";
import { cleanText } from "../content";
import { classifyStructuredData, parseJsonLd } from "./structured-data";
import { contentQuality } from "./quality";
import type { ExtractedPage } from "./types";

const MAX_METADATA_VALUE = 2_000;
const clip = (value: string | undefined) => value?.trim().slice(0, MAX_METADATA_VALUE);

export function extractHtmlContent(html: string, baseUrl = "https://example.invalid/"): ExtractedPage {
  const $ = cheerio.load(html);
  const title = clip($("title").first().text());
  const description = clip($("meta[name='description']").attr("content"));
  const openGraph: Record<string, string> = {};
  $("meta[property^='og:'], meta[name^='twitter:']").each((_, el) => {
    const key = $(el).attr("property") || $(el).attr("name");
    const value = clip($(el).attr("content"));
    if (key && value) openGraph[key] = value;
  });
  const headings = $("h1,h2,h3").map((_, el) => cleanText($(el).text())).get().filter(Boolean).slice(0, 50);
  const structured = classifyStructuredData(parseJsonLd($("script[type='application/ld+json']").map((_, el) => $(el).text()).get()));
  $("script,style,noscript,nav,footer,header,aside,form,svg,iframe").remove();
  const text = cleanText($("main,article").first().text() || $("body").text());
  const feeds = $("link[rel='alternate']").map((_, el) => {
    const type = ($(el).attr("type") || "").toLowerCase();
    const href = $(el).attr("href");
    return href && (type.includes("rss") || type.includes("atom")) ? new URL(href, baseUrl).toString() : null;
  }).get().filter((value): value is string => !!value);
  return { title, description, headings, text, metadata: { openGraph, ...structured, feeds }, quality: contentQuality(text, headings) };
}
