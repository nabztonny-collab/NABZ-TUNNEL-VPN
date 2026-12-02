#!/usr/bin/env bash
# NABZ TUNNEL VPN — Production Linux Gateway Hardening Bootstrap (Ubuntu 22.04 / 24.04 LTS)
# Configures nftables, SSH + TOTP MFA, WireGuard kernel forwarding, fail2ban, sysctl DDoS limits, and unattended upgrades.
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi

apt-get update -y
DEBIAN_FRONTEND=noninteractive apt-get install -y \
  wireguard wireguard-tools nftables fail2ban unattended-upgrades \
  libpam-google-authenticator age jq curl

# 1. Kernel forwarding & anti-spoofing / SYN flood sysctl hardening
cat >/etc/sysctl.d/99-nabz-vpn.conf <<'EOF'
net.ipv4.ip_forward=1
net.ipv6.conf.all.forwarding=1
net.ipv4.tcp_syncookies=1
net.ipv4.tcp_max_syn_backlog=4096
net.ipv4.conf.all.rp_filter=1
net.ipv4.conf.default.rp_filter=1
net.ipv4.conf.all.accept_redirects=0
net.ipv6.conf.all.accept_redirects=0
net.ipv4.conf.all.send_redirects=0
net.ipv4.icmp_echo_ignore_broadcasts=1
net.core.default_qdisc=fq
net.ipv4.tcp_congestion_control=bbr
EOF
sysctl --system

# 2. Apply nftables firewall rules & enable on boot
install -m 0640 -o root -g root deploy/nftables.conf /etc/nftables.conf
systemctl enable --now nftables
nft -f /etc/nftables.conf

# 3. Apply SSH hardening (requires admin account configured with authorized_keys + google-authenticator)
install -m 0644 deploy/99-nabz-sshd.conf /etc/ssh/sshd_config.d/99-nabz-sshd.conf
if ! grep -q "pam_google_authenticator.so" /etc/pam.d/sshd; then
  echo "auth required pam_google_authenticator.so" >> /etc/pam.d/sshd
fi
sshd -t && systemctl reload ssh

# 4. Fail2ban intrusion monitoring for SSH port 2222
cat >/etc/fail2ban/jail.d/nabz-ssh.conf <<'EOF'
[sshd]
enabled = true
port = 2222
filter = sshd
maxretry = 3
findtime = 10m
bantime = 2h
EOF
systemctl enable --now fail2ban

# 5. Automatic unattended security upgrades
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "[NABZ] Gateway OS hardening applied cleanly."
