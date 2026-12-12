// ============================================================
// background.js — 定期アップデートチェック
// 新版があれば拡張アイコンに赤バッジ「新」を表示する
// （Lemurがservice worker非対応でも本体機能には影響しません）
// ============================================================

const PRESETS = ["http://100.93.41.106:3999", "http://localhost:3999"];

function cmpVer(a, b) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

async function ping(url) {
  try {
    const r = await fetch(`${url}/version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

async function checkAndBadge() {
  const stored = await chrome.storage.local.get(["serverUrl"]);
  const candidates = [...new Set([stored.serverUrl, ...PRESETS].filter(Boolean))];
  const current = chrome.runtime.getManifest().version;
  for (const url of candidates) {
    const info = await ping(url.replace(/\/+$/, ""));
    if (info && info.version) {
      if (cmpVer(info.version, current) > 0) {
        chrome.action.setBadgeText({ text: "新" });
        chrome.action.setBadgeBackgroundColor({ color: "#b71c1c" });
      } else {
        chrome.action.setBadgeText({ text: "" });
      }
      return;
    }
  }
  // サーバー不達時はバッジを触らない（オフラインで消えないように空にする）
  chrome.action.setBadgeText({ text: "" });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("updateCheck", { periodInMinutes: 360 });
  checkAndBadge();
});
chrome.runtime.onStartup.addListener(checkAndBadge);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "updateCheck") checkAndBadge();
});

// ============================================================
// ウルスタ連携（v1.23.0〜）
// 国際郵便の宛先（名前・郵便番号）からウルスタの未発送注文を探し、
// 発送準備画面で入力した「実重量」を返す。
// ウルスタにログイン中のブラウザのCookieでAPIを読むだけ（書き込みはしない）。
// ============================================================
const URUSTA_URLS = ["http://localhost:3000", "http://127.0.0.1:3000"];

function normKey(s) {
  return (s || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]/g, "");
}
function nameTokens(s) {
  return (s || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length >= 2);
}

function scoreOrder(o, want) {
  let score = 0;
  const p1 = normKey(o.ship_postal), p2 = normKey(want.postal);
  if (p1 && p2 && p1 === p2) score += 2;
  const n1 = normKey(o.buyer_name), n2 = normKey(want.name);
  if (n1 && n2 && n1 === n2) score += 2;
  else {
    const a = nameTokens(o.buyer_name), b = new Set(nameTokens(want.name));
    const hit = a.filter(t => b.has(t)).length;
    if (hit >= 2) score += 2; else if (hit === 1) score += 1;
  }
  return score;
}

async function findUrustaWeight(want) {
  let lastErr = "ウルスタに接続できません（起動していますか？）";
  for (const base of URUSTA_URLS) {
    let res;
    try {
      res = await fetch(`${base}/api/orders?status=all`, { credentials: "include", cache: "no-store" });
    } catch (_) { continue; }
    if (res.status === 401) { lastErr = "ウルスタにログインしていません"; continue; }
    if (!res.ok) { lastErr = `ウルスタAPIエラー (${res.status})`; continue; }
    const data = await res.json();
    const items = (data.items || []).filter(o => !o.shipped && !o.cancelled);
    const all = items.map(o => ({ o, s: scoreOrder(o, want) }));
    // 郵便番号＋名前の一部以上で一致。無ければ「名前が完全一致」だけでも可
    let scored = all.filter(x => x.s >= 3);
    if (!scored.length) {
      scored = all.filter(x => normKey(x.o.buyer_name) && normKey(x.o.buyer_name) === normKey(want.name));
    }
    scored.sort((x, y) => y.s - x.s || String(y.o.sale_date).localeCompare(String(x.o.sale_date)));
    if (!scored.length) return { ok: false, error: "ウルスタに一致する未発送の注文がありません" };
    const best = scored.filter(x => x.s === scored[0].s);
    // 実重量が入っている注文を優先（無ければ商品名だけ返す）
    const withWeight = best.filter(x => Number(x.o.actual_weight_g) > 0);
    const o = (withWeight[0] || best[0]).o;
    const w = Number(o.actual_weight_g);
    return {
      ok: true,
      weight: w > 0 ? String(Math.round(w)) : "",
      buyer: o.buyer_name || "",
      title: o.title || "",
      titleJp: o.title_jp_cache || "",
      matches: best.length
    };
  }
  return { ok: false, error: lastErr };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "URUSTA_WEIGHT") return;
  findUrustaWeight(msg.data || {})
    .then(sendResponse)
    .catch(e => sendResponse({ ok: false, error: String(e && e.message || e) }));
  return true; // 非同期で返す
});


// ============================================================
// 控えメール → ウルスタの追跡番号（v1.30.0〜）
// gmail.js から { tracking, name, postal, service } を受け取り、
// 一致する未発送注文の tracking_number を PATCH /api/orders/:id で保存する。
//  - 同じ宛先の未発送注文が複数（同梱）なら全部に同じ追跡番号を入れる
//  - 既に別の追跡番号が入っている注文は上書きしない
// ============================================================
// v1.34.0〜: ウルスタ側(/api/shipping/japanpost-mail)で追跡番号登録＋送料反映をまとめて行う。
//   古いウルスタ(エンドポイント無し=404)の時だけ、従来の拡張側照合(registerUrustaTrackingLocal)を使う。
async function registerUrustaTracking(info) {
  for (const base of URUSTA_URLS) {
    let res;
    try {
      res = await fetch(`${base}/api/shipping/japanpost-mail`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(info)
      });
    } catch (_) { continue; }
    if (res.status === 404) return registerUrustaTrackingLocal(info);
    if (res.status === 401) return { ok: false, message: "ウルスタにログインしていません" };
    try { return await res.json(); } catch (_) { return { ok: false, message: `ウルスタAPIエラー (${res.status})` }; }
  }
  return { ok: false, message: "ウルスタに接続できません（起動していますか？）" };
}

// Step4 の送料をウルスタへ保留登録
async function sendUrustaPostage(data) {
  for (const base of URUSTA_URLS) {
    try {
      const res = await fetch(`${base}/api/shipping/postage-pending`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      if (res.ok) return { ok: true };
    } catch (_) { /* 次の候補 */ }
  }
  return { ok: false };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "URUSTA_POSTAGE") return;
  sendUrustaPostage(msg.data || {}).then(sendResponse).catch(() => sendResponse({ ok: false }));
  return true;
});

async function registerUrustaTrackingLocal(info) {
  const want = { name: info.name, postal: info.postal };
  let lastErr = "ウルスタに接続できません（起動していますか？）";
  for (const base of URUSTA_URLS) {
    let res;
    try {
      res = await fetch(`${base}/api/orders?status=all`, { credentials: "include", cache: "no-store" });
    } catch (_) { continue; }
    if (res.status === 401) { lastErr = "ウルスタにログインしていません"; continue; }
    if (!res.ok) { lastErr = `ウルスタAPIエラー (${res.status})`; continue; }
    const data = await res.json();
    const all = data.items || [];
    const tn = info.tracking.toUpperCase();

    // 既に同じ追跡番号が入っている注文があれば登録済み
    const already = all.filter(o => (o.tracking_number || "").replace(/\s/g, "").toUpperCase() === tn);
    if (already.length) {
      return { ok: true, message: `追跡番号 ${tn} は登録済みです（${already.map(o => o.buyer_name).join("、")} 様）` };
    }

    const cands = all.filter(o => !o.shipped && !o.cancelled).map(o => ({ o, s: scoreOrder(o, want) }));
    let hits = cands.filter(x => x.s >= 3);
    if (!hits.length) hits = cands.filter(x => normKey(x.o.buyer_name) && normKey(x.o.buyer_name) === normKey(want.name));
    if (!hits.length) {
      return { ok: false, message: `${info.name} 様（${info.postal}）の未発送注文が見つかりません。追跡番号 ${tn} は手動で入れてください` };
    }
    const top = Math.max(...hits.map(x => x.s));
    const targets = hits.filter(x => x.s === top).map(x => x.o);
    const done = [], skipped = [];
    for (const o of targets) {
      if (o.tracking_number && o.tracking_number.trim()) { skipped.push(o); continue; }
      const body = { tracking_number: tn };
      if (!o.shipping_service && info.service) body.shipping_service = info.service;
      const r = await fetch(`${base}/api/orders/${encodeURIComponent(o.id)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      if (r.ok) done.push(o); else skipped.push(o);
    }
    if (!done.length) {
      return { ok: false, message: `${info.name} 様の注文には既に別の追跡番号（${skipped.map(o => o.tracking_number).join("、")}）が入っているため変更しませんでした` };
    }
    const titles = done.map(o => (o.title || "").slice(0, 40)).join(" / ");
    const multi = done.length > 1 ? `（同じ宛先の${done.length}件すべてに登録）` : "";
    return { ok: true, message: `追跡番号 ${tn} を ${info.name} 様の注文に登録しました${multi}：${titles}` };
  }
  return { ok: false, message: lastErr };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "URUSTA_TRACKING") return;
  registerUrustaTracking(msg.data || {})
    .then(sendResponse)
    .catch(e => sendResponse({ ok: false, message: String(e && e.message || e) }));
  return true;
});
