---
title: 示例：Markdown 能写什么
description: 测试用的草稿，把这个站认的 Markdown 写法都排一遍，也当写文章时的速查。
date: 2026-12-03
tags: [示例]
draft: true
---

这一篇只在本地开发服务器上出现，用来检查每一种写法排出来什么样。每一节先给写法，再给效果。

## 行内

```md
**粗体**、*斜体*、~~删除线~~、`行内代码`、==高亮==、<kbd>Ctrl</kbd> + <kbd>F</kbd>、H<sub>2</sub>O、E = mc<sup>2</sup>
```

**粗体**、*斜体*、~~删除线~~、`行内代码`、==高亮==、<kbd>Ctrl</kbd> + <kbd>F</kbd>、H<sub>2</sub>O、E = mc<sup>2</sup>。

高亮里可以套别的格式：==**加粗的高亮**和 `代码`==。写比较式不会被吃掉：a == b。

English text sits in a serif face: *The quick brown fox jumps over the lazy dog*, 0123456789.

链接：[实验室](/lab)，或者直接贴网址 https://example.com 。

## 提示块

```md
> [!NOTE]
> 说明：读的时候顺手要知道的事。

> [!TIP] 自己写标题
> 标题写在同一行后面。

> [!WARNING]- 收起来的
> 标记后面跟一个 `-` 就收着，`+` 是默认打开。
```

> [!NOTE]
> 说明：读的时候顺手要知道的事。

> [!TIP] 自己写标题
> 标题写在同一行后面。

> [!IMPORTANT]
> 重要：不知道就会出问题的事。

> [!WARNING]
> 注意：要小心的地方。

> [!CAUTION]
> 警告：做了会有坏后果。

> [!WARNING]- 收起来的
> 标记后面跟一个 `-` 就收着，`+` 是默认打开。
>
> 里面可以放好几段、列表、代码：
>
> - 一
> - 二

普通的引用照旧：

> 同一个东西不换人。

## 列表

1. 有序
2. 列表
   - 套一层
   - 再一项

- [x] 做完的
- [ ] 没做完的

术语
: 定义列表：术语一行，下一行冒号开头写解释。

弹簧
: 只有一个旋钮，频率。
: 阻尼固定在临界值。

## 表格

| 手感 | 频率 | 用在哪 |
| :-- | --: | :-: |
| 位置 | 3.0 Hz | 标题、日期飞过去 |
| 颜色 | 2.6 Hz | 悬停、按下的底色 |
| 按下 | 6.0 Hz | 按下去那一下 |
| 公式 | $\omega = 2\pi f$ | `spring.ts` |

## 脚注

正文里点一个脚注[^1]，可以有好几个[^long]，同一个也可以引用两次[^1]。

[^1]: 脚注排在页底，一条线隔开。
[^long]: 长一点的脚注也行，**格式**照常。

## 图片

```md
![替代文字](./sample-markdown/hills.jpg "引号里的标题会变成图注")
```

![几层远山和一个太阳](./sample-markdown/hills.jpg "引号里的标题会变成图注")

## 代码

````md
```ts title="spring.ts" showLineNumbers {3}
…
```
````

```ts title="spring.ts" showLineNumbers {3}
export function step(s: Spring, target: number, freq: number, dt: number): void {
  const w = 2 * Math.PI * freq;
  s.v += (w * w * (target - s.x) - 2 * w * s.v) * dt;
  s.x += s.v * dt;
}
```

行尾写注释也能标：`// [!code ++]`、`// [!code --]`、`// [!code highlight]`、`// [!code focus]`。

```ts
const freq = 2.6; // [!code --]
const freq = 3.0; // [!code ++]
const zeta = 1; // [!code highlight]
```

```ts
const a = 1;
const b = 2; // [!code focus]
const c = 3;
```

`/词/` 高亮某个词：

```ts /target/
s.v += w * w * (target - s.x);
```

diff 语言本身：

```diff
- const freq = 2.6;
+ const freq = 3.0;
```

太长的行默认横着滚。要横着滚的代码块，右上角有一个「自动换行」的开关，只管这一块：折下来的接着的那几截往里缩两格，行号只在一行的开头。打印时一律折行。

```ts title="route.ts" showLineNumbers {3}
export function shouldHandle(click: ClickInfo, link: LinkInfo, here: string): URL | null {
  const message = "这一行很长很长，用来看折行以后接着的那几截怎么缩进、行号是不是只在第一截上、高亮的底色是不是铺满每一截。";
  const url = "https://example.com/a/very/long/path/that/does/not/have/any/spaces/in/it/so/it/must/break/anywhere/at/all";
  return null;
}
```

```ts
const note = "没有标题的代码块，开关压在第一行的右头：第一行右边多留出开关的宽，折下来以后最后几个字也不在它底下。"; // [!code ++]
const short = 1;
```

## 图

````md
```mermaid
graph LR
  …
```
````

图在构建时就画成了 SVG，读者那边不用跑脚本；图里的字是真的字，`Ctrl F` 搜得到。

```mermaid
graph LR
  A[列表里的标题] -->|点开| B(文章页的大标题)
  B --> C{读完了吗}
  C -->|回去| A
  C -->|没有| D[接着读]
```

```mermaid
sequenceDiagram
  读者->>路由: 点一篇文章
  路由->>路由: 预取、解析
  路由-->>读者: 换页，标题飞过去
```

```mermaid
stateDiagram-v2
  [*] --> 静止
  静止 --> 跟手: 按下
  跟手 --> 回弹: 松手
  回弹 --> 静止: 停下
  回弹 --> 跟手: 又按住
```

画不了的图（这里只认流程图、状态图、时序图、类图、ER 图和 xychart）：

```mermaid
pie title 比例
  "甲" : 40
  "乙" : 60
```

## 公式

行内公式里的分数：分子分母和外面的字一样大，贴着分数线排：橡皮筋 $f(x) = \left(1 - \frac{1}{cx/d + 1}\right) d$。行内的 `\left( \right)` 一律按普通括号排（会长大的括号在行内太挤），分数套分数也一样：$\left(1 + \frac{\frac{a}{b}}{c}\right)$。化学式 $\ce{H2O}$、$\ce{1/2 O2}$。上标里的分数写成斜杠更清楚：$e^{-x^2/2}$（写成 `\frac` 会叠成很小的两层）。想要 TeX 原来那种小分数写 `\tfrac`：$\tfrac{1}{2}$；想要按独立公式的样式排写 `\dfrac`：$\dfrac{1}{2}$。

独立公式照 TeX 的规矩排，括号按里面的高矮长大：

$$
\ddot{x} = \omega^2 (T - x) - 2 \omega \dot{x}, \qquad \omega = 2 \pi f
$$

$$
f(x) = \left(1 - \frac{1}{cx/d + 1}\right) d
$$

## 折叠

<details>
<summary>点开看</summary>

里面照常写 **Markdown**。

</details>

## 分隔线

上面

---

下面
