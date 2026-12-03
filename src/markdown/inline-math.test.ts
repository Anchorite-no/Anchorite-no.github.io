import assert from "node:assert/strict";
import { test } from "node:test";
import "katex/contrib/mhchem";
import remarkMath from "remark-math";
import { rehypeInlineMath, renderInlineMath } from "./inline-math.ts";
import { render } from "./render.test-helper.ts";
import type { ElementContent } from "hast";
import { toHtml } from "hast-util-to-html";

const html = (tex: string) => toHtml(renderInlineMath(tex) as ElementContent[]);
// KaTeX 用 sizing 类标出字号：size6 是正文，size3 是七成（TeX 的行内分数），size1 是五成。
const sizes = (h: string) => new Set([...h.matchAll(/reset-size\d+ size\d+/g)].map((m) => m[0]));
// HTML 里 & < > 是转义过的，还原成源码再比。
const annotation = (h: string) =>
  /<annotation[^>]*>([^<]*)</
    .exec(h)?.[1]
    .replace(/&#x26;|&amp;/g, "&")
    .replace(/&#x3C;|&lt;/g, "<")
    .replace(/&#x3E;|&gt;/g, ">");
// 这一行最高的那一截（KaTeX 的 strut，按公式字号的 em）。正文行高 31.45 像素，公式字号 20.57 像素。
const strut = (h: string) => Math.max(...[...h.matchAll(/class="strut" style="height:([\d.]+)em/g)].map((m) => Number(m[1])));
const linePx = (h: string) => Math.max(31.45, strut(h) * 20.57);
const delims = (h: string) => [...h.matchAll(/delimsizing (size\d|mult)/g)].map((m) => m[1]);

test("行内的分数：分子分母和外面的字一样大（不缩到 TeX 的七成）", () => {
  // \genfrac 先按 TeX 的规矩把分子分母缩到七成（size3），里面的 \textstyle 再放回正文那一号（reset-size3 size6）。
  const h = html(String.raw`\frac{1}{2}`);
  assert.ok(sizes(h).has("reset-size3 size6"), [...sizes(h)].join());
  assert.equal([...h.matchAll(/reset-size3 size6/g)].length, 2, "分子、分母各放回一次");
});

test("贴着分数线排，比按独立公式的样式排矮", () => {
  for (const tex of [String.raw`\frac{1}{2}`, String.raw`f(x) = (1 - \frac{1}{cx/d + 1})\, d`, String.raw`\sigma(x) = \frac{1}{1 + e^{-x}}`]) {
    const ours = linePx(html(tex));
    const display = linePx(html(String.raw`\displaystyle ` + tex));
    assert.ok(ours < display, `${tex}: ${ours} vs ${display}`);
  }
  assert.equal(linePx(html(String.raw`\frac{1}{2}`)), 31.45);
});

test("括号里只有一层分数：\\left( \\right) 按普通括号排，不撑高", () => {
  const plain = html(String.raw`f(x) = (1 - \frac{1}{cx/d + 1})\, d`);
  const lr = html(String.raw`f(x) = \left(1 - \frac{1}{cx/d + 1}\right)\, d`);
  assert.deepEqual(delims(lr), []);
  assert.equal(linePx(lr), linePx(plain));
});

test("行内一律普通括号：分数套分数也不长大", () => {
  assert.deepEqual(delims(html(String.raw`\left(1 + \frac{\frac{a}{b}}{c}\right)`)), []);
});

test("容易改坏的写法排出来都不报错", () => {
  const warn = console.warn;
  const warned: string[] = [];
  console.warn = (m: string) => warned.push(m);
  try {
    for (const tex of [
      String.raw`x = \left(a \over b\right)`,
      String.raw`\left(\color{red} x\right) + y`,
      String.raw`\quad\left.x\right|_0`,
      String.raw`\left(\alpha\right.b`,
      String.raw`\left\lt x \right\gt`,
      String.raw`\left\{ x \middle| x > 0 \right\}`,
      String.raw`\left[\frac{a}{b}\right]^2`,
      String.raw`x^\left(a\right)`,
      String.raw`\sqrt\left(x\right)`,
      String.raw`\frac{a}\left(b\right)`,
      String.raw`\sum_{i=1}^{n}\left(a_i\right)`,
      String.raw`\left(\begin{smallmatrix}a&b\\c&d\end{smallmatrix}\right)`,
    ]) {
      const h = html(tex);
      assert.doesNotMatch(h, /katex-error/, tex);
      assert.equal(annotation(h), tex);
    }
    assert.deepEqual(warned, []);
  } finally {
    console.warn = warn;
  }
});

test("公式里存的 TeX 就是作者写的（改名、换括号都不露出来）", () => {
  const tex = String.raw`f(x) = \left(1 - \frac{1}{cx/d + 1}\right) d + \ce{1/2 H2}`;
  assert.equal(annotation(html(tex)), tex);
});

test("上下标里的分数照 TeX 的规矩小下去", () => {
  const h = html(String.raw`e^{-\frac{x^2}{2}}`);
  assert.ok(sizes(h).has("reset-size6 size3"), [...sizes(h)].join());
});

test("\\tfrac 是小的", () => {
  assert.deepEqual([...sizes(html(String.raw`\tfrac{1}{2}`))], ["reset-size6 size3"]);
});

test("分数里面套的分数照 TeX 的规矩小下去，不再是满号", () => {
  for (const tex of [String.raw`\frac{\frac{a}{b}}{c}`, String.raw`\dfrac{\frac{a}{b}}{c}`, String.raw`\displaystyle\frac{\frac{a}{b}}{c}`]) {
    assert.ok(sizes(html(tex)).size > 0, tex);
  }
});

test("化学式照常：mhchem 自己拼的小分数（系数 1/2）不变成满号", () => {
  assert.match(html(String.raw`\ce{H2O}`), /class="katex"/);
  for (const tex of [String.raw`\ce{1/2 H2}`, String.raw`\ce{\frac{1}{2}H2}`, String.raw`\pu{1/2 mol}`]) {
    assert.ok(sizes(html(tex)).has("reset-size6 size3"), `${tex}: ${[...sizes(html(tex))].join()}`);
  }
});

test("写错了不抛出：原地显示红色的源码", () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.match(html(String.raw`\frac{1}{`), /katex-error/);
  } finally {
    console.warn = warn;
  }
});

test("在文章里：正文的行内公式排好；独立公式、标题里的留给 rehype-katex", () => {
  const md = (s: string) => render(s, [remarkMath], [rehypeInlineMath]);
  assert.match(md(String.raw`比如 $\frac{1}{2}$ 这样`), /^<p>比如 <span class="katex">.*<\/span> 这样<\/p>$/s);
  assert.match(md("$$\n\\frac{1}{2}\n$$"), /<code class="language-math math-display">\\frac\{1\}\{2\}<\/code>/);
  assert.equal(md("## 标题 $x$"), '<h2>标题 <code class="language-math math-inline">x</code></h2>');
  assert.match(md("| a |\n| - |\n| $\\frac12$ |"), /<td><span class="katex">/);
});
