import assert from "node:assert/strict";
import { test } from "node:test";
import { BOLD_STARS, BOLD_UNDERS, CODE, HAS_SCHEME, ITALIC, lineStart, LOOKS_MD, MATH, STRIKE } from "./md-rules.ts";

test("加粗：紧跟着中文也认，两头是空格的不认", () => {
  assert.equal(BOLD_STARS.exec("这是**重点**")?.[1], "重点");
  assert.equal(BOLD_STARS.test("** 重点 **"), false);
  assert.equal(BOLD_UNDERS.exec("看__这里__")?.[1], "这里");
  assert.equal(BOLD_UNDERS.test("__ 这里__"), false);
});

test("斜体：前面是 * 或字母数字的不认（** 的半边、a*b*）", () => {
  assert.equal(ITALIC.exec("，*斜*")?.[1], "斜");
  assert.equal(ITALIC.test("**粗*"), false);
  assert.equal(ITALIC.test("a*b*"), false);
});

test("行内代码、删除线", () => {
  assert.equal(CODE.exec("用 `npm test`")?.[1], "npm test");
  assert.equal(CODE.test("``"), false);
  assert.equal(STRIKE.exec("~~不要了~~")?.[1], "不要了");
  assert.equal(STRIKE.test("~~ 不要了~~"), false);
});

test("公式：$x^2$ 认；钱数、$$、转义的不认", () => {
  assert.equal(MATH.exec("面积是 $x^2$")?.[1], "x^2");
  assert.equal(MATH.test("$5 和 $"), false);
  assert.equal(MATH.test("$$x$$"), false);
  assert.equal(MATH.test("\\$x$"), false);
});

test("粘贴的字像不像 Markdown", () => {
  for (const t of ["## 标题", "- 一项", "1. 第一", "> 引用", "```js", "有**加粗**的", "一段 `代码`", "公式 $x$", "[链接](https://a.b)"]) assert.equal(LOOKS_MD.test(t), true, t);
  for (const t of ["就是一句话。", "5 * 3 = 15", "价格 $5"]) assert.equal(LOOKS_MD.test(t), false, t);
});

test("链接地址带没带协议", () => {
  assert.equal(HAS_SCHEME.test("https://example.com"), true);
  assert.equal(HAS_SCHEME.test("mailto:a@b.c"), true);
  assert.equal(HAS_SCHEME.test("example.com/a:b"), false);
});

test("行首的光标记号挪到块记号后面", () => {
  const A = String.fromCharCode(0xe000);
  const B = String.fromCharCode(0xe001);
  assert.equal(`第一行\n${A}${B}- 一项`.replace(lineStart(A, B), "$1$2$4$3"), `第一行\n- ${A}${B}一项`);
  assert.equal(`${A}### 标题`.replace(lineStart(A, B), "$1$2$4$3"), `### ${A}标题`);
  // 记号不在块记号前面：不动。
  assert.equal(`- 一${A}项`.replace(lineStart(A, B), "$1$2$4$3"), `- 一${A}项`);
});
