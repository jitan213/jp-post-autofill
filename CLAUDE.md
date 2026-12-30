# CLAUDE.md — 国際郵便マイページ 住所オートフィル 開発コンテキスト

このファイルは Claude Code が開発を引き継ぐための引き継ぎ書です。
まずこれを読めば、何のプロジェクトか・どう動かすか・次に何をすべきかが分かります。

## これは何か

日本郵便「国際郵便マイページ」(int-mypage.post.japanpost.jp) の発送入力を
自動化する Chrome/Brave 拡張（Manifest V3）。eBay輸出セラーが、毎回同じ
住所入力・発送種別選択・内容品登録を手作業でやる手間を消すのが目的。

ユーザー（じん / J Export Japan）はコード非経験者。Mac + Galaxy Z Fold6 を使用。
Fold6 では Lemur Browser で拡張を使う。

## フォルダ構成（このzipの中身）

- `jp-post-autofill/` … 拡張本体（これがChromeに読み込まれる実体）
  - `manifest.json` … MV3。**key を含む**（拡張ID固定用。消さないこと）
  - `content.js`   … 郵便局サイトに注入。Step2住所入力＆Step3自動処理の本体
  - `popup.html` / `popup.js` … ポップアップUI。住所貼り付け解析＆更新確認
  - `parser.js` … 住所解析の共通部品（parseAddress / toAscii / listReplacements / 州・郵便番号テーブル）。
    popup.html と content script（parser.js → content.js の順）の両方で読み込む（v1.31.0〜）
  - `background.js` … ウルスタ連携（実重量取得・追跡番号登録）
  - `gmail.js` … Gmail上で日本郵便の控えメールを読み、ウルスタへ追跡番号を登録（v1.30.0〜）
- `jp-post-server/` … Fold6配布用のミニ配信サーバー（依存ゼロ, port 3999）
  - `server.js` … `/` で配布ページHTML, `/version.json`, `/jp-post-autofill.zip`
  - `version.json` / `jp-post-autofill.zip` … 配信物
  - `update.command` … Mac用ワンクリック更新（サーバーからzip取得しext上書き）
- `jp-post-agent/` … Mac常駐の自動更新（launchd）
  - `sync.sh` … ~/Downloads の最新 jp-post-autofill-v*.zip を見て ext を上書き
  - `com.jexport.jppost.sync.plist` … 30秒ごと実行のlaunchd定義
  - `install-agent.command` / `uninstall-agent.command`

## 現在のバージョン: 1.37.0

- v1.37.0: 州名の無い住所を入力する時は、州名欄に残った前の値を消す。

## Macの自動更新（GitHub直接取り込み）

`jp-post-agent/install-github-sync.sh` を一度実行すると、launchd が1分ごとに GitHub の
version.json を見て ~/Documents/jp-post-ext を更新する（Downloads への zip 保存は不要）。
push したら、ユーザーは丸矢印を押すだけ。

## 公開配信 (v1.12.0〜)

GitHub Releases を「常時公開の配信URL」として使用。Macサーバー起動不要で
Fold6が出先からも更新可能。

- リポジトリ: https://github.com/jitan213/jp-post-autofill (Public)
- 最新zip固定URL: https://github.com/jitan213/jp-post-autofill/releases/latest/download/jp-post-autofill.zip
- 最新版情報:     https://github.com/jitan213/jp-post-autofill/releases/latest/download/version.json
- popup.js の候補: Tailscale/localhost → GitHub の順で ping。どれか繋がった方から更新。

### 新版リリース手順（gh CLI）
```
cd /Users/kamiyamajitan/Downloads/jp-post-autofill-project
# manifest.json と version.json のバージョンを上げる
# zip再ビルド
(cd jp-post-autofill && zip -rq ../jp-post-server/jp-post-autofill.zip . -x "*.DS_Store")
git add -A && git commit -m "vX.Y.Z: ..." && git push
gh release create vX.Y.Z jp-post-server/jp-post-autofill.zip jp-post-server/version.json --title "vX.Y.Z" --notes "..."
```

## 拡張の機能（実装済み）

### Step2「お届け先入力」
- ポップアップに eBay の「お届け先」ブロックを貼り付け → 名前/住所/州/郵便番号/
  国名/電話 に自動振り分け（popup.js の parseAddress）。国別の郵便番号形式・
  米加豪の州略称に対応。1行30字/名前3行・住所6行で自動改行。
- 「フォームに入力」で content.js が各欄を埋める（ラベル文字→直後のinputを探す方式）。
- 国名は郵便局のプルダウンから前方一致で自動選択。
- **Step2画面内の貼り付け欄（v1.31.0〜）**: 拡張アイコンを押さなくても、ステップ表示(.form__breadcrumbs)の直後に
  #jp-paste-panel を設置。貼り付けると 250ms 後に parseAddress → toAscii → fillAddressForm で自動入力し、
  解析結果・特殊文字の置換一覧・入力結果を表示。「もう一度入力」「クリア」ボタンあり。
  fillAddressForm は popup の FILL_ADDRESS と共通。fieldAfterText は拡張自身の部品(#jp-paste-panel 等)の
  文字・入力欄を無視する（パネル内の「住所」「郵便番号」の文字に誤反応しないため）。
- **州名フォールバック (v1.10.0〜)**: 住所テキストに州が無くても郵便番号から推定して埋める。
  - フランス: 郵便番号先頭2桁 → 県名（FR_DEPT テーブル。20xxx はコルシカ、97x は海外県）
  - 米国: ZIP 先頭3桁 → 州略称（US_ZIP_RANGES）
  - カナダ: 郵便番号先頭アルファベット → 州略称（CA_POSTAL_TO_PROV）
  - 豪州: postcode → 州略称（AU_POSTCODE_RANGES）
  - 実装: popup.js の predictStateFromPostal()。住所抽出で state が空だった時だけ動く。
- **州名推定の拡張 (v1.19.0〜)**: ブラジルはUF略称(SP等)を住所から抽出、無ければCEPレンジ(BR_CEP_RANGES)で推定。
  メキシコ: CP先頭2桁→州名(MX_CP_RANGES)。スペイン: 先頭2桁→県名(ES_PROV)。
  それでも空なら住所行末の「, XX」「- XX」(大文字2〜3字)を州名とみなす。推定時はステータスに表示。
- **特殊文字の自動変換 (v1.17.0〜)**: 郵便局サイトは半角英数記号のみ受付のため、toAscii() で
  ú→u, ß→ss, ø→o, 全角→半角, 曲がり引用符→' 等に変換（貼り付け時とフォーム入力直前）。
  置き換えた文字は popup の #convNote（黄色枠）に「ú → u」の形で一覧表示（v1.18.0〜）。
- **GitHub常時更新ルール**: 変更を入れたら毎回 version を上げ、zip/version.json を再生成し、
  push と gh release create まで行う（ユーザー要望 2026-12-12）。

### Step3「発送種別と内容品」
- v1.21.0〜: Step3画面（URL に MSM2100 を含む＝MSM2100Next）を開いた時点で毎回自動入力が発動
  （従来の sessionStorage "jpAutoStep3" フラグ経由でも発動）。ページ読み込みごとに1回、約4.5秒リトライ。
  内容品1の開閉判定は placeholder="名称" の入力欄が見えているか（contentOneIsOpen）。
  見出しは「内容品１」（全角数字）なので正規表現は [1１] で判定。
- **Step3 実DOM（2026-12-12 実機で確認、v1.25.0で対応）**:
  - 発送種別は文字なしのアイコンボタン。`input[type=radio][name=result-list]`（hidden）＋ `label[for=radioNN]` ＞ `i.icon*`。
    国際エアパケットは `i.icon3_2-air-packet`（radio10）。label をクリックすると選択され、内容品セクションが出現する。
    別の種別が既に選択済み（checkedプロパティ）なら触らない。
  - 種別を選ぶまで「内容品登録」は表示されない → isStep3() は URL(MSM2100)/form.naiyou-input__form/「発送種別と内容品」でも判定。
  - 内容品の見出し: `dl.naiyou__accordion > dt.accordion__toggle.naiyou__accordion__toggle`「内容品１」。開くと dt に .active。
    中身は `dd.accordion__body`。入力欄 placeholder: 名称 / 重量 / HSコード / 1個あたりの価格 / 個数。
  - 発送方法は `input[name=result-list2]`（種別選択前は disabled）。
  - 危険物チェック（v1.27.0で対応）: `input#items.danger[name=items.danger]`（非表示、idにドットあり）＋
    `label.kiken__label[for=items.danger]`。label クリックでONになることを実機で確認。
    もう1つの非表示チェック `#check1` は別物なので触らない。ページ読み込みごとに1回だけON（dangerDone）。
- 発動時: 国際エアパケット自動選択 / 内容品1トグルを開く / 個数=1 /
  「危険物に関しての確認」チェックON。**「次へ」は自動で押さない**（名称・価格は手入力）。
- **ウルスタ連携（v1.23.0〜）**: Step3で内容品1の「1個あたりの重量（g）」(placeholder=重量)が空なら、
  ウルスタ発送準備の「実重量」(orders.actual_weight_g)を入れる。
  - 宛先の受け渡し: popupの「フォームに入力」時、および Step2 の「次へ」クリック時にフォームの名前・郵便番号を
    sessionStorage "jpRecipient" に保存（content.js saveRecipient / captureRecipientFromForm）。
  - 取得: content.js → background.js へ "URUSTA_WEIGHT" メッセージ → background が
    http://localhost:3000/api/orders?status=all を credentials:include で GET（ウルスタのログインCookie使用。
    ウルスタ側の改修は不要・読み取りのみ）。未発送・未キャンセルの注文から 郵便番号一致(2点)+名前一致(2点/
    トークン一部1点) で3点以上、無ければ名前完全一致で選ぶ。同点は新しい sale_date 優先。
  - 結果は重量欄の下に #jp-urusta-note で表示（緑=入力した / 黄=未接続・未ログイン・該当なし・実重量未入力）。
  - manifest host_permissions に localhost:3000 / 127.0.0.1:3000 を追加。
  - v1.26.0〜: 名称(placeholder=名称)が空なら、ウルスタの商品名(orders.title / title_jp_cache)から推定して入れる
    （guessItemName）。カード系(card/TCG/PSA/promo/ポケカ等。SDカード等は除外)→"Trading card"、
    カメラ本体(camera/body/rangefinder/カメラ等。「for ○○ camera」は除外)→"camera w/o battery"、
    レンズ(lens/Nikkor/Takumar/レンズ/「50mm f1.8」形式等)→"camera lens"。判定不能(ポケモングッズ等)は空のまま。
    background は実重量が無くても一致した注文の title を返す（weight は空文字）。
  - v1.32.0〜: 上の3分類に当てはまらない商品は guessShortName で短い英語名を付ける。
    ① ITEM_DICT（Tea pot / Mug / Plush toy / Figure / Keychain / Video game / Book / Music box 等、英語・日本語の語で判定）
    ② 辞書に無ければ商品名から「From Japan」以降・宣伝語・ブランド(NOISE_WORDS)を除いた最後の2語。
    名称欄の下のお知らせに「選択肢に無い商品なので短い名前を付けました」と出す。
  - v1.33.0 修正: ウルスタの応答が内容品1が開く前に返ると、fieldAfterText の「1個あたりの重量」ラベル経由で
    非表示の重量欄を掴み、名称欄(非表示)が見つからず名称が飛ばされていた（Zach Chilton 様の Tea pot で発生）。
    weightFieldOfContent1 は表示中の欄だけ返す（閉じていれば待つ）。名称欄は nameFieldNear で同じ内容品(dd)内から探す。
  - 品名ボタン列の右端に「✕ 名称クリア」ボタン（その内容品の名称欄を空にする）。
  - v1.28.0〜: お知らせ表示を分割。名称の結果は名称欄の下（#jp-urusta-name-note）、
    実重量の結果は重量欄の下（#jp-urusta-note）。
- 価格初期値（v1.22.0〜）: placeholder「1個あたりの価格」の欄が空なら 3000 を入れる（DEFAULT_PRICE,
  fillDefaultPrice）。各欄1回だけ（data-jp-price-init）で、ユーザーが消した後は再入力しない。
- 品名クイックボタン（v1.20.0〜）: 各内容品の「自分の内容品帳から選択」と「一覧から選択」の
  間に設置（QUICK_NAMES = ["camera w/o battery","camera lens","Trading card"]）。押すとその内容品の
  「名称」欄(placeholder=名称)に入る。2つのボタンの共通親をflex化して中央に挟む（addQuickNameButtons）。
  Step2 経由でなくても内容品欄が見えていれば常に表示。

### Step4「発送関連情報入力」(v1.9.0〜)
- Step3 で「次へ」を押した瞬間に、表示中の内容品の Σ(1個あたりの重量 × 個数) を
  計算して sessionStorage "jpAutoStep4Weight" に保存。
- Step4 に遷移したら「総重量 (g)」欄が空なら自動で流し込む。既に値があれば触らない。
- 実装: calcStep3TotalWeight() / armStep4OnNext() / isStep4() / runStep4()。
- 内容品合計金額の初期値（v1.24.0〜）: 「内容品合計金額（円）」欄が空(または0)なら 3000 を入れる
  （DEFAULT_TOTAL_VALUE, fillDefaultTotalValue。runAll から毎回呼ぶが各欄1回だけ＝data-jp-total-init）。
- ウルスタ連携は 2026-12-12 に実機で動作確認済み（Bruno Lucas 様 201g が入った）。

### 送料 → ウルスタ「海外送料」（v1.34.0〜）
- Step4 実DOM: 総重量 `#info_totalWeight`、郵便料金 `#info_cost`、諸料金 `#info_insure`、合計 `#info_totalCost`（readonly）、
  発送予定日 `select#info_sendDate`、次へボタンは input[value=内容確認]。
- 送り状1枚ごとに flowId（sessionStorage "jpFlowId"。saveRecipient＝貼り付け入力/Step2「次へ」のたびに新規発行）。
- Step4 で「内容確認」クリック時に {flowId, name, postal, cost=合計, weight, sendDate} を background "URUSTA_POSTAGE" →
  ウルスタ POST /api/shipping/postage-pending（data/postage-pending.json に保留、flowId で upsert）。
- 以降の画面に追跡番号(XX#########JP)が1種類だけ表示されたら {flowId, tracking} を送って紐付け（履歴など複数なら送らない）。
- 控えメール処理時（ウルスタのIMAP自動取込 / 拡張gmail.js → POST /api/shipping/japanpost-mail のどちらも
  lib/japanpost-mail.ts の同じロジック）: 追跡番号を登録後、保留送料を ①追跡番号一致 ②同じ宛先・未使用・14日以内で
  総重量一致 → 無ければ最新 の順で選び、その追跡番号の注文の overseas_shipping_fee が 0/空なら入れる（同梱は1件目のみ）。
  入力済みなら変えない。反映済みの追跡番号は二重処理しない。
- 誤って同じ商品の送り状を複数作っても、メールが来る(=印刷した)1枚の送料だけが入る。
- 2026-12-12 ユーザー確認: **Step5/Step6(完了画面)には追跡番号は表示されない**。送り状を作成してGmailに送った時
  （控えメール）に初めて番号が付く。→ 完了画面での紐付けは実質動かないので、照合は 宛先(名前+郵便番号)＋
  総重量＋発送予定日（メールの「発送予定日」と Step4 の info.sendDate）で行う（v1.35.0 / urusta 側も対応）。
- ウルスタは本体が裏で1分ごとにGmailを確認する（発送準備画面を開いていなくても。止めるには .env.local に GMAIL_POLL=0）。

### 控えメール → ウルスタ追跡番号（v1.30.0〜）
- 送り状をゆうプリタッチで印刷すると ems-mypage@ml.post.japanpost.jp から「ご依頼主控」メールが届く。
- `gmail.js`（content script, https://mail.google.com/*）: 開いたメール本文(div.a3s)に「印刷用番号」があり、
  送信者 span[email=ems-mypage@…] または本文の決まり文句で日本郵便と判定したら、
  印刷用番号(=追跡番号, 例 LX339134148JP)・発送種別・＜お届け先＞の名前/郵便番号/国名・内容品1を抽出。
- v1.34.0〜: background "URUSTA_TRACKING" はウルスタの POST /api/shipping/japanpost-mail に丸投げ（送料反映も含む）。
  404（古いウルスタ）の時だけ下記の拡張側照合(registerUrustaTrackingLocal)を使う。
- （旧）background "URUSTA_TRACKING": /api/orders を取得 → 同じ追跡番号が既にあれば「登録済み」→
  未発送注文を実重量と同じスコアで照合 → 最高点の注文すべて（同梱）に PATCH /api/orders/:id
  {tracking_number, shipping_service(空の時のみ)}。別の追跡番号が入っている注文は上書きしない。
- 結果はメール本文の上にバナー表示（緑=登録 / 黄=見つからない・未ログイン等）。
- ウルスタ側（jitan213/urusta, commit eb1f154）: 発送準備の未発送カードでも DB の追跡番号/発送サービスを
  入力欄の初期値として表示するよう ShippingManager.tsx を修正（defaultInput）。

### 更新まわり
- v1.36.0〜: 拡張アイコンの赤バッジ「新」は廃止（ユーザー要望。復活させないこと）。新版の有無はポップアップ内だけに表示。
- manifest の key で拡張IDを固定（更新時に削除・再登録が不要）。
  現在の拡張ID: aabahnoobagmbaikkgkhojamidpadfhh
- Mac常駐エージェント（jp-post-agent）が ~/Downloads の最新zipを ~/Documents/jp-post-ext
  に自動反映。ユーザーは Chrome/Brave の「更新」(丸矢印)を押すだけ。
- **エージェント実体の場所（2026-07-04 移設）**: `~/Library/Application Support/jp-post-agent/`
  - `sync.sh` / `sync.log` / `.last_synced` / `launchd.err.log` / `launchd.out.log` すべてここ
  - 旧場所 `~/Documents/jp-post-agent/` は macOS の TCC (プライバシー保護) で launchd から
    "Operation not permitted" となり動かなくなったため移設。**Documents 配下に戻さないこと**。
  - plist は `~/Library/LaunchAgents/com.jexport.jppost.sync.plist` のまま（中身のパスだけ更新済）
  - 再登録: `launchctl bootout gui/$(id -u) <plist>` → `launchctl bootstrap gui/$(id -u) <plist>`
- Fold6 は jp-post-server を起動し http://100.93.41.106:3999 からzipを落として入れ直す。
- **v1.11.0〜のポップアップUI改修**: 「配布ページを開く」ボタンを廃止し、popup 内の
  `<a id="download" href="…zip" download>` で直接zipをDL（Lemurでも確実に落ちる形）。
  presetボタン/URLフィールドは `<details>詳細設定</details>` に格納。
  Fold6ワークフロー: Macでサーバー起動 → Fold6のポップアップ開く → 自動検出で
  新バージョンが出ればDLボタンが青く出る → クリックしてzipDL → Lemur拡張機能画面で読み込み。
- 拡張のアイコン: `jp-post-autofill/icons/icon{16,32,48,128}.png`（郵便局レッド背景に白抜き「郵」）。
  manifest の `icons` と `action.default_icon` から参照。

## ローカルでの動かし方 / 検証

拡張なのでビルド不要。素の HTML/CSS/JS。

- 構文チェック: `node --check jp-post-autofill/content.js` など
- DOM挙動の単体テストは jsdom で可能:
  `npm i jsdom --no-save` して、content.js 内の関数（fieldAfterText,
  parseAddress, selectAirPacket 等）を切り出してテストする。
- Chrome/Brave: chrome://extensions → デベロッパーモード →
  「パッケージ化されていない拡張機能を読み込む」で **jp-post-autofill/** を指定。
  ※ユーザー環境では実体は ~/Documents/jp-post-ext。開発時はこの jp-post-autofill/ を直接読んでよい。

## 重要な制約・ユーザーの好み

- ユーザーはコード非経験者。**完成した成果物を渡す**運用（部分パッチより全体）。
- ターミナルコマンドは1つずつ・フルパスで案内する。
- content.js はページ読み込み時に走る。**開きっぱなしのタブには効かない**
  （変更後はページをリロード or Step2から進み直す必要がある）。
- 郵便局サイトのDOMはラベル文字を手がかりに要素を探す作り（class名に依存しない）。
  郵便局側の文言変更に弱いので、動かない時はまず実DOMを確認する。
- key と拡張IDは固定資産。manifestからkeyを消さない。

## 既知の未確認事項 / 次にやること（TODO）

1. **（v1.25.0で発送種別・内容品1の実DOMは確認済み）** v1.8.0 の Step3 自動処理（エアパケ選択・危険物チェック・
   品名ボタン表示）を実際の郵便局ページで確認できていない。
   - 特に selectAirPacket() が郵便局の発送種別ボタンの実DOMに当たるか要確認。
     現状は "国際エアパケット" というテキスト/alt を持つ要素を探してクリックしている。
     実際のHTML構造（imgのalt か、隣接labelか、input[type=radio]か）を見て要調整。
   - （v1.27.0で確認済み）fillDangerCheck() は #items.danger の label をクリック。
   - openContentToggle() が内容品1の開閉をトグルできているか（既に開いている場合は触らない設計）。
2. 品名ボタンの候補追加・編集（QUICK_NAMES）。ユーザー要望で増える可能性。
3. Step3で「次へ」まで自動化するかは保留（現在は手動。名称・価格が手入力のため）。
4. Fold6(Lemur)での自動更新は未対応（フォルダ上書き方式が使えないため手動）。

## デバッグの勘所

- 拡張が古いまま反映されていない事故が多い。まず chrome://extensions で
  表示バージョンが最新か、読み込みフォルダのパスが正しいか（消えたDownloads内を
  指していないか）を確認する。
- content.js のログを増やすなら console.log を仕込み、郵便局ページの
  DevTools コンソールで確認。isStep2()/isStep3() の判定は innerText の
  文字列一致なので、文言が変わると誤判定する。

## 配布物の作り方（新バージョンを出す時）

1. jp-post-autofill/manifest.json と jp-post-server/version.json の version を上げる
2. `cd <このフォルダの親> && zip -rq /path/out/jp-post-autofill-vX.Y.Z.zip <このフォルダ>`
   ただし配布zip内の jp-post-server/jp-post-autofill.zip も更新すること
   （= jp-post-autofill/ だけを固めた zip を jp-post-server/ に置く）
3. ユーザーは ~/Downloads に置く → 常駐エージェントが ext を更新 → ブラウザで丸矢印
