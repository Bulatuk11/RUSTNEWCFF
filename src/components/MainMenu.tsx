import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  BookOpen,
  Calendar,
  Check,
  Clock,
  Compass,
  Download,
  Globe,
  HardDrive,
  Languages,
  Map as MapIcon,
  Play,
  RefreshCw,
  Search,
  ShoppingBag,
  Star,
  Terminal,
  User,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { I18N, type AppLang } from '../shared/i18n.ts';
import type {
  CharacterModelId,
  ServerCategory,
  ServerConnectionHistoryItem,
  ServerInfo,
} from '../shared/types.ts';
import { getSkinTargetLabel, type SkinFinishConfig, type WorkshopSkinDef } from '../shared/skins.ts';
import { formatKeyCode, type ControlsSettings } from '../game/settings.ts';
import { disposeSkinMaterialCache } from '../game/skinTextures.ts';
import { SettingsModal, type AllSettingsBundle } from './SettingsModal.tsx';
import { WorkshopModal } from './WorkshopModal.tsx';

type MenuView =
  | 'servers'
  | 'news'
  | 'inventory'
  | 'store'
  | 'settings'
  | 'quit'
  | 'profile'
  | 'announcements'
  | 'guide';

type ServerTab = ServerCategory | 'favorites' | 'history';

interface MainMenuProps {
  lang: AppLang;
  playerToken: string;
  nickname: string;
  assignedChar: CharacterModelId;
  selectedServerId: string;
  controls: ControlsSettings;
  settingsBundle: AllSettingsBundle;
  isSoftwareGl: boolean;
  maxTextureSize: number;
  workshopSkins: WorkshopSkinDef[];
  canCreateSkins: boolean;
  equippedSkins: Record<string, string>;
  onChangeLang: (lang: AppLang) => void;
  onChangeNickname: (name: string) => void;
  onSelectServerId: (id: string) => void;
  onConnect: (server: ServerInfo) => void;
  onApplyAllSettings: (next: AllSettingsBundle) => void;
  onOpenConsole: () => void;
  onResetSessionToken: () => void;
  onRefreshWorkshop: () => Promise<void> | void;
  onWorkshopVote: (skinId: string, vote: 1 | -1 | 0) => Promise<void> | void;
  onWorkshopFavorite: (skinId: string) => Promise<void> | void;
  onWorkshopCollect: (skinId: string) => Promise<void> | void;
  onWorkshopSave: (payload: {
    id?: string;
    title: string;
    description: string;
    targetItemId: string;
    finish: SkinFinishConfig;
    published: boolean;
  }) => Promise<{ ok: boolean; error?: string; skin?: WorkshopSkinDef }>;
  onWorkshopDelete: (skinId: string) => Promise<void> | void;
  onEquipSkin: (targetItemId: string, skinId: string | null) => void;
}

function PingBars({ pingMs, online }: { pingMs: number; online: boolean }) {
  if (!online) {
    return <WifiOff className="w-3.5 h-3.5 text-rose-500 shrink-0" />;
  }
  const bars = pingMs <= 45 ? 4 : pingMs <= 90 ? 3 : pingMs <= 145 ? 2 : 1;
  const color = bars >= 3 ? 'bg-emerald-500' : bars === 2 ? 'bg-amber-400' : 'bg-rose-500';
  return (
    <span className="inline-flex items-end gap-[2px] h-3.5 shrink-0" aria-hidden="true">
      {[1, 2, 3, 4].map((lvl) => (
        <span
          key={lvl}
          className={`w-[3px] ${lvl <= bars ? color : 'bg-zinc-700'}`}
          style={{ height: `${lvl * 3 + 2}px` }}
        />
      ))}
    </span>
  );
}

function formatWipeDate(ts: number): string {
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = d.getFullYear();
  return `${dd}.${mm}.${yy}`;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  lang,
  playerToken,
  nickname,
  assignedChar,
  selectedServerId,
  controls,
  settingsBundle,
  isSoftwareGl,
  maxTextureSize,
  workshopSkins,
  canCreateSkins,
  equippedSkins,
  onChangeLang,
  onChangeNickname,
  onSelectServerId,
  onConnect,
  onApplyAllSettings,
  onOpenConsole,
  onResetSessionToken,
  onRefreshWorkshop,
  onWorkshopVote,
  onWorkshopFavorite,
  onWorkshopCollect,
  onWorkshopSave,
  onWorkshopDelete,
  onEquipSkin,
}) => {
  const [view, setView] = useState<MenuView>('servers');
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [serverTab, setServerTab] = useState<ServerTab>('official');
  const [servers, setServers] = useState<ServerInfo[]>([]);
  const [history, setHistory] = useState<ServerConnectionHistoryItem[]>([]);
  const [basePingMs, setBasePingMs] = useState<number>(18);
  const [loadingServers, setLoadingServers] = useState<boolean>(true);
  const [serverFetchError, setServerFetchError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [regionFilter, setRegionFilter] = useState('all');
  const [maxPingFilter, setMaxPingFilter] = useState<number>(0);
  const [mapFilter, setMapFilter] = useState('all');
  const [playerFilter, setPlayerFilter] = useState<'all' | 'populated' | 'has_slots'>('all');
  const [sortBy, setSortBy] = useState<'online' | 'ping'>('online');
  const [sessionCleared, setSessionCleared] = useState(false);

  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dict = I18N[lang];

  const fetchServers = useCallback(async () => {
    try {
      const t0 = performance.now();
      const pingPromise = fetch('/api/ping', { cache: 'no-store' }).then(() =>
        Math.max(4, Math.round(performance.now() - t0)),
      );
      const res = await fetch(`/api/servers?token=${encodeURIComponent(playerToken)}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const rtt = await pingPromise.catch(() => 24);
      setBasePingMs(rtt);
      if (Array.isArray(data.servers)) {
        setServers(data.servers);
      }
      if (Array.isArray(data.history)) {
        setHistory(data.history);
      }
      setServerFetchError(null);
    } catch {
      setServerFetchError(lang === 'ru' ? 'Не удалось получить список серверов.' : 'Failed to load servers.');
    } finally {
      setLoadingServers(false);
    }
  }, [playerToken, lang]);

  useEffect(() => {
    fetchServers();
    const timer = window.setInterval(fetchServers, 5000);
    return () => window.clearInterval(timer);
  }, [fetchServers]);

  useEffect(() => {
    return () => {
      disposeSkinMaterialCache();
    };
  }, []);

  const toggleServerFavorite = async (serverId: string) => {
    const current = servers.find((s) => s.id === serverId)?.favorite ?? false;
    const nextFav = !current;
    setServers((prev) => prev.map((s) => (s.id === serverId ? { ...s, favorite: nextFav } : s)));
    try {
      const res = await fetch(`/api/servers/${encodeURIComponent(serverId)}/favorite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: playerToken, favorite: nextFav }),
      });
      if (res.ok) {
        const data = await res.json();
        setServers((prev) =>
          prev.map((s) => (s.id === serverId ? { ...s, favorite: Boolean(data.favorite ?? data.isFavorite) } : s)),
        );
      } else {
        fetchServers();
      }
    } catch {
      fetchServers();
    }
  };

  const serversWithLivePing = useMemo(() => {
    const regionOffset = (region: string) => {
      if (/asia/i.test(region)) return 96;
      if (/america|us/i.test(region)) return 64;
      return 0;
    };
    return servers.map((s) => ({
      ...s,
      livePingMs: s.status === 'offline' ? 999 : Math.max(6, basePingMs + regionOffset(s.region)),
    }));
  }, [servers, basePingMs]);

  const historyMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const h of history) {
      m.set(h.serverId, h.connectedAt);
    }
    return m;
  }, [history]);

  const distinctRegions = useMemo(() => Array.from(new Set(servers.map((s) => s.region))), [servers]);
  const distinctMaps = useMemo(() => Array.from(new Set(servers.map((s) => s.mapName))), [servers]);

  const filteredServers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = serversWithLivePing.filter((s) => {
      if (serverTab === 'favorites' && !s.favorite) return false;
      if (serverTab === 'history' && !historyMap.has(s.id) && !s.lastConnectedAt) return false;
      if (
        (serverTab === 'official' || serverTab === 'community' || serverTab === 'modded') &&
        s.category !== serverTab
      ) {
        return false;
      }

      if (q) {
        const hit =
          s.name.toLowerCase().includes(q) ||
          s.mapName.toLowerCase().includes(q) ||
          s.tags.some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      if (regionFilter !== 'all' && s.region !== regionFilter) return false;
      if (mapFilter !== 'all' && s.mapName !== mapFilter) return false;
      if (maxPingFilter > 0 && (s.status === 'offline' || s.livePingMs > maxPingFilter)) return false;
      if (playerFilter === 'populated' && s.onlinePlayers <= 0) return false;
      if (playerFilter === 'has_slots' && (s.status === 'offline' || s.onlinePlayers >= s.maxPlayers)) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      if (serverTab === 'history') {
        const ta = historyMap.get(a.id) ?? a.lastConnectedAt ?? 0;
        const tb = historyMap.get(b.id) ?? b.lastConnectedAt ?? 0;
        if (tb !== ta) return tb - ta;
      }
      if (sortBy === 'ping') {
        return a.livePingMs - b.livePingMs || b.onlinePlayers - a.onlinePlayers;
      }
      const aOnline = a.status === 'online' ? 1 : 0;
      const bOnline = b.status === 'online' ? 1 : 0;
      return bOnline - aOnline || b.onlinePlayers - a.onlinePlayers || a.livePingMs - b.livePingMs;
    });
  }, [
    serversWithLivePing,
    serverTab,
    historyMap,
    searchQuery,
    regionFilter,
    mapFilter,
    maxPingFilter,
    playerFilter,
    sortBy,
  ]);

  const selectedServer = useMemo(() => {
    return (
      filteredServers.find((s) => s.id === selectedServerId) ||
      serversWithLivePing.find((s) => s.id === selectedServerId) ||
      filteredServers[0] ||
      serversWithLivePing[0] ||
      null
    );
  }, [filteredServers, serversWithLivePing, selectedServerId]);

  const ownedSkins = useMemo(
    () =>
      workshopSkins.filter(
        (sk) => sk.isOwned || sk.authorToken === 'system' || (playerToken && sk.authorToken === playerToken),
      ),
    [workshopSkins, playerToken],
  );

  // Atmospheric dark animated backdrop
  useEffect(() => {
    const canvas = bgCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let disposed = false;

    const resize = () => {
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
    };
    resize();
    window.addEventListener('resize', resize);

    const embers = Array.from({ length: 36 }, (_, i) => ({
      x: ((i * 97) % 100) / 100,
      y: ((i * 53) % 100) / 100,
      speedY: 0.012 + (i % 5) * 0.004,
      speedX: 0.005 + (i % 3) * 0.003,
      size: 1.2 + (i % 3) * 0.7,
      alpha: 0.16 + (i % 4) * 0.08,
    }));

    const start = performance.now();
    const render = (now: number) => {
      if (disposed) return;
      const t = (now - start) * 0.001;
      const w = canvas.width;
      const h = canvas.height;

      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#141716');
      sky.addColorStop(0.46, '#212523');
      sky.addColorStop(0.78, '#161817');
      sky.addColorStop(1, '#090b0c');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = '#111413';
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= 20; i++) {
        const px = (i / 20) * w;
        const py = h * (0.52 - Math.sin(i * 0.6 + 0.4) * 0.08);
        ctx.lineTo(px, py);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      const pulse = 0.45 + 0.55 * Math.sin(t * 2.2);
      ctx.fillStyle = `rgba(205, 65, 43, ${0.35 + 0.4 * pulse})`;
      ctx.beginPath();
      ctx.arc(w * 0.76, h * 0.46, 2.5 + pulse * 1.8, 0, Math.PI * 2);
      ctx.fill();

      for (const e of embers) {
        const ey = ((e.y - t * e.speedY) % 1 + 1) % 1;
        const ex = (e.x + t * e.speedX + Math.sin(t + e.y * 8) * 0.008) % 1;
        ctx.fillStyle = `rgba(220, 128, 70, ${e.alpha})`;
        ctx.fillRect(ex * w, ey * h, e.size, e.size);
      }

      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const navItems: {
    id: MenuView | 'workshop';
    label: string;
    gapBefore?: boolean;
  }[] = [
    { id: 'servers', label: lang === 'ru' ? 'ИГРАТЬ' : 'PLAY' },
    { id: 'news', label: lang === 'ru' ? 'НОВОСТИ' : 'NEWS' },
    { id: 'inventory', label: lang === 'ru' ? 'ИНВЕНТАРЬ' : 'INVENTORY' },
    { id: 'store', label: lang === 'ru' ? 'МАГАЗИН СКИНОВ' : 'ITEM STORE' },
    { id: 'workshop', label: lang === 'ru' ? 'МАСТЕРСКАЯ' : 'WORKSHOP' },
    { id: 'settings', label: lang === 'ru' ? 'НАСТРОЙКИ' : 'OPTIONS', gapBefore: true },
    { id: 'quit', label: lang === 'ru' ? 'ВЫЙТИ' : 'QUIT' },
  ];

  const handleNavClick = (id: MenuView | 'workshop') => {
    if (id === 'workshop') {
      onRefreshWorkshop();
      setWorkshopOpen(true);
      return;
    }
    setSessionCleared(false);
    setView(id);
  };

  return (
    <div className="fixed inset-0 z-40 overflow-hidden bg-[#0c0e10] text-zinc-100 select-none">
      <canvas ref={bgCanvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(10,12,14,0.9) 0%, rgba(12,14,17,0.62) 55%, rgba(10,12,14,0.84) 100%)',
        }}
      />

      <div className="relative z-10 w-full h-full flex gap-4 sm:gap-6 px-4 sm:px-7 py-5 sm:py-6">
        {/* LEFT RUST NAVIGATION */}
        <div className="w-48 sm:w-56 shrink-0 flex flex-col justify-between h-full">
          <div>
            <div className="flex items-center gap-3 px-1">
              <div className="w-10 h-10 bg-[#cd412b] flex items-center justify-center shadow-lg shrink-0">
                <svg viewBox="0 0 36 36" className="w-6 h-6 text-[#f4f1ea]" fill="currentColor">
                  <path d="M18 3l3.2 4.4 5.2-1.1 1.1 5.2 4.8 2.4-1.8 5.1 3.5 4.1-4.1 3.5 1.8 5.1-4.8 2.4-1.1 5.2-5.2-1.1L18 35l-3.2-4.4-5.2 1.1-1.1-5.2-4.8-2.4 1.8-5.1L2 23.1l4.1-3.5-1.8-5.1 4.8-2.4 1.1-5.2 5.2 1.1L18 3zm0 8.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13z" />
                </svg>
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-xl font-bold tracking-tight text-[#efebe3] leading-none truncate">
                  CASE SURVIVAL
                </h1>
              </div>
            </div>

            <nav className="mt-8 flex flex-col gap-1">
              {navItems.map((item) => {
                const isActive = view === item.id && !workshopOpen;
                return (
                  <React.Fragment key={item.id}>
                    {item.gapBefore && <div className="h-4" />}
                    <button
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      className={`w-full text-left px-3 py-2.5 font-display font-bold text-sm sm:text-[15px] tracking-wider uppercase transition-colors cursor-pointer flex items-center gap-2.5 whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-[#b83a14] text-white shadow'
                          : 'text-[#a39f97] hover:text-white hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate">{item.label}</span>
                    </button>
                  </React.Fragment>
                );
              })}
            </nav>
          </div>

          <div className="bg-[#14171c]/90 border border-white/10 p-3 space-y-1.5">
            <div className="text-[10px] font-mono-num text-zinc-400 uppercase tracking-wider">
              {lang === 'ru' ? 'Позывной' : 'Callsign'}
            </div>
            <input
              value={nickname}
              onChange={(e) => onChangeNickname(e.target.value)}
              maxLength={18}
              className="w-full px-2 py-1 bg-[#0b0d10] border border-zinc-700/80 text-xs font-semibold text-zinc-100 focus:outline-none focus:border-[#cd412b]"
            />
            <div className="text-[10px] text-zinc-400 leading-snug">
              {lang === 'ru'
                ? 'Внешность персонажа назначается случайно на каждый вайп'
                : 'Survivor appearance is randomized per server wipe'}
            </div>
          </div>
        </div>

        {/* CENTER WORKSPACE */}
        <div className="flex-1 min-w-0 flex flex-col h-full">
          {/* ИГРАТЬ -> SERVER BROWSER */}
          {view === 'servers' && (
            <div className="flex-1 min-h-0 flex flex-col bg-[#141619]/92 border border-white/10 shadow-2xl overflow-hidden">
              <div className="flex items-center border-b border-white/10 bg-[#1a1d21]/90 px-2 pt-1.5 gap-1 overflow-x-auto">
                {(
                  [
                    ['official', lang === 'ru' ? 'Официальные' : 'Official'],
                    ['community', lang === 'ru' ? 'Сообщества' : 'Community'],
                    ['modded', lang === 'ru' ? 'Модифицированные' : 'Modded'],
                    ['favorites', lang === 'ru' ? 'Избранное' : 'Favorites'],
                    ['history', lang === 'ru' ? 'История' : 'History'],
                  ] as [ServerTab, string][]
                ).map(([tabId, label]) => {
                  const active = serverTab === tabId;
                  return (
                    <button
                      key={tabId}
                      type="button"
                      onClick={() => setServerTab(tabId)}
                      className={`px-4 py-2.5 text-xs sm:text-[13px] font-semibold tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                        active
                          ? 'bg-[#25282c] text-white border-[#e6e1d8]'
                          : 'text-zinc-400 hover:text-zinc-200 border-transparent hover:bg-white/5'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Search & Multi-Filter Strip */}
              <div className="p-2.5 bg-[#111317]/95 border-b border-white/10 flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[180px]">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={lang === 'ru' ? 'Поиск серверов...' : 'Search servers...'}
                    className="w-full pl-8 pr-3 py-1.5 bg-[#0b0d10] border border-zinc-700/80 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-[#cd412b]"
                  />
                </div>

                <select
                  value={regionFilter}
                  onChange={(e) => setRegionFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-[#0b0d10] border border-zinc-700/80 text-xs text-zinc-200 focus:outline-none"
                >
                  <option value="all">{lang === 'ru' ? 'Все регионы' : 'All Regions'}</option>
                  {distinctRegions.map((reg) => (
                    <option key={reg} value={reg}>
                      {reg}
                    </option>
                  ))}
                </select>

                <select
                  value={maxPingFilter}
                  onChange={(e) => setMaxPingFilter(Number(e.target.value))}
                  className="px-2.5 py-1.5 bg-[#0b0d10] border border-zinc-700/80 text-xs text-zinc-200 focus:outline-none"
                >
                  <option value={0}>{lang === 'ru' ? 'Любой пинг' : 'Any Ping'}</option>
                  <option value={50}>&lt; 50 ms</option>
                  <option value={100}>&lt; 100 ms</option>
                  <option value={150}>&lt; 150 ms</option>
                </select>

                <select
                  value={mapFilter}
                  onChange={(e) => setMapFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-[#0b0d10] border border-zinc-700/80 text-xs text-zinc-200 focus:outline-none"
                >
                  <option value="all">{lang === 'ru' ? 'Любая карта' : 'Any Map'}</option>
                  {distinctMaps.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>

                <select
                  value={playerFilter}
                  onChange={(e) => setPlayerFilter(e.target.value as 'all' | 'populated' | 'has_slots')}
                  className="px-2.5 py-1.5 bg-[#0b0d10] border border-zinc-700/80 text-xs text-zinc-200 focus:outline-none"
                >
                  <option value="all">{lang === 'ru' ? 'Все игроки' : 'All Players'}</option>
                  <option value="populated">{lang === 'ru' ? 'Есть игроки' : 'Populated'}</option>
                  <option value="has_slots">{lang === 'ru' ? 'Есть места' : 'Has Slots'}</option>
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'online' | 'ping')}
                  className="px-2.5 py-1.5 bg-[#0b0d10] border border-zinc-700/80 text-xs text-zinc-200 focus:outline-none"
                >
                  <option value="online">{lang === 'ru' ? 'По онлайну' : 'Sort: Players'}</option>
                  <option value="ping">{lang === 'ru' ? 'По пингу' : 'Sort: Ping'}</option>
                </select>
              </div>

              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
                {/* Left Server List */}
                <div className="lg:col-span-8 flex flex-col min-h-0 border-r border-white/10">
                  <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
                    {loadingServers ? (
                      <div className="py-12 text-center text-xs text-zinc-400 font-mono-num">
                        {lang === 'ru' ? 'Поиск серверов CASE SURVIVAL...' : 'Querying CASE SURVIVAL servers...'}
                      </div>
                    ) : serverFetchError ? (
                      <div className="py-12 text-center text-xs text-rose-400">{serverFetchError}</div>
                    ) : filteredServers.length === 0 ? (
                      <div className="py-12 text-center text-xs text-zinc-500">
                        {serverTab === 'favorites'
                          ? lang === 'ru'
                            ? 'Нет серверов в избранном. Нажмите звёздочку рядом с сервером.'
                            : 'No favorite servers yet.'
                          : serverTab === 'history'
                            ? lang === 'ru'
                              ? 'История подключений пуста.'
                              : 'Connection history is empty.'
                            : lang === 'ru'
                              ? 'Нет серверов по выбранным фильтрам.'
                              : 'No servers match current filters.'}
                      </div>
                    ) : (
                      filteredServers.map((srv) => {
                        const active = selectedServer?.id === srv.id;
                        const isOnline = srv.status === 'online';
                        return (
                          <div
                            key={srv.id}
                            onClick={() => onSelectServerId(srv.id)}
                            onDoubleClick={() => onConnect(srv)}
                            className={`px-3 py-2 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                              active ? 'bg-[#383428]/75' : 'hover:bg-white/[0.04]'
                            } ${!isOnline ? 'opacity-70' : ''}`}
                          >
                            <div className="flex items-center gap-3 min-w-0 flex-1">
                              <div className="w-16 h-10 shrink-0 bg-[#1a2026] border border-white/10 overflow-hidden relative flex items-center justify-center">
                                <svg viewBox="0 0 80 48" className="w-full h-full">
                                  <defs>
                                    <linearGradient id={`bg_${srv.id}`} x1="0" y1="0" x2="1" y2="1">
                                      <stop
                                        offset="0%"
                                        stopColor={
                                          srv.category === 'official'
                                            ? '#2c3d49'
                                            : srv.category === 'modded'
                                              ? '#402924'
                                              : '#29352b'
                                        }
                                      />
                                      <stop offset="100%" stopColor="#121519" />
                                    </linearGradient>
                                  </defs>
                                  <rect width="80" height="48" fill={`url(#bg_${srv.id})`} />
                                  <path
                                    d="M0 36 L18 24 L36 30 L56 18 L80 32 L80 48 L0 48 Z"
                                    fill="#0d1013"
                                    opacity="0.85"
                                  />
                                  <rect x="48" y="16" width="6" height="16" fill="#181c20" />
                                  <circle cx="51" cy="14" r="4" fill="#2b343d" />
                                </svg>
                              </div>

                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[13px] font-semibold text-zinc-100 truncate">
                                    {srv.name}
                                  </span>
                                  {srv.verified && <BadgeCheck className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                                  {!isOnline && (
                                    <span className="text-[10px] font-mono-num uppercase text-rose-400 shrink-0">
                                      OFFLINE
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                                  {srv.mode} · {srv.tags.join(' · ')} · {srv.monumentCount} монум.
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-4 shrink-0">
                              <div className="text-right font-mono-num min-w-[96px] hidden sm:block">
                                <div className="text-xs font-semibold text-zinc-100">
                                  {isOnline ? `${srv.onlinePlayers} / ${srv.maxPlayers}` : `0 / ${srv.maxPlayers}`}
                                </div>
                                <div className="text-[10px] text-zinc-400 truncate">
                                  {srv.mapName} ({srv.mapSize}m)
                                </div>
                              </div>

                              <div className="text-right font-mono-num min-w-[78px]">
                                <div className="flex items-center justify-end gap-1.5 text-xs text-zinc-200">
                                  <PingBars pingMs={srv.livePingMs} online={isOnline} />
                                  <span>{isOnline ? `${srv.livePingMs}ms` : '---'}</span>
                                </div>
                                <div className="text-[10px] text-zinc-400 truncate">
                                  {srv.wipeSchedule} · {formatWipeDate(srv.lastWipeAt)}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleServerFavorite(srv.id);
                                }}
                                title={lang === 'ru' ? 'В избранное' : 'Favorite'}
                                className={`p-1.5 cursor-pointer transition-colors ${
                                  srv.favorite ? 'text-amber-400' : 'text-zinc-500 hover:text-zinc-200'
                                }`}
                              >
                                <Star className={`w-4 h-4 ${srv.favorite ? 'fill-current' : ''}`} />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="px-3 py-2 border-t border-white/10 bg-[#101215] flex items-center justify-between text-[11px] text-zinc-400 font-mono-num">
                    <span>
                      {lang === 'ru'
                        ? `Найдено серверов: ${filteredServers.length}`
                        : `Servers found: ${filteredServers.length}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => fetchServers()}
                      className="px-2 py-1 bg-[#1b1e24] hover:bg-[#252932] border border-zinc-700/80 text-zinc-200 flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" /> {lang === 'ru' ? 'Обновить' : 'Refresh'}
                    </button>
                  </div>
                </div>

                {/* Right Selected Server Details */}
                <div className="lg:col-span-4 bg-[#111316]/95 p-4 flex flex-col justify-between gap-3 overflow-y-auto">
                  {selectedServer ? (
                    <>
                      <div className="space-y-3">
                        <div className="w-full h-32 bg-[#1a2129] border border-white/10 relative overflow-hidden">
                          <svg viewBox="0 0 360 140" className="w-full h-full">
                            <defs>
                              <linearGradient id="detailSky" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#263847" />
                                <stop offset="100%" stopColor="#12161c" />
                              </linearGradient>
                            </defs>
                            <rect width="360" height="140" fill="url(#detailSky)" />
                            <path d="M0 108 L70 84 L150 96 L245 72 L360 98 L360 140 L0 140 Z" fill="#101316" />
                            <rect x="200" y="54" width="38" height="44" fill="#171c22" />
                            <circle cx="219" cy="40" r="18" fill="#2c3944" />
                            <line x1="252" y1="30" x2="252" y2="95" stroke="#303842" strokeWidth="3" />
                          </svg>
                          <div className="absolute bottom-2 left-2.5 flex items-center gap-2 text-[11px] font-mono-num">
                            <span
                              className={`px-2 py-0.5 font-bold uppercase ${
                                selectedServer.status === 'online'
                                  ? 'bg-emerald-700/90 text-white'
                                  : 'bg-rose-800/90 text-rose-100'
                              }`}
                            >
                              {selectedServer.status === 'online'
                                ? lang === 'ru'
                                  ? 'ОНЛАЙН'
                                  : 'ONLINE'
                                : lang === 'ru'
                                  ? 'ОФЛАЙН'
                                  : 'OFFLINE'}
                            </span>
                            <span className="px-2 py-0.5 bg-black/75 text-zinc-200 border border-white/10">
                              {selectedServer.mode} · {selectedServer.gatherScale}x
                            </span>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center gap-1.5">
                            <h2 className="font-display text-lg font-bold text-white truncate">
                              {selectedServer.name}
                            </h2>
                            {selectedServer.verified && <BadgeCheck className="w-4 h-4 text-sky-400 shrink-0" />}
                          </div>
                          <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{selectedServer.description}</p>
                        </div>

                        <div className="space-y-1.5 pt-2 border-t border-white/10 text-xs font-mono-num">
                          <div className="flex items-center justify-between">
                            <span className="text-zinc-400 flex items-center gap-1.5">
                              <Users className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Игроки:' : 'Players:'}
                            </span>
                            <span className="text-zinc-100 font-semibold">
                              {selectedServer.onlinePlayers} / {selectedServer.maxPlayers}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-zinc-400 flex items-center gap-1.5">
                              <Wifi className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Пинг:' : 'Ping:'}
                            </span>
                            <span className="text-zinc-100 flex items-center gap-1.5">
                              <PingBars
                                pingMs={selectedServer.livePingMs}
                                online={selectedServer.status === 'online'}
                              />
                              {selectedServer.status === 'online' ? `${selectedServer.livePingMs}ms` : 'Офлайн'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-zinc-400 flex items-center gap-1.5">
                              <MapIcon className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Карта:' : 'Map:'}
                            </span>
                            <span className="text-zinc-100">
                              {selectedServer.mapName} ({selectedServer.mapSize}m)
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-zinc-400 flex items-center gap-1.5">
                              <Compass className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Монументы:' : 'Monuments:'}
                            </span>
                            <span className="text-zinc-100">{selectedServer.monumentCount}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-zinc-400 flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Режим / Вайп:' : 'Mode / Wipe:'}
                            </span>
                            <span className="text-zinc-100">
                              {selectedServer.mode} · {selectedServer.wipeSchedule}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-zinc-400 flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Последний вайп:' : 'Last wipe:'}
                            </span>
                            <span className="text-zinc-100">{formatWipeDate(selectedServer.lastWipeAt)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-zinc-400 flex items-center gap-1.5">
                              <Globe className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Регион:' : 'Region:'}
                            </span>
                            <span className="text-zinc-100">{selectedServer.region}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-zinc-400 flex items-center gap-1.5">
                              <HardDrive className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Статус:' : 'Status:'}
                            </span>
                            <span
                              className={
                                selectedServer.status === 'online'
                                  ? 'text-emerald-400 font-semibold'
                                  : 'text-rose-400 font-semibold'
                              }
                            >
                              {selectedServer.status === 'online'
                                ? lang === 'ru'
                                  ? 'Онлайн'
                                  : 'Online'
                                : lang === 'ru'
                                  ? 'Офлайн'
                                  : 'Offline'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-white/10">
                        <button
                          type="button"
                          onClick={() => toggleServerFavorite(selectedServer.id)}
                          className="w-full py-2 bg-[#23262b] hover:bg-[#2c3037] border border-white/10 text-xs font-display font-bold tracking-wider uppercase text-zinc-100 flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              selectedServer.favorite ? 'text-amber-400 fill-current' : 'text-zinc-300'
                            }`}
                          />
                          {selectedServer.favorite
                            ? lang === 'ru'
                              ? 'В ИЗБРАННОМ'
                              : 'FAVORITED'
                            : lang === 'ru'
                              ? 'В ИЗБРАННОЕ'
                              : 'ADD TO FAVORITES'}
                        </button>

                        <button
                          type="button"
                          onClick={() => onConnect(selectedServer)}
                          className={`w-full py-3 font-display font-bold text-sm tracking-wider uppercase text-white flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                            selectedServer.status === 'online'
                              ? 'bg-[#cd412b] hover:bg-[#de4b34]'
                              : 'bg-zinc-700 hover:bg-zinc-600'
                          }`}
                        >
                          <Play className="w-4 h-4 fill-current" />
                          {lang === 'ru' ? 'ПОДКЛЮЧИТЬСЯ' : 'CONNECT'}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="flex-1 flex items-center justify-center text-xs text-zinc-500">
                      {lang === 'ru' ? 'Выберите сервер из списка слева' : 'Select a server from the list'}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* NEWS */}
          {view === 'news' && (
            <div className="flex-1 flex items-center justify-center">
              <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto bg-[#14171b]/95 border border-white/15 p-6 shadow-2xl space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h2 className="font-display text-xl font-bold text-zinc-100 uppercase">{dict.news.heading}</h2>
                  <button
                    type="button"
                    onClick={() => setView('servers')}
                    className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-3">
                  {dict.news.items.map((n, i) => (
                    <div key={i} className="bg-zinc-950/85 border border-zinc-800 p-4 space-y-1.5">
                      <div className="text-[10px] font-mono-num font-bold text-[#cd412b] tracking-widest">
                        {n.tag}
                      </div>
                      <div className="text-sm font-bold text-zinc-100">{n.title}</div>
                      <p className="text-xs text-zinc-400 leading-relaxed">{n.body}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* INVENTORY -> SKINS & GEAR COLLECTION (NO CHARACTER MODEL SELECTION) */}
          {view === 'inventory' && (
            <div className="flex-1 min-h-0 flex flex-col bg-[#141619]/92 border border-white/10 p-6 shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-zinc-100 uppercase">
                    {lang === 'ru' ? 'КОЛЛЕКЦИЯ СКИНОВ И СНАРЯЖЕНИЯ' : 'OWNED SKINS & GEAR'}
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {lang === 'ru'
                      ? 'Выберите активные раскраски оружия, брони и построек. Внешность выжившего генерируется сервером случайно на каждый вайп.'
                      : 'Equip owned weapon, armor, and structure finishes. Survivor appearance is assigned randomly per wipe.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setView('servers')}
                  className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pr-1">
                {ownedSkins.length === 0 ? (
                  <div className="col-span-full py-12 text-center text-xs text-zinc-500">
                    {lang === 'ru'
                      ? 'У вас пока нет скинов. Загляните в Магазин скинов или Мастерскую.'
                      : 'No skins in your collection yet. Check the Item Store or Workshop.'}
                  </div>
                ) : (
                  ownedSkins.map((sk) => {
                    const equipped = equippedSkins[sk.targetItemId] === sk.id;
                    return (
                      <div
                        key={sk.id}
                        className={`p-3.5 border flex items-center justify-between gap-3 ${
                          equipped ? 'border-[#cd412b] bg-[#2a1a16]/70' : 'border-white/10 bg-[#0e1014]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="w-10 h-10 border border-white/15 shrink-0"
                            style={{
                              background: `linear-gradient(135deg, ${sk.finish.baseColor}, ${sk.finish.secondaryColor}, ${sk.finish.accentColor})`,
                            }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-zinc-100 truncate">{sk.title}</div>
                            <div className="text-[11px] text-zinc-400 truncate">
                              {getSkinTargetLabel(sk.targetItemId)}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onEquipSkin(sk.targetItemId, equipped ? null : sk.id)}
                          className={`px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider shrink-0 cursor-pointer ${
                            equipped
                              ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-100'
                              : 'bg-[#cd412b] hover:bg-[#e14d35] text-white'
                          }`}
                        >
                          {equipped ? (lang === 'ru' ? 'Снять' : 'Unequip') : lang === 'ru' ? 'Надеть' : 'Equip'}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* ITEM STORE -> WORKSHOP SKINS CATALOG */}
          {view === 'store' && (
            <div className="flex-1 min-h-0 flex flex-col bg-[#141619]/92 border border-white/10 p-6 shadow-2xl overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-4">
                <div className="flex items-center gap-2.5">
                  <ShoppingBag className="w-5 h-5 text-[#cd412b]" />
                  <div>
                    <h2 className="font-display text-xl font-bold text-zinc-100 uppercase">
                      {lang === 'ru' ? 'МАГАЗИН СКИНОВ' : 'ITEM STORE'}
                    </h2>
                    <p className="text-xs text-zinc-400">
                      {lang === 'ru'
                        ? 'Оформления сообщества и официальные наборы CASE SURVIVAL для оружия и базы.'
                        : 'Community and curated CASE SURVIVAL finishes ready to add and equip.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setView('servers')}
                  className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pr-1">
                {workshopSkins
                  .filter((sk) => sk.published)
                  .map((sk) => {
                    const owned = sk.isOwned || sk.authorToken === 'system' || sk.authorToken === playerToken;
                    const equipped = equippedSkins[sk.targetItemId] === sk.id;
                    return (
                      <div
                        key={sk.id}
                        className="p-4 border border-white/10 bg-[#0e1014] flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className="w-12 h-12 border border-white/15 shrink-0"
                            style={{
                              background: `linear-gradient(135deg, ${sk.finish.baseColor}, ${sk.finish.secondaryColor}, ${sk.finish.accentColor})`,
                            }}
                          />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-zinc-100 truncate">{sk.title}</div>
                            <div className="text-[11px] text-zinc-400 truncate">
                              {getSkinTargetLabel(sk.targetItemId)} · {sk.authorName}
                            </div>
                          </div>
                        </div>
                        <p className="text-xs text-zinc-400 line-clamp-2">{sk.description}</p>
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                          <span className="text-[11px] font-mono-num text-emerald-400 font-semibold">
                            {owned ? (lang === 'ru' ? 'В коллекции' : 'Owned') : lang === 'ru' ? 'Бесплатно' : 'Free'}
                          </span>
                          {owned ? (
                            <button
                              type="button"
                              onClick={() => onEquipSkin(sk.targetItemId, equipped ? null : sk.id)}
                              className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider cursor-pointer flex items-center gap-1 ${
                                equipped
                                  ? 'bg-zinc-700 text-zinc-100'
                                  : 'bg-[#4d7c2b] hover:bg-[#5f9636] text-white'
                              }`}
                            >
                              {equipped && <Check className="w-3.5 h-3.5" />}
                              {equipped ? (lang === 'ru' ? 'Надето' : 'Equipped') : lang === 'ru' ? 'Надеть' : 'Equip'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onWorkshopCollect(sk.id)}
                              className="px-3 py-1.5 bg-[#cd412b] hover:bg-[#df4d36] text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
                            >
                              {lang === 'ru' ? 'Забрать' : 'Claim'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* EMBEDDED RUST SETTINGS */}
          {view === 'settings' && (
            <SettingsModal
              lang={lang}
              embedded
              initial={settingsBundle}
              isSoftwareGl={isSoftwareGl}
              maxTextureSize={maxTextureSize}
              onApplyAll={onApplyAllSettings}
              onClose={() => setView('servers')}
            />
          )}

          {/* QUIT / RESET SESSION */}
          {view === 'quit' && (
            <div className="flex-1 flex items-center justify-center">
              <div className="w-full max-w-md bg-[#14171b]/95 border border-white/15 p-6 shadow-2xl space-y-4">
                <div className="flex items-center justify-between border-b border-white/10 pb-3">
                  <h2 className="font-display text-xl font-bold text-zinc-100">{dict.pause.quitConfirmTitle}</h2>
                  <button
                    type="button"
                    onClick={() => setView('servers')}
                    className="p-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed">{dict.pause.quitConfirmBody}</p>
                {sessionCleared && (
                  <div className="p-2.5 bg-emerald-950/70 border border-emerald-700 text-xs text-emerald-200">
                    {dict.pause.sessionCleared}
                  </div>
                )}
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onResetSessionToken();
                      setSessionCleared(true);
                    }}
                    className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-amber-300 cursor-pointer"
                  >
                    {dict.pause.resetSession}
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('servers')}
                    className="w-full py-2.5 bg-[#cd412b] hover:bg-[#e04b33] text-xs font-display font-bold tracking-wider uppercase text-white cursor-pointer"
                  >
                    {dict.pause.stayBtn}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* PROFILE / ANNOUNCEMENTS / GUIDE */}
          {view === 'profile' && (
            <div className="flex-1 flex items-center justify-center">
              <div className="w-full max-w-md bg-[#14171b]/95 border border-white/15 p-6 shadow-2xl space-y-3">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <h2 className="font-display text-lg font-bold text-zinc-100">
                    {lang === 'ru' ? 'ПРОФИЛЬ ВЫЖИВШЕГО' : 'SURVIVOR PROFILE'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setView('servers')}
                    className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-xs space-y-2 text-zinc-300 font-mono-num">
                  <div>
                    Callsign: <strong className="text-amber-400">{nickname}</strong>
                  </div>
                  <div>
                    Workshop Creator:{' '}
                    <strong className={canCreateSkins ? 'text-emerald-400' : 'text-zinc-400'}>
                      {canCreateSkins ? 'ENABLED' : 'STANDARD USER'}
                    </strong>
                  </div>
                  <div>
                    Token: <strong className="text-emerald-400">{playerToken.slice(0, 12)}...</strong>
                  </div>
                  <p className="text-[11px] font-sans text-zinc-400 pt-1">
                    {lang === 'ru'
                      ? 'Игровая внешность генерируется сервером случайно при первом входе на сервер и сохраняется до следующего вайпа.'
                      : 'Survivor face and build are randomly generated by the server per wipe.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {view === 'announcements' && (
            <div className="flex-1 flex items-center justify-center">
              <div className="w-full max-w-md bg-[#14171b]/95 border border-white/15 p-6 shadow-2xl space-y-3">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <h2 className="font-display text-lg font-bold text-zinc-100">
                    {lang === 'ru' ? 'ОБЪЯВЛЕНИЯ КЛАСТЕРА' : 'CLUSTER ANNOUNCEMENTS'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setView('servers')}
                    className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-xs text-zinc-300 space-y-2.5 leading-relaxed">
                  <p>
                    • <strong className="text-amber-300">Независимые миры:</strong> Каждый сервер работает с
                    собственной картой, постройками, лутом и случайной внешностью выжившего на вайп.
                  </p>
                  <p>
                    • <strong className="text-amber-300">Мастерская скинов:</strong> Открывайте вкладку Мастерская,
                    оценивайте скины сообщества и применяйте их в игре.
                  </p>
                </div>
              </div>
            </div>
          )}

          {view === 'guide' && (
            <div className="flex-1 flex items-center justify-center">
              <div className="w-full max-w-lg bg-[#14171b]/95 border border-white/15 p-6 shadow-2xl space-y-3">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <h2 className="font-display text-lg font-bold text-zinc-100">
                    {lang === 'ru' ? 'УПРАВЛЕНИЕ И МОНУМЕНТЫ' : 'CONTROLS & MONUMENT GUIDE'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setView('servers')}
                    className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-zinc-300 bg-zinc-950 p-3 border border-zinc-800">
                  <div>
                    <strong>WASD + {formatKeyCode(controls.sprint)}</strong> — бег
                  </div>
                  <div>
                    <strong>{formatKeyCode(controls.freelook)}</strong> — FreeLook 360°
                  </div>
                  <div>
                    <strong>V / F5</strong> — 1-е / 3-е лицо
                  </div>
                  <div>
                    <strong>
                      {formatKeyCode(controls.interact)} / {formatKeyCode(controls.reload)}
                    </strong>{' '}
                    — действие / перезарядка
                  </div>
                  <div>
                    <strong>
                      {formatKeyCode(controls.inventory)} / {formatKeyCode(controls.craft)} /{' '}
                      {formatKeyCode(controls.map)}
                    </strong>{' '}
                    — инвентарь / стройка / карта
                  </div>
                  <div>
                    <strong>F1</strong> — консоль разработчика
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT VERTICAL ICON RAIL */}
        <div className="flex flex-col items-center justify-between h-full shrink-0">
          <div className="flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={() => setView((v) => (v === 'profile' ? 'servers' : 'profile'))}
              title={lang === 'ru' ? 'Профиль выжившего' : 'Survivor Profile'}
              className={`w-10 h-10 flex items-center justify-center border transition-colors cursor-pointer ${
                view === 'profile'
                  ? 'bg-[#b83a14] border-[#cd412b] text-white'
                  : 'bg-[#171a1e]/90 border-white/10 text-zinc-300 hover:text-white hover:border-white/30'
              }`}
            >
              <User className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setView((v) => (v === 'announcements' ? 'servers' : 'announcements'))}
              title={lang === 'ru' ? 'Объявления' : 'Announcements'}
              className={`w-10 h-10 flex items-center justify-center border transition-colors cursor-pointer ${
                view === 'announcements'
                  ? 'bg-[#b83a14] border-[#cd412b] text-white'
                  : 'bg-[#171a1e]/90 border-white/10 text-zinc-300 hover:text-white hover:border-white/30'
              }`}
            >
              <Bell className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onChangeLang(lang === 'ru' ? 'en' : 'ru')}
              title={lang === 'ru' ? 'Сменить язык (RU / EN)' : 'Switch Language (RU / EN)'}
              className="w-10 h-10 flex flex-col items-center justify-center bg-[#171a1e]/90 border border-white/10 text-zinc-200 hover:text-white hover:border-[#cd412b] transition-colors cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5 text-[#cd412b]" />
              <span className="text-[9px] font-mono-num font-bold leading-none mt-0.5 uppercase">{lang}</span>
            </button>
          </div>

          <div className="flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={() => setView((v) => (v === 'guide' ? 'servers' : 'guide'))}
              title={lang === 'ru' ? 'Управление' : 'Controls'}
              className={`w-10 h-10 flex items-center justify-center border transition-colors cursor-pointer ${
                view === 'guide'
                  ? 'bg-[#b83a14] border-[#cd412b] text-white'
                  : 'bg-[#171a1e]/90 border-white/10 text-zinc-300 hover:text-white hover:border-white/30'
              }`}
            >
              <BookOpen className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onOpenConsole}
              title="F1 Developer Console"
              className="w-10 h-10 flex items-center justify-center bg-[#171a1e]/90 border border-white/10 text-zinc-300 hover:text-amber-300 hover:border-amber-500/60 transition-colors cursor-pointer"
            >
              <Terminal className="w-4 h-4" />
            </button>

            <a
              href="/api/project.zip"
              title={lang === 'ru' ? 'Скачать архив проекта (.zip)' : 'Download Project Archive (.zip)'}
              className="w-10 h-10 flex items-center justify-center bg-[#171a1e]/90 border border-white/10 text-zinc-400 hover:text-white hover:border-white/30 transition-colors"
            >
              <Download className="w-4 h-4" />
            </a>
          </div>
        </div>
      </div>

      {/* Workshop 3D Modal */}
      <WorkshopModal
        open={workshopOpen}
        onClose={() => setWorkshopOpen(false)}
        playerToken={playerToken}
        playerName={nickname}
        characterId={assignedChar}
        skins={workshopSkins}
        canCreateSkins={canCreateSkins}
        equippedSkins={equippedSkins}
        onVote={onWorkshopVote}
        onToggleFavorite={onWorkshopFavorite}
        onCollect={onWorkshopCollect}
        onEquipSkin={onEquipSkin}
        onSaveSkin={onWorkshopSave}
        onDeleteSkin={onWorkshopDelete}
      />
    </div>
  );
};
