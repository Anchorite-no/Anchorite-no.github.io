// 跟手：悬停高亮是一块，在各项之间滑；指针离开整排时原地淡掉。
// 打开「跟手加速」时，时间轴按指针在屏幕上的速度压缩：划得快就跟得紧，慢慢挪时和平常一样柔。
// 选中的那一项下面有一条线，点别的项时这条线滑过去（同一条线）。

import { feel, HOVER } from "../motion/feel.ts";
import { Follower } from "../motion/follow.ts";
import { paceFor } from "../motion/velocity.ts";
import { q, qa } from "./dom.ts";

export function initTabs(root: ParentNode): void {
  const nav = q("[data-tabs]", root);
  const items = qa<HTMLButtonElement>("[data-tab]", nav);
  const toggle = q<HTMLInputElement>("[data-pace]", root);

  let speed = 0;
  let pace = 1;
  let last: { t: number; x: number; y: number } | null = null;

  const hover = new Follower(q("[data-hl]", nav), nav, {
    fade: true,
    pace: (dt) => {
      if (!toggle.checked) return 1;
      const f = feel();
      speed *= Math.exp(-dt / HOVER.speedDecay);
      const goal = paceFor(speed, f.paceFrom, f.paceMax);
      pace += (goal - pace) * (1 - Math.exp(-dt / HOVER.paceTau));
      return pace;
    },
  });
  const current = new Follower(q("[data-ul]", nav), nav);
  current.place(items.find((i) => i.getAttribute("aria-current") === "page") ?? items[0]);

  nav.addEventListener("pointermove", (e) => {
    const t = e.timeStamp / 1000;
    if (last) {
      const dt = t - last.t;
      if (dt > 0 && dt < 0.1) {
        const inst = Math.hypot(e.clientX - last.x, e.clientY - last.y) / dt;
        speed += (inst - speed) * (1 - Math.exp(-dt / HOVER.speedTau));
      }
    }
    last = { t, x: e.clientX, y: e.clientY };
  });

  for (const item of items) {
    item.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "touch") hover.to(item);
    });
    item.addEventListener("focus", () => {
      if (item.matches(":focus-visible")) hover.to(item);
    });
    item.addEventListener("click", () => {
      for (const i of items) i.removeAttribute("aria-current");
      item.setAttribute("aria-current", "page");
      current.to(item);
    });
  }
  nav.addEventListener("pointerleave", () => {
    last = null;
    hover.to(null);
  });
  nav.addEventListener("focusout", (e) => {
    if (!nav.contains(e.relatedTarget as Node | null)) hover.to(null);
  });
}
