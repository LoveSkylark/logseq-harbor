const loopbackHosts = new Set(["127.0.0.1", "localhost", "[::1]"]);

// Tool names are prefixed with this slug, so the slug must stay within Claude's
// tool-name character set (letters, digits, hyphens) and must not contain "__".
function slugify(name) {
  return name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

// The proxy root, e.g. http://127.0.0.1:8080. Graph routes are discovered from /mcp.
function parseProxyUrl(text, allowRemoteHttp = false) {
  let url;
  try {
    url = new URL(String(text).trim());
  } catch {
    throw new Error("The Logseq proxy URL is not a valid URL.");
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && (loopbackHosts.has(url.hostname) || allowRemoteHttp === true))) {
    throw new Error("The Logseq proxy URL must use HTTPS, or HTTP on a loopback address. Enable remote HTTP only for temporary testing.");
  }
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("The Logseq proxy URL should be the root address, such as http://127.0.0.1:8080.");
  }
  return url;
}

// Entries come from the proxy's /mcp list: { graphs: [{ graph, route, url }] }.
// The bare array used by earlier proxies is still accepted.
function parseGraphList(value, proxyUrl) {
  const entries = Array.isArray(value) ? value : value?.graphs;
  if (!Array.isArray(entries)) {
    throw new Error("The Logseq proxy /mcp endpoint did not return a graph list.");
  }
  const graphs = [];
  const slugs = new Set();
  for (const entry of entries) {
    const name = typeof entry?.graph === "string" ? entry.graph.trim() : "";
    if (!name) throw new Error("A graph in the proxy list has no name.");

    let url;
    try {
      url = new URL(entry.url);
    } catch {
      throw new Error(`Graph "${name}" has an invalid MCP URL.`);
    }
    const sameOrigin = url.origin === proxyUrl.origin;
    const loopbackAlias = loopbackHosts.has(url.hostname) && loopbackHosts.has(proxyUrl.hostname)
      && url.protocol === proxyUrl.protocol && url.port === proxyUrl.port;
    if ((!sameOrigin && !loopbackAlias) || url.username || url.password || url.search || url.hash
        || !/^\/mcp\/[^/]+$/.test(url.pathname)) {
      throw new Error(`Graph "${name}" must use a /mcp/<graph> URL on the configured proxy origin.`);
    }

    const slug = slugify(name);
    if (!slug) throw new Error(`Graph "${name}" needs letters or digits in its name.`);
    if (slugs.has(slug)) throw new Error(`Two graphs map to the same tool prefix "${slug}".`);
    slugs.add(slug);

    graphs.push({ name, slug, url: new URL(url.pathname, proxyUrl) });
  }
  return graphs;
}

module.exports = { parseProxyUrl, parseGraphList, slugify };
