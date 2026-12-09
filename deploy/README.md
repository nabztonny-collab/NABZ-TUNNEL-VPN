# NABZ TUNNEL VPN — Production Gateway Deployment & Hardening

Developed by **Nabz Technologies**.

## Included Server & V2Ray Provisioning Artifacts
- `install-v2ray-node.sh`: Single-command Ubuntu/Debian installer setting up Xray (`VLESS + WebSocket + TLS` on port `:443`) with Caddy automatic Let's Encrypt TLS, AdGuard DoH ad-blocking DNS, BBR congestion control, and UFW firewall rules. Outputs a ready-to-import `vless://` URI for the app's **`+ Add V2Ray`** dialog and a `NABZ_GATEWAYS_JSON` block.
- `nftables.conf`: Default-drop ingress firewall permitting only WireGuard (`UDP/51820` with per-source burst rate limits), hardened SSH (`TCP/2222` rate-limited), ICMP path MTU discovery, and strict `wg0` masquerade NAT.
- `99-nabz-sshd.conf`: Disables root login and password authentication, enforcing Ed25519/RSA key + TOTP MFA (`pam_google_authenticator`), AEAD ciphers (`chacha20-poly1305`, `aes256-gcm`), and 25-second login grace limits.
- `server-hardening.sh`: Configures `BBR` congestion control, `rp_filter` anti-spoofing, `tcp_syncookies`, `fail2ban` intrusion banning, `nftables`, SSH+MFA, and `unattended-upgrades`.
- `backup-encrypted.sh`: Produces `age`-encrypted configuration backups (`0700` permissions, 30-day retention) without storing unencrypted key archives on disk.

## Launching Live V2Ray Nodes (1 Command)
Point an `A` DNS record (for example `v2.yourdomain.com`) to any Ubuntu/Debian VPS and run:
```bash
sudo bash deploy/install-v2ray-node.sh --domain v2.yourdomain.com --region UG --label "Uganda Edge"
```
Paste the printed `vless://...` URI directly in **Select Server → + Add V2Ray** inside the app, OR embed it across all users via `NABZ_GATEWAYS_JSON`:
```json
[
  {
    "id": "gw-uganda-east-africa",
    "name": "Uganda / East Africa V2Ray",
    "country": "Uganda",
    "countryCode": "UG",
    "flag": "🇺🇬",
    "host": "v2.yourdomain.com",
    "ip": "<YOUR_VPS_PUBLIC_IP>",
    "port": 443,
    "tunnelMode": "vless-ws-tls",
    "tunnelPath": "/ws",
    "authSecret": "<GENERATED_UUID>",
    "regionLabel": "Kampala / East Africa V2Ray",
    "protocol": "V2Ray VLESS-WS-TLS",
    "provisioned": true
  }
]
```
Unprovisioned regional slots stay explicitly flagged as unprovisioned in the UI rather than inventing endpoints.
