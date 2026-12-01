#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
INSTALL_DIR="/Library/Application Support/Medicom/BT-Takip-Agent"
PLIST_PATH="/Library/LaunchDaemons/com.medicom.bttakip.agent.plist"
LABEL="com.medicom.bttakip.agent"

echo "================================================================"
echo "  BT Takip — macOS Arka Plan Servisi Kurulumu"
echo "================================================================"
echo ""
echo "Kurulum icin Mac yonetici sifreniz istenecektir..."

if [ "$EUID" -ne 0 ]; then
  exec sudo "$0" "$@"
fi

echo "[1/4] Eski servis durduruluyor (varsa)..."
launchctl bootout system "$PLIST_PATH" 2>/dev/null || launchctl unload "$PLIST_PATH" 2>/dev/null || true

echo "[2/4] Dosyalar '$INSTALL_DIR' klasorune kopyalaniyor..."
mkdir -p "$INSTALL_DIR"
cp -f "$SCRIPT_DIR/Agent.Service" "$INSTALL_DIR/Agent.Service"
chmod +x "$INSTALL_DIR/Agent.Service"
[ -f "$SCRIPT_DIR/appsettings.json" ] && cp -f "$SCRIPT_DIR/appsettings.json" "$INSTALL_DIR/appsettings.json"
if [ -f "$SCRIPT_DIR/agent-config.json" ]; then
  cp -f "$SCRIPT_DIR/agent-config.json" "$INSTALL_DIR/agent-config.json"
  echo "    - agent-config.json kopyalandi."
else
  echo "    - UYARI: agent-config.json bulunamadi, varsayilan ayarlar kullanilacak."
fi

# Gatekeeper karantina etiketini temizle ve Apple Silicon (M1-M6+) icin ad-hoc imzala
xattr -dr com.apple.quarantine "$INSTALL_DIR" 2>/dev/null || true
codesign --force --sign - "$INSTALL_DIR/Agent.Service" 2>/dev/null || true

echo "[3/4] macOS LaunchDaemon servisi olusturuluyor..."
cat <<EOF > "$PLIST_PATH"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${INSTALL_DIR}/Agent.Service</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${INSTALL_DIR}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>/var/log/bttakip-agent.log</string>
  <key>StandardErrorPath</key>
  <string>/var/log/bttakip-agent.err.log</string>
</dict>
</plist>
EOF

chown root:wheel "$PLIST_PATH"
chmod 644 "$PLIST_PATH"

echo "[4/4] Servis baslatiliyor..."
launchctl bootstrap system "$PLIST_PATH" 2>/dev/null || launchctl load -w "$PLIST_PATH"
sleep 4
if [ -f "$INSTALL_DIR/agent.log" ]; then
  echo ""
  echo "--- Ajan Baglanti Gunlugu ($INSTALL_DIR/agent.log) ---"
  tail -n 8 "$INSTALL_DIR/agent.log"
  echo "------------------------------------------------------"
fi

echo ""
echo "================================================================"
echo "  KURULUM TAMAMLANDI!"
echo "  BT Takip ajani macOS arka plan servisi olarak 7/24 calisir."
echo "  Bu Terminal penceresini kapatabilirsiniz."
echo "================================================================"
echo ""
read -n 1 -s -r -p "Cikmak icin bir tusa basin..."
echo ""
