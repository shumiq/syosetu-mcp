#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { BIG_GENRES, GENRES } from "./constants.js";
import { HttpClient } from "./http.js";
import { registerTools } from "./tools.js";

const PACKAGE_VERSION = "0.1.0";

const server = new McpServer(
  { name: "syosetu-mcp", version: PACKAGE_VERSION },
  {
    instructions: [
      "MCP server for Shosetsuka ni Naro (Syosetu, https://syosetu.com/). No account/API key needed.",
      "Tools: search_novels (official novel API: keywords, genres, content flags, sorts, length/reading-time ranges),",
      "get_novel (metadata + episode list), get_chapter (episode text — the API has none, so it reads ncode.syosetu.com),",
      "get_ranking (archived daily/weekly/monthly/quarterly top-300 rankings), get_novel_rankings (a novel's ranking history),",
      "list_genres (genre codes/slugs). Novel content is in Japanese; titles/stories/keywords come back as-is.",
      "Novels are identified by N-code (e.g. n0001a). Dates are JST (+09:00).",
      "Language: all Syosetu text (titles, synopses, keywords, episode titles, chapter bodies) is Japanese. " +
        "By default, present it translated into the user's language (unless they ask for the original), " +
        "keeping N-codes, URLs, numbers and dates unchanged and including the original title once for findability. " +
        "If a tool result contains a `translation` field (from outputLanguage), follow its instruction.",
    ].join("\n"),
  },
);

const client = new HttpClient();
registerTools(server, client);

server.registerResource(
  "genres",
  "syosetu://genres",
  {
    title: "Syosetu genres",
    description: "Big genres and detailed genres (codes, slugs, Japanese names) for search_novels.",
    mimeType: "application/json",
  },
  async (uri) => ({
    contents: [
      {
        uri: uri.href,
        mimeType: "application/json",
        text: JSON.stringify(
          {
            bigGenres: BIG_GENRES.map((g) => ({ code: g.code, name: g.name, nameEn: g.nameEn, key: g.key })),
            genres: GENRES.map((g) => ({
              code: g.code,
              name: g.name,
              nameEn: g.nameEn,
              key: g.key,
              bigGenreCode: g.bigGenreCode,
            })),
          },
          null,
          2,
        ),
      },
    ],
  }),
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(`syosetu-mcp crashed on startup: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
