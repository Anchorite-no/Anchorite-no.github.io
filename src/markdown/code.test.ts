import assert from "node:assert/strict";
import { test } from "node:test";
import type { Root } from "hast";
import { parseCodeMeta, wrapWithTitle } from "./code.ts";

test("读出标题：双引号、单引号、不带引号都行", () => {
  assert.equal(parseCodeMeta('title="spring.ts" {2}').title, "spring.ts");
  assert.equal(parseCodeMeta("title='a b.ts'").title, "a b.ts");
  assert.equal(parseCodeMeta("{1} title=loop.ts").title, "loop.ts");
  assert.equal(parseCodeMeta("{1,3}").title, undefined);
  assert.equal(parseCodeMeta(undefined).title, undefined);
  assert.equal(parseCodeMeta('title=""').title, undefined);
});

test("行号的开关是一个独立的词", () => {
  assert.equal(parseCodeMeta("showLineNumbers").lineNumbers, true);
  assert.equal(parseCodeMeta('title="x" lineNumbers {2}').lineNumbers, true);
  assert.equal(parseCodeMeta('title="showLineNumbers.ts"').lineNumbers, false);
  assert.equal(parseCodeMeta("").lineNumbers, false);
});

test("有标题时 pre 外面套 figure，标题在上面", () => {
  const root: Root = {
    type: "root",
    children: [{ type: "element", tagName: "pre", properties: {}, children: [] }],
  };
  wrapWithTitle(root, "spring.ts");
  const fig = root.children[0];
  assert.ok(fig.type === "element" && fig.tagName === "figure");
  assert.deepEqual(
    fig.children.map((c) => (c.type === "element" ? c.tagName : c.type)),
    ["figcaption", "pre"],
  );
});
