import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  getNovelByNcode,
  getNovelRankings,
  getRanking,
  searchNovels,
  type RankingPeriod,
  type SearchNovelsParams,
} from "./api.js";
import {
  BIG_GENRES,
  CONTENT_FLAGS,
  FIELD_NAMES,
  FLAG_DESCRIPTIONS,
  GENRES,
  ORDERS,
} from "./constants.js";
import type { HttpClient } from "./http.js";
import { fetchChapter, fetchEpisodeList } from "./scraper.js";

const genreListHelp = GENRES.map((g) => `${g.code}=${g.key}`).join(", ");
const bigGenreListHelp = BIG_GENRES.map((g) => `${g.code}=${g.key}`).join(", ");

const genreInput = z.union([z.number().int(), z.enum(GENRES.map((g) => g.key) as [string, ...string[]])]);
const bigGenreInput = z.union([
  z.number().int(),
  z.enum(BIG_GENRES.map((g) => g.key) as [string, ...string[]]),
]);

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

function jsonResult(value: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

async function guard(fn: () => Promise<unknown>): Promise<ToolResult> {
  try {
    return jsonResult(await fn());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
  }
}

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

const outputLanguageInput = z
  .string()
  .optional()
  .describe(
    "Language to present the response in, e.g. \"en\", \"id\", \"zh-CN\". Syosetu content is Japanese; " +
      "when set (and not \"ja\"), results include a `translation` instruction telling the client to " +
      "translate Japanese text fields (titles, synopsis, keywords, episode titles, chapter text) into " +
      "this language when presenting them, while keeping N-codes, URLs, numbers, dates and codes unchanged.",
  );

/**
 * The server itself has no LLM, so translation happens at presentation time
 * by the MCP client model. This field instructs it to translate the
 * Japanese payload fields into the requested language while preserving
 * identifiers/numbers/dates verbatim (and keeping originals available).
 */
function translationField(outputLanguage?: string): { translation?: Record<string, unknown> } {
  const target = outputLanguage?.trim();
  if (!target || /^ja($|[-_])/i.test(target)) return {};
  return {
    translation: {
      sourceLanguage: "ja",
      targetLanguage: target,
      fieldsToTranslate: ["title", "story", "keywords", "writer", "episodes[].title", "content", "preface", "afterword", "novelTitle"],
      keepUnchanged: ["ncode", "url", "codes", "numbers", "dates", "booleans"],
      instruction:
        `Present all Japanese natural-language fields translated into ${target} (use the exact language the user is speaking if outputLanguage was not chosen). ` +
        "Keep N-codes, URLs, genre codes, points/counts and dates unchanged. Include the original Japanese title once (e.g. in parentheses) for novels/chapters so the work stays findable.",
    },
  };
}

export function registerTools(server: McpServer, client: HttpClient): void {
  server.registerTool(
    "search_novels",
    {
      title: "Search Syosetu novels",
      description:
        "Search Shosetsuka ni Naro (Syosetu) novels via the official novel API. Supports keywords, " +
        "genres, tags/content flags, popularity/ranking sort orders, length and reading-time ranges, " +
        "publication/update date ranges and more. Returns metadata only (no chapter text) — use " +
        "get_novel / get_chapter for details and content. Novel titles, stories and keywords are in Japanese.",
      inputSchema: {
        word: z.string().optional().describe("Search keyword(s). Space-separated words are AND-matched (partial match) across target fields."),
        notword: z.string().optional().describe("Exclude keyword(s), space-separated = exclude all of them."),
        searchIn: z
          .array(z.enum(["title", "story", "keywords", "writer"]))
          .optional()
          .describe("Limit word/notword matching to these fields. Default: all fields."),
        ncodes: z.array(z.string()).optional().describe("Fetch specific novels by N-code (e.g. \"n0001a\"). OR-matched, max 500."),
        bigGenres: z.array(bigGenreInput).optional().describe(`Major categories by code or slug: ${bigGenreListHelp}.`),
        excludeBigGenres: z.array(bigGenreInput).optional().describe("Major categories to exclude."),
        genres: z.array(genreInput).optional().describe(`Detailed genres by code or slug: ${genreListHelp}.`),
        excludeGenres: z.array(genreInput).optional().describe("Detailed genres to exclude."),
        requireFlags: z
          .array(z.enum([...CONTENT_FLAGS, "isekai"]))
          .optional()
          .describe(
            `Only novels containing all of these elements: ${CONTENT_FLAGS.map((f) => `${f} (${FLAG_DESCRIPTIONS[f]})`).join("; ")}; isekai = 転生 or 転移.`,
          ),
        excludeFlags: z
          .array(z.enum(CONTENT_FLAGS))
          .optional()
          .describe("Exclude novels containing any of these elements (same flag list as requireFlags)."),
        type: z
          .enum(["all", "short", "ongoing", "completed-serial", "all-serial", "short-and-completed"])
          .optional()
          .describe("Work type: short one-shots, ongoing serials, completed serials, etc. Default: all."),
        order: z
          .enum(ORDERS)
          .optional()
          .describe(
            "Sort order. new=newest update (default), old=oldest update, favnovelcnt=bookmarks, reviewcnt=reviews, " +
              "hyoka=global points, hyokaasc=global points asc, dailypoint/weeklypoint/monthlypoint/quarterpoint/yearlypoint=period points, " +
              "impressioncnt=impressions, hyokacnt=number of raters, hyokacntasc=raters asc, weekly=weekly unique users, " +
              "lengthdesc/lengthasc=character count, generalfirstup=first posted, ncodeasc/ncodedesc=N-code.",
          ),
        limit: z.number().int().min(1).max(500).optional().describe("Max results per page (1-500, default 20)."),
        start: z.number().int().min(1).max(2000).optional().describe("1-based result offset (API max window: start+limit <= 2000)."),
        minLength: z.number().int().min(0).optional().describe("Minimum total character count of the work (API minlen). Not combinable with reading-time filters."),
        maxLength: z.number().int().min(0).optional().describe("Maximum total character count (API maxlen)."),
        minReadingTimeMinutes: z.number().int().min(0).optional().describe("Minimum reading time in minutes (API mintime = ceil(chars/500)). Not combinable with length filters."),
        maxReadingTimeMinutes: z.number().int().min(0).optional().describe("Maximum reading time in minutes (API maxtime)."),
        minDialogueRate: z.number().min(0).max(100).optional().describe("Minimum dialogue rate % (kaiwaritu)."),
        maxDialogueRate: z.number().min(0).max(100).optional().describe("Maximum dialogue rate %."),
        minIllustrations: z.number().int().min(0).optional().describe("Minimum number of illustrations (sasie)."),
        maxIllustrations: z.number().int().min(0).optional().describe("Maximum number of illustrations."),
        minEpisodes: z.number().int().min(1).optional().describe("Minimum episode count. The official API has no such filter, so results are post-filtered by paging (may scan up to 10 pages)."),
        maxEpisodes: z.number().int().min(1).optional().describe("Maximum episode count (post-filtered like minEpisodes)."),
        lastPosted: z
          .union([z.enum(["thisweek", "lastweek", "sevenday", "thismonth", "lastmonth"]), z.object({ from: z.string(), to: z.string().optional() })])
          .optional()
          .describe("Filter by last posting date (general_lastup): a preset (" + '"thisweek"|"lastweek"|"sevenday"|"thismonth"|"lastmonth"' + ') or an ISO date range {from, to} (inclusive, JST).'),
        lastUpdated: z
          .union([z.enum(["thisweek", "lastweek", "sevenday", "thismonth", "lastmonth"]), z.object({ from: z.string(), to: z.string().optional() })])
          .optional()
          .describe("Filter by last content update date (novelupdated_at). Same presets/range as lastPosted."),
        buntai: z
          .array(z.number().int())
          .optional()
          .describe("Writing style codes (experimental API feature): 1=no indent/many blank lines, 2=no indent/average spacing, 4=proper indent/many blank lines, 6=proper indent/average spacing."),
        stopped: z.enum(["exclude", "only"]).optional().describe("exclude = drop long-suspended serials (>=63 days, API stop=1); only = only long-suspended serials (stop=2)."),
        pickupOnly: z.boolean().optional().describe("Only Syosetu-pickup featured works (ispickup=1)."),
        includeWeeklyUniqueUsers: z.boolean().optional().describe("Include weekly_unique user counts (opt=weekly). Automatically on when order=weekly."),
        fields: z
          .array(z.enum([...FIELD_NAMES, "weeklyUnique"] as unknown as [string, ...string[]]))
          .optional()
          .describe(`Only fetch these fields (reduces response size). ncode is always included. Valid: ${[...FIELD_NAMES, "weeklyUnique"].join(", ")} (weeklyUnique is fetched via opt=weekly).`),
        outputLanguage: outputLanguageInput,
      },
      annotations: readOnly,
    },
    async (args) =>
      guard(async () => {
        const params: SearchNovelsParams = {
          word: args.word,
          notword: args.notword,
          searchIn: args.searchIn,
          ncodes: args.ncodes,
          bigGenres: args.bigGenres as (number | string)[] | undefined,
          excludeBigGenres: args.excludeBigGenres as (number | string)[] | undefined,
          genres: args.genres as (number | string)[] | undefined,
          excludeGenres: args.excludeGenres as (number | string)[] | undefined,
          requireFlags: args.requireFlags,
          excludeFlags: args.excludeFlags,
          type: args.type,
          order: args.order,
          limit: args.limit,
          start: args.start,
          minLength: args.minLength,
          maxLength: args.maxLength,
          minReadingTimeMinutes: args.minReadingTimeMinutes,
          maxReadingTimeMinutes: args.maxReadingTimeMinutes,
          minDialogueRate: args.minDialogueRate,
          maxDialogueRate: args.maxDialogueRate,
          minIllustrations: args.minIllustrations,
          maxIllustrations: args.maxIllustrations,
          minEpisodes: args.minEpisodes,
          maxEpisodes: args.maxEpisodes,
          lastPosted: args.lastPosted,
          lastUpdated: args.lastUpdated,
          buntai: args.buntai,
          stopped: args.stopped,
          pickupOnly: args.pickupOnly,
          includeWeeklyUniqueUsers: args.includeWeeklyUniqueUsers,
          fields: args.fields,
        };
        const result = await searchNovels(client, params);
        return {
          total: result.total,
          returned: result.novels.length,
          start: args.start ?? 1,
          limit: args.limit ?? 20,
          ...(result.episodeFiltered
            ? { note: "min/maxEpisodes is post-filtered (the API has no episode-count filter); total is the unfiltered API hit count." }
            : {}),
          ...translationField(args.outputLanguage),
          novels: result.novels,
        };
      }),
  );

  server.registerTool(
    "get_novel",
    {
      title: "Get novel details and episode list",
      description:
        "Get full metadata for one novel by N-code (description/story, genre, keywords, points, counts, dates) " +
        "plus its complete episode list scraped from ncode.syosetu.com (the API itself has no episode list). " +
        "For short stories the episode list has a single entry pointing at the work itself.",
      inputSchema: {
        ncode: z.string().describe('N-code, e.g. "n0001a" or "N9806FW".'),
        includeEpisodes: z.boolean().optional().describe("Include the episode list (default true)."),
        episodeOffset: z.number().int().min(0).optional().describe("Episode list offset (default 0)."),
        episodeLimit: z.number().int().min(1).optional().describe("Max episodes to return (default: all)."),
        outputLanguage: outputLanguageInput,
      },
      annotations: readOnly,
    },
    async (args) =>
      guard(async () => {
        const novel = await getNovelByNcode(client, args.ncode);
        if (args.includeEpisodes === false) return { novel, ...translationField(args.outputLanguage) };
        const toc = await fetchEpisodeList(client, novel.ncode);
        const offset = args.episodeOffset ?? 0;
        const slice = args.episodeLimit ? toc.episodes.slice(offset, offset + args.episodeLimit) : toc.episodes.slice(offset);
        return {
          novel,
          ...translationField(args.outputLanguage),
          isShortStory: toc.isShortStory,
          episodeCount: toc.episodes.length,
          episodesReturned: slice.length,
          episodesOffset: offset,
          episodes: slice,
        };
      }),
  );

  server.registerTool(
    "get_chapter",
    {
      title: "Get chapter/episode content",
      description:
        "Read one episode's full text from ncode.syosetu.com (the official API provides no chapter text). " +
        "Returns plain text (one paragraph per line, ruby/furigana annotations stripped) by default. " +
        "For short stories use episode 1, which returns the whole work.",
      inputSchema: {
        ncode: z.string().describe('N-code, e.g. "n0001a".'),
        episode: z.number().int().min(1).optional().describe("Episode number (default 1)."),
        format: z.enum(["text", "html", "both"]).optional().describe("Content format (default text)."),
        outputLanguage: outputLanguageInput,
      },
      annotations: readOnly,
    },
    async (args) =>
      guard(async () => {
        const format = args.format ?? "text";
        const chapter = await fetchChapter(client, args.ncode, args.episode ?? 1, {
          includeHtml: format !== "text",
        });
        const base = {
          ...translationField(args.outputLanguage),
          ncode: chapter.ncode,
          novelTitle: chapter.novelTitle,
          episode: chapter.episode,
          totalEpisodes: chapter.totalEpisodes,
          title: chapter.title,
          url: chapter.url,
          isShortStory: chapter.isShortStoryBody && (args.episode ?? 1) === 1 && chapter.totalEpisodes === undefined,
        };
        const extras = {
          ...(chapter.preface ? { preface: chapter.preface } : {}),
          ...(chapter.afterword ? { afterword: chapter.afterword } : {}),
        };
        if (format === "html") return { ...base, ...extras, content: chapter.html ?? "", format: "html" };
        if (format === "both") return { ...base, ...extras, content: chapter.text, html: chapter.html ?? "", format: "both", characterCount: chapter.text.length };
        return { ...base, ...extras, content: chapter.text, format: "text", characterCount: chapter.text.length };
      }),
  );

  server.registerTool(
    "get_ranking",
    {
      title: "Get Syosetu ranking (top 300)",
      description:
        "Get an archived daily/weekly/monthly/quarterly ranking from the official ranking API " +
        "(rank 1-300 with points), optionally enriched with novel metadata. Without a date, returns the most " +
        "recently archived ranking (daily=today JST, weekly=latest Tuesday, monthly=1st of this month, " +
        "quarterly=1st of this quarter), walking back if not archived yet. Weekly requires a Tuesday date; " +
        "monthly/quarterly require the 1st (quarterly: Jan/Apr/Jul/Oct).",
      inputSchema: {
        period: z.enum(["daily", "weekly", "monthly", "quarterly"]).describe("Ranking period."),
        date: z.string().optional().describe('Ranking date as YYYY-MM-DD or YYYYMMDD (JST). Constraints: weekly=Tuesday only, monthly=1st only, quarterly=Jan/Apr/Jul/Oct 1st only. Available from 2013-05-01.'),
        limit: z.number().int().min(1).max(300).optional().describe("Entries to return (default 50, max 300)."),
        offset: z.number().int().min(0).optional().describe("Skip this many top entries (e.g. offset=50&limit=50 for ranks 51-100)."),
        includeNovelInfo: z.boolean().optional().describe("Enrich each entry with full novel metadata (default true)."),
        outputLanguage: outputLanguageInput,
      },
      annotations: readOnly,
    },
    async (args) =>
      guard(async () => {
        const result = await getRanking(client, {
          period: args.period as RankingPeriod,
          date: args.date,
          limit: args.limit,
          offset: args.offset,
          includeNovelInfo: args.includeNovelInfo,
        });
        return {
          ...result,
          ...translationField(args.outputLanguage),
          returned: result.entries.length,
          ...(args.includeNovelInfo === false ? {} : { note: "entries[].novel may include Japanese title/story/keywords." }),
        };
      }),
  );

  server.registerTool(
    "get_novel_rankings",
    {
      title: "Get a novel's ranking history",
      description:
        "Hall-of-fame lookup: which archived daily/weekly/monthly/quarterly rankings a novel has appeared in " +
        "(official rank-in API), newest first. Empty when the novel never placed in an archived ranking.",
      inputSchema: {
        ncode: z.string().describe('N-code, e.g. "N9806FW".'),
        outputLanguage: outputLanguageInput,
      },
      annotations: readOnly,
    },
    async (args) =>
      guard(async () => {
        const appearances = await getNovelRankings(client, args.ncode);
        return { ncode: args.ncode.toLowerCase(), appearancesCount: appearances.length, appearances, ...translationField(args.outputLanguage) };
      }),
  );

  server.registerTool(
    "list_genres",
    {
      title: "List Syosetu genres and filters",
      description:
        "Reference tables for search_novels: major categories (big genres), detailed genres (codes, slugs, " +
        "Japanese names), content flags, work types and sort orders.",
      inputSchema: {},
      annotations: readOnly,
    },
    async () =>
      guard(async () => ({
        bigGenres: BIG_GENRES.map((g) => ({ code: g.code, name: g.name, nameEn: g.nameEn, key: g.key })),
        genres: GENRES.map((g) => ({
          code: g.code,
          name: g.name,
          nameEn: g.nameEn,
          key: g.key,
          bigGenreCode: g.bigGenreCode,
        })),
        contentFlags: CONTENT_FLAGS.map((f) => ({ key: f, description: FLAG_DESCRIPTIONS[f] })),
        workTypes: [
          { key: "all", description: "All works (API default)" },
          { key: "short", description: "One-shot short stories (type=t)" },
          { key: "ongoing", description: "Serials still running (type=r)" },
          { key: "completed-serial", description: "Completed serials (type=er)" },
          { key: "all-serial", description: "All serials, ongoing + completed (type=re)" },
          { key: "short-and-completed", description: "Short stories + completed serials (type=ter)" },
        ],
        sortOrders: [...ORDERS],
      })),
  );
}
