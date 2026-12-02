#!/usr/bin/env bash
# NABZ TUNNEL VPN — Encrypted Gateway Config & Key Backup Script
# Encrypts /etc/wireguard and /etc/nftables.conf with an age public key (never leaves plaintext archives).
set -euo pipefail

BACKUP_DIR="/var/backups/nabz"
RECIPIENT_FILE="/etc/nabz/backup.pub"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

if [[ ! -f "${RECIPIENT_FILE}" ]]; then
  echo "Missing age recipient public key at ${RECIPIENT_FILE}. Generate with: age-keygen -o backup.key && extract public key." >&2
  exit 1
fi

install -d -m 0700 "${BACKUP_DIR}"
umask 0077

tar -C / -cz \
  etc/wireguard \
  etc/nftables.conf \
  etc/ssh/sshd_config.d/99-nabz-sshd.conf \
  | age -R "${RECIPIENT_FILE}" -o "${BACKUP_DIR}/nabz-gw-${STAMP}.tar.gz.age"

# Prune backups older than 30 days
find "${BACKUP_DIR}" -type f -name 'nabz-gw-*.tar.gz.age' -mtime +30 -delete
echo "Encrypted backup created: ${BACKUP_DIR}/nabz-gw-${STAMP}.tar.gz.age"
