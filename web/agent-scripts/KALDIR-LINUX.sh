#!/usr/bin/env bash
set -e

SERVICE_NAME="bttakip-agent"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
INSTALL_DIR="/opt/medicom/bt-takip-agent"

if [ "$EUID" -ne 0 ]; then
  exec sudo "$0" "$@"
fi

systemctl stop "$SERVICE_NAME" 2>/dev/null || true
systemctl disable "$SERVICE_NAME" 2>/dev/null || true
rm -f "$SERVICE_FILE"
systemctl daemon-reload
rm -rf "$INSTALL_DIR"

echo "BT Takip Linux Arka Plan Servisi kaldirildi."
