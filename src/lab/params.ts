import type { Feel } from "../motion/feel.ts";
import { RANGES } from "../motion/feel-ranges.ts";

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

/** 一个滑块：范围取自 src/motion/feel-ranges.ts，这里只管它叫什么、一格多大、数怎么写。 */
const param = (key: keyof Feel, label: string, step: number, fmt: (v: number) => string): Param => ({ key, label, ...RANGES[key], step, fmt });

export const GROUPS: { name: string; params: Param[] }[] = [
  {
    name: "快慢",
    params: [
      param("move", "位置", 0.1, hz),
      param("calm", "颜色", 0.1, hz),
      param("tap", "按下", 0.5, hz),
      param("aim", "瞄准点", 0.005, (v) => `${Math.round(v * 1000)} ms`),
    ],
  },
  {
    name: "远近与回弹",
    params: [
      param("sink", "按下", 0.005, pct),
      param("float", "悬停", 0.005, pct),
      param("lift", "拿起", 0.005, pct),
      param("bounce", "阻尼比", 0.01, (v) => v.toFixed(2)),
    ],
  },
  {
    name: "甩出",
    params: [param("decel", "减速率", 0.0005, (v) => v.toFixed(4))],
  },
  {
    name: "橡皮筋",
    params: [param("rubber", "系数", 0.01, (v) => v.toFixed(2))],
  },
  {
    name: "跟手",
    params: [param("paceFrom", "起点", 10, (v) => `${v} px/s`), param("paceMax", "上限", 1, (v) => `${v}×`)],
  },
];
