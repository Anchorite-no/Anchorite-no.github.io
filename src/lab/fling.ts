// 甩出去：方块一比一跟手；松手时按速度投影出它会停在哪，落到最近的角，带着手的速度飞过去。
// 拖出房间有橡皮筋；飞的时候伸手抓住，它就停在手里，不跳。拖着的时候，它要去的那个角先亮起来。

import { boost, feel, NUDGE, ROOM } from "../motion/feel.ts";
import { run, stop } from "../motion/loop.ts";
import { band, bandRate, project, unband } from "../motion/rubber.ts";
import { Spring } from "../motion/spring.ts";
import { VelocityTracker } from "../motion/velocity.ts";
import { clamp, coalesced, q, qa } from "./dom.ts";

/** 方块离房间四边的距离。 */
const PAD = 16;

export function initFling(root: ParentNode): void {
  const room = q("[data-room]", root);
  const tile = q("[data-tile]", room);
  const aim = q("[data-aim]", room);
  const slots = qa("[data-slot]", room);

  const sx = new Spring();
  const sy = new Spring();
  const hand = new VelocityTracker();
  let corners: [number, number][] = [];
  let lo = [0, 0];
  let hi = [0, 0];
  let room2 = [0, 0];
  let size = [0, 0];
  let corner = 3;
  let dragging = -1;
  let raw = [0, 0];
  let off = [0, 0];

  const d = () => [room2[0] * ROOM, room2[1] * ROOM];

  const render = () => {
    tile.style.translate = `${sx.x.toFixed(2)}px ${sy.x.toFixed(2)}px`;
  };

  const tick = (dt: number): boolean => {
    const f = feel();
    const [tx, ty] = corners[corner];
    sx.step(tx, f.move * boost(), dt, { aim: f.aim });
    sy.step(ty, f.move * boost(), dt, { aim: f.aim });
    render();
    return !(sx.settled(tx, 0.05) && sy.settled(ty, 0.05));
  };

  const nearest = (x: number, y: number) => {
    let best = 0;
    let bestD = Infinity;
    corners.forEach(([cx, cy], i) => {
      const dd = (cx - x) ** 2 + (cy - y) ** 2;
      if (dd < bestD) {
        bestD = dd;
        best = i;
      }
    });
    return best;
  };

  /** 手此刻的速度换成方块的速度：在橡皮筋里，手走一点方块只走斜率那么多。 */
  const tileVelocity = (): [number, number] => {
    const [vx, vy] = hand.velocity();
    const c = feel().rubber;
    const [dx, dy] = d();
    return [vx * bandRate(raw[0], lo[0], hi[0], dx, c), vy * bandRate(raw[1], lo[1], hi[1], dy, c)];
  };

  const showNext = (i: number | null) => {
    slots.forEach((s, j) => {
      if (j === i) s.dataset.next = "";
      else delete s.dataset.next;
    });
  };

  // 拖着的时候每帧都量一次手：手停住了，速度要回到 0，预告也要跟着变。
  const dragTick = (): boolean => {
    if (dragging < 0) return false;
    hand.add(performance.now() / 1000, raw[0], raw[1]);
    const f = feel();
    const [vx, vy] = tileVelocity();
    const px = sx.x + project(vx, f.decel);
    const py = sy.x + project(vy, f.decel);
    aim.style.translate = `${clamp(px + size[0] / 2, 0, room2[0]).toFixed(1)}px ${clamp(py + size[1] / 2, 0, room2[1]).toFixed(1)}px`;
    showNext(nearest(px, py));
    return true;
  };

  const measure = () => {
    room2 = [room.clientWidth, room.clientHeight];
    size = [tile.offsetWidth, tile.offsetHeight];
    lo = [PAD, PAD];
    hi = [room2[0] - size[0] - PAD, room2[1] - size[1] - PAD];
    corners = [
      [lo[0], lo[1]],
      [hi[0], lo[1]],
      [lo[0], hi[1]],
      [hi[0], hi[1]],
    ];
    slots.forEach((s, i) => {
      s.style.translate = `${corners[i][0]}px ${corners[i][1]}px`;
    });
  };

  measure();
  sx.hold(corners[corner][0]);
  sy.hold(corners[corner][1]);
  render();
  new ResizeObserver(() => {
    measure();
    if (dragging < 0) run(tick);
  }).observe(room);

  tile.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    tile.setPointerCapture(e.pointerId);
    dragging = e.pointerId;
    stop(tick);
    // 抓住的那一刻它在哪就在哪：在橡皮筋里的话，换回手应当在的位置。
    const c = feel().rubber;
    const [dx, dy] = d();
    raw = [unband(sx.x, lo[0], hi[0], dx, c), unband(sy.x, lo[1], hi[1], dy, c)];
    off = [e.clientX - raw[0], e.clientY - raw[1]];
    sx.hold(sx.x);
    sy.hold(sy.x);
    hand.reset();
    hand.add(e.timeStamp / 1000, raw[0], raw[1]);
    tile.dataset.lifted = "";
    aim.dataset.on = "";
    run(dragTick);
  });

  tile.addEventListener("pointermove", (e) => {
    if (e.pointerId !== dragging) return;
    const c = feel().rubber;
    const [dx, dy] = d();
    for (const m of coalesced(e)) {
      raw = [m.clientX - off[0], m.clientY - off[1]];
      hand.add(m.timeStamp / 1000, raw[0], raw[1]);
    }
    sx.hold(band(raw[0], lo[0], hi[0], dx, c));
    sy.hold(band(raw[1], lo[1], hi[1], dy, c));
    render();
  });

  const drop = (e: PointerEvent) => {
    if (e.pointerId !== dragging) return;
    dragging = -1;
    hand.add(e.timeStamp / 1000, raw[0], raw[1]);
    const f = feel();
    const [vx, vy] = tileVelocity();
    sx.release(vx);
    sy.release(vy);
    corner = nearest(sx.x + project(vx, f.decel), sy.x + project(vy, f.decel));
    delete tile.dataset.lifted;
    delete aim.dataset.on;
    showNext(null);
    run(tick);
  };
  tile.addEventListener("pointerup", drop);
  tile.addEventListener("pointercancel", drop);

  // 键盘：方向键换角。静止时出手起步；正在飞的时候改目标，保留速度。手正拿着它时不理键盘。
  tile.addEventListener("keydown", (e) => {
    if (dragging >= 0) return;
    const col = corner % 2;
    const row = corner >> 1;
    const next: Record<string, number> = {
      ArrowLeft: row * 2,
      ArrowRight: row * 2 + 1,
      ArrowUp: col,
      ArrowDown: 2 + col,
    };
    if (!(e.key in next)) return;
    e.preventDefault();
    if (next[e.key] === corner) {
      // 已经在这一边了还往外推：朝墙踢一脚，被顶一下再回来。
      const push: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      };
      sx.v += push[e.key][0] * NUDGE;
      sy.v += push[e.key][1] * NUDGE;
      run(tick);
      return;
    }
    corner = next[e.key];
    const resting = Math.abs(sx.v) + Math.abs(sy.v) < 5;
    if (resting) {
      const fr = feel().move * boost();
      sx.launch(corners[corner][0], fr);
      sy.launch(corners[corner][1], fr);
    }
    run(tick);
  });
}
