import assert from "node:assert/strict";
import { test } from "node:test";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import { rehypeInlineDisplay } from "./inline-display.ts";
import { render } from "./render.test-helper.ts";

const md = (s: string) => render(s, [remarkMath], [rehypeInlineDisplay]);

test("行内公式前面加上 \\displaystyle", () => {
  assert.equal(md("比如 $\\frac{1}{2}$ 这样"), '<p>比如 <code class="language-math math-inline">\\displaystyle \\frac{1}{2}</code> 这样</p>');
});

test("独立公式不动", () => {
  assert.match(md("$$\n\\frac{1}{2}\n$$"), /<code class="language-math math-display">\\frac\{1\}\{2\}<\/code>/);
});

test("表格里的行内公式也加", () => {
  assert.match(md("| a |\n| - |\n| $\\frac12$ |"), /math-inline">\\displaystyle \\frac12</);
});

test("标题里的不加：标题不撑高，锚点和侧边轴上的字不变", () => {
  assert.equal(md("## 标题 $x$"), '<h2>标题 <code class="language-math math-inline">x</code></h2>');
  assert.match(md("### 小标题里 $\\frac12$ 也不加"), /math-inline">\\frac12</);
});

test("排出来：行内分数是显示样式；开头写 \\textstyle 就还是小的", () => {
  const out = (s: string) => render(s, [remarkMath], [rehypeInlineDisplay, rehypeKatex]);
  assert.match(out("$\\frac{1}{2}$"), /<mstyle scriptlevel="0" displaystyle="true">/);
  // 小的分数：分子分母用缩小的字号（KaTeX 的 reset-size6 size3）。
  assert.match(out("$\\textstyle\\frac{1}{2}$"), /reset-size6 size3/);
  assert.doesNotMatch(out("$\\frac{1}{2}$"), /reset-size6 size3/);
});
