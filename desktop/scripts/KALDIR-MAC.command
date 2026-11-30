#!/bin/bash
set -e

PLIST_PATH="/Library/LaunchDaemons/com.medicom.bttakip.agent.plist"
INSTALL_DIR="/Library/Application Support/Medicom/BT-Takip-Agent"

if [ "$EUID" -ne 0 ]; then
  exec sudo "$0" "$@"
fi

launchctl bootout system "$PLIST_PATH" 2>/dev/null || launchctl unload "$PLIST_PATH" 2>/dev/null || true
rm -f "$PLIST_PATH"
rm -rf "$INSTALL_DIR"

echo "BT Takip macOS Arka Plan Servisi kaldirildi."
read -n 1 -s -r -p "Cikmak icin bir tusa basin..."
echo ""
