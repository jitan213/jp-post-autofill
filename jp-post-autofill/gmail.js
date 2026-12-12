// ============================================================
// gmail.js — 日本郵便「国際郵便マイページ」控えメールからウルスタへ追跡番号を登録（v1.30.0〜）
// Gmail でメールを開くと、本文から 印刷用番号（追跡番号）・お届け先の名前/郵便番号 を読み取り、
// ウルスタの未発送注文を探して「追跡番号」に自動で入れる。結果はメール上部に表示。
// 送信元: ems-mypage@ml.post.japanpost.jp
// ============================================================
(() => {
  const SENDER = "ems-mypage@ml.post.japanpost.jp";
  const TRACK_RE = /印刷用番号\s*[:：]\s*([A-Z]{2}\s?\d{9}\s?[A-Z]{2})/;

  function field(block, label) {
    const re = new RegExp(label + "\\s*[:：]\\s*([^\\n\\r]*)");
    const m = block.match(re);
    return m ? m[1].replace(/\s+/g, " ").trim() : "";
  }

  function parseMail(text) {
    const t = text.replace(/ /g, " ");
    const m = t.match(TRACK_RE);
    if (!m) return null;
    const tracking = m[1].replace(/\s/g, "");
    // ＜お届け先＞ 〜 内容品種別 / ＜内容品 の範囲
    const start = t.search(/[＜<]\s*お届け先\s*[＞>]/);
    if (start < 0) return null;
    const rest = t.slice(start);
    const endIdx = rest.search(/内容品種別|[＜<]\s*内容品/);
    const dest = endIdx > 0 ? rest.slice(0, endIdx) : rest;
    const item = (() => {
      const s = t.search(/[＜<]\s*内容品\s*[1１]\s*[＞>]/);
      if (s < 0) return {};
      const blk = t.slice(s, s + 400);
      return { itemName: field(blk, "内容品名"), weight: field(blk, "重量") };
    })();
    // 内容品1〜3の 重量×個数 の合計（送料の照合に使う）
    let totalWeight = 0;
    const starts = [];
    const re = /[＜<]\s*内容品\s*[0-9０-９]+\s*[＞>]/g;
    let mm;
    while ((mm = re.exec(t))) starts.push(mm.index);
    starts.forEach((st, i) => {
      const blk = t.slice(st, starts[i + 1] || st + 400);
      const w = Number(field(blk, "重量").replace(/[^0-9.]/g, "")) || 0;
      const q = Number(field(blk, "個数").replace(/[^0-9]/g, "")) || 1;
      totalWeight += w * q;
    });
    return {
      totalWeight,
      sendDate: field(t, "発送予定日"),
      tracking,
      service: field(t, "発送種別"),
      name: field(dest, "名前"),
      postal: field(dest, "郵便番号"),
      country: field(dest, "国名"),
      ...item
    };
  }

  function isFromJapanPost(bodyEl) {
    // スレッド内のこのメッセージの送信者（Gmail は span[email] に送信元アドレスを持つ）
    const msg = bodyEl.closest(".adn, .h7, [role='listitem']") || document;
    if (msg.querySelector(`[email="${SENDER}"]`)) return true;
    // 送信者が取れない時は本文の決まり文句で判定
    const tx = bodyEl.innerText || "";
    return tx.includes("国際郵便マイページサービス事務局") && tx.includes("印刷用番号");
  }

  function banner(bodyEl, text, kind) {
    let b = bodyEl.parentElement.querySelector(":scope > .jp-urusta-track");
    if (!b) {
      b = document.createElement("div");
      b.className = "jp-urusta-track";
      bodyEl.insertAdjacentElement("beforebegin", b);
    }
    const color = kind === "ok" ? "background:#e8f5e9;color:#1b5e20;border:1px solid #a5d6a7;"
      : kind === "info" ? "background:#e3f2fd;color:#0d47a1;border:1px solid #90caf9;"
      : "background:#fff6d8;color:#6b4e00;border:1px solid #e0b84a;";
    b.style.cssText = "margin:8px 0;padding:8px 12px;border-radius:6px;font-size:13px;line-height:1.6;" + color;
    b.textContent = text;
  }

  function scan() {
    document.querySelectorAll("div.a3s").forEach(bodyEl => {
      if (bodyEl.dataset.jpTrackDone) return;
      const text = bodyEl.innerText || "";
      if (!TRACK_RE.test(text)) return;
      if (!isFromJapanPost(bodyEl)) return;
      const info = parseMail(text);
      if (!info || !info.tracking) return;
      bodyEl.dataset.jpTrackDone = "1";
      banner(bodyEl, `ウルスタに追跡番号 ${info.tracking} を登録しています…`, "info");
      try {
        chrome.runtime.sendMessage({ type: "URUSTA_TRACKING", data: info }, (res) => {
          if (chrome.runtime.lastError || !res) {
            banner(bodyEl, "ウルスタ: 拡張と通信できませんでした。Gmailを再読み込みしてください", "warn");
            bodyEl.dataset.jpTrackDone = "";
            return;
          }
          banner(bodyEl, "ウルスタ: " + res.message, res.ok ? "ok" : "warn");
        });
      } catch (_) {
        bodyEl.dataset.jpTrackDone = "";
      }
    });
  }

  scan();
  new MutationObserver(() => scan()).observe(document.body, { childList: true, subtree: true });
})();
