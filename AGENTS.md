# syosetu-mcp — agent notes

Unofficial stdio MCP server for Syosetu (Shosetsuka ni Naro): search novels, episode lists, chapter text, rankings. Single package, ESM TypeScript (strict, NodeNext), Node >= 18. No account/API key. Not published to npm — installed via `github:shumiq/syosetu-mcp`, so `prepare` (`npm run build`) must keep working on a fresh install.

## Commands

```sh
npm install
npm run build        # tsc -> dist/ (gitignored, but is `main`/`bin` and the published payload)
npm run typecheck    # tsc --noEmit; there is no lint/format config — don't invent one
npm test             # build + `node --test test/unit.test.mjs` (offline, mocked fetch)
npm run test:live    # build + stdio end-to-end against the real Syosetu APIs/site (network; not the default check)
npm start            # node dist/index.js — a stdio MCP server, not HTTP; it blocks waiting on stdin
```

- Tests import from `dist/*.js`, not `src/`: rebuild before running a single test, or you test stale code. Single test: `npm run build && node --test --test-name-pattern="name" test/unit.test.mjs`.
- `opencode.json` runs the local build (`node dist/index.js`), so rebuild before exercising tools through OpenCode.
- No dev server/watch mode, no CI workflows in this repo.

## Layout (read in this order)

- `src/index.ts` — entrypoint: creates `McpServer`, server instructions, registers tools + the `syosetu://genres` resource, stdio transport.
- `src/tools.ts` — zod tool schemas and result shaping. The server has no LLM: `outputLanguage` only adds a `translation` instruction field for the client model to translate Japanese payloads. Do not add translation/API calls here.
- `src/api.ts` — official APIs only (novel, ranking, rank-in): query building, ranking-date logic, episode-count post-filtering.
- `src/scraper.ts` — `ncode.syosetu.com` scraping (cheerio) for what the APIs don't expose: episode lists and chapter text. Selectors are fragile against site redesigns.
- `src/http.ts` — `HttpClient`: honest UA, timeout, one retry, TTL cache. Inject fakes via `new HttpClient({ fetchFn })` in tests.
- `src/normalize.ts` — raw API record -> normalized novel shape. `src/constants.ts` — static API tables (genres, field codes, orders, flags, type map); treat as source of truth over the README.

## API / scraper quirks (verified in code; don't "fix" blindly)

- Relative imports need `.js` extensions (NodeNext), even for `.ts` files.
- Novel API responses are `[ {allcount}, ...novels ]` — first element is a header, not a novel.
- `fields`: `weeklyUnique` has no `of` code, it's fetched via `opt=weekly`; `novelType` requested via `of=nt` comes back as `noveltype` (no underscore).
- Length filters (`minlen`/`maxlen`) and reading-time filters (`mintime`/`maxtime`) are mutually exclusive — `buildSearchUrl` throws if combined.
- `minEpisodes`/`maxEpisodes` have no API parameter: `searchNovels` pages (max 10 pages, `start <= 2000`) and post-filters on `general_all_no`; result sets `episodeFiltered: true`.
- Ranking dates: weekly = Tuesday only, monthly/quarterly = 1st (quarterly: Jan/Apr/Jul/Oct 1st), nothing before 2013-05-01. With no date, `getRanking` walks back up to 4 candidates for the latest archived ranking. `getNovelRankings` returns `[]` on the API's "Data not found" instead of erroring.
- N-codes normalize to lowercase `n` + 4 digits + 1–2 letters (`normalizeNcode`); the rank-in API call uppercases them.
- Short stories: body lives on the TOC page with no episode list — exposed as a single pseudo-episode numbered 1. TOC pages hold 100 episodes (`?p=N`).
- Chapter pages: preface/main/afterword blocks must be picked carefully (regression test for n3244cr in `test/unit.test.mjs`); keep ruby/furigana stripped and blank lines preserved.
- Dates are JST with explicit `+09:00`; `jstToday` is fixed UTC+9 (no DST).

## HTTP / config

- Env (read in `HttpClient` constructor): `SYOSETU_USER_AGENT`, `SYOSETU_TIMEOUT_MS` (default 30000), `SYOSETU_CACHE_TTL_MS` (default 300000, `0` disables; cache capped at 200 entries).
- One retry on network errors/5xx only; 404s throw immediately with `status` (and body) preserved for callers. `getJson` throws `SyosetuError` on the APIs' plain-text `Error: ...` replies.
- Keep the identifying User-Agent; Syosetu API guidelines require caching.

## Scope constraints

- Novel-focused only, per README: no user/author/comment tools, no auth. All Syosetu content stays Japanese in results; translation is presentation-time via the client.
- Version `0.1.0` is duplicated in `package.json`, `PACKAGE_VERSION` in `src/index.ts`, and the default UA in `src/http.ts` — bump all three together.
- Preserve the unofficial/not-affiliated disclaimer in `README.md`; the MIT license covers this code only, not Syosetu content.
