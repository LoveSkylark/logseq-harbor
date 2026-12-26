#!/usr/bin/env python3
"""Generate the Linux MCP graph index and nginx routes."""

import datetime
import json
import os
import pathlib
import re
import sys


def main():
    output = pathlib.Path(sys.argv[1])
    tls = sys.argv[2] == "true"
    web = sys.argv[3] == "true"
    entries = sys.argv[4:]
    if len(entries) % 3:
        sys.exit("invalid MCP portal metadata")
    token = os.environ.get("LOGSEQ_MCP_TOKEN", "")
    if not token or any(ord(char) < 32 or ord(char) == 127 for char in token):
        sys.exit("LOGSEQ_MCP_TOKEN must be nonempty and contain no control characters")
    token_pattern = "".join(f"\\\\x{byte:02x}" for byte in token.encode("utf-8"))

    template = (pathlib.Path(__file__).parent / "nginx-tls.conf").read_text(encoding="utf-8")
    if not tls:
        tls_config = """    listen 443 ssl;
    server_name _;

    ssl_certificate /etc/harbor-tls/server.crt;
    ssl_certificate_key /etc/harbor-tls/server.key;
    ssl_protocols TLSv1.2 TLSv1.3;
"""
        if template.count(tls_config) != 1:
            sys.exit("nginx TLS template has changed unexpectedly")
        template = template.replace(tls_config, "    server_name _;\n")
    if not web:
        template = template.replace(
            "    location ~ \\.mjs$ {",
            "    location / { return 404; }\n\n    location ~ \\.mjs$ {\n        return 404;",
        )

    routes = [
        """    location = /mcp {
        if ($http_authorization !~ "^Bearer TOKEN$") { return 401; }
        if ($http_host !~ '^(?:[a-zA-Z0-9._-]+|\\[[0-9a-fA-F:.]+\\])(?::[0-9]{1,5})?$') { return 400; }
        default_type application/json;
        sub_filter_types application/json;
        sub_filter_once off;
        sub_filter 'http://__HARBOR_ORIGIN__' '$scheme://$http_host';
        alias /etc/harbor-proxy/index.json;
    }""".replace("TOKEN", token_pattern)
    ]
    graphs = []
    seen = {}
    for container, graph, port in zip(entries[::3], entries[1::3], entries[2::3]):
        route = re.sub(r"[^a-z0-9]+", "-", graph.translate(
            str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")
        )).strip("-")
        if not route or route in seen:
            sys.exit(f"invalid or duplicate MCP route for graph {graph!r}")
        if not re.fullmatch(r"logseq-mcp-[A-Za-z0-9_-]+", container):
            sys.exit(f"invalid MCP container name {container!r}")
        if not port.isascii() or not port.isdigit() or not 1 <= int(port) <= 65535:
            sys.exit(f"invalid published port for graph {graph!r}")
        seen[route] = graph
        graphs.append({
            "graph": graph,
            "route": route,
            "url": f"http://__HARBOR_ORIGIN__/mcp/{route}",
        })
        routes.append(f"""    location = /mcp/{route} {{
        proxy_pass http://{container}:12315/mcp;
        proxy_set_header Host localhost:{port};
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_http_version 1.1;
        proxy_buffering off;
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }}""")
    graphs.sort(key=lambda graph: graph["graph"])
    index = {
        "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "instructions": [
            "Each graph runs in its own MCP server at its route.",
            "Use the bearer token from config.yaml as Authorization: Bearer <logseq_mcp_token>.",
            "Run harbor.sh update after changing the graph list.",
        ],
        "graphs": graphs,
    }

    output.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(output, 0o700)
    for name, content, mode in (
        ("nginx.conf", template, 0o600),
        ("routes.conf", "\n\n".join(routes) + "\n", 0o600),
        ("index.json", json.dumps(index, ensure_ascii=True) + "\n", 0o644),
    ):
        path = output / name
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
        with os.fdopen(fd, "w", encoding="utf-8") as file:
            file.write(content)
        os.chmod(path, mode)


if __name__ == "__main__":
    main()
