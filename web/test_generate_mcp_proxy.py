import json
import os
import pathlib
import subprocess
import tempfile
import unittest


GENERATOR = pathlib.Path(__file__).with_name("generate-mcp-proxy.py")


class GenerateMcpProxyTest(unittest.TestCase):
    def run_generator(self, output, *entries, tls="true", web="true", token="test-token"):
        env = {**os.environ, "LOGSEQ_MCP_TOKEN": token}
        return subprocess.run(
            ["python3", str(GENERATOR), str(output), tls, web, *entries],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )

    def test_graph_index_and_routes(self):
        with tempfile.TemporaryDirectory() as output:
            result = self.run_generator(
                output, "logseq-mcp-Campaign---7th-Trial", "Campaign - 7th Trial", "12320"
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            index = json.loads((pathlib.Path(output) / "index.json").read_text())
            self.assertEqual(index["graphs"], [{
                "graph": "Campaign - 7th Trial",
                "route": "campaign-7th-trial",
                "url": "http://__HARBOR_ORIGIN__/mcp/campaign-7th-trial",
            }])
            routes = (pathlib.Path(output) / "routes.conf").read_text()
            self.assertIn("location = /mcp/campaign-7th-trial", routes)
            self.assertIn("proxy_pass http://logseq-mcp-Campaign---7th-Trial:12315/mcp;", routes)
            self.assertNotIn("test-token", json.dumps(index))

    def test_duplicate_routes_are_rejected(self):
        with tempfile.TemporaryDirectory() as output:
            result = self.run_generator(
                output, "logseq-mcp-Foo-Bar", "Foo Bar", "12315",
                "logseq-mcp-Foo_Bar", "Foo_Bar", "12316",
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("duplicate", result.stderr)

    def test_plain_http_does_not_require_tls_files(self):
        with tempfile.TemporaryDirectory() as output:
            result = self.run_generator(output, tls="false")
            self.assertEqual(result.returncode, 0, result.stderr)
            config = (pathlib.Path(output) / "nginx.conf").read_text()
            self.assertNotIn("ssl_certificate", config)
            self.assertIn("listen 80;", config)


if __name__ == "__main__":
    unittest.main()
