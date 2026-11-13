import React, { useState, useEffect } from 'react';
import { X, Apple, Download, QrCode, Wifi, Smartphone, Check, Copy, ExternalLink, ShieldCheck } from 'lucide-react';
import { VPNServer, NetworkPayload } from '../types/vpn';
import { 
  generateAppleMobileConfig, 
  generateWireGuardConfig, 
  generateTunnelUri, 
  generateQrDataUrl, 
  triggerDownload 
} from '../utils/appleProfileGenerator';

interface AppleSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedServer: VPNServer;
  selectedPayload: NetworkPayload;
  username: string;
}

export const AppleSetupModal: React.FC<AppleSetupModalProps> = ({
  isOpen,
  onClose,
  selectedServer,
  selectedPayload,
  username,
}) => {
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
    triggerDownload(
      wireguardConfig,
      `nabz_${selectedServer.id}.conf`,
      'text/plain'
    );
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-3xl bg-white text-slate-900 shadow-2xl overflow-hidden border border-slate-200 dark:bg-[#13151f] dark:text-white dark:border-slate-800">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-slate-900 via-slate-800 to-black text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/10 backdrop-blur-md flex items-center justify-center text-white border border-white/20">
              <Apple className="w-6 h-6 fill-current" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-base tracking-tight">Apple iOS & macOS Setup</h3>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-pink-500 text-white">
                  Universal
                </span>
              </div>
              <p className="text-xs text-slate-300">Run NABZ Tunnel on iPhone, iPad & Mac</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-300 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#171a27] p-1.5 gap-1 text-xs">
          <button
            onClick={() => setActiveTab('profile')}
            className={`flex-1 py-2 px-2.5 rounded-xl font-semibold transition flex items-center justify-center gap-1.5 ${
              activeTab === 'profile'
                ? 'bg-white dark:bg-[#202538] text-pink-600 dark:text-pink-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Apple Profile</span>
          </button>

          <button
            onClick={() => setActiveTab('wireguard')}
            className={`flex-1 py-2 px-2.5 rounded-xl font-semibold transition flex items-center justify-center gap-1.5 ${
              activeTab === 'wireguard'
                ? 'bg-white dark:bg-[#202538] text-pink-600 dark:text-pink-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>QR / WireGuard</span>
          </button>

          <button
            onClick={() => setActiveTab('hotshare')}
            className={`flex-1 py-2 px-2.5 rounded-xl font-semibold transition flex items-center justify-center gap-1.5 ${
              activeTab === 'hotshare'
                ? 'bg-white dark:bg-[#202538] text-pink-600 dark:text-pink-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Wifi className="w-3.5 h-3.5" />
            <span>Hotshare Wi-Fi</span>
          </button>

          <button
            onClick={() => setActiveTab('pwa')}
            className={`flex-1 py-2 px-2.5 rounded-xl font-semibold transition flex items-center justify-center gap-1.5 ${
              activeTab === 'pwa'
                ? 'bg-white dark:bg-[#202538] text-pink-600 dark:text-pink-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Web App</span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          
          {/* TAB 1: Direct Apple Profile */}
          {activeTab === 'profile' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-pink-500/10 border border-pink-500/20 text-xs text-pink-900 dark:text-pink-200">
                <div className="flex items-center gap-2 font-bold mb-1 text-pink-600 dark:text-pink-400">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Native Apple Settings Integration</span>
                </div>
                Apple iOS does not allow raw Android APK files, but supports native <strong>.mobileconfig</strong> profiles. You can install this profile directly into iOS Settings with zero jailbreak!
              </div>

              <div className="bg-slate-50 dark:bg-[#1a1e2d] p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Selected Node:</span>
                  <span className="font-semibold">{selectedServer.name}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Optimized Tweak:</span>
                  <span className="font-semibold">{selectedPayload.name}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Target iOS:</span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">iOS 14 - iOS 18+</span>
                </div>

                <button
                  onClick={handleDownloadMobileConfig}
                  className="w-full py-3 px-4 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-bold text-sm shadow-lg shadow-pink-500/25 flex items-center justify-center gap-2 transition"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Apple .mobileconfig Profile</span>
                </button>
              </div>

              {/* 3 Step Instruction */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  How to Install on iPhone / iPad:
                </h4>
                
                <div className="space-y-2 text-xs">
                  <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white dark:bg-[#1c2030] border border-slate-200/80 dark:border-slate-800">
                    <span className="w-5 h-5 rounded-full bg-pink-600 text-white font-bold flex items-center justify-center shrink-0 text-[11px]">1</span>
                    <span>Tap <strong>Download Profile</strong> above in Safari. When Safari asks, tap <strong>Allow</strong>.</span>
                  </div>

                  <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white dark:bg-[#1c2030] border border-slate-200/80 dark:border-slate-800">
                    <span className="w-5 h-5 rounded-full bg-pink-600 text-white font-bold flex items-center justify-center shrink-0 text-[11px]">2</span>
                    <span>Open iPhone <strong>Settings</strong>. You will see a new row at top: <strong>Profile Downloaded</strong>.</span>
                  </div>

                  <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-white dark:bg-[#1c2030] border border-slate-200/80 dark:border-slate-800">
                    <span className="w-5 h-5 rounded-full bg-pink-600 text-white font-bold flex items-center justify-center shrink-0 text-[11px]">3</span>
                    <span>Tap <strong>Install</strong> (enter your device passcode). Now flip the <strong>VPN toggle</strong> ON anytime!</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: WireGuard / Sing-box / QR */}
          {activeTab === 'wireguard' && (
            <div className="space-y-4">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                You can import this config into free iOS App Store apps: <strong>WireGuard</strong>, <strong>Sing-box</strong>, <strong>Streisand</strong>, <strong>V2Box</strong>, or <strong>Shadowrocket</strong>.
              </div>

              {/* QR Code Container */}
              <div className="flex flex-col items-center justify-center p-4 bg-slate-50 dark:bg-[#1a1e2d] rounded-2xl border border-slate-200 dark:border-slate-800">
                {qrCodeUrl ? (
                  <div className="p-3 bg-white rounded-2xl shadow-md border border-slate-200">
                    <img src={qrCodeUrl} alt="VPN QR Code" className="w-48 h-48 block" />
                  </div>
                ) : (
                  <div className="w-48 h-48 flex items-center justify-center text-slate-400">
                    Generating QR...
                  </div>
                )}
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2.5 text-center">
                  Open <strong>WireGuard</strong> or <strong>Sing-box</strong> on your iPhone and tap <strong>Scan QR Code</strong>.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleDownloadWireGuard}
                  className="py-2.5 px-3 rounded-xl border border-slate-300 dark:border-slate-700 font-semibold text-xs flex items-center justify-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .conf</span>
                </button>

                <button
                  onClick={() => handleCopy(tunnelUri, 'uri')}
                  className="py-2.5 px-3 rounded-xl bg-pink-600 hover:bg-pink-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5 shadow-sm transition"
                >
                  {copied === 'uri' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied === 'uri' ? 'URI Copied!' : 'Copy Tunnel URI'}</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: Hotshare Wi-Fi Tethering */}
          {activeTab === 'hotshare' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-indigo-950 dark:text-indigo-200">
                <div className="font-bold flex items-center gap-1.5 mb-1 text-indigo-600 dark:text-indigo-400">
                  <Wifi className="w-4 h-4" />
                  <span>NABZ Hotshare WiFi Bridge (No iPhone Config Needed)</span>
                </div>
                Connect your Android phone to NABZ Tunnel VPN, turn on Hotspot, and your Apple iPhone gets full unthrottled tunnel internet via the local HTTP Proxy bridge!
              </div>

              <div className="bg-slate-50 dark:bg-[#1a1e2d] p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                <div className="font-bold text-slate-800 dark:text-slate-200">iPhone Wi-Fi Proxy Configuration:</div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#202538] border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-400 uppercase font-semibold block">Server / IP</span>
                    <span className="font-mono font-bold text-sm">192.168.43.1</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-white dark:bg-[#202538] border border-slate-200 dark:border-slate-700">
                    <span className="text-[10px] text-slate-400 uppercase font-semibold block">Port</span>
                    <span className="font-mono font-bold text-sm">8080</span>
                  </div>
                </div>

                <ol className="list-decimal pl-4 space-y-1.5 text-slate-600 dark:text-slate-300">
                  <li>On iPhone, go to <strong>Settings &gt; Wi-Fi</strong>.</li>
                  <li>Connect to your Android Phone's Hotspot network.</li>
                  <li>Tap the blue <strong>(i) info button</strong> next to the Wi-Fi network.</li>
                  <li>Scroll to the bottom, tap <strong>Configure Proxy &gt; Manual</strong>.</li>
                  <li>Enter Server: <code className="bg-slate-200 dark:bg-slate-700 px-1 rounded">192.168.43.1</code> and Port: <code className="bg-slate-200 dark:bg-slate-700 px-1 rounded">8080</code>.</li>
                  <li>Tap <strong>Save</strong>. Your iPhone is now 100% tunneled through NABZ!</li>
                </ol>
              </div>
            </div>
          )}

          {/* TAB 4: Install Web App */}
          {activeTab === 'pwa' && (
            <div className="space-y-4">
              <div className="text-xs text-slate-600 dark:text-slate-300">
                You can run this exact NABZ TUNNEL VPN application directly on iPhone Safari as a standalone app with full offline support and instant launcher icon.
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#1a1e2d] border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl overflow-hidden bg-white shadow-md shrink-0">
                    <img
                      src="./assets/aistudio/NABZ_VPN_LOGO_UPDTD_787e0458.png"
                      alt="NABZ Logo"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-900 dark:text-white">NABZ TUNNEL Web App</h4>
                    <p className="text-slate-500">Cross-Platform PWA v19.0.67</p>
                  </div>
                </div>

                <div className="border-t border-slate-200 dark:border-slate-700/60 pt-3 space-y-2">
                  <p className="font-medium text-slate-800 dark:text-slate-200">Steps to install on Apple Safari:</p>
                  <ol className="list-decimal pl-4 space-y-1 text-slate-600 dark:text-slate-400">
                    <li>Open this URL in <strong>Safari</strong> on your iPhone or iPad.</li>
                    <li>Tap the <strong>Share</strong> button (box with upward arrow) at bottom of screen.</li>
                    <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                    <li>Tap <strong>Add</strong> at top right corner.</li>
                  </ol>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#171a27] flex items-center justify-between text-xs">
          <span className="text-slate-500">Works on iOS 14 through iOS 18+</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-white font-semibold hover:bg-slate-300 dark:hover:bg-slate-600 transition"
          >
            Done
          </button>
        </div>

      </div>
    </div>
  );
};
