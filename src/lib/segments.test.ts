import assert from "node:assert/strict";
import { test } from "node:test";
import { titleSegments } from "./segments.ts";

const samples = [
  "示例：代码和公式",
  "从 Things 3 学到的拖动",
  "计组笔记：RISC-V 指令怎么编码",
  "示例：一个很长很长的标题，用来看在列表里和文章页里换行不一样的时候，标题怎么变过去",
  "（括号）开头的标题",
  "为什么界面上的大东西不该回弹？",
  "“引号”和《书名》",
  "Hello, world!",
];

test("拼回去就是原来的标题，一个字都不多不少", () => {
  for (const s of samples) assert.equal(titleSegments(s).join(""), s, s);
});

test("收尾的标点不落单：没有一段是以它开头的", () => {
  for (const s of samples) {
    for (const seg of titleSegments(s)) assert.doesNotMatch(seg, /^[，。：；！？、）》”,.!?:;]/u, `${s} → 「${seg}」`);
  }
});

test("开头的标点粘在后一段前面", () => {
  const segs = titleSegments("（括号）开头的标题");
  assert.ok(segs[0].startsWith("（") && segs[0].length > 1, segs.join("|"));
  assert.ok(titleSegments("“引号”和《书名》").some((s) => s.startsWith("《") && s.length > 1));
});

test("英文之间的空格单独成段（换行的地方）", () => {
  const segs = titleSegments("从 Things 3 学到的拖动");
  assert.ok(segs.includes(" "));
  assert.ok(segs.includes("Things"));
});

test("长标题切成很多段，每段不长", () => {
  const segs = titleSegments(samples[3]);
  assert.ok(segs.length > 15, String(segs.length));
  assert.ok(segs.every((s) => s.length <= 6), segs.join("|"));
});
