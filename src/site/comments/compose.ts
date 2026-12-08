// 写评论的那一块。小条里、浮层里、文末、回复都用它。
//
// 收着：一条安静的输入条（一行高的淡底，里面是淡的占位字）。点一下就地展开：框的高度是一根弹簧，往下长到能写好几行；
// 下面那一行（左边工具栏、右边「发送」）被框的下沿卷出来，工具一个接一个淡出来——按框展开到了几成算，不按时间：
// 半路点到别处，从此刻缩回去，工具跟着一个接一个退回去（因果看得见、随时可打断）。空着、焦点离开了：同一条路收回一行；
// 写了字不收（字不丢）。
//
// 编辑器是所见即所得的 Markdown（editor.ts，像 Typora）：打 **加粗** 就是加粗，$x^2$ 就是公式。第一次展开时才加载。
// 工具栏：加粗、斜体、行内代码、链接、引用、无序列表、有序列表、代码块、公式。链接和公式要一段字：输入框从被点的
// 那个按钮长出来，左右边沿走到整行，按钮的图标留在最左边当前缀；别的工具在边沿走到它们之前淡掉。回车用上，Esc、
// 点到别处原路缩回那个按钮（同一个东西不换人、因果看得见、来去同路）。
//
// 右边的按钮：没登录时是「登录」，点它只登录、不发；登好了同一个按钮原地变回「发送」（见 compose-account.ts）。空着点「发送」：
// 按钮轻摇一下、焦点回到输入框，不写字（克制，不加说明的小字；不能用的东西也回应）。
// 没发出去：框里一行人话说为什么，「发送」还在原地，再点就是重试，写的字都在（失败在原地说清楚）。

import { COMPOSE, moveAim, moveFreq, RAISE } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { pressable, shake } from "../../motion/press.ts";
import { nudge, Raise } from "../raise.ts";
import { Spring } from "../../motion/spring.ts";
import { makeCaret, stubCaret, type CaretRect } from "./caret.ts";
import { makeAccount, type Auth } from "./compose-account.ts";
import { makeAskers } from "./compose-asker.ts";
import { makeNote } from "./compose-note.ts";
import { makeStub, NL } from "./compose-stub.ts";
import { bubble, githubIcon, h, toolIcon } from "./dom.ts";
import { afterPress, loadEditor, preloadEditor, reachable } from "./editor-load.ts";
import { isGrowing, type Lift } from "./grow.ts";
import type { MdEditor, Tool } from "./editor.ts";
import { LOAD_WORDS } from "./note-words.ts";

export interface Composer {
  el: HTMLElement;
  /** 展开、把光标放进去。 */
  focus(): void;
  clear(): void;
  /** 现在写着的（Markdown）：没发出去就关掉时记着。 */
  value(): string;
  /**
   * 框里那一行说一句（比如字是从哪儿搬过来的）；读者改了字就收。login：说的是登录的事（整页去登录、没登上），
   * 登好了（这里、别处）也收，那时「再点一下登录」已经不对了。
   */
  note(msg: string, login?: boolean): void;
  /**
   * 说没发出去、为什么（e：出的错；读者自己取消的不说）。earlier：是早先在这一句发的、发的途中框关了，现在才说
   * （「刚才没发出去」）。登录过期的那种按此刻说：还没登录，说点「登录」，登好了就收；已经又登上了，只说没发出去。
   */
  failed(e: unknown, earlier?: boolean): void;
  /** 在写着的字后面接一段（空一行）：这一句早先发的途中关掉、没发出去的那段，回到读者眼前这个框里。 */
  append(md: string): void;
  /**
   * 收掉：框拿掉以后不会再用了才调（浮层缩回标记、小条收起或换了一个框、文末那一块重画、离开这一篇）。断开观察器，
   * 拆掉自己画的光标、登录状态的监听、编辑器。正在发、正在登录、编辑器还在加载的，等手上的事做完再拆编辑器。
   * 收回去还会再展开的框（回复框点「回复」收起）是同一个框，不收。
   */
  dispose(): void;
}

/** 没登录时的占位字。 */
const LOGIN_HINT = "登录 GitHub 后发表评论";

export interface ComposeOptions {
  placeholder: string;
  /** 要登录才能发（见 Auth）。 */
  auth: Auth;
  /**
   * 登录以后「发送」左边放不放自己的头像（和从它长出来的「退出登录」），默认放。小条、浮层里的框窄（最宽 420）：
   * 头像那 36 会把最后一个工具挤出去（量过：工具要 286，放了头像只剩 257），不放；那里登没登录看按钮是「登录」还是
   * 「发送」，退出在文末的框上。
   */
  account?: boolean;
  /** 发出去：成功 resolve；失败 reject（ApiError 的 message 是给读者看的话）。cancel 不算错，回到原样。 */
  onSend(markdown: string, html: string): Promise<void>;
  /** 一开始就有的字（Markdown）。 */
  text?: string;
  /** 一开始就展开（小条里点了「评论」、点了「回复」）；这种由外面收，焦点离开时自己不收。 */
  open?: boolean;
  /**
   * 编辑器没加载出来、读者点了「刷新」：刷新之前把写着的字（Markdown）交给外面记下来。外面知道这是哪一块，
   * 刷新回来重新打开它、字放回去（drafts.ts 的 saveKept）。
   */
  keep(text: string): void;
  /**
   * 框变高、长出屏幕时视角往上抬，要留在屏幕里的那一块（src/site/raise.ts、grow.ts 的 Lift）：默认是框自己；
   * 回复框是「回复」那一行（看得见在回谁）。stick：读到底时贴着底往上长（文末的框）。
   */
  lift?: Lift;
}

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

/** 框离屏幕还有这么远（上下）就先去拿编辑器的代码。 */
const NEAR = "600px 0px";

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

export function makeComposer(o: ComposeOptions): Composer {
  // 编辑器加载好之前的替身（compose-stub.ts）。
  const initial = o.text ?? "";
  const needsLogin = () => !o.auth.me();
  const hint = () => (needsLogin() ? LOGIN_HINT : o.placeholder);
  const st = makeStub(initial, o.placeholder, hint());
  const { draft, stub, text: stubText, paint: paintStub } = st;
  const edit = h("div", { class: "cm-edit" }, [stub]);
  const err = h("p", { class: "cm-error", role: "status", "aria-live": "polite" });
  err.hidden = true;

  const tools = TOOLS.map(([name, label]) => {
    const b = h("button", { type: "button", class: "cm-tool", "data-press": true, "aria-label": label, title: label, "aria-pressed": "false", "data-tool": name }, [toolIcon(name)]);
    pressable(b);
    return b;
  });
  // 链接、公式的输入框放在这一层里（compose-asker.ts，一个工具一个）。
  const fieldRow = h("div", { class: "cm-field-row" });
  const toolRow = h("div", { class: "cm-tools", role: "toolbar", "aria-label": "格式" }, tools);
  const sendIcon = bubble();
  const loginIcon = githubIcon();
  const sendLabel = h("span", { class: "cm-send-label" }, ["发送"]);
  const send = h("button", { type: "button", class: "cm-send", "data-press": true, "aria-disabled": "true" }, [sendIcon, sendLabel]);
  // 登录以后「发送」左边是自己的头像：点它，「退出登录」从头像左边长出来（头像不挪，第二下点到的还是头像，是收回）；
  // 点「退出登录」才退出。外面那一层的宽由弹簧画（没登录是 0），没露出来的不能 Tab 到（inert）。
  const meImg = h("img", { class: "cm-me-avatar", alt: "", width: 22, height: 22, decoding: "async" });
  const meBtn = h("button", { type: "button", class: "cm-me", "data-press": true, "aria-expanded": "false" }, [meImg]);
  const outBtn = h("button", { type: "button", class: "cm-out", "data-press": true }, ["退出登录"]);
  const meWrap = h("div", { class: "cm-me-wrap" }, [outBtn, meBtn]);
  meWrap.inert = true;
  outBtn.inert = true;
  const account = o.account !== false;
  const acts = h("div", { class: "cm-acts" }, account ? [meWrap, send] : [send]);
  const foot = h("div", { class: "cm-foot" }, [h("div", { class: "cm-foot-left" }, [toolRow, fieldRow]), acts]);
  const box = h("div", { class: "cm-box" }, [edit, err, foot]);
  // 自己画的光标（caret.ts）：系统光标比字高出一截。编辑器加载好以前按替身量，之后按编辑器量。
  const stubAt = stubCaret(draft);
  // 链接、公式的小输入框里也是这根光标：焦点在哪个输入框就按它量。
  const fieldAt = new Map<Element, () => CaretRect | null>();
  const cursor = makeCaret(box, (lean) => {
    const f = document.activeElement && fieldAt.get(document.activeElement);
    if (f) return f();
    return ed ? ed.caret(lean) : stubAt();
  });
  const el = h("div", { class: "cm-compose" }, [box]);
  /** 出错的那一行长出来、收回去：和框一样跟（一程一个比例），框（回复框是「回复」那一行）留在屏幕里。 */
  const lift: Lift = { keep: o.lift?.keep ?? box, stick: o.lift?.stick };

  let ed: MdEditor | null = null;
  let open = false;
  /** 发送中、登录中（登录那一块也读写它们，compose-account.ts）。 */
  const flags = { busy: false, signing: false };
  /** 框的高度：开收时是弹簧，开好以后跟着内容（打字时直接长，不等弹簧）。 */
  const H = new Spring(0);
  let animating = false;
  let closedH = 0;
  /** 上一次量到的框高（开收以外一下子变高变矮时，看变了多少）、出错那一行的高。 */
  let restH = NaN;
  let errH = 0;

  const isEmpty = () => (ed ? ed.empty() : !stubText().trim());
  /** 写着的字（Markdown）。 */
  const value = () => (ed ? ed.markdown() : stubText().trim());
  /** 收掉了（Composer.dispose）。 */
  let gone = false;
  /** 收掉了、手上没事了（不在发、不在登录、编辑器不在加载）：拆掉编辑器。 */
  const finish = () => {
    if (gone && !flags.busy && !mounting) ed?.destroy();
  };

  /** 框里那一行说为什么的话（compose-note.ts）。 */
  const said = makeNote(err, lift);
  const paintSend = () => {
    // 没登录：按钮是「登录」，空着也能点。
    send.setAttribute("aria-disabled", String(!needsLogin() && isEmpty()));
    send.toggleAttribute("aria-busy", flags.busy);
  };
  const paintTools = () => {
    for (const b of tools) b.setAttribute("aria-pressed", String(!!ed && ed.active(b.dataset.tool as Tool)));
  };

  /**
   * 工具栏这一行展开到几成：按框开到了几成，一个接一个出来。位移写在 transform 上：translate 留给空着点发送时的
   * 轻摇（press.ts），两个不互相盖掉。透明度每帧由这里写，CSS 不另加过渡（不然「发送」会被抹慢半拍）。
   * 链接、公式的输入框开着、或者还在收回去的路上：工具的透明度再乘上它让出来的那一份（Asker.fade）；输入框本身是
   * 那个按钮长出来的，跟着那个按钮一起出来、退回去。
   */
  let rowK = 0;
  const rise = (i: number) => clamp01((rowK - COMPOSE.from - (i / (tools.length + 1)) * COMPOSE.spread) / COMPOSE.each);
  const paintRow = () => {
    const live = askers.list.filter((a) => a.live());
    [...tools, send].forEach((b, i) => {
      const t = rise(i);
      let o = t;
      for (const a of live) o *= a.fade(i);
      b.style.opacity = o.toFixed(3);
      b.style.transform = `translateY(${((1 - t) * COMPOSE.drop).toFixed(2)}px)`;
    });
    // 头像跟着「发送」一起出来、退回去。
    meWrap.style.opacity = send.style.opacity;
    meWrap.style.transform = send.style.transform;
    // 收回去的路上的输入框就是它那个按钮：另一个开着的输入框的边沿扫过来时，和按钮一样淡掉（不浮在开着的那个上面、
    // 缩回按钮时一帧消失）。开着的那个不跟着别人淡。
    for (const a of live) {
      let o = rise(a.index);
      if (!a.on()) for (const b of live) if (b !== a) o *= b.fade(a.index);
      a.follow(o);
    }
  };
  const paintProgress = (k: number) => {
    rowK = k;
    paintRow();
  };

  const openHeight = () => {
    const prev = box.style.height;
    box.style.height = "auto";
    const hh = box.getBoundingClientRect().height;
    box.style.height = prev;
    return hh;
  };

  const tick = (dt: number): boolean => {
    const to = open ? openHeight() : closedH;
    H.step(to, moveFreq(), dt, moveAim());
    const span = Math.max(openHeight() - closedH, 1);
    paintProgress((H.x - closedH) / span);
    if (H.settled(to, 0.3)) {
      animating = false;
      H.hold(to);
      if (open) box.style.removeProperty("height");
      else {
        box.style.height = `${closedH}px`;
        el.removeAttribute("data-open");
      }
      paintProgress(open ? 1 : 0);
      // 框高和出错那一行的高同一时刻成对记下：框的 ResizeObserver 拿两者的差算打字多出来的那一份。
      restH = box.getBoundingClientRect().height;
      errH = err.hidden ? 0 : err.getBoundingClientRect().height;
      raise?.at(restH);
      raise?.done();
      raise = null;
      return false;
    }
    box.style.height = `${Math.max(H.x, 0).toFixed(2)}px`;
    raise?.at(Math.max(H.x, 0));
    return true;
  };

  /** 这一程滚动跟不跟、跟几成：长完会超出屏幕的那一截，视角往上抬那么多（src/site/raise.ts）。 */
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

  const mount = async () => {
    if (ed) return ed;
    const { makeEditor } = await loadEditor();
    // 正在拼一个字：等它上屏再换（换走正在拼的那一段，拼音就丢了）。
    while (st.composing()) await st.composed();
    if (ed) return ed;
    // 替身里的字（草稿、加载时打的）交给编辑器，按 Markdown 解析。
    const text = stubText();
    const caret = st.caretIn();
    const holder = h("div", {});
    ed = makeEditor(holder, {
      text,
      placeholder: hint,
      label: o.placeholder,
      onChange: (content) => {
        paintTools();
        if (content) {
          paintSend();
          said.edited(!flags.busy || flags.signing);
        }
        // 打字、挪光标的同一个事务里就画（不等 selectionchange，那要晚一点才来）；放在最后，出错也不耽误上面这些。
        cursor.update();
      },
      onSubmit: () => go(),
      onEditMath: (latex, replace) => askers.ask("math", latex, replace),
    });
    edit.replaceChildren(...holder.childNodes);
    cursor.update();
    paintSend();
    // 读者正在替身里写：光标、选区放回同一处，同一帧接着写（同一个东西不换人：还是那个输入的地方）。
    if (caret) ed.place(caret.marked, caret.anchor, caret.head);
    return ed;
  };

  /**
   * 拿编辑器；没加载出来就在框里说为什么、怎么办（失败在原地说清楚）。先探一下网站连不连得上（navigator.onLine 只说连着
   * 局域网）：连不上是断网了，网通了再点一下，系统报网回来了也自己再拿一次；连得上还拿不到，多半是网站刚更新过、
   * 旧的代码没了，只有刷新能好，旁边一个「刷新」，点了先把写的字存起来，刷新回来放回框里。
   * 再拿的那一下（点了、网回来了），同一帧那一行就改成正在重新加载（反馈即时）。
   * 一次点击会从几处同时要编辑器（点框、替身拿到焦点）：同一次加载只拿一次。
   */
  let mounting: Promise<MdEditor | null> | null = null;
  let onlineHooked = false;
  const refresh = () => {
    o.keep(value());
    location.reload();
  };
  const tryMount = (): Promise<MdEditor | null> => {
    if (mounting) return mounting;
    if (said.kind() === "load") said.say(LOAD_WORDS.retry, "load");
    return (mounting = (async () => {
      try {
        const e = await mount();
        said.loaded();
        return e;
      } catch {
        if (await reachable()) {
          said.say(LOAD_WORDS.stale, "load", [LOAD_WORDS.refresh, refresh]);
        } else {
          said.say(LOAD_WORDS.offline, "load");
          if (!onlineHooked) {
            onlineHooked = true;
            addEventListener(
              "online",
              () => {
                onlineHooked = false;
                if (said.kind() === "load" && el.isConnected) void tryMount();
              },
              { once: true },
            );
          }
        }
        return null;
      } finally {
        mounting = null;
        // 加载的途中框收掉了：等用它的（发送）接上手，再看能不能拆。
        if (gone) setTimeout(finish);
      }
    })());
  };

  const setOpen = (v: boolean) => {
    if (open === v) return;
    open = v;
    if (v) el.setAttribute("data-open", "");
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
    said.typed(!flags.busy || flags.signing);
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
    { rootMargin: NEAR },
  );
  near.observe(el);
  // 框里的东西变高变矮（出错的话长出来、打字多了一行）：外面的小条跟着。开好以后一下子长高的，和展开
  // 同一条规矩：超出屏幕的那一截同一帧往上挤（src/site/raise.ts 的 nudge）。开收的路上由那一程自己管。
  // 打字（按键、输入、粘贴）之前、或者上一次处理完框长高时，页面滚到了哪：编辑器会自己把光标滚进屏幕，多一行时「变之前
  // 在不在界线外」要把它这一下滚的加回去再判断（nudge 的 shift）；挪多少照旧按此刻。只认刚打过字的（RAISE.typed）。
  let typedY = NaN;
  let typedAt = -Infinity;
  const typed = () => {
    typedY = scrollY;
    typedAt = performance.now();
  };
  for (const t of ["keydown", "beforeinput", "paste"]) box.addEventListener(t, typed, { capture: true, passive: true });
  const resized = new ResizeObserver(() => {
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
    // 框变了（宽度变了重新折行、字体晚到）：光标按此刻重新量。
    cursor.update();
  });
  resized.observe(box);

  // 空着、焦点离开了整个框：收回一行（外面管开收的不收）。按下去就失焦的（点框上面的「喜欢」、正文里的链接、
  // 左边的轴、按下去选字）：等松手再收。不然按着的这一下，框一收，它下面（或者原来被挤上去的上面）的东西就从手底下挪走，
  // 松手时点不上、选字被拖出一大片。
  el.addEventListener("focusout", (e) => {
    if (o.open || flags.busy) return;
    if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
    afterPress(() =>
      requestAnimationFrame(() => {
        if (!el.contains(document.activeElement) && isEmpty() && !askers.asking()) setOpen(false);
      }),
    );
  });

  // ---- 工具栏 ----

  const askers = makeAskers({ tools, toolRow, fieldRow, fieldAt, cursor, editor: () => ed, paintRow });

  const useTool = async (tool: Tool) => {
    const e2 = await tryMount();
    if (!e2) return;
    if (tool === "link") askers.ask("link", "", (t) => e2.run("link", t));
    else if (tool === "math") askers.ask("math", e2.selected(), (t) => e2.run("math", t));
    else e2.run(tool);
    paintTools();
  };

  toolRow.addEventListener("mousedown", (e) => e.preventDefault());
  toolRow.addEventListener("click", (e) => {
    const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".cm-tool") : null;
    if (b) void useTool(b.dataset.tool as Tool);
  });

  // ---- 登录（compose-account.ts） ----

  const signer = makeAccount({
    o,
    account,
    el,
    box,
    send,
    sendIcon,
    loginIcon,
    sendLabel,
    meImg,
    meBtn,
    outBtn,
    meWrap,
    draft,
    hint,
    editor: () => ed,
    value,
    paintSend,
    flags,
    said,
  });

  /** 没发出去：在框里说（见 Composer.failed）。 */
  const sayFailed = (x: unknown, earlier = false) => said.failed(x, earlier, needsLogin);

  const go = async () => {
    // 没登录：按钮是「登录」，这一下只登录（Ctrl+Enter 也一样）；登录中又点，把小窗口拉到前面。
    if (needsLogin() && (flags.signing || !flags.busy)) return void signer.signin().then(finish);
    if (flags.busy) return;
    // 空着按 Ctrl+Enter：和空着点「发送」一样，按钮轻摇、焦点回去。
    if (isEmpty()) {
      shake(send);
      focus();
      return;
    }
    const e = await tryMount();
    if (!e || e.empty()) return;
    flags.busy = true;
    said.say("");
    paintSend();
    try {
      await o.onSend(e.markdown(), e.html());
    } catch (x) {
      sayFailed(x);
    } finally {
      flags.busy = false;
      paintSend();
      finish();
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
    focus,
    clear() {
      if (ed) ed.clear();
      else {
        draft.textContent = "";
        paintStub();
      }
      said.say("");
      paintSend();
    },
    value,
    append(md) {
      if (ed) ed.append(md);
      else {
        // 只在末尾加一个文字节点：原来的字和光标都不动。
        draft.append(stubText().trim() ? NL + NL + md : md);
        paintStub();
      }
      paintSend();
    },
    note: (msg, login) => said.note(msg, login),
    failed: (e, earlier) => sayFailed(e, earlier),
    dispose() {
      if (gone) return;
      gone = true;
      near.disconnect();
      resized.disconnect();
      cursor.destroy();
      signer.dispose();
      finish();
    },
  };
}
