"""Local single-run viewer. Only the selected report can be served, never a directory."""
import argparse
import base64
import hashlib
import html
import json
import re
import secrets
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from coursework_agent.adapters.openai_compatible import (
    ProviderConfig, hosted_provider_from_env, load_environment,
)
from coursework_agent.application.replies import prepare_revision
from coursework_agent.domain.errors import DomainError
from coursework_agent.entrypoints.agent import run_generation


def bind_source(run, filename, content):
    from coursework_agent.domain.brief import read_segments
    from coursework_agent.domain.knowledge import build_index
    index = build_index(*read_segments(filename, content))
    trace = run["trace"]
    if index.sha256 != trace["sourceSha256"]:
        raise ValueError("The selected document does not match the review")
    chunks = {chunk.id: chunk for chunk in index.chunks}
    bound = {}
    for link in trace["evidence"]:
        chunk = chunks.get(link["id"])
        if not chunk or chunk.line != link["line"]:
            raise ValueError("Citation does not match the indexed document")
        bound[link["label"]] = chunk.text
    return {**run, "document": {"name": Path(filename).name, "passages": bound}}


def render(run, dist, destination=""):
    page = (dist / "index.html").read_text(encoding="utf8")

    def asset(ext):
        match = re.search(r'/assets/([\w-]+\.' + ext + r')"', page)
        if not match:
            raise ValueError("Build the frontend first")
        return (dist / "assets" / match[1]).read_text(encoding="utf8")

    js, css = asset("js"), asset("css")
    if "embedded-run" not in js or "</script" in js.lower() or "</style" in css.lower():
        raise ValueError("Unexpected frontend build")
    # Drop diagnostic hashes, raw prompts/outputs and duplicate assessment text from the report.
    trace = run["trace"]
    public = {k: run[k] for k in ("status", "artifacts")}
    public["artifacts"] = dict(public["artifacts"])
    if public["artifacts"].get("assessment"):
        public["artifacts"]["assessment"] = dict(public["artifacts"]["assessment"], markdown="")
    public["document"] = run.get("document")
    public["trace"] = {k: trace[k] for k in ("runId", "sourceSha256", "coverage", "evidence") if k in trace}
    public["trace"].update(providerCalls=[], toolCalls=[], roleEvidence={}, warnings=[])
    public["trace"]["evidence"] = [
        {"label": item["label"], "id": item["label"], "line": item["line"]}
        for item in trace.get("evidence", [])
    ]
    payload = json.dumps(public, ensure_ascii=True).replace("<", r"\u003c").replace(">", r"\u003e").replace("&", r"\u0026")
    digest = base64.b64encode(hashlib.sha256(js.encode()).digest()).decode()
    endpoint = html.escape(destination, quote=True)
    connect = "'self'" if destination else "'none'"
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src {connect}; style-src 'unsafe-inline'; script-src 'sha256-{digest}'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="review-provider" content="{endpoint}">
<title>CourseworkAgent · Review</title><style>{css}</style></head>
<body><div id="root"></div><script type="application/json" id="embedded-run">{payload}</script><script type="module">{js}</script></body></html>""".encode()


def serve(brief, results, dist, provider_factory, destination, *, ready=None):
    path = "/" + secrets.token_hex(24)
    content = brief.read_bytes()
    first = json.loads(results.read_bytes())
    if hashlib.sha256(content).hexdigest() != first["trace"]["sourceSha256"]:
        raise ValueError("The selected brief does not match this run")
    first = bind_source(first, brief.name, content)
    versions = {first["trace"]["runId"]: first}
    lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        timeout = 15

        def log_message(self, *args):
            pass

        def allowed(self):
            return self.path == path and self.headers.get("Host") == host

        def send_body(self, body, mime):
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "private, no-store")
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if not self.allowed():
                return self.send_error(404)
            self.send_body(render(next(reversed(versions.values())), dist, destination), "text/html; charset=utf-8")

        def do_POST(self):
            if (not self.allowed() or not provider_factory or self.headers.get("Origin") != "http://" + host
                    or self.headers.get("X-Review-Action") != "reassess"
                    or self.headers.get("Content-Type") != "application/json"):
                return self.send_error(403)
            if not lock.acquire(blocking=False):
                return self.send_error(409)
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 0 < size <= 1024 * 1024:
                    return self.send_error(413)
                packet = json.loads(self.rfile.read(size))
                parent = versions[packet["runId"]]
                revision = prepare_revision(parent, packet, content)
                result = run_generation(provider_factory(), brief.name, content, revision=revision)
                if result["status"] == "failed" or not result["artifacts"].get("assessment"):
                    return self.send_error(502)
                result = bind_source(result, brief.name, content)
                version = result["trace"]["runId"]
                body = json.dumps(result, ensure_ascii=True).encode()
                with (results.parent / f"review-{version}.json").open("xb") as f:
                    f.write(body)
                versions[version] = result
                self.send_body(body, "application/json")
            except (DomainError, ValueError, KeyError, TypeError, RecursionError):
                self.send_error(400)
            except Exception:
                self.send_error(500)
            finally:
                lock.release()

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        host = "127.0.0.1:" + str(server.server_port)
        if ready:
            ready(server, "http://" + host + path)
        else:
            print("http://" + host + path, flush=True)
        server.serve_forever()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--results", type=Path, required=True)
    parser.add_argument("--brief", type=Path)
    parser.add_argument("--export", type=Path)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--enable-hosted-review", action="store_true")
    modes.add_argument("--enable-codex-review", action="store_true")
    args = parser.parse_args()
    dist = Path(__file__).resolve().parents[1] / "frontend" / "dist"
    if args.export:
        run = json.loads(args.results.read_bytes())
        if args.brief:
            run = bind_source(run, args.brief.name, args.brief.read_bytes())
        output = render(run, dist)
        with args.export.open("xb") as f:
            f.write(output)
    else:
        if not args.brief:
            parser.error("Choose the original brief with --brief")
        factory, target = None, ""
        if args.enable_codex_review:
            from review_cli import ReviewCLI
            factory, target = ReviewCLI, "Codex CLI on this computer"
        if args.enable_hosted_review:
            env = load_environment()
            target = urlsplit(ProviderConfig.from_env(env).api_url).hostname
            if not target:
                parser.error("Configure the provider URL")
            def factory():
                return hosted_provider_from_env(env, consent=True)
        serve(args.brief, args.results, dist, factory, target)
