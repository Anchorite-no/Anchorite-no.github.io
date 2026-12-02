---
title: 示例：代码和公式
description: 测试用的草稿，看代码高亮和数学公式排出来什么样。
date: 2026-12-01
tags: [示例]
draft: true
---

这是一篇测试用的草稿，只在本地开发服务器上出现，构建发布时不会带上。它用来检查正文、代码块和公式的排版。

## 代码

弹簧每一帧往目标走一小步，阻尼钉在临界值：

```ts
export function step(s: Spring, target: number, freq: number, dt: number): void {
  const w = 2 * Math.PI * freq;
  s.v += (w * w * (target - s.x) - 2 * w * s.v) * dt;
  s.x += s.v * dt;
}
```

行内代码长这样：`zeta = 1`。

## 公式

临界阻尼的弹簧满足

$$
\ddot{x} = \omega^2 (T - x) - 2 \omega \dot{x}, \qquad \omega = 2 \pi f
$$

橡皮筋是 $f(x) = \left(1 - \frac{1}{cx/d + 1}\right) d$，拉得越远越沉。

## 列表和引用

- 按下的同一帧就有变化
- 到了边界有阻力
- 动到一半随时可以掉头

> 同一个东西不换人。
