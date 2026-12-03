import assert from "node:assert/strict";
import { test } from "node:test";
import type { Element, Root } from "hast";
import { codeBackground, parseCodeMeta, wrapInCodeBlock, wrapWithTitle } from "./code.ts";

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

test("读出 pre 上 Shiki 写的明暗两种底色", () => {
  assert.deepEqual(codeBackground("background-color:#fff;--shiki-dark-bg:#24292e;color:#24292e;overflow-x: auto;"), {
    light: "#fff",
    dark: "#24292e",
  });
  assert.deepEqual(codeBackground("color:#000"), { light: undefined, dark: undefined });
  assert.deepEqual(codeBackground(undefined), { light: undefined, dark: undefined });
});

test("代码块外面套 <code-block>，带上底色；有标题的连 figure 一起套", () => {
  const pre = (): Element => ({
    type: "element",
    tagName: "pre",
    properties: { style: "background-color:#fff;--shiki-dark-bg:#24292e" },
    children: [],
  });
  const bare: Root = { type: "root", children: [pre()] };
  wrapInCodeBlock(bare);
  const outer = bare.children[0];
  assert.ok(outer.type === "element" && outer.tagName === "code-block");
  assert.equal(outer.properties.style, "--code-bg:#fff;--code-bg-dark:#24292e");
  assert.ok(outer.children[0].type === "element" && outer.children[0].tagName === "pre");

  const titled: Root = { type: "root", children: [pre()] };
  wrapWithTitle(titled, "a.ts");
  wrapInCodeBlock(titled);
  const block = titled.children[0];
  assert.ok(block.type === "element" && block.tagName === "code-block");
  assert.equal(block.properties.style, "--code-bg:#fff;--code-bg-dark:#24292e");
  const fig = block.children[0];
  assert.ok(fig.type === "element" && fig.tagName === "figure");
});
