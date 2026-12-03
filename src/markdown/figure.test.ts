import assert from "node:assert/strict";
import { test } from "node:test";
import { rehypeFigure } from "./figure.ts";
import { render } from "./render.test-helper.ts";

const md = (s: string) => render(s, [], [rehypeFigure]).replace(/\n/g, "");

test("表格包一层能横着滚的盒子", () => {
  assert.match(md("| a |\n| - |\n| b |"), /^<div class="table-wrap"><table>.*<\/table><\/div>$/);
});

test("单独一段的图片换成 figure，标题变成图注", () => {
  assert.equal(
    md('![一只猫](cat.jpg "窗台上的猫")'),
    '<figure class="figure"><img src="cat.jpg" alt="一只猫"><figcaption>窗台上的猫</figcaption></figure>',
  );
});

test("没有标题就没有图注", () => {
  assert.equal(md("![一只猫](cat.jpg)"), '<figure class="figure"><img src="cat.jpg" alt="一只猫"></figure>');
});

test("链接包着的图也算", () => {
  assert.match(md('[![猫](cat.jpg "图注")](big.jpg)'), /^<figure class="figure"><a href="big.jpg"><img src="cat.jpg" alt="猫"><\/a><figcaption>图注<\/figcaption><\/figure>$/);
});

test("和字混在一段里的图不动", () => {
  assert.equal(md("看这里 ![图](x.png) 这个"), '<p>看这里 <img src="x.png" alt="图"> 这个</p>');
});
