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
import { parseTunnelUriToServer } from '../utils/tunnelParser';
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
  onRemoveCustomServer?: (id: string) => void;
  isLocked?: boolean;
}

export const ServerModal: React.FC<ServerModalProps> = ({
  isOpen,
  onClose,
  selectedServer,
  servers,
  gateways,
  onSelectServer,
  onAddCustomServer,
  onRemoveCustomServer,
  isLocked = false,
}) => {
  const [probingBest, setProbingBest] = useState(false);
  const [livePings, setLivePings] = useState<Record<string, number>>({});
  const [showV2RayImport, setShowV2RayImport] = useState(false);
  const [v2rayUriInput, setV2RayUriInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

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

  const handleImportV2Ray = () => {
    setImportError(null);
    const parsed = parseTunnelUriToServer(v2rayUriInput);
    if (!parsed.ok) {
      setImportError(parsed.error);
      return;
    }
    onAddCustomServer?.(parsed.server);
    setV2RayUriInput('');
    setShowV2RayImport(false);
    if (!isLocked) {
      onSelectServer(parsed.server);
    }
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
            {onAddCustomServer && (
              <button
                type="button"
                onClick={() => {
                  setImportError(null);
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
          <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 space-y-2 shrink-0">
            <label className="block text-[11px] font-bold text-slate-700">
              Import V2Ray Server URI (vless://, trojan://, hy2://)
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={v2rayUriInput}
                onChange={(e) => setV2RayUriInput(e.target.value)}
                placeholder="vless://uuid@host:443?type=ws&sni=..."
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white focus:outline-none focus:border-[#ab1d96]"
              />
              <button
                type="button"
                onClick={handleImportV2Ray}
                className="px-3 py-1.5 rounded-lg bg-[#ab1d96] text-white text-xs font-bold hover:opacity-90 transition cursor-pointer shrink-0"
              >
                Save
              </button>
            </div>
            {importError && (
              <p className="text-[11px] font-semibold text-rose-600">{importError}</p>
            )}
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
            const disabled = isLocked || isUnavailable;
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

            return (
              <div
                key={srv.id}
                className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 rounded-lg transition ${
                  isUnavailable
                    ? 'opacity-55 bg-slate-50/70'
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
                  disabled={disabled}
                  onClick={() => {
                    if (disabled) return;
                    onSelectServer(srv);
                    onClose();
                  }}
                  className={`flex items-center gap-3 min-w-0 flex-1 text-left ${
                    disabled ? 'cursor-not-allowed' : 'cursor-pointer'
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
                        ? 'Gateway not provisioned on server'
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
                  ) : disabled ? (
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
