import * as cheerio from "cheerio";
import { SITE_BASE, normalizeNcode } from "./constants.js";
import { HttpClient, SyosetuError } from "./http.js";

/**
 * Scraping of ncode.syosetu.com novel/episode pages.
 * The official novel API exposes metadata only — no episode list and no
 * chapter text — so those two features read the public novel pages:
 *   TOC:      https://ncode.syosetu.com/{ncode}/        (?p=N, 100 eps/page)
 *   Episode:  https://ncode.syosetu.com/{ncode}/{num}/
 *   Short:    the TOC URL itself contains the body.
 */

export interface EpisodeInfo {
  number: number;
  title: string;
  /** JST with explicit offset, e.g. 2026-12-02T06:50:00+09:00 */
  updatedAt?: string;
  /** Present when the episode was revised （改稿）. */
  revisedAt?: string;
  /** Chapter/section heading （第一章 …) this episode belongs to, if any. */
  section?: string;
  url: string;
}

const DATE_RE = /(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2})/;

function toIsoJst(text: string): string | undefined {
  const m = text.match(DATE_RE);
  if (!m) return undefined;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`;
}

function cleanTitle(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function parseEpisodeNumber(href: string): number | undefined {
  const segment = href.split("?")[0].split("/").filter(Boolean).pop();
  const n = segment ? Number(segment) : NaN;
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/** Parse one TOC page. */
export function parseTocPage(html: string, ncode: string): { episodes: EpisodeInfo[]; lastPage: number; isShortStory: boolean } {
  const $ = cheerio.load(html);
  const episodes: EpisodeInfo[] = [];
  let section: string | undefined;

  $(".p-eplist").each((_i, list) => {
    $(list)
      .children()
      .each((_j, el) => {
        const $el = $(el);
        if ($el.hasClass("p-eplist__chapter")) {
          section = cleanTitle($el.text()) || undefined;
          return;
        }
        const link = $el.find("a.p-eplist__subtitle").first();
        if (!link.length) return;
        const href = link.attr("href") ?? "";
        const number = parseEpisodeNumber(href);
        if (number === undefined) return;
        const updateEl = $el.find(".p-eplist__update").first();
        const revisedTitle = updateEl.find("span[title]").first().attr("title") ?? "";
        const ep: EpisodeInfo = {
          number,
          title: cleanTitle(link.text()),
          updatedAt: updateEl.length ? toIsoJst(updateEl.text()) : undefined,
          url: `${SITE_BASE}/${ncode}/${number}/`,
        };
        const revisedAt = toIsoJst(revisedTitle);
        if (revisedAt) ep.revisedAt = revisedAt;
        if (section) ep.section = section;
        episodes.push(ep);
      });
  });

  let lastPage = 1;
  const lastHref = $("a.c-pager__item--last").first().attr("href") ?? "";
  const pMatch = lastHref.match(/[?&]p=(\d+)/);
  if (pMatch) lastPage = Number(pMatch[1]);

  // Short stories embed the body on the TOC page and have no episode list.
  const isShortStory = episodes.length === 0 && $(".p-novel__body").length > 0;
  return { episodes, lastPage, isShortStory };
}

export interface TocResult {
  episodes: EpisodeInfo[];
  /** True for one-shot short stories whose body lives at the TOC URL. */
  isShortStory: boolean;
}

/** Fetch every TOC page (100 episodes/page) and return the full episode list in order. */
export async function fetchEpisodeList(client: HttpClient, ncodeRaw: string): Promise<TocResult> {
  const ncode = normalizeNcode(ncodeRaw);
  const urlFor = (page: number) => `${SITE_BASE}/${ncode}/${page > 1 ? `?p=${page}` : ""}`;
  let firstHtml: string;
  try {
    firstHtml = await client.getText(urlFor(1));
  } catch (err) {
    if (err instanceof SyosetuError && err.status === 404) {
      throw new SyosetuError(`Novel page not found: ${urlFor(1)} (deleted or restricted?)`, 404);
    }
    throw err;
  }
  const first = parseTocPage(firstHtml, ncode);
  if (first.isShortStory) {
    const title = cleanTitle(cheerio.load(firstHtml)(".p-novel__title").first().text());
    return {
      isShortStory: true,
      episodes: [{ number: 1, title: title || ncode, url: `${SITE_BASE}/${ncode}/` }],
    };
  }

  const pages: EpisodeInfo[][] = [first.episodes];
  const pageNumbers = Array.from({ length: Math.max(0, first.lastPage - 1) }, (_v, i) => i + 2);
  // Fetch remaining pages with bounded concurrency, preserving page order.
  const CONCURRENCY = 4;
  for (let i = 0; i < pageNumbers.length; i += CONCURRENCY) {
    const batch = pageNumbers.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (page) => {
        const html = await client.getText(urlFor(page));
        return parseTocPage(html, ncode).episodes;
      }),
    );
    pages.push(...results);
  }
  const episodes = pages.flat().sort((a, b) => a.number - b.number);
  return { episodes, isShortStory: false };
}

export interface ChapterResult {
  ncode: string;
  title: string;
  novelTitle: string;
  episode: number;
  totalEpisodes?: number;
  url: string;
  isShortStoryBody: boolean;
  /**
   * Plain text: one <p> per line, ruby annotations stripped.
   * When the page has author preface/afterword blocks they are included
   * (preface first, afterword last) separated by a blank line, and also
   * exposed separately via `preface` / `afterword`.
   */
  text: string;
  /** Author's preface （前書き）, when present. */
  preface?: string;
  /** Author's afterword （後書き）, when present. */
  afterword?: string;
  /** Original inner HTML of the body (only when requested). */
  html?: string;
}

/** Parse an episode page (or a short-story TOC page). Returns undefined when no body is present. */
export function parseChapterPage(
  html: string,
  opts: { ncode: string; episode: number; url: string; includeHtml?: boolean },
): ChapterResult | undefined {
  const $ = cheerio.load(html);
  const body = $(".p-novel__body").first();
  if (!body.length) return undefined;

  const episodeTitle =
    cleanTitle($(".p-novel__title--rensai").first().text()) ||
    cleanTitle($(".p-novel__title").first().text());
  const novelTitle =
    cleanTitle($(".c-announce:not(.c-announce--note) a").first().text()) ||
    cleanTitle($("h1").first().text());

  let totalEpisodes: number | undefined;
  const numberText = $(".p-novel__number").first().text();
  const totalMatch = numberText.match(/\/\s*(\d+)/);
  if (totalMatch) totalEpisodes = Number(totalMatch[1]);

  // A body can contain up to three text blocks: an author preface
  // (.p-novel__text--preface / 前書き), the main text, and an afterword
  // (.p-novel__text--afterword / 後書き). Picking `.p-novel__text` first
  // would return only the preface when one exists.
  const extractBlock = (selection: ReturnType<typeof body.find>): string => {
    if (!selection.length) return "";
    const clone = selection.clone();
    clone.find("script, style, rt, rp").remove();
    const lines: string[] = [];
    const paragraphEls = clone.find("p");
    if (paragraphEls.length) {
      paragraphEls.each((_i, p) => {
        // A <p> containing only <br> is an intentional blank line.
        lines.push($(p).text());
      });
    } else {
      for (const line of clone.text().split("\n")) lines.push(line);
    }
    return lines.join("\n");
  };

  const preface = extractBlock(body.find(".p-novel__text--preface").first());
  const afterword = extractBlock(body.find(".p-novel__text--afterword").first());
  const mainContainer = body.find(".p-novel__text:not(.p-novel__text--preface):not(.p-novel__text--afterword)").first();
  const mainText = extractBlock(mainContainer.length ? mainContainer : body);
  if (!mainText && !preface && !afterword) return undefined;
  const text = [preface, mainText, afterword].filter(Boolean).join("\n\n");

  const result: ChapterResult = {
    ncode: opts.ncode,
    title: episodeTitle,
    novelTitle,
    episode: opts.episode,
    totalEpisodes,
    url: opts.url,
    isShortStoryBody: !$(".p-novel__number").length,
    text,
  };
  if (preface) result.preface = preface;
  if (afterword) result.afterword = afterword;
  if (opts.includeHtml) {
    // innerHTML without the stripped-node mutations above: re-load.
    result.html = $.html(body) ?? "";
  }
  return result;
}

/**
 * Fetch one episode. Episode 1 falls back to the TOC URL for short stories
 * (their /1/ URL is 404 and the body is on the TOC page).
 */
export async function fetchChapter(
  client: HttpClient,
  ncodeRaw: string,
  episode: number,
  opts?: { includeHtml?: boolean },
): Promise<ChapterResult> {
  const ncode = normalizeNcode(ncodeRaw);
  const episodeUrl = `${SITE_BASE}/${ncode}/${episode}/`;
  try {
    const html = await client.getText(episodeUrl);
    const parsed = parseChapterPage(html, { ncode, episode, url: episodeUrl, includeHtml: opts?.includeHtml });
    if (parsed) return parsed;
  } catch (err) {
    if (!(err instanceof SyosetuError && err.status === 404)) throw err;
    // fall through to the short-story URL for episode 1
  }
  if (episode === 1) {
    const tocUrl = `${SITE_BASE}/${ncode}/`;
    let html: string;
    try {
      html = await client.getText(tocUrl);
    } catch (err) {
      if (err instanceof SyosetuError && err.status === 404) {
        throw new SyosetuError(`Novel not found: ${tocUrl}`, 404);
      }
      throw err;
    }
    const parsed = parseChapterPage(html, { ncode, episode, url: tocUrl, includeHtml: opts?.includeHtml });
    if (parsed) return parsed;
    throw new SyosetuError(`Episode 1 not found for ${ncode} (the novel may be a serial whose first episode is unavailable)`);
  }
  throw new SyosetuError(`Episode ${episode} not found for ${ncode}: ${episodeUrl}`, 404);
}
