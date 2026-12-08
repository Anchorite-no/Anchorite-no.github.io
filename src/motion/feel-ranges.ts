// 每个手感参数能调到多小、多大。实验室的滑块按它画（src/lab/params.ts）；读这台电脑上存着的手感时也按它夹住
// （src/site/saved-feel.ts）：存的东西可能是旧版本留下的，也可能被改坏了。

import type { Feel } from "./feel.ts";
import { MAX_PACE } from "./spring.ts";

export type Ranges = Partial<Record<keyof Feel, { min: number; max: number }>>;

export const RANGES: Record<keyof Feel, { min: number; max: number }> = {
  move: { min: 1, max: 8 },
  calm: { min: 1, max: 8 },
  tap: { min: 2, max: 16 },
  aim: { min: 0, max: 0.15 },
  sink: { min: 0.88, max: 1 },
  float: { min: 1, max: 1.06 },
  lift: { min: 1, max: 1.12 },
  bounce: { min: 0.2, max: 1 },
  decel: { min: 0.99, max: 0.999 },
  rubber: { min: 0.2, max: 1 },
  paceFrom: { min: 40, max: 600 },
  paceMax: { min: 1, max: MAX_PACE },
};
