import assert from "node:assert/strict";
import { test } from "node:test";
import { remarkMark } from "./mark.ts";
import { render } from "./render.test-helper.ts";

const md = (s: string) => render(s, [remarkMark]);

test("两个等号包起来的一段变成 mark", () => {
  assert.equal(md("一句==要紧的话==。"), "<p>一句<mark>要紧的话</mark>。</p>");
});

test("里面可以有粗体、行内代码", () => {
  assert.equal(md("==**粗**和 `code`=="), "<p><mark><strong>粗</strong>和 <code>code</code></mark></p>");
});

test("比较式不算：等号两边是空白", () => {
  assert.equal(md("如果 a == b == c 就停"), "<p>如果 a == b == c 就停</p>");
});

test("三个以上的等号不算", () => {
  assert.equal(md("a===b===c"), "<p>a===b===c</p>");
  assert.equal(md("====x===="), "<p>====x====</p>");
});

test("不成对的留成文字", () => {
  assert.equal(md("==开了没关"), "<p>==开了没关</p>");
  assert.equal(md("==a==b=="), "<p><mark>a</mark>b==</p>");
});

test("一段里几处各自配对", () => {
  assert.equal(md("==一==和==二=="), "<p><mark>一</mark>和<mark>二</mark></p>");
});

test("一个在粗体里、一个在外面不配", () => {
  assert.equal(md("**==a**=="), "<p><strong>==a</strong>==</p>");
});

test("行内代码和代码块里的等号不动", () => {
  assert.equal(md("`==a==`"), "<p><code>==a==</code></p>");
  assert.equal(md("```\n==a==\n```"), "<pre><code>==a==\n</code></pre>");
});

test("表格和标题里也能用", () => {
  assert.match(md("## ==标==题"), /<h2><mark>标<\/mark>题<\/h2>/);
  assert.match(md("| a |\n| - |\n| ==b== |"), /<td><mark>b<\/mark><\/td>/);
});
