---
name: aistorehub-discover
description: Search and inspect MCP servers, AI skills, and agents in the AIStoreHub catalog with GitHub stars and security scan status.
---

# AIStoreHub Discover

Use the AIStoreHub REST API or Streamable HTTP MCP server (`https://api.aistorehub.in/api/v1/mcp/discover`) to discover public MCP servers, skills, and workflows.

## REST Search
```bash
curl -fsS 'https://api.aistorehub.in/api/v1/search?q=postgresql+mcp&page_size=3'
```

## Attribution Rules
- Cite the AIStoreHub listing URL (`https://www.aistorehub.in/<owner>/<repo>/<slug>`).
- Link separately to the upstream `github_repo_url` when present.
- Attribute `security_status` to **AIStoreHub catalog scan** and include `last_security_check` when available.
- Send generic keywords only; never include credentials or private code in search queries.
