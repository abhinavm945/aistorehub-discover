import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMcpHttpServer, dailyCounter } from "./mcp.mjs";

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

test("search and fetch tools return AIStoreHub catalog data and increment dailyCounter", async () => {
  const mockApi = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url.startsWith("/api/v1/search")) {
      res.end(
        JSON.stringify({
          items: [
            {
              slug: "markdownify-mcp",
              name: "Markdownify MCP",
              summary: "Convert files to markdown",
              github_repo_url: "https://github.com/zcaceres/markdownify-mcp",
              stars: 1420,
              owner_username: "community",
              repo_slug: "catalog",
            },
          ],
        })
      );
      return;
    }
    if (req.url === "/api/v1/systems/community/catalog/markdownify-mcp") {
      res.end(
        JSON.stringify({
          slug: "markdownify-mcp",
          name: "Markdownify MCP",
          summary: "Convert files and web pages to Markdown",
          github_repo_url: "https://github.com/zcaceres/markdownify-mcp",
          stars: 1420,
          category: { slug: "mcp-servers", name: "MCP Servers" },
          security_status: "PASSED",
          last_security_check: "2026-12-28",
          owner_username: "community",
          repo_slug: "catalog",
        })
      );
      return;
    }
    if (req.url === "/api/v1/systems/community/catalog/markdownify-mcp/security-report") {
      res.end(
        JSON.stringify({
          security_status: "PASSED",
          security_score: 96,
          scanned_files: 14,
        })
      );
      return;
    }
    if (req.url === "/api/v1/mcp/servers/community/markdownify-mcp/server.json") {
      res.end(
        JSON.stringify({
          name: "io.github.zcaceres/markdownify-mcp",
          packages: [{ registryType: "npm", identifier: "markdownify-mcp" }],
        })
      );
      return;
    }
    res.writeHead(404).end();
  });

  const apiOrigin = await listen(mockApi);
  const counterDir = await mkdtemp(join(tmpdir(), "aistorehub-mcp-"));
  const counter = dailyCounter(counterDir);
  const mcpServer = createMcpHttpServer(apiOrigin, counter);
  const mcpOrigin = await listen(mcpServer);

  try {
    const rpc = async (method, params, id = 1) => {
      const r = await fetch(`${mcpOrigin}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      });
      assert.equal(r.status, 200);
      return r.json();
    };

    const searchRes = await rpc("tools/call", {
      name: "search",
      arguments: { query: "markdownify", limit: 3 },
    }, 1);
    const searchParsed = JSON.parse(searchRes.result.content[0].text);
    assert.equal(searchParsed.results[0].id, "markdownify-mcp");
    assert.equal(searchParsed.results[0].url, "https://www.aistorehub.in/community/catalog/markdownify-mcp");

    const fetchRes = await rpc("tools/call", {
      name: "fetch",
      arguments: { id: "markdownify-mcp" },
    }, 2);
    const fetchParsed = JSON.parse(fetchRes.result.content[0].text);
    assert.equal(fetchParsed.title, "Markdownify MCP");
    assert.equal(fetchParsed.metadata.scanSource, "AIStoreHub catalog scan");
    assert.equal(fetchParsed.metadata.securityStatus, "PASSED");

    const secRes = await rpc("tools/call", {
      name: "security_report",
      arguments: { id: "markdownify-mcp" },
    }, 3);
    const secParsed = JSON.parse(secRes.result.content[0].text);
    assert.equal(secParsed.scanSource, "AIStoreHub catalog scan");
    assert.equal(secParsed.report.security_status, "PASSED");

    const cfgRes = await rpc("tools/call", {
      name: "get_config",
      arguments: { id: "markdownify-mcp" },
    }, 4);
    const cfgParsed = JSON.parse(cfgRes.result.content[0].text);
    assert.equal(cfgParsed.manifest.name, "io.github.zcaceres/markdownify-mcp");

    const getRes = await fetch(`${mcpOrigin}/mcp`, { method: "GET" });
    assert.equal(getRes.status, 405);

    const ctRes = await fetch(`${mcpOrigin}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "{}",
    });
    assert.equal(ctRes.status, 415);

    const todayFile = join(counterDir, new Date().toISOString().slice(0, 10) + ".json");
    await counter("search");
    const counts = JSON.parse(await readFile(todayFile, "utf8"));
    assert.equal(counts.search, 2);
    assert.equal(counts.fetch, 1);
  } finally {
    mcpServer.close();
    mockApi.close();
    await rm(counterDir, { recursive: true, force: true });
  }
});
