import assert from "node:assert/strict";
import test from "node:test";
import {
  getRanking,
  searchNovels,
  parseRankingDate,
  validateRankingDate,
  jstToday,
} from "../dist/api.js";
import { HttpClient } from "../dist/http.js";
import { normalizeNovel, jstToIso } from "../dist/normalize.js";
import { parseChapterPage, parseTocPage } from "../dist/scraper.js";
import { normalizeNcode } from "../dist/constants.js";

test("jstToIso makes the JST zone explicit", () => {
  assert.equal(jstToIso("2026-12-02 06:50:00"), "2026-12-02T06:50:00+09:00");
  assert.equal(jstToIso("2026-12-02 06:50"), "2026-12-02T06:50:00+09:00");
  assert.equal(jstToIso(undefined), undefined);
  assert.equal(jstToIso("not-a-date"), "not-a-date");
});

test("normalizeNovel maps a full API record", () => {
  const n = normalizeNovel({
    title: "テスト作品",
    ncode: "N9806FW",
    writer: "作者",
    story: "あらすじ",
    biggenre: 2,
    genre: 201,
    keyword: "異世界転生 魔法 R15",
    general_firstup: "2020-01-01 00:00:00",
    general_lastup: "2026-12-01 12:00:00",
    novel_type: 1,
    end: 1,
    general_all_no: 42,
    length: 123456,
    time: 248,
    isstop: 0,
    isr15: 1,
    isbl: 0,
    isgl: 0,
    iszankoku: 0,
    istensei: 1,
    istenni: 0,
    global_point: 9999,
    fav_novel_cnt: 111,
    weekly_unique: 55,
  });
  assert.equal(n.ncode, "n9806fw");
  assert.equal(n.url, "https://ncode.syosetu.com/n9806fw/");
  assert.equal(n.genre.code, 201);
  assert.equal(n.genre.nameEn, "High fantasy");
  assert.equal(n.genre.bigGenre.nameEn, "Fantasy");
  assert.deepEqual(n.keywords, ["異世界転生", "魔法", "R15"]);
  assert.equal(n.novelType, "serial");
  assert.equal(n.status, "ongoing");
  assert.equal(n.generalFirstup, "2020-01-01T00:00:00+09:00");
  assert.equal(n.contentFlags.r15, true);
  assert.equal(n.contentFlags.tensei, true);
  assert.equal(n.contentFlags.bl, false);
  assert.equal(n.readingTimeMinutes, 248);
  assert.equal(n.weeklyUnique, 55);
});

test("normalizeNovel handles the `noveltype` (no underscore) quirk and short stories", () => {
  const n = normalizeNovel({ ncode: "n0280nc", noveltype: 2, end: 0, genre: 102 });
  assert.equal(n.novelType, "short");
  assert.equal(n.status, "short");
  assert.equal(n.genre.bigGenre.nameEn, "Romance");
  const done = normalizeNovel({ ncode: "n0001a", novel_type: 1, end: 0 });
  assert.equal(done.status, "completed");
});

test("normalizeNcode validation", () => {
  assert.equal(normalizeNcode(" N9806FW "), "n9806fw");
  assert.equal(normalizeNcode("n0001a"), "n0001a");
  assert.equal(normalizeNcode("n9636x"), "n9636x");
  assert.throws(() => normalizeNcode("INVALIDCODE"), /Invalid N-code/);
  assert.throws(() => normalizeNcode("n123"), /Invalid N-code/);
  assert.throws(() => normalizeNcode(""), /Invalid N-code/);
});

const TOC_HTML = `
<div class="p-eplist">
  <div class="p-eplist__chapter">第一章 始まり</div>
  <div class="p-eplist__sublist">
    <a href="/n0001a/1/" class="p-eplist__subtitle">第一話　出発</a>
    <div class="p-eplist__update">2026/12/02 06:50</div>
  </div>
  <div class="p-eplist__sublist">
    <a href="/n0001a/2/" class="p-eplist__subtitle">第二話　到着</a>
    <div class="p-eplist__update">2026/12/02 07:00<span title="2026/12/04 14:18 改稿">（<u>改</u>）</span></div>
  </div>
</div>
<div class="c-pager">
  <a href="/n0001a/?p=4" class="c-pager__item c-pager__item--last">最後へ</a>
</div>`;

test("parseTocPage extracts episodes, sections, revisions and last page", () => {
  const { episodes, lastPage, isShortStory } = parseTocPage(TOC_HTML, "n0001a");
  assert.equal(isShortStory, false);
  assert.equal(lastPage, 4);
  assert.equal(episodes.length, 2);
  assert.equal(episodes[0].number, 1);
  assert.equal(episodes[0].title, "第一話 出発");
  assert.equal(episodes[0].section, "第一章 始まり");
  assert.equal(episodes[0].updatedAt, "2026-12-02T06:50:00+09:00");
  assert.equal(episodes[0].url, "https://ncode.syosetu.com/n0001a/1/");
  assert.equal(episodes[1].revisedAt, "2026-12-04T14:18:00+09:00");
});

test("parseTocPage detects short stories (body on TOC, no episodes)", () => {
  const html = `<div class="p-novel__title">短編集</div><div class="p-novel__body"><div class="p-novel__text"><p>本文</p></div></div>`;
  const { episodes, isShortStory } = parseTocPage(html, "n0280nc");
  assert.equal(isShortStory, true);
  assert.equal(episodes.length, 0);
});

const CHAPTER_HTML = `
<div class="p-novel__title p-novel__title--rensai">第一話　出発</div>
<div class="c-announce"><a href="/n0001a/">テスト作品</a></div>
<div class="p-novel__number">1/42</div>
<div class="p-novel__body"><div class="js-novel-text p-novel__text">
<p id="L1">　普通の<ruby>漢字<rt>かんじ</rt></ruby>です。</p>
<p id="L2"><br /></p>
<p id="L3">次の行。</p>
</div></div>`;

test("parseChapterPage extracts text, strips ruby, keeps blank lines", () => {
  const r = parseChapterPage(CHAPTER_HTML, { ncode: "n0001a", episode: 1, url: "https://ncode.syosetu.com/n0001a/1/" });
  assert.ok(r);
  assert.equal(r.title, "第一話 出発");
  assert.equal(r.novelTitle, "テスト作品");
  assert.equal(r.totalEpisodes, 42);
  assert.equal(r.text, "　普通の漢字です。\n\n次の行。");
  assert.equal(r.isShortStoryBody, false);
});

test("parseChapterPage picks the main block over preface/afterword (n3244cr regression)", () => {
  const html = `
  <div class="p-novel__title">短編集</div>
  <div class="p-novel__body">
    <div class="js-novel-text p-novel__text p-novel__text--preface"><p id="Lp1">前書きです。</p></div>
    <div class="js-novel-text p-novel__text"><p id="L1">本編一行目。</p><p id="L2">本編二行目。</p></div>
    <div class="js-novel-text p-novel__text p-novel__text--afterword"><p id="La1">後書きです。</p></div>
  </div>`;
  const r = parseChapterPage(html, { ncode: "n3244cr", episode: 1, url: "https://ncode.syosetu.com/n3244cr/" });
  assert.ok(r);
  assert.equal(r.preface, "前書きです。");
  assert.equal(r.afterword, "後書きです。");
  assert.equal(r.text, "前書きです。\n\n本編一行目。\n本編二行目。\n\n後書きです。");
  assert.equal(r.isShortStoryBody, true);
});

test("parseChapterPage returns undefined without a body", () => {
  assert.equal(parseChapterPage("<p>404</p>", { ncode: "n0001a", episode: 9, url: "x" }), undefined);
});

test("ranking date parsing and period constraints", () => {
  assert.deepEqual(parseRankingDate("2026-12-08"), { y: 2026, m: 12, d: 8 });
  assert.deepEqual(parseRankingDate("20261208"), { y: 2026, m: 12, d: 8 });
  assert.throws(() => parseRankingDate("2026-02-30"), /Invalid calendar date/);
  assert.throws(() => parseRankingDate("08-12-2026"), /Invalid date/);
  // 2026-12-08 is a Tuesday
  validateRankingDate("weekly", { y: 2026, m: 12, d: 8 });
  assert.throws(() => validateRankingDate("weekly", { y: 2026, m: 12, d: 9 }), /not a Tuesday/);
  assert.throws(() => validateRankingDate("monthly", { y: 2026, m: 12, d: 2 }), /1st of the month/);
  assert.throws(() => validateRankingDate("quarterly", { y: 2026, m: 11, d: 1 }), /Jan\/Apr\/Jul\/Oct/);
  validateRankingDate("quarterly", { y: 2026, m: 10, d: 1 });
  assert.throws(() => validateRankingDate("daily", { y: 2013, m: 4, d: 30 }), /only available from 2013-05-01/);
});

test("jstToday uses UTC+9", () => {
  // 2026-12-08T16:00Z is already 2026-12-09 01:00 in JST
  assert.deepEqual(jstToday(new Date("2026-12-08T16:00:00Z")), { y: 2026, m: 12, d: 9 });
  assert.deepEqual(jstToday(new Date("2026-12-08T14:59:00Z")), { y: 2026, m: 12, d: 8 });
});

function mockClient(handler) {
  const fetchFn = async (url) => {
    const body = handler(String(url));
    return new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return new HttpClient({ fetchFn });
}

test("searchNovels post-filters by episode count across pages", async () => {
  const mk = (ncode, eps) => ({ ncode, title: ncode, general_all_no: eps });
  const pages = {
    1: [{ allcount: 6 }, mk("n0001a", 2), mk("n0002a", 50), mk("n0003a", 9)],
    4: [{ allcount: 6 }, mk("n0004a", 7), mk("n0005a", 99), mk("n0006a", 1)],
  };
  const client = mockClient((url) => {
    const u = new URL(url);
    return pages[Number(u.searchParams.get("st"))] ?? [{ allcount: 6 }];
  });
  const r = await searchNovels(client, { limit: 3, start: 1, minEpisodes: 5, maxEpisodes: 60 });
  assert.equal(r.episodeFiltered, true);
  assert.equal(r.total, 6);
  assert.deepEqual(r.novels.map((n) => n.ncode), ["n0002a", "n0003a", "n0004a"]);
});

test("searchNovels builds of= fields and opt=weekly params", async () => {
  let seenUrl = "";
  const client = mockClient((url) => {
    seenUrl = url;
    return [{ allcount: 1 }, { ncode: "n0001a", title: "t", weekly_unique: 7 }];
  });
  const r = await searchNovels(client, { fields: ["title", "weeklyUnique"], genres: ["high-fantasy"], requireFlags: ["tensei"] });
  const u = new URL(seenUrl);
  assert.equal(u.searchParams.get("genre"), "201");
  assert.equal(u.searchParams.get("istensei"), "1");
  assert.ok(u.searchParams.get("of").split("-").includes("t"));
  assert.ok(u.searchParams.get("of").split("-").includes("n"));
  assert.equal(u.searchParams.get("opt"), "weekly");
  assert.equal(r.novels[0].weeklyUnique, 7);
});

test("searchNovels rejects length + reading-time combination", async () => {
  const client = mockClient(() => [{ allcount: 0 }]);
  await assert.rejects(() => searchNovels(client, { minLength: 100, minReadingTimeMinutes: 5 }), /mutually exclusive/);
});

test("getRanking walks back when the latest ranking is not archived yet", async () => {
  let rankCalls = 0;
  const seenRtypes = [];
  const client = mockClient((url) => {
    const u = new URL(url);
    if (u.pathname.includes("rankget")) {
      rankCalls++;
      seenRtypes.push(u.searchParams.get("rtype"));
      if (rankCalls === 1) return "Error: Invalid date.";
      return [
        { ncode: "N0001A", pt: 100, rank: 1 },
        { ncode: "N0002A", pt: 90, rank: 2 },
      ];
    }
    return [{ allcount: 0 }];
  });
  const r = await getRanking(client, { period: "daily", includeNovelInfo: false, limit: 1 });
  assert.equal(rankCalls, 2);
  assert.match(seenRtypes[0], /^\d{8}-d$/);
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].ncode, "n0001a");
  assert.equal(r.entries[0].points, 100);
});
