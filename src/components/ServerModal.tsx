import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Check,
  RotateCw,
  Lock,
  Plus,
  Trash2,
  ShieldCheck,
  Download,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';
import type { TunnelMode, TunnelProtocol, VPNServer } from '../types/vpn';
import { OperatorIcon } from './OperatorIcon';
import {
  isYouTubeAdFreeCountryCode,
  parseOvpnTextToServer,
  parseTunnelUriToServer,
} from '../utils/tunnelParser';

const SHARED_APP_ORIGIN =
  'https://ais-pre-unxaxkfjnh3ufcbpihxsnu-717842330749.europe-west2.run.app';

interface ServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedServer: VPNServer;
  servers: VPNServer[];
  gateways: VPNServer[];
  pinnedServerIds: string[];
  onSelectServer: (server: VPNServer) => void;
  onTogglePinServer: (id: string) => void;
  onAddCustomServer?: (server: VPNServer) => void;
  onRemoveCustomServer?: (id: string) => void;
  isLocked?: boolean;
}

type ModalTab = 'servers' | 'v2ray' | 'openvpn';

const COUNTRY_OPTIONS = [
  { code: 'MD', label: '🇲🇩 Moldova (No YouTube Ads)' },
  { code: 'AL', label: '🇦🇱 Albania (No YouTube Ads)' },
  { code: 'RU', label: '🇷🇺 Russia (No YouTube Ads)' },
  { code: 'RO', label: '🇷🇴 Romania' },
  { code: 'DE', label: '🇩🇪 Germany' },
  { code: 'NL', label: '🇳🇱 Netherlands' },
  { code: 'GB', label: '🇬🇧 United Kingdom' },
  { code: 'US', label: '🇺🇸 United States' },
  { code: 'SG', label: '🇸🇬 Singapore' },
];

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
  const [activeTab, setActiveTab] = useState<ModalTab>('servers');
  const [showMore, setShowMore] = useState(false);
  const [probingBest, setProbingBest] = useState(false);
  const [livePings, setLivePings] = useState<Record<string, number>>({});

  // V2Ray / Tunnel Import state
  const [tunnelUri, setTunnelUri] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualLabel, setManualLabel] = useState('');
  const [manualCountry, setManualCountry] = useState('MD');
  const [manualMode, setManualMode] = useState<TunnelMode>('vless-ws-tls');
  const [manualHost, setManualHost] = useState('');
  const [manualPort, setManualPort] = useState('443');
  const [manualSecret, setManualSecret] = useState('');
  const [manualUser, setManualUser] = useState('');
  const [manualSni, setManualSni] = useState('');
  const [manualPath, setManualPath] = useState('/');
  const [probingCustom, setProbingCustom] = useState(false);
  const [customFeedback, setCustomFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // OpenVPN Live Feed state
  const [ovpnRelays, setOvpnRelays] = useState<VPNServer[]>([]);
  const [ovpnLoading, setOvpnLoading] = useState(false);
  const [ovpnError, setOvpnError] = useState<string | null>(null);
  const [ovpnFilterAdFree, setOvpnFilterAdFree] = useState(false);
  const [ovpnActionMsg, setOvpnActionMsg] = useState<string | null>(null);
  const [ovpnPasteOpen, setOvpnPasteOpen] = useState(false);
  const [ovpnPasteText, setOvpnPasteText] = useState('');
  const [ovpnPasteLabel, setOvpnPasteLabel] = useState('');

  const bridge = typeof window !== 'undefined' ? (window as any).AndroidVpn : undefined;
  const apiBase =
    typeof window !== 'undefined' &&
    (bridge !== undefined ||
      window.location.protocol === 'file:' ||
      window.location.hostname === 'appassets.nabz.local')
      ? SHARED_APP_ORIGIN
      : '';

  const displayedList = useMemo(() => {
    const provisionedGateways = gateways.filter((g) => g.provisioned && g.ip);
    const customFirst = servers.filter((s) => s.isCustomTunnel);
    const builtin = servers.filter((s) => !s.isCustomTunnel);
    const combined = [...builtin.slice(0, 1), ...customFirst, ...builtin.slice(1)];
    return showMore ? [...combined, ...provisionedGateways] : combined.slice(0, 8);
  }, [servers, gateways, showMore]);

  const filteredOvpnRelays = useMemo(() => {
    if (!ovpnFilterAdFree) return ovpnRelays;
    return ovpnRelays.filter((r) => r.youtubeAdFreeRegion || isYouTubeAdFreeCountryCode(r.countryCode));
  }, [ovpnRelays, ovpnFilterAdFree]);

  const loadOpenVpnRelays = async (refresh = false) => {
    setOvpnLoading(true);
    setOvpnError(null);
    try {
      const r = await fetch(`${apiBase}/api/relays/openvpn${refresh ? '?refresh=1' : ''}`, {
        cache: 'no-store',
      });
      const data = await r.json();
      if (!r.ok) {
        throw new Error(data?.error || 'Failed to fetch live OpenVPN relays');
      }
      setOvpnRelays(Array.isArray(data.relays) ? data.relays : []);
      if (data.error) setOvpnError(String(data.error));
    } catch (err: any) {
      setOvpnError(err?.message || 'Unable to load OpenVPN relay directory');
    } finally {
      setOvpnLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && activeTab === 'openvpn' && ovpnRelays.length === 0 && !ovpnLoading) {
      loadOpenVpnRelays(false);
    }
  }, [isOpen, activeTab]);

  if (!isOpen) return null;

  const handleProbeAll = async () => {
    setProbingBest(true);
    try {
      if (typeof bridge?.probeNodes === 'function') {
        const payload = servers
          .filter((s) => s.id !== 'auto-select' && s.ip)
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
        servers
          .filter((s) => s.id !== 'auto-select' && s.ip)
          .slice(0, 8)
          .map(async (s) => {
            try {
              const r = await fetch(`${apiBase}/api/nodes/ping`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  nodeId: s.id,
                  ...(s.isCustomTunnel ? { customServer: s } : {}),
                }),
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

  const probeAndSaveServer = async (candidate: VPNServer) => {
    setProbingCustom(true);
    setCustomFeedback(null);
    try {
      const targetHost = candidate.tunnelMode === 'socks5' || candidate.tunnelMode === 'http-connect'
        ? candidate.ip
        : candidate.ip || candidate.host;
      const probeRes = await fetch(`${apiBase}/api/nodes/probe-target`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: targetHost,
          port: candidate.port,
          tunnelMode: candidate.tunnelMode || 'vless-ws-tls',
          sni: candidate.host || targetHost,
        }),
      });
      const probeData = await probeRes.json();
      if (!probeRes.ok || !probeData.ok) {
        throw new Error(probeData?.error || `Endpoint ${targetHost}:${candidate.port} is unreachable.`);
      }

      const verifiedServer: VPNServer = {
        ...candidate,
        ip: probeData.resolvedIp || candidate.ip,
        latencyMs: typeof probeData.ping === 'number' ? probeData.ping : undefined,
        latencySource: 'measured',
        reachable: true,
      };
      onAddCustomServer?.(verifiedServer);
      if (typeof verifiedServer.latencyMs === 'number') {
        setLivePings((prev) => ({ ...prev, [verifiedServer.id]: verifiedServer.latencyMs! }));
      }
      setCustomFeedback({
        type: 'ok',
        text: `Verified active (${verifiedServer.ip}:${verifiedServer.port}, ${probeData.ping}ms). Added to Tunnel list.`,
      });
      setTunnelUri('');
      setManualHost('');
      setManualSecret('');
      if (!isLocked) {
        onSelectServer(verifiedServer);
        setActiveTab('servers');
      }
    } catch (err: any) {
      setCustomFeedback({
        type: 'err',
        text: err?.message || 'Unable to verify tunnel endpoint.',
      });
    } finally {
      setProbingCustom(false);
    }
  };

  const handleImportUri = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseTunnelUriToServer(tunnelUri);
    if (!parsed.ok) {
      setCustomFeedback({ type: 'err', text: parsed.error });
      return;
    }
    await probeAndSaveServer(parsed.server);
  };

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const host = manualHost.trim();
    const port = Number(manualPort);
    const secret = manualSecret.trim();
    if (!host) {
      setCustomFeedback({ type: 'err', text: 'Enter server IP or domain.' });
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setCustomFeedback({ type: 'err', text: 'Port must be 1–65535.' });
      return;
    }
    if ((manualMode === 'vless-ws-tls' || manualMode === 'vless-tls' || manualMode === 'trojan-tls') && !secret) {
      setCustomFeedback({ type: 'err', text: 'Enter VLESS UUID or Trojan Password.' });
      return;
    }

    const cc = manualCountry.toUpperCase();
    const meta = COUNTRY_OPTIONS.find((c) => c.code === cc);
    const cleanCountry = meta ? meta.label.replace(/^[^\w]+/, '').replace(/\s*\(.*\)$/, '').trim() : cc;
    const flag = meta ? meta.label.split(' ')[0] : '🌐';
    const adFree = isYouTubeAdFreeCountryCode(cc);
    const protoLabel: TunnelProtocol =
      manualMode === 'vless-ws-tls'
        ? 'V2Ray VLESS-WS-TLS'
        : manualMode === 'vless-tls'
        ? 'V2Ray VLESS-TLS'
        : manualMode === 'trojan-tls'
        ? 'V2Ray Trojan-TLS'
        : manualMode === 'socks5'
        ? 'SOCKS5 Tunnel'
        : 'HTTP CONNECT Tunnel';

    const srv: VPNServer = {
      id: `custom-${manualMode}-${Date.now().toString(36)}`,
      name: manualLabel.trim() || `${cleanCountry} ${protoLabel}`,
      subtitle: adFree ? `${protoLabel} • No YouTube Ads` : `${protoLabel} • ${host}:${port}`,
      badgeText: adFree ? 'Ad-Free YT' : 'Tunnel',
      badgeVariant: 'premium',
      iconKind: 'flag',
      country: cleanCountry,
      countryCode: cc,
      flag,
      host: manualSni.trim() || host,
      ip: host,
      port,
      dns: '94.140.14.14',
      secondaryDns: '1.1.1.2',
      dohPath: '/dns-query',
      tunnelMode: manualMode,
      tunnelPath: manualPath.trim().startsWith('/') ? manualPath.trim() : `/${manualPath.trim()}`,
      authUser: manualUser.trim() || undefined,
      authSecret: secret || undefined,
      adBlockEnabled: true,
      youtubeAdFreeRegion: adFree,
      isCustomTunnel: true,
      category: 'v2ray-tunnel',
      isFullVpnGateway: true,
      provisioned: true,
      regionLabel: `${cleanCountry} • ${protoLabel}`,
      supportedInNativeEngine: true,
      safetyFeature: `${protoLabel} + DoH Ad-Shield + IPv6 Leak Guard`,
      protocols: [protoLabel, 'YouTube Ad-Shield (DoH + Filter)'],
    };
    await probeAndSaveServer(srv);
  };

  const handleOpenOvpnRelay = (relay: VPNServer) => {
    setOvpnActionMsg(null);
    if (typeof bridge?.openOvpnProfile === 'function' && relay.ovpnBase64) {
      try {
        const resRaw = bridge.openOvpnProfile(relay.ovpnBase64, relay.name);
        const res = JSON.parse(resRaw || '{}');
        if (res.launched) {
          setOvpnActionMsg(`Opened ${relay.country} (.ovpn) in your OpenVPN Android client.`);
          return;
        }
        if (res.noClientInstalled) {
          setOvpnActionMsg(
            'Profile saved, but no OpenVPN app is installed. Install OpenVPN Connect or OpenVPN for Android.'
          );
          return;
        }
        if (res.error) {
          setOvpnActionMsg(String(res.error));
          return;
        }
      } catch {}
    }

    // Web download fallback
    if (relay.ovpnBase64) {
      try {
        const decoded = decodeURIComponent(escape(atob(relay.ovpnBase64)));
        const blob = new Blob([decoded], { type: 'application/x-openvpn-profile' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `nabz-${relay.countryCode.toLowerCase()}-${relay.ip.replace(/\./g, '-')}.ovpn`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        setOvpnActionMsg(`Downloaded ${relay.country} OpenVPN (.ovpn) profile.`);
      } catch {
        setOvpnActionMsg('Failed to prepare .ovpn file.');
      }
    }
  };

  const handleLaunchPastedOvpn = () => {
    const parsed = parseOvpnTextToServer(ovpnPasteText, ovpnPasteLabel, manualCountry);
    if (!parsed.ok) {
      setOvpnActionMsg(parsed.error);
      return;
    }
    handleOpenOvpnRelay(parsed.server);
    setOvpnPasteText('');
    setOvpnPasteOpen(false);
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
        {/* Top Modal Tabs */}
        <div className="px-2.5 pt-2.5 pb-1.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('servers')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer truncate ${
                activeTab === 'servers'
                  ? 'bg-[#d8006c] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              Tunnel / DNS
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('v2ray')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer truncate ${
                activeTab === 'v2ray'
                  ? 'bg-[#d8006c] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              V2Ray / Tunnel
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('openvpn')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold transition cursor-pointer truncate ${
                activeTab === 'openvpn'
                  ? 'bg-[#d8006c] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              OpenVPN Live
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Server List"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200 transition cursor-pointer shrink-0"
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

        {/* TAB 1: BUILT-IN & IMPORTED SERVERS */}
        {activeTab === 'servers' && (
          <>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2">
              {displayedList.map((srv) => {
                const isSelected = srv.id === selectedServer.id;
                const ping = livePings[srv.id] ?? srv.latencyMs;
                const badgeText = srv.badgeText || (srv.id === 'auto-select' ? 'Random' : 'Premium');
                const badgeColor =
                  srv.badgeVariant === 'random' || badgeText === 'Random'
                    ? 'text-[#0284c7]'
                    : srv.badgeVariant === 'premium' || badgeText === 'Premium' || badgeText === 'Ad-Free YT'
                    ? 'text-[#dc2626]'
                    : 'text-slate-600';

                return (
                  <div
                    key={srv.id}
                    className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 rounded-lg transition ${
                      isLocked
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
                        <div className="font-extrabold text-[14px] text-slate-900 truncate flex items-center gap-1.5">
                          <span className="truncate">{srv.name}</span>
                          {srv.adBlockEnabled && (
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          )}
                        </div>
                        <div className="text-xs font-bold text-[#e6007a] truncate mt-0.5">
                          {srv.subtitle || 'Fast Server'}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <span className={`text-[11px] font-bold block ${badgeColor}`}>
                          {badgeText}
                        </span>
                        {typeof ping === 'number' && ping > 0 && (
                          <span className="text-[10px] font-mono text-emerald-700 block">
                            {ping}ms
                          </span>
                        )}
                      </div>
                      {srv.isCustomTunnel && onRemoveCustomServer && !isSelected && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveCustomServer(srv.id);
                          }}
                          aria-label={`Remove ${srv.name}`}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {isSelected ? (
                        <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : isLocked ? (
                        <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-3 py-2 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleProbeAll}
                disabled={probingBest}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 hover:text-pink-600 px-2 py-1 rounded cursor-pointer disabled:opacity-50"
              >
                <RotateCw className={`w-3.5 h-3.5 ${probingBest ? 'animate-spin' : ''}`} />
                <span>{probingBest ? 'Checking Ping...' : 'Check Ping'}</span>
              </button>

              <div className="flex items-center gap-2">
                {servers.length > 7 && (
                  <button
                    type="button"
                    onClick={() => setShowMore((v) => !v)}
                    className="text-xs font-bold text-pink-600 hover:underline px-2 py-1 cursor-pointer"
                  >
                    {showMore ? 'Show Less' : `All Servers (${servers.length})`}
                  </button>
                )}
              </div>
            </div>
          </>
        )}

        {/* TAB 2: V2RAY (VLESS / TROJAN) & SOCKS5 / HTTP TUNNEL IMPORTER */}
        {activeTab === 'v2ray' && (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-emerald-900">
              <div className="font-extrabold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Real V2Ray / Tunnel Engine (Ad-Free Regions)</span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-emerald-800">
                Add a live <strong>vless://</strong>, <strong>trojan://</strong>,{' '}
                <strong>socks5://</strong>, or <strong>https://</strong> tunnel node (e.g. Moldova{' '}
                <strong>MD</strong>, Albania <strong>AL</strong>, or Russia <strong>RU</strong>) to
                surf YouTube without ad interruptions.
              </p>
            </div>

            {customFeedback && (
              <div
                className={`rounded-lg p-2.5 border text-[11px] font-semibold flex items-start gap-2 ${
                  customFeedback.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{customFeedback.text}</span>
              </div>
            )}

            <form onSubmit={handleImportUri} className="space-y-2">
              <label className="block font-bold text-slate-700">
                Paste V2Ray / Tunnel URI
              </label>
              <textarea
                rows={2}
                value={tunnelUri}
                onChange={(e) => setTunnelUri(e.target.value)}
                placeholder="vless://uuid@host:443?type=ws&path=/ws&sni=host#Moldova-YT"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono text-[11px] focus:outline-none focus:border-pink-500"
              />
              <button
                type="submit"
                disabled={probingCustom || !tunnelUri.trim()}
                className="w-full py-2 rounded-lg bg-[#d8006c] hover:bg-[#b8005b] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {probingCustom ? (
                  <>
                    <RotateCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Verifying Live Endpoint...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3.5 h-3.5" />
                    <span>Verify &amp; Add Tunnel URI</span>
                  </>
                )}
              </button>
            </form>

            <div className="pt-1 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setManualOpen((v) => !v)}
                className="text-xs font-extrabold text-pink-600 hover:underline cursor-pointer"
              >
                {manualOpen ? 'Hide Manual Tunnel Form' : '+ Enter Tunnel Host Manually'}
              </button>

              {manualOpen && (
                <form onSubmit={handleManualAdd} className="mt-2.5 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold text-slate-600 mb-0.5">Region</label>
                      <select
                        value={manualCountry}
                        onChange={(e) => setManualCountry(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs bg-white"
                      >
                        {COUNTRY_OPTIONS.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-600 mb-0.5">Protocol</label>
                      <select
                        value={manualMode}
                        onChange={(e) => {
                          const m = e.target.value as TunnelMode;
                          setManualMode(m);
                          if (m === 'socks5') setManualPort('1080');
                          else setManualPort('443');
                        }}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs bg-white"
                      >
                        <option value="vless-ws-tls">VLESS WS+TLS</option>
                        <option value="vless-tls">VLESS TLS</option>
                        <option value="trojan-tls">Trojan TLS</option>
                        <option value="socks5">SOCKS5 Tunnel</option>
                        <option value="http-connect">HTTP CONNECT</option>
                      </select>
                    </div>
                  </div>

                  <input
                    type="text"
                    value={manualLabel}
                    onChange={(e) => setManualLabel(e.target.value)}
                    placeholder="Display Name (e.g. Moldova Chisinau V2Ray)"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                  />

                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      value={manualHost}
                      onChange={(e) => setManualHost(e.target.value)}
                      placeholder="Server IP / Host"
                      className="col-span-2 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                    />
                    <input
                      type="number"
                      value={manualPort}
                      onChange={(e) => setManualPort(e.target.value)}
                      placeholder="Port"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>

                  {manualMode === 'socks5' || manualMode === 'http-connect' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={manualUser}
                        onChange={(e) => setManualUser(e.target.value)}
                        placeholder="Username (optional)"
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="password"
                        value={manualSecret}
                        onChange={(e) => setManualSecret(e.target.value)}
                        placeholder="Password (optional)"
                        className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  ) : (
                    <>
                      <input
                        type="text"
                        value={manualSecret}
                        onChange={(e) => setManualSecret(e.target.value)}
                        placeholder={
                          manualMode === 'trojan-tls' ? 'Trojan Password' : 'VLESS UUID (36 chars)'
                        }
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={manualSni}
                          onChange={(e) => setManualSni(e.target.value)}
                          placeholder="TLS SNI (optional)"
                          className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                        />
                        {manualMode === 'vless-ws-tls' && (
                          <input
                            type="text"
                            value={manualPath}
                            onChange={(e) => setManualPath(e.target.value)}
                            placeholder="WS Path (e.g. /ws)"
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono"
                          />
                        )}
                      </div>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={probingCustom}
                    className="w-full py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {probingCustom ? 'Testing Endpoint...' : 'Probe & Save Tunnel Server'}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: LIVE OPENVPN RELAYS (VPNGATE DIRECTORY + .OVPN LAUNCHER) */}
        {activeTab === 'openvpn' && (
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOvpnFilterAdFree(false)}
                  className={`px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                    !ovpnFilterAdFree
                      ? 'bg-slate-900 text-white'
                      : 'bg-white border border-slate-200 text-slate-700'
                  }`}
                >
                  All ({ovpnRelays.length})
                </button>
                <button
                  type="button"
                  onClick={() => setOvpnFilterAdFree(true)}
                  className={`px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                    ovpnFilterAdFree
                      ? 'bg-emerald-700 text-white'
                      : 'bg-white border border-slate-200 text-emerald-700'
                  }`}
                >
                  No YT Ads (MD/AL/RU)
                </button>
              </div>
              <button
                type="button"
                onClick={() => loadOpenVpnRelays(true)}
                disabled={ovpnLoading}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-pink-600 hover:underline cursor-pointer disabled:opacity-50"
              >
                <RotateCw className={`w-3 h-3 ${ovpnLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {ovpnActionMsg && (
              <div className="mx-3 mt-2 px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-[11px] font-semibold text-blue-900">
                {ovpnActionMsg}
              </div>
            )}

            {ovpnError && (
              <div className="mx-3 mt-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                {ovpnError}
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-2">
              {ovpnLoading && ovpnRelays.length === 0 ? (
                <div className="py-10 text-center text-xs font-semibold text-slate-500">
                  Fetching live public OpenVPN relays...
                </div>
              ) : filteredOvpnRelays.length === 0 ? (
                <div className="py-6 text-center space-y-2 px-4">
                  <p className="text-xs font-semibold text-slate-600">
                    {ovpnFilterAdFree
                      ? 'No live MD/AL/RU VPNGate OpenVPN relays published in this cycle. Refresh or import an .ovpn / V2Ray config below.'
                      : 'No active OpenVPN relays available right now.'}
                  </p>
                </div>
              ) : (
                filteredOvpnRelays.map((relay) => (
                  <div
                    key={relay.id}
                    className="px-2.5 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 rounded-lg"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <OperatorIcon
                        kind="flag"
                        flag={relay.flag}
                        countryCode={relay.countryCode}
                        sizeClass="w-9 h-9"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-extrabold text-slate-900 truncate">
                          {relay.name}
                        </div>
                        <div className="text-[11px] font-semibold text-slate-600 truncate">
                          {relay.subtitle}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        {relay.youtubeAdFreeRegion && (
                          <span className="block text-[10px] font-extrabold text-emerald-700">
                            Ad-Free YT
                          </span>
                        )}
                        {typeof relay.latencyMs === 'number' && (
                          <span className="block text-[10px] font-mono text-slate-500">
                            {relay.latencyMs}ms
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenOvpnRelay(relay)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#006be6] hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {typeof bridge?.openOvpnProfile === 'function' ? (
                          <ExternalLink className="w-3 h-3" />
                        ) : (
                          <Download className="w-3 h-3" />
                        )}
                        <span>.ovpn</span>
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="px-3 py-2 border-t border-slate-100 bg-slate-50">
              <button
                type="button"
                onClick={() => setOvpnPasteOpen((v) => !v)}
                className="text-[11px] font-extrabold text-pink-600 hover:underline cursor-pointer"
              >
                {ovpnPasteOpen ? 'Close .ovpn Importer' : '+ Import Custom Moldova/OpenVPN (.ovpn) Text'}
              </button>
              {ovpnPasteOpen && (
                <div className="mt-2 space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={ovpnPasteLabel}
                      onChange={(e) => setOvpnPasteLabel(e.target.value)}
                      placeholder="Label (e.g. Moldova MD)"
                      className="rounded border border-slate-300 px-2 py-1 text-[11px]"
                    />
                    <select
                      value={manualCountry}
                      onChange={(e) => setManualCountry(e.target.value)}
                      className="rounded border border-slate-300 px-2 py-1 text-[11px] bg-white"
                    >
                      {COUNTRY_OPTIONS.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <textarea
                    rows={3}
                    value={ovpnPasteText}
                    onChange={(e) => setOvpnPasteText(e.target.value)}
                    placeholder="Paste OpenVPN .ovpn file content here..."
                    className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-[10px]"
                  />
                  <button
                    type="button"
                    onClick={handleLaunchPastedOvpn}
                    className="w-full py-1.5 rounded bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Save &amp; Launch .ovpn Profile
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
