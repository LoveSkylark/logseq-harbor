# logseq-harbor

Containers for running Logseq's sync server, web app, and MCP server on your own machine.

| Service | Image | Port | What it does |
| --- | --- | --- | --- |
| `sync` | `localhost/logseq-sync` | (none published) | DB sync server (SQLite storage, filesystem assets), reached through the proxy at `/sync/` |
| `proxy` | `nginx:alpine` | 8080 | Single entry point: `/` web app, `/sync/` sync, `/mcp` graph list, `/mcp/<route>` one graph's MCP |
| `web` | `localhost/logseq-web` | none | Logseq web app served by nginx, reached through the proxy (only when `web: true`) |
| `mcp` | `localhost/logseq-mcp` | (none published) | Logseq desktop app under Xvfb, with its MCP HTTP server enabled; one container per graph, reached through the proxy |

The `mcp` service signs in to your Logseq account with credentials from `config.yaml` and downloads one
sync graph on first start. It then keeps that graph open, so MCP always has a graph to work on. No GUI,
VNC, or browser is needed.

`harbor.ps1` (Windows) and `harbor.sh` (Linux) start the stack. They start sync, optionally web, and one
MCP container per graph listed in `config.yaml`. Each graph's files are also mounted on the host.

## How it works

Harbor runs the real Logseq app, headless, once per graph. It does not reimplement Logseq.

1. **Sync server (`sync`)** is Logseq's own DB sync server, running on your machine. It stores every graph
   that your Logseq account syncs, plus the account's encryption key. The graph data is stored on your machine.
   Sign-in still uses your Logseq account.
2. **Web app (`web`, optional)** is Logseq's web client. It connects to the same sync server through the proxy.
3. **MCP containers (`mcp`, one per graph)** each sign in to your account with `config.yaml`. On first start they
   download their graph from the sync server, mark it as downloaded, and open it in the Logseq app running under a
   virtual display (Xvfb). The app's built-in MCP server (the one you enable in Logseq's settings) is switched on
   for that container.
4. **Proxy (`proxy`)** is the single entry point on port 8080. It serves the web app, forwards `/sync/` to the
   sync server, and forwards `/mcp/<route>` to the matching graph's container. `/mcp` lists the graphs and their
   URLs for clients that connect to several graphs.

Each graph's MCP server is reached only through its proxy route. No host ports are published for the graph containers. The route needs the
`logseq_mcp_token` bearer token. The sync server uses your Logseq login, and the web app uses `web_user` and
`web_password`.

### Why use it

- **Your graphs without a desktop window.** The MCP containers keep graphs open with no GUI, so an assistant can
  read and write them while the desktop app is closed or on another machine.
- **Same engine as the app.** Tools run inside Logseq's own DB engine, so reads and writes follow the app's rules
  for blocks, properties, references, and queries, not a re-implementation of its file format.
- **Your data stays local.** Graph data and the sync server's storage live on your machine, under `sync_data_dir`
  and `graphs_dir`. Sign-in still uses your Logseq account.
- **Several graphs, one setup.** Add a name under `graphs:` and run `harbor.ps1 update`. Clients such as the
  [Harbor Connect extension](./extensions/logseq-harbor-connect/README.md) read `/mcp` and connect to all of them.

### How it differs from a standard MCP server

A typical MCP server is a small program that wraps an API or reads files directly. It exposes tools that call that
API, and it has no copy of the application's own logic.

| | Standard MCP server | logseq-harbor |
| --- | --- | --- |
| What runs | A wrapper process that calls an API or parses files | The real Logseq app, headless, one per graph |
| Where the data comes from | Whatever the wrapper reads (files, an API, or a database you point it at) | Your Logseq account's graphs, downloaded from your own sync server |
| Rules for writes and queries | Re-implemented by the wrapper | Logseq's own DB engine |
| Graphs | Usually one per server instance | One container per graph, all listed at `/mcp` |
| Access | Usually a local stdio connection | HTTP with a bearer token, behind one proxy with a route per graph |
| Needs the desktop app | No | No, the app runs inside the container |

Harbor adds the moving parts (sync server, proxy, one container per graph, and the credentials). In exchange, MCP
sees the same graphs and behaves like the app.

## Prerequisites

- Podman. The scripts call the `podman` CLI; set `HARBOR_RUNTIME_ARGS` if you use a remote machine
  (on Windows the default is `--remote --connection podman-machine-default-root`).
- A checkout of the Logseq source tree next to this repo, as a sibling folder named `logseq`.
  The images are built from that folder. The `logseq` repo is never modified; the MCP image
  applies its small patches to a copy of the source at build time.
- A Logseq account that owns the sync graphs you want MCP to use

## Configuration

Copy [config.example.yaml](config.example.yaml) to `config.yaml` next to the scripts and fill in your values.
Do not commit `config.yaml`; `.gitignore` already excludes it.

```yaml
graphs:
  - my-graph
  - another-graph
web: true
web_user: <username for the web app>
web_password: <password for the web app>
graphs_dir: ~/logseq-harbor/graphs
db_sync_admin_token: <random string>
logseq_mcp_token: <random string>
logseq_username: <your Logseq account email>
logseq_password: <your Logseq account password>
# Needed for encrypted graphs (most of them). Headless MCP containers cannot ask for it.
logseq_e2ee_password: <your Logseq encryption password>
# Optional, defaults to http://localhost:8080/sync
# db_sync_base_url: http://localhost:8080/sync
```

- `graphs`: one MCP container starts per entry. Each one is reached through its `/mcp/<route>` on the proxy; no host port is published.
- `web`: `true` starts the web app behind the proxy at `http://localhost:8080/`; `false` skips it. The proxy starts either way.
- `web_user` / `web_password`: HTTP basic auth for the web app at `/` (required when `web: true`). Sync (`/sync/`) uses the Logseq login, and MCP uses its bearer token, so neither uses these.
- `graphs_dir`: host folder for the graph files. Each graph is mounted at `<graphs_dir>/<graph>`.
  `~` means your home folder.
- `sync_data_dir`: optional host folder for the sync server's data (`index.sqlite`, assets, graphs). Defaults to
  `~/logseq-harbor/sync-data`. It holds the account encryption key, so back it up.

Only use plain `key: value` pairs and the `graphs:` list. Do not add inline comments after values.
Values can be set in the environment instead, which overrides `config.yaml` (for example
`LOGSEQ_PASSWORD`). Generate the two tokens with any secure random generator, for example
`python -c "import secrets; print(secrets.token_urlsafe(32))"`.

`logseq_password` and `logseq_e2ee_password` are stored in plain text in `config.yaml` for now. Keep that file private.
`logseq_e2ee_password` is the encryption password you use in the desktop app. Headless MCP containers need it to
download encrypted graphs; without it their graphs stay empty. It is optional for unencrypted graphs.

### HTTPS on Linux

For remote browser access, configure `web_tls_dir` in `config.yaml` with an absolute path or a
`~/` path containing `server.crt` and `server.key`. The certificate must be valid for the address
used by the browser and trusted on each client device. Keep the private key confidential. Run
`./harbor.sh up` to serve HTTPS on port 8080; plain HTTP remains available only on host localhost
port 8081. To expose HTTP on port 8081 to the LAN temporarily, set `web_http_lan: true` and run
`./harbor.sh update`. HTTP transmits credentials and data unencrypted; browsers also do not provide
the secure storage APIs Logseq needs when using HTTP on a LAN IP. Remove the setting or set it to
`false` and run `update` to restrict HTTP to localhost again. The Linux web server also forwards
`/sync/` to the sync container. Without
`web_tls_dir`, Linux retains the existing HTTP-only behavior.

Browser storage is scoped to the origin, so switching from HTTP to HTTPS or between hosts starts
with separate browser-local data. This setting applies to `harbor.sh`, not `harbor.ps1`.

The Linux launcher exposes a bearer-protected JSON graph list at `/mcp` and proxies each graph at
`/mcp/<route>`. The list uses the scheme and host of the request, so its URLs work for both LAN
and localhost clients. Run `./harbor.sh update` after adding or removing graphs. Linux also keeps
the existing direct MCP ports for compatibility; those ports use HTTP, so use the HTTPS proxy on
untrusted networks. Python 3 is required to generate the proxy configuration.

## Build

Build the images and the packaged skill and extension from this folder. Run it again after changes to `logseq`, `sync`, `web`, `mcp`, `skills/logseq-harbor` or `extensions/logseq-harbor-connect`:

```powershell
.\build.ps1
```

On Linux or macOS, or in Git Bash, use `./build.sh` instead. It does the same work and needs `zip` or `python3` for the skill zip.

It writes `skills/logseq-harbor.zip` and `extensions/logseq-harbor-connect/logseq-harbor-connect.mcpb`.
The MCP build is slow the first time. Dependency installs run before the source is copied, so
later source-only changes only rerun the compile steps.

## Run

```powershell
.\harbor.ps1 up        # or: ./harbor.sh up
.\harbor.ps1 update    # start MCP containers for graphs added to config.yaml since the last run
.\harbor.ps1 update clear  # also remove MCP containers for graphs removed from config.yaml
.\harbor.ps1 status    # list the containers and the active MCP portals
.\harbor.ps1 stop      # remove the containers (data volumes are kept)
```

`up` and `status` print every active MCP portal (graph name and URL). `update` leaves running containers
alone and only creates the MCP containers that do not exist yet, so it needs the sync container to be
running.

Graph names may contain spaces (for example `Campaign - Northern Light`). The folder and mount path use the
exact name. Container and volume names use a slug with only letters, digits, `-` and `_`, so the example
becomes `logseq-mcp-Campaign---Northern-Light` and `mcp-data-Campaign---Northern-Light`.

- Sync: through the proxy at `http://localhost:8080/sync/` (the web app and clients use the same origin)
- Proxy: `http://localhost:8080`
  - `/` web app (only when `web: true`)
  - `/sync/` sync server (`/sync` redirects there)
  - `/mcp` object with `generated_at`, `instructions` and `graphs` (each with `graph`, `route`, `url`).
    Needs `Authorization: Bearer <logseq_mcp_token>` (`401` otherwise), like the graph routes.
    It is a snapshot from the last `up` or `update`, so a new graph appears only after `harbor.ps1 update`.
  - `/mcp/<route>` MCP for one graph, with `Authorization: Bearer <logseq_mcp_token>`. The route is the
    graph name lowercased, with each run of other characters turned into `-`
    (`Campaign - 7th Trial` becomes `campaign-7th-trial`). Routes are case-sensitive.

The proxy is generated from the running containers on `up` and `update`. nginx resolves upstreams at
startup, so after restarting an MCP container, restart `logseq-proxy` too.

Multiple graphs can be used from one Claude Desktop client with
[extensions/logseq-harbor-connect](./extensions/logseq-harbor-connect/README.md). It reads `/mcp` and
connects to every graph listed there.

On first start, each MCP container signs in, downloads its graph into `<graphs_dir>/<graph>`, writes a
marker file (`.downloaded-<graph>`) in its data volume, and restarts the app with the graph open. Later
starts skip the download.

Check an MCP container:

```powershell
podman logs --tail 20 logseq-mcp-<graph>
```

The endpoint returns `401` without the token and `200` with it.

## Persistence

| Volume or folder | Holds |
| --- | --- |
| `<sync_data_dir>` (host, default `~/logseq-harbor/sync-data`) | Sync server data: `index.sqlite` with the account key, graphs, assets |
| `mcp-data-<graph>` | Each MCP container's home folder: lifecycle state and the download marker |
| `<graphs_dir>/<graph>` (host) | The graph's files, mounted into the MCP container |

Removing containers keeps the data. Use `podman volume rm` only when you want to start over. Deleting
`mcp-data-<graph>` makes the next start download that graph again.

## Troubleshooting

- **`Graph is absent or stopped by deletion`** in the MCP log: the local graph record is missing.
  The bootstrap creates it before the download. Check that the name under `graphs:` matches the graph
  name shown in the Logseq app.
- **`sign-in failed`**: check `logseq_username` and `logseq_password` in `config.yaml`. The account must not
  require MFA.
- **`Missing favorites page`** in the worker log: this is not fatal. Sync and API reads continue.
- **Sync websocket `ws-stale-timeout` warnings**: the client reconnects by itself.

## Layout

- `harbor.ps1`, `harbor.sh`: run the stack (PowerShell and bash)
- `build.ps1`, `build.sh`: build the three images, then rebuild the skill zip and the extension package (PowerShell and bash)
- `extensions/logseq-harbor-connect/`: Claude Desktop extension that connects to every graph listed by `/mcp`
- `skills/logseq-harbor/`: agent skill for DB graphs, including `reference/harbor-multi-graph.md`
- `config.yaml`: your graphs, web switch, host graph folder and credentials (git-ignored)
- `sync/Dockerfile`, `web/Dockerfile`: sync and web images, built from the `logseq` source
- `mcp/Dockerfile`: builds the Electron app and creates the headless runtime image
- `mcp/patch-mcp-source.py`: build-time patches that enable env-based MCP config, the `/api`
  download route, and the snapshot-URL fix (the sync server returns `localhost` URLs)
- `mcp/bootstrap-graph.js`: headless sign-in and one-time graph download
- `mcp/entrypoint.sh`: starts the virtual display and keeps the app running with the graph open
