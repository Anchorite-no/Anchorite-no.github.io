// 示波器：把小球走过的位置和速度画出来。只在小球动的时候往前走，小球停了它也停。

interface Sample {
  t: number;
  x: number;
  v: number;
  goal: number;
}

const GAP = 14;

export class Trace {
  /** 位置的量程（像素）。 */
  range = 1;
  /** 画多长一段时间（秒，只算在动的时间）。 */
  span = 2.4;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private samples: Sample[] = [];
  private t = 0;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private colors = { accent: "", ink: "", muted: "", line: "", font: "" };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("画不了 canvas");
    this.ctx = ctx;
    this.readColors();
    new ResizeObserver(() => this.resize()).observe(canvas);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      this.readColors();
      this.draw();
    });
  }

  push(dt: number, x: number, v: number, goal: number): void {
    this.t += dt;
    this.samples.push({ t: this.t, x, v, goal });
    const from = this.t - this.span - 0.2;
    while (this.samples.length > 2 && this.samples[1].t < from) this.samples.shift();
    this.draw();
  }

  private readColors(): void {
    const cs = getComputedStyle(this.canvas);
    const v = (name: string) => cs.getPropertyValue(name).trim();
    this.colors = {
      accent: v("--accent"),
      ink: v("--ink"),
      muted: v("--muted"),
      line: v("--line"),
      font: `500 12px ${v("--font-sans")}`,
    };
  }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.round(r.width * this.dpr);
    this.canvas.height = Math.round(r.height * this.dpr);
    this.draw();
  }

  private draw(): void {
    const { ctx, w, h, samples, colors } = this;
    if (!w || !h) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const ph = Math.round((h - GAP) * 0.6);
    const vh = h - GAP - ph;
    const v0 = ph + GAP;
    const tx = (t: number) => w - ((this.t - t) / this.span) * w;
    const py = (x: number) => 6 + (1 - x / Math.max(this.range, 1)) * (ph - 12);
    let vmax = 1;
    for (const s of samples) vmax = Math.max(vmax, Math.abs(s.v));
    vmax *= 1.15;
    const vy = (v: number) => v0 + vh / 2 - (v / vmax) * (vh / 2 - 4);

    // 两条带子的底线：位置带的底、速度带的零。
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.line;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(ph) + 0.5);
    ctx.lineTo(w, Math.round(ph) + 0.5);
    ctx.moveTo(0, Math.round(vy(0)) + 0.5);
    ctx.lineTo(w, Math.round(vy(0)) + 0.5);
    ctx.stroke();

    ctx.font = colors.font;
    ctx.fillStyle = colors.muted;
    ctx.textBaseline = "top";
    ctx.fillText("位置", 0, 2);
    ctx.fillText("速度", 0, v0);

    if (samples.length < 2) return;

    // 目标：一级一级的台阶。
    ctx.save();
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = colors.muted;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.moveTo(tx(samples[0].t), py(samples[0].goal));
    for (let i = 1; i < samples.length; i++) {
      ctx.lineTo(tx(samples[i].t), py(samples[i - 1].goal));
      ctx.lineTo(tx(samples[i].t), py(samples[i].goal));
    }
    ctx.stroke();
    ctx.restore();

    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    samples.forEach((s, i) => (i ? ctx.lineTo(tx(s.t), py(s.x)) : ctx.moveTo(tx(s.t), py(s.x))));
    ctx.stroke();

    ctx.strokeStyle = colors.ink;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    samples.forEach((s, i) => (i ? ctx.lineTo(tx(s.t), vy(s.v)) : ctx.moveTo(tx(s.t), vy(s.v))));
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}
