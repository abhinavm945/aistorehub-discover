# AIStoreHub Discover MCP

[![AIStoreHub](https://www.aistorehub.in/api/badge/system/community/catalog/skillsllm-discover?variant=mcp&style=flat)](https://www.aistorehub.in/community/catalog/skillsllm-discover)
[![AIStoreHub Security Check](https://img.shields.io/badge/AIStoreHub-Security%20Audit-10b981?style=flat)](https://www.aistorehub.in/security-check)

Find agent skills, MCP servers, and AI developer tools in the [AIStoreHub catalog](https://www.aistorehub.in/).

## Connect to the Remote MCP Server
Use `https://api.aistorehub.in/api/v1/mcp/discover` with any Streamable HTTP MCP client:

### Codex CLI
```bash
codex mcp add aistorehub --url https://api.aistorehub.in/api/v1/mcp/discover
codex mcp list
```

### Claude Code
```bash
claude mcp add --transport http aistorehub https://api.aistorehub.in/api/v1/mcp/discover
claude mcp list
```

### Cursor (`.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "aistorehub": {
      "url": "https://api.aistorehub.in/api/v1/mcp/discover"
    }
  }
}
```

## Install the Standalone Skill in Codex
```text
Use $skill-installer to install the skill from https://github.com/abhinavm945/aistorehub-discover/tree/main/skills/aistorehub-discover
```

## Run the Standalone MCP Server Locally
With Node.js 22+:
```bash
npm ci --ignore-scripts
npm test
npm start
```
Listens on `http://127.0.0.1:4099/mcp` and proxies read-only `search` and `fetch` tool calls to `AISTOREHUB_API_ORIGIN` (default `https://api.aistorehub.in`).
