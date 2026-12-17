import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("connect, search, reopen and reject out-of-scope citations", () => {
  const dir = mkdtempSync(join(tmpdir(), "courseworkagent-mcp-"));
  try {
    const server = join(dir, "project-mcp.mjs");
    copyFileSync(new URL("./project-mcp.mjs", import.meta.url), server);
    writeFileSync(join(dir, "sources.json"), JSON.stringify({project: 7,
      sources: [{id: 2, filename: "brief.md", text: "Use a roof garden."}]}));
    function request(method, params) {
      const child = spawnSync(process.execPath, [server], {input: JSON.stringify({id:1,jsonrpc:"2.0",method,params})+"\n", encoding:"utf8"});
      assert.equal(child.status, 0, child.stderr);
      return JSON.parse(child.stdout).result;
    }
    assert.ok(request("initialize").capabilities.tools);
    assert.deepEqual(request("tools/list").tools.map(t => t.name), ["search_sources","read_passage"]);
    const search = request("tools/call",{name:"search_sources",arguments:{query:"roof garden"}});
    const [hit] = JSON.parse(search.content[0].text);
    assert.match(hit.citation, /^cwa\/7\/2\//);
    const read = args => request("tools/call",{name:"read_passage",arguments:args});
    assert.equal(JSON.parse(read(hit).content[0].text).text,"Use a roof garden.");
    for (const changes of [{sourceId:99},{version:"stale"},{start:-1},{end:9999}])
      assert.equal(read({...hit,...changes}).isError,true);
  } finally { rmSync(dir,{recursive:true, force:true}); }
});
