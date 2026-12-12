// ============================================================
// 国際郵便マイページ 住所オートフィル - popup.js
// 貼り付けた住所ブロックを解析し、content.js に送信する
// ============================================================

const $ = (id) => document.getElementById(id);

// ---- 国名リスト（判定用・英語大文字） ----
const COUNTRIES = [
  "UNITED STATES", "USA", "U.S.A", "UNITED STATES OF AMERICA",
  "UNITED KINGDOM", "GREAT BRITAIN", "ENGLAND", "SCOTLAND", "WALES", "NORTHERN IRELAND",
  "FRANCE", "GERMANY", "ITALY", "SPAIN", "PORTUGAL", "NETHERLANDS", "BELGIUM",
  "LUXEMBOURG", "SWITZERLAND", "AUSTRIA", "IRELAND", "DENMARK", "SWEDEN", "NORWAY",
  "FINLAND", "ICELAND", "POLAND", "CZECH REPUBLIC", "CZECHIA", "SLOVAKIA", "HUNGARY",
  "ROMANIA", "BULGARIA", "GREECE", "CROATIA", "SLOVENIA", "ESTONIA", "LATVIA",
  "LITHUANIA", "MALTA", "CYPRUS", "CANADA", "MEXICO", "BRAZIL", "ARGENTINA", "CHILE",
  "COLOMBIA", "PERU", "AUSTRALIA", "NEW ZEALAND", "SINGAPORE", "MALAYSIA", "THAILAND",
  "PHILIPPINES", "INDONESIA", "VIETNAM", "INDIA", "SOUTH KOREA", "KOREA", "TAIWAN",
  "HONG KONG", "CHINA", "ISRAEL", "TURKEY", "UNITED ARAB EMIRATES", "SAUDI ARABIA",
  "QATAR", "KUWAIT", "SOUTH AFRICA", "EGYPT", "MOROCCO", "UKRAINE", "SERBIA",
  "JAPAN", "MONACO", "ANDORRA", "LIECHTENSTEIN"
];

// マイページのプルダウン表記に合わせた正規化（別名 → 正式名）
const COUNTRY_ALIAS = {
  "USA": "UNITED STATES OF AMERICA",
  "U.S.A": "UNITED STATES OF AMERICA",
  "UNITED STATES": "UNITED STATES OF AMERICA",
  "UK": "UNITED KINGDOM",
  "ENGLAND": "UNITED KINGDOM",
  "SCOTLAND": "UNITED KINGDOM",
  "WALES": "UNITED KINGDOM",
  "NORTHERN IRELAND": "UNITED KINGDOM",
  "GREAT BRITAIN": "UNITED KINGDOM",
  "SOUTH KOREA": "KOREA",
  "CZECHIA": "CZECH REPUBLIC"
};

// 米国州の略称（州名欄の抽出に使用）
const US_STATES = new Set([
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS",
  "KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY",
  "NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV",
  "WI","WY","DC","PR","GU","VI","AA","AE","AP"
]);
const CA_PROVINCES = new Set(["AB","BC","MB","NB","NL","NS","NT","NU","ON","PE","QC","SK","YT"]);
const AU_STATES = new Set(["NSW","VIC","QLD","WA","SA","TAS","ACT","NT"]);

// ============================================================
// 州名が住所に書かれていない時のフォールバック用テーブル
// ============================================================

// フランス県: 郵便番号の先頭2桁 → 県名（アクセント記号なしで統一）
const FR_DEPT = {
  "01":"Ain","02":"Aisne","03":"Allier","04":"Alpes-de-Haute-Provence",
  "05":"Hautes-Alpes","06":"Alpes-Maritimes","07":"Ardeche","08":"Ardennes",
  "09":"Ariege","10":"Aube","11":"Aude","12":"Aveyron","13":"Bouches-du-Rhone",
  "14":"Calvados","15":"Cantal","16":"Charente","17":"Charente-Maritime",
  "18":"Cher","19":"Correze","21":"Cote-d'Or","22":"Cotes-d'Armor",
  "23":"Creuse","24":"Dordogne","25":"Doubs","26":"Drome","27":"Eure",
  "28":"Eure-et-Loir","29":"Finistere","30":"Gard","31":"Haute-Garonne",
  "32":"Gers","33":"Gironde","34":"Herault","35":"Ille-et-Vilaine",
  "36":"Indre","37":"Indre-et-Loire","38":"Isere","39":"Jura","40":"Landes",
  "41":"Loir-et-Cher","42":"Loire","43":"Haute-Loire","44":"Loire-Atlantique",
  "45":"Loiret","46":"Lot","47":"Lot-et-Garonne","48":"Lozere","49":"Maine-et-Loire",
  "50":"Manche","51":"Marne","52":"Haute-Marne","53":"Mayenne","54":"Meurthe-et-Moselle",
  "55":"Meuse","56":"Morbihan","57":"Moselle","58":"Nievre","59":"Nord",
  "60":"Oise","61":"Orne","62":"Pas-de-Calais","63":"Puy-de-Dome","64":"Pyrenees-Atlantiques",
  "65":"Hautes-Pyrenees","66":"Pyrenees-Orientales","67":"Bas-Rhin","68":"Haut-Rhin",
  "69":"Rhone","70":"Haute-Saone","71":"Saone-et-Loire","72":"Sarthe","73":"Savoie",
  "74":"Haute-Savoie","75":"Paris","76":"Seine-Maritime","77":"Seine-et-Marne",
  "78":"Yvelines","79":"Deux-Sevres","80":"Somme","81":"Tarn","82":"Tarn-et-Garonne",
  "83":"Var","84":"Vaucluse","85":"Vendee","86":"Vienne","87":"Haute-Vienne",
  "88":"Vosges","89":"Yonne","90":"Territoire de Belfort","91":"Essonne",
  "92":"Hauts-de-Seine","93":"Seine-Saint-Denis","94":"Val-de-Marne","95":"Val-d'Oise"
};
// フランス海外県（3桁）
const FR_OVERSEAS = {
  "971":"Guadeloupe","972":"Martinique","973":"Guyane",
  "974":"La Reunion","976":"Mayotte"
};

// カナダ: 郵便番号の先頭アルファベット → 州略称
const CA_POSTAL_TO_PROV = {
  "A":"NL","B":"NS","C":"PE","E":"NB",
  "G":"QC","H":"QC","J":"QC",
  "K":"ON","L":"ON","M":"ON","N":"ON","P":"ON",
  "R":"MB","S":"SK","T":"AB","V":"BC",
  "X":"NT","Y":"YT"
};

// 米国: ZIPの先頭3桁レンジ → 州略称
// 参考: USPS SCF 表。網羅的だが最頻レンジをカバー。
const US_ZIP_RANGES = [
  [ 5,  5,"NY"],[10, 27,"MA"],[28, 29,"RI"],[30, 38,"NH"],[39, 49,"ME"],
  [50, 59,"VT"],[60, 69,"CT"],[70, 89,"NJ"],[90, 98,"AE"],
  [100,119,"NY"],[120,149,"NY"],[150,196,"PA"],[197,199,"DE"],
  [200,205,"DC"],[206,219,"MD"],[220,246,"VA"],[247,268,"WV"],
  [270,289,"NC"],[290,299,"SC"],[300,319,"GA"],[320,349,"FL"],
  [340,344,"AA"],[350,369,"AL"],[370,385,"TN"],[386,397,"MS"],[398,399,"GA"],
  [400,427,"KY"],[430,459,"OH"],[460,479,"IN"],[480,499,"MI"],
  [500,528,"IA"],[530,549,"WI"],[550,567,"MN"],[570,577,"SD"],
  [580,588,"ND"],[590,599,"MT"],[600,629,"IL"],[630,658,"MO"],
  [660,679,"KS"],[680,693,"NE"],[700,714,"LA"],[716,729,"AR"],
  [730,749,"OK"],[750,799,"TX"],[800,816,"CO"],[820,831,"WY"],
  [832,838,"ID"],[840,847,"UT"],[850,865,"AZ"],[870,884,"NM"],
  [889,898,"NV"],[900,961,"CA"],[962,966,"AP"],[967,968,"HI"],
  [970,979,"OR"],[980,994,"WA"],[995,999,"AK"]
];

// オーストラリア: postcode → state
const AU_POSTCODE_RANGES = [
  [800, 899,"NT"],[900, 999,"NT"],
  [1000,1999,"NSW"],[2000,2599,"NSW"],[2600,2618,"ACT"],[2619,2899,"NSW"],
  [2900,2920,"ACT"],[2921,2999,"NSW"],[3000,3999,"VIC"],[4000,4999,"QLD"],
  [5000,5999,"SA"],[6000,6999,"WA"],[7000,7999,"TAS"]
];

// ブラジル: 州略称（UF）
const BR_STATES = new Set([
  "AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR",
  "PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"
]);
// ブラジル: CEP（先頭5桁）レンジ → 州略称
const BR_CEP_RANGES = [
  [1000,19999,"SP"],[20000,28999,"RJ"],[29000,29999,"ES"],[30000,39999,"MG"],
  [40000,48999,"BA"],[49000,49999,"SE"],[50000,56999,"PE"],[57000,57999,"AL"],
  [58000,58999,"PB"],[59000,59999,"RN"],[60000,63999,"CE"],[64000,64999,"PI"],
  [65000,65999,"MA"],[66000,68899,"PA"],[68900,68999,"AP"],[69000,69299,"AM"],
  [69300,69399,"RR"],[69400,69899,"AM"],[69900,69999,"AC"],[70000,72799,"DF"],
  [72800,72999,"GO"],[73000,73699,"DF"],[73700,76799,"GO"],[76800,76999,"RO"],
  [77000,77999,"TO"],[78000,78899,"MT"],[79000,79999,"MS"],[80000,87999,"PR"],
  [88000,89999,"SC"],[90000,99999,"RS"]
];

// メキシコ: CP先頭2桁 → 州名
const MX_CP_RANGES = [
  [0,16,"Ciudad de Mexico"],[20,20,"Aguascalientes"],[21,22,"Baja California"],
  [23,23,"Baja California Sur"],[24,24,"Campeche"],[25,27,"Coahuila"],[28,28,"Colima"],
  [29,30,"Chiapas"],[31,33,"Chihuahua"],[34,35,"Durango"],[36,38,"Guanajuato"],
  [39,41,"Guerrero"],[42,43,"Hidalgo"],[44,49,"Jalisco"],[50,57,"Estado de Mexico"],
  [58,61,"Michoacan"],[62,62,"Morelos"],[63,63,"Nayarit"],[64,67,"Nuevo Leon"],
  [68,71,"Oaxaca"],[72,75,"Puebla"],[76,76,"Queretaro"],[77,77,"Quintana Roo"],
  [78,79,"San Luis Potosi"],[80,82,"Sinaloa"],[83,85,"Sonora"],[86,86,"Tabasco"],
  [87,89,"Tamaulipas"],[90,90,"Tlaxcala"],[91,96,"Veracruz"],[97,97,"Yucatan"],
  [98,99,"Zacatecas"]
];

// スペイン: 郵便番号先頭2桁 → 県名
const ES_PROV = {
  "01":"Alava","02":"Albacete","03":"Alicante","04":"Almeria","05":"Avila","06":"Badajoz",
  "07":"Baleares","08":"Barcelona","09":"Burgos","10":"Caceres","11":"Cadiz","12":"Castellon",
  "13":"Ciudad Real","14":"Cordoba","15":"A Coruna","16":"Cuenca","17":"Girona","18":"Granada",
  "19":"Guadalajara","20":"Gipuzkoa","21":"Huelva","22":"Huesca","23":"Jaen","24":"Leon",
  "25":"Lleida","26":"La Rioja","27":"Lugo","28":"Madrid","29":"Malaga","30":"Murcia",
  "31":"Navarra","32":"Ourense","33":"Asturias","34":"Palencia","35":"Las Palmas","36":"Pontevedra",
  "37":"Salamanca","38":"Santa Cruz de Tenerife","39":"Cantabria","40":"Segovia","41":"Sevilla",
  "42":"Soria","43":"Tarragona","44":"Teruel","45":"Toledo","46":"Valencia","47":"Valladolid",
  "48":"Bizkaia","49":"Zamora","50":"Zaragoza","51":"Ceuta","52":"Melilla"
};

function lookupRange(n, ranges) {
  for (const [s, e, v] of ranges) if (n >= s && n <= e) return v;
  return "";
}

// ---- 郵便番号 → 州名の推定（住所に州が無い場合の補完） ----
function predictStateFromPostal(country, postal) {
  if (!postal || !country) return "";
  const c = country.toUpperCase();
  const p = postal.replace(/\s/g, "").toUpperCase();

  if (c.includes("FRANCE")) {
    if (/^\d{5}$/.test(p)) {
      const two = p.slice(0, 2);
      if (two === "20") {
        const n = parseInt(p, 10);
        return (n >= 20000 && n <= 20190) ? "Corse-du-Sud" : "Haute-Corse";
      }
      const three = p.slice(0, 3);
      return FR_OVERSEAS[three] || FR_DEPT[two] || "";
    }
    return "";
  }

  if (c.includes("CANADA")) {
    const first = p.charAt(0);
    return CA_POSTAL_TO_PROV[first] || "";
  }

  if (c.includes("UNITED STATES")) {
    const m = p.match(/^(\d{3})/);
    if (!m) return "";
    const prefix = parseInt(m[1], 10);
    for (const [s, e, st] of US_ZIP_RANGES) {
      if (prefix >= s && prefix <= e) return st;
    }
    return "";
  }

  if (c.includes("BRAZIL")) {
    const m = p.match(/^(\d{5})/);
    return m ? lookupRange(parseInt(m[1], 10), BR_CEP_RANGES) : "";
  }

  if (c.includes("MEXICO")) {
    const m = p.match(/^(\d{5})$/);
    return m ? lookupRange(parseInt(p.slice(0, 2), 10), MX_CP_RANGES) : "";
  }

  if (c.includes("SPAIN")) {
    const m = p.match(/^(\d{5})$/);
    return m ? (ES_PROV[p.slice(0, 2)] || "") : "";
  }

  if (c.includes("AUSTRALIA")) {
    const m = p.match(/^(\d{3,4})/);
    if (!m) return "";
    const n = parseInt(m[1], 10);
    for (const [s, e, st] of AU_POSTCODE_RANGES) {
      if (n >= s && n <= e) return st;
    }
    return "";
  }

  return "";
}

// ---- 郵便番号パターン（国別） ----
function postalPatterns(countryUpper) {
  const c = countryUpper;
  if (c.includes("UNITED KINGDOM")) return [/\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/i];
  if (c.includes("CANADA")) return [/\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/i];
  if (c.includes("UNITED STATES")) return [/\b\d{5}(?:-\d{4})?\b/];
  if (c.includes("NETHERLANDS")) return [/\b\d{4}\s?[A-Z]{2}\b/];
  if (c.includes("POLAND")) return [/\b\d{2}-\d{3}\b/];
  if (c.includes("BRAZIL")) return [/\b\d{5}-?\d{3}\b/];
  if (c.includes("PORTUGAL")) return [/\b\d{4}-\d{3}\b/];
  if (c.includes("JAPAN")) return [/\b\d{3}-?\d{4}\b/];
  if (c.includes("KOREA")) return [/\b\d{5}\b/];
  if (c.includes("AUSTRALIA") || c.includes("NEW ZEALAND") || c.includes("SWITZERLAND") ||
      c.includes("AUSTRIA") || c.includes("BELGIUM") || c.includes("DENMARK") ||
      c.includes("NORWAY") || c.includes("LUXEMBOURG") || c.includes("HUNGARY")) return [/\b\d{4}\b/];
  // フランス・ドイツ・イタリア・スペインなど5桁圏 + 汎用
  return [/\b\d{5}\b/, /\b\d{4,7}\b/];
}

// ---- 電話番号らしい行か ----
function isPhoneLine(line) {
  const digits = (line.match(/\d/g) || []).length;
  return digits >= 7 && /^[+＋]?[\d\s\-().]+$/.test(line.trim());
}

// ---- 特殊文字 → 半角英数記号に変換（郵便局サイトは ú ß 等を受け付けない） ----
const SPECIAL_MAP = {
  "ß": "ss", "ẞ": "SS", "Æ": "AE", "æ": "ae", "Œ": "OE", "œ": "oe",
  "Ø": "O", "ø": "o", "Ł": "L", "ł": "l", "Đ": "D", "đ": "d", "Ð": "D", "ð": "d",
  "Þ": "TH", "þ": "th", "ı": "i", "Ħ": "H", "ħ": "h",
  "‘": "'", "’": "'", "‚": ",", "“": '"', "”": '"', "„": '"', "´": "'", "`": "'",
  "–": "-", "—": "-", "‐": "-", "‑": "-", "−": "-", "…": "...",
  "º": "o", "ª": "a", "°": "o", "№": "No", "\u00A0": " "
};
function toAscii(str) {
  if (!str) return "";
  let s = str.normalize("NFKC"); // 全角英数→半角 など
  s = s.replace(/[^\x00-\x7F]/g, ch => SPECIAL_MAP[ch] ?? ch);
  s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); // ú→u, ç→c, ã→a
  s = s.replace(/[^\x00-\x7F]/g, ch => SPECIAL_MAP[ch] ?? ch);
  s = s.replace(/[^\x00-\x7F]/g, ""); // それでも残った非ASCIIは削除
  return s.replace(/[ \t]{2,}/g, " ");
}

// 置き換えた文字の一覧を作る（例: [["ú","u"],["ß","ss"]]）
function listReplacements(str) {
  const seen = new Map();
  for (const ch of (str || "")) {
    if (/[\x00-\x7F]/.test(ch) || seen.has(ch) || /\s/.test(ch)) continue;
    seen.set(ch, toAscii(ch));
  }
  return [...seen.entries()];
}
function showConvNote(pairs) {
  const el = $("convNote");
  if (!pairs.length) { el.style.display = "none"; el.innerHTML = ""; return; }
  const esc = (t) => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  el.innerHTML = "⚠ <b>特殊文字を置き換えました</b>（郵便局サイトは半角英数記号のみ）<br>" +
    pairs.map(([a, b]) => `<span class="pair">${esc(a)} → ${b ? esc(b) : "（削除）"}</span>`).join("");
  el.style.display = "block";
}

// ---- メイン解析 ----
function parseAddress(text) {
  text = toAscii(text);
  const out = { name: "", address: "", state: "", postal: "", country: "", phone: "" };
  let lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return out;

  // 1) 電話番号（どの行にあっても拾う）
  const phoneIdx = lines.findIndex(isPhoneLine);
  if (phoneIdx !== -1) {
    out.phone = lines[phoneIdx].replace(/＋/g, "+");
    lines.splice(phoneIdx, 1);
  }

  // 2) 国名（末尾側から国名リストに一致する行を探す）
  let countryIdx = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const up = lines[i].toUpperCase().replace(/\./g, "").trim();
    const hit = COUNTRIES.find(c => up === c || up === c.replace(/\./g, ""));
    if (hit) { countryIdx = i; out.country = COUNTRY_ALIAS[hit] || hit; break; }
  }
  if (countryIdx === -1 && lines.length >= 3) {
    // リストに無い国でも、最終行が英字のみなら国名とみなす
    const last = lines[lines.length - 1];
    if (/^[A-Za-z .'()-]+$/.test(last)) {
      countryIdx = lines.length - 1;
      out.country = last.toUpperCase();
    }
  }
  if (countryIdx !== -1) lines.splice(countryIdx, 1);

  // 3) 名前 = 先頭行
  out.name = lines.shift() || "";

  // 4) 郵便番号・州名を残りの行から抽出
  const patterns = postalPatterns(out.country);
  for (let i = lines.length - 1; i >= 0 && !out.postal; i--) {
    for (const p of patterns) {
      const m = lines[i].match(p);
      if (m) {
        out.postal = m[0].toUpperCase();
        lines[i] = lines[i].replace(m[0], "").replace(/\s{2,}/g, " ").replace(/[,、]\s*$/, "").trim();
        break;
      }
    }
  }

  // 州名（US/CA/AU）: 行内の2〜3文字の略称トークンを探す
  const stateSets =
    out.country.includes("UNITED STATES") ? US_STATES :
    out.country.includes("CANADA") ? CA_PROVINCES :
    out.country.includes("AUSTRALIA") ? AU_STATES :
    out.country.includes("BRAZIL") ? BR_STATES : null;
  if (stateSets) {
    for (let i = lines.length - 1; i >= 0 && !out.state; i--) {
      const tokens = lines[i].split(/[\s,]+/);
      for (let t = tokens.length - 1; t >= 0; t--) {
        const tok = tokens[t].toUpperCase().replace(/[.,]/g, "");
        if (stateSets.has(tok)) {
          out.state = tok;
          tokens.splice(t, 1);
          lines[i] = tokens.join(" ").replace(/\s{2,}/g, " ").replace(/[\s,、\/-]+$/, "").trim();
          break;
        }
      }
    }
  }

  // 州名がまだ空なら、郵便番号から推定して埋める
  // （フランスは県、カナダは郵便番号先頭文字、米国はZIP、豪州はpostcodeから）
  if (!out.state) {
    out.state = predictStateFromPostal(out.country, out.postal);
    if (out.state) out.stateGuessed = "郵便番号";
  }

  // それでも空なら、住所の行末「, XX」「- XX」（2〜3文字の大文字略称）を州名とみなす
  if (!out.state) {
    for (let i = lines.length - 1; i >= 1; i--) {
      const m = lines[i].match(/^(.*\S)\s*[,\-\/]\s*([A-Z]{2,3})$/);
      if (m) {
        out.state = m[2];
        out.stateGuessed = "住所";
        lines[i] = m[1].trim();
        break;
      }
    }
  }

  // 5) 残り全部が住所
  out.address = lines.filter(Boolean).join("\n");
  return out;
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
