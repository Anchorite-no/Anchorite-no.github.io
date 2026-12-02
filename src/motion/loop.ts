// 全站唯一的帧循环。有东西在动才跑，所有东西都停了循环也停：没人碰的东西不动。

/** 每帧调用一次，`dt` 是秒。返回 false 表示这一个停了，从循环里拿掉。 */
export type Tick = (dt: number) => boolean;

/** 卡顿时一帧最多算这么久：再久就宁可慢一点，不跳一大截。 */
const MAX_DT = 0.25;

const ticks = new Set<Tick>();
let raf = 0;
let last = 0;

/** 让 `tick` 每帧跑，直到它返回 false。同一个函数重复加只算一个。 */
export function run(tick: Tick): void {
  ticks.add(tick);
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

export function stop(tick: Tick): void {
  ticks.delete(tick);
}

function frame(now: number): void {
  const dt = Math.min(Math.max((now - last) / 1000, 0), MAX_DT);
  last = now;
  for (const t of [...ticks]) {
    if (!t(dt)) ticks.delete(t);
  }
  raf = ticks.size ? requestAnimationFrame(frame) : 0;
}
