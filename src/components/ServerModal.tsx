import React, { useState, useEffect } from 'react';
import { X, Search, Zap, Check, Globe, WifiOff, RefreshCw } from 'lucide-react';
import { VPNServer } from '../types/vpn';
import { SERVERS_DATA } from '../data/vpnData';

interface ServerModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedServer: VPNServer;
  onSelectServer: (server: VPNServer) => void;
}

interface LivePingEntry {
  reachable: boolean;
  ping: number | null;
}

export const ServerModal: React.FC<ServerModalProps> = ({
  isOpen,
  onClose,
  selectedServer,
  onSelectServer,
}) => {
  const [search, setSearch] = useState('');
  const [filterProtocol, setFilterProtocol] = useState<string>('all');
  const [livePings, setLivePings] = useState<Record<string, LivePingEntry>>({});
  const [probing, setProbing] = useState(false);

  const probeAllNodes = async () => {
    setProbing(true);
    try {
      const res = await fetch('/api/nodes/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nodeId: 'all' }),
      });
      if (res.ok) {
        const data = await res.json();
        const map: Record<string, LivePingEntry> = {};
        let bestAlivePing: number | null = null;
        if (Array.isArray(data.results)) {
          for (const item of data.results) {
            map[item.nodeId] = {
              reachable: Boolean(item.reachable),
              ping: typeof item.ping === 'number' ? item.ping : null,
            };
            if (item.reachable && typeof item.ping === 'number') {
              if (bestAlivePing === null || item.ping < bestAlivePing) {
                bestAlivePing = item.ping;
              }
            }
          }
        }
        map['auto-select'] = {
          reachable: bestAlivePing !== null,
          ping: bestAlivePing,
        };
        setLivePings(map);
      }
    } catch {
      // ignore if offline
    } finally {
      setProbing(false);
    }
  };

  useEffect(() => {
    if (isOpen && window.location.protocol !== 'file:') {
      probeAllNodes();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const filteredServers = SERVERS_DATA.filter((server) => {
    const matchesSearch =
      server.name.toLowerCase().includes(search.toLowerCase()) ||
      server.country.toLowerCase().includes(search.toLowerCase());
    const matchesProtocol =
      filterProtocol === 'all' ||
      server.protocols.some((p) => p.toLowerCase().includes(filterProtocol.toLowerCase()));
    return matchesSearch && matchesProtocol;
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="w-full max-w-md max-h-[85vh] flex flex-col rounded-2xl bg-white text-slate-900 shadow-2xl overflow-hidden border border-slate-200 dark:bg-[#151722] dark:text-white dark:border-slate-800">
        
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#1a1d2b]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-pink-100 dark:bg-pink-900/40 flex items-center justify-center text-pink-600 dark:text-pink-400">
              <Globe className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight">Select Server Location</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Live TCP probe verified nodes</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={probeAllNodes}
              disabled={probing}
              title="Refresh live server pings"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 dark:hover:bg-slate-800 dark:hover:text-white transition"
            >
              <RefreshCw className={`w-4 h-4 ${probing ? 'animate-spin text-pink-500' : ''}`} />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 dark:hover:bg-slate-800 dark:hover:text-white transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Search Bar */}
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#151722]">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search server, country..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1c1f30] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-pink-500 focus:border-transparent"
            />
          </div>

          {/* Quick Filters */}
          <div className="flex items-center gap-1.5 mt-2.5 overflow-x-auto pb-1 text-xs no-scrollbar">
            {['all', 'Hysteria', 'WireGuard', 'V2Ray', 'SSL'].map((proto) => (
              <button
                key={proto}
                onClick={() => setFilterProtocol(proto)}
                className={`px-2.5 py-1 rounded-lg font-medium transition shrink-0 ${
                  filterProtocol === proto
                    ? 'bg-pink-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-[#1f2337] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#282d44]'
                }`}
              >
                {proto === 'all' ? 'All Protocols' : proto}
              </button>
            ))}
          </div>
        </div>

        {/* Server List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2 divide-y divide-slate-100 dark:divide-slate-800/60">
          {filteredServers.map((server) => {
            const isSelected = selectedServer.id === server.id;
            const live = livePings[server.id];

            return (
              <button
                key={server.id}
                onClick={() => {
                  onSelectServer(server);
                  onClose();
                }}
                className={`w-full pt-2 first:pt-0 flex items-center justify-between p-3 rounded-xl transition text-left ${
                  isSelected
                    ? 'bg-pink-50 dark:bg-pink-950/30 border border-pink-300 dark:border-pink-800/60'
                    : 'hover:bg-slate-50 dark:hover:bg-[#1a1d2b] border border-transparent'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#1f2337] flex items-center justify-center text-xl shrink-0">
                    {server.flag}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm leading-tight text-slate-900 dark:text-white">
                        {server.name}
                      </span>
                      {server.id === 'auto-select' && (
                        <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400">
                          Recommended
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span>{server.country}</span>
                      <span>•</span>
                      <span className="text-[11px]">{server.ip}:{server.port}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    {probing && !live ? (
                      <div className="text-xs font-semibold text-slate-400">Probing...</div>
                    ) : live ? (
                      live.reachable && live.ping !== null ? (
                        <div className="flex items-center justify-end gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          <Zap className="w-3 h-3" />
                          <span>{live.ping} ms</span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end gap-1 text-xs font-semibold text-rose-500">
                          <WifiOff className="w-3 h-3" />
                          <span>Offline</span>
                        </div>
                      )
                    ) : (
                      <div className="flex items-center justify-end gap-1 text-xs font-semibold text-slate-400">
                        <Zap className="w-3 h-3" />
                        <span>-- ms</span>
                      </div>
                    )}
                    <div className="text-[11px] text-slate-400">
                      Load: {server.loadPercent}%
                    </div>
                  </div>

                  <div className={`w-6 h-6 rounded-full flex items-center justify-center border transition ${
                    isSelected
                      ? 'bg-pink-600 border-pink-600 text-white'
                      : 'border-slate-300 dark:border-slate-700'
                  }`}>
                    {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#1a1d2b] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>{filteredServers.length} Servers Listed</span>
          <span className="font-mono">Port 443 / 8080 / UDP</span>
        </div>
      </div>
    </div>
  );
};
