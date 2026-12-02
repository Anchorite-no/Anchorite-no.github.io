import type { Feel } from "../motion/feel.ts";
import { MAX_PACE } from "../motion/spring.ts";

export interface Param {
  key: keyof Feel;
  label: string;
  min: number;
  max: number;
  step: number;
  fmt: (v: number) => string;
}

const hz = (v: number) => `${v.toFixed(1)} Hz`;
/** 缩放比例写成相对原大小的增减：0.96 是 -4.0%。 */
const pct = (v: number) => `${v >= 1 ? "+" : ""}${((v - 1) * 100).toFixed(1)}%`;

export const GROUPS: { name: string; params: Param[] }[] = [
  {
    name: "快慢",
    params: [
      { key: "move", label: "位置", min: 1, max: 8, step: 0.1, fmt: hz },
      { key: "calm", label: "颜色", min: 1, max: 8, step: 0.1, fmt: hz },
      { key: "tap", label: "按下", min: 2, max: 16, step: 0.5, fmt: hz },
      { key: "aim", label: "瞄准点", min: 0, max: 0.15, step: 0.005, fmt: (v) => `${Math.round(v * 1000)} ms` },
    ],
  },
  {
    name: "远近与回弹",
    params: [
      { key: "sink", label: "按下", min: 0.88, max: 1, step: 0.005, fmt: pct },
      { key: "float", label: "悬停", min: 1, max: 1.06, step: 0.005, fmt: pct },
      { key: "lift", label: "拿起", min: 1, max: 1.12, step: 0.005, fmt: pct },
      { key: "bounce", label: "阻尼比", min: 0.2, max: 1, step: 0.01, fmt: (v) => v.toFixed(2) },
    ],
  },
  {
    name: "甩出",
    params: [{ key: "decel", label: "减速率", min: 0.99, max: 0.999, step: 0.0005, fmt: (v) => v.toFixed(4) }],
  },
  {
    name: "橡皮筋",
    params: [{ key: "rubber", label: "系数", min: 0.2, max: 1, step: 0.01, fmt: (v) => v.toFixed(2) }],
  },
  {
    name: "跟手",
    params: [
      { key: "paceFrom", label: "起点", min: 40, max: 600, step: 10, fmt: (v) => `${v} px/s` },
      { key: "paceMax", label: "上限", min: 1, max: MAX_PACE, step: 1, fmt: (v) => `${v}×` },
    ],
  },
];
