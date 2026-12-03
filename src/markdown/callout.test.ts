import assert from "node:assert/strict";
import { test } from "node:test";
import { remarkCallout } from "./callout.ts";
import { render } from "./render.test-helper.ts";

const ICON = '<span class="callout-icon" aria-hidden="true"></span>';

const md = (s: string) => render(s, [remarkCallout]).replace(/\n/g, "");

test("GitHub 的写法：标签换成中文", () => {
  assert.equal(
    md("> [!NOTE]\n> 先看这个。"),
    `<div class="callout" data-kind="note" role="note"><p class="callout-title">${ICON}说明</p><div class="callout-body"><p>先看这个。</p></div></div>`,
  );
});

test("大小写都认；别名归到五种样子里", () => {
  assert.match(md("> [!warning]\n> x"), /data-kind="warning".*>注意</);
  assert.match(md("> [!danger]\n> x"), /data-kind="caution".*>危险</);
  assert.match(md("> [!Hint]\n> x"), /data-kind="tip".*>提示</);
});

test("同一行写自己的标题，标题里可以有行内格式", () => {
  assert.match(md("> [!tip] 先看**这个**\n> 正文"), /<p class="callout-title"><span class="callout-icon" aria-hidden="true"><\/span>先看<strong>这个<\/strong><\/p><div class="callout-body"><p>正文<\/p>/);
});

test("只有标题没有正文", () => {
  assert.equal(md("> [!IMPORTANT] 就这一句"), `<div class="callout" data-kind="important" role="note"><p class="callout-title">${ICON}就这一句</p></div>`);
});

test("- 收着、+ 打开：折叠成 details，标题是能按的 summary", () => {
  const closed = md("> [!tip]- 点开看\n> 藏着的");
  assert.match(closed, /^<details class="callout" data-kind="tip"><summary class="callout-title" data-press="" data-wide=""><span class="callout-icon" aria-hidden="true"><\/span>点开看<\/summary>/);
  assert.doesNotMatch(closed, / open/);
  assert.match(md("> [!tip]+\n> x"), /^<details class="callout" data-kind="tip" open>/);
});

test("后面几段、列表、代码块都在正文里", () => {
  const out = md("> [!NOTE]\n> 第一段\n>\n> - 一\n> - 二\n>\n> ```\n> code\n> ```");
  assert.match(out, /<div class="callout-body"><p>第一段<\/p><ul>.*<\/ul><pre><code>code<\/code><\/pre><\/div>/);
});

test("不认识的名字、不在开头的标记、普通引用都照旧", () => {
  assert.equal(md("> [!foo]\n> x"), "<blockquote><p>[!foo]x</p></blockquote>");
  assert.equal(md("> 说 [!NOTE] 也不算"), "<blockquote><p>说 [!NOTE] 也不算</p></blockquote>");
  assert.equal(md("> 普通引用"), "<blockquote><p>普通引用</p></blockquote>");
});

test("引用套在列表里也认", () => {
  assert.match(md("- 一项\n\n  > [!TIP]\n  > 里面"), /<li>.*class="callout" data-kind="tip".*<\/li>/);
});
