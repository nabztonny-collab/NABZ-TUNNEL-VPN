import React, { useMemo, useState } from 'react';
import {
  X,
  Check,
  RotateCw,
  Lock,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { AppTheme, VPNServer } from '../types/vpn';
import { OperatorIcon } from './OperatorIcon';
import { getEffectiveUpdateOrigin, isNativeAndroidRuntime } from '../utils/updateOrigin';
import { getThemePalette } from '../utils/theme';

interface ServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedServer: VPNServer;
  servers: VPNServer[];
  gateways: VPNServer[];
  pinnedServerIds?: string[];
  onSelectServer: (server: VPNServer) => void;
  onTogglePinServer?: (id: string) => void;
  onRemoveCustomServer?: (id: string) => void;
  isLocked?: boolean;
  theme?: AppTheme;
}

export const ServerModal: React.FC<ServerModalProps> = ({
  isOpen,
  onClose,
  selectedServer,
  servers,
  gateways,
  onSelectServer,
  onRemoveCustomServer,
  isLocked = false,
  theme = 'magenta',
}) => {
  const palette = getThemePalette(theme);
  const [probingBest, setProbingBest] = useState(false);
  const [livePings, setLivePings] = useState<Record<string, number>>({});

  const bridge = typeof window !== 'undefined' ? (window as any).AndroidVpn : undefined;
  const apiBase = isNativeAndroidRuntime() ? getEffectiveUpdateOrigin() : '';

  const unifiedServers = useMemo(() => {
    const seenIds = new Set<string>();
    const all: VPNServer[] = [];
    for (const s of [...servers, ...gateways]) {
      if (!s || !s.id || seenIds.has(s.id)) continue;
      if (s.tunnelMode === 'openvpn') continue;
      if (!s.provisioned || (s.id !== 'auto-select' && !s.ip)) continue;
      seenIds.add(s.id);
      all.push(s);
    }
    return all;
  }, [servers, gateways]);

  const availableCount = useMemo(
    () => unifiedServers.filter((s) => s.id !== 'auto-select' && s.provisioned && Boolean(s.ip)).length,
    [unifiedServers]
  );

  if (!isOpen) return null;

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
        className={`w-full max-w-md max-h-[85vh] flex flex-col rounded-xl border shadow-2xl overflow-hidden ${palette.modalSurface}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`px-4 py-3 ${palette.modalHeaderGradient} text-white flex items-center justify-between gap-2 shrink-0`}>
          <div className="min-w-0">
            <h2 className="text-sm font-black tracking-tight truncate">
              Select Server
            </h2>
            <p className="text-[11px] font-semibold text-white/80 truncate">
              Encrypted DNS Shields &amp; Verified Servers
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Server List"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isLocked && (
          <div className="px-3.5 py-2 bg-amber-50 border-b border-amber-200 flex items-center gap-2 text-xs font-bold text-amber-800">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>VPN is connected. Disconnect before switching servers.</span>
          </div>
        )}

        <div className={`flex-1 overflow-y-auto divide-y ${palette.isDark ? 'divide-purple-900/50' : 'divide-slate-100'} p-2`}>
          {unifiedServers.map((srv) => {
            const isSelected = srv.id === selectedServer.id;
            const ping = livePings[srv.id] ?? srv.latencyMs;
            const roleLabel = srv.isFullVpnGateway
              ? 'Full VPN'
              : srv.adBlockEnabled
              ? 'Ad-Block'
              : 'DNS Shield';

            return (
              <div
                key={srv.id}
                className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 rounded-lg transition ${
                  isLocked
                    ? isSelected
                      ? palette.isDark ? 'bg-emerald-950/60' : 'bg-emerald-50/70'
                      : 'opacity-50'
                    : isSelected
                    ? palette.cardSelectedBg
                    : palette.isDark ? 'hover:bg-purple-950/50' : 'hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  disabled={isLocked}
                  onClick={() => {
                    if (isLocked) return;
                    onSelectServer(srv);
                    onClose();
                  }}
                  className={`flex items-center gap-3 min-w-0 flex-1 text-left ${
                    isLocked ? 'cursor-not-allowed' : 'cursor-pointer'
                  }`}
                >
                  <OperatorIcon
                    kind={srv.iconKind === 'nabz' ? 'nabz' : 'flag'}
                    flag={srv.flag}
                    countryCode={srv.countryCode}
                    sizeClass="w-10 h-10"
                  />
                  <div className="min-w-0 flex-1">
                    <div className={`font-extrabold text-[14px] ${palette.cardTitle} truncate flex items-center gap-1.5`}>
                      <span className="truncate">{srv.name}</span>
                      {srv.adBlockEnabled && (
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      )}
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${
                          srv.isFullVpnGateway || srv.adBlockEnabled
                            ? palette.isDark
                              ? 'bg-emerald-900/70 text-emerald-200 border border-emerald-500/40'
                              : 'bg-emerald-100 text-emerald-800'
                            : `${palette.iconTileBg} ${palette.iconAccentText}`
                        }`}
                      >
                        {roleLabel}
                      </span>
                    </div>
                    <div className={`text-xs font-semibold ${palette.accentText} leading-snug mt-0.5 truncate`}>
                      {srv.subtitle || 'Encrypted DNS Resolver'}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  {typeof ping === 'number' && ping > 0 && (
                    <span className={`text-[11px] font-mono font-bold ${palette.isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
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
                  {isSelected ? (
                    <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : isLocked ? (
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>

        <div className={`px-3.5 py-2 border-t ${palette.modalDivider} ${palette.modalSubBg} flex items-center justify-between gap-2`}>
          <button
            type="button"
            onClick={handleProbeAll}
            disabled={probingBest}
            className={`inline-flex items-center gap-1.5 text-xs font-bold ${palette.cardBody} hover:opacity-80 px-2 py-1 rounded cursor-pointer disabled:opacity-50`}
          >
            <RotateCw className={`w-3.5 h-3.5 ${probingBest ? 'animate-spin' : ''}`} />
            <span>{probingBest ? 'Checking Ping...' : 'Check Ping'}</span>
          </button>
          <span className={`text-[11px] font-semibold ${palette.cardMuted}`}>
            {availableCount} Active Endpoints
          </span>
        </div>
      </div>
    </div>
  );
};
