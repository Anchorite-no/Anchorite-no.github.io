import assert from "node:assert/strict";
import { test } from "node:test";
import { contextOf, findQuote, sentenceSpan } from "./anchor.ts";

const p = "一个东西从这里到那里。凭空消失，读者会当成换了一个人！所以能动的东西都挂在弹簧上：弹簧的状态就是进度。";

/** 选中 text 里的 sub（第一次出现），扩到整句，返回扩出来的字。 */
function snap(text: string, sub: string, block: [number, number] = [0, text.length]): string | null {
  const i = text.indexOf(sub);
  const r = sentenceSpan(text, i, i + sub.length, ...block);
  return r && text.slice(...r);
}

test("选了半句：扩到这一句，句末标点算在里面", () => {
  assert.equal(snap(p, "凭空消失"), "凭空消失，读者会当成换了一个人！");
  assert.equal(snap(p, "状态"), "所以能动的东西都挂在弹簧上：弹簧的状态就是进度。");
  assert.equal(snap(p, "一个"), "一个东西从这里到那里。");
});

test("选了一句半：扩到碰到的两整句", () => {
  assert.equal(snap(p, "那里。凭空"), "一个东西从这里到那里。凭空消失，读者会当成换了一个人！");
});

test("正好选了一整句（连标点）：不往下一句扩", () => {
  assert.equal(snap(p, "凭空消失，读者会当成换了一个人！"), "凭空消失，读者会当成换了一个人！");
  assert.equal(snap(p, "一个东西从这里到那里。"), "一个东西从这里到那里。");
});

test("句末的引号、括号跟着这一句", () => {
  const t = "他说：「走吧。」我没动。（真的。）好。";
  assert.equal(snap(t, "走吧"), "他说：「走吧。」");
  assert.equal(snap(t, "没动"), "我没动。");
  assert.equal(snap(t, "真的"), "（真的。）");
});

test("英文：句号后面要有空白才算句末，小数点、缩写里的点不算", () => {
  const t = "Pi is 3.14 here. The end";
  assert.equal(snap(t, "3.14"), "Pi is 3.14 here.");
  assert.equal(snap(t, "end"), "The end");
});

test("不出这一段；最后一句没有标点就到段尾；两头空白去掉", () => {
  const t = "上一段。 这一段没有句号 下一段。";
  assert.equal(snap(t, "没有", [5, 13]), "这一段没有句号", "段尾的空白去掉");
  assert.equal(sentenceSpan(t, 4, 5, 0, t.length), null, "只选了空白");
});

test("前后文：各取 32 个字以内", () => {
  const t = "前".repeat(40) + "原文" + "后".repeat(40);
  const i = t.indexOf("原文");
  assert.deepEqual(contextOf(t, i, i + 2), { prefix: "前".repeat(32), suffix: "后".repeat(32) });
  assert.deepEqual(contextOf("原文", 0, 2), { prefix: "", suffix: "" });
});

test("找回那一句：出现几次时挑前后文贴得最多的；改没了返回 null", () => {
  const t = "甲说：好的。乙说：好的。丙说：好的。";
  const q = { quote: "好的。", prefix: "乙说：", suffix: "丙说" };
  assert.equal(findQuote(t, q), t.indexOf("乙说：") + 3);
  assert.equal(findQuote(t, { ...q, prefix: "", suffix: "" }), t.indexOf("好的。"), "没有前后文就取第一处");
  assert.equal(findQuote(t, { ...q, quote: "不好。" }), null);
  assert.equal(findQuote(t, { ...q, quote: "" }), null);
});
