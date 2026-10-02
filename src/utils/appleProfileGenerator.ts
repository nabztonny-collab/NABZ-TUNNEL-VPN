import QRCode from 'qrcode';
import { VPNServer, NetworkPayload } from '../types/vpn';

/**
 * Generates an official Apple iOS / macOS Configuration Profile (.mobileconfig)
 * This allows iPhone and iPad users to install and run the VPN natively without needing third-party jailbreaks.
 */
export function generateAppleMobileConfig(
  server: VPNServer,
  payload: NetworkPayload,
  username: string = 'Tonny12'
): string {
  const profileUUID = '9B31284A-6E43-4C41-9257-' + Math.floor(100000000000 + Math.random() * 900000000000);
  const vpnUUID = '8A20193B-5D32-3B30-8146-' + Math.floor(100000000000 + Math.random() * 900000000000);
  const remoteAddress = server.host || 'fast.nabztunnel.net';

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>PayloadContent</key>
	<array>
		<dict>
			<key>IKEv2</key>
			<dict>
				<key>AuthName</key>
				<string>${username}</string>
				<key>AuthenticationMethod</key>
				<string>None</string>
				<key>DeadPeerDetectionRate</key>
				<string>Medium</string>
				<key>DisableMOBIKE</key>
				<integer>0</integer>
				<key>DisableRedirect</key>
				<integer>0</integer>
				<key>EnableCertificateRevocationCheck</key>
				<integer>0</integer>
				<key>EnablePFS</key>
				<integer>1</integer>
				<key>IKESecurityAssociationParameters</key>
				<dict>
					<key>EncryptionAlgorithm</key>
					<string>AES-256</string>
					<key>IntegrityAlgorithm</key>
					<string>SHA2-256</string>
					<key>DiffieHellmanGroup</key>
					<integer>14</integer>
					<key>LifeTimeInMinutes</key>
					<integer>1440</integer>
				</dict>
				<key>ChildSecurityAssociationParameters</key>
				<dict>
					<key>EncryptionAlgorithm</key>
					<string>AES-256</string>
					<key>IntegrityAlgorithm</key>
					<string>SHA2-256</string>
					<key>DiffieHellmanGroup</key>
					<integer>14</integer>
					<key>LifeTimeInMinutes</key>
					<integer>1440</integer>
				</dict>
				<key>LocalIdentifier</key>
				<string>${username}</string>
				<key>RemoteAddress</key>
				<string>${remoteAddress}</string>
				<key>RemoteIdentifier</key>
				<string>${remoteAddress}</string>
				<key>UseConfigurationAttributeInternalIPSubnet</key>
				<integer>1</integer>
			</dict>
			<key>IPv4</key>
			<dict>
				<key>OverridePrimary</key>
				<integer>1</integer>
			</dict>
			<key>PayloadDescription</key>
			<string>Configures NABZ TUNNEL VPN on Apple iOS / macOS with ${payload.name} optimization.</string>
			<key>PayloadDisplayName</key>
			<string>NABZ TUNNEL (${server.name})</string>
			<key>PayloadIdentifier</key>
			<string>com.nabztech.vpn.${vpnUUID}</string>
			<key>PayloadType</key>
			<string>com.apple.vpn.managed</string>
			<key>PayloadUUID</key>
			<string>${vpnUUID}</string>
			<key>PayloadVersion</key>
			<integer>1</integer>
			<key>Proxies</key>
			<dict>
				<key>HTTPEnable</key>
				<integer>0</integer>
				<key>HTTPSEnable</key>
				<integer>0</integer>
			</dict>
			<key>UserDefinedName</key>
			<string>NABZ TUNNEL VPN</string>
			<key>VPNType</key>
			<string>IKEv2</string>
		</dict>
	</array>
	<key>PayloadDescription</key>
	<string>NABZ TUNNEL VPN Profile for Apple iOS and macOS devices - Developed by Nabz Technologies</string>
	<key>PayloadDisplayName</key>
	<string>NABZ TUNNEL VPN Cross-Platform</string>
	<key>PayloadIdentifier</key>
	<string>com.nabztech.vpn.profile.${profileUUID}</string>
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
 * Generates standard WireGuard configuration (.conf) file compatible with
 * official WireGuard app on iOS App Store, macOS, and Android Play Store.
 */
export function generateWireGuardConfig(
  server: VPNServer,
  username: string = 'Tonny12'
): string {
  return `[Interface]
# NABZ TUNNEL VPN - Cross Platform (Apple & Android)
# Client: ${username}
# Server: ${server.name} (${server.country})
PrivateKey = aB89x...CLIENT_PRIV_KEY_NABZ_AUTOGEN==
Address = 10.66.66.2/32, fd42:42:42::2/128
DNS = 1.1.1.1, 8.8.8.8
MTU = 1280

[Peer]
# NABZ Ultra Tunnel Node
PublicKey = gH71q...SERVER_PUB_KEY_NABZ_TUNNEL==
AllowedIPs = 0.0.0.0/0, ::/0
Endpoint = ${server.host || 'fast.nabztunnel.net'}:${server.port || 51820}
PersistentKeepalive = 25
`;
}

/**
 * Generates Hysteria 2 / V2Ray URI for import into Shadowrocket, Streisand, Sing-box on iOS & Android
 */
export function generateTunnelUri(
  server: VPNServer,
  payload: NetworkPayload,
  username: string = 'Tonny12',
  password: string = 'nabz2026'
): string {
  const host = server.host || 'fast.nabztunnel.net';
  const port = server.port || 443;
  const sni = payload.sniBugHost || host;

  if (payload.protocol === 'Hysteria Http') {
    return `hysteria2://${password}@${host}:${port}?sni=${sni}&insecure=1#NABZ%20TUNNEL%20-%20${encodeURIComponent(server.name)}`;
  } else if (payload.protocol === 'V2Ray VLESS') {
    return `vless://nabz-${username}@${host}:${port}?encryption=none&security=tls&sni=${sni}&type=ws&path=%2Fnabz-ws#NABZ%20TUNNEL%20-${encodeURIComponent(server.name)}`;
  } else {
    // VMess JSON encoded
    const vmessObj = {
      v: '2',
      ps: `NABZ TUNNEL - ${server.name}`,
      add: host,
      port: port,
      id: 'e92a47e1-872f-45b6-b521-12c589b37a1e',
      aid: '0',
      scy: 'auto',
      net: 'ws',
      type: 'none',
      host: sni,
      path: '/nabz-tunnel',
      tls: 'tls',
      sni: sni,
    };
    return `vmess://${btoa(JSON.stringify(vmessObj))}`;
  }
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
