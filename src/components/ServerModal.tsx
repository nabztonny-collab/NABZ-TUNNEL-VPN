import React, { useMemo, useState } from 'react';
import {
  X,
  Check,
  RotateCw,
  Lock,
  ShieldCheck,
  Plus,
  Trash2,
} from 'lucide-react';
import type { VPNServer } from '../types/vpn';
import { OperatorIcon } from './OperatorIcon';
import { buildManualV2RayServer, parseBulkTunnelInput } from '../utils/tunnelParser';
import { getEffectiveUpdateOrigin, isNativeAndroidRuntime } from '../utils/updateOrigin';

interface ServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedServer: VPNServer;
  servers: VPNServer[];
  gateways: VPNServer[];
  pinnedServerIds?: string[];
  onSelectServer: (server: VPNServer) => void;
  onTogglePinServer?: (id: string) => void;
  onAddCustomServer?: (server: VPNServer) => void;
  onAddCustomServers?: (servers: VPNServer[]) => void;
  onRemoveCustomServer?: (id: string) => void;
  isLocked?: boolean;
}

const REGION_OPTIONS = [
  { code: 'UG', label: 'Uganda (UG)' },
  { code: 'KE', label: 'Kenya (KE)' },
  { code: 'ZA', label: 'South Africa (ZA)' },
  { code: 'DE', label: 'Germany (DE)' },
  { code: 'GB', label: 'United Kingdom (GB)' },
  { code: 'NL', label: 'Netherlands (NL)' },
  { code: 'US', label: 'United States (US)' },
  { code: 'SG', label: 'Singapore (SG)' },
  { code: 'MD', label: 'Moldova • Ad-Free YT (MD)' },
  { code: 'AL', label: 'Albania • Ad-Free YT (AL)' },
  { code: 'RO', label: 'Romania (RO)' },
  { code: 'FR', label: 'France (FR)' },
];

export const ServerModal: React.FC<ServerModalProps> = ({
  isOpen,
  onClose,
  selectedServer,
  servers,
  gateways,
  onSelectServer,
  onAddCustomServer,
  onAddCustomServers,
  onRemoveCustomServer,
  isLocked = false,
}) => {
  const [probingBest, setProbingBest] = useState(false);
  const [livePings, setLivePings] = useState<Record<string, number>>({});
  const [showV2RayImport, setShowV2RayImport] = useState(false);
  const [importTab, setImportTab] = useState<'uri' | 'manual'>('uri');
  const [v2rayUriInput, setV2RayUriInput] = useState('');
  const [importingSub, setImportingSub] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const [manualProto, setManualProto] = useState<'vless-ws-tls' | 'vless-tls' | 'trojan-tls'>('vless-ws-tls');
  const [manualHost, setManualHost] = useState('');
  const [manualPort, setManualPort] = useState('443');
  const [manualSecret, setManualSecret] = useState('');
  const [manualPath, setManualPath] = useState('/ws');
  const [manualCountry, setManualCountry] = useState('DE');
  const [manualName, setManualName] = useState('');

  const bridge = typeof window !== 'undefined' ? (window as any).AndroidVpn : undefined;
  const apiBase = isNativeAndroidRuntime() ? getEffectiveUpdateOrigin() : '';

  const unifiedServers = useMemo(() => {
    const customV2Ray = servers.filter((s) => s.isCustomTunnel && s.tunnelMode !== 'openvpn');
    const provisionedV2Ray = servers.filter(
      (s) => !s.isCustomTunnel && s.isFullVpnGateway && s.provisioned && s.tunnelMode !== 'openvpn'
    );
    const activeBuiltins = servers.filter(
      (s) => !s.isCustomTunnel && !s.isFullVpnGateway && s.tunnelMode !== 'openvpn'
    );
    const seenIds = new Set<string>();
    const all: VPNServer[] = [];
    for (const s of [...customV2Ray, ...provisionedV2Ray, ...activeBuiltins, ...gateways]) {
      if (s && s.id && !seenIds.has(s.id)) {
        seenIds.add(s.id);
        all.push(s);
      }
    }
    return all;
  }, [servers, gateways]);

  const availableCount = useMemo(
    () => unifiedServers.filter((s) => s.id !== 'auto-select' && s.provisioned && Boolean(s.ip)).length,
    [unifiedServers]
  );

  if (!isOpen) return null;

  const commitImportedServers = (imported: VPNServer[]) => {
    if (imported.length === 0) return;
    if (onAddCustomServers) {
      onAddCustomServers(imported);
    } else if (onAddCustomServer) {
      imported.forEach((s) => onAddCustomServer(s));
    }
    setV2RayUriInput('');
    setManualHost('');
    setManualSecret('');
    setManualName('');
    setShowV2RayImport(false);
    setImportError(null);
    setImportNotice(
      imported.length === 1
        ? `Added ${imported[0].name} and ready to connect.`
        : `Imported ${imported.length} V2Ray servers.`
    );
    if (!isLocked) {
      onSelectServer(imported[0]);
    }
  };

  const fetchSubscriptionRemote = async (urlStr: string): Promise<string> => {
    if (typeof bridge?.fetchV2RaySubscription === 'function') {
      const prevCb = (window as any).onV2RaySubscriptionResult;
      return await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => {
          (window as any).onV2RaySubscriptionResult = prevCb;
          reject(new Error('Subscription request timed out after 10 seconds.'));
        }, 10_000);
        (window as any).onV2RaySubscriptionResult = (res: any) => {
          clearTimeout(timer);
          (window as any).onV2RaySubscriptionResult = prevCb;
          if (res?.ok && typeof res.text === 'string') {
            resolve(res.text);
          } else {
            reject(new Error(res?.error || 'Could not download subscription from host.'));
          }
        };
        bridge.fetchV2RaySubscription(urlStr);
      });
    }

    const r = await fetch(`${apiBase}/api/v2ray/import-subscription`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: urlStr }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d?.ok) {
      throw new Error(d?.error || `Subscription request failed (${r.status})`);
    }
    if (Array.isArray(d.servers) && d.servers.length > 0 && !d.rawText) {
      throw new Error('__PRE_PARSED__' + JSON.stringify(d.servers));
    }
    return typeof d.rawText === 'string' ? d.rawText : '';
  };

  const handleImportV2Ray = async () => {
    setImportError(null);
    setImportNotice(null);
    const trimmed = v2rayUriInput.trim();
    if (!trimmed) {
      setImportError('Paste vless://, trojan://, hy2:// URIs, Base64 text, or an HTTPS subscription URL.');
      return;
    }

    // Check if user entered a single https:// subscription URL
    const isSingleSubUrl =
      /^https:\/\/[^\s@]+$/i.test(trimmed) && !trimmed.includes('\n');

    if (isSingleSubUrl) {
      setImportingSub(true);
      try {
        const subText = await fetchSubscriptionRemote(trimmed);
        const parsed = parseBulkTunnelInput(subText, manualCountry);
        if (parsed.servers.length === 0) {
          setImportError(parsed.errors[0] || 'Subscription URL returned no valid V2Ray URIs.');
          return;
        }
        commitImportedServers(parsed.servers);
      } catch (err: any) {
        if (String(err?.message || '').startsWith('__PRE_PARSED__')) {
          try {
            const list = JSON.parse(String(err.message).slice('__PRE_PARSED__'.length));
            if (Array.isArray(list) && list.length > 0) {
              commitImportedServers(list);
              return;
            }
          } catch {}
        }
        setImportError(err?.message || 'Failed to import V2Ray subscription URL.');
      } finally {
        setImportingSub(false);
      }
      return;
    }

    const bulk = parseBulkTunnelInput(trimmed, manualCountry);
    if (bulk.servers.length === 0) {
      setImportError(bulk.errors[0] || 'No valid V2Ray URI found.');
      return;
    }
    commitImportedServers(bulk.servers);
  };

  const handleSaveManualV2Ray = () => {
    setImportError(null);
    setImportNotice(null);
    const parsed = buildManualV2RayServer({
      protocol: manualProto,
      host: manualHost,
      port: Number(manualPort || 443),
      secret: manualSecret,
      path: manualPath,
      name: manualName,
      countryCode: manualCountry,
    });
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }
    commitImportedServers([parsed.server]);
  };

  const openSetupForSlot = (srv: VPNServer) => {
    if (isLocked || (!onAddCustomServer && !onAddCustomServers)) return;
    setImportError(null);
    setImportNotice(null);
    setManualCountry((srv.countryCode || 'UG').toUpperCase());
    setManualName(`${srv.country || srv.name} V2Ray`);
    setImportTab('manual');
    setShowV2RayImport(true);
  };

  const handleProbeAll = async () => {
    setProbingBest(true);
    try {
      if (typeof bridge?.probeNodes === 'function') {
        const payload = unifiedServers
          .filter((s) => s.id !== 'auto-select' && s.provisioned && s.ip)
          .map((s) => ({ nodeId: s.id, ip: s.ip, port: s.port }));
        const prevCb = (window as any).onNodesProbed;
        await new Promise<void>((resolve) => {
          const t = setTimeout(() => {
            (window as any).onNodesProbed = prevCb;
            resolve();
          }, 8000);
          (window as any).onNodesProbed = (res: any) => {
            clearTimeout(t);
            (window as any).onNodesProbed = prevCb;
            const mapped: Record<string, number> = {};
            if (Array.isArray(res)) {
              for (const item of res) {
                if (item && typeof item.nodeId === 'string' && typeof item.ping === 'number' && item.ping > 0) {
                  mapped[item.nodeId] = item.ping;
                }
              }
            }
            if (Object.keys(mapped).length > 0) {
              setLivePings((prev) => ({ ...prev, ...mapped }));
            }
            resolve();
          };
          bridge.probeNodes(JSON.stringify(payload));
        });
        return;
      }

      const next: Record<string, number> = {};
      await Promise.all(
        unifiedServers
          .filter((s) => s.id !== 'auto-select' && s.provisioned && s.ip)
          .slice(0, 10)
          .map(async (s) => {
            try {
              const r = await fetch(`${apiBase}/api/nodes/ping`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ nodeId: s.id }),
              });
              if (r.ok) {
                const d = await r.json();
                if (typeof d.ping === 'number' && d.ping > 0) next[s.id] = d.ping;
              }
            } catch {}
          })
      );
      setLivePings((prev) => ({ ...prev, ...next }));
    } finally {
      setProbingBest(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[85vh] flex flex-col rounded-xl bg-white text-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Header */}
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-black text-slate-900 tracking-tight truncate">
              Select Server
            </h2>
            <p className="text-[11px] font-semibold text-slate-500 truncate">
              V2Ray Tunnels, Encrypted DNS Shields &amp; Regional Gateways
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {(onAddCustomServer || onAddCustomServers) && (
              <button
                type="button"
                onClick={() => {
                  setImportError(null);
                  setImportNotice(null);
                  setShowV2RayImport((v) => !v);
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-[#ab1d96]/10 text-[#ab1d96] hover:bg-[#ab1d96]/20 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add V2Ray</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Server List"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {showV2RayImport && (
          <div className="px-3.5 py-3 bg-slate-50 border-b border-slate-200 space-y-2.5 shrink-0">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setImportError(null);
                  setImportTab('uri');
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  importTab === 'uri'
                    ? 'bg-[#ab1d96] text-white'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                URI / Subscription
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportError(null);
                  setImportTab('manual');
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  importTab === 'manual'
                    ? 'bg-[#ab1d96] text-white'
                    : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                Host &amp; UUID Setup
              </button>
            </div>

            {importTab === 'uri' ? (
              <div className="space-y-2">
                <label className="block text-[11px] font-semibold text-slate-600">
                  Paste single/multiple V2Ray links (`vless://`, `trojan://`, `hy2://`), Base64 config, or an `https://` subscription URL
                </label>
                <textarea
                  rows={3}
                  value={v2rayUriInput}
                  onChange={(e) => setV2RayUriInput(e.target.value)}
                  placeholder={'vless://uuid@your-vps.example.com:443?type=ws&security=tls&path=%2Fws#Node\nor https://sub.yourdomain.com/v2ray'}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white focus:outline-none focus:border-[#ab1d96]"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium text-slate-500">
                    Self-host guide: deploy/install-v2ray-node.sh
                  </span>
                  <button
                    type="button"
                    disabled={importingSub}
                    onClick={handleImportV2Ray}
                    className="px-3 py-1.5 rounded-lg bg-[#ab1d96] text-white text-xs font-bold hover:opacity-90 transition cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {importingSub ? 'Fetching...' : 'Import V2Ray'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={manualProto}
                    onChange={(e) =>
                      setManualProto(e.target.value as 'vless-ws-tls' | 'vless-tls' | 'trojan-tls')
                    }
                    className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white focus:outline-none focus:border-[#ab1d96]"
                  >
                    <option value="vless-ws-tls">VLESS-WS-TLS</option>
                    <option value="vless-tls">VLESS-TLS</option>
                    <option value="trojan-tls">Trojan-TLS</option>
                  </select>
                  <select
                    value={manualCountry}
                    onChange={(e) => setManualCountry(e.target.value)}
                    className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white focus:outline-none focus:border-[#ab1d96]"
                  >
                    {REGION_OPTIONS.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="text"
                    value={manualHost}
                    onChange={(e) => setManualHost(e.target.value)}
                    placeholder="v2.yourdomain.com"
                    className="col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white focus:outline-none focus:border-[#ab1d96]"
                  />
                  <input
                    type="number"
                    value={manualPort}
                    onChange={(e) => setManualPort(e.target.value)}
                    placeholder="443"
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white focus:outline-none focus:border-[#ab1d96]"
                  />
                </div>
                <input
                  type="text"
                  value={manualSecret}
                  onChange={(e) => setManualSecret(e.target.value)}
                  placeholder={
                    manualProto === 'trojan-tls'
                      ? 'Trojan Password'
                      : 'UUID (e.g. xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)'
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white focus:outline-none focus:border-[#ab1d96]"
                />
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="text"
                    value={manualPath}
                    onChange={(e) => setManualPath(e.target.value)}
                    placeholder="/ws"
                    disabled={manualProto !== 'vless-ws-tls'}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white focus:outline-none focus:border-[#ab1d96] disabled:bg-slate-100"
                  />
                  <input
                    type="text"
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="Display Name (optional)"
                    className="col-span-2 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white focus:outline-none focus:border-[#ab1d96]"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveManualV2Ray}
                    className="px-3 py-1.5 rounded-lg bg-[#ab1d96] text-white text-xs font-bold hover:opacity-90 transition cursor-pointer"
                  >
                    Save V2Ray Node
                  </button>
                </div>
              </div>
            )}

            {importError && (
              <p className="text-[11px] font-semibold text-rose-600">{importError}</p>
            )}
          </div>
        )}

        {importNotice && (
          <div className="px-3.5 py-2 bg-emerald-50 border-b border-emerald-200 text-xs font-bold text-emerald-800 shrink-0">
            {importNotice}
          </div>
        )}

        {isLocked && (
          <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs font-bold text-amber-800">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>VPN is connected. Disconnect before switching servers.</span>
          </div>
        )}

        {/* Single Unified Server List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2">
          {unifiedServers.map((srv) => {
            const isSelected = srv.id === selectedServer.id;
            const isUnavailable = !srv.provisioned || (srv.id !== 'auto-select' && !srv.ip);
            const ping = livePings[srv.id] ?? srv.latencyMs;
            const isV2Ray =
              srv.tunnelMode === 'vless-ws-tls' ||
              srv.tunnelMode === 'vless-tls' ||
              srv.tunnelMode === 'trojan-tls';
            const roleLabel = isUnavailable
              ? 'Unavailable'
              : isV2Ray
              ? 'V2Ray'
              : srv.isFullVpnGateway
              ? 'Full VPN'
              : srv.adBlockEnabled
              ? 'Ad-Block'
              : 'DNS Shield';

            const canConfigureSlot =
              isUnavailable && !isLocked && Boolean(onAddCustomServer || onAddCustomServers);

            return (
              <div
                key={srv.id}
                className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 rounded-lg transition ${
                  isUnavailable
                    ? 'opacity-70 bg-slate-50/70 hover:bg-slate-100/70'
                    : isLocked
                    ? isSelected
                      ? 'bg-emerald-50/70'
                      : 'opacity-50'
                    : isSelected
                    ? 'bg-pink-50/70'
                    : 'hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  disabled={isLocked || (isUnavailable && !canConfigureSlot)}
                  onClick={() => {
                    if (isLocked) return;
                    if (isUnavailable) {
                      openSetupForSlot(srv);
                      return;
                    }
                    onSelectServer(srv);
                    onClose();
                  }}
                  className={`flex items-center gap-3 min-w-0 flex-1 text-left ${
                    isLocked || (isUnavailable && !canConfigureSlot)
                      ? 'cursor-not-allowed'
                      : 'cursor-pointer'
                  }`}
                >
                  <OperatorIcon
                    kind={srv.iconKind === 'nabz' ? 'nabz' : 'flag'}
                    flag={srv.flag}
                    countryCode={srv.countryCode}
                    sizeClass="w-10 h-10"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-extrabold text-[14px] text-slate-900 truncate flex items-center gap-1.5">
                      <span className="truncate">{srv.name}</span>
                      {srv.adBlockEnabled && !isUnavailable && (
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      )}
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                          isUnavailable
                            ? 'bg-slate-200 text-slate-600'
                            : isV2Ray || srv.isFullVpnGateway
                            ? 'bg-emerald-100 text-emerald-800'
                            : srv.adBlockEnabled
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {roleLabel}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-[#ab1d96] leading-snug mt-0.5 truncate">
                      {isUnavailable
                        ? 'Not provisioned • Tap to add your V2Ray host/URI'
                        : srv.subtitle || 'Encrypted DNS Resolver'}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  {!isUnavailable && typeof ping === 'number' && ping > 0 && (
                    <span className="text-[11px] font-mono font-bold text-emerald-700">
                      {ping}ms
                    </span>
                  )}
                  {srv.isCustomTunnel && onRemoveCustomServer && !isLocked && (
                    <button
                      type="button"
                      onClick={() => onRemoveCustomServer(srv.id)}
                      aria-label={`Remove ${srv.name}`}
                      className="p-1 text-slate-400 hover:text-rose-600 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {isSelected && !isUnavailable ? (
                    <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : isUnavailable || isLocked ? (
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <div className="px-3.5 py-2 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleProbeAll}
            disabled={probingBest}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-[#ab1d96] px-2 py-1 rounded cursor-pointer disabled:opacity-50"
          >
            <RotateCw className={`w-3.5 h-3.5 ${probingBest ? 'animate-spin' : ''}`} />
            <span>{probingBest ? 'Checking Ping...' : 'Check Ping'}</span>
          </button>
          <span className="text-[11px] font-semibold text-slate-500">
            {availableCount} Active Endpoints
          </span>
        </div>
      </div>
    </div>
  );
};
