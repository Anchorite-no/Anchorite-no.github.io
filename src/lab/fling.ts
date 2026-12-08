// 甩出去：方块一比一跟手；松手时按速度投影出它会停在哪，落到最近的角，带着手的速度飞过去。
// 拖出房间有橡皮筋；飞的时候伸手抓住，它就停在手里，不跳。拖着的时候，它要去的那个角先亮起来。

import { boost, feel, NUDGE, ROOM } from "../motion/feel.ts";
import { run } from "../motion/loop.ts";
import { project } from "../motion/rubber.ts";
import { Spring } from "../motion/spring.ts";
import { clamp, q, qa } from "./dom.ts";
import { grip, PUSH } from "./drag.ts";

/** 方块离房间四边的距离。 */
const PAD = 16;

export function initFling(root: ParentNode): void {
  const room = q("[data-room]", root);
  const tile = q("[data-tile]", room);
  const aim = q("[data-aim]", room);
  const slots = qa("[data-slot]", room);

  const sx = new Spring();
  const sy = new Spring();
  let corners: [number, number][] = [];
  let lo = [0, 0];
  let hi = [0, 0];
  let room2 = [0, 0];
  let size = [0, 0];
  let corner = 3;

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

  const showNext = (i: number | null) => {
    slots.forEach((s, j) => {
      if (j === i) s.dataset.next = "";
      else delete s.dataset.next;
    });
  };

  // 拖着的时候每帧都量一次手：手停住了，速度要回到 0，预告也要跟着变。
  const dragTick = (): boolean => {
    if (!drag.held()) return false;
    drag.sample(performance.now() / 1000);
    const f = feel();
    const [vx, vy] = drag.velocity();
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
    if (!drag.held()) run(tick);
  }).observe(room);

  const drag = grip(tile, sx, sy, (i) => [lo[i], hi[i], d()[i]], {
    tick,
    render,
    grab: () => {
      aim.dataset.on = "";
      run(dragTick);
    },
    drop: ([vx, vy]) => {
      const f = feel();
      corner = nearest(sx.x + project(vx, f.decel), sy.x + project(vy, f.decel));
      delete aim.dataset.on;
      showNext(null);
      run(tick);
    },
  });

  // 键盘：方向键换角。静止时出手起步；正在飞的时候改目标，保留速度。手正拿着它时不理键盘。
  tile.addEventListener("keydown", (e) => {
    if (drag.held()) return;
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
      sx.v += PUSH[e.key][0] * NUDGE;
      sy.v += PUSH[e.key][1] * NUDGE;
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
