// ============================================================
// 国際郵便マイページ 住所オートフィル - content.js
// ラベル文字列（名前会社名等・国名・住所…）を手がかりに
// 直後のフォーム要素を見つけて値を入れる
// ============================================================

(() => {
  // ---- ラベル文字列 → その直後にある入力欄を探す ----
  function fieldAfterText(keywords, selector) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    // 拡張自身が画面に足した部品（貼り付け欄・お知らせ等）の文字や入力欄は対象外
    const OWN = "#jp-paste-panel, .jp-quick-names, #jp-urusta-note, #jp-urusta-name-note";
    const visibleFields = Array.from(document.querySelectorAll(selector)).filter(
      f => f.type !== "hidden" && !f.disabled && !f.readOnly && !f.closest(OWN)
    );
    let node;
    while ((node = walker.nextNode())) {
      const txt = (node.nodeValue || "").trim();
      if (!txt) continue;
      if (node.parentElement && node.parentElement.closest(OWN)) continue;
      if (keywords.some(k => txt.includes(k))) {
        const anchor = node.parentElement;
        if (!anchor) continue;
        for (const f of visibleFields) {
          const pos = anchor.compareDocumentPosition(f);
          if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return f;
        }
      }
    }
    return null;
  }

  // ---- 値をセットしてイベントを発火（画面側の検証を通すため） ----
  function setValue(el, value) {
    if (!el) return false;
    el.focus();
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
    return true;
  }

  // ---- 国名プルダウン: option文字列に国名（英語）を含むものを選ぶ ----
  function selectCountry(sel, countryName) {
    if (!sel || !countryName) return false;
    const target = countryName.toUpperCase().trim();
    const opts = Array.from(sel.options);
    // 完全一致優先（"FRANCE（フランス）" の先頭部分など）
    let hit = opts.find(o => o.textContent.toUpperCase().trim().startsWith(target));
    if (!hit) hit = opts.find(o => o.textContent.toUpperCase().includes(target));
    // "UNITED STATES OF AMERICA" が無ければ "UNITED STATES" で再試行
    if (!hit && target.includes("UNITED STATES")) {
      hit = opts.find(o => o.textContent.toUpperCase().includes("UNITED STATES"));
    }
    if (!hit) return false;
    sel.value = hit.value;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  // ---- 1行30文字制限に合わせて折り返す ----
  function wrapLines(text, maxLen, maxLines) {
    const result = [];
    for (const rawLine of text.split("\n")) {
      let line = rawLine.trim();
      while (line.length > maxLen) {
        // 30文字以内の最後のスペースで折る。無ければ強制で切る
        let cut = line.lastIndexOf(" ", maxLen);
        if (cut <= 0) cut = maxLen;
        result.push(line.slice(0, cut).trim());
        line = line.slice(cut).trim();
      }
      if (line) result.push(line);
    }
    return result.slice(0, maxLines).join("\n");
  }

  // ---- 住所をフォームに入れる（popup からも、Step2 画面内の貼り付け欄からも使う） ----
  function fillAddressForm(d) {
    const skipped = [];
    {
      // 名前・会社名（1行30文字 × 最大3行）
      const nameField = fieldAfterText(["名前会社名", "名前・会社名", "お名前"], "textarea, input[type=text]");
      if (nameField && d.name) setValue(nameField, wrapLines(d.name, 30, 3));
      else if (d.name) skipped.push("名前");

      // 国名プルダウン
      const countrySel = fieldAfterText(["国名"], "select");
      if (countrySel && d.country) {
        if (!selectCountry(countrySel, d.country)) skipped.push("国名(手動で選択してください)");
      } else if (d.country) skipped.push("国名");

      // 住所（1行30文字 × 最大6行）
      const addrField = fieldAfterText(["住所"], "textarea");
      if (addrField && d.address) setValue(addrField, wrapLines(d.address, 30, 6));
      else if (d.address) skipped.push("住所");

      // 州名
      const stateField = fieldAfterText(["州名"], "input[type=text], textarea");
      if (stateField && d.state) setValue(stateField, d.state);
      else if (d.state) skipped.push("州名");
      // 州名の無い住所を貼った時に、前の住所の州名が残らないように消す
      else if (stateField && stateField.value) setValue(stateField, "");

      // 郵便番号
      const postalField = fieldAfterText(["郵便番号"], "input[type=text], input[type=tel]");
      if (postalField && d.postal) setValue(postalField, d.postal);
      else if (d.postal) skipped.push("郵便番号");

      // 電話番号
      const phoneField = fieldAfterText(["電話番号"], "input[type=text], input[type=tel]");
      if (phoneField && d.phone) setValue(phoneField, d.phone);
      else if (d.phone) skipped.push("電話番号");

      saveRecipient(d.name, d.postal);
    }
    return { ok: true, skipped };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type !== "FILL_ADDRESS") return;
    try {
      sendResponse(fillAddressForm(msg.data));
    } catch (e) {
      sendResponse({ ok: false, error: "入力中にエラー: " + e.message });
    }
    return true;
  });

  // ============================================================
  // Step2 の「次へ」が押されたら、次のStep3で自動処理する印を残す
  // （Step2→Step3はページ遷移するので sessionStorage で受け渡す）
  // ============================================================
  function isStep2() {
    const t = document.body ? document.body.innerText : "";
    return t.includes("お届け先入力");
  }
  // 宛先（名前・郵便番号）を Step3 へ受け渡す（ウルスタの注文を探すため）
  function saveRecipient(name, postal) {
    const n = (name || "").replace(/\s+/g, " ").trim();
    const p = (postal || "").trim();
    if (!n && !p) return;
    try {
      // 送り状1枚ごとの手続きID(flowId)。同じ宛先でも作り直したら別の手続きとして扱う
      // （誤って同じ商品の送り状を複数作った時、印刷した1枚の送料だけを使うため）
      sessionStorage.setItem("jpFlowId", Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
      sessionStorage.setItem("jpRecipient", JSON.stringify({ name: n, postal: p }));
    } catch (_) {}
  }
  function captureRecipientFromForm() {
    const nf = fieldAfterText(["名前会社名", "名前・会社名", "お名前"], "textarea, input[type=text]");
    const pf = fieldAfterText(["郵便番号"], "input[type=text], input[type=tel]");
    if ((nf && nf.value) || (pf && pf.value)) saveRecipient(nf && nf.value, pf && pf.value);
  }

  function armStep3OnNext() {
    if (!isStep2()) return;
    document.addEventListener("click", (e) => {
      const el = e.target.closest("a, button, input[type=button], input[type=submit]");
      if (!el) return;
      const txt = (el.textContent || el.value || "").replace(/\s/g, "");
      if (txt === "次へ") {
        try { sessionStorage.setItem("jpAutoStep3", "1"); } catch (_) {}
        try { captureRecipientFromForm(); } catch (_) {}
      }
    }, true);
  }
  armStep3OnNext();

  // ============================================================
  // Step2 画面内の「住所ブロック貼り付け」欄（v1.31.0〜）
  // 拡張アイコンを押さなくても、お届け先入力の上に貼り付け欄を出す。
  // 貼り付けると解析 → 特殊文字を変換 → そのままフォームに自動入力。
  // ============================================================
  function addStep2PastePanel() {
    if (!isStep2()) return;
    if (typeof parseAddress !== "function") return; // parser.js が無い時は何もしない
    if (document.getElementById("jp-paste-panel")) return;

    // 置き場所: ステップ表示（1〜6）の直後。無ければ見出しの直後
    const anchorEl = document.querySelector(".form__breadcrumbs") ||
      document.querySelector(".form-header--content") ||
      Array.from(document.querySelectorAll("h1, h2")).find(h => (h.textContent || "").includes("お届け先"));
    if (!anchorEl) return;

    const box = document.createElement("div");
    box.id = "jp-paste-panel";
    box.style.cssText =
      "margin:12px 16px;padding:10px 12px;border:2px solid #b71c1c;border-radius:6px;background:#fffaf9;" +
      "font-size:13px;color:#222;";
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
        <b style="color:#b71c1c;">住所ブロックを貼り付け（自動で下のフォームに入ります）</b>
        <span>
          <button type="button" id="jp-paste-fill" style="padding:4px 10px;border:1px solid #b71c1c;background:#b71c1c;color:#fff;border-radius:4px;cursor:pointer;font-size:12px;">もう一度入力</button>
          <button type="button" id="jp-paste-clear" style="padding:4px 10px;border:1px solid #888;background:#f3f3f3;color:#555;border-radius:4px;cursor:pointer;font-size:12px;">クリア</button>
        </span>
      </div>
      <textarea id="jp-paste-raw" placeholder="ここにeBayのお届け先を貼り付け" style="width:100%;box-sizing:border-box;height:110px;padding:6px 8px;border:1px solid #d9d4cc;border-radius:4px;font-size:13px;font-family:inherit;"></textarea>
      <div id="jp-paste-conv" style="display:none;margin-top:6px;padding:6px 8px;border:1px solid #e0b84a;border-radius:4px;background:#fff6d8;color:#6b4e00;font-size:12px;"></div>
      <div id="jp-paste-preview" style="margin-top:6px;font-size:12px;color:#555;line-height:1.6;"></div>
      <div id="jp-paste-status" style="margin-top:4px;font-size:12px;"></div>`;
    anchorEl.insertAdjacentElement("afterend", box);

    const raw = box.querySelector("#jp-paste-raw");
    const conv = box.querySelector("#jp-paste-conv");
    const preview = box.querySelector("#jp-paste-preview");
    const status = box.querySelector("#jp-paste-status");
    const esc = (t) => String(t || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    function run() {
      const text = raw.value;
      if (!text.trim()) { preview.textContent = ""; status.textContent = ""; conv.style.display = "none"; return; }
      const d = parseAddress(text);
      // 特殊文字の置き換え一覧
      const pairs = typeof listReplacements === "function" ? listReplacements(text) : [];
      if (pairs.length) {
        conv.innerHTML = "⚠ <b>特殊文字を置き換えました</b>（郵便局サイトは半角英数記号のみ）<br>" +
          pairs.map(([a, b]) => `<span style="display:inline-block;margin-right:8px;font-family:Menlo,monospace;">${esc(a)} → ${b ? esc(b) : "（削除）"}</span>`).join("");
        conv.style.display = "block";
      } else conv.style.display = "none";
      // 解析結果
      preview.innerHTML =
        `名前: <b>${esc(d.name)}</b> ／ 国: <b>${esc(d.country)}</b> ／ 州: <b>${esc(d.state) || "—"}</b>` +
        `${d.stateGuessed ? `（${esc(d.stateGuessed)}から推定）` : ""} ／ 郵便番号: <b>${esc(d.postal)}</b> ／ 電話: <b>${esc(d.phone)}</b>`;
      // フォームに入力
      const data = {
        name: toAscii(d.name).trim(), address: toAscii(d.address).trim(), state: toAscii(d.state).trim(),
        postal: toAscii(d.postal).trim(), country: toAscii(d.country).trim(), phone: toAscii(d.phone).trim()
      };
      try {
        const res = fillAddressForm(data);
        const skipped = res.skipped && res.skipped.length ? `（未入力: ${res.skipped.join("・")}）` : "";
        status.style.color = res.skipped && res.skipped.length ? "#b71c1c" : "#1b6e2a";
        status.textContent = `✓ フォームに入力しました${skipped}。内容を確認して「次へ」を押してください`;
      } catch (e) {
        status.style.color = "#b71c1c";
        status.textContent = "入力中にエラー: " + e.message;
      }
    }

    let timer = null;
    raw.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 250); });
    box.querySelector("#jp-paste-fill").addEventListener("click", (e) => { e.preventDefault(); run(); });
    box.querySelector("#jp-paste-clear").addEventListener("click", (e) => {
      e.preventDefault();
      raw.value = ""; preview.textContent = ""; status.textContent = ""; conv.style.display = "none"; raw.focus();
    });
  }
  addStep2PastePanel();

  // ============================================================
  // Step3 の「次へ」を押した瞬間に、内容品の総重量を計算して
  // sessionStorage に保存する（Step4 の総重量欄に反映するため）
  // ============================================================
  // 各inputに対して「直近のラベルテキスト」を返す
  // （input の親を上に辿り、自分より前にある最初の非input要素のtextを取る）
  function labelOfInput(inp) {
    let el = inp.parentElement;
    for (let level = 0; level < 6 && el; level++) {
      const children = Array.from(el.childNodes);
      const idx = children.findIndex(
        c => c === inp || (c.nodeType === 1 && c.contains(inp))
      );
      if (idx < 0) { el = el.parentElement; continue; }
      for (let i = idx - 1; i >= 0; i--) {
        const c = children[i];
        if (!c) continue;
        if (c.nodeType === 1) {
          if (/^(input|select|textarea|button)$/i.test(c.tagName)) continue;
          const txt = (c.textContent || "").replace(/\s+/g, " ").trim();
          if (txt) return txt;
        } else if (c.nodeType === 3) {
          const txt = (c.nodeValue || "").replace(/\s+/g, " ").trim();
          if (txt) return txt;
        }
      }
      el = el.parentElement;
    }
    return "";
  }

  // Step3 で「見えている」重量/個数フィールドを走査し、内容品ごとの
  // Σ(1個あたりの重量 × 個数) を計算して返す
  //
  // 走査方針: 各inputの直近ラベルで判別。折りたたまれた内容品のラベルは
  // DOMに残っていても、対応する input が非表示なので visibleInputs に入らず、
  // 別内容品の可視 input を誤って拾うことがない。
  function calcStep3TotalWeight() {
    const visibleInputs = Array.from(document.querySelectorAll(
      'input[type=text], input[type=number], input[type=tel]'
    )).filter(f => f.offsetParent !== null && !f.disabled && !f.readOnly);

    const items = []; // {type:"w"|"q", v:Number} をDOM順に
    for (const inp of visibleInputs) {
      const lab = labelOfInput(inp);
      if (/1個あたりの重量/.test(lab)) {
        const w = parseFloat(inp.value);
        if (!isNaN(w) && w > 0) items.push({ type: "w", v: w });
      } else if (/個数/.test(lab) && !/価格|重量|1個あたり/.test(lab)) {
        const q = parseInt(inp.value, 10);
        if (!isNaN(q) && q > 0) items.push({ type: "q", v: q });
      }
    }

    // 内容品ごとに: 重量 → 次の個数 でペアリング。
    // 個数が来ずに次の重量が来た内容品は qty=1 で扱う。
    let total = 0, pendingWeight = null;
    for (const it of items) {
      if (it.type === "w") {
        if (pendingWeight != null) total += pendingWeight;
        pendingWeight = it.v;
      } else if (it.type === "q") {
        if (pendingWeight != null) {
          total += pendingWeight * it.v;
          pendingWeight = null;
        }
      }
    }
    if (pendingWeight != null) total += pendingWeight;
    return total > 0 ? Math.round(total) : null;
  }

  function armStep4OnNext() {
    if (!isStep3()) return;
    if (window.__jpAutoStep4Armed) return;
    window.__jpAutoStep4Armed = true;
    document.addEventListener("click", (e) => {
      const el = e.target.closest("a, button, input[type=button], input[type=submit]");
      if (!el) return;
      const txt = (el.textContent || el.value || "").replace(/\s/g, "");
      if (txt === "次へ") {
        const w = calcStep3TotalWeight();
        if (w) {
          try { sessionStorage.setItem("jpAutoStep4Weight", String(w)); } catch (_) {}
        }
      }
    }, true);
  }

  // ============================================================
  // Step3（発送種別と内容品）自動処理
  //  - 内容品1トグルが閉じていたら開く
  //  - 個数が空なら 1 をセット
  //  - 「危険物に関しての確認」チェックが未チェックなら ON
  // 名称・価格などは触りません。
  // ============================================================

  // このページがStep3（内容品登録）かどうか
  function isStep3() {
    // 発送種別を選ぶ前は「内容品登録」がまだ表示されないので、URL・フォーム・見出しでも判定
    if (/MSM2100/i.test(location.pathname)) return true;
    if (document.querySelector("form.naiyou-input__form")) return true;
    const t = document.body ? document.body.innerText : "";
    return t.includes("内容品登録") || t.includes("危険物に関しての確認") || t.includes("発送種別と内容品");
  }

  // チェックボックスを確実にONにする
  function checkBox(el) {
    if (!el || el.checked) return false;
    el.checked = true;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("click", { bubbles: true }));
    return true;
  }

  // 「危険物に関しての確認」チェックボックスを探してON
  // 実DOM（2026-12-12確認）: input#items.danger[name=items.danger]（非表示）＋ label.kiken__label[for=items.danger]。
  // チェックボックス本体は非表示なので label をクリックしてONにする。ページ読み込みごとに1回だけ
  // （ユーザーが自分で外した後は付け直さない）。
  let dangerDone = false;
  function fillDangerCheck() {
    const real = document.getElementById("items.danger") ||
      document.querySelector('input[type="checkbox"][name="items.danger"]');
    if (real) {
      if (dangerDone) return true;
      if (real.checked) { dangerDone = true; return true; }
      if (real.disabled) return false;
      const lb = document.querySelector('label[for="items.danger"]') || real.closest("label");
      if (lb) lb.click();
      if (!real.checked) checkBox(real);
      dangerDone = real.checked;
      return real.checked;
    }
    // ラベル文字の近くにあるチェックボックスを優先（旧方式のフォールバック）
    const boxes = Array.from(document.querySelectorAll('input[type="checkbox"]'))
      .filter(b => b.offsetParent !== null && !b.disabled);
    if (boxes.length === 0) return false;

    // 「危険物」テキストを含む見出しの近傍のチェックボックスを探す
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node, dangerAnchor = null;
    while ((node = walker.nextNode())) {
      if ((node.nodeValue || "").includes("危険物に関しての確認")) {
        dangerAnchor = node.parentElement;
        break;
      }
    }
    if (dangerAnchor) {
      // アンカーと同じセクション内のチェックボックスを優先的に選ぶ
      let scope = dangerAnchor.closest("div, section, form, td, tr") || document.body;
      const scoped = Array.from(scope.querySelectorAll('input[type="checkbox"]'))
        .filter(b => b.offsetParent !== null && !b.disabled);
      if (scoped.length) return checkBox(scoped[0]);
    }
    // 見つからなければ最後の手段として最初のチェックボックス
    return checkBox(boxes[0]);
  }

  // 個数欄（空なら1）
  function fillQuantity() {
    const q = fieldAfterText(["個数"], "input[type=text], input[type=number], input[type=tel]");
    if (q && (!q.value || q.value.trim() === "" || q.value.trim() === "0")) {
      setValue(q, "1");
      return true;
    }
    return false;
  }

  // 内容品1トグルが閉じていたら開く（開いていれば触らない）
  function contentOneIsOpen() {
    return Array.from(document.querySelectorAll("input"))
      .some(f => (f.placeholder || "").includes("名称") && f.offsetParent !== null);
  }
  function openContentToggle() {
    if (contentOneIsOpen()) return true;
    // 実DOM（2026-12-12確認）: dl.naiyou__accordion > dt.naiyou__accordion__toggle「内容品１」
    // 開いている時は dt に .active が付く
    const dt = Array.from(document.querySelectorAll("dt.naiyou__accordion__toggle, .accordion__toggle"))
      .find(e => /^内容品\s*[1１]$/.test((e.textContent || "").trim()));
    if (dt) {
      if (!dt.classList.contains("active")) dt.click();
      return true;
    }
    // 「内容品１」「内容品 1」の見出し（全角数字にも対応。内容品10 などは除外）
    const re = /^内容品\s*[1１](?![0-9０-９])/;
    const headers = Array.from(document.querySelectorAll("a, button, [role='button'], div, span, p, h2, h3, h4, dt, th"))
      .filter(el => el.offsetParent !== null && re.test((el.textContent || "").trim()) &&
        (el.textContent || "").trim().length <= 12);
    if (!headers.length) return false;
    // 一番内側の見出しのクリック可能な祖先をクリック
    headers.sort((x, y) => (x.textContent || "").length - (y.textContent || "").length);
    const h = headers[0];
    const clickable = h.closest("a, button, [role='button']") || h;
    clickable.click();
    return true;
  }

  let step3Done = false;
  let airPacketDone = false;

  // 「国際エアパケット」を選択する
  function selectAirPacket() {
    if (airPacketDone) return false;
    // 実DOM（2026-12-12確認）: 発送種別は input[type=radio][name=result-list] ＋ label[for]。
    // 文字ではなくアイコン（i.icon3_2-air-packet）なので、アイコンのクラス名で探す。
    const icon = document.querySelector('i[class*="air-packet"]');
    if (icon) {
      const label = icon.closest("label");
      const radio = label && label.getAttribute("for") ? document.getElementById(label.getAttribute("for")) : null;
      const group = radio && radio.name ? Array.from(document.querySelectorAll(`input[type=radio][name="${radio.name}"]`)) : [];
      const other = group.find(r => r.checked && r !== radio);
      if (other) { airPacketDone = true; return false; } // 既に別の発送種別を選んでいる時は触らない
      if (radio && radio.checked) { airPacketDone = true; return true; }
      if (radio && radio.disabled) return false;
      (label || icon).click();
      if (radio && !radio.checked) { radio.checked = true; radio.dispatchEvent(new Event("change", { bubbles: true })); }
      airPacketDone = true;
      return true;
    }
    // 「国際エアパケット」ラベルを含む、クリック可能な発送種別ボタンを探す
    const cands = Array.from(document.querySelectorAll("a, button, li, div, label, span, img[alt]"))
      .filter(el => {
        const txt = (el.textContent || "").replace(/\s/g, "");
        const alt = (el.getAttribute && (el.getAttribute("alt") || "")) || "";
        return (txt.includes("国際エアパケット") || alt.includes("国際エアパケット")) &&
               el.offsetParent !== null;
      });
    if (cands.length === 0) return false;
    // 一番内側（テキスト量が最小 = ラベルそのもの）に近い要素をクリック
    cands.sort((a, b) => (a.textContent || "").length - (b.textContent || "").length);
    const target = cands[0];
    const clickable = target.closest("a, button, [role='button'], li, div") || target;
    clickable.click();
    airPacketDone = true;
    return true;
  }

  // 発送種別を選ぶ段階かどうかは①方式では使わないため判定省略

  // よく使う品名のクイックボタン
  // 各内容品の「自分の内容品帳から選択」と「一覧から選択」の間に置き、
  // 押すとその内容品の「名称」欄に入る
  const QUICK_NAMES = ["camera w/o battery", "camera lens", "Trading card"];

  // ウルスタの商品名 → 名称の初期値（v1.26.0〜）
  //   レンズ単体 → camera lens / カメラ本体 → camera w/o battery / ポケカ等のカード → Trading card
  //   判定できない商品（ポケモンのグッズ等）は空のまま
  function guessItemName(title, titleJp) {
    const t = ((title || "") + " " + (titleJp || "")).normalize("NFKC");
    // SDカード等の付属品は「カード」扱いしない
    const tc = t.replace(/\b(sd|sdhc|cf|xd|memory|micro\s?sd)\s*cards?\b|sdカード|メモリーカード/gi, " ");
    const isCard = /\b(cards?|tcg|ccg|psa|bgs|cgc|booster|promo|holo)\b|ポケカ|カード|トレカ/i.test(tc);
    if (isCard) return "Trading card";
    // 「for Canon camera」のような“対応機種”表記はカメラ本体扱いしない
    const noFor = t.replace(/\bfor\s+[^,()/]*?\b(camera|body)\b/gi, " ");
    const isCamera = /\b(camera|cameras|body|slr|dslr|rangefinder|mirrorless|camcorder)\b|カメラ|ボディ/i.test(noFor);
    if (isCamera) return "camera w/o battery";
    const isLens = /\b(lens|lenses|nikkor|hexanon|rokkor|takumar|zuiko|summicron|planar|sonnar)\b|レンズ|\d{2,3}\s?mm\s*f\/?\s?\d/i.test(t);
    if (isLens) return "camera lens";
    return "";
  }

  // 既存の選択肢（カード/カメラ/レンズ）に当てはまらない商品の短い名称（v1.32.0〜）
  //   例: "Pokemon Cafe Limited Polteageist Tea Pot From Japan NEW Pocket" → "Tea pot"
  //   ① よくある品物の辞書（英語・日本語）で探す → ② 無ければ商品名から宣伝語・ブランド等を除いた最後の2語
  const ITEM_DICT = [
    [/\btea\s?pots?\b|ティーポット|急須/i, "Tea pot"],
    [/\bmusic\s?box(es)?\b|オルゴール/i, "Music box"],
    [/\bornaments?\b|置物/i, "Ornament"],
    [/\btea\s?cups?\b|湯呑|ティーカップ/i, "Tea cup"],
    [/\bmugs?\b|マグ/i, "Mug"],
    [/\btumblers?\b|タンブラー/i, "Tumbler"],
    [/\bbento\b|\blunch\s?box\b|弁当箱/i, "Lunch box"],
    [/\bchopsticks?\b|箸/i, "Chopsticks"],
    [/\bplates?\b|\bdish(es)?\b|皿/i, "Plate"],
    [/\bbowls?\b|茶碗|丼/i, "Bowl"],
    [/\bcups?\b|カップ/i, "Cup"],
    [/\bglass(es)?\b|グラス/i, "Glass"],
    [/\bbottles?\b|ボトル/i, "Bottle"],
    [/\bplush(ie)?\b|\bstuffed\b|ぬいぐるみ/i, "Plush toy"],
    [/\bfigur(e|es|ine)\b|フィギュア/i, "Figure"],
    [/\bacrylic\s?stands?\b|アクスタ|アクリルスタンド/i, "Acrylic stand"],
    [/\bkey\s?(chain|ring|holder)s?\b|キーホルダー|キーチェーン/i, "Keychain"],
    [/\b(pin|can)\s?badges?\b|\bbadges?\b|缶バッジ/i, "Pin badge"],
    [/\bstickers?\b|ステッカー|シール/i, "Sticker"],
    [/\bposters?\b|ポスター/i, "Poster"],
    [/\btowels?\b|タオル/i, "Towel"],
    [/\bt-?shirts?\b|\btee\b|Tシャツ/i, "T-shirt"],
    [/\bhoodies?\b|パーカー/i, "Hoodie"],
    [/\b(cap|hat)s?\b|帽子|キャップ/i, "Cap"],
    [/\bpouch(es)?\b|ポーチ/i, "Pouch"],
    [/\bwallets?\b|財布/i, "Wallet"],
    [/\b(tote\s?)?bags?\b|バッグ|トート/i, "Bag"],
    [/\bwatch(es)?\b|腕時計/i, "Watch"],
    [/\bclocks?\b|時計/i, "Clock"],
    [/\bbinoculars?\b|双眼鏡/i, "Binoculars w/o battery"],
    [/\btripods?\b|三脚/i, "Tripod"],
    [/\b(lens\s?)?filters?\b|フィルター/i, "Camera filter"],
    [/\bstraps?\b|ストラップ/i, "Strap"],
    [/\bconsoles?\b|本体/i, "Game console w/o battery"],
    [/\b(game|cartridge|nintendo|switch|playstation|ps[1-5]|famicom|gameboy)\b|ゲーム|ソフト/i, "Video game"],
    [/\bmanga\b|\bbooks?\b|\bart\s?book\b|漫画|本|画集/i, "Book"],
    [/\bblu-?ray\b|\bdvd\b/i, "DVD"],
    [/\bvinyl\b|\brecords?\b|\blp\b|レコード/i, "Vinyl record"],
    [/\bcd\b/i, "Music CD"],
    [/\b(model\s?kit|gunpla|plastic\s?model)\b|プラモ/i, "Plastic model kit"],
    [/\bdolls?\b|人形/i, "Doll"],
    [/\bpuzzles?\b|パズル/i, "Puzzle"],
    [/\bpens?\b|ペン/i, "Pen"],
    [/\bnotebooks?\b|ノート/i, "Notebook"],
    [/\blamps?\b|ライト/i, "Lamp"],
    [/\bcases?\b|ケース/i, "Case"],
    [/\btoys?\b|おもちゃ/i, "Toy"]
  ];
  const NOISE_WORDS = new Set((
    "new used rare vintage limited edition official authentic genuine japan japanese from in with and the a an of for " +
    "set lot item items free shipping ship fast nm mint near good very excellent exc tested working work works boxed box " +
    "pokemon pokémon center cafe nintendo sanrio disney ghibli bandai takara tomy sega sony nikon canon " +
    "only exclusive original sealed brand x"
  ).split(/\s+/));
  function guessShortName(title, titleJp) {
    const t = ((title || "") + " " + (titleJp || "")).normalize("NFKC");
    for (const [re, name] of ITEM_DICT) if (re.test(t)) return name;
    // 辞書に無い: 宣伝語・ブランド・数字を除いた英単語のうち最後の2語
    const words = (title || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/\bfrom\s+japan\b.*$/i, "")              // "From Japan" 以降は宣伝文句が多い
      .split(/[^A-Za-z-]+/)
      .filter(w => w.length >= 3 && !NOISE_WORDS.has(w.toLowerCase()));
    if (!words.length) return "";
    const pick = words.slice(-2).join(" ").toLowerCase();
    return pick.charAt(0).toUpperCase() + pick.slice(1);
  }

  const norm = (t) => (t || "").replace(/\s+/g, "");
  function textOf(el) {
    if (el.tagName === "INPUT") return norm(el.value);
    return norm(el.innerText || el.textContent);
  }
  // 指定テキストを持つ「一番内側の」要素を全部探す
  function findByText(text) {
    const cands = Array.from(document.querySelectorAll(
      "button, a, input[type=button], input[type=submit], label, div, span, p"
    )).filter(el => el.offsetParent !== null && textOf(el) === text);
    return cands.filter(el => !cands.some(o => o !== el && el.contains(o)));
  }
  // 要素の後ろにある最初の「名称」入力欄
  function nameFieldAfter(el) {
    const inputs = Array.from(document.querySelectorAll("input[type=text], input:not([type])"))
      .filter(f => f.offsetParent !== null && !f.disabled && !f.readOnly &&
        (el.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING));
    return inputs.find(f => (f.placeholder || "").includes("名称")) || inputs[0] || null;
  }
  // a と b の共通の親の直下にある、それぞれの祖先（＝並んでいる兄弟要素）
  function siblingPair(a, b) {
    let pa = a;
    while (pa.parentElement && !pa.parentElement.contains(b)) pa = pa.parentElement;
    let pb = b;
    while (pb.parentElement && pb.parentElement !== pa.parentElement) pb = pb.parentElement;
    return pa.parentElement && pb.parentElement === pa.parentElement ? [pa, pb] : null;
  }

  function makeQuickBar(getNameField) {
    const bar = document.createElement("div");
    bar.className = "jp-quick-names";
    bar.style.cssText =
      "display:flex;gap:6px;flex-wrap:wrap;justify-content:center;align-items:center;" +
      "flex:1 1 auto;margin:0 8px;";
    QUICK_NAMES.forEach(name => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = name;
      btn.style.cssText =
        "padding:6px 10px;font-size:13px;border:1px solid #b71c1c;color:#b71c1c;" +
        "background:#fff;border-radius:4px;cursor:pointer;font-family:inherit;white-space:nowrap;";
      btn.addEventListener("mouseenter", () => { btn.style.background = "#b71c1c"; btn.style.color = "#fff"; });
      btn.addEventListener("mouseleave", () => { btn.style.background = "#fff"; btn.style.color = "#b71c1c"; });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const nf = getNameField();
        if (nf) setValue(nf, name);
      });
      bar.appendChild(btn);
    });
    // 名称欄を空にするボタン（初期値が違う時用）
    const clr = document.createElement("button");
    clr.type = "button";
    clr.textContent = "✕ 名称クリア";
    clr.title = "名称欄の文字をすべて消す";
    clr.style.cssText =
      "padding:6px 10px;font-size:13px;border:1px solid #888;color:#555;" +
      "background:#f3f3f3;border-radius:4px;cursor:pointer;font-family:inherit;white-space:nowrap;";
    clr.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const nf = getNameField();
      if (nf) { setValue(nf, ""); nf.focus(); }
    });
    bar.appendChild(clr);
    return bar;
  }

  function addQuickNameButtons() {
    const mine = findByText("自分の内容品帳から選択");
    const lists = findByText("一覧から選択");
    mine.forEach(m => {
      // この内容品の「一覧から選択」（m より後ろで一番近いもの）
      const l = lists.find(x => m.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (!l) return;
      const pair = siblingPair(m, l);
      if (!pair) return;
      const [left, right] = pair;
      const parent = left.parentElement;
      if (parent.querySelector(":scope > .jp-quick-names")) return; // 二重設置防止

      const bar = makeQuickBar(() => nameFieldAfter(right));
      left.insertAdjacentElement("afterend", bar);
      // 左右のボタンの間に横並びで収まるようにする
      parent.style.display = "flex";
      parent.style.alignItems = "center";
      parent.style.justifyContent = "space-between";
      left.style.flex = "0 0 auto";
      right.style.flex = "0 0 auto";
      left.style.float = "none";
      right.style.float = "none";
    });
  }

  // 「1個あたりの価格」が空なら初期値 3000 を入れる
  // （各欄1回だけ。ユーザーが消したり書き換えた後は触らない）
  const DEFAULT_PRICE = "3000";
  function fillDefaultPrice() {
    let any = false;
    document.querySelectorAll("input").forEach(f => {
      if (!(f.placeholder || "").includes("1個あたりの価格") && !(f.placeholder || "").includes("１個あたりの価格")) return;
      if (f.offsetParent === null || f.disabled || f.readOnly) return;
      if (f.dataset.jpPriceInit) return;
      f.dataset.jpPriceInit = "1";
      if ((f.value || "").trim() === "") {
        // focus は動かさない（画面が勝手にスクロールしないように）
        f.value = DEFAULT_PRICE;
        f.dispatchEvent(new Event("input", { bubbles: true }));
        f.dispatchEvent(new Event("change", { bubbles: true }));
        any = true;
      }
    });
    return any;
  }

  // ============================================================
  // ウルスタ連携: 宛先からウルスタの注文を探し、実重量を
  // 内容品1の「1個あたりの重量（g）」に入れる（空欄の時だけ）
  // ============================================================
  let urustaState = "idle";   // idle → loading → ready / failed / filled
  let urustaResult = null;

  // 内容品1が「開いて見えている」時だけ重量欄を返す（閉じている間に入れると名称が飛ばされるため。v1.33.0）
  function weightFieldOfContent1() {
    const f = Array.from(document.querySelectorAll("input"))
      .find(x => x.offsetParent !== null && !x.disabled && !x.readOnly &&
        (x.placeholder || "").trim() === "重量");
    if (f) return f;
    const g = fieldAfterText(["1個あたりの重量", "１個あたりの重量"], "input[type=text], input[type=number], input[type=tel]");
    return g && g.offsetParent !== null ? g : null;
  }
  // 重量欄と同じ内容品の中の「名称」欄
  function nameFieldNear(weightField) {
    const box = weightField && weightField.closest("dd, .accordion__body, dl");
    const inBox = box && Array.from(box.querySelectorAll("input")).find(x => (x.placeholder || "").trim() === "名称");
    if (inBox) return inBox;
    return Array.from(document.querySelectorAll("input"))
      .find(x => x.offsetParent !== null && !x.disabled && !x.readOnly && (x.placeholder || "").trim() === "名称") || null;
  }

  function showUrustaNote(field, text, ok, id) {
    if (!field) return;
    id = id || "jp-urusta-note";
    let note = document.getElementById(id);
    if (!note) {
      note = document.createElement("div");
      note.id = id;
      field.insertAdjacentElement("afterend", note);
    }
    note.style.cssText = "font-size:12px;margin:4px 0 0;padding:4px 8px;border-radius:4px;" +
      (ok ? "background:#e8f5e9;color:#1b5e20;border:1px solid #a5d6a7;"
          : "background:#fff6d8;color:#6b4e00;border:1px solid #e0b84a;");
    note.textContent = text;
  }

  function fillWeightFromUrusta() {
    if (urustaState === "filled" || urustaState === "failed-shown") return;

    if (urustaState === "idle") {
      let want = null;
      try { want = JSON.parse(sessionStorage.getItem("jpRecipient") || "null"); } catch (_) {}
      if (!want || (!want.name && !want.postal)) { urustaState = "no-recipient"; return; }
      urustaState = "loading";
      try {
        chrome.runtime.sendMessage({ type: "URUSTA_WEIGHT", data: want }, (res) => {
          if (chrome.runtime.lastError || !res) {
            urustaResult = { ok: false, error: "ウルスタに接続できません" };
          } else {
            urustaResult = res;
          }
          urustaState = urustaResult.ok ? "ready" : "failed";
          fillWeightFromUrusta();
        });
      } catch (_) { urustaState = "failed"; urustaResult = { ok: false, error: "ウルスタに接続できません" }; }
      return;
    }

    const field = weightFieldOfContent1();
    if (!field) return; // 内容品1がまだ開いていない → 次の画面変化で再挑戦

    if (urustaState === "failed") {
      showUrustaNote(field, "ウルスタ: " + (urustaResult && urustaResult.error || "取得できませんでした"), false);
      urustaState = "failed-shown";
      return;
    }
    if (urustaState !== "ready") return;

    const r = urustaResult;
    const who = `ウルスタ（${r.buyer} 様）`;

    // 名称（空欄の時だけ。ウルスタの商品名から推定）→ 名称欄の下に表示
    const nameField = nameFieldNear(field);
    const known = guessItemName(r.title, r.titleJp);
    const guess = known || guessShortName(r.title, r.titleJp);
    if (nameField && (nameField.value || "").trim() === "") {
      if (guess) {
        nameField.value = guess;
        nameField.dispatchEvent(new Event("input", { bubbles: true }));
        nameField.dispatchEvent(new Event("change", { bubbles: true }));
        const how = known ? "" : "（選択肢に無い商品なので短い名前を付けました。必要なら直してください）";
        showUrustaNote(nameField, `${who}の商品名から名称「${guess}」を入れました${how}`, true, "jp-urusta-name-note");
      } else {
        showUrustaNote(nameField, `${who}: 商品名から名称を判定できませんでした`, false, "jp-urusta-name-note");
      }
    }

    // 1個あたりの重量 → 重量欄の下に表示
    const extra = r.matches > 1 ? `／同じ宛先の未発送注文が${r.matches}件あります。確認してください` : "";
    if (!r.weight) {
      showUrustaNote(field, `${who}: 実重量がウルスタで未入力です${extra}`, false);
    } else if ((field.value || "").trim() === "") {
      field.value = r.weight;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
      showUrustaNote(field, `${who}の実重量 ${r.weight}g を入れました${extra}`, r.matches <= 1);
    } else {
      showUrustaNote(field, `${who}の実重量は ${r.weight}g です（入力済みのため変更なし）${extra}`, r.matches <= 1);
    }
    urustaState = "filled";
  }

  function cameFromStep2() {
    try { return sessionStorage.getItem("jpAutoStep3") === "1"; } catch (_) { return false; }
  }

  function runStep3() {
    if (!isStep3()) return;

    // 品名クイックボタンは常に表示（Step2経由でなくても出す）
    addQuickNameButtons();
    // 価格の初期値（内容品を開いた時・追加した時も反映）
    fillDefaultPrice();
    // 危険物に関しての確認（内容品欄が出ていれば1回だけON）
    fillDangerCheck();
    // ウルスタの実重量を1個あたりの重量へ
    fillWeightFromUrusta();
    // Step3 の「次へ」で総重量を保存する仕込みを常時セット
    armStep4OnNext();

    // 自動入力（エアパケ選択・内容品1を開く・個数・危険物）は
    // Step3画面（MSM2100Next）に来た時点で毎回発動（ページ読み込みごとに1回）
    const onStep3Url = /MSM2100/i.test(location.pathname + location.search);
    if (!cameFromStep2() && !onStep3Url) return;
    if (step3Done) return;

    step3Done = true;        // 二重起動防止（以降はタイマー内でリトライ）
    selectAirPacket();       // 国際エアパケットを自動選択
    // 描画が遅れることがあるので数回リトライ
    let tries = 0;
    const iv = setInterval(() => {
      if (!airPacketDone) selectAirPacket();
      openContentToggle();     // 内容品1を開く（エアパケ選択で再描画されることがあるので毎回確認）
      addQuickNameButtons();
      const q = fillQuantity();
      const d = fillDangerCheck();
      const realDanger = document.getElementById("items.danger");
      const dangerOn = realDanger ? realDanger.checked : !!document.querySelector('input[type="checkbox"]:checked');
      tries++;
      const qtyOk = q || ((fieldAfterText(["個数"], "input[type=text], input[type=number], input[type=tel]") || {}).value);
      if ((d || dangerOn) && qtyOk && airPacketDone && contentOneIsOpen()) {
        try { sessionStorage.removeItem("jpAutoStep3"); } catch (_) {} // 使い切ったら消す
        clearInterval(iv);
      }
      if (tries >= 15) { clearInterval(iv); } // 最大約4.5秒
    }, 300);
    // 「次へ」は自動で押しません（名称・価格は手入力のため）
  }

  // ============================================================
  // Step4（発送関連情報入力）自動処理
  //  - Step3 で保存した総重量を「総重量 (g)」欄に流し込む
  //  - 既に値が入っていれば触らない（ユーザーが編集済みなら尊重）
  // ============================================================
  function isStep4() {
    const t = document.body ? document.body.innerText : "";
    return t.includes("発送関連情報入力") || t.includes("総重量");
  }

  let step4Done = false;

  function runStep4() {
    if (!isStep4()) return;
    if (step4Done) return;

    let saved = null;
    try { saved = sessionStorage.getItem("jpAutoStep4Weight"); } catch (_) {}
    if (!saved) return;

    const target = fieldAfterText(["総重量"], "input[type=text], input[type=number], input[type=tel]");
    if (!target || target.offsetParent === null) return;

    const cur = (target.value || "").trim();
    if (cur !== "" && cur !== "0") {
      // 既に値がある場合はフラグだけ落として何もしない
      step4Done = true;
      try { sessionStorage.removeItem("jpAutoStep4Weight"); } catch (_) {}
      return;
    }
    setValue(target, saved);
    step4Done = true;
    try { sessionStorage.removeItem("jpAutoStep4Weight"); } catch (_) {}
  }

  // 「内容品合計金額（円）」が空なら初期値 3000 を入れる（v1.24.0〜）
  // 各欄1回だけ。ユーザーが消したり書き換えた後は触らない
  const DEFAULT_TOTAL_VALUE = "3000";
  function fillDefaultTotalValue() {
    const t = document.body ? document.body.innerText : "";
    if (!t.includes("内容品合計金額")) return;
    const sel = "input[type=text], input[type=number], input[type=tel], input:not([type])";
    let f = Array.from(document.querySelectorAll(sel))
      .find(x => /内容品合計金額|合計金額/.test(x.placeholder || ""));
    if (!f) f = fieldAfterText(["内容品合計金額"], sel);
    if (!f || f.offsetParent === null || f.disabled || f.readOnly) return;
    if (f.dataset.jpTotalInit) return;
    f.dataset.jpTotalInit = "1";
    if ((f.value || "").trim() === "" || (f.value || "").trim() === "0") {
      f.value = DEFAULT_TOTAL_VALUE;
      f.dispatchEvent(new Event("input", { bubbles: true }));
      f.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  // ============================================================
  // 送料 → ウルスタ（v1.34.0〜）
  //   Step4 の「合計」(info.totalCost = 郵便料金+諸料金) を「内容確認」を押した時にウルスタへ保留登録。
  //   控えメールが届いた時(=実際に印刷した時)にウルスタ側で追跡番号と照合して「海外送料」に入れる。
  //   完了画面などに追跡番号(XX123456789JP)が出ていれば、それも同じ手続き(flowId)に紐付けて送る。
  // ============================================================
  function sendPostage(extra) {
    let rec = null, flowId = null;
    try {
      rec = JSON.parse(sessionStorage.getItem("jpRecipient") || "null");
      flowId = sessionStorage.getItem("jpFlowId");
    } catch (_) {}
    if (!flowId) return;
    const data = Object.assign({ flowId, name: rec && rec.name, postal: rec && rec.postal }, extra);
    try { chrome.runtime.sendMessage({ type: "URUSTA_POSTAGE", data }, () => void chrome.runtime.lastError); } catch (_) {}
  }

  function readStep4Postage() {
    const cost = document.getElementById("info_totalCost") || document.querySelector('input[name="info.totalCost"]');
    if (!cost) return null;
    const w = document.getElementById("info_totalWeight") || document.querySelector('input[name="info.totalWeight"]');
    const d = document.getElementById("info_sendDate") || document.querySelector('select[name="info.sendDate"]');
    const c = Number(String(cost.value || "").replace(/[^0-9]/g, ""));
    if (!c) return null;
    return {
      cost: c,
      weight: Number(String((w && w.value) || "").replace(/[^0-9]/g, "")) || undefined,
      sendDate: d ? d.value : undefined
    };
  }

  let postageArmed = false;
  function armPostageOnConfirm() {
    if (postageArmed) return;
    postageArmed = true;
    document.addEventListener("click", (e) => {
      const el = e.target && e.target.closest && e.target.closest("a, button, input[type=button], input[type=submit]");
      if (!el) return;
      const txt = (el.value || el.textContent || "").replace(/\s/g, "");
      if (txt !== "内容確認" && txt !== "次へ") return;
      const p = readStep4Postage();
      if (p) sendPostage(p);
    }, true);
  }

  let trackingSent = false;
  function sendTrackingIfShown() {
    if (trackingSent) return;
    if (document.getElementById("info_totalCost")) return; // Step4 では出ない
    let flowId = null;
    try { flowId = sessionStorage.getItem("jpFlowId"); } catch (_) {}
    if (!flowId) return;
    const t = (document.body && document.body.innerText) || "";
    const found = Array.from(new Set(t.match(/\b[A-Z]{2}\d{9}JP\b/g) || []));
    if (found.length !== 1) return; // 履歴一覧など複数出ている画面では紐付けない
    trackingSent = true;
    sendPostage({ tracking: found[0] });
  }

  function runAll() {
    armPostageOnConfirm();
    sendTrackingIfShown();
    addStep2PastePanel();
    runStep3();
    runStep4();
    fillDefaultTotalValue();
  }

  // 初回＋DOM変化を監視（SPA的な画面切替に対応）
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", runAll);
  } else {
    runAll();
  }
  const observer = new MutationObserver(() => {
    // Step3/Step4から離れたらフラグをリセット
    if (!isStep3()) { step3Done = false; if (urustaState !== "loading") urustaState = "idle"; }
    if (!isStep4()) { step4Done = false; }
    runAll();
  });
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }
})();
