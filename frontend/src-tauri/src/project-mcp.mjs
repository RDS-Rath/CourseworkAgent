import readline from "node:readline";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const bundle = JSON.parse(readFileSync(new URL("./sources.json", import.meta.url), "utf8"));
const sources = bundle.sources.map(source => ({
  ...source, version: createHash("sha256").update(source.text).digest("hex")
}));
const integer = { type: "integer", minimum: 0 };
const string = { type: "string", minLength: 1 };
function tool(name, description, properties) {
  return { name, description, inputSchema: { type: "object", properties,
    required: Object.keys(properties), additionalProperties: false } };
}
const tools = [
  tool("search_sources", "Find passages in the connected coursework project.", { query: string }),
  tool("read_passage", "Read a cited passage from the same source version.",
    { sourceId: integer, version: string, start: integer, end: integer })
];
function passage(source, start, end) {
  return { sourceId: source.id, filename: source.filename, version: source.version, start, end,
    text: source.text.slice(start, end),
    citation: ["cwa", bundle.project, source.id, source.version, start, end].join("/") };
}
function call(name, args) {
  if (name === "search_sources") {
    if (typeof args.query !== "string" || !args.query.trim()) throw Error("Enter a search term.");
    const terms = args.query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const results = [];
    for (const source of sources) {
      for (let start = 0; start < source.text.length; start += 480) {
        const end = Math.min(source.text.length, start + 600);
        const chunk = source.text.slice(start, end).toLowerCase();
        const score = terms.filter(term => chunk.includes(term)).length;
        if (score) results.push({ score, source, start, end });
      }
    }
    return results.sort((a,b) => b.score-a.score).slice(0,6).map(r => passage(r.source,r.start,r.end));
  }
  if (name !== "read_passage") throw Error("Unknown tool.");
  const source = sources.find(s => s.id === args.sourceId && s.version === args.version);
  const {start, end} = args;
  if (!source || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 ||
      end <= start || end > source.text.length || end-start > 4000) throw Error("Invalid passage or source version.");
  return passage(source,start,end);
}
for await (const line of readline.createInterface({ input: process.stdin })) {
  let id = null;
  try {
    const request = JSON.parse(line);
    if (!Object.hasOwn(request, "id")) continue;
    id = request.id;
    let result;
    switch (request.method) {
      case "initialize":
        result = { protocolVersion: "2025-03-26", capabilities: { tools: {} },
          serverInfo: { name: "CourseworkAgent", version: "1.0" } }; break;
      case "ping": result = {}; break;
      case "tools/list": result = { tools }; break;
      case "tools/call":
        try {
          result = { content: [{ type: "text", text: JSON.stringify(call(request.params.name, request.params.arguments || {})) }] };
        } catch (error) { result = { isError: true, content: [{ type: "text", text: error.message }] }; }
        break;
      default: process.stdout.write(JSON.stringify({jsonrpc:"2.0",id,error:{code:-32601,message:"Unknown method"}})+"\n"); continue;
    }
    process.stdout.write(JSON.stringify({jsonrpc:"2.0",id,result})+"\n");
  } catch { process.stdout.write(JSON.stringify({jsonrpc:"2.0",id,error:{code:-32700,message:"Invalid request"}})+"\n"); }
}
