// 顶栏上当前栏目下面的那条线：换栏目时是同一条线滑过去。这一页属于哪一栏，看 main 上的 data-section（Site.astro）。

import { Follower } from "../motion/follow.ts";
import { pageMain } from "../nav/logic.ts";
import { onRoute } from "../nav/router.ts";

export function initNavLine(): void {
  const nav = document.querySelector<HTMLElement>("[data-nav]");
  const ul = nav?.querySelector<HTMLElement>("[data-nav-ul]");
  if (!nav || !ul) return;
  const items = [...nav.querySelectorAll<HTMLAnchorElement>("a[data-section]")];
  const line = new Follower(ul, nav);
  const section = () => pageMain()?.dataset.section;
  // 线停在这一页所属的那一栏下面；哪一栏都不属于的页面（实验室不在顶栏上）停在第一栏下面。
  const under = () => items.find((a) => a.dataset.section === section()) ?? items[0];
  line.place(under());
  onRoute(() => {
    // 「当前」只标真的属于的那一栏，和直接打开这一页时模板给的一样（Site.astro）。
    const here = section();
    for (const a of items) {
      if (a.dataset.section === here) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
    line.to(under());
  });
}
