import assert from "node:assert/strict";
import { test } from "node:test";
import { fracDepth, prepareInline, serialize, tokenize } from "./tex-rewrite.ts";

const t = (s: string) => prepareInline(s);

test("拆开再拼回去，一个字符都不变", () => {
  for (const s of [
    String.raw`f(x) = \left(1 - \frac{1}{cx/d + 1}\right) d`,
    String.raw`\ce{H2O} % 注释 {
 + \{a\} \\ x`,
    String.raw`{缺右括号`,
    String.raw`a}多一个右括号`,
  ]) {
    assert.equal(serialize(tokenize(s)), s);
  }
});

test("\\frac 改名 \\mfrac；\\ce、\\pu 的参数、\\dfrac、\\\\、\\fraction 不动", () => {
  assert.equal(t(String.raw`\frac{1}{2}`), String.raw`\mfrac{1}{2}`);
  assert.equal(t(String.raw`\frac12 + \dfrac{a}{b} + \tfrac{c}{d}`), String.raw`\mfrac12 + \dfrac{a}{b} + \tfrac{c}{d}`);
  assert.equal(t(String.raw`\ce{\frac{1}{2}H2} + \frac{1}{2}`), String.raw`\ce{\frac{1}{2}H2} + \mfrac{1}{2}`);
  assert.equal(t(String.raw`\pu {1/2 mol} \fraction`), String.raw`\pu {1/2 mol} \fraction`);
  assert.equal(t(String.raw`a \\frac b`), String.raw`a \\frac b`);
});

test("注释里的东西不算：注释里的花括号不影响 \\ce 的参数到哪结束", () => {
  assert.equal(t("\\ce{A % }\n B} \\frac12"), "\\ce{A % }\n B} \\mfrac12");
});

test("分数套了几层", () => {
  const d = (s: string) => fracDepth(tokenize(s));
  assert.equal(d(String.raw`x + 1`), 0);
  assert.equal(d(String.raw`1 - \frac{1}{cx/d + 1}`), 1);
  assert.equal(d(String.raw`\frac{1}{2} + \frac{3}{4}`), 1);
  assert.equal(d(String.raw`1 + \frac{\frac{a}{b}}{c}`), 2);
  assert.equal(d(String.raw`\frac{a}{1 + \frac{1}{x}}`), 2);
  assert.equal(d(String.raw`{a \over b}`), 1);
  assert.equal(d(String.raw`\genfrac{(}{)}{0pt}{}{n}{\frac{k}{2}}`), 2);
  assert.equal(d(String.raw`\ce{1/2 H2} + \frac12`), 1);
});

test("括号里只有一层分数（或没有分数）：\\left \\right 换成普通括号", () => {
  assert.equal(t(String.raw`\left(1 - \frac{1}{x}\right)`), String.raw`(1 - \mfrac{1}{x})`);
  assert.equal(t(String.raw`\left( x \right)`), String.raw`( x )`);
  assert.equal(t(String.raw`\left[\frac{a}{b}\right]^2`), String.raw`[\mfrac{a}{b}]^2`);
  assert.equal(t(String.raw`\left\{ x \middle| x > 0 \right\}`), String.raw`\{ x | x > 0 \}`);
  assert.equal(t(String.raw`\left.\frac{df}{dx}\right|_{x=0}`), String.raw`\mfrac{df}{dx}|_{x=0}`);
  assert.equal(t(String.raw`\left<x\right>`), String.raw`\langle x\rangle `);
});

test("分数套分数、或者里面有本来就高的东西：括号照 TeX 的规矩长", () => {
  assert.equal(t(String.raw`\left(1 + \frac{\frac{a}{b}}{c}\right)`), String.raw`\left(1 + \mfrac{\mfrac{a}{b}}{c}\right)`);
  assert.equal(t(String.raw`\left(\dfrac{1}{2}\right)`), String.raw`\left(\dfrac{1}{2}\right)`);
  assert.equal(t(String.raw`\left(\begin{smallmatrix}a\end{smallmatrix}\right)`), String.raw`\left(\begin{smallmatrix}a\end{smallmatrix}\right)`);
});

test("里外两层括号各自判断", () => {
  assert.equal(
    t(String.raw`\left(\left(\frac{a}{b}\right) + \frac{\frac{1}{2}}{3}\right)`),
    String.raw`\left((\mfrac{a}{b}) + \mfrac{\mfrac{1}{2}}{3}\right)`,
  );
});

test("不成对的 \\left 原样留着，交给 KaTeX 在原地报错", () => {
  assert.equal(t(String.raw`\left( x`), String.raw`\left( x`);
});
