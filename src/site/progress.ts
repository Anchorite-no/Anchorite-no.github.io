// 读到哪了：顶栏下沿一条细线，按读过的比例从左往右长。只在文章页上有（看正文 .prose 在不在）。
//
// - 读到正文的结尾（正文的底边到了屏幕底边）算读完，页尾不算。整篇在一屏里放得下的，一直是 0，看不见。
// - 平时跟着滚动一比一走：滚动是手在拿着页面，线是页面位置的另一种画法，不加弹簧的延迟。
// - 换页（进文章、回列表、换一篇）时顶栏不换，这条线也还是同一条（同一个东西不换人）：从旧页上的长度用弹簧走到新页上的长度，
//   回列表时缩回去（来去同路）。弹簧追上了再交回给滚动；半路又换页，从此刻的长度和速度接着走（随时可打断、速度不断）。
// - 只是给眼睛看的，读屏不念；打印不印（global.css）。
// 没有 JS 就没有这条线：它只是附加的，不影响读。

import { moveAim, moveFreq } from "../motion/feel.ts";
import { run, type Tick } from "../motion/loop.ts";
import { PAGE } from "../nav/logic.ts";
import { onRoute } from "../nav/router.ts";
import { Spring } from "../motion/spring.ts";
import { onReading, readNow } from "./reading.ts";

export function initProgress(): void {
  const head = document.querySelector<HTMLElement>(".site-head");
  if (!head) return;
  const line = document.createElement("span");
  line.className = "read-progress";
  line.setAttribute("aria-hidden", "true");
  head.append(line);

  /** 此刻该多长（像素）。在组里的文章上是 0：那里换成分段的那条（src/site/series-line.ts）。 */
  const goal = (): number => {
    if (document.querySelector(`${PAGE} template[data-series]`)) return 0;
    return readNow() * line.clientWidth;
  };

  // 线有多长。跟着滚动时直接等于该有的长度；换页时用弹簧走过去（springing）。
  const len = new Spring(goal());
  let springing = false;

  const paint = () => {
    const w = line.clientWidth;
    line.style.scale = `${w > 0 ? Math.max(len.x, 0) / w : 0} 1`;
  };

  const tick: Tick = (dt) => {
    const to = goal();
    len.step(to, moveFreq(), dt, moveAim());
    if (len.settled(to, 0.5)) {
      springing = false;
      len.hold(to);
      paint();
      return false;
    }
    paint();
    return true;
  };

  const follow = () => {
    if (springing) return;
    len.hold(goal());
    paint();
  };

  onReading(follow);

  onRoute(() => {
    const to = goal();
    // 正在走又换了页，往回走（掉头）：瞄准点从此刻出发，速度接着。
    if (springing && len.reversing(to)) len.release(len.v);
    springing = true;
    run(tick);
  });

  paint();
}
