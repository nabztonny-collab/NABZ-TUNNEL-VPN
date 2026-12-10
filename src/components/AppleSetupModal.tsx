import React, { useState, useEffect } from 'react';
import { X, Apple, Download, QrCode, Wifi, Smartphone, Check, Copy, ShieldCheck } from 'lucide-react';
import type { AppTheme, VPNServer, NetworkPayload } from '../types/vpn';
import {
  generateAppleMobileConfig,
  generateWireGuardConfig,
  generateTunnelUri,
  generateQrDataUrl,
  triggerDownload,
} from '../utils/appleProfileGenerator';
import { getThemePalette } from '../utils/theme';

interface AppleSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedServer: VPNServer;
  selectedPayload: NetworkPayload;
  username: string;
  theme?: AppTheme;
  version?: string;
}

export const AppleSetupModal: React.FC<AppleSetupModalProps> = ({
  isOpen,
  onClose,
  selectedServer,
  selectedPayload,
  username,
  theme = 'magenta',
  version = '10.0.25',
}) => {
  const palette = getThemePalette(theme);
  const [activeTab, setActiveTab] = useState<'profile' | 'wireguard' | 'hotshare' | 'pwa'>('profile');
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  const [copied, setCopied] = useState<string | null>(null);

  const tunnelUri = generateTunnelUri(selectedServer, selectedPayload, username);
  const wireguardConfig = generateWireGuardConfig(selectedServer, username);

  useEffect(() => {
    if (!isOpen) return;
    const contentToEncode = activeTab === 'wireguard' ? wireguardConfig : tunnelUri;
    generateQrDataUrl(contentToEncode).then(setQrCodeUrl);
  }, [isOpen, activeTab, selectedServer, selectedPayload, username, wireguardConfig, tunnelUri]);

  if (!isOpen) return null;

  const handleDownloadMobileConfig = () => {
    const configXml = generateAppleMobileConfig(selectedServer, selectedPayload, username);
    triggerDownload(
      configXml,
      `NABZ_TUNNEL_${selectedServer.countryCode}_${selectedPayload.id}.mobileconfig`,
      'application/x-apple-aspen-config'
    );
  };

  const handleDownloadWireGuard = () => {
    triggerDownload(wireguardConfig, `nabz_${selectedServer.id}.conf`, 'text/plain');
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-md">
      <div className={`w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl shadow-2xl overflow-hidden border ${palette.modalSurface}`}>
        <div className={`px-5 py-4 border-b ${palette.modalDivider} ${palette.modalHeaderGradient} text-white flex items-center justify-between`}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center">
              <Apple className="w-5 h-5 fill-current" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base tracking-tight">Apple iOS &amp; macOS Setup</h3>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/35">
                  Universal
                </span>
              </div>
              <p className="text-xs text-white/80">Run NABZ Tunnel on iPhone, iPad &amp; Mac</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Apple Setup"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className={`flex border-b ${palette.modalDivider} ${palette.modalSubBg} p-1.5 gap-1 text-xs`}>
          <button
            onClick={() => setActiveTab('profile')}
            className={`flex-1 py-2 px-2.5 rounded-lg font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'profile'
                ? `${palette.cardBg} ${palette.accentText} shadow-sm border ${palette.cardBorder}`
                : `${palette.cardMuted} hover:opacity-90`
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Apple Profile</span>
          </button>

          <button
            onClick={() => setActiveTab('wireguard')}
            className={`flex-1 py-2 px-2.5 rounded-lg font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'wireguard'
                ? `${palette.cardBg} ${palette.accentText} shadow-sm border ${palette.cardBorder}`
                : `${palette.cardMuted} hover:opacity-90`
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>QR / WireGuard</span>
          </button>

          <button
            onClick={() => setActiveTab('hotshare')}
            className={`flex-1 py-2 px-2.5 rounded-lg font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'hotshare'
                ? `${palette.cardBg} ${palette.accentText} shadow-sm border ${palette.cardBorder}`
                : `${palette.cardMuted} hover:opacity-90`
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>Hotspot DNS</span>
          </button>

          <button
            onClick={() => setActiveTab('pwa')}
            className={`flex-1 py-2 px-2.5 rounded-lg font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'pwa'
                ? `${palette.cardBg} ${palette.accentText} shadow-sm border ${palette.cardBorder}`
                : `${palette.cardMuted} hover:opacity-90`
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Web App</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeTab === 'profile' && (
            <div className="space-y-4">
              <div className={`p-4 rounded-xl border text-xs ${palette.isDark ? 'bg-emerald-950/35 border-emerald-700/45 text-emerald-200' : 'bg-emerald-50 border-emerald-200 text-emerald-800'}`}>
                <div className="flex items-center gap-2 font-bold mb-1">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span>Native Apple Encrypted DNS Integration</span>
                </div>
                Installs a native iOS/macOS <strong>.mobileconfig</strong> encrypted profile for{' '}
                <strong>{selectedServer.name}</strong> directly into Apple Settings.
              </div>

              <div className={`${palette.cardBg} p-4 rounded-xl border ${palette.cardBorder} space-y-3`}>
                <div className="flex items-center justify-between text-xs">
                  <span className={palette.cardMuted}>Selected Resolver:</span>
                  <span className={`font-semibold ${palette.cardTitle}`}>{selectedServer.name}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className={palette.cardMuted}>Security Profile:</span>
                  <span className={`font-semibold ${palette.cardTitle}`}>{selectedPayload.name}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className={palette.cardMuted}>Target iOS:</span>
                  <span className={`font-mono ${palette.accentText}`}>iOS 14 – iOS 18+</span>
                </div>

                <button
                  onClick={handleDownloadMobileConfig}
                  className={`w-full py-3 px-4 rounded-xl ${palette.primaryButtonGradient} hover:opacity-95 text-white font-bold text-sm shadow-lg flex items-center justify-center gap-2 transition cursor-pointer`}
                >
                  <Download className="w-4 h-4" />
                  <span>Download Apple DNS .mobileconfig</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'wireguard' && (
            <div className="space-y-4">
              <div className={`text-xs ${palette.cardBody}`}>
                Generates a WireGuard client template for the external <strong>WireGuard</strong> app. Replace placeholder keys with your own authorized server credentials before connecting.
              </div>
              <div className={`flex flex-col items-center justify-center p-4 ${palette.cardBg} rounded-xl border ${palette.cardBorder}`}>
                {qrCodeUrl ? (
                  <div className="p-3 bg-white rounded-xl shadow-md">
                    <img src={qrCodeUrl} alt="DNS / Template QR Code" className="w-44 h-44 block" />
                  </div>
                ) : (
                  <div className={`w-44 h-44 flex items-center justify-center ${palette.cardMuted} text-xs`}>
                    Generating QR...
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleDownloadWireGuard}
                  className={`py-2.5 px-3 rounded-xl border ${palette.cardBorder} ${palette.cardBg} hover:opacity-90 font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .conf</span>
                </button>
                <button
                  onClick={() => handleCopy(tunnelUri, 'uri')}
                  className={`py-2.5 px-3 rounded-xl ${palette.primaryButtonSolid} text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer`}
                >
                  {copied === 'uri' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied === 'uri' ? 'Copied!' : 'Copy DoH URI'}</span>
                </button>
              </div>
            </div>
          )}

          {activeTab === 'hotshare' && (
            <div className={`p-3.5 rounded-xl border text-xs ${palette.infoBoxBg} ${palette.infoBoxText}`}>
              <div className="font-bold flex items-center gap-1.5 mb-1">
                <Wifi className="w-4 h-4" />
                <span>Tethered iPhone Encrypted DNS</span>
              </div>
              Because Android does not automatically route hotspot client packets through non-root VpnService TUN interfaces, install the Apple Encrypted DNS profile on your iPhone so hotspot traffic remains DNS-protected.
            </div>
          )}

          {activeTab === 'pwa' && (
            <div className={`p-4 rounded-xl ${palette.cardBg} border ${palette.cardBorder} space-y-3 text-xs`}>
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full overflow-hidden shrink-0">
                  <img
                    src="./nabz-badge-circle.png"
                    alt="NABZ Logo"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div>
                  <h4 className={`font-bold ${palette.cardTitle}`}>NABZ TUNNEL Web App</h4>
                  <p className={`${palette.cardMuted} font-mono`}>Cross-Platform PWA v{version}</p>
                </div>
              </div>
              <ol className={`list-decimal pl-4 space-y-1 ${palette.cardBody}`}>
                <li>Open this URL in <strong>Safari</strong> on iPhone or iPad.</li>
                <li>Tap <strong>Share</strong> at the bottom of Safari.</li>
                <li>Tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
              </ol>
            </div>
          )}
        </div>

        <div className={`px-5 py-3.5 border-t ${palette.modalDivider} ${palette.modalSubBg} flex items-center justify-between text-xs`}>
          <span className={palette.cardMuted}>Works on iOS 14 through iOS 18+</span>
          <button
            onClick={onClose}
            className={`px-4 py-1.5 rounded-lg ${palette.primaryButtonSolid} text-white font-semibold hover:opacity-90 transition cursor-pointer`}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
