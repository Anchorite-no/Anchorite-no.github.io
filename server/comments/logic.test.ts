import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";
import { allowOrigin, appJwt, callbackPage, ipKey, pageText, parseCookies, RateLimit, safeReturn, scriptJson, toGrant, TtlMap } from "./logic.ts";

const site = "https://example.github.io";
const allowed = [site, "http://localhost:4321"];

test("App 的签名：三段、RS256、用公钥验得过，签发时间往前拨 60 秒、9 分钟后过期", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
  const jwt = appJwt("123", pem, 1_000_000);
  const [h, b, s] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "RS256", typ: "JWT" });
  assert.deepEqual(JSON.parse(Buffer.from(b, "base64url").toString()), { iat: 999_940, exp: 1_000_540, iss: "123" });
  assert.ok(verify("RSA-SHA256", Buffer.from(`${h}.${b}`), publicKey, Buffer.from(s, "base64url")));
});

test("只认博客自己和本地开发的网页", () => {
  assert.equal(allowOrigin(site, allowed), site);
  assert.equal(allowOrigin("http://localhost:4321", allowed), "http://localhost:4321");
  assert.equal(allowOrigin("https://evil.example", allowed), null);
  assert.equal(allowOrigin(undefined, allowed), null);
  assert.equal(allowOrigin(`${site}.evil.example`, allowed), null);
});

test("登录完只能回到认得的网页，# 后面那截去掉", () => {
  assert.equal(safeReturn(`${site}/posts/a/?x=1#comments`, allowed), `${site}/posts/a/?x=1`);
  assert.equal(safeReturn("https://evil.example/posts/a/", allowed), null);
  assert.equal(safeReturn(`${site}@evil.example/`, allowed), null);
  assert.equal(safeReturn("javascript:alert(1)", allowed), null);
  assert.equal(safeReturn("不是网址", allowed), null);
  assert.equal(safeReturn(null, allowed), null);
});

test("cookie：等号后面的值原样，编码过的解开，坏的不出错", () => {
  assert.deepEqual(parseCookies("a=1; cl_state=x%7Cy; b=c=d; =空; bad=%E0"), { a: "1", cl_state: "x|y", b: "c=d", bad: "%E0" });
  assert.deepEqual(parseCookies(undefined), {});
});

test("限频：窗口里最多 limit 次，窗口过了重新数，各人各数", () => {
  const r = new RateLimit(2, 1000);
  assert.equal(r.hit("a", 0), true);
  assert.equal(r.hit("a", 10), true);
  assert.equal(r.hit("a", 20), false);
  assert.equal(r.hit("b", 20), true);
  assert.equal(r.hit("a", 1000), true);
});

test("到时间就忘；拿出来就删", () => {
  const m = new TtlMap<string>(100);
  m.set("k", "v", 0);
  assert.equal(m.get("k", 99), "v");
  assert.equal(m.get("k", 100), undefined);
  m.set("k", "v", 0);
  assert.equal(m.take("k", 50), "v");
  assert.equal(m.take("k", 50), undefined);
});

test("小表里个别的另给过期时间：查不到的记短一点", () => {
  const m = new TtlMap<string | null>(100);
  m.set("在", "v", 0);
  m.set("不在", null, 0, 10);
  assert.equal(m.get("不在", 9), null);
  assert.equal(m.get("不在", 10), undefined, "到它自己的时间就忘");
  assert.equal(m.get("在", 10), "v", "别的照平常的时间");
});

test("GitHub 的回答换成绝对时间；出错的说出错在哪", () => {
  assert.deepEqual(toGrant({ access_token: "t", expires_in: 28800, refresh_token: "r", refresh_token_expires_in: "15811200" }, 1000), {
    token: "t",
    expiresAt: 1000 + 28800_000,
    refresh: "r",
    refreshExpiresAt: 1000 + 15811200_000,
  });
  assert.deepEqual(toGrant({ access_token: "t" }, 5), { token: "t", expiresAt: 0, refresh: "", refreshExpiresAt: 0 });
  assert.equal(toGrant({ error: "bad_verification_code", error_description: "The code passed is incorrect or expired." }, 0), "这次登录的码过期了");
  assert.equal(toGrant({ error: "something_new" }, 0), "GitHub 没给令牌", "没见过的错也不把英文给读者");
  assert.equal(toGrant({}, 0), "GitHub 没给令牌");
});

test("放进 <script> 的 JSON 关不掉标签", () => {
  const s = scriptJson({ x: "</script><script>alert(1)</script>" });
  assert.ok(!s.includes("</script>"));
  assert.deepEqual(JSON.parse(s), { x: "</script><script>alert(1)</script>" });
});

test("登录完的那一页：令牌只交给认得的来源；出错时交回文章页（知道来源时）、也在原地说清楚；什么都没带就安静回去", () => {
  const ok = callbackPage({ origin: site, back: `${site}/posts/a/`, grant: { token: "t", expiresAt: 0, refresh: "", refreshExpiresAt: 0 }, code: "c" });
  assert.ok(ok.includes(`"origin":"${site}"`));
  assert.ok(ok.includes("postMessage({ anchoriteLogin: o.grant }, o.origin)"));
  const bad = callbackPage({ origin: site, back: `${site}/posts/a/`, error: "<b>坏</b>" });
  assert.ok(bad.includes("没登录上"));
  assert.ok(!bad.includes("<b>坏</b>"), "错误文字不能当成 HTML");
  assert.ok(callbackPage({ origin: site, back: site, sure: true, error: "x" }).includes("anchoriteLogin: { error: o.error }"));
  assert.ok(callbackPage({ origin: site, back: `${site}/posts/a/` }).includes("location.replace(o.back);"));
  // 整页去登录的带着码回文章：前端按这个名字认（src/site/comments/api.ts 的 resume）。
  assert.ok(callbackPage({ origin: site, back: `${site}/posts/a/`, code: "c" }).includes('location.replace(o.back + "#comments-login=" + encodeURIComponent(o.code));'));
  assert.equal(ok.match(/window\.close\(\)/g)?.length, 1, "窗口由收到消息的文章页来关；自己只在读者点「回到文章」时关");
  // 页面里的脚本能编译（只编译不运行）。
  for (const page of [ok, bad]) new Function(/<script>([\s\S]*)<\/script>/.exec(page)![1]);
});

test("文章页的字：去掉标签、脚本、样式，解开实体，空白全去掉", () => {
  const html = `<style>p{}</style><p>弹簧的<b>状态</b>&nbsp;就是 &lt;动画&gt; 的进度&#65281;&#x4e00;</p>
<script>var s = "不算";</script><template>也不算</template><span class="katex"><math><annotation>x^2</annotation></math><span aria-hidden="true">x2</span></span>`;
  assert.equal(pageText(html), "弹簧的状态就是<动画>的进度！一x^2x2");
  assert.equal(pageText("&bogus; &#0; &amp;"), "&bogus;&#0;&");
});

test("限频认的地址：IPv4 整个，IPv6 前 64 位（同一个 /64 换着末尾也是同一个），映射的 IPv4 当 IPv4", () => {
  assert.equal(ipKey("1.2.3.4"), "1.2.3.4");
  assert.equal(ipKey("::ffff:1.2.3.4"), "1.2.3.4");
  assert.equal(ipKey("2001:db8:1:2:aaaa::1"), "2001:db8:1:2::/64");
  assert.equal(ipKey("2001:db8:1:2:bbbb:cccc:dddd:eeee"), "2001:db8:1:2::/64");
  assert.equal(ipKey("2001:db8::5"), "2001:db8:0:0::/64");
  assert.notEqual(ipKey("2001:db8:1:3::1"), ipKey("2001:db8:1:2::1"));
});

test("限频的表满了丢掉最早的：换着地址来表不会一直长，新来的真读者也不会被拒", () => {
  const r = new RateLimit(1, 1000, 2);
  assert.ok(r.hit("a", 0));
  assert.ok(r.hit("b", 0));
  assert.ok(!r.hit("a", 5));
  // 满了：c 照样收，丢掉最早记下的 a，a 又能点一次（宁可放过一下）。
  assert.ok(r.hit("c", 10));
  assert.ok(r.hit("a", 20));
  assert.ok(!r.hit("a", 30));
});
