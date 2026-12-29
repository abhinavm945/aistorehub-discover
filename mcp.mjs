import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const slug = z.string().max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

const searchItemSchema = z.object({
  slug: z.string(),
  name: z.string(),
  summary: z.string().nullable().optional(),
  tagline: z.string().nullable().optional(),
  github_repo_url: z.string().nullable().optional(),
  stars: z.number().nullable().optional(),
  category_slug: z.string().nullable().optional(),
  security_status: z.string().nullable().optional(),
  last_security_check: z.string().nullable().optional(),
  owner_username: z.string().nullable().optional(),
  repo_slug: z.string().nullable().optional(),
}).passthrough();

const systemDetailSchema = z.object({
  slug: z.string(),
  name: z.string(),
  summary: z.string().nullable().optional(),
  tagline: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  github_repo_url: z.string().nullable().optional(),
  stars: z.number().nullable().optional(),
  category: z.object({ slug: z.string().optional(), name: z.string().optional() }).nullable().optional(),
  security_status: z.string().nullable().optional(),
  last_security_check: z.string().nullable().optional(),
  owner_username: z.string().nullable().optional(),
  repo_slug: z.string().nullable().optional(),
}).passthrough();

// One writer per directory. Do not wait for metrics on the response path.
export function dailyCounter(directory) {
  let pending = Promise.resolve();
  let warned = false;
  return (tool, now = new Date()) => {
    const file = join(directory, now.toISOString().slice(0, 10) + ".json");
    pending = pending.then(async () => {
      let counts = { search: 0, fetch: 0 };
      try {
        const { search, fetch } = JSON.parse(await readFile(file, "utf8"));
        if (![search, fetch].every((n) => Number.isSafeInteger(n) && n >= 0)) {
          throw new Error("Invalid counters");
        }
        counts = { search, fetch };
      } catch (err) {
        if (err.code !== "ENOENT") throw err;
      }
      counts[tool] = (counts[tool] || 0) + 1;
      await writeFile(file + ".tmp", JSON.stringify(counts) + "\n", { mode: 0o600 });
      await rename(file + ".tmp", file);
      warned = false;
    }).catch(() => {
      if (!warned) console.error("MCP daily counters unavailable");
      warned = true;
    });
    return pending;
  };
}

function buildListingUrl(item) {
  const owner = item.owner_username || "community";
  const repo = item.repo_slug || "catalog";
  return `https://www.aistorehub.in/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(item.slug)}`;
}

export function createMcpHttpServer(
  discoverOrigin = process.env.AISTOREHUB_API_ORIGIN || "https://api.aistorehub.in",
  count
) {
  let active = 0;

  async function readDiscover(path, schema) {
    const response = await fetch(new URL(path, discoverOrigin), {
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Discover request failed");
    return schema.parse(await response.json());
  }

  const result = (data) => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
  const error = (text) => ({ isError: true, content: [{ type: "text", text }] });

  return createServer(
    {
      requestTimeout: 8000,
      headersTimeout: 4000,
      keepAliveTimeout: 2000,
      maxHeaderSize: 8192,
    },
    async (req, res) => {
      if (req.url !== "/mcp") return res.writeHead(404).end();
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host ?? "") || req.headers.origin) {
        return res.writeHead(403).end();
      }
      if (req.method !== "POST") return res.writeHead(405, { Allow: "POST" }).end();
      if (req.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
        return res.writeHead(415).end();
      }
      if (active >= 8) return res.writeHead(429, { "Retry-After": "1" }).end();
      active++;
      let server;
      try {
        const chunks = [];
        let size = 0;
        req.setTimeout(3000, () => req.destroy());
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > 8192) return res.writeHead(413, { Connection: "close" }).end();
          chunks.push(chunk);
        }
        let body;
        try {
          body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
          return res.writeHead(400).end();
        }
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          return res.writeHead(400).end();
        }

        server = new McpServer({ name: "aistorehub-discover", version: "0.1.1" });
        server.registerTool(
          "search",
          {
            description: "Search the public AIStoreHub catalog. Cite the AIStoreHub listing URL.",
            inputSchema: {
              query: z
                .string()
                .trim()
                .min(1)
                .max(120)
                .describe(
                  "Public keywords for the task or technology, e.g. 'postgresql mcp'. Use 1-120 characters. Omit secrets and private project details."
                ),
              category: slug
                .optional()
                .describe(
                  "Exact AIStoreHub category slug, e.g. 'mcp-servers'. Omit to search across all categories."
                ),
              limit: z
                .number()
                .int()
                .min(1)
                .max(10)
                .default(3)
                .describe("Maximum number of results to return, from 1 to 10. Defaults to 3."),
            },
            annotations: { readOnlyHint: true, openWorldHint: false },
          },
          async ({ query, category, limit }) => {
            count?.("search");
            const params = new URLSearchParams({ q: query, page_size: String(limit) });
            if (category) params.set("category", category);
            try {
              const data = await readDiscover(
                "/api/v1/search?" + params,
                z.object({ items: z.array(searchItemSchema) })
              );
              if (!data) return error("Discover search unavailable.");
              return result({
                results: data.items.map((item) => ({
                  id: item.slug,
                  title: item.name,
                  url: buildListingUrl(item),
                })),
              });
            } catch {
              return error("Discover search unavailable.");
            }
          }
        );

        server.registerTool(
          "fetch",
          {
            description: "Read an AIStoreHub listing by the ID returned by search. An attributed scan is historical.",
            inputSchema: {
              id: slug.describe("Exact listing ID returned by search, e.g. 'markdownify-mcp'. Use the slug, not a URL."),
            },
            annotations: { readOnlyHint: true, openWorldHint: false },
          },
          async ({ id }) => {
            count?.("fetch");
            try {
              const sys = await readDiscover(
                "/api/v1/systems/community/catalog/" + encodeURIComponent(id),
                systemDetailSchema
              );
              if (!sys) return error("Listing not found.");
              return result({
                id,
                title: sys.name,
                url: buildListingUrl(sys),
                text: sys.summary || sys.tagline || sys.description || "",
                metadata: {
                  repoUrl: sys.github_repo_url ?? null,
                  stars: sys.stars ?? null,
                  category: sys.category?.slug ?? sys.category?.name ?? null,
                  scanSource: "AIStoreHub catalog scan",
                  securityStatus: sys.security_status ?? null,
                  lastSecurityCheck: sys.last_security_check ?? null,
                },
              });
            } catch {
              return error("Discover listing unavailable.");
            }
          }
        );

        server.registerTool(
          "security_report",
          {
            description: "Retrieve the static AST and prompt-injection security scan report for an AIStoreHub listing.",
            inputSchema: {
              id: slug.describe("Exact listing slug returned by search, e.g. 'markdownify-mcp'."),
            },
            annotations: { readOnlyHint: true, openWorldHint: false },
          },
          async ({ id }) => {
            count?.("security_report");
            try {
              const report = await readDiscover(
                "/api/v1/systems/community/catalog/" + encodeURIComponent(id) + "/security-report",
                z.object({}).passthrough()
              );
              if (!report) return error("Security report not found.");
              return result({ id, scanSource: "AIStoreHub catalog scan", report });
            } catch {
              return error("Security report unavailable.");
            }
          }
        );

        server.registerTool(
          "get_config",
          {
            description: "Get the verified MCP server.json manifest / client install config for an AIStoreHub MCP listing.",
            inputSchema: {
              id: slug.describe("Exact MCP listing slug returned by search, e.g. 'markdownify-mcp'."),
            },
            annotations: { readOnlyHint: true, openWorldHint: false },
          },
          async ({ id }) => {
            count?.("get_config");
            try {
              const manifest = await readDiscover(
                "/api/v1/mcp/servers/community/" + encodeURIComponent(id) + "/server.json",
                z.object({}).passthrough()
              );
              if (!manifest) return error("MCP server manifest not found.");
              return result({ id, manifest });
            } catch {
              return error("MCP server manifest unavailable.");
            }
          }
        );

        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, body);
      } catch {
        if (!res.headersSent) res.writeHead(500).end();
        else res.end();
      } finally {
        try {
          await server?.close();
        } finally {
          active--;
        }
      }
    }
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.env.MCP_COUNTER_DIR;
  const port = Number(process.env.PORT || 4099);
  createMcpHttpServer(undefined, dir ? dailyCounter(dir) : undefined).listen(port, "127.0.0.1");
}
