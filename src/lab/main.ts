import { initPress } from "../motion/press.ts";
import { initEdge, initLocked } from "./edge.ts";
import { initFling } from "./fling.ts";
import { initPanel } from "./panel.ts";
import { initRetarget } from "./retarget.ts";
import { initTabs } from "./tabs.ts";

// 每个演示各自初始化：一个出错不连累别的。
const parts: [string, () => void][] = [
  ["按下", () => initPress()],
  ["手感面板", initPanel],
  ["掉头", initRetarget],
  ["甩出去", initFling],
  ["锁住的方块", initLocked],
  ["代码块", initEdge],
  ["跟手", initTabs],
];

for (const [name, init] of parts) {
  try {
    init();
  } catch (err) {
    console.error(`「${name}」没能初始化`, err);
  }
}
