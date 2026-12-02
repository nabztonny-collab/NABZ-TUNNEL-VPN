# NABZ TUNNEL VPN — Production Gateway Deployment & Hardening

Developed by **Nabz Technologies**.

## Included Server Hardening Artifacts
- `nftables.conf`: Default-drop ingress firewall permitting only WireGuard (`UDP/51820` with per-source burst rate limits), hardened SSH (`TCP/2222` rate-limited), ICMP path MTU discovery, and strict `wg0` masquerade NAT.
- `99-nabz-sshd.conf`: Disables root login and password authentication, enforcing Ed25519/RSA key + TOTP MFA (`pam_google_authenticator`), AEAD ciphers (`chacha20-poly1305`, `aes256-gcm`), and 25-second login grace limits.
- `server-hardening.sh`: Configures `BBR` congestion control, `rp_filter` anti-spoofing, `tcp_syncookies`, `fail2ban` intrusion banning, `nftables`, SSH+MFA, and `unattended-upgrades`.
- `backup-encrypted.sh`: Produces `age`-encrypted configuration backups (`0700` permissions, 30-day retention) without storing unencrypted key archives on disk.

## Connecting Authorized Regional Gateways to NABZ TUNNEL VPN
Configure `NABZ_GATEWAYS_JSON` in the backend server environment with an array of provisioned gateway descriptors (never commit private keys):
```json
[
  {
    "id": "gw-uganda-east-africa",
    "name": "Uganda / East Africa Gateway",
    "country": "Uganda",
    "countryCode": "UG",
    "flag": "🇺🇬",
    "host": "ug-edge.example.com",
    "ip": "<AUTHORIZED_GATEWAY_IP>",
    "port": 51820,
    "regionLabel": "Kampala / East Africa Edge",
    "protocol": "WireGuard (Authorized Gateway)",
    "provisioned": true
  }
]
```
Unprovisioned regional slots stay explicitly flagged as unprovisioned in the UI rather than inventing endpoints.
