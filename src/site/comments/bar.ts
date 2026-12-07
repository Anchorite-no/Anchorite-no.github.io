// 选中正文里的字：选区末端下面长出一个小条（喜欢、评论）。在选中的字上点右键：同一个小条挪到指针那里，往右展开出
// 复制、搜索（第 1 条：不另起一个菜单）。小条开着时再右键一次，就是浏览器自己的菜单（第 10 条：翻译、检查这些我们给不了）。
// 只在正文里、右键点在选中的字上时接管；链接、图片上，没选字的地方，照常是浏览器的。触屏长按是系统的，不接管。
//
// 评论挂在整句上：选了半句、一句半，扩到碰到的那几整句（src/lib/anchor.ts）。点「评论」，小条就地长成输入框，
// 那几整句一直标着（焦点进了输入框，选区没了，标记还在：看得见在评论哪一句）。发出去以后，发送按钮就是这一句的气泡，
// 飞到句尾（目标先让出位置），落定时数加一、线从句首画到句尾；小条在原地收掉。
// 点「喜欢」：先登录（要的话），线从句首画到句尾，小条收掉。没成：小条留着，里面一句为什么（第 7 条）。
//
// 动：位置、大小、出没是弹簧（第一次出现从选区末端长出来，收掉时缩回那里）；里面换内容（按钮那一排 ↔ 输入框）是
// CSS 淡入淡出，框本身是同一个，一路变过去。任何时候再选、再点都从此刻接着走。

import { contextOf, findQuote, sentenceSpan } from "../../lib/anchor.ts";
import { threadKey, type QuoteThread } from "../../lib/thread.ts";
import { boost, COMMENT, feel } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { pressable } from "../../motion/press.ts";
import { Spring } from "../../motion/spring.ts";
import { ApiError } from "./api.ts";
import { makeComposer, preloadEditor, type Composer } from "./compose.ts";
import { h } from "./dom.ts";
import type { Marks } from "./marks.ts";
import { changed, keepFailed, post, putDraft, saveKept, sentence, setHeart, takeDraft, type Page } from "./page.ts";
import { blockSpan, rangeOf, selectionSpan } from "./text.ts";

type State = "off" | "chip" | "menu" | "compose" | "leave";

interface Target {
  ref: QuoteThread;
  key: string;
  start: number;
  end: number;
  /** 读者真正选中的字（复制、搜索用它，不用扩出来的整句）。 */
  picked: string;
}

export interface Bar {
  /** 整页登录回来，接着写刚才那一句。 */
  /** 在那一句上重新打开写评论的框、字放回去。那一句在正文里找不到了（文章改过）返回 false。 */
  resume(ref: QuoteThread, text: string, focus?: boolean): boolean;
  stop(): void;
}

export function makeBar(p: Page, marks: Marks): Bar {
  const likeBtn = h("button", { type: "button", class: "cm-act", "data-press": true }, ["喜欢"]);
  const talkBtn = h("button", { type: "button", class: "cm-act", "data-press": true }, ["评论"]);
  const sep = h("span", { class: "cm-sep", "aria-hidden": "true" });
  const copyBtn = h("button", { type: "button", class: "cm-act", "data-press": true }, ["复制"]);
  const findBtn = h("button", { type: "button", class: "cm-act", "data-press": true }, ["搜索"]);
  for (const b of [likeBtn, talkBtn, copyBtn, findBtn]) pressable(b);
  const err = h("p", { class: "cm-error cm-bar-error", role: "status", "aria-live": "polite" });
  const inner = h("div", { class: "cm-bar-in" }, [h("div", { class: "cm-row" }, [likeBtn, talkBtn, sep, copyBtn, findBtn]), err]);
  const writeBox = h("div", { class: "cm-bar-compose" });
  const bar = h("div", { class: "cm-bar", role: "toolbar", "aria-label": "选中的字", "data-comments-ui": true, "data-state": "off" }, [inner, writeBox]);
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
  /** 触屏、键盘选字时「停一会儿算选好了」的计时。 */
  let settle = 0;
  /** 「已复制」停一会儿再收起的计时。 */
  let copyTimer = 0;
  /** 没发出去就关掉的，按句子记着，再点「评论」接着写（和浮层共用）。 */
  const drafts = p.drafts;

  const paint = () => {
    const s = Math.min(Math.max(S.x, 0), 1.2);
    // 位置用 translate 属性，不用 transform：独立的 translate、scale 属性是先绕原点缩放、再平移，原点才是相对挪过去
    // 以后的框（origin − X）。写成 transform: translate() 时 scale 套在它外面，原点不跟着挪，小条会从正文左上角
    // 斜着飞过来，而不是从选区末端长出来。
    bar.style.translate = `${X.x.toFixed(2)}px ${Y.x.toFixed(2)}px`;
    bar.style.width = `${Math.max(W.x, 0).toFixed(2)}px`;
    bar.style.height = `${Math.max(H.x, 0).toFixed(2)}px`;
    bar.style.transformOrigin = `${(origin.x - X.x).toFixed(2)}px ${(origin.y - Y.x).toFixed(2)}px`;
    bar.style.scale = String(COMMENT.grow + (1 - COMMENT.grow) * s);
    bar.style.opacity = String(Math.min(1, s * 1.6));
    // 缩没了、也不再打开才藏起来：要打开时第一帧就是可见的（透明、缩着），里面的东西当下就能拿焦点。
    bar.style.visibility = s < 0.004 && !goal.s ? "hidden" : "visible";
  };

  const tick = (dt: number): boolean => {
    const f = feel();
    // 系统开了「减少动态效果」：更快到位（boost），不改成淡入淡出。
    const fr = f.move * boost();
    const aim = f.aim / boost();
    for (const [sp, to] of [
      [X, goal.x],
      [Y, goal.y],
      [W, goal.w],
      [H, goal.h],
    ] as const)
      sp.step(to, fr, dt, { aim });
    S.step(goal.s, fr, dt, { aim });
    paint();
    const still = X.settled(goal.x, 0.3) && Y.settled(goal.y, 0.3) && W.settled(goal.w, 0.3) && H.settled(goal.h, 0.3) && S.settled(goal.s, 0.002);
    if (still && state === "leave") {
      state = "off";
      bar.dataset.state = "off";
      copyBtn.textContent = "复制";
    }
    return !still;
  };

  /** 不出屏幕左右（窄屏上正文两边只有一点空）。 */
  const clampX = (x: number, w: number) => {
    const bw = p.body.clientWidth;
    const vw = document.documentElement.clientWidth;
    const box = p.body.getBoundingClientRect();
    return Math.min(Math.max(x, 8 - box.left), Math.min(bw, vw - box.left - 8) - w);
  };

  /** 去 (x, y)、长成 w × h；第一次出现（此刻看不见）时直接就位，从 origin 长出来。 */
  const go = (x: number, y: number, w: number, hh: number) => {
    x = clampX(x, w);
    Object.assign(goal, { x, y, w, h: hh, s: 1 });
    if (S.x < 0.02) {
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
    const head = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const under = line.y + line.h + COMMENT.below;
    return box.top + under + hh > innerHeight - 8 && box.top + line.y - COMMENT.below - hh > head ? line.y - COMMENT.below - hh : under;
  };

  const sizes = () => {
    const row = inner.firstElementChild as HTMLElement;
    return { chip: talkBtn.offsetLeft + talkBtn.offsetWidth + 4, menu: row.offsetWidth, h: inner.offsetHeight };
  };

  /** 出错的话：在小条现在的宽里折行（只露出两个按钮时也不被裁掉一半），小条长高。 */
  const showErr = (msg: string) => {
    err.style.maxWidth = `${Math.max(goal.w - 20, 80)}px`;
    err.textContent = msg;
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
    if (state === "compose" && target && composer) {
      // 正在发的那个框：写着的就是正在发的，不记（记过的同一段也删掉）。
      if (p.sending.has(composer)) {
        if (drafts.get(target.key) === composer.value()) drafts.delete(target.key);
      } else putDraft(p, target.key, composer.value());
      if (p.boxes.get(target.key) === composer) p.boxes.delete(target.key);
    }
    state = "leave";
    bar.dataset.state = "leave";
    goal.s = 0;
    clearMark();
    run(tick);
  };

  /** 小条上的喜欢，读者要的那一头：还没和服务对上时有值（见按钮的点击）。 */
  let likeWant: { key: string; on: boolean; ref: QuoteThread } | null = null;
  let likeSyncing = false;
  const likeSync = async () => {
    likeSyncing = true;
    let last = "";
    try {
      while (likeWant) {
        const w = likeWant;
        last = w.key;
        // 这一句先加进数据里：有了线和气泡的位置（不用开帖子）。
        changed(p, { kind: "thread", thread: sentence(p, w.ref) });
        if (p.mine.has(w.key) !== w.on) await setHeart(p, w.key, w.on, w.ref);
        if (likeWant === w) likeWant = null;
      }
      if (target?.key === last && (state === "chip" || state === "menu")) {
        hide();
        getSelection()?.removeAllRanges();
      }
    } catch (e) {
      likeWant = null;
      if (target?.key === last) showErr(e instanceof ApiError ? `没点上：${e.message}。` : "没点上，再点一次。");
    } finally {
      likeSyncing = false;
      paintLike();
    }
  };

  const paintLike = () => {
    const on = !!target && (likeWant?.key === target.key ? likeWant.on : p.mine.has(target.key));
    likeBtn.textContent = on ? "已喜欢" : "喜欢";
    likeBtn.setAttribute("aria-pressed", String(on));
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

  /** 菜单开着时按钮上的字变了（复制 ↔ 已复制）：宽度跟着，不裁掉「搜索」、不空出一截。 */
  const refit = () => {
    if (state !== "menu") return;
    goal.w = sizes().menu;
    goal.x = clampX(goal.x, goal.w);
    run(tick);
  };

  /** 上一回复制的反馈不留到这一回：换了选区、收起时，计时作废，字回到「复制」。 */
  const resetCopy = () => {
    clearTimeout(copyTimer);
    if (copyBtn.textContent === "复制") return;
    copyBtn.textContent = "复制";
    refit();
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
    // 右键菜单开着、选的还是那几句：菜单不退回小条（键盘选完马上右键，「停一会儿算选好了」晚到一步）。
    if (state === "menu" && target?.key === t.key) return;
    if (state === "leave" || target?.key !== t.key) resetCopy();
    turn();
    target = t;
    err.textContent = "";
    bar.dataset.state = "chip";
    paintLike();
    // 读者可能要评论了：编辑器的代码先拿过来，点「评论」时不用等。
    preloadEditor();
    const z = sizes();
    if (S.x < 0.02) origin = { x: hand.x, y: hand.y + hand.h };
    state = "chip";
    go(hand.x - z.chip / 2, below(hand, z.h), z.chip, z.h);
  };

  const showMenu = (x: number, y: number) => {
    clearTimeout(settle);
    const sel = getSelection();
    const t = targetOf(sel);
    if (!t) return false;
    if (state === "leave" || target?.key !== t.key) resetCopy();
    turn();
    target = t;
    err.textContent = "";
    bar.dataset.state = "menu";
    paintLike();
    const z = sizes();
    if (S.x < 0.02) origin = { x, y };
    state = "menu";
    go(x + 2, below({ y: y - 4, h: 4 }, z.h), z.menu, z.h);
    return true;
  };

  /** focus：光标放进去（刷新、登录回来时读者已经去了别处就不放）。 */
  const openCompose = (text?: string, focus = true) => {
    if (!target) return;
    const t = target;
    markTarget();
    const k = makeComposer({
      placeholder: "对这一句说点什么",
      keep: (body) => saveKept({ post: p.post, where: "quote", ref: t.ref, text: body }),
      open: true,
      // 上次没发出去就关掉的（这里或浮层里写的）：从草稿里取走，框拿着它，关掉时再记。
      text: text ?? takeDraft(p, t.key) ?? "",
      onResize: () => {
        if (state === "compose") {
          goal.h = writeBox.offsetHeight;
          run(tick);
        }
      },
      onSend: async (body, html, send) => {
        marks.expect(t.key);
        p.sending.add(k);
        try {
          await post(p, t.ref, body, undefined, html);
        } catch (e) {
          marks.cancel(t.key);
          // 发的途中小条已经关了：没发出去的字和为什么记下来，再点「评论」时放回去、说清楚。
          if (!(composer === k && state === "compose")) keepFailed(p, t.key, body, e);
          throw e;
        } finally {
          p.sending.delete(k);
        }
        if (composer === k && state === "compose") {
          // 发送按钮离开小条、变成这一句的气泡飞过去；小条在原地收掉。
          marks.land(t.key, send);
          composer = null;
          hide();
          getSelection()?.removeAllRanges();
        } else {
          // 发的途中小条已经关了（或者换去写别的句子了）：按钮不在页面上，气泡照常出来；读者现在开着的不动。
          marks.cancel(t.key);
        }
      },
    });
    composer = k;
    p.boxes.set(t.key, k);
    // 上次在这一句发的途中关掉了、没发出去：框里说为什么（字已经从草稿放回来了）。
    const failed = p.failed.get(t.key);
    if (failed) {
      p.failed.delete(t.key);
      k.note(failed);
    }
    writeBox.replaceChildren(k.el);
    const lines = rangeOf(p.map, t.start, t.end).getClientRects();
    const box = p.body.getBoundingClientRect();
    const last = lines[lines.length - 1];
    const w = Math.min(360, p.body.clientWidth);
    writeBox.style.width = `${w}px`;
    state = "compose";
    bar.dataset.state = "compose";
    const hh = writeBox.offsetHeight;
    const line = last ? { y: last.top - box.top, h: last.height } : { y: goal.y, h: 0 };
    if (S.x < 0.02 && last) origin = { x: last.right - box.left, y: line.y + line.h };
    go(last ? last.right - box.left - w / 2 : goal.x, below(line, hh), w, hh);
    if (focus) k.focus();
  };

  // ---- 按钮 ----

  bar.addEventListener("mousedown", (e) => {
    // 点小条上的按钮不要把选区点没了；写评论的地方（编辑器、链接和公式的输入框）照常放光标、选字。
    if (!(e.target instanceof Element && e.target.closest(".cm-editor, .cm-field"))) e.preventDefault();
  });

  /**
   * 喜欢：和别处的心一样（list.ts 的 heartButton），点一下读者要的那一头翻过来、同一帧照它画，后面一个同步过程把服务
   * 对到读者最后要的那一头。等网络时反悔再点就是不要了，不被吞掉（第 4 条）；这期间又去喜欢了别的句子，接着对那一句。
   * 全对上了、小条还是这一句的才收起；没点上在小条里说。
   */
  likeBtn.addEventListener("click", () => {
    if (!target) return;
    const t = target;
    err.textContent = "";
    const now = likeWant?.key === t.key ? likeWant.on : p.mine.has(t.key);
    likeWant = { key: t.key, on: !now, ref: t.ref };
    paintLike();
    if (!likeSyncing) void likeSync();
  });

  talkBtn.addEventListener("click", () => openCompose());

  copyBtn.addEventListener("click", async () => {
    if (!target) return;
    const copied = target;
    try {
      await navigator.clipboard.writeText(copied.picked);
      copyBtn.textContent = "已复制";
      refit();
      // 「已复制」停一会儿再收起，只收起复制的那一回（换了选区时 resetCopy 已经把这个计时作废了，判断留着当保险）。
      clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        if (target === copied && (state === "chip" || state === "menu")) hide();
      }, 600);
    } catch {
      showErr("复制不了，按 Ctrl C 吧。");
    }
  });

  findBtn.addEventListener("click", () => {
    if (!target) return;
    open(`https://www.bing.com/search?q=${encodeURIComponent(target.picked.slice(0, 200))}`, "_blank", "noopener");
    hide();
  });

  // ---- 选区 ----

  let pointerDown = false;
  let lastPointer = "mouse";
  const on = { signal: p.signal };

  document.addEventListener(
    "pointerdown",
    (e) => {
      lastPointer = e.pointerType;
      if (e.target instanceof Node && bar.contains(e.target)) return;
      pointerDown = e.button === 0;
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
      setTimeout(showChip, 0);
    },
    on,
  );
  document.addEventListener(
    "selectionchange",
    () => {
      if (state === "compose") return;
      const sel = getSelection();
      if (!sel || sel.isCollapsed) {
        if (state === "chip" || state === "menu") hide();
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
      const inside = [...sel.getRangeAt(0).getClientRects()].some((r) => e.clientX >= r.left - 2 && e.clientX <= r.right + 2 && e.clientY >= r.top - 2 && e.clientY <= r.bottom + 2);
      if (!inside) return;
      const box = p.body.getBoundingClientRect();
      if (showMenu(e.clientX - box.left, e.clientY - box.top)) e.preventDefault();
    },
    on,
  );
  bar.addEventListener("contextmenu", (e) => {
    if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
  });

  const off = (c: { kind: string }) => {
    if (c.kind === "heart" || c.kind === "load") paintLike();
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
    },
  };
}
