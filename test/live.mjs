/**
 * Live end-to-end test: spawns the built server over stdio and calls every
 * tool against the real Syosetu APIs/site. Run with `npm run test:live`.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, "dist", "index.js")],
  cwd: root,
});
const client = new Client({ name: "syosetu-mcp-live-test", version: "0.1.0" });
await client.connect(transport);

function parse(result) {
  assert.ok(!result.isError, `tool error: ${result.content?.[0]?.text}`);
  return JSON.parse(result.content[0].text);
}
const ok = (name, extra = "") => console.log(`PASS ${name}${extra ? ` — ${extra}` : ""}`);

const tools = (await client.listTools()).tools.map((t) => t.name).sort();
assert.deepEqual(tools, ["get_chapter", "get_novel", "get_novel_rankings", "get_ranking", "list_genres", "search_novels"]);
ok("tools/list", tools.join(", "));

const resources = await client.listResources();
assert.ok(resources.resources.some((r) => r.uri === "syosetu://genres"), "genres resource missing");
ok("resources/list", resources.resources.map((r) => r.uri).join(", "));

// search_novels
const search = parse(await client.callTool({
  name: "search_novels",
  arguments: { word: "異世界", order: "weeklypoint", limit: 5, genres: ["high-fantasy"] },
}));
assert.equal(search.novels.length, 5);
assert.ok(search.total > 0);
for (const n of search.novels) {
  assert.match(n.ncode, /^n\d{4}[a-z]{1,2}$/);
  assert.equal(n.genre.code, 201);
  assert.ok(n.title);
}
ok("search_novels (word+genre+order)", `total=${search.total}, first=${search.novels[0].ncode} "${search.novels[0].title.slice(0, 30)}…"`);

// search with episode post-filter + reading time (no word => newest weeklypoint)
const serial = search.novels.find((n) => n.generalAllNo > 3) ?? search.novels[0];
ok("picked serial candidate", `${serial.ncode} episodes=${serial.generalAllNo}`);

// get_ranking (daily, enriched)
const ranking = parse(await client.callTool({
  name: "get_ranking",
  arguments: { period: "daily", limit: 3 },
}));
assert.equal(ranking.entries.length, 3);
assert.equal(ranking.entries[0].rank, 1);
assert.ok(ranking.entries[0].novel?.title, "ranking entry should be enriched with novel info");
ok("get_ranking daily", `rtype=${ranking.rtype}, #1=${ranking.entries[0].ncode} pt=${ranking.entries[0].points} "${ranking.entries[0].novel.title.slice(0, 25)}…"`);

// get_ranking weekly without enrichment
const weekly = parse(await client.callTool({
  name: "get_ranking",
  arguments: { period: "weekly", limit: 2, includeNovelInfo: false },
}));
assert.match(weekly.rtype, /-w$/);
ok("get_ranking weekly", `rtype=${weekly.rtype}`);

// get_novel (episodes sliced)
const detail = parse(await client.callTool({
  name: "get_novel",
  arguments: { ncode: serial.ncode, episodeLimit: 3 },
}));
assert.equal(detail.novel.ncode, serial.ncode);
assert.ok(detail.novel.story?.length > 0, "story synopsis expected");
assert.equal(detail.episodes.length, 3);
assert.equal(detail.episodes[0].number, 1);
assert.ok(detail.episodes[0].url.endsWith("/1/"));
ok("get_novel", `"${detail.novel.title.slice(0, 30)}…" episodes=${detail.episodeCount}, ep1="${detail.episodes[0].title}" updated=${detail.episodes[0].updatedAt}`);

// get_chapter episode 1
const chapter = parse(await client.callTool({
  name: "get_chapter",
  arguments: { ncode: serial.ncode, episode: 1 },
}));
assert.ok(chapter.content.length > 200, `chapter text too short (${chapter.content.length})`);
assert.ok(!chapter.content.includes("<p"), "chapter text must be plain text, not HTML");
assert.equal(chapter.totalEpisodes, detail.episodeCount);
ok("get_chapter serial ep1", `chars=${chapter.characterCount}, total=${chapter.totalEpisodes}, title="${chapter.title}"`);
console.log("  preview:", chapter.content.split("\n").filter(Boolean)[0].slice(0, 80));

// short story: content lives at the TOC URL
const shorts = parse(await client.callTool({
  name: "search_novels",
  arguments: { type: "short", order: "favnovelcnt", limit: 2 },
}));
const shortNcode = shorts.novels[0].ncode;
const shortChapter = parse(await client.callTool({
  name: "get_chapter",
  arguments: { ncode: shortNcode, episode: 1 },
}));
assert.ok(shortChapter.content.length > 100, "short story text too short");
const shortToc = parse(await client.callTool({
  name: "get_novel",
  arguments: { ncode: shortNcode, includeEpisodes: true },
}));
assert.equal(shortToc.isShortStory, true);
assert.equal(shortToc.episodeCount, 1);
ok("short story via base URL", `${shortNcode} chars=${shortChapter.characterCount}`);

// ranking history for the #1 daily novel (may legitimately be empty)
const history = parse(await client.callTool({
  name: "get_novel_rankings",
  arguments: { ncode: ranking.entries[0].ncode },
}));
assert.ok(Array.isArray(history.appearances));
ok("get_novel_rankings", `${ranking.entries[0].ncode} appearances=${history.appearancesCount}`);

// invalid N-code is a clean tool error, not a crash
const bad = await client.callTool({ name: "get_novel", arguments: { ncode: "INVALIDCODE" } });
assert.equal(bad.isError, true);
assert.match(bad.content[0].text, /Invalid N-code/);
ok("invalid ncode -> tool error");

// list_genres
const genres = parse(await client.callTool({ name: "list_genres", arguments: {} }));
assert.equal(genres.genres.length, 21);
assert.equal(genres.bigGenres.length, 6);
ok("list_genres", "21 genres, 6 big genres");

// outputLanguage -> translation instruction for presenting in the user's language
const translated = parse(await client.callTool({
  name: "search_novels",
  arguments: { order: "new", limit: 1, outputLanguage: "en" },
}));
assert.equal(translated.translation?.targetLanguage, "en");
assert.equal(translated.translation?.sourceLanguage, "ja");
assert.match(translated.translation?.instruction ?? "", /translated into en/);
// "ja" (or omitted) must not add a translation block
const untranslated = parse(await client.callTool({
  name: "search_novels",
  arguments: { order: "new", limit: 1, outputLanguage: "ja" },
}));
assert.equal(untranslated.translation, undefined);
ok("outputLanguage translation instruction", "en adds translation block, ja omits it");

await client.close();
console.log("\nAll live checks passed.");
