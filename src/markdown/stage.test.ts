import assert from "node:assert/strict";
import { test } from "node:test";
import { render } from "./render.test-helper.ts";
import { parseStage, remarkStage, stageInner } from "./stage.ts";

test("读设定：默认值、半角全角冒号、开关的几种写法", () => {
  const got = parseStage("round: 3\ncaption：第 3 轮。日期挪到上面\nmeasure: 是\n");
  assert.ok("options" in got);
  assert.deepEqual(got.options, {
    round: 3,
    caption: "第 3 轮。日期挪到上面",
    measure: true,
    quick: false,
    play: "cycle",
    trace: true,
    compare: true,
  });
});

test("第 0 轮没有上一轮：写了 compare 也不开", () => {
  const got = parseStage("round: 0\ncaption: x\ncompare: true");
  assert.ok("options" in got);
  assert.equal(got.options.compare, false);
});

test("写错了说人话：缺 round、round 超出、不认识的名字、开关和 play 的值不对、看不懂的行", () => {
  const err = (src: string): string => {
    const got = parseStage(src);
    assert.ok("error" in got, src);
    return got.error;
  };
  assert.match(err("caption: x"), /要写 round/);
  assert.match(err("round:\ncaption: x"), /要写 round/);
  assert.match(err("round: 0x3\ncaption: x"), /0 到 9 之间的整数/);
  assert.match(err("round: 3\nround: 4\ncaption: x"), /round 写了两次/);
  assert.match(err("round: 3\ncaption: x\nconstructor: x"), /不认识「constructor」/);
  assert.match(err("round: 3\ncaption: x\ncolour: a\ncolour: b"), /不认识「colour」/);
  assert.match(err("round: 10\ncaption: x"), /0 到 9 之间的整数/);
  assert.match(err("round: 2.5\ncaption: x"), /0 到 9 之间的整数/);
  assert.match(err("round: 2"), /要写 caption/);
  assert.match(err("round: 2\ncaption: x\nspeed: 3"), /不认识「speed」/);
  assert.match(err("round: 2\ncaption: x\nmeasure: maybe"), /measure 写的是「maybe」/);
  assert.match(err("round: 2\ncaption: x\nplay: loop"), /cycle 或 turn/);
  assert.match(err("round: 2\ncaption: x\n这一行没有冒号"), /看不懂/);
});

test("舞台的 HTML：图注转义，开关决定有没有那几个钮和量数那一块", () => {
  const base = { round: 8, caption: "a < b & \"c\"", measure: true, quick: true, play: "turn" as const, trace: true, compare: true };
  const html = stageInner(base);
  assert.match(html, /<date-stage data-round="8" data-play="turn">/);
  assert.match(html, /<figcaption>a &lt; b &amp; &quot;c&quot;<\/figcaption>/);
  assert.match(html, /data-r="7"[^>]*>上一轮/);
  assert.match(html, /data-quick/);
  assert.match(html, /data-say/);
  // 没有 JS 时行和「文章」按不下去。
  assert.equal((html.match(/data-row data-wide disabled/g) ?? []).length, 3);
  assert.match(html, /data-back disabled/);
  const plain = stageInner({ ...base, round: 0, measure: false, quick: false, compare: false });
  assert.doesNotMatch(plain, /data-r=|data-quick|data-say|data-trace/);
});

test("```stage 代码块换成舞台；写错了原地留着代码，跟一句话", () => {
  const ok = render("前面\n\n```stage\nround: 4\ncaption: 第 4 轮\n```\n\n后面", [remarkStage]);
  assert.match(ok, /<figure class="date-demo"><date-stage data-round="4"/);
  assert.match(ok, /<figcaption>第 4 轮<\/figcaption><\/figure>/);
  assert.doesNotMatch(ok, /<code/);

  const warn = console.warn;
  console.warn = () => {};
  try {
    const bad = render("```stage\nround: 12\ncaption: x\n```", [remarkStage]);
    assert.match(bad, /<code class="language-stage">/);
    assert.match(bad, /<p class="stage-failed">这个舞台没放出来：round 写的是「12」/);
  } finally {
    console.warn = warn;
  }
});

test("别的代码块不动", () => {
  const out = render("```js\nlet a = 1;\n```", [remarkStage]);
  assert.match(out, /<code class="language-js">/);
});
