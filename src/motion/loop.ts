// 全站唯一的帧循环。有东西在动才跑，所有东西都停了循环也停：没人碰的东西不动。

/** 每帧调用一次，`dt` 是秒。返回 false 表示这一个停了，从循环里拿掉。 */
export type Tick = (dt: number) => boolean;

/** 卡顿时一帧最多算这么久：再久就宁可慢一点，不跳一大截。 */
const MAX_DT = 0.25;

const ticks = new Set<Tick>();
let raf = 0;
let last = 0;
/**
 * 刚加进来、还没跑过一帧的：从哪一刻起算。它的第一帧只算加进来以后过去的时间，不算上一帧到它加进来之间的那段：
 * 换页时新的一程在换页那一大段活里加进来，循环要是已经在跑（别的东西在动），上一帧到这一帧隔了几十毫秒，
 * 全算给它，从静止起步的东西第一帧就跳一截（量过：换页那一帧 50 毫秒，标题第一帧挪了 17 像素）。
 */
const born = new Map<Tick, number>();

/** 让 `tick` 每帧跑，直到它返回 false。同一个函数重复加只算一个（已经在跑的照旧接着算）。 */
export function run(tick: Tick): void {
  if (!ticks.has(tick)) born.set(tick, performance.now());
  ticks.add(tick);
  if (!raf) {
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
}

export function stop(tick: Tick): void {
  ticks.delete(tick);
  born.delete(tick);
}

const secs = (ms: number) => Math.min(Math.max(ms / 1000, 0), MAX_DT);

/** 这一帧的时刻（requestAnimationFrame 给的）。 */
let current = 0;

/**
 * 这一帧里，从 `t`（performance.now() 记的）那一刻起过去了多久（秒），不超过这一帧的 `dt`。
 * 一个 tick 管着好几样东西、其中一样这一帧才加进来（上一程还在飞，又换了一页，新从静止起步的那几样）时，它的第一帧用这个。
 */
export function since(t: number, dt: number): number {
  return Math.min(secs(current - t), dt);
}

function frame(now: number): void {
  const dt = secs(now - last);
  last = now;
  current = now;
  for (const t of [...ticks]) {
    const b = born.get(t);
    born.delete(t);
    if (!t(b === undefined ? dt : since(b, dt))) ticks.delete(t);
  }
  raf = ticks.size ? requestAnimationFrame(frame) : 0;
}
