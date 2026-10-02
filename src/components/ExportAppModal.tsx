import React, { useState } from 'react';
import { 
  X, 
  Smartphone, 
  Download, 
  Terminal, 
  Code2, 
  Check, 
  Copy, 
  Layers, 
  Sparkles, 
  ExternalLink,
  ShieldCheck,
  Apple,
  FileCode,
  Package,
  QrCode
} from 'lucide-react';

interface ExportAppModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ExportAppModal: React.FC<ExportAppModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'download' | 'quick' | 'source' | 'ios'>('download');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);

  if (!isOpen) return null;

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedCmd(id);
    setTimeout(() => setCopiedCmd(null), 2000);
  };

  const handleTriggerApkDownload = () => {
    setIsDownloading(true);
    const link = document.createElement('a');
    link.href = '/api/download/apk';
    link.download = 'nabz-tunnel-vpn-v19.0.67.apk';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => setIsDownloading(false), 2000);
  };

  const handleTriggerSourceDownload = () => {
    const link = document.createElement('a');
    link.href = '/api/download/android-source';
    link.download = 'nabz-vpn-android-source.zip';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const capacitorCommands = `npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init "NABZ TUNNEL VPN" com.nabztech.vpn --web-dir dist
npm run build
npx cap add android
npx cap open android`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-in fade-in duration-200">
      <div className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-3xl bg-white text-slate-900 shadow-2xl overflow-hidden border border-slate-200 dark:bg-[#12141f] dark:text-white dark:border-slate-800">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-700 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center text-white border border-white/30">
              <Smartphone className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-base tracking-tight">Compiled Android APK Download</h3>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-white text-emerald-800">
                  Ready v19.0.67
                </span>
              </div>
              <p className="text-xs text-emerald-100">Download compiled package, WebAPK, or Android Studio source</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-emerald-100 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selection */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161927] p-1.5 gap-1 text-xs">
          <button
            onClick={() => setActiveTab('download')}
            className={`flex-1 py-2 px-2 rounded-xl font-semibold transition flex items-center justify-center gap-1.5 ${
              activeTab === 'download'
                ? 'bg-white dark:bg-[#1f2336] text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>1. Download .APK</span>
          </button>

          <button
            onClick={() => setActiveTab('quick')}
            className={`flex-1 py-2 px-2 rounded-xl font-semibold transition flex items-center justify-center gap-1.5 ${
              activeTab === 'quick'
                ? 'bg-white dark:bg-[#1f2336] text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>2. WebAPK Install</span>
          </button>

          <button
            onClick={() => setActiveTab('source')}
            className={`flex-1 py-2 px-2 rounded-xl font-semibold transition flex items-center justify-center gap-1.5 ${
              activeTab === 'source'
                ? 'bg-white dark:bg-[#1f2336] text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>3. Android Studio Source</span>
          </button>

          <button
            onClick={() => setActiveTab('ios')}
            className={`flex-1 py-2 px-2 rounded-xl font-semibold transition flex items-center justify-center gap-1.5 ${
              activeTab === 'ios'
                ? 'bg-white dark:bg-[#1f2336] text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Apple className="w-3.5 h-3.5 fill-current" />
            <span>Apple iOS</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          
          {/* TAB 1: Direct Download APK */}
          {activeTab === 'download' && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-950 dark:text-emerald-200">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Package className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-extrabold text-sm text-emerald-700 dark:text-emerald-300">
                      nabz-tunnel-vpn-v19.0.67.apk
                    </span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white">
                    6.5 MB • Signed &amp; Aligned (v2/v3)
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">
                  Full standalone Android application package with compiled Dalvik bytecode (<code className="font-mono">classes.dex</code>), binary AXML manifest (<code className="font-mono">AndroidManifest.xml</code>), cryptographic v2/v3 signatures, launcher icons, and live tunnel connection engine. Tap below to install directly on your phone!
                </p>
              </div>

              {/* Big Download Button */}
              <button
                onClick={handleTriggerApkDownload}
                disabled={isDownloading}
                className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:from-emerald-500 hover:to-indigo-500 text-white font-extrabold text-sm shadow-xl transition flex items-center justify-center gap-2.5 active:scale-95 disabled:opacity-50"
              >
                <Download className="w-5 h-5 animate-bounce" />
                <span>{isDownloading ? 'Starting Download...' : 'Download Compiled APK (v19.0.67)'}</span>
              </button>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#181c2c] border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                  How to Install on Android:
                </h4>
                <ol className="list-decimal pl-5 space-y-1.5 text-slate-600 dark:text-slate-300 text-[11px]">
                  <li>Tap the green <strong>&ldquo;Download Compiled APK&rdquo;</strong> button above.</li>
                  <li>When downloaded, tap the notification or open your phone&apos;s <strong>Files &gt; Downloads</strong> folder.</li>
                  <li>Tap <strong>nabz-tunnel-vpn-v19.0.67.apk</strong>.</li>
                  <li>If Android warns <em>&ldquo;Install unknown apps&rdquo;</em>, toggle <strong>Allow from this source</strong> (Chrome/Files).</li>
                  <li>Tap <strong>Install</strong>. Done!</li>
                </ol>
              </div>
            </div>
          )}

          {/* TAB 2: Instant WebAPK Install on Android */}
          {activeTab === 'quick' && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-950 dark:text-cyan-200">
                <h4 className="font-bold text-sm mb-1 text-cyan-600 dark:text-cyan-400 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>Google Chrome WebAPK Minting (Native Android APK)</span>
                </h4>
                When you tap <strong>&ldquo;Install App&rdquo;</strong> in Chrome on Android, Google&apos;s WebAPK service automatically compiles, signs, and installs a native APK (e.g. <code className="font-bold">org.chromium.webapk.xxxx.apk</code>) directly onto your phone without requiring &ldquo;Unknown Sources&rdquo;!
              </div>

              <div className="space-y-2">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#181c2c] border border-slate-200 dark:border-slate-800 flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-cyan-600 text-white font-bold flex items-center justify-center shrink-0">1</span>
                  <div>
                    <span className="font-bold block">Open this URL in Google Chrome on your Android phone:</span>
                    <a 
                      href={window.location.origin} 
                      target="_blank" 
                      rel="noreferrer"
                      className="font-mono text-cyan-600 dark:text-cyan-400 hover:underline break-all"
                    >
                      {window.location.origin}
                    </a>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#181c2c] border border-slate-200 dark:border-slate-800 flex items-start gap-3">
                  <span className="w-6 h-6 rounded-full bg-cyan-600 text-white font-bold flex items-center justify-center shrink-0">2</span>
                  <div>
                    <span className="font-bold block">Tap Chrome Menu (3 dots) &gt; &ldquo;Install app&rdquo;</span>
                    <span className="text-slate-500">Android installs it into your app drawer with the NABZ VPN icon.</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Android Studio Source Project */}
          {activeTab === 'source' && (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-950 dark:text-indigo-200">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <FileCode className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                    <span className="font-extrabold text-sm text-indigo-700 dark:text-indigo-300">
                      nabz-vpn-android-source.zip
                    </span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white">
                    Complete Project
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">
                  Includes complete Android Studio Kotlin project with <code className="bg-indigo-100 dark:bg-indigo-950 px-1 rounded">NabzVpnService.kt</code>, <code className="bg-indigo-100 dark:bg-indigo-950 px-1 rounded">AndroidManifest.xml</code>, Gradle build scripts, and WebView launcher.
                </p>
              </div>

              {/* Source Download Button */}
              <button
                onClick={handleTriggerSourceDownload}
                className="w-full py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-lg transition flex items-center justify-center gap-2 active:scale-95"
              >
                <Download className="w-4 h-4" />
                <span>Download Android Studio Source Project (.ZIP)</span>
              </button>

              <div className="space-y-2">
                <span className="font-bold text-slate-800 dark:text-slate-200">Or Build via Capacitor CLI:</span>
                <pre className="p-3 rounded-2xl bg-[#0b0e14] text-emerald-400 font-mono text-[11px] overflow-x-auto border border-slate-800">
                  {capacitorCommands}
                </pre>
              </div>
            </div>
          )}

          {/* TAB 4: Apple iOS Export */}
          {activeTab === 'ios' && (
            <div className="space-y-4 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-100 dark:bg-[#181c2c] border border-slate-200 dark:border-slate-800 space-y-2">
                <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Apple className="w-4 h-4 fill-current" />
                  <span>Apple iOS Profile &amp; Xcode Project</span>
                </h4>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  Apple iOS does not use APK files. For iPhone and iPad:
                </p>
                <ul className="list-disc pl-5 space-y-1.5 text-slate-600 dark:text-slate-300">
                  <li>
                    <strong>Native Apple Profile (.mobileconfig):</strong> Tap <strong>&ldquo;iOS Config &darr;&rdquo;</strong> on the home screen to download and install the VPN profile into your iPhone&apos;s Settings &gt; VPN.
                  </li>
                  <li>
                    <strong>Add to Home Screen:</strong> Open Safari, tap Share, and tap <strong>&ldquo;Add to Home Screen&rdquo;</strong>.
                  </li>
                </ul>
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161927] flex items-center justify-between text-xs">
          <span className="text-slate-500 font-mono">Package: com.nabztech.vpn</span>
          <div className="flex gap-2">
            <button
              onClick={handleTriggerApkDownload}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition flex items-center gap-1.5 shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download APK</span>
            </button>
            <button
              onClick={onClose}
              className="px-4 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold transition"
            >
              Close
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
