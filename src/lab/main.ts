import { initPress } from "../motion/press.ts";
import { PAGE } from "../nav/logic.ts";
import { onRoute } from "../nav/router.ts";
import { initEdge, initLocked } from "./edge.ts";
import { initFling } from "./fling.ts";
import { initPanel } from "./panel.ts";
import { initRetarget } from "./retarget.ts";
import { initTabs } from "./tabs.ts";

// 每个演示各自初始化：一个出错不连累别的。
const parts: [string, (root: HTMLElement) => void][] = [
  ["按下", (root) => initPress(root)],
  ["手感面板", initPanel],
  ["掉头", initRetarget],
  ["甩出去", initFling],
  ["锁住的方块", initLocked],
  ["代码块", initEdge],
  ["跟手", initTabs],
];

/** 已经初始化过的实验室（从文章换回来时，还在淡出的那一页被拿回来，不用再初始化一遍）。 */
const ready = new WeakSet<HTMLElement>();

/**
 * 实验室可能是直接打开的，也可能是从文章那边同文档换进来的（src/nav/router.ts）：这个脚本在一个文档里只执行一次，
 * 所以每次换页以后都找一下此刻的那一页，是新换进来的实验室就初始化。
 */
function boot(): void {
  const root = document.querySelector<HTMLElement>(`${PAGE} [data-lab]`);
  if (!root || ready.has(root)) return;
  ready.add(root);
  for (const [name, init] of parts) {
    try {
      init(root);
    } catch (err) {
      console.error(`「${name}」没能初始化`, err);
    }
  }
}

boot();
onRoute(boot);
