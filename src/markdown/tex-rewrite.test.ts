import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareInline, serialize, tokenize } from "./tex-rewrite.ts";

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

test("\\left … \\right 一律换成普通括号，里面包一层 {…}（分数套几层都一样）", () => {
  assert.equal(t(String.raw`\left(1 - \frac{1}{x}\right)`), String.raw`({1 - \mfrac{1}{x}})`);
  assert.equal(t(String.raw`\left( x \right)`), String.raw`({ x })`);
  assert.equal(t(String.raw`\left(1 + \frac{\frac{a}{b}}{c}\right)`), String.raw`({1 + \mfrac{\mfrac{a}{b}}{c}})`);
  assert.equal(t(String.raw`\left[\frac{a}{b}\right]^2`), String.raw`[{\mfrac{a}{b}}]^2`);
  assert.equal(t(String.raw`\left(\dfrac{1}{2}\right)`), String.raw`({\dfrac{1}{2}})`);
});

test("各种定界符：\\{、\\middle、\\left. 不写、\\left< 写成 \\langle", () => {
  assert.equal(t(String.raw`\left\{ x \middle| x > 0 \right\}`), String.raw`\{{ x | x > 0 }\}`);
  assert.equal(t(String.raw`\left.\frac{df}{dx}\right|_{x=0}`), String.raw`{\mfrac{df}{dx}}|_{x=0}`);
  assert.equal(t(String.raw`\left<x\right>`), String.raw`\langle {x}\rangle `);
  assert.equal(t(String.raw`\left\langle x \right\rangle`), String.raw`\langle{ x }\rangle`);
});

test("\\left … \\right 里的 \\over、颜色、字号开关只管到括号里（分组不变）", () => {
  assert.equal(t(String.raw`\left( a \over b \right) + c`), String.raw`({ a \over b }) + c`);
  assert.equal(t(String.raw`\left(\color{red} x\right) + y`), String.raw`({\color{red} x}) + y`);
  assert.equal(t(String.raw`\left(\scriptstyle x\right) y`), String.raw`({\scriptstyle x}) y`);
});

test("\\left. \\right. 去掉以后，前后的控制词不会拼到一起", () => {
  assert.equal(t(String.raw`\left.\alpha x\right|_0`), String.raw`{\alpha x}|_0`);
  assert.equal(t(String.raw`\left(\alpha\right.b`), String.raw`({\alpha}b`);
});

test("\\left\\lt \\right\\gt 是尖括号，不是小于号、大于号", () => {
  assert.equal(t(String.raw`\left\lt x \right\gt`), String.raw`\langle { x }\rangle `);
});

test("矩阵、分段函数、\\substack：括号照 TeX 的规矩长（普通括号包不住两三行）", () => {
  for (const s of [
    String.raw`\left(\begin{smallmatrix}a&b\\c&d\end{smallmatrix}\right)`,
    String.raw`\left\{\begin{array}{l}x>0\\x<0\end{array}\right.`,
    String.raw`\left(\sum_{\substack{i<n\\j<m}} a\right)`,
  ]) {
    assert.equal(t(s), s);
  }
  // 里面照常改写。
  assert.equal(t(String.raw`\left(\begin{smallmatrix}\frac12\end{smallmatrix}\right)`), String.raw`\left(\begin{smallmatrix}\mfrac12\end{smallmatrix}\right)`);
});

test("前面有东西时换成的普通括号再包一层（\\left…\\right 可能整个是参数）", () => {
  assert.equal(t(String.raw`x^\left(a\right)`), String.raw`x^{({a})}`);
  assert.equal(t(String.raw`x_ \left[ i \right] y`), String.raw`x_ {[{ i }]} y`);
  assert.equal(t(String.raw`\sqrt\left(x\right)`), String.raw`\sqrt{({x})}`);
  assert.equal(t(String.raw`\frac{a}\left(b\right)`), String.raw`\mfrac{a}{({b})}`);
  assert.equal(t(String.raw`\frac\left(a\right)b`), String.raw`\mfrac{({a})}b`);
  assert.equal(t(String.raw`f\left(x\right)`), String.raw`f{({x})}`);
  assert.equal(t(String.raw`\quad\left.x\right|_0`), String.raw`\quad{{x}|}_0`);
});

test("运算符（连同它的上下标）后面不包：包了会多一点空", () => {
  assert.equal(t(String.raw`\sin\left(x\right)`), String.raw`\sin({x})`);
  assert.equal(t(String.raw`\sin^2 \left(x\right)`), String.raw`\sin^2 ({x})`);
  assert.equal(t(String.raw`\sum_{i=1}^{n}\left(a_i\right)`), String.raw`\sum_{i=1}^{n}({a_i})`);
  assert.equal(t(String.raw`\sum\limits_{i=1}^{n}\left(a_i\right)`), String.raw`\sum\limits_{i=1}^{n}({a_i})`);
  assert.equal(t(String.raw`\lim\nolimits_{x\to0}\left(x\right)`), String.raw`\lim\nolimits_{x\to0}({x})`);
  assert.equal(t(String.raw`\operatorname{f}\left(x\right)`), String.raw`\operatorname{f}({x})`);
  assert.equal(t(String.raw`\operatorname*{arg\,max}\left(x\right)`), String.raw`\operatorname*{arg\,max}({x})`);
});

test("里外两层括号都换", () => {
  assert.equal(t(String.raw`\left(\left(\frac{a}{b}\right) + 1\right)`), String.raw`({({\mfrac{a}{b}}) + 1})`);
});

test("不成对的 \\left 原样留着，交给 KaTeX 在原地报错；括号外面的 \\middle 不动", () => {
  assert.equal(t(String.raw`\left( x`), String.raw`\left( x`);
  assert.equal(t(String.raw`a \middle| b`), String.raw`a \middle| b`);
});
