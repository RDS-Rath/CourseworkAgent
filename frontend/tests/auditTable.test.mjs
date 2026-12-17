import assert from "node:assert/strict";
import {test} from "node:test";
import {auditTable} from "../src/assistant/auditTable.ts";

test("quoted commas and line breaks remain part of a field", () => {
  assert.deepEqual(auditTable('name,value\r\n"a,b","x\ny"\r\n', ","), {columns:2,rows:1,failures:[]});
});
test("malformed records yield useful failures", () => {
  assert.deepEqual(auditTable("a\tb\n1\n2\t3", "\t").failures,[2]);
  assert.throws(() => auditTable('a,b\n"x,y', ","), /Unclosed/);
});
