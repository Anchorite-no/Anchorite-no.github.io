// 写评论的那一块：一个会跟着字变高的输入框，下面一行是出错的话和发送按钮。小条里、浮层里、文末都用它。
//
// 发送按钮长得和句尾的气泡一样（气泡图标 + 字）：在小条里发出去以后，这个按钮本身就变成那一句的气泡，
// 飞到句尾（src/site/comments/bar.ts），不另做一个。
// 没登录时按钮写「登录并发送」：点一下先登录（小窗口），登录完接着发，写的字不丢。不另加说明的小字。
// 出错了：按钮旁边一句人话，按钮变成「重试」，字都还在（第 7 条）。

import { pressable } from "../../motion/press.ts";
import { ApiError, type Me } from "./api.ts";
import { bubble, h } from "./dom.ts";

export interface Composer {
  el: HTMLElement;
  area: HTMLTextAreaElement;
  send: HTMLButtonElement;
  /** 换了登录状态（登录了、退出了）。 */
  setMe(me: Me | null): void;
  focus(): void;
  clear(): void;
}

export interface ComposeOptions {
  placeholder: string;
  me: Me | null;
  /** 发出去：成功 resolve；失败 reject（ApiError 的 message 是给读者看的话）。cancel 不算错，回到原样。 */
  onSend(text: string, send: HTMLButtonElement): Promise<void>;
  /** 字多了、少了、出错的话出来了：外面的框要跟着变高。 */
  onResize?(): void;
  /** 一开始就有的字（整页登录回来接着写）。 */
  text?: string;
}

export function makeComposer(o: ComposeOptions): Composer {
  const area = h("textarea", { class: "cm-area", rows: 2, placeholder: o.placeholder, "aria-label": o.placeholder });
  area.value = o.text ?? "";
  const label = h("span", { class: "cm-send-label" });
  const send = h("button", { type: "button", class: "cm-send", "data-press": true }, [bubble(), label]);
  const error = h("span", { class: "cm-error", role: "status", "aria-live": "polite" });
  const el = h("div", { class: "cm-compose" }, [area, h("div", { class: "cm-compose-foot" }, [error, send])]);
  pressable(send);

  let me = o.me;
  let busy = false;
  let failed = false;
  const paint = () => {
    label.textContent = busy ? "发送中…" : failed ? "重试" : me ? "发送" : "登录并发送";
    send.toggleAttribute("aria-busy", busy);
  };
  paint();

  // 跟着字变高（直接跟手，不是动画）：先缩到最矮再量。
  const fit = () => {
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
    o.onResize?.();
  };
  area.addEventListener("input", () => {
    fit();
    if (error.textContent && !failed) {
      error.textContent = "";
      o.onResize?.();
    }
  });

  const fail = (msg: string) => {
    error.textContent = msg;
    o.onResize?.();
  };

  const go = async () => {
    if (busy) return;
    const text = area.value.trim();
    if (!text) {
      fail("先写点什么");
      area.focus();
      return;
    }
    busy = true;
    failed = false;
    error.textContent = "";
    paint();
    o.onResize?.();
    try {
      await o.onSend(text, send);
      busy = false;
      paint();
    } catch (e) {
      busy = false;
      if (e instanceof ApiError && e.kind === "cancel") {
        paint();
        return;
      }
      failed = true;
      paint();
      fail(e instanceof ApiError ? `没发出去：${e.message}。` : "没发出去，再试一次。");
    }
  };
  send.addEventListener("click", go);
  area.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      go();
    }
  });

  queueMicrotask(fit);
  return {
    el,
    area,
    send,
    setMe(m) {
      me = m;
      paint();
    },
    focus() {
      area.focus({ preventScroll: true });
    },
    clear() {
      area.value = "";
      failed = false;
      error.textContent = "";
      paint();
      fit();
    },
  };
}
