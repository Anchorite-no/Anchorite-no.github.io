// 写评论要登录 GitHub：右边的按钮没登录时是「登录」，登好了原地变回「发送」；登录以后「发送」左边是自己的头像，
// 点它长出「退出登录」。这里管按钮和头像那一组怎么跟着登录状态变、点「登录」以后怎么说。

import { moveAim, moveFreq } from "../../motion/feel.ts";
import { run } from "../../motion/loop.ts";
import { pressable, shake } from "../../motion/press.ts";
import { Spring } from "../../motion/spring.ts";
import type { Me } from "./api.ts";
import type { ComposeOptions } from "./compose.ts";
import type { Note } from "./compose-note.ts";
import { avatarSrc } from "./dom.ts";
import type { MdEditor } from "./editor.ts";

/**
 * 写评论要登录 GitHub（喜欢不用）。框看上去不像要登录，点「发送」才强制跳去登录页不合直觉；框灰着、按钮只有「使用
 * GitHub 登录」（giscus 的做法）也不用。能先写：没登录也能点开、能写，占位字写「登录 GitHub 后发表评论」，「发送」那个位置是带 GitHub
 * 标的「登录」，点它只登录、不发；登好了同一个按钮原地变回「发送」，写好的字都在。登录以后按钮左边是自己的头像，点它
 * 从左边长出「退出登录」，点那个才退出（点到别处收回）。
 * 按钮上只写「登录」：写全「用 GitHub 登录」有 139 宽，小条、浮层（最宽 420）里会把最后一个工具挤出去；GitHub 的标
 * 和占位字已经说了是 GitHub。读屏念全的。
 */
export interface Auth {
  /** 登录的人；没登录是 null。 */
  me(): Me | null;
  /**
   * 去登录，只登录、不发。keep：把框里写着的字和这个框在哪记下来（就是 ComposeOptions.keep），小窗口被拦、整页跳去
   * 登录的话，回来时照它放回原处。登录中又调：不重开，把小窗口拉到前面。
   */
  login(keep: () => void): Promise<unknown>;
  logout(): void;
  /** 登录状态变了（这里、别处登录、退出、发现过期了）叫 fn。返回摘掉的函数。 */
  watch(fn: () => void): () => void;
}

/** 写评论的框里，登录这一块要用到的那几样。 */
export interface AccountHost {
  o: ComposeOptions;
  /** 放不放头像（ComposeOptions.account）。 */
  account: boolean;
  el: HTMLElement;
  box: HTMLElement;
  send: HTMLElement;
  sendIcon: SVGElement;
  loginIcon: SVGElement;
  sendLabel: HTMLElement;
  meImg: HTMLImageElement;
  meBtn: HTMLElement;
  outBtn: HTMLElement;
  meWrap: HTMLElement;
  /** 替身那一段：占位字跟着登录状态换。 */
  draft: HTMLElement;
  hint(): string;
  editor(): MdEditor | null;
  /** 写着的字（Markdown）。 */
  value(): string;
  paintSend(): void;
  /** 发送中、登录中（和框共用：发送中别的地方不收那句话、焦点离开不收框）。 */
  flags: { busy: boolean; signing: boolean };
  said: Note;
}

export function makeAccount(host: AccountHost) {
  const { o, account, el, box, send, sendIcon, loginIcon, sendLabel, meImg, meBtn, outBtn, meWrap, draft, hint, paintSend, flags, said } = host;

  /**
   * 按钮和头像那一组的宽：登录状态变了（「登录」⇄「发送」、头像长出来、收回去）、「退出登录」长出来、收回去时，量好
   * 变之前、变之后的宽，由弹簧从此刻画过去（同一个按钮原地变，不是换一个；同一个东西不换人、速度不断）。半路又变接着此刻的速度走。
   */
  const sendW = new Spring(0);
  const meW = new Spring(0);
  let sendTo = 0;
  let meTo = 0;
  let sizing = false;
  const sizeTick = (dt: number) => {
    const o2 = moveAim();
    sendW.step(sendTo, moveFreq(), dt, o2);
    meW.step(meTo, moveFreq(), dt, o2);
    if (sendW.settled(sendTo, 0.3) && meW.settled(meTo, 0.3)) {
      send.style.removeProperty("width");
      meWrap.style.removeProperty("width");
      sizing = false;
      return false;
    }
    send.style.width = `${Math.max(sendW.x, 0).toFixed(2)}px`;
    meWrap.style.width = `${Math.max(meW.x, 0).toFixed(2)}px`;
    return true;
  };
  const resize = (change: () => void) => {
    const s0 = send.offsetWidth;
    const m0 = meWrap.offsetWidth;
    change();
    send.style.removeProperty("width");
    meWrap.style.removeProperty("width");
    sendTo = send.offsetWidth;
    meTo = meWrap.offsetWidth;
    if (Math.abs(sendTo - s0) < 0.5 && Math.abs(meTo - m0) < 0.5 && !sizing) return;
    if (sizing) {
      sendW.release(sendW.v);
      meW.release(meW.v);
    } else {
      sendW.hold(s0);
      meW.hold(m0);
    }
    send.style.width = `${s0}px`;
    meWrap.style.width = `${m0}px`;
    sizing = true;
    run(sizeTick);
  };

  /** 「退出登录」从头像左边长出来、收回去。开着时点到这一组以外的地方收回。 */
  let meOpen = false;
  const outside = (e: PointerEvent) => {
    if (!(e.target instanceof Node && meWrap.contains(e.target))) setMeOpen(false);
  };
  const setMeOpen = (v: boolean, animate = true) => {
    if (v === meOpen) return;
    meOpen = v;
    meBtn.setAttribute("aria-expanded", String(v));
    outBtn.inert = !v;
    if (v) addEventListener("pointerdown", outside, { capture: true, passive: true });
    else removeEventListener("pointerdown", outside, { capture: true });
    const change = () => meWrap.toggleAttribute("data-open", v);
    if (animate) resize(change);
    else change();
  };

  /** 按登录状态画：按钮是「登录」还是「发送」、头像、占位字。第一次不动画。 */
  let shownLogin: boolean | undefined;
  let shownAvatar = "";
  const paintAuth = () => {
    const me = o.auth.me();
    const login = !me;
    const avatar = me?.avatar ?? "";
    if (login === shownLogin && avatar === shownAvatar) return;
    const first = shownLogin === undefined;
    // 登好了（这里、别处的框）：说「点登录」的那句不对了，收回去；接在说明后面的，只收那半句。
    if (!login) said.signedIn();
    const apply = () => {
      shownLogin = login;
      shownAvatar = avatar;
      // 焦点在头像、「退出登录」上（用键盘退出的）：交给原地变回「登录」的那个按钮，不留在收起来、看不见的地方。
      if (login && meWrap.contains(document.activeElement)) send.focus({ preventScroll: true });
      setMeOpen(false, false);
      send.toggleAttribute("data-login", login);
      send.replaceChildren(login ? loginIcon : sendIcon, sendLabel);
      sendLabel.textContent = login ? "登录" : "发送";
      if (login) send.setAttribute("aria-label", "用 GitHub 登录");
      else send.removeAttribute("aria-label");
      meWrap.toggleAttribute("data-on", !login && account);
      meWrap.inert = login || !account;
      if (me) {
        // 没有头像地址（开发时的假账号）：灰色圆底。
        if (me.avatar) meImg.src = avatarSrc(me.avatar);
        else meImg.removeAttribute("src");
        meBtn.title = `@${me.login}`;
        meBtn.setAttribute("aria-label", `已登录：@${me.login}`);
      }
      draft.dataset.placeholder = hint();
      host.editor()?.repaint();
      paintSend();
    };
    if (first) apply();
    else resize(apply);
  };

  /**
   * 点「登录」（或者没登录时按 Ctrl+Enter）：只登录。写着的字和这个框在哪先记下来，整页跳去登录的话回来接着写。
   * 登录中又点：小窗口可能被挡在后面了，拉到前面（不重开，接着等同一个）。
   */
  const keepHere = () => o.keep(host.value());
  const signin = async () => {
    if (flags.signing) return void o.auth.login(keepHere).catch(() => {});
    flags.signing = flags.busy = true;
    said.signingIn();
    paintSend();
    try {
      await o.auth.login(keepHere);
    } catch (x) {
      // 读者自己关了小窗口：回到原样。没登上：在框里说，或者当场轻摇「登录」。
      if (said.signinFailed(x)) shake(send);
    } finally {
      flags.signing = flags.busy = false;
      paintSend();
      paintAuth();
    }
  };

  for (const b of [meBtn, outBtn]) {
    pressable(b);
    // 点它们不把焦点从输入的地方拿走（和工具栏一样）。
    b.addEventListener("mousedown", (e) => e.preventDefault());
  }
  meBtn.addEventListener("click", (e) => {
    setMeOpen(!meOpen);
    // 用键盘打开的：焦点挪到「退出登录」上（它在头像左边，按 Tab 是往右走的）。
    if (meOpen && e.detail === 0) outBtn.focus();
  });
  outBtn.addEventListener("click", () => o.auth.logout());
  // 焦点离开这一组（键盘 Tab 走了）、按 Esc：收回去。
  meWrap.addEventListener("focusout", (e) => {
    if (!(e.relatedTarget instanceof Node && meWrap.contains(e.relatedTarget))) setMeOpen(false);
  });
  meWrap.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && meOpen) {
      e.stopPropagation();
      if (outBtn.contains(document.activeElement)) meBtn.focus();
      setMeOpen(false);
    }
  });
  // 登录状态变了（这里、别处的框、过期）：跟着画。框不在页面上了（小条、浮层关了，每次打开是新的框）就摘掉；
  // 万一又放回页面上，碰到它时（按下、拿到焦点）重新挂上、按此刻画。
  let unwatch: (() => void) | null = null;
  const watchAuth = () => {
    if (unwatch) return;
    unwatch = o.auth.watch(() => {
      if (el.isConnected) return paintAuth();
      unwatch?.();
      unwatch = null;
    });
    paintAuth();
  };
  box.addEventListener("pointerdown", watchAuth, true);
  box.addEventListener("focusin", watchAuth);
  watchAuth();

  return {
    /** 点「登录」（或者没登录时按 Ctrl+Enter）。 */
    signin,
    /** 框收掉了（Composer.dispose）：登录状态的监听摘掉，「退出登录」开着时挂在窗口上的那个也摘掉。 */
    dispose() {
      unwatch?.();
      unwatch = null;
      removeEventListener("pointerdown", outside, { capture: true });
    },
  };
}
