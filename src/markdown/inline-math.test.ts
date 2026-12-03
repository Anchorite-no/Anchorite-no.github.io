import assert from "node:assert/strict";
import { test } from "node:test";
import "katex/contrib/mhchem";
import remarkMath from "remark-math";
import { rehypeInlineMath, renderInlineMath, toMedium } from "./inline-math.ts";
import { render } from "./render.test-helper.ts";
import type { ElementContent } from "hast";
import { toHtml } from "hast-util-to-html";

const html = (tex: string) => toHtml(renderInlineMath(tex) as ElementContent[]);
// KaTeX 用 sizing 类标出字号：size6 是正文，size4 是八成（中号分数），size3 是七成（TeX 的行内分数），size2 是六成。
const sizes = (h: string) => new Set([...h.matchAll(/reset-size\d+ size\d+/g)].map((m) => m[0]));
const annotation = (h: string) => /<annotation[^>]*>([^<]*)</.exec(h)?.[1];

// 这一行最高的那一截（KaTeX 的 strut，按公式字号的 em）；正文行高 31.45 像素 ÷ 公式字号 20.57 像素 = 1.529em。
const strut = (h: string) => Math.max(...[...h.matchAll(/class="strut" style="height:([\d.]+)em/g)].map((m) => Number(m[1])));
const LINE_EM = 31.45 / 20.57;

test("行内的分数是中号：分子分母八成大，不是 TeX 的七成", () => {
  const h = html(String.raw`\frac{1}{2}`);
  assert.ok(sizes(h).has("reset-size6 size4"), [...sizes(h)].join());
  assert.ok(!sizes(h).has("reset-size6 size3"));
});

test("中号分数放得进一行，不撑高行距", () => {
  // 分母里有上标的（sigmoid）：分母里写了 \textstyle，KaTeX 不按「紧排」抬上标，上标高约 1 像素，也要放得进。
  for (const tex of [String.raw`\frac{1}{2}`, String.raw`f(x) = (1 - \frac{1}{cx/d + 1})\, d`, String.raw`\sigma(x) = \frac{1}{1 + e^{-x}}`]) {
    assert.ok(strut(html(tex)) <= LINE_EM, `${tex}: ${strut(html(tex))}em`);
  }
});

test("\\left( \\right) 包着中号分数：括号落在 1.8 倍那一档，不跳到 2.4 倍", () => {
  const h = html(String.raw`f(x) = \left(1 - \frac{1}{cx/d + 1}\right) d`);
  const delims = [...h.matchAll(/delimsizing (size\d)/g)].map((m) => m[1]);
  assert.deepEqual(delims, ["size2", "size2"]);
});

test("公式里存的 TeX 就是作者写的，宏不混进去", () => {
  const tex = String.raw`f(x) = (1 - \frac{1}{cx/d + 1})\, d`;
  assert.equal(annotation(html(tex)), tex);
});

test("上下标里的分数照 TeX 的规矩小下去", () => {
  const h = html(String.raw`e^{-\frac{x^2}{2}}`);
  assert.ok(!sizes(h).has("reset-size6 size4"), [...sizes(h)].join());
});

test("\\tfrac 是小的，\\dfrac 是满号", () => {
  assert.deepEqual([...sizes(html(String.raw`\tfrac{1}{2}`))], ["reset-size6 size3"]);
  assert.equal(sizes(html(String.raw`\dfrac{1}{2}`)).size, 0);
});

test("套在中号分数、\\dfrac、\\displaystyle 里面的分数照 TeX 的规矩小下去，不再套一层中号", () => {
  for (const tex of [String.raw`\frac{\frac{a}{b}}{c}`, String.raw`\dfrac{\frac{a}{b}}{c}`, String.raw`\displaystyle\frac{\frac{a}{b}}{c}`]) {
    const h = html(tex);
    const mediums = [...h.matchAll(/reset-size6 size4/g)].length;
    assert.ok(mediums <= 1, `${tex}: ${mediums}`);
    assert.ok(!/reset-size4 size4/.test(h), tex);
  }
});

test("化学式照常：mhchem 自己拼的小分数（系数 1/2）不变成中号", () => {
  assert.match(html(String.raw`\ce{H2O}`), /class="katex"/);
  for (const tex of [String.raw`\ce{1/2 H2}`, String.raw`\ce{\frac{1}{2}H2}`, String.raw`\pu{1/2 mol}`]) {
    assert.ok(!sizes(html(tex)).has("reset-size6 size4"), `${tex}: ${[...sizes(html(tex))].join()}`);
  }
});

test("改名只改作者写的 \\frac：\\ce{…}、\\pu{…} 的参数、\\dfrac、\\\\ 都不动", () => {
  assert.equal(toMedium(String.raw`\frac{1}{2}`), String.raw`\mfrac{1}{2}`);
  assert.equal(toMedium(String.raw`\frac12 + \dfrac{a}{b} + \tfrac{c}{d}`), String.raw`\mfrac12 + \dfrac{a}{b} + \tfrac{c}{d}`);
  assert.equal(toMedium(String.raw`\ce{\frac{1}{2}H2} + \frac{1}{2}`), String.raw`\ce{\frac{1}{2}H2} + \mfrac{1}{2}`);
  assert.equal(toMedium(String.raw`\pu {1/2 mol} \fraction`), String.raw`\pu {1/2 mol} \fraction`);
  assert.equal(toMedium(String.raw`a \\frac b`), String.raw`a \\frac b`);
});

test("公式里存的 TeX 是作者写的那一句（改名不露出来）", () => {
  assert.equal(annotation(html(String.raw`\frac{1}{2} + \ce{1/2 H2}`)), String.raw`\frac{1}{2} + \ce{1/2 H2}`);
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
