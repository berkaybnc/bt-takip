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

echo "[1/5] Eski servis durduruluyor (varsa)..."
launchctl bootout system "$PLIST_PATH" 2>/dev/null || launchctl unload "$PLIST_PATH" 2>/dev/null || true

echo "[2/5] Resmi Microsoft .NET 8 Runtime kontrol ediliyor..."
DOTNET_BIN=""
REAL_USER_HOME=""
if [ -n "${SUDO_USER:-}" ]; then
  REAL_USER_HOME="$(eval echo "~${SUDO_USER}")"
fi

for CAND in \
  "/usr/local/share/dotnet/dotnet" \
  "/opt/homebrew/bin/dotnet" \
  "${REAL_USER_HOME}/.dotnet/dotnet" \
  "/root/.dotnet/dotnet" \
  "$(command -v dotnet 2>/dev/null || true)"; do
  if [ -n "$CAND" ] && [ -x "$CAND" ]; then
    if "$CAND" --list-runtimes 2>/dev/null | grep -q "Microsoft.NETCore.App 8\."; then
      DOTNET_BIN="$CAND"
      break
    fi
  fi
done

if [ -z "$DOTNET_BIN" ]; then
  echo "    - Microsoft .NET 8 Runtime kuruluyor (/usr/local/share/dotnet)..."
  mkdir -p /usr/local/share/dotnet
  curl -fsSL https://dot.net/v1/dotnet-install.sh -o /tmp/dotnet-install.sh
  chmod +x /tmp/dotnet-install.sh
  /tmp/dotnet-install.sh --runtime dotnet --channel 8.0 --install-dir /usr/local/share/dotnet
  rm -f /tmp/dotnet-install.sh
  DOTNET_BIN="/usr/local/share/dotnet/dotnet"
fi
echo "    - Kullanilan .NET Runtime: $DOTNET_BIN"

echo "[3/5] Dosyalar '$INSTALL_DIR' klasorune kopyalaniyor..."
rm -rf "$INSTALL_DIR"
mkdir -p "$INSTALL_DIR"
cp -Rf "$SCRIPT_DIR/." "$INSTALL_DIR/"
rm -f "$INSTALL_DIR/KURULUM-MAC.command" "$INSTALL_DIR/KALDIR-MAC.command"

if [ -f "$INSTALL_DIR/agent-config.json" ]; then
  echo "    - agent-config.json kopyalandi."
else
  echo "    - UYARI: agent-config.json bulunamadi! Lutfen ZIP'i klasore cikarip tekrar deneyin."
fi

echo "[4/5] macOS LaunchDaemon servisi olusturuluyor..."
if [ -f "$INSTALL_DIR/Agent.Service.dll" ]; then
  PROG_ARGS="    <string>${DOTNET_BIN}</string>
    <string>${INSTALL_DIR}/Agent.Service.dll</string>"
else
  chmod +x "$INSTALL_DIR/Agent.Service" 2>/dev/null || true
  PROG_ARGS="    <string>${INSTALL_DIR}/Agent.Service</string>"
fi

cat <<EOF > "$PLIST_PATH"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${PROG_ARGS}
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

echo "[5/5] Servis baslatiliyor..."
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
