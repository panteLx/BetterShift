import test from "node:test";
import assert from "node:assert/strict";
import {parse, norm} from "../../scripts/android-roster-parser.mjs";

const words = [
  ["Date", "Morning", "Evening", "Night"],
  ["01/12/2026", "Other", "Dr. Alex", "Alec"]
].flatMap((row, i) => row.map((text, j) => ({text, x:j*100, y:i*30, h:12})));

test("only user-supplied variants match roster cells", () => {
  const scan = names => parse(words, 2026, 12, names.map(norm));
  assert.deepEqual(scan([]), []);
  assert.deepEqual(scan([""]), []);
  assert.deepEqual(scan(["alex"]).map(r => r.type), ["Evening"]);
  assert.deepEqual(scan(["Dr Alex", "Alec"]).map(r => [r.start,r.end]),
    [["15:00","21:00"],["21:00","08:00"]]);
  assert.equal(norm("Dr. André"), "andré");
});
