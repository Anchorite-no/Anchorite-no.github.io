// 写评论的那一块。小条里、浮层里、文末、回复都用它。
//
// 收着：一条安静的输入条（一行高的淡底，里面是淡的占位字）。点一下就地展开：框的高度是一根弹簧，往下长到能写好几行；
// 下面那一行（左边工具栏、右边「发送」）被框的下沿卷出来，工具一个接一个淡出来——按框展开到了几成算，不按时间：
// 半路点到别处，从此刻缩回去，工具跟着一个接一个退回去（第 2、4 条）。空着、焦点离开了：同一条路收回一行；
// 写了字不收（字不丢）。
//
// 编辑器是所见即所得的 Markdown（editor.ts，像 Typora）：打 **加粗** 就是加粗，$x^2$ 就是公式。第一次展开时才加载。
// 工具栏：加粗、斜体、行内代码、链接、引用、无序列表、有序列表、代码块、公式。链接和公式要一段字：工具栏那一行就地
// 换成一个输入框，回车用上，Esc 回去。
//
// 「发送」永远写「发送」：没登录时点它先弹登录（小窗口），登好了接着发。空着点它：按钮轻摇一下、焦点回到输入框，
// 不写字（第 8 条：不加说明的小字；第 6 条：不能用的东西也回应）。发送按钮长得和句尾的气泡一样：在小条里发出去，
// 这个按钮本身就变成那一句的气泡飞过去（bar.ts、marks.ts）。
// 没发出去：框里一行人话说为什么，「发送」还在原地，再点就是重试，写的字都在（第 7 条）。

import { boost, feel, RAISE } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { pressable, shake } from "../../motion/press.ts";
import { nudge, Raise } from "../../motion/raise.ts";
import { Spring } from "../../motion/spring.ts";
import { ApiError } from "./api.ts";
import { makeCaret, stubCaret } from "./caret.ts";
import { bubble, h, toolIcon } from "./dom.ts";
import { grow, isGrowing, type Lift } from "./grow.ts";
import type { MdEditor, Tool } from "./editor.ts";

export interface Composer {
  el: HTMLElement;
  send: HTMLButtonElement;
  /** 展开、把光标放进去。 */
  focus(): void;
  clear(): void;
  /** 现在写着的（Markdown）：没发出去就关掉时记着。 */
  value(): string;
  /** 框里那一行说一句（比如字是从哪儿搬过来的）；读者改了字就收。 */
  note(msg: string): void;
  /** 在写着的字后面接一段（空一行）：这一句早先发的途中关掉、没发出去的那段，回到读者眼前这个框里。 */
  append(md: string): void;
}

export interface ComposeOptions {
  placeholder: string;
  /** 发出去：成功 resolve；失败 reject（ApiError 的 message 是给读者看的话）。cancel 不算错，回到原样。 */
  onSend(markdown: string, html: string, send: HTMLButtonElement): Promise<void>;
  /** 框变高变矮了（外面的小条要跟着）。 */
  onResize?(): void;
  /** 一开始就有的字（Markdown）。 */
  text?: string;
  /** 一开始就展开（小条里点了「评论」、点了「回复」）；这种由外面收，焦点离开时自己不收。 */
  open?: boolean;
  /**
   * 编辑器没加载出来、读者点了「刷新」：刷新之前把写着的字（Markdown）交给外面记下来。外面知道这是哪一块，
   * 刷新回来重新打开它、字放回去（page.ts 的 saveKept）。
   */
  keep(text: string): void;
  /**
   * 框变高、长出屏幕时视角往上抬，要留在屏幕里的那一块（src/motion/raise.ts、grow.ts 的 Lift）：默认是框自己；
   * 回复框是「回复」那一行（看得见在回谁）。stick：读到底时贴着底往上长（文末的框）。
   */
  lift?: Lift;
}

/**
 * 能打纯文字的那一段里写着什么：自己按 DOM 读，div、p 起新的一行，br 是换行（Chrome 插多行字时会把行包成 div）。
 * 不用 innerText：浮层、小条刚打开那一刻是 visibility: hidden，innerText 会跳过看不见的字，读出来是空的。
 */
const NL = String.fromCharCode(10);
function plainText(root: Node): string {
  let out = "";
  const walk = (n: Node) => {
    for (const c of n.childNodes) {
      if (c.nodeType === Node.TEXT_NODE) out += (c as Text).data;
      else if (c instanceof HTMLBRElement) out += NL;
      else if (c instanceof HTMLElement) {
        if ((c.tagName === "DIV" || c.tagName === "P") && out && !out.endsWith(NL)) out += NL;
        walk(c);
      }
    }
  };
  walk(root);
  return out;
}

/** 网站连得上吗：编辑器没加载出来以后，分清是断网了还是网站更新过、旧的代码没了。 */
async function reachable(): Promise<boolean> {
  try {
    await fetch(location.href, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(4000) });
    return true;
  } catch {
    return false;
  }
}

const TOOLS: [Tool, string][] = [
  ["bold", "加粗"],
  ["italic", "斜体"],
  ["code", "行内代码"],
  ["link", "链接"],
  ["quote", "引用"],
  ["bullet", "无序列表"],
  ["ordered", "有序列表"],
  ["codeBlock", "代码块"],
  ["math", "公式"],
];

/** 编辑器的代码只加载一次，大家共用。 */
let loading: Promise<typeof import("./editor.ts")> | null = null;
/** 加载失败（断网、部署后旧的分包没了）就忘掉这次，下次再点重新拿。 */
const loadEditor = () =>
  (loading ??= import("./editor.ts").catch((e) => {
    loading = null;
    throw e;
  }));

/**
 * 读者可能要写了（选了字出小条、手靠近了框、评论区快到屏幕里了）：先把编辑器的代码拿过来，展开时不用等。
 * 拿和跑这一大包（Tiptap、ProseMirror、KaTeX）要占主线程好几帧：放到浏览器空下来的时候，正在滚就等滚停了再拿，
 * 不拖慢首屏和滚动（第 12 条）。真要写的时候（点开框）不等，直接拿。
 */
let still = 0;

/** 有一根手指或者鼠标键还按着；等松手的事。 */
let pressing = false;
let waiting: (() => void)[] = [];
/** 松手了：等着的都做掉。有的按法等不到 pointerup（按在滚动条上、按着切走窗口），鼠标不带键地动了、窗口失焦也算松手，不一直卡着。 */
const released = () => {
  pressing = false;
  const w = waiting;
  waiting = [];
  for (const fn of w) fn();
};
const opts = { capture: true, passive: true };
addEventListener("pointerdown", () => (pressing = true), opts);
addEventListener("pointerup", released, opts);
addEventListener("pointercancel", released, opts);
addEventListener("pointermove", (e) => pressing && !e.buttons && released(), opts);
addEventListener("blur", released);

/** 按着的时候等松手（点完）再做 `fn`，没按着就当场做。 */
function afterPress(fn: () => void): void {
  if (!pressing) return fn();
  waiting.push(fn);
}

let lastScroll = 0;
addEventListener("scroll", () => (lastScroll = Date.now()), { passive: true, capture: true });
export function preloadEditor(): void {
  if (loading || still) return;
  const idle = (f: () => void) => ("requestIdleCallback" in window ? requestIdleCallback(f, { timeout: 2000 }) : setTimeout(f, 300));
  const kick = () => {
    const quiet = Date.now() - lastScroll;
    if (quiet < 250) {
      still = window.setTimeout(kick, 250 - quiet);
      return;
    }
    still = 0;
    idle(() => void loadEditor().catch(() => {}));
  };
  still = window.setTimeout(kick, 0);
}

export function makeComposer(o: ComposeOptions): Composer {
  // 编辑器加载好之前的替身：那一段本身就能打字（纯文字），已经有的字（草稿）照样显示；加载好以后这些字交给编辑器，
  // 按 Markdown 解析。第一次展开、网慢的时候打的字不丢。能打字的是段落本身（不是外面的框）：删光了段落还在，
  // 占位字照样出来。
  const initial = o.text ?? "";
  const draft = h("p", { contenteditable: "plaintext-only", role: "textbox", "aria-label": o.placeholder, "aria-multiline": "true", "data-placeholder": o.placeholder }, [initial]);
  const stub = h("div", { class: "cm-md cm-editor cm-stub" }, [draft]);
  const stubText = () => plainText(draft).replaceAll(String.fromCharCode(160), " ");
  const paintStub = () => draft.classList.toggle("is-editor-empty", !stubText().trim());
  paintStub();
  const edit = h("div", { class: "cm-edit" }, [stub]);
  const err = h("p", { class: "cm-error", role: "status", "aria-live": "polite" });
  err.hidden = true;

  const tools = TOOLS.map(([name, label]) => {
    const b = h("button", { type: "button", class: "cm-tool", "data-press": true, "aria-label": label, title: label, "aria-pressed": "false", "data-tool": name }, [toolIcon(name)]);
    pressable(b);
    return b;
  });
  const field = h("input", { class: "cm-field", type: "text", "aria-label": "" });
  const fieldRow = h("div", { class: "cm-field-row" }, [field]);
  const toolRow = h("div", { class: "cm-tools", role: "toolbar", "aria-label": "格式" }, tools);
  const send = h("button", { type: "button", class: "cm-send", "data-press": true, "aria-disabled": "true" }, [bubble(), h("span", { class: "cm-send-label" }, ["发送"])]);
  const foot = h("div", { class: "cm-foot" }, [h("div", { class: "cm-foot-left" }, [toolRow, fieldRow]), send]);
  const box = h("div", { class: "cm-box" }, [edit, err, foot]);
  // 自己画的光标（caret.ts）：系统光标比字高出一截。编辑器加载好以前按替身量，之后按编辑器量。
  const stubAt = stubCaret(draft);
  const cursor = makeCaret(box, (lean) => (ed ? ed.caret(lean) : stubAt()));
  const el = h("div", { class: "cm-compose" }, [box]);
  /** 出错的那一行长出来、收回去：和框一样跟（一程一个比例），框（回复框是「回复」那一行）留在屏幕里。 */
  const lift: Lift = { keep: o.lift?.keep ?? box, stick: o.lift?.stick };

  let ed: MdEditor | null = null;
  let open = false;
  let busy = false;
  /** 框的高度：开收时是弹簧，开好以后跟着内容（打字时直接长，不等弹簧）。 */
  const H = new Spring(0);
  let animating = false;
  let closedH = 0;
  /** 上一次量到的框高（开收以外一下子变高变矮时，看变了多少）、出错那一行的高。 */
  let restH = NaN;
  let errH = 0;

  const isEmpty = () => (ed ? ed.empty() : !stubText().trim());

  /**
   * 框里那一行说为什么的话：出来时从 0 高长出来、去掉时收回去（框跟着它长、缩，不一下跳一行）；收到一半又要说，
   * 从此刻掉头长回来。只在内容真的变了时才去掉（光标挪一下不算，话还没读完）。
   */
  let errShown = false;
  /** 说的是哪一种：编辑器没加载出来（重新加载好了就收），还是没发出去（改了字才收）。 */
  let errKind: "load" | "send" | "note" | null = null;
  /** 外面要框里说的一句（字是从哪儿搬过来的）：加载失败的话盖过它时记着，加载好了放回来；读者改了字就不要了。 */
  let note = "";
  /** action：补救的入口，放在这句话后面（第 7 条：补救的入口就在旁边）。 */
  const setErr = (msg: string, kind: "load" | "send" | "note" | null = null, action?: [string, () => void]) => {
    errKind = msg ? kind : null;
    if (msg) {
      err.replaceChildren(msg);
      if (action) {
        const b = h("button", { type: "button", class: "cm-link", "data-press": true }, [action[0]]);
        pressable(b);
        b.addEventListener("click", action[1]);
        err.append(" ", b);
      }
      if (!errShown) {
        errShown = true;
        grow(err, 1, undefined, lift);
      }
    } else if (errShown) {
      errShown = false;
      grow(
        err,
        0,
        () => {
          if (!errShown) err.textContent = "";
        },
        lift,
      );
    }
  };
  const paintSend = () => {
    send.setAttribute("aria-disabled", String(isEmpty()));
    send.toggleAttribute("aria-busy", busy);
  };
  const paintTools = () => {
    for (const b of tools) b.setAttribute("aria-pressed", String(!!ed && ed.active(b.dataset.tool as Tool)));
  };

  /**
   * 工具栏这一行展开到几成：按框开到了几成，一个接一个出来。位移写在 transform 上：translate 留给空着点发送时的
   * 轻摇（press.ts），两个不互相盖掉。透明度每帧由这里写，CSS 不另加过渡（不然「发送」会被抹慢半拍）。
   */
  const paintProgress = (k: number) => {
    const n = tools.length + 1;
    [...tools, send].forEach((b, i) => {
      const t = Math.min(Math.max((k - 0.35 - (i / n) * 0.4) / 0.25, 0), 1);
      b.style.opacity = t.toFixed(3);
      b.style.transform = `translateY(${((1 - t) * 4).toFixed(2)}px)`;
    });
  };

  const openHeight = () => {
    const prev = box.style.height;
    box.style.height = "auto";
    const hh = box.getBoundingClientRect().height;
    box.style.height = prev;
    return hh;
  };

  const tick = (dt: number): boolean => {
    const f = feel();
    const to = open ? openHeight() : closedH;
    H.step(to, f.move * boost(), dt, { aim: f.aim / boost() });
    const span = Math.max(openHeight() - closedH, 1);
    paintProgress(open ? (H.x - closedH) / span : (H.x - closedH) / span);
    if (H.settled(to, 0.3)) {
      animating = false;
      H.hold(to);
      if (open) box.style.removeProperty("height");
      else {
        box.style.height = `${closedH}px`;
        el.removeAttribute("data-open");
        delete el.dataset.closing;
      }
      paintProgress(open ? 1 : 0);
      // 框高和出错那一行的高同一时刻成对记下：框的 ResizeObserver 拿两者的差算打字多出来的那一份。
      restH = box.getBoundingClientRect().height;
      errH = err.hidden ? 0 : err.getBoundingClientRect().height;
      raise?.at(restH);
      raise?.done();
      raise = null;
      o.onResize?.();
      return false;
    }
    box.style.height = `${Math.max(H.x, 0).toFixed(2)}px`;
    raise?.at(Math.max(H.x, 0));
    o.onResize?.();
    return true;
  };

  /** 这一程滚动跟不跟、跟几成：长完会超出屏幕的那一截，视角往上抬那么多（src/motion/raise.ts）。 */
  let raise: Raise | null = null;
  const animate = () => {
    if (!animating) {
      // 从此刻的高度起步（开好以后高度是 auto，先量出来）。
      H.hold(box.getBoundingClientRect().height);
      animating = true;
    } else H.release(H.v);
    // 半路掉头、滚动还在跟着：同一程，接着按原来那几成走（原路回去）。从静止起步、或者读者已经接手了，按此刻重新定。
    if (!raise?.following()) {
      raise?.done();
      raise = new Raise(box, Math.max(H.x, 0), open ? openHeight() : closedH, o.lift?.keep, o.lift?.stick);
    } else raise.retarget(open ? openHeight() : closedH);
    run(tick);
  };

  /** 读者正在用输入法拼一个字（拼音还没上屏）。 */
  let composing = false;
  draft.addEventListener("compositionstart", () => (composing = true));
  draft.addEventListener("compositionend", () => (composing = false));

  /**
   * 替身里的字，光标、选区两头各插一个记号（读法和交给编辑器的字一样：plainText，换行包成 div 也读得出）；
   * 编辑器拿它把光标放回同一个字旁边。光标不在替身里是 null。读完把记号拿掉。
   */
  const A = String.fromCharCode(0xe000);
  const B = String.fromCharCode(0xe001);
  const caretIn = (): { marked: string; anchor: string; head: string } | null => {
    const sel = getSelection();
    if (draft !== document.activeElement || !sel?.rangeCount || !sel.anchorNode || !sel.focusNode || !draft.contains(sel.anchorNode)) return null;
    const backward = sel.anchorNode === sel.focusNode ? sel.focusOffset < sel.anchorOffset : !!(sel.anchorNode.compareDocumentPosition(sel.focusNode) & Node.DOCUMENT_POSITION_PRECEDING);
    const r = sel.getRangeAt(0);
    const b = document.createTextNode(B);
    const a = document.createTextNode(A);
    const end = r.cloneRange();
    end.collapse(false);
    end.insertNode(b);
    const start = r.cloneRange();
    start.collapse(true);
    start.insertNode(a);
    const marked = stubText();
    a.remove();
    b.remove();
    draft.normalize();
    return backward ? { marked, anchor: B, head: A } : { marked, anchor: A, head: B };
  };

  const mount = async () => {
    if (ed) return ed;
    const { makeEditor } = await loadEditor();
    // 正在拼一个字：等它上屏再换（换走正在拼的那一段，拼音就丢了）。
    while (composing) await new Promise((r) => draft.addEventListener("compositionend", () => setTimeout(r, 0), { once: true }));
    if (ed) return ed;
    // 替身里的字（草稿、加载时打的）交给编辑器，按 Markdown 解析。
    const text = stubText();
    const caret = caretIn();
    const holder = h("div", {});
    ed = makeEditor(holder, {
      text,
      placeholder: o.placeholder,
      onChange: (content) => {
        paintTools();
        if (content) {
          paintSend();
          note = "";
          if (!busy) setErr("");
        }
        // 打字、挪光标的同一个事务里就画（不等 selectionchange，那要晚一点才来）；放在最后，出错也不耽误上面这些。
        cursor.update();
      },
      onSubmit: () => go(),
      onEditMath: (latex, replace) => ask("math", latex, replace),
    });
    edit.replaceChildren(...holder.childNodes);
    cursor.update();
    paintSend();
    // 读者正在替身里写：光标、选区放回同一处，同一帧接着写（第 1 条：还是那个输入的地方）。
    if (caret) ed.place(caret.marked, caret.anchor, caret.head);
    return ed;
  };

  /**
   * 拿编辑器；没加载出来就在框里说为什么、怎么办（第 7 条）。先探一下网站连不连得上（navigator.onLine 只说连着
   * 局域网）：连不上是断网了，网通了再点一下，系统报网回来了也自己再拿一次；连得上还拿不到，多半是网站刚更新过、
   * 旧的代码没了，只有刷新能好，旁边一个「刷新」，点了先把写的字存起来，刷新回来放回框里。
   * 再拿的那一下（点了、网回来了），同一帧那一行就改成正在重新加载（第 6 条）。
   * 一次点击会从几处同时要编辑器（点框、替身拿到焦点）：同一次加载只拿一次。
   */
  let mounting: Promise<MdEditor | null> | null = null;
  let onlineHooked = false;
  const refresh = () => {
    o.keep(ed ? ed.markdown() : stubText().trim());
    location.reload();
  };
  const tryMount = (): Promise<MdEditor | null> => {
    if (mounting) return mounting;
    if (errKind === "load") setErr("正在重新加载写评论的框。", "load");
    return (mounting = (async () => {
      try {
        const e = await mount();
        // 加载好了：失败的那句收掉；之前有说明（字是从哪儿搬过来的）的，说明回来。
        if (errKind === "load") setErr(note, note ? "note" : null);
        return e;
      } catch {
        if (await reachable()) {
          setErr("写评论的框没加载出来，网站可能刚更新过，刷新一下就好，写的字会留着。", "load", ["刷新", refresh]);
        } else {
          setErr("网好像断了，写评论的框没加载出来；网通了再点一下。", "load");
          if (!onlineHooked) {
            onlineHooked = true;
            addEventListener(
              "online",
              () => {
                onlineHooked = false;
                if (errKind === "load" && el.isConnected) void tryMount();
              },
              { once: true },
            );
          }
        }
        return null;
      } finally {
        mounting = null;
      }
    })());
  };

  const setOpen = (v: boolean) => {
    if (open === v) return;
    open = v;
    if (v) {
      el.setAttribute("data-open", "");
      delete el.dataset.closing;
    } else el.dataset.closing = "";
    animate();
  };

  /**
   * 读者要往里写（点了框、空着点发送、外面要把光标放进来）：展开，光标进去。编辑器还没好就进替身那一段的末尾，
   * 能打字；好了以后 mount 把光标交过去。只在这一下给焦点：加载完了不再回头拉焦点（读者可能已经去了别处）。
   */
  const focus = () => {
    setOpen(true);
    if (ed) {
      if (!edit.contains(document.activeElement)) ed.focus();
      return;
    }
    if (draft !== document.activeElement) {
      draft.focus({ preventScroll: true });
      getSelection()?.selectAllChildren(draft);
      getSelection()?.collapseToEnd();
    }
    void tryMount();
  };

  // 光标已经在替身里了（点进去、Tab 进来）：展开、去拿编辑器，光标不动。
  draft.addEventListener("focus", () => {
    setOpen(true);
    void tryMount();
  });
  draft.addEventListener("input", () => {
    paintStub();
    paintSend();
    note = "";
    if (!busy && (errKind === "send" || errKind === "note")) setErr("");
  });
  // 展开着、编辑器还没好：点框里哪儿都是再去拿一次编辑器（上次没加载出来，「再点一下」说的就是这一下）；
  // 点到段落下面的空白，光标也进去（和编辑器一样，框里哪儿都能点）。点在字上照常放光标。
  stub.addEventListener("pointerdown", (e) => {
    if (!open || ed) return;
    if (e.target === stub) {
      e.preventDefault();
      focus();
    } else void tryMount();
  });
  draft.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void go();
    }
  });
  box.addEventListener("pointerdown", (e) => {
    if (!open && !(e.target instanceof Element && e.target.closest("button"))) {
      e.preventDefault();
      focus();
    }
  });
  // 手靠近、评论区快到屏幕里：先把编辑器的代码拿过来（第一次展开时不用等）。
  el.addEventListener("pointerenter", preloadEditor, { once: true });
  const near = new IntersectionObserver(
    (es) => {
      if (!es.some((x) => x.isIntersecting)) return;
      preloadEditor();
      near.disconnect();
    },
    { rootMargin: "600px 0px" },
  );
  near.observe(el);
  // 框里的东西变高变矮（出错的话长出来、打字多了一行）：外面的小条跟着。开好以后一下子长高的，和展开
  // 同一条规矩：超出屏幕的那一截同一帧往上挤（src/motion/raise.ts 的 nudge）。开收的路上由那一程自己管。
  // 打字（按键、输入、粘贴）之前、或者上一次处理完框长高时，页面滚到了哪：编辑器会自己把光标滚进屏幕，多一行时「变之前
  // 在不在界线外」要把它这一下滚的加回去再判断（nudge 的 shift）；挪多少照旧按此刻。只认刚打过字的（RAISE.typed）。
  let typedY = NaN;
  let typedAt = -Infinity;
  const typed = () => {
    typedY = scrollY;
    typedAt = performance.now();
  };
  for (const t of ["keydown", "beforeinput", "paste"]) box.addEventListener(t, typed, { capture: true, passive: true });
  new ResizeObserver(() => {
    const now = box.getBoundingClientRect().height;
    const e = err.hidden ? 0 : err.getBoundingClientRect().height;
    // 出错的那一行正在长、收：它那一份是一程，由它自己的 Raise 按一开始定好的比例管（grow 的 lift），这里扣掉；
    // 同一帧里别的变化（它收回去的途中打字多了一行）照常同一帧跟上，不跟着一起丢掉（丢一次，后面就再也贴不回底）。
    const d = now - restH - (isGrowing(err) ? e - errH : 0);
    const shift = performance.now() - typedAt < RAISE.typed ? scrollY - typedY : 0;
    if (open && !animating && !Number.isNaN(restH)) nudge(box, d, o.lift?.keep, shift, o.lift?.stick);
    // 基准挪到处理完的此刻：同一次输入后框要是又长一次（公式字体晚到、重排），shift 只算这两次之间编辑器滚的，
    // 不把这里刚滚的那一截也算成编辑器的。
    typedY = scrollY;
    restH = now;
    errH = e;
    o.onResize?.();
    // 框变了（宽度变了重新折行、字体晚到）：光标按此刻重新量。
    cursor.update();
  }).observe(box);

  // 空着、焦点离开了整个框：收回一行（外面管开收的不收）。按下去就失焦的（点框上面的「喜欢」、正文里的链接、
  // 左边的轴、按下去选字）：等松手再收。不然按着的这一下，框一收，它下面（或者原来被挤上去的上面）的东西就从手底下挪走，
  // 松手时点不上、选字被拖出一大片。
  el.addEventListener("focusout", (e) => {
    if (o.open || busy) return;
    if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
    afterPress(() =>
      requestAnimationFrame(() => {
        if (!el.contains(document.activeElement) && isEmpty() && !fieldRow.classList.contains("on")) setOpen(false);
      }),
    );
  });

  // ---- 工具栏 ----

  /** 链接、公式：工具栏那一行换成一个输入框，回车用上，Esc 回去。 */
  let asking: ((text: string) => void) | null = null;
  const ask = (tool: "link" | "math", value: string, done: (text: string) => void) => {
    asking = done;
    field.value = value;
    field.placeholder = tool === "link" ? "https://" : "LaTeX";
    field.setAttribute("aria-label", tool === "link" ? "链接地址" : "公式");
    fieldRow.classList.add("on");
    toolRow.classList.add("off");
    field.focus();
    field.select();
  };
  /** 收回输入框。refocus：按 Esc 时把焦点还给编辑器；点到别处（失焦）时不抢，读者点哪儿就是哪儿（第 10 条）。 */
  const unask = (apply: boolean, refocus: boolean) => {
    const done = asking;
    asking = null;
    fieldRow.classList.remove("on");
    toolRow.classList.remove("off");
    if (apply && done) done(field.value);
    else if (refocus) ed?.focus(false);
  };
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      unask(true, false);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      unask(false, true);
    }
  });
  field.addEventListener("blur", () => {
    if (asking) unask(false, false);
  });

  toolRow.addEventListener("mousedown", (e) => e.preventDefault());
  toolRow.addEventListener("click", async (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".cm-tool") : null;
    if (!b) return;
    const e2 = await tryMount();
    if (!e2) return;
    const tool = b.dataset.tool as Tool;
    if (tool === "link") ask("link", "", (t) => e2.run("link", t));
    else if (tool === "math") ask("math", e2.selected(), (t) => e2.run("math", t));
    else e2.run(tool);
    paintTools();
  });

  // ---- 发送 ----

  const go = async () => {
    if (busy) return;
    // 空着按 Ctrl+Enter：和空着点「发送」一样，按钮轻摇、焦点回去。
    if (isEmpty()) {
      shake(send);
      focus();
      return;
    }
    const e = await tryMount();
    if (!e || e.empty()) return;
    busy = true;
    setErr("");
    paintSend();
    try {
      await o.onSend(e.markdown(), e.html(), send);
    } catch (x) {
      if (!(x instanceof ApiError && x.kind === "cancel")) {
        setErr(x instanceof ApiError ? `没发出去：${x.message}，再点一下发送。` : "没发出去：出了点问题，再点一下发送。", "send");
      }
    } finally {
      busy = false;
      paintSend();
    }
  };
  // 空着点「发送」：press.ts 让它轻摇（aria-disabled），这里把焦点放回输入框。要在 pressable 之前挂上，它会拦下后面的。
  send.addEventListener(
    "click",
    () => {
      if (send.getAttribute("aria-disabled") === "true") focus();
    },
    true,
  );
  pressable(send);
  send.addEventListener("click", () => void go());

  // ---- 一开始 ----

  queueMicrotask(() => {
    closedH = edit.getBoundingClientRect().height || 40;
    if (o.open || initial.trim()) {
      open = true;
      el.setAttribute("data-open", "");
      paintProgress(1);
      void tryMount();
    } else {
      box.style.height = `${closedH}px`;
      H.hold(closedH);
      paintProgress(0);
    }
  });
  paintSend();

  return {
    el,
    send,
    focus,
    clear() {
      if (ed) ed.clear();
      else {
        draft.textContent = "";
        paintStub();
      }
      setErr("");
      paintSend();
    },
    value: () => (ed ? ed.markdown() : stubText().trim()),
    append(md) {
      if (ed) ed.append(md);
      else {
        // 只在末尾加一个文字节点：原来的字和光标都不动。
        draft.append(stubText().trim() ? NL + NL + md : md);
        paintStub();
      }
      paintSend();
    },
    note: (msg) => {
      note = msg;
      setErr(msg, "note");
    },
  };
}
