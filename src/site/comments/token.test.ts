import assert from "node:assert/strict";
import { test } from "node:test";
import { refreshGone, tokenFresh, TOKEN_MARGIN } from "./token.ts";

const NOW = 1_000_000_000;

test("令牌：不过期的一直能用，离过期还远能用，快过期、过期了都要换", () => {
  assert.equal(tokenFresh({ expiresAt: 0, refresh: "", refreshExpiresAt: 0 }, NOW), true);
  assert.equal(tokenFresh({ expiresAt: NOW + TOKEN_MARGIN + 1, refresh: "r", refreshExpiresAt: 0 }, NOW), true);
  assert.equal(tokenFresh({ expiresAt: NOW + TOKEN_MARGIN, refresh: "r", refreshExpiresAt: 0 }, NOW), false);
  assert.equal(tokenFresh({ expiresAt: NOW - 1, refresh: "r", refreshExpiresAt: 0 }, NOW), false);
});

test("续期令牌：没有、过期了就只能重新登录；不过期（0）、还没到期的还能换", () => {
  assert.equal(refreshGone({ expiresAt: NOW, refresh: "", refreshExpiresAt: NOW + 1 }, NOW), true);
  assert.equal(refreshGone({ expiresAt: NOW, refresh: "r", refreshExpiresAt: NOW - 1 }, NOW), true);
  assert.equal(refreshGone({ expiresAt: NOW, refresh: "r", refreshExpiresAt: NOW }, NOW), false);
  assert.equal(refreshGone({ expiresAt: NOW, refresh: "r", refreshExpiresAt: 0 }, NOW), false);
});
