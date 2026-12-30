#!/bin/bash
# GitHubの最新版を1分ごとに確認して ~/Documents/jp-post-ext に取り込む常駐を入れる。
# 取り込み後はChromeの丸矢印（再読み込み）を押すだけ。
set -e
AGENT="$HOME/Library/Application Support/jp-post-agent"
PLIST="$HOME/Library/LaunchAgents/com.jexport.jppost.sync.plist"
mkdir -p "$AGENT" "$HOME/Library/LaunchAgents" "$HOME/Documents/jp-post-ext"

cat > "$AGENT/sync.sh" <<'SYNC'
#!/bin/bash
EXT="$HOME/Documents/jp-post-ext"
BASE="https://raw.githubusercontent.com/jitan213/jp-post-autofill/main/jp-post-server"
LOG="$HOME/Library/Application Support/jp-post-agent/sync.log"
ver() { grep -o '"version"[[:space:]]*:[[:space:]]*"[0-9.]*"' | head -1 | grep -o '[0-9][0-9.]*'; }

NEW="$(curl -fsSL --max-time 20 "$BASE/version.json" | ver)"
[ -z "$NEW" ] && exit 0
CUR="$(cat "$EXT/manifest.json" 2>/dev/null | ver)"
CUR="${CUR:-0.0.0}"
[ "$NEW" = "$CUR" ] && exit 0
# 古い版への巻き戻しはしない
[ "$(printf '%s\n%s\n' "$CUR" "$NEW" | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)" = "$NEW" ] || exit 0

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fsSL --max-time 60 -o "$TMP/ext.zip" "$BASE/jp-post-autofill.zip" || exit 0
unzip -oq "$TMP/ext.zip" -d "$TMP/ext" || exit 0
[ "$(cat "$TMP/ext/manifest.json" | ver)" = "$NEW" ] || exit 0
if cp -R "$TMP/ext/." "$EXT/"; then
  echo "$(date '+%F %T') 反映: v$NEW" >> "$LOG"
else
  echo "$(date '+%F %T') 書き込み失敗: v$NEW" >> "$LOG"
fi
SYNC
chmod +x "$AGENT/sync.sh"

cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.jexport.jppost.sync</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$AGENT/sync.sh</string></array>
  <key>StartInterval</key><integer>60</integer>
  <key>RunAtLoad</key><true/>
</dict></plist>
PL

launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
/bin/bash "$AGENT/sync.sh"
echo "設定完了。現在のバージョン: $(grep -o '"version"[^,]*' "$HOME/Documents/jp-post-ext/manifest.json")"
