// 选中正文里的字：选区末端下面长出一个小条（心、评论）。在选中的字上点右键：同一个小条挪到指针那里，往右展开出
// 复制、搜索（同一个东西不换人：不另起一个菜单）。小条开着时再右键一次，就是浏览器自己的菜单（不和浏览器抢：翻译、检查这些我们给不了）。
// 只在正文里、右键点在选中的字上时接管；链接、图片上，没选字的地方，照常是浏览器的。触屏长按是系统的，不接管。
// 点一下有虚线的句子（没拖、没选字、不在链接上）：同一个小条从点的那一点长出来，放在这一句最后一行下面，看得到几个人
// 喜欢（喜欢没有标记：点开这一句才看得到有几个人喜欢）。
//
// 按钮全用图标（心、气泡、复制、搜索），一样大；数是图标右上角外侧的角标，没有数就什么都没有，点了按钮不变宽
// （不会「已喜欢」变成三个字、没数时心右边留着空框、数字压着图标）。读屏念 aria-label，手放上去浏览器出字（title）。
//
// 评论挂在整句上：选了半句、一句半，扩到碰到的那几整句（src/lib/anchor.ts）。点「评论」：小条自己长成这一句的评论框
// （洛的做法，和句尾标记长成评论框是同一种，pop.ts）：评论按钮从那一排飞到框的左上角当标题，心那一排原地淡掉
// （点开评论就不该再有心），框先拉开再撑高，下面是这一句已有的评论和写一条。发出去的接在评论后面，框不收；这一句的线
// 从句首画出来、句尾的标记长出来。那几整句一直标着（焦点进了输入框，选区没了，标记还在：看得见在评论哪一句）。
//
// 动：位置、大小、出没是弹簧（第一次出现从选区末端、点的那一点长出来，收掉时缩回那里；横着快、竖着慢）；里面换内容
// （按钮那一排 ↔ 评论框）是 CSS 淡入淡出，框本身是同一个，一路变过去。任何时候再选、再点都从此刻接着走。

import { contextOf, findQuote, sentenceSpan } from "../../lib/anchor.ts";
import { checkRef, normalize, QUOTE, threadKey, type QuoteThread } from "../../lib/thread.ts";
import { boost, COMMENT, MARK, moveAim, moveFreq } from "../../motion/feel.ts";
import { headOf } from "../../motion/head.ts";
import { run } from "../../motion/loop.ts";
import { pressable } from "../../motion/press.ts";
import { Spring } from "../../motion/spring.ts";
import { ApiError } from "./api.ts";
import type { Composer } from "./compose.ts";
import { bubble, checkIcon, copyIcon, h, heart, searchIcon } from "./dom.ts";
import { preloadEditor } from "./editor-load.ts";
import { dropReplies, renderList } from "./list.ts";
import type { Marks } from "./marks.ts";
import { saveKept } from "./drafts.ts";
import { flipHeart, shownCount, wantedOn } from "./likes.ts";
import { changed, sentence, type Change, type Page } from "./page.ts";
import { clampAcross, goesUp } from "./place.ts";
import type { Pop } from "./pop.ts";
import { followQuote, holdBox, quoteBox, releaseBox } from "./quote-box.ts";
import { splash, type Splash } from "./splash.ts";
import { blockSpan, rangeOf, selectionSpan } from "./text.ts";

type State = "off" | "chip" | "menu" | "compose" | "leave";

/** 「搜索」最多带上选中的前这么多个字（网址不至于太长）。 */
const SEARCH_MAX = 200;

interface Target {
  ref: QuoteThread;
  key: string;
  start: number;
  end: number;
  /** 读者真正选中的字（复制、搜索用它，不用扩出来的整句）。 */
  picked: string;
}

export interface Bar {
  /** 接着写刚才那一句（刷新、整页登录回来）：在那一句上重新打开写评论的框、字放回去。那一句在正文里找不到了（文章改过）返回 false。 */
  resume(ref: QuoteThread, text: string, focus?: boolean): boolean;
  stop(): void;
}

export function makeBar(p: Page, marks: Marks, pop: Pick<Pop, "isOpen">): Bar {
  /** 图标按钮：读屏念 label，手放上去浏览器出字（title）。badge：右上角外侧的角标，没有数就是空的、不占地方。 */
  const iconBtn = (ic: SVGElement, label: string, badge: boolean) =>
    h("button", { type: "button", class: "cm-act", "data-press": true, "aria-label": label, title: label }, [ic, badge ? h("span", { class: "cm-badge", "aria-hidden": "true" }) : null]);
  const likeBtn = iconBtn(heart(), "喜欢这一句", true);
  const talkBtn = iconBtn(bubble(), "评论", true);
  const sep = h("span", { class: "cm-sep", "aria-hidden": "true" });
  const copyBtn = iconBtn(copyIcon(), "复制", false);
  const findBtn = iconBtn(searchIcon(), "搜索", false);
  /** 复制好了：图标换成对勾一会儿（按钮一样大，不变宽）。 */
  let copied = false;
  const setCopied = (on: boolean) => {
    copied = on;
    copyBtn.replaceChildren(on ? checkIcon() : copyIcon());
    copyBtn.setAttribute("aria-label", on ? "已复制" : "复制");
    copyBtn.title = on ? "已复制" : "复制";
  };
  // 太长时说什么。算的是扩成整句以后的字数（能不能用看的就是它），所以照它说：只碰到一句、这一句自己就超了，
  // 怎么选短都没有用，不叫人选短；碰到了几句，少选一句就行。
  const tooLong = (t: Target, what: string): string => {
    const n = [...normalize(t.ref.quote)].length;
    const first = sentenceSpan(p.map.text, t.start, t.start + 1, t.start, t.end);
    return !first || first[1] >= t.end
      ? `这一句有 ${n} 字，最多 ${QUOTE.max} 字，不能${what}。`
      : `选到的这几句一共 ${n} 字，最多 ${QUOTE.max} 字，少选一句再${what}。`;
  };
  // 不能用（选得太长）时点了：press.ts 让它轻摇，这里在小条上说为什么、怎么办。要在 pressable 之前挂上，它会拦下后面的。
  for (const [b, what] of [
    [likeBtn, "点喜欢"],
    [talkBtn, "评论"],
  ] as const) {
    b.addEventListener(
      "click",
      () => {
        if (b.getAttribute("aria-disabled") === "true" && target) showErr(tooLong(target, what));
      },
      true,
    );
  }
  for (const b of [likeBtn, talkBtn, copyBtn, findBtn]) pressable(b);
  const err = h("p", { class: "cm-error cm-bar-error", role: "status", "aria-live": "polite" });
  // 透明度放在外面一层（按钮自己的 transition 是按下的缩放）：心一组，只有右键菜单才有的分隔线、复制、搜索一组。
  // 评论按钮不在里面：它借到评论框当标题、又飞回来，一路都看得见，不跟着这一排淡。
  const likeFade = h("span", { class: "cm-fade" }, [likeBtn]);
  const menuOnly = h("span", { class: "cm-fade cm-menu-only" }, [sep, copyBtn, findBtn]);
  const row = h("div", { class: "cm-row" }, [likeFade, talkBtn, menuOnly]);
  /** 评论按钮借走时留在那一排里的空位，一样大：后面的复制、搜索不往左挪。 */
  const slot = h("span", { class: "cm-act-slot", "aria-hidden": "true" });
  /**
   * 换按钮那一排的样子：look（按钮那一排 / 评论框）、menu（复制、搜索那一组在不在）。要在换 data-state 之前调：框看不见
   * （off）时 CSS 不过渡，先在这时把样式算好，出来时就是这个样子，不再淡（不然右键菜单出来时复制、搜索比心晚到半秒）。
   */
  const setLook = (look: "row" | "compose", menu?: "on" | "off") => {
    bar.dataset.look = look;
    if (menu) bar.dataset.menu = menu;
    // 看不见的那一组（写评论时的心；小条里被裁在外面的复制、搜索）Tab 走不进去。
    likeFade.inert = look === "compose";
    menuOnly.inert = look === "compose" || bar.dataset.menu !== "on";
    // 选的这一段登录服务不收（太长）：心、评论一出来就是不能用的样子。判断和发出去之前查的是同一条（checkRef）。
    // 复制、搜索照常。
    const refused = !!target && typeof checkRef(target.ref) === "string";
    for (const b of [likeBtn, talkBtn]) {
      if (refused) b.setAttribute("aria-disabled", "true");
      else b.removeAttribute("aria-disabled");
    }
    if (bar.dataset.state === "off") {
      void getComputedStyle(menuOnly).opacity;
      void getComputedStyle(talkBtn).color;
    }
  };
  const inner = h("div", { class: "cm-bar-in" }, [row, err]);
  const writeBox = h("div", { class: "cm-bar-compose" });
  const bar = h("div", { class: "cm-bar", role: "toolbar", "aria-label": "选中的字", "data-comments-ui": true, "data-state": "off", "data-look": "row", "data-menu": "off" }, [inner, writeBox]);
  menuOnly.inert = true;
  p.body.append(bar);

  const X = new Spring();
  const Y = new Spring();
  const W = new Spring();
  const H = new Spring();
  const S = new Spring(0);
  const goal = { x: 0, y: 0, w: 0, h: 0, s: 0 };
  /** 从哪长出来、缩回哪去（相对 .post-body）。 */
  let origin = { x: 0, y: 0 };
  let state: State = "off";
  let target: Target | null = null;
  let composer: Composer | null = null;
  /** composer 是哪一句的框。 */
  let composerKey: string | null = null;
  /** 触屏、键盘选字时「停一会儿算选好了」的计时。 */
  let settle = 0;
  /** 「已复制」停一会儿再收起的计时。 */
  let copyTimer = 0;
  /**
   * 评论按钮长成评论框时被借到框的左上角当标题（同一个按钮，不另画一个）；它离该在的地方还差多少（从原来的位置飞过去，
   * 不是一帧放过去）。收掉、换回按钮那一排时还回去。
   */
  const HX = new Spring(0);
  const HY = new Spring(0);
  let talkLent = false;
  /** 评论按钮上的 translate 是不是借去、还回时 paint 写的。 */
  let talkMoved = false;
  /**
   * 评论按钮还回那一排，框里换回按钮那一排（心淡回来）。fly：收起途中又选字、点句子，看得见：从此刻在框里的位置
   * 飞回去，和去的时候同一条路；看不见了（off）直接放回去。
   */
  const returnTalk = (fly = true) => {
    if (!talkLent) return;
    talkLent = false;
    const was = talkBtn.getBoundingClientRect();
    talkBtn.removeAttribute("tabindex");
    talkBtn.style.removeProperty("translate");
    slot.replaceWith(talkBtn);
    setLook("row");
    if (fly) {
      // 量到的是屏幕上的，框此刻缩着（scale）：换成框里的。只是换了个父亲、画出来的位置不变：整体平移，正在飞的速度留着
      // （借过去的半路就收起、又选字，按钮从此刻的速度掉头，不顿一下）。
      const k = parseFloat(bar.style.scale) || 1;
      const now = talkBtn.getBoundingClientRect();
      HX.shift((was.left - now.left) / k - HX.x);
      HY.shift((was.top - now.top) / k - HY.x);
    } else {
      HX.hold(0);
      HY.hold(0);
    }
    paint();
  };

  const paint = () => {
    const s = Math.min(Math.max(S.x, 0), COMMENT.over);
    // 位置用 translate 属性，不用 transform：独立的 translate、scale 属性是先绕原点缩放、再平移，原点才是相对挪过去
    // 以后的框（origin − X）。写成 transform: translate() 时 scale 套在它外面，原点不跟着挪，小条会从正文左上角
    // 斜着飞过来，而不是从选区末端长出来。
    bar.style.translate = `${X.x.toFixed(2)}px ${Y.x.toFixed(2)}px`;
    bar.style.width = `${Math.max(W.x, 0).toFixed(2)}px`;
    bar.style.height = `${Math.max(H.x, 0).toFixed(2)}px`;
    bar.style.transformOrigin = `${(origin.x - X.x).toFixed(2)}px ${(origin.y - Y.x).toFixed(2)}px`;
    bar.style.scale = String(COMMENT.grow + (1 - COMMENT.grow) * s);
    bar.style.opacity = String(Math.min(1, s * COMMENT.show));
    // 缩没了、也不再打开才藏起来：要打开时第一帧就是可见的（透明、缩着），里面的东西当下就能拿焦点。
    bar.style.visibility = s < COMMENT.gone && !goal.s ? "hidden" : "visible";
    // 评论按钮离该在的地方还差的那一截（借去框里、还回那一排，都由弹簧走完）。走完了只清自己写的那一次：不能用时
    // 点了的轻摇（press.ts 的 shake）也写在这个按钮的 translate 上，小条同时在长高，每帧清掉会把轻摇吃掉。
    if (Math.abs(HX.x) > 0.01 || Math.abs(HY.x) > 0.01) {
      talkBtn.style.translate = `${HX.x.toFixed(2)}px ${HY.x.toFixed(2)}px`;
      talkMoved = true;
    } else if (talkMoved) {
      talkBtn.style.removeProperty("translate");
      talkMoved = false;
    }
  };

  const tick = (dt: number): boolean => {
    // 系统开了「减少动态效果」：更快到位（boost），不改成淡入淡出。
    const fr = moveFreq();
    const aim = moveAim();
    // 横着（位置、宽）快、竖着（位置、高）慢：长成评论框时先拉开、再撑高（洛的 Pop::grow）。
    X.step(goal.x, MARK.across * boost(), dt, aim);
    W.step(goal.w, MARK.across * boost(), dt, aim);
    Y.step(goal.y, MARK.down * boost(), dt, aim);
    H.step(goal.h, MARK.down * boost(), dt, aim);
    S.step(goal.s, fr, dt, aim);
    HX.step(0, MARK.across * boost(), dt, aim);
    HY.step(0, MARK.down * boost(), dt, aim);
    paint();
    const still =
      X.settled(goal.x, 0.3) && Y.settled(goal.y, 0.3) && W.settled(goal.w, 0.3) && H.settled(goal.h, 0.3) && S.settled(goal.s, 0.002) && HX.settled(0, 0.3) && HY.settled(0, 0.3);
    resting = still;
    if (still && state === "leave") {
      state = "off";
      bar.dataset.state = "off";
      setCopied(false);
      returnTalk(false);
      // 收起了：这一回写评论的框不会再用（再点「评论」是新的一个），连同里面的回复框收掉。
      const old = [...writeBox.children];
      writeBox.replaceChildren();
      composer?.dispose();
      for (const c of old) dropReplies(c);
    }
    return !still;
  };

  /** 不出屏幕左右（窄屏上正文两边只有一点空）。 */
  const clampX = (x: number, w: number) => {
    const bw = p.body.clientWidth;
    const vw = document.documentElement.clientWidth;
    const box = p.body.getBoundingClientRect();
    return clampAcross(x, w, { left: box.left, body: bw, view: vw, margin: COMMENT.edge });
  };

  /** 停住了（框不在动）。 */
  let resting = true;
  /** 评论框是往上长的（在这一句上面）：里面变高变矮时底边不动。 */
  let upward = false;
  /**
   * 写评论时框里的东西变高变矮（发出去的评论长出来、别处发来的接上、写的框长高、说没发出去）：框的高跟着。还在长成
   * 评论框的路上就改弹簧的目标；开足停住了就贴着它（和评论框开足以后高度是 auto 一样）：长出来的那条自己有弹簧，
   * 框再套一根慢的，下面写的框会被裁掉一截。
   */
  const fit = new ResizeObserver(() => {
    if (state !== "compose") return;
    const hh = writeBox.offsetHeight;
    const d = hh - goal.h;
    if (Math.abs(d) < 0.5) return;
    goal.h = hh;
    if (upward) goal.y -= d;
    if (resting) {
      H.hold(hh);
      Y.hold(goal.y);
      paint();
    } else run(tick);
  });
  fit.observe(writeBox);
  p.signal.addEventListener("abort", () => fit.disconnect());

  /** 去 (x, y)、长成 w × h；第一次出现（此刻看不见）时直接就位，从 origin 长出来。 */
  const go = (x: number, y: number, w: number, hh: number) => {
    x = clampX(x, w);
    resting = false;
    Object.assign(goal, { x, y, w, h: hh, s: 1 });
    if (S.x < COMMENT.unseen) {
      X.hold(x);
      Y.hold(y);
      W.hold(w);
      H.hold(hh);
    }
    paint();
    run(tick);
  };

  /** 放在 rect（相对 .post-body 的一行）下面；下面放不下、上面（顶栏底下）放得下就放上面。 */
  const below = (line: { y: number; h: number }, hh: number) => {
    const box = p.body.getBoundingClientRect();
    const head = headOf();
    const under = line.y + line.h + COMMENT.below;
    const over = line.y - COMMENT.below - hh;
    return goesUp({ down: under, up: over, h: hh, top: box.top, floor: innerHeight - COMMENT.edge, ceiling: head }) ? over : under;
  };

  const sizes = () => {
    // 两头各留一样的内边距（row.offsetLeft 就是左边那一截）：只量这一排按钮的宽，右边会被裁掉一截，
    // 「搜索」离右边比「喜欢」离左边近。
    return { chip: talkBtn.offsetLeft + talkBtn.offsetWidth + row.offsetLeft, menu: row.offsetLeft * 2 + row.offsetWidth, h: inner.offsetHeight };
  };

  /**
   * 出错的话：在小条现在的宽里折行，小条长高。只露出两个按钮时那么窄，一行放不下几个字：话至少这么宽，小条往右拉开到
   * 装得下（两边各留 inner 的内边距加这一行的外边距，共 20），不让最后一个字被裁掉一截。
   */
  const showErr = (msg: string) => {
    const w = Math.max(goal.w - 20, 80);
    err.style.maxWidth = `${w}px`;
    err.textContent = msg;
    goal.w = Math.max(goal.w, w + 20);
    goal.x = clampX(goal.x, goal.w);
    goal.h = inner.offsetHeight;
    run(tick);
  };

  const clearMark = () => CSS.highlights?.delete("cm-pending");
  const markTarget = () => {
    if (!target || typeof Highlight === "undefined") return;
    CSS.highlights.set("cm-pending", new Highlight(rangeOf(p.map, target.start, target.end)));
  };

  const hide = () => {
    // 读者要收起（Esc、点别处、第二次右键）：排着的「停一会儿算选好了」作废，不让它过一会儿又把小条叫回来。
    clearTimeout(settle);
    // 「已复制」带着当时的宽一起收起去，不在收的路上变字、变窄；看不见了（off）再复原。
    clearTimeout(copyTimer);
    if (state === "off" || state === "leave") return;
    // 正在发的那个框：写着的就是正在发的，不记（记过的同一段也删掉）。
    if (state === "compose" && target && composer) releaseBox(p, target.key, composer);
    state = "leave";
    bar.dataset.state = "leave";
    goal.s = 0;
    clearMark();
    run(tick);
  };

  /** 心上正在溅的墨点（splash.ts，和文末、评论上的心一样）和是哪一句的：画回空心、换了一句时当场淡掉。 */
  const likeSplashes = new Set<Splash>();
  let splashKey: string | undefined;

  /** 心（实心是喜欢过，角标是几个人喜欢）、评论（角标是几条）照此刻的数据画。 */
  const paintLike = () => {
    const key = target?.key;
    const on = !!key && wantedOn(p, key);
    if (!on || key !== splashKey) {
      for (const s of likeSplashes) s.cancel();
      likeSplashes.clear();
    }
    const n = key ? shownCount(p, key) : 0;
    likeBtn.setAttribute("aria-pressed", String(on));
    likeBtn.querySelector(".cm-badge")!.textContent = n ? String(n) : "";
    const like = n ? `喜欢这一句（${n} 人喜欢）` : "喜欢这一句";
    likeBtn.setAttribute("aria-label", like);
    likeBtn.title = like;
    const c = key ? (p.anchors.get(key)?.thread.commentCount ?? 0) : 0;
    talkBtn.querySelector(".cm-badge")!.textContent = c ? String(c) : "";
    const talk = c ? `评论（${c} 条）` : "评论";
    talkBtn.setAttribute("aria-label", talk);
    talkBtn.title = talk;
  };

  /** 选区 → 要挂评论的那几整句。不在能挂评论的地方返回 null。 */
  const targetOf = (sel: Selection | null): Target | null => {
    const span = selectionSpan(p.map, sel);
    if (!span) return null;
    const block = blockSpan(p.map, span[0]);
    if (!block) return null;
    const s = sentenceSpan(p.map.text, span[0], span[1], block[0], block[1]);
    if (!s) return null;
    const quote = p.map.text.slice(s[0], s[1]);
    const ref: QuoteThread = { kind: "quote", post: p.post, quote, ...contextOf(p.map.text, s[0], s[1]) };
    return { ref, key: threadKey(ref), start: s[0], end: s[1], picked: sel!.toString() };
  };

  /** 选区里读者最后停手的那一头（相对 .post-body）。 */
  const handOf = (sel: Selection) => {
    const box = p.body.getBoundingClientRect();
    const r = sel.getRangeAt(0);
    const rects = [...r.getClientRects()].filter((x) => x.width > 0);
    const back = sel.anchorNode === r.endContainer && sel.anchorOffset === r.endOffset && !(sel.focusNode === r.endContainer && sel.focusOffset === r.endOffset);
    const l = back ? rects[0] : rects[rects.length - 1];
    if (!l) return null;
    return { x: (back ? l.left : l.right) - box.left, y: l.top - box.top, h: l.height };
  };

  /** 上一回复制的反馈不留到这一回：换了选区、收起时，计时作废，对勾换回复制。 */
  const resetCopy = () => {
    clearTimeout(copyTimer);
    if (copied) setCopied(false);
  };

  /** 正在收起时又要出来：位置、大小、出没都从此刻的位置和速度掉头，瞄准点从此刻出发。 */
  const turn = () => {
    if (state !== "leave") return;
    for (const sp of [X, Y, W, H, S]) sp.release(sp.v);
  };

  const showChip = () => {
    if (state === "compose") return;
    const sel = getSelection();
    const t = targetOf(sel);
    const hand = t && sel && handOf(sel);
    if (!t || !hand) return hide();
    returnTalk();
    // 右键菜单开着、选的还是那几句：菜单不退回小条（键盘选完马上右键，「停一会儿算选好了」晚到一步）。
    if (state === "menu" && target?.key === t.key) return;
    if (state === "leave" || target?.key !== t.key) resetCopy();
    turn();
    target = t;
    err.textContent = "";
    setLook("row", "off");
    bar.dataset.state = "chip";
    paintLike();
    // 读者可能要评论了：编辑器的代码先拿过来，点「评论」时不用等。
    preloadEditor();
    const z = sizes();
    if (S.x < COMMENT.unseen) origin = { x: hand.x, y: hand.y + hand.h };
    state = "chip";
    go(hand.x - z.chip / 2, below(hand, z.h), z.chip, z.h);
    sayMissed(t.key);
  };

  /**
   * 点了一下有虚线的句子：小条从点的那一点长出来，放在这一句最后一行下面（不盖住正在读的下一行），里面是心和几个人
   * 喜欢、评论。没选字，没有复制、搜索。
   */
  const showSentence = (key: string, cx: number, cy: number) => {
    const a = p.anchors.get(key);
    if (!a || a.thread.ref.kind !== "quote" || state === "compose") return;
    returnTalk();
    if (state === "leave" || target?.key !== key) resetCopy();
    turn();
    target = { ref: a.thread.ref, key, start: a.start, end: a.end, picked: "" };
    err.textContent = "";
    setLook("row", "off");
    bar.dataset.state = "chip";
    paintLike();
    preloadEditor();
    const z = sizes();
    const box = p.body.getBoundingClientRect();
    const hand = { x: cx - box.left, y: cy - box.top };
    if (S.x < COMMENT.unseen) origin = hand;
    state = "chip";
    const line = marks.lastLine(key) ?? { y: hand.y, h: 0 };
    go(hand.x - z.chip / 2, below(line, z.h), z.chip, z.h);
    sayMissed(key);
  };

  /** 这一句早先点的喜欢没点上、那时小条已经换到了别的句子：现在选回这一句，在小条里说（失败在原地说清楚）。 */
  const sayMissed = (key: string) => {
    const msg = p.likeMissed.get(key);
    if (!msg) return;
    p.likeMissed.delete(key);
    showErr(msg);
  };

  const showMenu = (x: number, y: number) => {
    clearTimeout(settle);
    const sel = getSelection();
    const t = targetOf(sel);
    if (!t) return false;
    returnTalk();
    if (state === "leave" || target?.key !== t.key) resetCopy();
    turn();
    target = t;
    err.textContent = "";
    // 复制、搜索那一组出来（小条那么宽时它们被框裁在外面，框往右拉开时露出来）。
    setLook("row", "on");
    bar.dataset.state = "menu";
    paintLike();
    const z = sizes();
    if (S.x < COMMENT.unseen) origin = { x, y };
    state = "menu";
    go(x + 2, below({ y: y - 4, h: 4 }, z.h), z.menu, z.h);
    sayMissed(t.key);
    return true;
  };

  /** focus：光标放进去（刷新、登录回来时读者已经去了别处就不放）。 */
  const openCompose = (text?: string, focus = true) => {
    if (!target) return;
    const t = target;
    markTarget();
    // 这一句已有的评论（发出去的接在后面）。
    const thread = p.anchors.get(t.key)?.thread ?? null;
    const list = renderList(p, thread && thread.commentCount ? thread : null);
    // 上次没发出去就关掉的（这里或浮层里写的）：从草稿里取走，框拿着它，关掉时再记。框长高由 fit 跟着。
    const k = quoteBox(p, {
      key: t.key,
      ref: t.ref,
      list,
      text,
      keep: (body) => saveKept({ post: p.post, where: "quote", ref: t.ref, text: body }),
      open: true,
      // 小条还是这个框、还在写评论，才算开着。
      closed: (k) => !(composer === k && state === "compose"),
      shown: (k) => composer === k && list.isConnected,
      sent: paintLike,
    });
    const prev = composer;
    // 小条正写着另一句、没收起就换到了这一句（登录回来接着写）：上一个框还登记着。先关掉它，写的字记成草稿、登记拿掉；
    // 不然它下面就要被收掉，别处照着登记找到它时，它的编辑器已经拆了。
    if (prev && composerKey !== null && composerKey !== t.key && p.boxes.get(composerKey) === prev) releaseBox(p, composerKey, prev);
    composer = k;
    composerKey = t.key;
    holdBox(p, t.key, k);
    followQuote(p, t.key, list, () => list.isConnected);
    // 评论按钮借到框的左上角当标题：先量它在那一排里的位置，挪过去以后差的那一截由弹簧走完。
    const fromChip = S.x > COMMENT.unseen && (state === "chip" || state === "menu");
    const was = talkBtn.getBoundingClientRect();
    talkBtn.replaceWith(slot);
    const head = h("div", { class: "cm-bar-head" }, [talkBtn]);
    talkLent = true;
    setLook("compose");
    talkBtn.tabIndex = -1;
    const old = [...writeBox.children];
    writeBox.replaceChildren(head, h("div", { class: "cm-bar-body" }, [list, k.el]));
    // 换下来的那个框（上一回写的，或者收起途中又点了「评论」）不会再用：收掉。
    if (prev !== k) prev?.dispose();
    for (const c of old) dropReplies(c);
    const lines = rangeOf(p.map, t.start, t.end).getClientRects();
    const box = p.body.getBoundingClientRect();
    const last = lines[lines.length - 1];
    const w = Math.min(COMMENT.pop, p.body.clientWidth);
    writeBox.style.width = `${w}px`;
    state = "compose";
    bar.dataset.state = "compose";
    const hh = writeBox.offsetHeight;
    const line = last ? { y: last.top - box.top, h: last.height } : { y: goal.y, h: 0 };
    if (fromChip) {
      // 小条自己长成评论框：左边不动（放不下才往左挪），往右拉开。竖着看小条在这一句下面还是上面：在下面往下撑高，
      // 在上面往上撑高（底边对着小条的底，不盖住正在评论的这一句）；这边放不下、那边放得下就换过去。
      const top = goal.y;
      const bottom = goal.y + goal.h;
      const ceiling = headOf();
      upward = goesUp({ down: top, up: bottom - hh, h: hh, top: box.top, floor: innerHeight - COMMENT.edge, ceiling, touch: true, stay: bottom <= line.y });
      go(goal.x, upward ? bottom - hh : top, w, hh);
      // 评论按钮从那一排挪到框的左上角：差的那一截由弹簧走完（量的是屏幕上的，框此刻可能还缩着）。正在飞回那一排的
      // 半路又点了评论：整体平移，速度留着。
      talkBtn.style.removeProperty("translate");
      const k = parseFloat(bar.style.scale) || 1;
      const now = talkBtn.getBoundingClientRect();
      HX.shift((was.left - now.left) / k - HX.x);
      HY.shift((was.top - now.top) / k - HY.x);
    } else {
      if (S.x < COMMENT.unseen && last) origin = { x: last.right - box.left, y: line.y + line.h };
      const y = below(line, hh);
      upward = y < line.y;
      go(last ? last.right - box.left - w / 2 : goal.x, y, w, hh);
      HX.hold(0);
      HY.hold(0);
    }
    paint();
    if (focus) k.focus();
  };

  // ---- 按钮 ----

  bar.addEventListener("mousedown", (e) => {
    // 点小条上的按钮不要把选区点没了；写评论的地方（编辑器、链接和公式的输入框）照常放光标、选字。
    if (!(e.target instanceof Element && e.target.closest(".cm-editor, .cm-field"))) e.preventDefault();
  });

  /**
   * 喜欢：和别处的心是同一份（likes.ts 的 flipHeart），点一下读者要的那一头翻过来、同一帧照它画，等网络时反悔再点就是
   * 不要了（随时可打断）；每一句各对各的，连着喜欢几句哪一句都不丢。对上了、小条还是这一句才收起。没点上：小条还在这一句
   * 就在小条里说；已经换到别的句子了，记下来，再选中这一句时说（失败在原地说清楚）。
   */
  likeBtn.addEventListener("click", () => {
    if (!target) return;
    const t = target;
    err.textContent = "";
    // 这一句先加进数据里：有了线和气泡的位置（不用开帖子）。
    changed(p, { kind: "thread", thread: sentence(p, t.ref) });
    const lit = flipHeart(p, t.key, t.ref);
    // 这一下点亮了：从心里溅一下，和文末、评论上的心一样。
    if (wantedOn(p, t.key)) {
      const s = splash(likeBtn, likeBtn.querySelector(".cm-icon-heart")!);
      if (s) {
        splashKey = t.key;
        likeSplashes.add(s);
      }
    }
    lit.then(
      () => {
        if (target?.key === t.key && !p.wants.has(t.key) && (state === "chip" || state === "menu")) {
          hide();
          getSelection()?.removeAllRanges();
        }
      },
      (e) => {
        const msg = e instanceof ApiError ? `刚才没点上：${e.message}。` : "刚才没点上，再点一次。";
        // 小条还是这一句的按钮那一排（不是在写评论）才当场说；别的情况记下来，再选中这一句时说。
        if (target?.key === t.key && (state === "chip" || state === "menu")) showErr(msg);
        else p.likeMissed.set(t.key, msg);
      },
    );
  });

  talkBtn.addEventListener("click", () => openCompose());

  copyBtn.addEventListener("click", async () => {
    if (!target) return;
    const copied = target;
    if (!copied.picked) return;
    try {
      await navigator.clipboard.writeText(copied.picked);
      setCopied(true);
      // 「已复制」停一会儿再收起，只收起复制的那一回（换了选区时 resetCopy 已经把这个计时作废了，判断留着当保险）。
      clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        if (target === copied && (state === "chip" || state === "menu")) hide();
      }, COMMENT.copied * 1000);
    } catch {
      showErr("复制不了，按 Ctrl C 吧。");
    }
  });

  findBtn.addEventListener("click", () => {
    if (!target) return;
    open(`https://www.bing.com/search?q=${encodeURIComponent(target.picked.slice(0, SEARCH_MAX))}`, "_blank", "noopener");
    hide();
  });

  // ---- 选区 ----

  let pointerDown = false;
  let lastPointer = "mouse";
  /**
   * 按下时在哪、那时有没有别的东西开着（小条、评论框、选着字）：点一下是为了收起它们的，这一下不再弹小条
   * （读者常常轻点正文来收东西）。
   */
  let downAt: { x: number; y: number; busy: boolean } | null = null;
  /**
   * 松手时像是点了一下有虚线的句子：等浏览器的 click 再出小条。触屏上按一下让惯性滚动停住、拖着滚，浏览器不发 click，
   * 这一下不算点句子（按下、松手照样有，位移也小）。
   */
  let tapped: { key: string; x: number; y: number } | null = null;
  const on = { signal: p.signal };

  document.addEventListener(
    "pointerdown",
    (e) => {
      lastPointer = e.pointerType;
      if (e.target instanceof Node && bar.contains(e.target)) return;
      pointerDown = e.button === 0;
      tapped = null;
      const sel = getSelection();
      const busy = (state !== "off" && state !== "leave") || pop.isOpen() || (!!sel && !sel.isCollapsed);
      downAt = { x: e.clientX, y: e.clientY, busy };
      // 写着的时候点到外面：收起来，写的字记着。
      if (state === "compose") hide();
    },
    { ...on, capture: true },
  );
  document.addEventListener(
    "pointerup",
    (e) => {
      if (!pointerDown || e.button !== 0) return;
      pointerDown = false;
      if (e.target instanceof Node && bar.contains(e.target)) return;
      // 点一下（没拖、按下时没别的开着、不在链接按钮代码公式上）有虚线的句子：等 click 出那一句的小条。
      const d = downAt;
      const tap =
        !!d &&
        !d.busy &&
        Math.hypot(e.clientX - d.x, e.clientY - d.y) < COMMENT.tap &&
        e.target instanceof Element &&
        p.prose.contains(e.target) &&
        !e.target.closest("a, button, input, textarea, select, summary, img, video, svg, pre, code, .katex, [contenteditable]");
      const key = tap ? marks.at(e.clientX, e.clientY) : null;
      if (key) {
        tapped = { key, x: e.clientX, y: e.clientY };
        return;
      }
      setTimeout(showChip, 0);
    },
    on,
  );
  document.addEventListener(
    "click",
    (e) => {
      const t = tapped;
      tapped = null;
      if (!t) return;
      const sel = getSelection();
      // 双击的第二下是在选词：不再出这一句的小条（选好的词由选区那边出小条）。
      if (e.detail > 1) return;
      if (!sel || sel.isCollapsed) showSentence(t.key, t.x, t.y);
      else showChip();
    },
    on,
  );
  document.addEventListener(
    "selectionchange",
    () => {
      if (state === "compose") return;
      const sel = getSelection();
      if (!sel || sel.isCollapsed) {
        // 点一下句子出来的小条（target.picked 是空的）不跟着选区走：它本来就没有选区。
        if ((state === "chip" || state === "menu") && target?.picked) hide();
        return;
      }
      // 鼠标拖着选：等松手。触屏、键盘选字没有松手这一下：停一会儿不动就算选好了。
      if (pointerDown) return;
      clearTimeout(settle);
      settle = window.setTimeout(showChip, COMMENT.settle * 1000);
    },
    on,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && state !== "off" && state !== "leave") {
        hide();
      }
    },
    on,
  );

  p.prose.addEventListener(
    "contextmenu",
    (e) => {
      if (state === "menu") {
        // 第二次右键：给浏览器自己的菜单。
        hide();
        return;
      }
      if (lastPointer !== "mouse") return;
      if (e.target instanceof Element && e.target.closest("a, img, video, svg, input, textarea")) return;
      const sel = getSelection();
      if (!sel || sel.isCollapsed) return;
      const inside = [...sel.getRangeAt(0).getClientRects()].some((r) => e.clientX >= r.left - COMMENT.hit && e.clientX <= r.right + COMMENT.hit && e.clientY >= r.top - COMMENT.hit && e.clientY <= r.bottom + COMMENT.hit);
      if (!inside) return;
      const box = p.body.getBoundingClientRect();
      if (showMenu(e.clientX - box.left, e.clientY - box.top)) e.preventDefault();
    },
    on,
  );
  // 小条上的按钮不出浏览器菜单；能打字的地方（编辑器、链接和公式的输入框）照常出，粘贴、拼写建议都在那里。
  bar.addEventListener("contextmenu", (e) => {
    const typing = e.target instanceof Element && !!e.target.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
    if (!typing) e.preventDefault();
  });

  const off = (c: Change) => {
    if (c.kind === "heart" || c.kind === "load" || c.kind === "thread") paintLike();
  };
  p.listeners.add(off);

  return {
    resume(ref, text, focus = true) {
      const at = findQuote(p.map.text, ref);
      if (at === null) return false;
      target = { ref, key: threadKey(ref), start: at, end: at + ref.quote.length, picked: ref.quote };
      openCompose(text, focus);
      return true;
    },
    stop() {
      clearMark();
      p.listeners.delete(off);
      bar.remove();
      composer?.dispose();
      dropReplies(writeBox);
    },
  };
}
