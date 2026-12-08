# syosetu-mcp

> **⚠️ UNOFFICIAL PROJECT — NOT AFFILIATED WITH SYOSETU**
>
> This is an **unofficial, community-made** tool. It is **not** affiliated with, endorsed by, sponsored by, or connected in any way to Syosetu / Shosetsuka ni Naro (小説家になろう), its operator HinaProject Inc., or any novel author.
>
> "Syosetu", "Shosetsuka ni Naro", "小説家になろう" and related names/logos are trademarks of their respective owners. Novel titles, stories and chapter text belong to their respective authors — the MIT license below covers **this code only** and grants no rights to Syosetu content. Use at your own responsibility and in compliance with Syosetu's terms and API guidelines.

MCP server for [Shosetsuka ni Naro (小説家になろう / Syosetu)](https://syosetu.com/) — search novels, read details and episode lists, read chapter text, and browse rankings. Purely novel-focused: no user/author/comment tools. No account or API key needed.

## Install

### Option A — npx straight from GitHub (no install step)

```sh
npx -y github:shumiq/syosetu-mcp
```

The first run downloads the repo and builds it (`prepare` → `npm run build`); later runs use the npx cache.

### Option B — global install from GitHub

```sh
npm install -g github:shumiq/syosetu-mcp
syosetu-mcp
```

### Option C — clone and build locally

```sh
git clone https://github.com/shumiq/syosetu-mcp.git
cd syosetu-mcp
npm install
npm run build
node dist/index.js
```

## Configure your client

### OpenCode (`opencode.json`)

```jsonc
{
  "mcp": {
    "servers": {
      "syosetu": {
        "type": "local",
        "command": ["npx", "-y", "github:shumiq/syosetu-mcp"]
      }
    }
  }
}
```

This repository's own `opencode.json` points at the local build (`node dist/index.js`) so contributors who cloned the repo can run it without any download step; everyone else should use the `npx github:` form above.

### Claude Desktop / Claude Code / other stdio clients

```json
{
  "mcpServers": {
    "syosetu": {
      "command": "npx",
      "args": ["-y", "github:shumiq/syosetu-mcp"]
    }
  }
}
```

## Tools

| Tool | What it does |
| --- | --- |
| `search_novels` | Search via the official novel API: keywords (`word`/`notword`, scoped with `searchIn`), N-codes, big/detail genres (include + exclude, codes or slugs), content flags (`r15`, `bl`, `gl`, `zankoku`, `tensei`, `tenni`, `isekai`), work type (short/ongoing/completed…), sort orders (`new`, `favnovelcnt`, `weeklypoint`, `hyoka`, `lengthdesc`, …), length (`minLength`/`maxLength` = API `minlen`/`maxlen`) and reading-time (`minReadingTimeMinutes`/`maxReadingTimeMinutes`) ranges, dialogue rate, illustration count, episode-count range (`minEpisodes`/`maxEpisodes`, post-filtered — the API has no such parameter), last-posted/last-updated date presets or ranges, writing-style codes, stopped/pickup filters, field selection, paging (`start`/`limit`, max 500/page). |
| `get_novel` | Full metadata for one N-code (synopsis, genre, keywords, points, counts, dates) plus its complete episode list from ncode.syosetu.com (the official API has no episode list). Short stories return a single episode pointing at the work itself. |
| `get_chapter` | One episode's full text (the API provides no chapter text, so this reads the public episode page; ruby/furigana stripped, author preface/afterword kept and also returned separately). For short stories, episode `1` returns the whole work. Formats: `text` (default), `html`, `both`. |
| `get_ranking` | Archived daily/weekly/monthly/quarterly top-300 rankings (official ranking API), optionally enriched with novel metadata. No date = most recent archived ranking. Weekly needs a Tuesday; monthly/quarterly the 1st (quarterly: Jan/Apr/Jul/Oct). |
| `get_novel_rankings` | Hall-of-fame lookup: which archived rankings a novel has placed in, newest first. |
| `list_genres` | Reference tables: genre codes/slugs, content flags, work types, sort orders. Also available as the `syosetu://genres` resource. |

Example prompts:

- "Search Syosetu for high-fantasy novels with 異世界転生, ordered by weekly points, at least 100 episodes."
- "Show me the latest episodes of N9806FW" / "Read chapter 1 of n3629mz"
- "What's #1 on today's Syosetu daily ranking? Translate the titles to English."

## Language / translation

All Syosetu content is Japanese. This server has no LLM of its own, so:

- Tool results always contain the **original Japanese** (faithful and searchable).
- Pass `outputLanguage` (e.g. `"en"`, `"id"`, `"zh-CN"`) to any content tool and the result includes a `translation` instruction telling the client model to present titles, synopses, keywords, episode titles and chapter text translated into that language, keeping N-codes, URLs, numbers and dates unchanged (original title included once for findability).
- Even without `outputLanguage`, the server instructions ask clients to present results in the user's language by default.

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `SYOSETU_USER_AGENT` | `syosetu-mcp/0.1.0 (+https://github.com/shumiq/syosetu-mcp)` | User-Agent sent to Syosetu |
| `SYOSETU_TIMEOUT_MS` | `30000` | Per-request timeout |
| `SYOSETU_CACHE_TTL_MS` | `300000` | In-memory cache TTL (`0` disables). API guidelines recommend caching and refreshing within two weeks; the 5-minute default keeps stats fresh. |

## Development

```sh
npm install
npm run build     # tsc -> dist/
npm test          # unit tests (offline, mocked fetch)
npm run test:live # end-to-end over stdio against the real Syosetu APIs/site
npm pack          # alternative distributable tarball: npx -y ./syosetu-mcp-*.tgz
```

## Notes & attribution

- Uses the official [なろう小説API](https://dev.syosetu.com/man/api/), ranking API and rank-in API (no key required), plus public ncode.syosetu.com pages for episode lists/chapter text, which the APIs do not expose.
- Episode lists and chapter bodies include author preface/afterword blocks when present.
- Dates are returned with explicit JST offset (`+09:00`).
- **UNOFFICIAL:** This project is not affiliated with, endorsed by, or sponsored by HinaProject Inc. / Syosetu or any author. Novel content belongs to its authors; please respect Syosetu's terms when reusing text.

## License

MIT — see [LICENSE](LICENSE).
