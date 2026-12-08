/**
 * Static reference data for the Syosetu (Shosetsuka ni Naro) APIs.
 * Based on https://dev.syosetu.com/man/api/ (novel API), the ranking API
 * and the "ranked-in" (hall of fame) API.
 */

export const API_BASE = "https://api.syosetu.com/novelapi/api/";
export const RANK_BASE = "https://api.syosetu.com/rank/rankget/";
export const RANKIN_BASE = "https://api.syosetu.com/rank/rankin/";
export const SITE_BASE = "https://ncode.syosetu.com";

export interface BigGenre {
  code: number;
  /** e.g. 恋愛 */
  name: string;
  nameEn: string;
  /** Friendly slug accepted by the tools. */
  key: string;
}

export const BIG_GENRES: BigGenre[] = [
  { code: 1, name: "恋愛", nameEn: "Romance", key: "romance" },
  { code: 2, name: "ファンタジー", nameEn: "Fantasy", key: "fantasy" },
  { code: 3, name: "文芸", nameEn: "Literature", key: "literature" },
  { code: 4, name: "SF", nameEn: "Science Fiction", key: "science-fiction" },
  { code: 99, name: "その他", nameEn: "Other", key: "other" },
  { code: 98, name: "ノンジャンル", nameEn: "Non-genre", key: "non-genre" },
];

export interface Genre {
  code: number;
  name: string;
  nameEn: string;
  key: string;
  bigGenreCode: number;
}

export const GENRES: Genre[] = [
  { code: 101, name: "異世界", nameEn: "Isekai (other world)", key: "isekai", bigGenreCode: 1 },
  { code: 102, name: "現実世界", nameEn: "Real world", key: "real-world", bigGenreCode: 1 },
  { code: 201, name: "ハイファンタジー", nameEn: "High fantasy", key: "high-fantasy", bigGenreCode: 2 },
  { code: 202, name: "ローファンタジー", nameEn: "Low fantasy", key: "low-fantasy", bigGenreCode: 2 },
  { code: 301, name: "純文学", nameEn: "Pure literature", key: "pure-literature", bigGenreCode: 3 },
  { code: 302, name: "ヒューマンドラマ", nameEn: "Human drama", key: "human-drama", bigGenreCode: 3 },
  { code: 303, name: "歴史", nameEn: "History", key: "history", bigGenreCode: 3 },
  { code: 304, name: "推理", nameEn: "Mystery", key: "mystery", bigGenreCode: 3 },
  { code: 305, name: "ホラー", nameEn: "Horror", key: "horror", bigGenreCode: 3 },
  { code: 306, name: "アクション", nameEn: "Action", key: "action", bigGenreCode: 3 },
  { code: 307, name: "コメディー", nameEn: "Comedy", key: "comedy", bigGenreCode: 3 },
  { code: 401, name: "VRゲーム", nameEn: "VR game", key: "vr-game", bigGenreCode: 4 },
  { code: 402, name: "宇宙", nameEn: "Space", key: "space", bigGenreCode: 4 },
  { code: 403, name: "空想科学", nameEn: "Speculative science", key: "speculative-science", bigGenreCode: 4 },
  { code: 404, name: "パニック", nameEn: "Panic", key: "panic", bigGenreCode: 4 },
  { code: 9901, name: "童話", nameEn: "Fairy tale", key: "fairy-tale", bigGenreCode: 99 },
  { code: 9902, name: "詩", nameEn: "Poetry", key: "poetry", bigGenreCode: 99 },
  { code: 9903, name: "エッセイ", nameEn: "Essay", key: "essay", bigGenreCode: 99 },
  { code: 9904, name: "リプレイ", nameEn: "Replay", key: "replay", bigGenreCode: 99 },
  { code: 9999, name: "その他", nameEn: "Other", key: "other", bigGenreCode: 99 },
  { code: 9801, name: "ノンジャンル", nameEn: "Non-genre", key: "non-genre", bigGenreCode: 98 },
];

export const bigGenreByCode = new Map(BIG_GENRES.map((g) => [g.code, g]));
export const genreByCode = new Map(GENRES.map((g) => [g.code, g]));

/** Sort orders accepted by the novel API (`order` parameter). */
export const ORDERS = [
  "new",
  "favnovelcnt",
  "reviewcnt",
  "hyoka",
  "hyokaasc",
  "dailypoint",
  "weeklypoint",
  "monthlypoint",
  "quarterpoint",
  "yearlypoint",
  "impressioncnt",
  "hyokacnt",
  "hyokacntasc",
  "weekly",
  "lengthdesc",
  "lengthasc",
  "generalfirstup",
  "ncodeasc",
  "ncodedesc",
  "old",
] as const;
export type OrderKey = (typeof ORDERS)[number];

/**
 * Novel fields selectable via the API `of` parameter.
 * Maps the friendly field name used by the tools to the API short code.
 * `weeklyUnique` is not an `of` code; it is fetched via `opt=weekly`.
 * Note the API quirk: `novelType` (`nt`) is returned as `noveltype`
 * (no underscore), unlike other fields.
 */
export const FIELD_CODES: Record<string, string> = {
  title: "t",
  ncode: "n",
  writer: "w",
  story: "s",
  biggenre: "bg",
  genre: "g",
  keyword: "k",
  generalFirstup: "gf",
  generalLastup: "gl",
  novelType: "nt",
  end: "e",
  generalAllNo: "ga",
  length: "l",
  readingTimeMinutes: "ti",
  isstop: "i",
  r15: "ir",
  bl: "ibl",
  gl: "igl",
  zankoku: "izk",
  tensei: "its",
  tenni: "iti",
  globalPoint: "gp",
  dailyPoint: "dp",
  weeklyPoint: "wp",
  monthlyPoint: "mp",
  quarterPoint: "qp",
  yearlyPoint: "yp",
  favNovelCnt: "f",
  impressionCnt: "imp",
  reviewCnt: "r",
  allPoint: "a",
  allHyokaCnt: "ah",
  sasieCnt: "sa",
  kaiwaritu: "ka",
  novelUpdatedAt: "nu",
  updatedAt: "ua",
};
export const FIELD_NAMES = Object.keys(FIELD_CODES);

/** Content flags ("works containing this element") supported by the API. */
export const CONTENT_FLAGS = ["r15", "bl", "gl", "zankoku", "tensei", "tenni"] as const;
export type ContentFlag = (typeof CONTENT_FLAGS)[number];

export const FLAG_DESCRIPTIONS: Record<ContentFlag, string> = {
  r15: "R15 (contains R15-rated elements)",
  bl: "ボーイズラブ (boys' love)",
  gl: "ガールズラブ (girls' love)",
  zankoku: "残酷な描写あり (cruel/gory depictions)",
  tensei: "異世界転生 (reincarnated in another world)",
  tenni: "異世界転移 (transferred/moved to another world)",
};

/** `type` parameter values, keyed by friendly name. */
export const TYPE_MAP: Record<string, string> = {
  all: "",
  short: "t",
  ongoing: "r",
  "completed-serial": "er",
  "all-serial": "re",
  "short-and-completed": "ter",
};

/** N-code: `n` + 4 digits + 1-2 letters, e.g. n0001a, N9806FW, n9636x. */
export const NCODE_RE = /^n\d{4}[a-z]{1,2}$/i;

export function normalizeNcode(input: string): string {
  const code = input.trim().toLowerCase();
  if (!NCODE_RE.test(code)) {
    throw new Error(
      `Invalid N-code "${input}". Expected a Syosetu N-code like "n0001a" or "N9806FW" (n + 4 digits + 1-2 letters).`,
    );
  }
  return code;
}
