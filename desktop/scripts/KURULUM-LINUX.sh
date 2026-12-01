#!/usr/bin/env bash
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
INSTALL_DIR="/opt/medicom/bt-takip-agent"
SERVICE_NAME="bttakip-agent"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"

echo "================================================================"
echo "  BT Takip — Linux (systemd) Arka Plan Servisi Kurulumu"
echo "================================================================"

if [ "$EUID" -ne 0 ]; then
  exec sudo "$0" "$@"
fi

echo "[1/4] Eski servis durduruluyor (varsa)..."
systemctl stop "$SERVICE_NAME" 2>/dev/null || true
systemctl disable "$SERVICE_NAME" 2>/dev/null || true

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

echo "[3/4] systemd servisi olusturuluyor ($SERVICE_FILE)..."
cat <<EOF > "$SERVICE_FILE"
[Unit]
Description=Medicom BT Takip Envanter ve Telemetri Ajani
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}
ExecStart=${INSTALL_DIR}/Agent.Service
Restart=always
RestartSec=5
User=root

[Install]
WantedBy=multi-user.target
EOF

echo "[4/4] Servis etkinlestiriliyor ve baslatiliyor..."
systemctl daemon-reload
systemctl enable --now "$SERVICE_NAME"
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
echo "  Durum kontrolu: sudo systemctl status ${SERVICE_NAME}"
echo "================================================================"
