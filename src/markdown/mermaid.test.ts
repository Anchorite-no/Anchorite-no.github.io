import assert from "node:assert/strict";
import { test } from "node:test";
import { drawMermaid, failureText, naturalWidth, remarkMermaid, scopeSvg } from "./mermaid.ts";
import { render } from "./render.test-helper.ts";

const sample = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" style="--bg:x">
<style>
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;display=swap');
  text { font-family: 'Inter', system-ui, sans-serif; }
  svg { --_line: var(--fg); }
  .edge, svg .node { stroke: red; }
</style>
<defs><marker id="arrowhead"><polygon /></marker></defs>
<polyline marker-end="url(#arrowhead)" /><g id="A"><use href="#A" /></g>
</svg>`;

test("内嵌样式限定到这张图，去掉外网字体和字体声明", () => {
  const out = scopeSvg(sample, "d1");
  assert.doesNotMatch(out, /@import|googleapis|font-family/);
  assert.match(out, /^<svg id="d1" xmlns/);
  assert.match(out, /#d1 \{ --_line: var\(--fg\); \}/);
  assert.match(out, /#d1 \.edge, #d1 \.node \{ stroke: red; \}/);
  assert.doesNotMatch(out, /text \{/);
});

test("里面的 id 和引用一起加前缀，根上的 id 不加", () => {
  const out = scopeSvg(sample, "d1");
  assert.match(out, /<marker id="d1-arrowhead">/);
  assert.match(out, /marker-end="url\(#d1-arrowhead\)"/);
  assert.match(out, /<g id="d1-A"><use href="#d1-A"/);
  assert.doesNotMatch(out, /id="d1-d1"/);
});

test("真画一张带中文的流程图：不向外网要东西，id 都带前缀", () => {
  const drawn = drawMermaid("graph LR\n  A[列表里的标题] -->|点开| B[文章页]", "diagram-1");
  assert.ok("svg" in drawn);
  assert.doesNotMatch(drawn.svg, /https?:\/\/(?!www\.w3\.org)|@import|display=swap/);
  // 每条规则都限定到这张图上（残留的半截 @import 会把第一条规则弄坏）。
  const css = /<style>([\s\S]*?)<\/style>/.exec(drawn.svg)?.[1] ?? "";
  for (const [, sel] of css.matchAll(/([^{}]+)\{/g)) assert.match(sel.trim(), /^#diagram-1\b/, sel);
  assert.match(drawn.svg, /列表里的标题/);
  for (const [, id] of drawn.svg.matchAll(/\sid="([^"]+)"/g)) assert.ok(id.startsWith("diagram-1"), id);
});

test("画不了的图给一句人话", () => {
  const drawn = drawMermaid("pie title 比例\n  \"甲\" : 40", "diagram-1");
  assert.ok("error" in drawn);
  assert.match(drawn.error, /「pie」这种图还画不了/);
  assert.equal(failureText(new Error("boom")), "这张图没画出来：boom");
});

test("在文章里：画成 figure；失败的留下代码，后面跟一句话", () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const ok = render("```mermaid\ngraph TD\n  A --> B\n```", [remarkMermaid]);
    assert.match(ok, /^<figure class="diagram" style="--w: [\d.]+px"><svg id="diagram-1"/);
    const bad = render("```mermaid\npie\n  \"a\" : 1\n```\n\n```mermaid\ngraph TD\n  A --> B\n```", [remarkMermaid]);
    assert.match(bad, /<pre><code class="language-mermaid">pie[\s\S]*<\/code><\/pre>\n<p class="diagram-failed">这张图没画出来/);
    assert.match(bad, /<svg id="diagram-2"/);
  } finally {
    console.warn = warn;
  }
});

test("别的语言的代码块不动", () => {
  assert.equal(render("```ts\nconst a = 1;\n```", [remarkMermaid]), '<pre><code class="language-ts">const a = 1;\n</code></pre>');
});

test("读出 SVG 本来的宽", () => {
  assert.equal(naturalWidth('<svg xmlns="x" viewBox="0 0 979.0000000000001 205" width="979.0000000000001" height="205">'), 979);
  assert.equal(naturalWidth('<svg viewBox="0 0 1 1" stroke-width="2">'), null);
});
