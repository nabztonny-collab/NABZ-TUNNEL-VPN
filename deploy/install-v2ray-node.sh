#!/usr/bin/env bash
# NABZ TUNNEL VPN — Single-Command Production Xray (VLESS + WebSocket + TLS) Node Installer
# Tested on Ubuntu 22.04/24.04 & Debian 12
# Usage:
#   sudo bash install-v2ray-node.sh --domain v2.yourdomain.com [--region UG] [--label "Uganda Edge"]

set -euo pipefail

DOMAIN=""
REGION="DE"
LABEL="Nabz-V2Ray-Node"
WS_PATH="/ws"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --region) REGION="$(echo "$2" | tr '[:lower:]' '[:upper:]')"; shift 2 ;;
    --label)  LABEL="$2"; shift 2 ;;
    --path)   WS_PATH="$2"; shift 2 ;;
    *) echo "Unknown flag: $1"; exit 1 ;;
  esac
done

if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash $0 --domain your-domain.com"
  exit 1
fi

if [[ -z "$DOMAIN" ]]; then
  echo "Error: --domain is required (point an A record for your domain to this VPS public IP first)."
  exit 1
fi

apt-get update -y
apt-get install -y curl unzip jq ufw caddy

# Install Xray-core official binary
bash -c "$(curl -fsSL https://github.com/XTLS/Xray-install/raw/main/install-release.sh)" @ install

UUID="$(cat /proc/sys/kernel/random/uuid)"
PUBLIC_IP="$(curl -4 -fsSL https://api.ipify.org || hostname -I | awk '{print $1}')"

# Write hardened Xray config (VLESS-WS on 127.0.0.1:10086 + AdGuard DoH DNS filter)
install -d -m 755 /usr/local/etc/xray
cat > /usr/local/etc/xray/config.json <<EOF
{
  "log": { "loglevel": "warning" },
  "dns": {
    "servers": [
      "https+local://dns.adguard-dns.com/dns-query",
      "1.1.1.2"
    ]
  },
  "inbounds": [
    {
      "listen": "127.0.0.1",
      "port": 10086,
      "protocol": "vless",
      "settings": {
        "clients": [
          { "id": "${UUID}", "level": 0 }
        ],
        "decryption": "none"
      },
      "streamSettings": {
        "network": "ws",
        "wsSettings": {
          "path": "${WS_PATH}"
        }
      },
      "sniffing": {
        "enabled": true,
        "destOverride": ["http", "tls"]
      }
    }
  ],
  "outbounds": [
    { "protocol": "freedom", "tag": "direct" },
    { "protocol": "blackhole", "tag": "block" }
  ],
  "routing": {
    "domainStrategy": "IPIfNonMatch",
    "rules": [
      {
        "type": "field",
        "ip": ["geoip:private"],
        "outboundTag": "block"
      }
    ]
  }
}
EOF

# Configure Caddy reverse proxy for automatic HTTPS / Let's Encrypt TLS on :443
cat > /etc/caddy/Caddyfile <<EOF
${DOMAIN} {
  @v2ray_ws {
    path ${WS_PATH}
    header Connection *Upgrade*
    header Upgrade websocket
  }
  reverse_proxy @v2ray_ws 127.0.0.1:10086

  respond "NABZ TUNNEL Relay Online" 200
}
EOF

# Enable BBR + harden firewall
sysctl -w net.core.default_qdisc=fq >/dev/null || true
sysctl -w net.ipv4.tcp_congestion_control=bbr >/dev/null || true

ufw allow 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null || true

systemctl enable --now xray
systemctl restart xray
systemctl enable --now caddy
systemctl restart caddy

ENCODED_PATH="$(python3 -c "import urllib.parse; print(urllib.parse.quote('${WS_PATH}'))")"
ENCODED_LABEL="$(python3 -c "import urllib.parse; print(urllib.parse.quote('${LABEL}'))")"
VLESS_URI="vless://${UUID}@${DOMAIN}:443?type=ws&security=tls&sni=${DOMAIN}&path=${ENCODED_PATH}#${ENCODED_LABEL}"

echo ""
echo "========================================================================"
echo "NABZ TUNNEL VPN — V2Ray Node Active!"
echo "========================================================================"
echo "Paste this URI inside the app (+ Add V2Ray -> URI / Subscription):"
echo ""
echo "  ${VLESS_URI}"
echo ""
echo "Or set NABZ_GATEWAYS_JSON in your server environment:"
echo ""
cat <<JSON
[
  {
    "id": "gw-${REGION,,}-${RANDOM}",
    "name": "${LABEL}",
    "countryCode": "${REGION}",
    "host": "${DOMAIN}",
    "ip": "${PUBLIC_IP}",
    "port": 443,
    "tunnelMode": "vless-ws-tls",
    "tunnelPath": "${WS_PATH}",
    "authSecret": "${UUID}",
    "protocol": "V2Ray VLESS-WS-TLS",
    "provisioned": true
  }
]
JSON
echo "========================================================================"
