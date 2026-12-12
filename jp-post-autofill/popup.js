// ============================================================
// 国際郵便マイページ 住所オートフィル - popup.js
// 貼り付けた住所ブロックを解析し、content.js に送信する
// ============================================================

const $ = (id) => document.getElementById(id);

// 解析部品（parseAddress / toAscii / listReplacements）は parser.js

function showConvNote(pairs) {
  const el = $("convNote");
  if (!pairs.length) { el.style.display = "none"; el.innerHTML = ""; return; }
  const esc = (t) => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  el.innerHTML = "⚠ <b>特殊文字を置き換えました</b>（郵便局サイトは半角英数記号のみ）<br>" +
    pairs.map(([a, b]) => `<span class="pair">${esc(a)} → ${b ? esc(b) : "（削除）"}</span>`).join("");
  el.style.display = "block";
}


// ---- 貼り付け → 自動振り分け ----
$("raw").addEventListener("input", () => {
  const parsed = parseAddress($("raw").value);
  $("name").value = parsed.name;
  $("addr").value = parsed.address;
  $("state").value = parsed.state;
  $("postal").value = parsed.postal;
  $("country").value = parsed.country;
  $("phone").value = parsed.phone;
  showConvNote(listReplacements($("raw").value));
  if (parsed.stateGuessed) {
    setStatus(`州名が無かったので${parsed.stateGuessed}から推定しました: ${parsed.state}（念のため確認してください）`, "ok");
  } else if (!parsed.state && parsed.country) {
    setStatus("州名は住所から見つかりませんでした（不要な国なら空欄のままでOK）", "");
  } else {
    setStatus("", "");
  }
});

function setStatus(msg, cls) {
  const el = $("status");
  el.textContent = msg;
  el.className = cls;
}

// ---- フォームに入力 ----
$("fill").addEventListener("click", async () => {
  // 手で直した欄に特殊文字があればそれも置き換えて表示
  const editedPairs = listReplacements(
    ["name", "addr", "state", "postal", "country", "phone"].map(id => $(id).value).join("")
  );
  if (editedPairs.length) {
    const prev = listReplacements($("raw").value);
    const merged = new Map([...prev, ...editedPairs]);
    showConvNote([...merged.entries()]);
  }
  const data = {
    name: toAscii($("name").value).trim(),
    address: toAscii($("addr").value).trim(),
    state: toAscii($("state").value).trim(),
    postal: toAscii($("postal").value).trim(),
    country: toAscii($("country").value).trim(),
    phone: toAscii($("phone").value).trim()
  };
  if (!data.name && !data.address) {
    setStatus("先に住所を貼り付けてください", "err");
    return;
  }
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      setStatus("タブが取得できません。ページをリロードして再実行してください", "err");
      return;
    }
    // tab.url が取れる時だけドメインチェック（Lemur等はURLを返さないことがある）
    if (tab.url && !/int-mypage\.post\.japanpost\.jp/.test(tab.url)) {
      setStatus("国際郵便マイページのお届け先入力画面を開いてから実行してください", "err");
      return;
    }
    const res = await chrome.tabs.sendMessage(tab.id, { type: "FILL_ADDRESS", data });
    if (res && res.ok) {
      const skipped = res.skipped && res.skipped.length ? `（未入力: ${res.skipped.join("・")}）` : "";
      setStatus(`入力しました ${skipped}`, "ok");
    } else {
      setStatus(res && res.error ? res.error : "入力に失敗しました", "err");
    }
  } catch (e) {
    setStatus("ページと通信できません。ページを一度リロードしてから再実行してください", "err");
  }
});

// ============================================================
// アップデート確認（ウルスタHelperと同じ方式）
// サーバーの /ext/jp-post/version.json を見て新版があれば
// 「最新版をダウンロード」ボタンを表示する
// ============================================================

const PRESET_LOCAL = "http://localhost:3999";
const PRESET_TAIL = "http://100.93.41.106:3999";
// 出先でも使えるように常に試す公開URL（raw.githubusercontent.com は redirect が無いので
// Lemur含め全ブラウザで安定してDLできる）
const PRESET_GITHUB = "https://raw.githubusercontent.com/jitan213/jp-post-autofill/main/jp-post-server";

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

// ---- DLリンクを常時表示（version検出の結果に応じて色と文言を変える） ----
function styleDlLink(dlLink, mode, versionText) {
  dlLink.style.display = "block";
  dlLink.style.textAlign = "center";
  dlLink.style.textDecoration = "none";
  dlLink.style.padding = "11px";
  dlLink.style.borderRadius = "4px";
  dlLink.style.fontWeight = "700";
  dlLink.style.fontSize = "14px";
  dlLink.style.marginTop = "10px";
  if (mode === "new") {
    dlLink.style.background = "#0d47a1";
    dlLink.style.color = "#fff";
    dlLink.textContent = `⬇ 最新版 ${versionText} をダウンロード`;
  } else if (mode === "same") {
    dlLink.style.background = "#f0ece5";
    dlLink.style.color = "#1c1c1c";
    dlLink.textContent = `⬇ 最新版をダウンロード（現在 ${versionText}）`;
  } else {
    dlLink.style.background = "#f0ece5";
    dlLink.style.color = "#1c1c1c";
    dlLink.textContent = "⬇ 最新版をダウンロード";
  }
}

// サーバー自動検出: 保存済みURL → Tailscale → localhost の順に探す
// DL リンクは常時表示。version.json 取得できたら青にして最新版番号を出す。
async function autoDetect() {
  const verEl = $("verStatus");
  const dlLink = $("download");
  const current = chrome.runtime.getManifest().version;

  // 起動直後から DL リンクは有効（raw の zip URL に向ける）
  const rawZipUrl = `${PRESET_GITHUB}/jp-post-autofill.zip?t=${Date.now()}`;
  dlLink.href = rawZipUrl;
  dlLink.setAttribute("download", "jp-post-autofill.zip");
  styleDlLink(dlLink, "unknown");
  verEl.textContent = "サーバーを探しています...";

  const stored = await chrome.storage.local.get(["serverUrl"]);
  // 家: Tailscale/localhost（Macのjp-post-serverが起動時）
  // 出先: GitHub Releases（常時公開・認証不要）
  const candidates = [...new Set(
    [$("serverUrl").value.trim(), stored.serverUrl, PRESET_TAIL, PRESET_LOCAL, PRESET_GITHUB]
      .filter(Boolean).map(u => u.replace(/\/+$/, ""))
  )];

  for (const url of candidates) {
    const info = await ping(url);
    if (!info || !info.version) continue;

    // 見つかったサーバーを自動保存（次回以降・再インストール後もゼロ設定）
    $("serverUrl").value = url;
    await chrome.storage.local.set({ serverUrl: url });

    // DLリンク先はヒットしたサーバーの zip に切り替え
    const zipUrl = `${url}/${info.zip || "jp-post-autofill.zip"}?t=${Date.now()}`;
    dlLink.href = zipUrl;
    dlLink.setAttribute("download", info.zip || "jp-post-autofill.zip");

    if (cmpVer(info.version, current) > 0) {
      verEl.innerHTML =
        `<span style="color:#b71c1c;font-weight:700;">新しい版 ${info.version} があります</span><br>` +
        `<span style="color:#8a8378;">現在 ${current}</span>`;
      styleDlLink(dlLink, "new", info.version);
    } else {
      verEl.innerHTML = `<span style="color:#1b6e2a;">✓ 最新版です（${current}）</span>`;
      styleDlLink(dlLink, "same", current);
      try { chrome.action.setBadgeText({ text: "" }); } catch (e) {}
    }
    return;
  }
  // どのサーバーにも繋がらなかった。DLリンクは raw(GitHub) のまま残す
  verEl.innerHTML =
    `現在のバージョン: ${current}<br>` +
    `<span style="color:#8a8378;">最新版情報を取得できません（GitHubへの接続が不安定な可能性）</span>`;
}

async function initSettings() {
  const stored = await chrome.storage.local.get(["serverUrl"]);
  $("serverUrl").value = stored.serverUrl || PRESET_TAIL;
  autoDetect();
}

$("presetLocal").addEventListener("click", () => { $("serverUrl").value = PRESET_LOCAL; autoDetect(); });
$("presetTail").addEventListener("click", () => { $("serverUrl").value = PRESET_TAIL; autoDetect(); });
$("presetGithub").addEventListener("click", () => { $("serverUrl").value = PRESET_GITHUB; autoDetect(); });
$("recheck").addEventListener("click", autoDetect);
$("saveServer").addEventListener("click", async () => {
  await chrome.storage.local.set({ serverUrl: $("serverUrl").value.trim() });
  autoDetect();
});

initSettings();
