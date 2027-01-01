// Alerts run on the server, so they keep firing while the browser tab is closed (as long as the
// app is running). An alert is a condition in the same format the strategy tester uses:
//
// { symbol: 'BINANCE:BTCUSDT', tf: '1h', left: 'close', op: 'crossesAbove', right: 100000,
//   indicators: {}, trigger: 'once' | 'oncePerBar' | 'oncePerBarClose', webhook: 'https://...',
//   message: 'BTC broke 100k' }
//
// Give `watchlist: 'Main'` instead of a symbol and the alert checks every symbol on that list
// (read fresh each time, so edits to the list count). "Only once" then means once per symbol.

import { getCandles } from "./providers.js";
import { barsFor } from "./futures.js";
import { withFutures } from "../lib/futures.js";
import { conditionFn } from "../lib/backtest.js";
import * as store from "./store.js";

const ONLINE = undefined === "1";
const MAX_ALERTS = 20, MAX_LIST_SYMBOLS = 50; // per person, online
// One set of alerts per person (just one set on your own computer).
const boxes = new Map();
function box() {
  const id = store.userId();
  if (!boxes.has(id)) boxes.set(id, { alerts: store.read("alerts", []), log: store.read("alert-log", []), running: null });
  return boxes.get(id);
}
// Forget what's in memory and read the saved alerts again (another tab of the GitHub version changed them).
export const reload = () => boxes.clear();
let listeners = new Set();
let timer = null;

export const list = () => box().alerts;
export const history = () => box().log;
export function onFire(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const save = () => store.write("alerts", box().alerts);
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const OPS = [">", "<", ">=", "<=", "crossesAbove", "crossesBelow", "crosses"];
// A short synthetic series is enough to check that every operand and indicator in a rule exists.
// Made-up bars (with made-up futures data) to try a new alert's conditions on.
const PROBE = withFutures(Array.from({ length: 300 }, (_, t) => {
  const c = 100 + 10 * Math.sin(t / 7);
  return { time: t * 60, open: c - 1, high: c + 2, low: c - 2, close: c, volume: 1000 + t };
}), { funding: { points: [[0, 0.0001]] }, oi: { points: [[0, 1000]] } });

// Up to five conditions (TradingView's multi-condition alerts); `match` says whether all or any
// must hold. Older alerts with a single left/op/right still work.
export const conditionsOf = (a) =>
  Array.isArray(a.conditions) && a.conditions.length ? a.conditions : [{ left: a.left, op: a.op, right: a.right }];

// Online, a webhook is a request the server makes, so it may only go to well-known chat services,
// never to an address on the server's own network.
const WEBHOOK_HOSTS = ["discord.com", "discordapp.com", "hooks.slack.com", "api.telegram.org"];
export function checkWebhook(url) {
  if (!/^https?:\/\/\S+$/i.test(String(url || ""))) throw bad("Webhook must be an http(s) URL");
  if (!ONLINE) return;
  const u = new URL(url);
  if (u.protocol !== "https:" || u.port || !WEBHOOK_HOSTS.includes(u.hostname))
    throw bad("Online, webhooks can only go to Discord, Slack or Telegram");
}

function validate(a) {
  if (a.watchlist !== undefined && (typeof a.watchlist !== "string" || !a.watchlist))
    throw bad("watchlist must be the name of one of your watchlists");
  if (!a.watchlist && (!a.symbol || typeof a.symbol !== "string")) throw bad("An alert needs a symbol or a watchlist");
  const conds = conditionsOf(a);
  if (conds.length > 5) throw bad("An alert can have up to 5 conditions");
  if (!["all", "any"].includes(a.match || "all")) throw bad('match must be "all" or "any"');
  if (a.webhook) checkWebhook(a.webhook);
  for (const c of conds) {
    if (c.right === undefined || c.right === null || c.right === "")
      throw bad("An alert needs something to compare against");
    if (!OPS.includes(c.op)) throw bad(`Unknown operator "${c.op}". Use one of ${OPS.join(", ")}`);
    try {
      conditionFn(PROBE, a.indicators || {})(c)(299);
    } catch (e) {
      throw bad(e.message);
    }
  }
}

export function add(input) {
  if (!input || typeof input !== "object") throw bad("Send the alert as a JSON object");
  const a = {
    id: crypto.randomUUID(),
    symbol: input.watchlist ? "" : input.symbol,
    watchlist: input.watchlist || undefined,
    tf: input.tf || "1m",
    left: input.left ?? input.conditions?.[0]?.left ?? "close",
    op: input.op || input.conditions?.[0]?.op || "crossesAbove",
    right: input.right ?? input.conditions?.[0]?.right,
    conditions: Array.isArray(input.conditions) ? input.conditions : undefined,
    match: input.match || "all",
    indicators: input.indicators || {},
    trigger: input.trigger || "once",
    webhook: input.webhook || "",
    message: input.message || "",
    active: true,
    createdAt: new Date().toISOString(),
    lastBar: null,
    fired: 0,
  };
  validate(a);
  if (ONLINE && list().length >= MAX_ALERTS) throw bad(`You can have up to ${MAX_ALERTS} alerts`);
  list().push(a);
  save();
  return a;
}

export function update(id, patch) {
  const a = list().find((x) => x.id === id);
  if (!a) throw bad("No such alert", 404);
  validate({ ...a, ...patch });
  Object.assign(a, patch, { id });
  save();
  return a;
}

export function remove(id) {
  box().alerts = list().filter((a) => a.id !== id);
  save();
}

export function describe(a, symbol = a.symbol) {
  const ops = {
    ">": "is above",
    "<": "is below",
    ">=": "is at or above",
    "<=": "is at or below",
    crossesAbove: "crosses above",
    crossesBelow: "crosses below",
    crosses: "crosses",
  };
  const name = (o) => (o && typeof o === "object" && o.line ? "your drawn line" : o);
  const parts = conditionsOf(a).map((c) => `${name(c.left)} ${ops[c.op] || c.op} ${name(c.right)}`);
  if (a.message) return a.watchlist ? `${symbol}: ${a.message}` : a.message;
  return `${symbol} ${a.tf}: ${parts.join(a.match === "any" ? " or " : " and ")}`;
}

async function sendWebhook(url, text, payload) {
  checkWebhook(url);
  let body;
  const host = new URL(url).host;
  if (host.includes("discord")) body = { content: text };
  else if (host.includes("slack.com")) body = { text };
  else if (host.includes("telegram.org")) body = { text };
  else body = { text, content: text, ...payload };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: ONLINE ? "error" : "follow",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Webhook returned HTTP ${res.status}`);
}

async function fire(a, bar, price, symbol = a.symbol) {
  const text = `Alert: ${describe(a, symbol)} (price ${price})`;
  const event = {
    id: crypto.randomUUID(),
    alertId: a.id,
    symbol,
    tf: a.tf,
    text,
    price,
    barTime: bar.time,
    at: new Date().toISOString(),
  };
  a.fired += 1;
  a.lastFiredAt = event.at;
  if (a.trigger === "once" && !a.watchlist) a.active = false;
  if (a.webhook) {
    try {
      await sendWebhook(a.webhook, text, { alert: a, event });
      event.webhook = "sent";
    } catch (e) {
      event.webhook = `failed: ${e.message}`;
    }
  }
  const b = box();
  b.log = [event, ...b.log].slice(0, 500);
  store.write("alert-log", b.log);
  for (const fn of listeners) fn(event);
}

// One evaluation at a time: the timer and a manual "check now" must not both fire a "once" alert.
export function evaluate() {
  const b = box();
  b.running ||= evaluateOnce().finally(() => {
    b.running = null;
  });
  return b.running;
}

async function evaluateOnce() {
  const active = list().filter((a) => a.active);
  const lists = store.read("state", {}).watchlists || {};
  const groups = new Map();
  for (const a of active) {
    for (const symbol of a.watchlist ? [...new Set(lists[a.watchlist] || [])].slice(0, ONLINE ? MAX_LIST_SYMBOLS : Infinity) : [a.symbol]) {
      const k = `${symbol}|${a.tf}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(a);
    }
  }
  for (const [k, group] of groups) {
    const [symbol, tf] = k.split("|");
    let bars;
    try {
      // drawn lines are counted in candles, so load enough to reach back to their points
      const drawn = group.some((a) => conditionsOf(a).some((c) => c.left?.line || c.right?.line));
      ({ candles: bars } = await getCandles(symbol, tf, drawn ? 3000 : 400));
    } catch {
      continue;
    }
    if (bars.length < 3) continue;
    for (const a of group) {
      try {
        const make = conditionFn(await barsFor(symbol, tf, bars, a.indicators), a.indicators);
        const tests = conditionsOf(a).map((c) => make(c));
        const test = (k) => (a.match === "any" ? tests.some((t) => t(k)) : tests.every((t) => t(k)));
        const i =
          a.trigger === "oncePerBarClose" ? bars.length - 2 : bars.length - 1;
        const bar = bars[i];
        if (a.watchlist) {
          a.lastBars ||= {};
          if (a.trigger === "once" ? symbol in a.lastBars : a.lastBars[symbol] === bar.time) continue;
          if (!test(i)) continue;
          a.lastBars[symbol] = bar.time;
          await fire(a, bar, bar.close, symbol);
          continue;
        }
        if (!a.active) continue;
        if (a.trigger !== "once" && a.lastBar === bar.time) continue;
        if (test(i)) {
          a.lastBar = bar.time;
          await fire(a, bar, bar.close);
        }
      } catch (e) {
        a.error = e.message;
      }
    }
  }
  save();
}

// `people` lists whose alerts to check; on your own computer that's just you.
export function start(intervalMs = 15000, people = () => [""]) {
  if (timer) return;
  const all = async () => {
    for (const id of people()) await store.withUser(id, evaluate).catch(() => {});
  };
  const tick = () =>
    all()
      .catch(() => {})
      .finally(() => {
        timer = setTimeout(tick, intervalMs);
      });
  timer = setTimeout(tick, 2000);
}

export function stop() {
  clearTimeout(timer);
  timer = null;
}
