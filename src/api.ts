import {
  API_BASE,
  BIG_GENRES,
  CONTENT_FLAGS,
  FIELD_CODES,
  GENRES,
  RANK_BASE,
  RANKIN_BASE,
  TYPE_MAP,
  normalizeNcode,
  type ContentFlag,
} from "./constants.js";
import { HttpClient, SyosetuError } from "./http.js";
import { normalizeNovel, type NormalizedNovel, type RawNovel } from "./normalize.js";

// ---------------------------------------------------------------- helpers

function rangeParam(min?: number, max?: number): string | undefined {
  if (min === undefined && max === undefined) return undefined;
  if (min !== undefined && max !== undefined) return min === max ? `${min}` : `${min}-${max}`;
  if (min !== undefined) return `${min}-`;
  return `-${max}`;
}

function resolveGenreCode(value: number | string): number {
  if (typeof value === "number") return value;
  const byKey = GENRES.find((g) => g.key === value);
  if (!byKey) throw new SyosetuError(`Unknown genre "${value}". Use list_genres to see valid slugs/codes.`);
  return byKey.code;
}

function resolveBigGenreCode(value: number | string): number {
  if (typeof value === "number") return value;
  const byKey = BIG_GENRES.find((g) => g.key === value);
  if (!byKey) throw new SyosetuError(`Unknown big genre "${value}". Use list_genres to see valid slugs/codes.`);
  return byKey.code;
}

function resolveDateParam(value: string | { from: string; to?: string }): string {
  if (typeof value === "string") return value;
  const from = Math.floor(Date.parse(value.from) / 1000);
  const to = value.to ? Math.floor(Date.parse(value.to) / 1000) : undefined;
  if (Number.isNaN(from) || (value.to && Number.isNaN(to))) {
    throw new SyosetuError(`Invalid date range: ${JSON.stringify(value)} (use ISO dates like "2026-01-01")`);
  }
  if (to !== undefined && to < from) throw new SyosetuError("Date range `from` must be before `to`.");
  return to !== undefined ? `${from}-${to}` : `${from}-`;
}

// ---------------------------------------------------------------- novel API

export interface SearchNovelsParams {
  word?: string;
  notword?: string;
  /** Subset of ["title","story","keywords","writer"]; default: all fields. */
  searchIn?: string[];
  bigGenres?: (number | string)[];
  excludeBigGenres?: (number | string)[];
  genres?: (number | string)[];
  excludeGenres?: (number | string)[];
  ncodes?: string[];
  type?: string;
  order?: string;
  limit?: number;
  start?: number;
  fields?: string[];
  includeWeeklyUniqueUsers?: boolean;
  buntai?: number[];
  pickupOnly?: boolean;
  stopped?: "exclude" | "only";
  lastPosted?: string | { from: string; to?: string };
  lastUpdated?: string | { from: string; to?: string };
  minLength?: number;
  maxLength?: number;
  minReadingTimeMinutes?: number;
  maxReadingTimeMinutes?: number;
  minDialogueRate?: number;
  maxDialogueRate?: number;
  minIllustrations?: number;
  maxIllustrations?: number;
  requireFlags?: string[];
  excludeFlags?: string[];
  /** Post-filtered client-side because the API has no episode-count filter. */
  minEpisodes?: number;
  maxEpisodes?: number;
}

const SEARCH_IN_PARAMS: Record<string, string> = {
  title: "title",
  story: "ex",
  keywords: "keyword",
  writer: "wname",
};

const FLAG_PARAMS: Record<ContentFlag, { is: string; not: string }> = {
  r15: { is: "isr15", not: "notr15" },
  bl: { is: "isbl", not: "notbl" },
  gl: { is: "isgl", not: "notgl" },
  zankoku: { is: "iszankoku", not: "notzankoku" },
  tensei: { is: "istensei", not: "nottensei" },
  tenni: { is: "istenni", not: "nottenni" },
};

function buildSearchUrl(params: SearchNovelsParams, startOverride?: number): string {
  if (
    (params.minLength !== undefined || params.maxLength !== undefined) &&
    (params.minReadingTimeMinutes !== undefined || params.maxReadingTimeMinutes !== undefined)
  ) {
    throw new SyosetuError("Length filters (minLength/maxLength) cannot be combined with reading-time filters (minReadingTimeMinutes/maxReadingTimeMinutes) — the API treats them as mutually exclusive.");
  }
  const q = new URLSearchParams();
  q.set("out", "json");
  q.set("lim", String(params.limit ?? 20));
  q.set("st", String(startOverride ?? params.start ?? 1));
  if (params.order) q.set("order", params.order);
  if (params.word) q.set("word", params.word);
  if (params.notword) q.set("notword", params.notword);
  if (params.searchIn?.length) {
    for (const field of params.searchIn) {
      const param = SEARCH_IN_PARAMS[field];
      if (!param) throw new SyosetuError(`Unknown searchIn field "${field}". Valid: ${Object.keys(SEARCH_IN_PARAMS).join(", ")}`);
      q.set(param, "1");
    }
  }
  if (params.ncodes?.length) {
    q.set("ncode", params.ncodes.map((c) => normalizeNcode(c)).join("-"));
  }
  if (params.bigGenres?.length) q.set("biggenre", params.bigGenres.map(resolveBigGenreCode).join("-"));
  if (params.excludeBigGenres?.length) q.set("notbiggenre", params.excludeBigGenres.map(resolveBigGenreCode).join("-"));
  if (params.genres?.length) q.set("genre", params.genres.map(resolveGenreCode).join("-"));
  if (params.excludeGenres?.length) q.set("notgenre", params.excludeGenres.map(resolveGenreCode).join("-"));
  const type = params.type ? TYPE_MAP[params.type] : "";
  if (type === undefined) throw new SyosetuError(`Unknown type "${params.type}". Valid: ${Object.keys(TYPE_MAP).join(", ")}`);
  if (type) q.set("type", type);
  if (params.buntai?.length) q.set("buntai", params.buntai.join("-"));
  if (params.stopped === "exclude") q.set("stop", "1");
  if (params.stopped === "only") q.set("stop", "2");
  if (params.pickupOnly) q.set("ispickup", "1");
  if (params.lastPosted !== undefined) q.set("lastup", resolveDateParam(params.lastPosted));
  if (params.lastUpdated !== undefined) q.set("lastupdate", resolveDateParam(params.lastUpdated));
  if (params.minLength !== undefined) q.set("minlen", String(params.minLength));
  if (params.maxLength !== undefined) q.set("maxlen", String(params.maxLength));
  if (params.minReadingTimeMinutes !== undefined) q.set("mintime", String(params.minReadingTimeMinutes));
  if (params.maxReadingTimeMinutes !== undefined) q.set("maxtime", String(params.maxReadingTimeMinutes));
  const kaiwaritu = rangeParam(params.minDialogueRate, params.maxDialogueRate);
  if (kaiwaritu) q.set("kaiwaritu", kaiwaritu);
  const sasie = rangeParam(params.minIllustrations, params.maxIllustrations);
  if (sasie) q.set("sasie", sasie);

  for (const flag of params.requireFlags ?? []) {
    if (flag === "isekai") {
      q.set("istt", "1");
    } else if ((CONTENT_FLAGS as readonly string[]).includes(flag)) {
      q.set(FLAG_PARAMS[flag as ContentFlag].is, "1");
    } else {
      throw new SyosetuError(`Unknown content flag "${flag}". Valid: ${[...CONTENT_FLAGS, "isekai"].join(", ")}`);
    }
  }
  for (const flag of params.excludeFlags ?? []) {
    if ((CONTENT_FLAGS as readonly string[]).includes(flag)) {
      q.set(FLAG_PARAMS[flag as ContentFlag].not, "1");
    } else {
      throw new SyosetuError(`Unknown content flag "${flag}". Valid: ${CONTENT_FLAGS.join(", ")} (no exclude variant for isekai)`);
    }
  }

  if (params.fields?.length) {
    const codes = new Set<string>(["n"]); // always keep the identifier
    for (const f of params.fields) {
      // weeklyUnique has no `of` code; it is fetched via opt=weekly (below).
      if (f === "weeklyUnique") continue;
      const code = FIELD_CODES[f];
      if (!code) throw new SyosetuError(`Unknown field "${f}". Valid: ${[...Object.keys(FIELD_CODES), "weeklyUnique"].join(", ")}`);
      codes.add(code);
    }
    if (codes.size > 1) q.set("of", [...codes].join("-"));
  }
  if (params.includeWeeklyUniqueUsers || params.order === "weekly" || params.fields?.includes("weeklyUnique")) {
    q.set("opt", "weekly");
  }
  return `${API_BASE}?${q.toString()}`;
}

interface NovelApiPage {
  allcount: number;
  novels: RawNovel[];
}

async function fetchNovelPage(client: HttpClient, url: string): Promise<NovelApiPage> {
  const data = await client.getJson<unknown[]>(url);
  const [head, ...rest] = data;
  const allcount =
    head && typeof head === "object" && "allcount" in head ? Number((head as { allcount: unknown }).allcount) : 0;
  return { allcount, novels: rest.filter((n) => n && typeof n === "object" && "ncode" in (n as object)) as RawNovel[] };
}

function inEpisodeRange(n: RawNovel, min?: number, max?: number): boolean {
  const count = n.general_all_no;
  if (count === undefined) return min === undefined && max === undefined;
  if (min !== undefined && count < min) return false;
  if (max !== undefined && count > max) return false;
  return true;
}

export interface SearchResult {
  total: number;
  novels: NormalizedNovel[];
  /** True when min/maxEpisodes post-filtering was applied. */
  episodeFiltered: boolean;
}

export async function searchNovels(client: HttpClient, params: SearchNovelsParams): Promise<SearchResult> {
  const limit = params.limit ?? 20;
  const needsEpisodeFilter = params.minEpisodes !== undefined || params.maxEpisodes !== undefined;
  if (!needsEpisodeFilter) {
    const page = await fetchNovelPage(client, buildSearchUrl(params));
    return { total: page.allcount, novels: page.novels.map(normalizeNovel), episodeFiltered: false };
  }
  // The novel API has no episode-count parameter, so page through results
  // and filter on general_all_no until the requested limit is filled.
  const collected: RawNovel[] = [];
  let total = 0;
  let start = params.start ?? 1;
  for (let pageNo = 0; pageNo < 10 && collected.length < limit && start <= 2000; pageNo++) {
    const page = await fetchNovelPage(client, buildSearchUrl(params, start));
    total = page.allcount;
    if (page.novels.length === 0) break;
    for (const n of page.novels) {
      if (inEpisodeRange(n, params.minEpisodes, params.maxEpisodes)) collected.push(n);
    }
    start += limit;
    if (page.novels.length < limit) break;
  }
  return { total, novels: collected.slice(0, limit).map(normalizeNovel), episodeFiltered: true };
}

/** Fetch full records for a list of N-codes (single API call per <=500 codes). */
export async function getNovelsByNcodes(client: HttpClient, ncodes: string[]): Promise<Map<string, NormalizedNovel>> {
  const map = new Map<string, NormalizedNovel>();
  const codes = [...new Set(ncodes.map((c) => normalizeNcode(c)))];
  for (let i = 0; i < codes.length; i += 500) {
    const chunk = codes.slice(i, i + 500);
    const q = new URLSearchParams({ out: "json", lim: "500", ncode: chunk.join("-") });
    const page = await fetchNovelPage(client, `${API_BASE}?${q.toString()}`);
    for (const raw of page.novels) {
      const n = normalizeNovel(raw);
      if (n.ncode) map.set(n.ncode, n);
    }
  }
  return map;
}

export async function getNovelByNcode(client: HttpClient, ncode: string): Promise<NormalizedNovel> {
  const code = normalizeNcode(ncode);
  const map = await getNovelsByNcodes(client, [code]);
  const novel = map.get(code);
  if (!novel) throw new SyosetuError(`Novel not found: ${code} (it may be deleted, restricted, or search-excluded)`);
  return novel;
}

// ---------------------------------------------------------------- ranking API

export type RankingPeriod = "daily" | "weekly" | "monthly" | "quarterly";
const PERIOD_SUFFIX: Record<RankingPeriod, string> = { daily: "d", weekly: "w", monthly: "m", quarterly: "q" };
const SUFFIX_PERIOD: Record<string, RankingPeriod> = { d: "daily", w: "weekly", m: "monthly", q: "quarterly" };

interface Ymd { y: number; m: number; d: number }

function fmtYmd({ y, m, d }: Ymd): string {
  return `${y}${String(m).padStart(2, "0")}${String(d).padStart(2, "0")}`;
}
function fmtYmdDashed({ y, m, d }: Ymd): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Today's date in JST (no DST, fixed UTC+9). */
export function jstToday(now = new Date()): Ymd {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return { y: jst.getUTCFullYear(), m: jst.getUTCMonth() + 1, d: jst.getUTCDate() };
}

function weekday({ y, m, d }: Ymd): number {
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun .. 2=Tue
}

function addDays(date: Ymd, days: number): Ymd {
  const t = new Date(Date.UTC(date.y, date.m - 1, date.d) + days * 86400000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

function addMonths(date: Ymd, months: number): Ymd {
  const total = date.y * 12 + (date.m - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { y, m, d: Math.min(date.d, lastDay) };
}

export function parseRankingDate(input: string): Ymd {
  const m = input.match(/^(\d{4})-?(\d{2})-?(\d{2})$/);
  if (!m) throw new SyosetuError(`Invalid date "${input}". Use YYYY-MM-DD or YYYYMMDD.`);
  const date = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  const check = new Date(Date.UTC(date.y, date.m - 1, date.d));
  if (check.getUTCFullYear() !== date.y || check.getUTCMonth() !== date.m - 1 || check.getUTCDate() !== date.d) {
    throw new SyosetuError(`Invalid calendar date "${input}".`);
  }
  return date;
}

export function validateRankingDate(period: RankingPeriod, date: Ymd): void {
  if (fmtYmd(date) < "20130501") {
    throw new SyosetuError("Ranking data is only available from 2013-05-01.");
  }
  if (period === "weekly" && weekday(date) !== 2) {
    throw new SyosetuError(`Weekly rankings are archived per Tuesday only; ${fmtYmdDashed(date)} is not a Tuesday. Pick the Tuesday of that week.`);
  }
  if ((period === "monthly" || period === "quarterly") && date.d !== 1) {
    throw new SyosetuError(`Monthly/quarterly rankings are archived for the 1st of the month only; got ${fmtYmdDashed(date)}.`);
  }
  if (period === "quarterly" && ![1, 4, 7, 10].includes(date.m)) {
    throw new SyosetuError(`Quarterly rankings are archived for Jan/Apr/Jul/Oct 1st only; got ${fmtYmdDashed(date)}.`);
  }
}

function latestRankingDate(period: RankingPeriod, today: Ymd): Ymd {
  switch (period) {
    case "daily":
      return today;
    case "weekly": {
      let d = today;
      while (weekday(d) !== 2) d = addDays(d, -1);
      return d;
    }
    case "monthly":
      return { y: today.y, m: today.m, d: 1 };
    case "quarterly": {
      const qStartMonth = [1, 4, 7, 10].filter((m) => m <= today.m).at(-1) ?? 1;
      return { y: qStartMonth >= today.m && qStartMonth > today.m ? today.y - 1 : today.y, m: qStartMonth === 1 && today.m < 1 ? 1 : qStartMonth, d: 1 };
    }
  }
}

function previousRankingDate(period: RankingPeriod, date: Ymd): Ymd {
  switch (period) {
    case "daily": return addDays(date, -1);
    case "weekly": return addDays(date, -7);
    case "monthly": return addMonths(date, -1);
    case "quarterly": return addMonths(date, -3);
  }
}

interface RawRankEntry { ncode: string; pt: number; rank: number }

export interface RankingEntry {
  rank: number;
  points: number;
  ncode: string;
  novel?: NormalizedNovel;
}

export interface RankingResult {
  rtype: string;
  date: string;
  period: RankingPeriod;
  entries: RankingEntry[];
}

export async function getRanking(
  client: HttpClient,
  opts: { period: RankingPeriod; date?: string; limit?: number; offset?: number; includeNovelInfo?: boolean },
): Promise<RankingResult> {
  const limit = opts.limit ?? 50;
  const offset = opts.offset ?? 0;
  let candidates: Ymd[];
  if (opts.date) {
    const date = parseRankingDate(opts.date);
    validateRankingDate(opts.period, date);
    candidates = [date];
  } else {
    candidates = [];
    let d = latestRankingDate(opts.period, jstToday());
    for (let i = 0; i < 4; i++) {
      candidates.push(d);
      d = previousRankingDate(opts.period, d);
    }
  }

  let lastError: unknown;
  for (const date of candidates) {
    const rtype = `${fmtYmd(date)}-${PERIOD_SUFFIX[opts.period]}`;
    try {
      const q = new URLSearchParams({ out: "json", rtype });
      const raw = await client.getJson<RawRankEntry[]>(`${RANK_BASE}?${q.toString()}`);
      const slice = raw.slice(offset, offset + limit);
      const entries: RankingEntry[] = slice.map((e) => ({
        rank: e.rank,
        points: e.pt,
        ncode: e.ncode.toLowerCase(),
      }));
      if (opts.includeNovelInfo !== false && entries.length) {
        const novels = await getNovelsByNcodes(client, entries.map((e) => e.ncode));
        for (const e of entries) {
          const novel = novels.get(e.ncode);
          if (novel) e.novel = novel;
        }
      }
      return { rtype, date: fmtYmdDashed(date), period: opts.period, entries };
    } catch (err) {
      lastError = err;
      // The API sometimes has not archived the most recent ranking yet
      // (early JST morning); walk back to earlier candidates.
      if (err instanceof SyosetuError && err.message.startsWith("Error:")) continue;
      throw err;
    }
  }
  throw lastError instanceof Error ? lastError : new SyosetuError("Ranking not available for the requested period.");
}

export interface RankinAppearance {
  rtype: string;
  date: string;
  period: RankingPeriod | string;
  rank: number;
  points: number;
}

export async function getNovelRankings(client: HttpClient, ncode: string): Promise<RankinAppearance[]> {
  const code = normalizeNcode(ncode);
  const q = new URLSearchParams({ out: "json", ncode: code.toUpperCase() });
  let raw: { rtype: string; pt: number; rank: number }[];
  try {
    raw = await client.getJson(`${RANKIN_BASE}?${q.toString()}`);
  } catch (err) {
    if (err instanceof SyosetuError && /Data not found/i.test(err.message)) return [];
    throw err;
  }
  return raw
    .map((e) => {
      const [datePart, suffix] = e.rtype.split("-");
      const dashed = `${datePart.slice(0, 4)}-${datePart.slice(4, 6)}-${datePart.slice(6, 8)}`;
      return {
        rtype: e.rtype,
        date: dashed,
        period: SUFFIX_PERIOD[suffix] ?? suffix,
        rank: e.rank,
        points: e.pt,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}
