# Logseq Harbor Connect for Claude Desktop

One Desktop Extension that connects Claude to several Logseq MCP graphs at once,
for example the per-graph containers started by `logseq-harbor`. Each graph keeps
its own tools. Every tool name is prefixed with the graph's slug, and each tool
description starts with `[Graph: <name>]`.

For a graph named `Work - Sensa`, the slug is `Work-Sensa`, so its `getPage` tool
appears as `Work-Sensa__getPage`. Slugs keep only letters, digits, and hyphens.

## Build

```powershell
.\build.ps1
```

The package is written to `logseq-harbor-connect.mcpb` in this folder. Pass `-OutputPath`
to choose another location. The standard package is tracked in Git; rebuild and
commit it when the extension changes. Other `.mcpb` output files are ignored.

## Install

In Claude Desktop, open **Settings > Desktop app**, choose **Manage** next to
**Extensions**, then **Advanced settings > Install Extension...** and select the
`.mcpb` file.

Configure these fields:

- **Logseq proxy URL**: the root address of the Harbor reverse proxy, default
  `http://127.0.0.1:8080`. The bridge reads the graph list from its `/mcp`
  endpoint and connects to each graph at `/mcp/<route>`. New graphs appear after
  Harbor regenerates the proxy and the extension restarts.
- **Logseq MCP token**: the `logseq_mcp_token` value from Harbor's `config.yaml`.
  Harbor's MCP containers and the proxy's `/mcp` page all require it.
- **Allow remote HTTP for testing**: disabled by default. Enable only temporarily
  on a trusted network when using an HTTP LAN endpoint. HTTP exposes the MCP
  token and graph traffic to anyone able to observe the connection.
- **CA certificate path (optional)**: for a private CA, copy the public `ca.crt`
  from the Harbor host to this computer and enter its full path, for example
  `C:\Users\YourName\logseq-harbor\ca.crt`. Do not copy the CA private key.
  Leave this blank for local HTTP or a publicly trusted certificate. Node reads
  this certificate at startup; restart the extension after changing it.

For remote access, prefer the HTTPS address, for example
`https://192.168.101.202:8080`. The certificate must be valid for that address.
For temporary HTTP testing, enable **Allow remote HTTP for testing** and use
the Harbor LAN HTTP endpoint, for example `http://192.168.101.202:8081`.
Disable the option and switch to HTTPS when the certificate is ready.

## Behavior

- The proxy URL must be a root address without credentials or a path. HTTPS and
  HTTP on loopback (`127.0.0.1`, `localhost`, or `[::1]`) are allowed by default;
  remote HTTP requires the explicit testing option.
- Each graph from `/mcp` must be a `/mcp/<route>` URL on the configured proxy
  origin. Equivalent loopback hostnames are normalized to the configured host.
  Redirects are rejected so the token is not forwarded to another server.
- The bridge connects to every graph at startup. A graph that can't connect is
  logged and skipped, and the others keep working. If none connect, the bridge exits.
- Tool calls go to the graph named by the prefix. An unknown prefix returns an error.
- Graph names must produce unique slugs, so `Work - Sensa` and `Work-Sensa`
  can't both be configured.

## Tests

```powershell
node --test server/graphs.test.js server/index.test.js
```
