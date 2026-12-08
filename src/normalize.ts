import { bigGenreByCode, genreByCode, SITE_BASE } from "./constants.js";

/** Raw novel object as returned by the Syosetu novel API (all fields optional when `of` is used). */
export interface RawNovel {
  title?: string;
  ncode?: string;
  writer?: string;
  story?: string;
  biggenre?: number;
  genre?: number;
  keyword?: string;
  general_firstup?: string;
  general_lastup?: string;
  novel_type?: number;
  /** API quirk: returned as `noveltype` (no underscore) when selected via `of=nt`. */
  noveltype?: number;
  end?: number;
  general_all_no?: number;
  length?: number;
  time?: number;
  isstop?: number;
  isr15?: number;
  isbl?: number;
  isgl?: number;
  iszankoku?: number;
  istensei?: number;
  istenni?: number;
  global_point?: number;
  daily_point?: number;
  weekly_point?: number;
  monthly_point?: number;
  quarter_point?: number;
  yearly_point?: number;
  fav_novel_cnt?: number;
  impression_cnt?: number;
  review_cnt?: number;
  all_point?: number;
  all_hyoka_cnt?: number;
  sasie_cnt?: number;
  kaiwaritu?: number;
  novelupdated_at?: string;
  updated_at?: string;
  weekly_unique?: number;
  [key: string]: unknown;
}

export interface NormalizedNovel {
  ncode: string;
  title?: string;
  writer?: string;
  story?: string;
  url: string;
  genre?: {
    code: number;
    name: string;
    nameEn: string;
    bigGenre: { code: number; name: string; nameEn: string } | null;
  } | null;
  keywords?: string[];
  generalFirstup?: string;
  generalLastup?: string;
  novelType?: "serial" | "short";
  /** serial: "ongoing" | "completed"; short stories: "short". */
  status?: "ongoing" | "completed" | "short";
  generalAllNo?: number;
  length?: number;
  readingTimeMinutes?: number;
  isStopped?: boolean;
  contentFlags?: {
    r15: boolean;
    bl: boolean;
    gl: boolean;
    zankoku: boolean;
    tensei: boolean;
    tenni: boolean;
  };
  globalPoint?: number;
  dailyPoint?: number;
  weeklyPoint?: number;
  monthlyPoint?: number;
  quarterPoint?: number;
  yearlyPoint?: number;
  favNovelCnt?: number;
  impressionCnt?: number;
  reviewCnt?: number;
  allPoint?: number;
  allHyokaCnt?: number;
  sasieCnt?: number;
  /** Dialogue rate (%) */
  kaiwaritu?: number;
  novelUpdatedAt?: string;
  updatedAt?: string;
  weeklyUnique?: number;
}

/** API datetimes are naive JST strings ("YYYY-MM-DD HH:mm:ss"). Make the zone explicit. */
export function jstToIso(value?: string): string | undefined {
  if (!value) return undefined;
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})[ ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return value;
  const [, y, mo, d, h, mi, s] = m;
  return `${y}-${mo}-${d}T${h}:${mi}:${s ?? "00"}+09:00`;
}

export function normalizeNovel(raw: RawNovel): NormalizedNovel {
  const ncode = (raw.ncode ?? "").toLowerCase();
  const novel = raw.novel_type ?? raw.noveltype;
  const genreCode = raw.genre != null ? Number(raw.genre) : undefined;
  const g = genreCode != null ? genreByCode.get(genreCode) : undefined;
  const bgCode = raw.biggenre != null ? Number(raw.biggenre) : g?.bigGenreCode;
  const bg = bgCode != null ? bigGenreByCode.get(bgCode) : undefined;

  const out: NormalizedNovel = {
    ncode,
    url: ncode ? `${SITE_BASE}/${ncode}/` : "",
  };
  if (raw.title !== undefined) out.title = raw.title;
  if (raw.writer !== undefined) out.writer = raw.writer;
  if (raw.story !== undefined) out.story = raw.story;
  if (genreCode !== undefined) {
    out.genre = g
      ? {
          code: genreCode,
          name: g.name,
          nameEn: g.nameEn,
          bigGenre: bg ? { code: bg.code, name: bg.name, nameEn: bg.nameEn } : null,
        }
      : { code: genreCode, name: "", nameEn: "", bigGenre: null };
  }
  if (raw.keyword !== undefined) {
    out.keywords = raw.keyword.split(/\s+/).filter(Boolean);
  }
  const firstup = jstToIso(raw.general_firstup);
  if (firstup) out.generalFirstup = firstup;
  const lastup = jstToIso(raw.general_lastup);
  if (lastup) out.generalLastup = lastup;
  if (novel != null) {
    out.novelType = novel === 2 ? "short" : "serial";
    out.status =
      novel === 2 ? "short" : raw.end === 1 ? "ongoing" : "completed";
  }
  if (raw.general_all_no !== undefined) out.generalAllNo = raw.general_all_no;
  if (raw.length !== undefined) out.length = raw.length;
  if (raw.time !== undefined) out.readingTimeMinutes = raw.time;
  if (raw.isstop !== undefined) out.isStopped = raw.isstop === 1;
  if (
    raw.isr15 !== undefined ||
    raw.isbl !== undefined ||
    raw.isgl !== undefined ||
    raw.iszankoku !== undefined ||
    raw.istensei !== undefined ||
    raw.istenni !== undefined
  ) {
    out.contentFlags = {
      r15: raw.isr15 === 1,
      bl: raw.isbl === 1,
      gl: raw.isgl === 1,
      zankoku: raw.iszankoku === 1,
      tensei: raw.istensei === 1,
      tenni: raw.istenni === 1,
    };
  }
  if (raw.global_point !== undefined) out.globalPoint = raw.global_point;
  if (raw.daily_point !== undefined) out.dailyPoint = raw.daily_point;
  if (raw.weekly_point !== undefined) out.weeklyPoint = raw.weekly_point;
  if (raw.monthly_point !== undefined) out.monthlyPoint = raw.monthly_point;
  if (raw.quarter_point !== undefined) out.quarterPoint = raw.quarter_point;
  if (raw.yearly_point !== undefined) out.yearlyPoint = raw.yearly_point;
  if (raw.fav_novel_cnt !== undefined) out.favNovelCnt = raw.fav_novel_cnt;
  if (raw.impression_cnt !== undefined) out.impressionCnt = raw.impression_cnt;
  if (raw.review_cnt !== undefined) out.reviewCnt = raw.review_cnt;
  if (raw.all_point !== undefined) out.allPoint = raw.all_point;
  if (raw.all_hyoka_cnt !== undefined) out.allHyokaCnt = raw.all_hyoka_cnt;
  if (raw.sasie_cnt !== undefined) out.sasieCnt = raw.sasie_cnt;
  if (raw.kaiwaritu !== undefined) out.kaiwaritu = raw.kaiwaritu;
  const nu = jstToIso(raw.novelupdated_at);
  if (nu) out.novelUpdatedAt = nu;
  const ua = jstToIso(raw.updated_at);
  if (ua) out.updatedAt = ua;
  if (raw.weekly_unique !== undefined) out.weeklyUnique = raw.weekly_unique;
  return out;
}
