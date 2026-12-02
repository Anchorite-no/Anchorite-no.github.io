// 到头了：不能动的东西也要回应。
// 锁住的方块：拖它会被拉出一点、越拉越沉，松手带着（打过折扣的）手速弹回原位。
// 代码块：横着滚到头再接着滚，内容被拉开一点再弹回。只补没有原生回弹的环境（Windows 的滚轮和触控板）。

import { feel, NUDGE, ROOM, WHEEL } from "../motion/feel.ts";
import { run, stop } from "../motion/loop.ts";
import { band, bandRate, rubber, unband, unrubber } from "../motion/rubber.ts";
import { Spring } from "../motion/spring.ts";
import { VelocityTracker } from "../motion/velocity.ts";
import { coalesced, q } from "./dom.ts";

export function initLocked(root: ParentNode): void {
  const tile = q("[data-locked]", root);
  const well = tile.parentElement ?? tile;
  const sx = new Spring();
  const sy = new Spring();
  const hand = new VelocityTracker();
  let dragging = -1;
  let raw = [0, 0];
  let off = [0, 0];

  const d = () => Math.min(well.clientWidth, well.clientHeight) * ROOM;
  const render = () => {
    tile.style.translate = `${sx.x.toFixed(2)}px ${sy.x.toFixed(2)}px`;
  };
  const tick = (dt: number): boolean => {
    const f = feel();
    sx.step(0, f.move, dt, { aim: f.aim });
    sy.step(0, f.move, dt, { aim: f.aim });
    render();
    return !(sx.settled(0, 0.05) && sy.settled(0, 0.05));
  };

  tile.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    tile.setPointerCapture(e.pointerId);
    dragging = e.pointerId;
    stop(tick);
    // 抓住正在回弹的它：换回手应当在的位置，它就停在手里，不跳。
    const c = feel().rubber;
    raw = [unband(sx.x, 0, 0, d(), c), unband(sy.x, 0, 0, d(), c)];
    off = [e.clientX - raw[0], e.clientY - raw[1]];
    sx.hold(sx.x);
    sy.hold(sy.x);
    hand.reset();
    hand.add(e.timeStamp / 1000, raw[0], raw[1]);
    tile.dataset.lifted = "";
  });

  tile.addEventListener("pointermove", (e) => {
    if (e.pointerId !== dragging) return;
    const c = feel().rubber;
    for (const m of coalesced(e)) {
      raw = [m.clientX - off[0], m.clientY - off[1]];
      hand.add(m.timeStamp / 1000, raw[0], raw[1]);
    }
    sx.hold(band(raw[0], 0, 0, d(), c));
    sy.hold(band(raw[1], 0, 0, d(), c));
    render();
  });

  const drop = (e: PointerEvent) => {
    if (e.pointerId !== dragging) return;
    dragging = -1;
    hand.add(e.timeStamp / 1000, raw[0], raw[1]);
    const c = feel().rubber;
    const [vx, vy] = hand.velocity();
    sx.release(vx * bandRate(raw[0], 0, 0, d(), c));
    sy.release(vy * bandRate(raw[1], 0, 0, d(), c));
    delete tile.dataset.lifted;
    run(tick);
  };
  tile.addEventListener("pointerup", drop);
  tile.addEventListener("pointercancel", drop);

  // 键盘：方向键推它一下，推不动，被顶回来。手正拿着它时不理键盘。
  tile.addEventListener("keydown", (e) => {
    if (dragging >= 0) return;
    const push: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const k = push[e.key];
    if (!k) return;
    e.preventDefault();
    sx.v += k[0] * NUDGE;
    sy.v += k[1] * NUDGE;
    run(tick);
  });
}

/** 有原生回弹的平台（Mac 触控板、iOS）不叠加。 */
function nativeBounce(): boolean {
  return /Macintosh|iPhone|iPad|iPod/.test(navigator.userAgent);
}

export function initEdge(root: ParentNode): void {
  const pre = q<HTMLPreElement>("[data-edge]", root);
  const inner = q("[data-edge-inner]", pre);
  if (nativeBounce()) return;

  /** 手（滚轮）越界了多少：负的是在开头往前拨，正的是在末尾往后拨。 */
  let pull = 0;
  /** 手还拨着（停手 WHEEL.idle 秒以后算松手）。 */
  let held = false;
  let timer = 0;
  /** 内容被拉开多少：正的是在开头往右挪，负的是在末尾往左挪。 */
  const s = new Spring();

  const d = () => pre.clientWidth * ROOM;

  // 挪的是 code 里面那一层，code 用 overflow: clip 把挪出去的部分裁掉：可滚动的宽度两头都不变，不用碰 scrollLeft，
  // 也就不和原生滚动（包括浏览器自己放的平滑滚动）抢。
  const render = () => {
    inner.style.translate = Math.abs(s.x) < 0.01 ? "" : `${s.x.toFixed(2)}px 0`;
  };

  const tick = (dt: number): boolean => {
    const f = feel();
    if (held) {
      // 拨着的时候紧紧跟着（滚轮一格一格的，用一根很快的弹簧抹平）。
      const goal = -Math.sign(pull) * rubber(Math.abs(pull), d(), f.rubber);
      s.step(goal, WHEEL.follow, dt, { aim: 0 });
    } else {
      s.step(0, f.move, dt, { aim: f.aim });
    }
    render();
    if (!held && s.settled(0, 0.05)) {
      s.hold(0);
      render();
      return false;
    }
    return true;
  };

  const release = () => {
    held = false;
    pull = 0;
    run(tick);
  };

  pre.addEventListener(
    "wheel",
    (e) => {
      // 只认横着拨：横向分量占上风，或者按着 Shift 用竖的滚轮横着滚。竖着滚页面一律放行。
      let dx = 0;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) dx = e.deltaX;
      else if (e.shiftKey && !e.deltaX) dx = e.deltaY;
      if (!dx) return;
      if (e.deltaMode === 1) dx *= 16;
      else if (e.deltaMode === 2) dx *= pre.clientWidth;

      if (!held) {
        const max = pre.scrollWidth - pre.clientWidth;
        const atStart = pre.scrollLeft <= 0;
        const atEnd = pre.scrollLeft >= max - 1;
        if (Math.abs(s.x) >= 0.5) {
          // 正在回弹。往回拨、或者原生位置已经离开了拉开的那一头：交给原生滚动，拉开的那一截由弹簧自己收回。
          // 顺着拉开的方向再拨、而且还在那一头：从它此刻被拉开的位置换回手应当在的位置，接着拉，不先缩回去。
          const out = -Math.sign(s.x);
          const stillThere = out > 0 ? atEnd : atStart;
          if (Math.sign(dx) !== out || !stillThere) return;
          pull = out * unrubber(Math.abs(s.x), d(), feel().rubber);
        } else {
          const outward = (atStart && dx < 0) || (atEnd && dx > 0);
          if (!outward) return;
          pull = 0;
        }
      }
      if (held && !e.cancelable && Math.sign(dx) !== Math.sign(pull)) {
        // 这一次手势是从中间一路滚过来的：浏览器不让拦，原生滚动照样在走。往回拨时就松手交给原生，
        // 不然原生滚一份、这里再收一份，内容比手走得快。
        clearTimeout(timer);
        release();
        return;
      }
      e.preventDefault();
      let next = pull + dx;
      if (pull !== 0 && Math.sign(next) !== Math.sign(pull)) {
        // 拨着拨着往回拨过了 0：多出来的交还给原生滚动；拉开的那一截由弹簧自己收回。
        pre.scrollLeft += next;
        next = 0;
      }
      pull = next;
      held = pull !== 0;
      clearTimeout(timer);
      if (held) timer = window.setTimeout(release, WHEEL.idle * 1000);
      run(tick);
    },
    { passive: false },
  );

  // 键盘：到头了还往那边按，被顶一下。
  pre.addEventListener("keydown", (e) => {
    const max = pre.scrollWidth - pre.clientWidth;
    if (e.key === "ArrowRight" && pre.scrollLeft >= max - 1) s.v -= NUDGE;
    else if (e.key === "ArrowLeft" && pre.scrollLeft <= 0) s.v += NUDGE;
    else return;
    e.preventDefault();
    run(tick);
  });
}
