import QRCode from 'qrcode';
import { VPNServer, NetworkPayload } from '../types/vpn';

function escapeXml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeHost(host: string): string {
  return String(host || 'security.cloudflare-dns.com').replace(/[^a-zA-Z0-9.-]/g, '') || 'security.cloudflare-dns.com';
}

/**
 * Generates an official Apple iOS / macOS DNS-over-HTTPS Configuration Profile (.mobileconfig)
 * matching NABZ TUNNEL VPN's active encrypted DNS shield resolvers.
 */
export function generateAppleMobileConfig(
  server: VPNServer,
  payload: NetworkPayload,
  username: string = 'nabz-user'
): string {
  const profileUUID = '9B31284A-6E43-4C41-9257-' + Math.floor(100000000000 + Math.random() * 900000000000);
  const dnsUUID = '8A20193B-5D32-3B30-8146-' + Math.floor(100000000000 + Math.random() * 900000000000);
  const dohHost = sanitizeHost(server.host);
  const dohPath = server.dohPath || '/dns-query';
  const dohUrl = `https://${dohHost}${dohPath}`;
  const dnsIp = escapeXml(server.dns || server.ip || '1.1.1.2');
  const secondaryDnsIp = escapeXml(server.secondaryDns || server.dns || '1.0.0.2');
  const safeName = escapeXml(server.name);
  const safePayload = escapeXml(payload.name);
  const safeUser = escapeXml(username);

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>PayloadContent</key>
	<array>
		<dict>
			<key>DNSSettings</key>
			<dict>
				<key>DNSProtocol</key>
				<string>HTTPS</string>
				<key>ServerAddresses</key>
				<array>
					<string>${dnsIp}</string>
					<string>${secondaryDnsIp}</string>
				</array>
				<key>ServerURL</key>
				<string>${escapeXml(dohUrl)}</string>
			</dict>
			<key>PayloadDescription</key>
			<string>Configures Encrypted DNS-over-HTTPS (${safePayload}) for ${safeUser}.</string>
			<key>PayloadDisplayName</key>
			<string>NABZ Encrypted DNS (${safeName})</string>
			<key>PayloadIdentifier</key>
			<string>com.nabz.tunnel.dns.${dnsUUID}</string>
			<key>PayloadType</key>
			<string>com.apple.dnsSettings.managed</string>
			<key>PayloadUUID</key>
			<string>${dnsUUID}</string>
			<key>PayloadVersion</key>
			<integer>1</integer>
		</dict>
	</array>
	<key>PayloadDescription</key>
	<string>NABZ TUNNEL VPN Encrypted DNS Profile for Apple iOS and macOS - Developed by Nabz Technologies</string>
	<key>PayloadDisplayName</key>
	<string>NABZ TUNNEL Encrypted DNS</string>
	<key>PayloadIdentifier</key>
	<string>com.nabz.tunnel.profile.${profileUUID}</string>
	<key>PayloadOrganization</key>
	<string>Nabz Technologies</string>
	<key>PayloadRemovalDisallowed</key>
	<false/>
	<key>PayloadType</key>
	<string>Configuration</string>
	<key>PayloadUUID</key>
	<string>${profileUUID}</string>
	<key>PayloadVersion</key>
	<integer>1</integer>
</dict>
</plist>`;
}

/**
 * Generates an unprovisioned WireGuard client template (.conf).
 * Requires user-supplied private key, server public key, and authorized WireGuard endpoint.
 */
export function generateWireGuardConfig(
  server: VPNServer,
  username: string = 'nabz-user'
): string {
  const safeHost = sanitizeHost(server.host);
  return `[Interface]
# NABZ TUNNEL VPN - External WireGuard Template
# Client: ${username.replace(/[\r\n]/g, '')}
# DNS Guard: ${server.name} (${server.dns || server.ip})
PrivateKey = <REPLACE_WITH_YOUR_CLIENT_PRIVATE_KEY>
Address = 10.66.66.2/32, fd42:42:42::2/128
DNS = ${server.dns || '1.1.1.2'}, ${server.secondaryDns || '1.0.0.2'}
MTU = 1280

[Peer]
# Replace with your authorized WireGuard server details
PublicKey = <REPLACE_WITH_YOUR_SERVER_PUBLIC_KEY>
AllowedIPs = 0.0.0.0/0, ::/0
Endpoint = ${safeHost}:51820
PersistentKeepalive = 25
`;
}

/**
 * Generates an external client template URI (requires user's own VPN server endpoint/credentials)
 */
export function generateTunnelUri(
  server: VPNServer,
  payload: NetworkPayload,
  _username: string = 'nabz-user'
): string {
  const host = sanitizeHost(payload.sniBugHost || server.host);
  const port = Number(server.port) || 443;
  return `dns+https://${host}:${port}${server.dohPath || '/dns-query'}#NABZ-${encodeURIComponent(server.name)}`;
}

/**
 * Generates Data URL QR code from string
 */
export async function generateQrDataUrl(text: string): Promise<string> {
  try {
    return await QRCode.toDataURL(text, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 280,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });
  } catch (err) {
    console.error('Failed to generate QR code', err);
    return '';
  }
}

/**
 * Triggers file download in browser (works on Safari iOS, Chrome Android, Mac, PC)
 */
export function triggerDownload(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 200);
}
