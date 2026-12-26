const assert = require("node:assert/strict");
const { test } = require("node:test");
const { parseProxyUrl, parseGraphList, slugify } = require("./graphs");

const local = parseProxyUrl("http://127.0.0.1:8080");
const remote = parseProxyUrl("https://example.com:8080");

test("proxy URL accepts remote HTTPS and loopback HTTP root addresses only", () => {
  assert.equal(parseProxyUrl("http://127.0.0.1:8080").href, "http://127.0.0.1:8080/");
  assert.equal(remote.href, "https://example.com:8080/");
  assert.equal(parseProxyUrl("http://[::1]:8080").hostname, "[::1]");
  assert.throws(() => parseProxyUrl("http://example.com"), /HTTPS/);
  assert.throws(() => parseProxyUrl("ftp://localhost"), /HTTPS/);
  assert.throws(() => parseProxyUrl("https://user:pass@example.com"), /root address/);
  assert.throws(() => parseProxyUrl("http://127.0.0.1:8080/mcp/personal"), /root address/);
  assert.throws(() => parseProxyUrl("https://example.com/?query=1"), /root address/);
  assert.throws(() => parseProxyUrl("https://example.com/#fragment"), /root address/);
  assert.throws(() => parseProxyUrl("not a url"), /valid URL/);
});

test("remote HTTP requires an explicit opt-in and still validates URLs", () => {
  assert.throws(() => parseProxyUrl("http://example.com:8081", false), /HTTPS/);
  assert.throws(() => parseProxyUrl("http://example.com:8081", "true"), /HTTPS/);
  assert.equal(parseProxyUrl("http://example.com:8081", true).href, "http://example.com:8081/");
  assert.throws(() => parseProxyUrl("ftp://example.com", true), /HTTPS/);
  assert.throws(() => parseProxyUrl("http://user:pass@example.com", true), /root address/);
  assert.throws(() => parseProxyUrl("http://example.com/mcp", true), /root address/);
  const proxy = parseProxyUrl("http://example.com:8081", true);
  assert.equal(parseGraphList([{ graph: "X", url: "http://example.com:8081/mcp/x" }], proxy)[0].url.href,
    "http://example.com:8081/mcp/x");
  assert.throws(() => parseGraphList([{ graph: "X", url: "http://other.example:8081/mcp/x" }], proxy),
    /configured proxy origin/);
});

test("graph list normalizes loopback aliases to the configured proxy", () => {
  const graphs = parseGraphList([
    { graph: "Work - Sensa", route: "work-sensa", url: "http://localhost:8080/mcp/work-sensa" },
    { graph: "Personal", route: "personal", url: "http://127.0.0.1:8080/mcp/personal" }
  ], local);
  assert.deepEqual(graphs.map(graph => [graph.name, graph.slug, graph.url.href]), [
    ["Work - Sensa", "Work-Sensa", "http://127.0.0.1:8080/mcp/work-sensa"],
    ["Personal", "Personal", "http://127.0.0.1:8080/mcp/personal"]
  ]);
});

test("graph list accepts the { graphs } object and the older bare array", () => {
  const entry = { graph: "Personal", route: "personal", url: "http://127.0.0.1:8080/mcp/personal" };
  assert.deepEqual(parseGraphList({ generated_at: "x", instructions: ["hi"], graphs: [entry] }, local).map(graph => graph.slug), ["Personal"]);
  assert.deepEqual(parseGraphList([entry], local).map(graph => graph.slug), ["Personal"]);
  assert.throws(() => parseGraphList({ instructions: ["hi"] }, local), /graph list/);
});

test("graph list accepts remote routes only on the configured origin", () => {
  const graph = url => [{ graph: "X", url }];
  assert.equal(parseGraphList(graph("https://example.com:8080/mcp/x"), remote)[0].url.href,
    "https://example.com:8080/mcp/x");
  for (const url of [
    "https://other.example:8080/mcp/x", "https://example.com:8081/mcp/x",
    "http://example.com:8080/mcp/x", "https://user:pass@example.com:8080/mcp/x",
    "https://example.com:8080/mcp/x?query=1", "https://example.com:8080/mcp/x#fragment",
    "https://example.com:8080/sync/x", "https://example.com:8080/mcp/x/more"
  ]) {
    assert.throws(() => parseGraphList(graph(url), remote), /configured proxy origin/);
  }
  assert.throws(() => parseGraphList(graph("http://localhost:8081/mcp/x"), local), /configured proxy origin/);
  assert.throws(() => parseGraphList(graph("https://localhost:8080/mcp/x"), local), /configured proxy origin/);
});

test("graph list rejects malformed entries and duplicate prefixes", () => {
  assert.throws(() => parseGraphList({ graph: "Personal" }, local), /graph list/);
  assert.throws(() => parseGraphList([{ url: "http://127.0.0.1:8080/mcp/x" }], local), /no name/);
  assert.throws(() => parseGraphList([
    { graph: "Work Sensa", url: "http://127.0.0.1:8080/mcp/a" },
    { graph: "Work-Sensa", url: "http://127.0.0.1:8080/mcp/b" }
  ], local), /same tool prefix/);
});

test("slugify keeps tool prefixes to letters, digits, and hyphens", () => {
  assert.equal(slugify("Campaign - 7th Trial"), "Campaign-7th-Trial");
  assert.equal(slugify("  --  "), "");
});
