import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Heart,
  Utensils,
  Radiation,
  Send,
  Clock,
  Fuel,
  Gauge,
  ChevronDown,
  CupSoda,
} from 'lucide-react';
import { ITEMS, VEHICLE_CONFIG } from './shared/items.ts';
import {
  DEFAULT_CHARACTER_ID,
  isCharacterModelId,
  type BaseLogEntry,
  type BuildingTier,
  type CharacterModelId,
  type ChatMessage,
  type ClanInfo,
  type ClientMessage,
  type ContainerState,
  type LeaderboardEntry,
  type ProcessingStationState,
  type SelfPlayerState,
  type ServerInfo,
  type ServerMessage,
  type StructureState,
  type StructureType,
  type TraderOffer,
  type VehicleState,
  type WeatherState,
  type WorldEventInfo,
} from './shared/types.ts';
import {
  DEFAULT_WORKSHOP_SKINS,
  getSkinCategoryForTarget,
  type SkinFinishConfig,
  type WorkshopSkinDef,
} from './shared/skins.ts';
import { getMapGridCoord } from './shared/world.ts';
import {
  GameClient,
  type BuildGhostStatus,
  type InteractionPrompt,
  type RadialMenuState,
  type RenderStats,
} from './game/GameClient.ts';
import { soundEngine } from './game/audio.ts';
import {
  DEFAULT_CONTROLS_SETTINGS,
  formatKeyCode,
  GRAPHICS_PRESETS,
  loadControlsSettings,
  loadCrosshairSettings,
  loadGraphicsSettings,
  loadInterfaceSettings,
  loadSensitivitySettings,
  saveControlsSettings,
  saveCrosshairSettings,
  saveGraphicsSettings,
  saveInterfaceSettings,
  saveSensitivitySettings,
  type AudioSettings,
  type ControlAction,
  type ControlsSettings,
  type CrosshairSettings,
  type GraphicsPreset,
  type GraphicsSettings,
  type InterfaceSettings,
  type SensitivitySettings,
} from './game/settings.ts';
import {
  loadAppLang,
  saveAppLang,
  type AppLang,
} from './shared/i18n.ts';
import { ItemIcon } from './components/ItemIcon.tsx';
import { InventoryModal, type InventorySlotKind } from './components/InventoryModal.tsx';
import { ProcessingModal } from './components/ProcessingModal.tsx';
import { WorldMapModal } from './components/WorldMapModal.tsx';
import { SocialModal } from './components/SocialModal.tsx';
import { BuildSelectorModal, TraderModal, UpgradeLockModal } from './components/BuildAndTradeModals.tsx';
import { SettingsModal, type AllSettingsBundle } from './components/SettingsModal.tsx';
import { CrosshairGraphic } from './components/CrosshairOverlay.tsx';
import { CompassOverlay } from './components/CompassOverlay.tsx';
import { BuildingRadialMenu } from './components/BuildingRadialMenu.tsx';
import { MainMenu } from './components/MainMenu.tsx';
import { ServerLoadingScreen } from './components/ServerLoadingScreen.tsx';
import { F1ConsoleModal, type ConsoleLogLine } from './components/F1ConsoleModal.tsx';
import { WorkshopModal } from './components/WorkshopModal.tsx';
import { DeathScreen } from './components/DeathScreen.tsx';

type AppPhase = 'menu' | 'loading' | 'playing';

type ActiveModal =
  | 'none'
  | 'inventory'
  | 'build'
  | 'map'
  | 'social'
  | 'trader'
  | 'upgrade'
  | 'settings'
  | 'station'
  | 'workshop';

interface ToastItem {
  id: string;
  text: string;
  tone: 'info' | 'warn' | 'danger' | 'success';
}

function nowHhMmSs(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function generateClientToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function ensureStoredToken(): string {
  const existing = localStorage.getItem('ironfall_token');
  if (existing && existing.length >= 16 && existing.length <= 128) return existing;
  const fresh = generateClientToken();
  localStorage.setItem('ironfall_token', fresh);
  return fresh;
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const clientRef = useRef<GameClient | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const manualDisconnectRef = useRef(false);
  const pingSentAtRef = useRef<number>(0);

  const [playerToken, setPlayerToken] = useState<string>(() => ensureStoredToken());
  const tokenRef = useRef<string>(playerToken);
  tokenRef.current = playerToken;

  const nickRef = useRef<string>(localStorage.getItem('ironfall_name') || 'Выживший');

  const [phase, setPhase] = useState<AppPhase>('menu');
  const phaseRef = useRef<AppPhase>('menu');
  phaseRef.current = phase;
  const joined = phase === 'playing';

  const [selectedServerId, setSelectedServerId] = useState<string>(
    () => localStorage.getItem('ironfall_server_id') || 'official-eu-main',
  );
  const selectedServerIdRef = useRef<string>(selectedServerId);
  selectedServerIdRef.current = selectedServerId;

  const [activeServerInfo, setActiveServerInfo] = useState<ServerInfo | null>(null);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const loadingErrorRef = useRef<string | null>(null);
  loadingErrorRef.current = loadingError;

  const [lang, setLang] = useState<AppLang>(() => loadAppLang());
  const [loadingProgress, setLoadingProgress] = useState<{ stage: number; loaded: number; total: number }>({
    stage: 1,
    loaded: 0,
    total: 1,
  });

  const [nickname, setNickname] = useState(nickRef.current);
  const [assignedChar, setAssignedChar] = useState<CharacterModelId>(DEFAULT_CHARACTER_ID);
  const [connected, setConnected] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [self, setSelf] = useState<SelfPlayerState | null>(null);
  const [weather, setWeather] = useState<WeatherState>({
    type: 'clear',
    intensity: 0,
    windStrength: 0.25,
    windAngle: 0.6,
    fogDensity: 1,
  });
  const [events, setEvents] = useState<WorldEventInfo[]>([]);
  const [vehicles, setVehicles] = useState<VehicleState[]>([]);
  const [prompt, setPrompt] = useState<InteractionPrompt | null>(null);
  const [hitmarker, setHitmarker] = useState<'none' | 'normal' | 'head'>('none');
  const [radialMenu, setRadialMenu] = useState<RadialMenuState>({ open: false, dx: 0, dy: 0 });
  const [buildGhostStatus, setBuildGhostStatus] = useState<BuildGhostStatus | null>(null);
  const [hudNowMs, setHudNowMs] = useState<number>(() => Date.now());

  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [openContainer, setOpenContainer] = useState<ContainerState | null>(null);
  const [activeStation, setActiveStation] = useState<ProcessingStationState | null>(null);
  const [traderOffers, setTraderOffers] = useState<TraderOffer[]>([]);
  const [upgradeTarget, setUpgradeTarget] = useState<StructureState | null>(null);
  const [selectedBuildType, setSelectedBuildType] = useState<StructureType>('foundation');

  // Workshop skins + creator permissions
  const [workshopSkins, setWorkshopSkins] = useState<WorkshopSkinDef[]>(DEFAULT_WORKSHOP_SKINS);
  const [canCreateSkins, setCanCreateSkins] = useState<boolean>(false);
  const [menuEquippedSkins, setMenuEquippedSkins] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem('ironfall_equipped_skins');
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const pendingMenuEquipsRef = useRef<Record<string, string | null>>({});

  // Chat state + smart non-intrusive scrolling
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState('');
  const [chatChannel, setChatChannel] = useState<'global' | 'team'>('global');
  const [chatHasUnreadBelow, setChatHasUnreadBelow] = useState(false);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const isChatNearBottomRef = useRef(true);

  // F1 Console state
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [isAdminSession, setIsAdminSession] = useState(false);
  const [consoleLines, setConsoleLines] = useState<ConsoleLogLine[]>([
    {
      id: 'boot_0',
      ts: nowHhMmSs(),
      text: 'CASE SURVIVAL Console ready. Type "help" for client & admin commands.',
      tone: 'info',
    },
  ]);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() => soundEngine.getSettings());
  const [graphicsSettings, setGraphicsSettings] = useState<GraphicsSettings>(() => loadGraphicsSettings());
  const [controlsSettings, setControlsSettings] = useState<ControlsSettings>(() => loadControlsSettings());
  const [sensitivitySettings, setSensitivitySettings] = useState<SensitivitySettings>(() => loadSensitivitySettings());
  const [crosshairSettings, setCrosshairSettings] = useState<CrosshairSettings>(() => loadCrosshairSettings());
  const [interfaceSettings, setInterfaceSettings] = useState<InterfaceSettings>(() => loadInterfaceSettings());
  const [renderStats, setRenderStats] = useState<RenderStats | null>(null);
  const [weakspotBonusText, setWeakspotBonusText] = useState<string | null>(null);
  const [socialState, setSocialState] = useState<{
    players: { id: string; name: string; clanTag: string | null; online: boolean }[];
    clan: ClanInfo | null;
    invites: { clanId: string; clanName: string; clanTag: string }[];
    leaderboard: LeaderboardEntry[];
    baseLogs: BaseLogEntry[];
  }>({ players: [], clan: null, invites: [], leaderboard: [], baseLogs: [] });

  const appendConsoleLines = (items: { text: string; tone?: ConsoleLogLine['tone'] }[]) => {
    const ts = nowHhMmSs();
    setConsoleLines((prev) => [
      ...prev.slice(-180),
      ...items.map((it, idx) => ({
        id: `${Date.now()}_${Math.random()}_${idx}`,
        ts,
        text: it.text,
        tone: it.tone || 'info',
      })),
    ]);
  };

  const sendWs = (msg: ClientMessage) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  };

  const pushToast = (text: string, tone: 'info' | 'warn' | 'danger' | 'success') => {
    const id = `${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  };

  // Menu music toggle (plays cleanly in menu only, fades out on server connect/play)
  useEffect(() => {
    soundEngine.setMenuMusic(phase === 'menu');
  }, [phase]);

  // Unlock browser AudioContext smoothly on first interaction in menu
  useEffect(() => {
    if (phase !== 'menu') return;
    const unlock = () => {
      soundEngine.unlockMenuMusicIfNeeded();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [phase]);

  // Fetch Workshop skins & creator flag
  const refreshWorkshop = useCallback(async (tok: string = tokenRef.current) => {
    try {
      const res = await fetch(`/api/workshop?token=${encodeURIComponent(tok)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.skins)) {
        setWorkshopSkins(data.skins);
        clientRef.current?.setWorkshopSkins(data.skins);
      }
      if (typeof data.canCreateSkins === 'boolean') {
        setCanCreateSkins(data.canCreateSkins);
      }
    } catch {
      // keep existing skins
    }
  }, []);

  useEffect(() => {
    refreshWorkshop(playerToken);
  }, [playerToken, refreshWorkshop]);

  // Smart Chat Auto-Scroll: scroll only if already near bottom
  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    if (isChatNearBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setChatHasUnreadBelow(false);
    } else {
      setChatHasUnreadBelow(true);
    }
  }, [chatMessages]);

  const handleWorkshopVote = async (skinId: string, vote: 1 | -1 | 0) => {
    const res = await fetch(`/api/workshop/${encodeURIComponent(skinId)}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tokenRef.current, vote }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.skins)) {
        setWorkshopSkins(data.skins);
        clientRef.current?.setWorkshopSkins(data.skins);
      }
    }
    if (joined) sendWs({ type: 'workshop_list' });
  };

  const handleWorkshopFavorite = async (skinId: string) => {
    const target = workshopSkins.find((s) => s.id === skinId);
    const nextFav = !target?.isFavorited;
    const res = await fetch(`/api/workshop/${encodeURIComponent(skinId)}/favorite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tokenRef.current, favorite: nextFav }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.skins)) {
        setWorkshopSkins(data.skins);
        clientRef.current?.setWorkshopSkins(data.skins);
      }
    }
    if (joined) sendWs({ type: 'workshop_list' });
  };

  const handleWorkshopCollect = async (skinId: string) => {
    const res = await fetch(`/api/workshop/${encodeURIComponent(skinId)}/collect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: tokenRef.current, collect: true }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.skins)) {
        setWorkshopSkins(data.skins);
        clientRef.current?.setWorkshopSkins(data.skins);
      }
      pushToast('Скин добавлен в ваш инвентарь!', 'success');
    }
    if (joined) sendWs({ type: 'workshop_list' });
  };

  const handleWorkshopSave = async (payload: {
    id?: string;
    title: string;
    description: string;
    targetItemId: string;
    finish: SkinFinishConfig;
    published: boolean;
  }): Promise<{ ok: boolean; error?: string; skin?: WorkshopSkinDef }> => {
    const category = getSkinCategoryForTarget(payload.targetItemId);
    if (payload.id) {
      const res = await fetch(`/api/workshop/${encodeURIComponent(payload.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: tokenRef.current,
          title: payload.title,
          description: payload.description,
          category,
          targetItemId: payload.targetItemId,
          finish: payload.finish,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error || 'Не удалось обновить скин.' };
      }
      if (data.skin && Boolean(data.skin.published) !== Boolean(payload.published)) {
        const pubRes = await fetch(`/api/workshop/${encodeURIComponent(payload.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: tokenRef.current, published: payload.published }),
        });
        const pubData = await pubRes.json();
        if (pubRes.ok && Array.isArray(pubData.skins)) {
          setWorkshopSkins(pubData.skins);
          clientRef.current?.setWorkshopSkins(pubData.skins);
          if (joined) sendWs({ type: 'workshop_list' });
          return { ok: true, skin: pubData.skin };
        }
      }
      if (Array.isArray(data.skins)) {
        setWorkshopSkins(data.skins);
        clientRef.current?.setWorkshopSkins(data.skins);
      }
      if (joined) sendWs({ type: 'workshop_list' });
      return { ok: true, skin: data.skin };
    }

    const res = await fetch('/api/workshop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: tokenRef.current,
        authorName: nickRef.current,
        title: payload.title,
        description: payload.description,
        category,
        targetItemId: payload.targetItemId,
        finish: payload.finish,
        publish: payload.published,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Ошибка создания скина.' };
    }
    if (Array.isArray(data.skins)) {
      setWorkshopSkins(data.skins);
      clientRef.current?.setWorkshopSkins(data.skins);
    }
    if (joined) sendWs({ type: 'workshop_list' });
    return { ok: true, skin: data.skin };
  };

  const handleWorkshopDelete = async (skinId: string) => {
    const res = await fetch(`/api/workshop/${encodeURIComponent(skinId)}?token=${encodeURIComponent(tokenRef.current)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.skins)) {
        setWorkshopSkins(data.skins);
        clientRef.current?.setWorkshopSkins(data.skins);
      }
    }
    if (joined) sendWs({ type: 'workshop_list' });
  };

  const handleEquipSkin = (targetItemId: string, skinId: string | null) => {
    soundEngine.playInvMove();
    setMenuEquippedSkins((prev) => {
      const next = { ...prev };
      if (skinId) next[targetItemId] = skinId;
      else delete next[targetItemId];
      localStorage.setItem('ironfall_equipped_skins', JSON.stringify(next));
      return next;
    });
    if (joined) {
      sendWs({ type: 'skin_equip', targetId: targetItemId, skinId });
    } else {
      pendingMenuEquipsRef.current[targetItemId] = skinId;
    }
  };

  const createClientCallbacks = () => ({
    onPromptChange: setPrompt,
    onPointerLockChange: setPointerLocked,
    onSendMove: (
      x: number,
      y: number,
      z: number,
      yaw: number,
      pitch: number,
      headYawOffset: number | undefined,
      crouching: boolean,
      swimming: boolean | undefined,
    ) => {
      sendWs({ type: 'move', x, y, z, yaw, pitch, headYawOffset, crouching, swimming });
    },
    onUseItem: (dirX: number, dirY: number, dirZ: number, originX: number, originY: number, originZ: number) => {
      sendWs({ type: 'use_item', dirX, dirY, dirZ, originX, originY, originZ });
    },
    onReload: () => sendWs({ type: 'reload' }),
    onInteract: (p: InteractionPrompt) => {
      if (p.targetKind === 'upgrade' && p.structure) {
        setUpgradeTarget(p.structure);
        setActiveModal('upgrade');
        clientRef.current?.exitPointerLock();
      } else if (p.targetKind === 'vehicle') {
        sendWs({ type: 'vehicle_action', action: 'enter', vehicleId: p.targetId });
      } else if (p.targetKind === 'locked_crate') {
        sendWs({ type: 'unlock_crate', containerId: p.targetId });
      } else {
        sendWs({
          type: 'interact',
          targetKind: p.targetKind === 'upgrade' ? 'structure' : p.targetKind,
          targetId: p.targetId,
          actionArg: p.actionArg,
        });
      }
    },
    onPlaceStructure: (structureType: StructureType, x: number, y: number, z: number, rotY: number) => {
      const equippedSkinId = self?.equippedSkins?.[structureType] ?? null;
      sendWs({ type: 'place_structure', structureType, x, y, z, rotY, skinId: equippedSkinId });
    },
    onBuildGhostStatus: (status: BuildGhostStatus | null) => {
      setBuildGhostStatus(status);
      if (status) setSelectedBuildType(status.type);
    },
    onRadialMenuChange: (st: RadialMenuState) => {
      setRadialMenu(st);
      if (!st.open && clientRef.current) {
        setSelectedBuildType(clientRef.current.getSelectedBuildType());
      }
    },
    onVehicleAction: (
      action: 'enter' | 'exit' | 'refuel' | 'repair',
      vehicleId: string,
      pose?: { x: number; y: number; z: number; rotY: number; speed: number },
    ) => {
      sendWs({ type: 'vehicle_action', action, vehicleId, ...(pose || {}) });
    },
    onVehicleDrive: (vehicleId: string, x: number, y: number, z: number, rotY: number, speed: number) => {
      sendWs({ type: 'vehicle_drive', vehicleId, x, y, z, rotY, speed });
    },
    onUnlockCrate: (containerId: string) => {
      sendWs({ type: 'unlock_crate', containerId });
    },
    onStats: setRenderStats,
    onWeakspotHit: (bonusQty: number) => {
      setWeakspotBonusText(`+${bonusQty} дерева · X-Точка!`);
      window.setTimeout(() => setWeakspotBonusText(null), 950);
    },
  });

  const hasActiveTimers = Boolean(
    (self?.craftingQueue && self.craftingQueue.length > 0) || events.some((ev) => Boolean(ev.hackEndsAt)),
  );
  useEffect(() => {
    if (!hasActiveTimers) return;
    const id = window.setInterval(() => setHudNowMs(Date.now()), 300);
    return () => window.clearInterval(id);
  }, [hasActiveTimers]);

  useEffect(() => {
    if (clientRef.current) {
      const blocking =
        phase !== 'playing' ||
        activeModal !== 'none' ||
        chatOpen ||
        consoleOpen ||
        (self ? !self.alive : false);
      clientRef.current.uiBlocking = blocking;
      if (blocking) clientRef.current.exitPointerLock();
    }
  }, [phase, activeModal, chatOpen, consoleOpen, self?.alive]);

  const abortOrQuitToMenu = (toastMsg?: string) => {
    manualDisconnectRef.current = true;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (clientRef.current) {
      clientRef.current.dispose();
      clientRef.current = null;
    }
    setConnected(false);
    setPointerLocked(false);
    setLoadingError(null);
    setSelf(null);
    setOpenContainer(null);
    setActiveStation(null);
    setUpgradeTarget(null);
    setActiveModal('none');
    setChatOpen(false);
    setIsAdminSession(false);
    setPhase('menu');
    if (toastMsg) pushToast(toastMsg, 'warn');
  };

  const connectWebSocket = (name: string, serverId: string) => {
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${window.location.host}/ws?server=${encodeURIComponent(serverId)}`);
    wsRef.current = ws;

    ws.onopen = () => {
      if (manualDisconnectRef.current) {
        ws.close();
        return;
      }
      setConnected(true);
      if (phaseRef.current === 'loading') {
        setLoadingProgress({ stage: 2, loaded: 0, total: 1 });
      }
      const savedToken = ensureStoredToken();
      ws.send(JSON.stringify({ type: 'auth', token: savedToken, name }));
    };

    ws.onmessage = async (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }

      if (msg.type === 'auth_error') {
        setLoadingError(msg.message);
        loadingErrorRef.current = msg.message;
        return;
      }

      if (msg.type === 'welcome') {
        localStorage.setItem('ironfall_token', msg.token);
        setPlayerToken(msg.token);
        if (isCharacterModelId(msg.self.characterId)) {
          setAssignedChar(msg.self.characterId);
        }
        setSelf(msg.self);
        if (typeof msg.self.canCreateSkins === 'boolean') {
          setCanCreateSkins(msg.self.canCreateSkins);
        }
        if (msg.self.equippedSkins) {
          setMenuEquippedSkins(msg.self.equippedSkins);
        }
        if (msg.weather) setWeather(msg.weather);
        setEvents(msg.events || []);
        setVehicles(msg.vehicles || []);
        setChatMessages(msg.chatHistory.slice(-120));

        // Sync pending menu skin equips onto world once authed
        const pendingEntries = Object.entries(pendingMenuEquipsRef.current);
        if (pendingEntries.length > 0) {
          for (const [targetId, skinId] of pendingEntries) {
            ws.send(JSON.stringify({ type: 'skin_equip', targetId, skinId }));
          }
          pendingMenuEquipsRef.current = {};
        }

        if (phaseRef.current === 'loading') {
          const abort = abortControllerRef.current;
          if (!abort || abort.signal.aborted || !mountRef.current) return;

          if (clientRef.current) {
            clientRef.current.dispose();
            clientRef.current = null;
          }
          const gc = new GameClient(mountRef.current, createClientCallbacks(), { deferBuild: true });
          gc.uiBlocking = true;
          gc.setWorkshopSkins(workshopSkins);
          clientRef.current = gc;
          setGraphicsSettings(gc.getGraphicsSettings());
          setControlsSettings(gc.getControlsSettings());
          setSensitivitySettings(gc.getSensitivitySettings());

          await gc.initWorldStaged(
            msg,
            (stage, loaded, total) => {
              if (!abort.signal.aborted) {
                setLoadingProgress({ stage, loaded, total });
              }
            },
            abort.signal,
          );
          if (abort.signal.aborted) return;

          setLoadingProgress({ stage: 7, loaded: 1, total: 1 });
          await new Promise((r) => window.setTimeout(r, 110));
          if (abort.signal.aborted) return;
          setPhase('playing');
          refreshWorkshop(msg.token);
        } else if (clientRef.current) {
          const gc = clientRef.current;
          gc.setWorkshopSkins(workshopSkins);
          gc.syncSelf(msg.self, true);
          gc.syncNodes(msg.nodes);
          gc.syncStructures(msg.structures);
          gc.syncContainers(msg.containers);
          gc.syncInteractables(msg.interactables || []);
          gc.syncVehicles(msg.vehicles || []);
          gc.syncEvents(msg.events || []);
          gc.setTimeOfDay(msg.timeOfDay);
          if (msg.weather) gc.setWeather(msg.weather);
        }
        return;
      }

      const gc = clientRef.current;
      if (msg.type === 'snapshot') {
        setSelf(msg.self);
        if (typeof msg.self.canCreateSkins === 'boolean') {
          setCanCreateSkins(msg.self.canCreateSkins);
        }
        if (msg.weather) setWeather(msg.weather);
        setEvents(msg.events || []);
        setVehicles(msg.vehicles || []);
        if (gc) {
          gc.syncSelf(msg.self, false);
          gc.syncRemotePlayers(msg.players);
          gc.syncNpcs(msg.npcs);
          gc.syncInteractables(msg.interactables || []);
          gc.syncVehicles(msg.vehicles || []);
          gc.syncEvents(msg.events || []);
          gc.setTimeOfDay(msg.timeOfDay);
          if (msg.weather) gc.setWeather(msg.weather);
        }
      } else if (msg.type === 'workshop_data') {
        setWorkshopSkins(msg.skins);
        setCanCreateSkins(msg.canCreateSkins);
        gc?.setWorkshopSkins(msg.skins);
      } else if (msg.type === 'sfx') {
        if (msg.kind === 'craft_done') soundEngine.playCraftDone();
        else if (msg.kind === 'item_pickup') soundEngine.playPickup();
      } else if (msg.type === 'node_update') {
        gc?.upsertNode(msg.node);
      } else if (msg.type === 'structure_add' || msg.type === 'structure_update') {
        gc?.upsertStructure(msg.structure);
        setUpgradeTarget((prev) => (prev && prev.id === msg.structure.id ? msg.structure : prev));
      } else if (msg.type === 'structure_remove') {
        gc?.removeStructure(msg.id);
      } else if (msg.type === 'container_add' || msg.type === 'container_update') {
        gc?.upsertContainer(msg.container);
      } else if (msg.type === 'container_remove') {
        gc?.removeContainer(msg.id);
        setOpenContainer((prev) => (prev && prev.id === msg.id ? null : prev));
      } else if (msg.type === 'open_container') {
        soundEngine.playChestOpen(msg.container.type);
        setOpenContainer(msg.container);
        setActiveModal('inventory');
      } else if (msg.type === 'open_station') {
        soundEngine.playChestOpen('recycler');
        setActiveStation(msg.station);
        setActiveModal('station');
      } else if (msg.type === 'station_update') {
        setActiveStation((prev) => (prev && prev.id === msg.station.id ? msg.station : prev));
      } else if (msg.type === 'interactable_update') {
        gc?.upsertInteractable(msg.interactable);
      } else if (msg.type === 'open_trader') {
        soundEngine.playChestOpen();
        setTraderOffers(msg.offers);
        setActiveModal('trader');
      } else if (msg.type === 'combat_fx') {
        gc?.spawnCombatFx(msg.kind, msg.x, msg.y, msg.z, msg.toX, msg.toY, msg.toZ, msg.headshot, {
          itemId: msg.itemId,
          material: msg.material,
          destroyed: msg.destroyed,
          sourceId: msg.sourceId,
          weakspotHit: msg.weakspotHit,
          bonusQty: msg.bonusQty,
        });
        if (msg.kind === 'hit') {
          setHitmarker(msg.headshot ? 'head' : 'normal');
          window.setTimeout(() => setHitmarker('none'), 140);
        }
      } else if (msg.type === 'chat') {
        setChatMessages((prev) => [...prev.slice(-119), msg.message]);
      } else if (msg.type === 'toast') {
        pushToast(msg.text, msg.tone);
      } else if (msg.type === 'pong_check') {
        const rtt = pingSentAtRef.current > 0
          ? Math.max(1, Math.round(performance.now() - pingSentAtRef.current))
          : Math.max(1, Date.now() - msg.ts);
        appendConsoleLines([{ text: `Pong! Server RTT: ${rtt} ms`, tone: 'ok' }]);
      } else if (msg.type === 'console_output') {
        if (typeof msg.isAdmin === 'boolean') {
          setIsAdminSession(msg.isAdmin);
        }
        appendConsoleLines(msg.lines);
      } else if (msg.type === 'social_data') {
        setSocialState({
          players: msg.players,
          clan: msg.clan,
          invites: msg.invites,
          leaderboard: msg.leaderboard,
          baseLogs: msg.baseLogs,
        });
      }
    };

    ws.onclose = () => {
      setConnected(false);
      wsRef.current = null;
      if (manualDisconnectRef.current) return;
      if (phaseRef.current === 'loading') {
        if (!loadingErrorRef.current) {
          const fallbackErr =
            lang === 'ru'
              ? 'Сервер временно недоступен или отклонил подключение.'
              : 'Server unavailable or rejected connection.';
          setLoadingError(fallbackErr);
          loadingErrorRef.current = fallbackErr;
        }
        return;
      }
      if (phaseRef.current !== 'playing') return;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = window.setTimeout(() => {
        if (!manualDisconnectRef.current && phaseRef.current === 'playing') {
          connectWebSocket(nickRef.current, selectedServerIdRef.current);
        }
      }, 2500);
    };
  };

  useEffect(() => {
    return () => {
      manualDisconnectRef.current = true;
      abortControllerRef.current?.abort();
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      clientRef.current?.dispose();
    };
  }, []);

  // Global F1 Console Toggle
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'F1') {
        e.preventDefault();
        setConsoleOpen((prev) => {
          const next = !prev;
          if (next) clientRef.current?.exitPointerLock();
          return next;
        });
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  const closeModalAndLock = useCallback(() => {
    if (openContainer || activeStation) {
      soundEngine.playChestClose();
    }
    setActiveModal('none');
    setOpenContainer(null);
    setActiveStation(null);
    setUpgradeTarget(null);
    if (phaseRef.current === 'playing' && !consoleOpen) {
      clientRef.current?.requestPointerLock();
    }
  }, [openContainer, activeStation, consoleOpen]);

  // Global keyboard shortcuts for HUD windows & hotbar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!joined || consoleOpen) return;

      if (chatOpen) {
        if (e.code === 'Escape') {
          setChatOpen(false);
        } else if (e.code === 'Tab') {
          e.preventDefault();
          setChatChannel((c) => (c === 'global' ? 'team' : 'global'));
        }
        return;
      }

      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }

      if (e.code === controlsSettings.inventory) {
        e.preventDefault();
        if (activeModal === 'inventory') {
          closeModalAndLock();
        } else {
          setOpenContainer(null);
          setActiveModal('inventory');
        }
      } else if (e.code === controlsSettings.craft) {
        if (activeModal === 'build') closeModalAndLock();
        else setActiveModal('build');
      } else if (e.code === controlsSettings.map) {
        if (activeModal === 'map') closeModalAndLock();
        else setActiveModal('map');
      } else if (e.code === controlsSettings.social) {
        if (activeModal === 'social') {
          closeModalAndLock();
        } else {
          sendWs({ type: 'request_social' });
          setActiveModal('social');
        }
      } else if (e.code === 'KeyO') {
        if (activeModal === 'settings') closeModalAndLock();
        else setActiveModal('settings');
      } else if (e.code === 'Enter' || e.code === controlsSettings.chat) {
        e.preventDefault();
        setChatOpen(true);
        window.setTimeout(() => chatInputRef.current?.focus(), 30);
      } else if (e.code === 'Escape') {
        if (activeModal !== 'none') {
          closeModalAndLock();
        } else if (!pointerLocked) {
          setActiveModal('settings');
        }
      } else if (activeModal === 'none' && e.key >= '1' && e.key <= '6') {
        const slot = Number(e.key) - 1;
        sendWs({ type: 'select_hotbar', slot });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [joined, consoleOpen, chatOpen, activeModal, pointerLocked, controlsSettings, closeModalAndLock]);

  const handleConnectFromMenu = (server: ServerInfo) => {
    soundEngine.unlockAndPreload();
    const clean = nickname.trim() || 'Выживший';
    nickRef.current = clean;
    setNickname(clean);
    localStorage.setItem('ironfall_name', clean);
    localStorage.setItem('ironfall_server_id', server.id);

    setSelectedServerId(server.id);
    selectedServerIdRef.current = server.id;
    setActiveServerInfo(server);
    setLoadingError(null);
    loadingErrorRef.current = null;

    manualDisconnectRef.current = false;
    abortControllerRef.current?.abort();
    abortControllerRef.current = new AbortController();
    setLoadingProgress({ stage: 1, loaded: 0, total: 1 });
    setPhase('loading');
    connectWebSocket(clean, server.id);
  };

  const handleApplyAllSettings = (bundle: AllSettingsBundle) => {
    setGraphicsSettings(bundle.graphics);
    setControlsSettings(bundle.controls);
    setSensitivitySettings(bundle.sensitivity);
    setCrosshairSettings(bundle.crosshair);
    setAudioSettings(bundle.audio);
    setInterfaceSettings(bundle.interfaceSettings);
    saveGraphicsSettings(bundle.graphics);
    saveControlsSettings(bundle.controls);
    saveSensitivitySettings(bundle.sensitivity);
    saveCrosshairSettings(bundle.crosshair);
    saveInterfaceSettings(bundle.interfaceSettings);
    soundEngine.updateSettings(bundle.audio);
    clientRef.current?.applyGraphicsSettings(bundle.graphics);
    clientRef.current?.applyControlsSettings(bundle.controls);
    clientRef.current?.applySensitivitySettings(bundle.sensitivity);
  };

  const executeConsoleCommand = (raw: string) => {
    appendConsoleLines([{ text: `> ${raw}`, tone: 'info' }]);
    const parts = raw.trim().split(/\s+/);
    const cmd = (parts[0] || '').toLowerCase();
    const arg1 = parts[1];
    const arg2 = parts[2];

    if (cmd === 'clear') {
      setConsoleLines([]);
      return;
    }

    if (cmd === 'help') {
      appendConsoleLines([
        {
          text: 'Client: help, clear, status, fps, ping, kill, graphics <low|medium|high|ultra>, sensitivity <0.1..3.0>, volume [channel] <0..1>, bind <KeyCode> <action>, unbind <action>',
          tone: 'ok',
        },
        {
          text: 'Admin: admin.claim <passcode>, admin.logout, admin.players, admin.server, admin.time <0..1>, admin.weather <type>, admin.respawn_resources, admin.restart_events, admin.world, admin.grant_skin_creator <nameOrId>, admin.revoke_skin_creator <nameOrId>, admin.logs [count]',
          tone: 'admin',
        },
      ]);
      return;
    }

    if (cmd === 'kill' || cmd === 'suicide') {
      if (!joined || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        appendConsoleLines([{ text: 'Connect to a server first to respawn.', tone: 'warn' }]);
        return;
      }
      sendWs({ type: 'suicide' });
      setConsoleOpen(false);
      appendConsoleLines([{ text: 'Self-elimination triggered.', tone: 'warn' }]);
      return;
    }

    if (cmd === 'status') {
      const stats = clientRef.current?.getRenderStats() || renderStats;
      appendConsoleLines([
        {
          text: `Phase: ${phase.toUpperCase()} | Server: ${selectedServerId} | WS: ${connected ? 'ONLINE' : 'OFFLINE'} | Admin: ${isAdminSession ? 'YES' : 'NO'}`,
          tone: 'ok',
        },
        {
          text: self
            ? `Survivor: ${self.name} [${getMapGridCoord(self.x, self.z)}] HP=${self.hp} | FPS=${stats?.fps ?? '--'}`
            : `Menu Survivor: ${nickname}`,
          tone: 'info',
        },
      ]);
      return;
    }

    if (cmd === 'fps') {
      const stats = clientRef.current?.getRenderStats() || renderStats;
      if (!stats) {
        appendConsoleLines([{ text: 'Renderer inactive in main menu.', tone: 'warn' }]);
      } else {
        appendConsoleLines([
          { text: `FPS: ${stats.fps} | Draw Calls: ${stats.drawCalls} | Triangles: ${stats.triangles}`, tone: 'ok' },
        ]);
      }
      return;
    }

    if (cmd === 'ping') {
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        appendConsoleLines([{ text: 'Connect to a server first to measure WS RTT.', tone: 'warn' }]);
        return;
      }
      pingSentAtRef.current = performance.now();
      sendWs({ type: 'ping_check', ts: Date.now() });
      return;
    }

    if (cmd === 'graphics') {
      const target = (arg1 || '').toLowerCase() as Exclude<GraphicsPreset, 'custom'>;
      if (!['low', 'medium', 'high', 'ultra'].includes(target)) {
        appendConsoleLines([{ text: 'Usage: graphics <low|medium|high|ultra>', tone: 'warn' }]);
        return;
      }
      const next: GraphicsSettings = {
        ...GRAPHICS_PRESETS[target],
        fullscreen: graphicsSettings.fullscreen,
        displayMode: graphicsSettings.displayMode,
        brightness: graphicsSettings.brightness,
        showStats: graphicsSettings.showStats,
      };
      setGraphicsSettings(next);
      saveGraphicsSettings(next);
      clientRef.current?.applyGraphicsSettings(next);
      appendConsoleLines([{ text: `Graphics preset set to "${target}"`, tone: 'ok' }]);
      return;
    }

    if (cmd === 'sensitivity') {
      const val = Number(arg1);
      if (!arg1 || Number.isNaN(val) || val < 0.1 || val > 3.0) {
        appendConsoleLines([{ text: 'Usage: sensitivity <0.1 .. 3.0>', tone: 'warn' }]);
        return;
      }
      const next: SensitivitySettings = { ...sensitivitySettings, mouseSensitivity: val };
      setSensitivitySettings(next);
      saveSensitivitySettings(next);
      clientRef.current?.applySensitivitySettings(next);
      appendConsoleLines([{ text: `Mouse sensitivity updated to ${val.toFixed(2)}`, tone: 'ok' }]);
      return;
    }

    if (cmd === 'volume') {
      type AudioNumKey = 'master' | 'music' | 'effects' | 'ambient' | 'footsteps' | 'weapons' | 'ui' | 'voice';
      const channels: AudioNumKey[] = ['master', 'music', 'effects', 'ambient', 'footsteps', 'weapons', 'ui', 'voice'];
      let ch: AudioNumKey = 'master';
      let rawVal = arg1;
      if (arg1 && channels.includes(arg1 as AudioNumKey)) {
        ch = arg1 as AudioNumKey;
        rawVal = arg2;
      }
      const val = Number(rawVal);
      if (rawVal === undefined || Number.isNaN(val) || val < 0 || val > 1) {
        appendConsoleLines([{ text: 'Usage: volume [master|music|effects|ambient|footsteps|weapons|ui|voice] <0..1>', tone: 'warn' }]);
        return;
      }
      const next: AudioSettings = { ...audioSettings, muted: false, [ch]: val };
      setAudioSettings(next);
      soundEngine.updateSettings(next);
      appendConsoleLines([{ text: `Audio "${ch}" volume set to ${Math.round(val * 100)}%`, tone: 'ok' }]);
      return;
    }

    if (cmd === 'bind') {
      const action = (arg2 || '') as ControlAction;
      if (!arg1 || !(action in DEFAULT_CONTROLS_SETTINGS)) {
        appendConsoleLines([
          {
            text: `Usage: bind <KeyCode> <${Object.keys(DEFAULT_CONTROLS_SETTINGS).join('|')}>`,
            tone: 'warn',
          },
        ]);
        return;
      }
      const next: ControlsSettings = { ...controlsSettings, [action]: arg1 };
      setControlsSettings(next);
      saveControlsSettings(next);
      clientRef.current?.applyControlsSettings(next);
      appendConsoleLines([{ text: `Bound "${action}" -> ${arg1}`, tone: 'ok' }]);
      return;
    }

    if (cmd === 'unbind') {
      const action = (arg1 || '') as ControlAction;
      if (!(action in DEFAULT_CONTROLS_SETTINGS)) {
        appendConsoleLines([{ text: `Unknown action.`, tone: 'warn' }]);
        return;
      }
      const defKey = DEFAULT_CONTROLS_SETTINGS[action];
      const next: ControlsSettings = { ...controlsSettings, [action]: defKey };
      setControlsSettings(next);
      saveControlsSettings(next);
      clientRef.current?.applyControlsSettings(next);
      appendConsoleLines([{ text: `Reset "${action}" to default (${defKey})`, tone: 'ok' }]);
      return;
    }

    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      appendConsoleLines([{ text: 'Connect to a server before running admin/server commands.', tone: 'warn' }]);
      return;
    }
    sendWs({ type: 'console_cmd', raw });
  };

  const submitChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (chatText.trim()) {
      sendWs({ type: 'chat', channel: chatChannel, text: chatText.trim() });
    }
    setChatText('');
    setChatOpen(false);
    clientRef.current?.requestPointerLock();
  };

  const countScrap = () => {
    if (!self) return 0;
    let total = 0;
    self.inventory.forEach((s) => { if (s?.itemId === 'scrap') total += s.qty; });
    self.hotbar.forEach((s) => { if (s?.itemId === 'scrap') total += s.qty; });
    return total;
  };

  const getCompassBearing = useCallback(() => {
    return clientRef.current?.getCompassBearingDeg() ?? 0;
  }, []);

  const heldItem = self ? self.hotbar[self.selectedHotbar] : null;
  const heldDef = heldItem ? ITEMS[heldItem.itemId] : null;
  const ownedWorkshopSkins = workshopSkins.filter(
    (sk) => sk.isOwned || sk.authorToken === 'system' || sk.authorToken === playerToken,
  );

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-zinc-950">
      {/* Dedicated Three.js Canvas Mount */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Rust-Style Main Menu & Server Browser */}
      {phase === 'menu' && (
        <MainMenu
          lang={lang}
          playerToken={playerToken}
          nickname={nickname}
          assignedChar={assignedChar}
          selectedServerId={selectedServerId}
          controls={controlsSettings}
          settingsBundle={{
            graphics: graphicsSettings,
            controls: controlsSettings,
            sensitivity: sensitivitySettings,
            crosshair: crosshairSettings,
            audio: audioSettings,
            interfaceSettings,
          }}
          isSoftwareGl={false}
          maxTextureSize={4096}
          workshopSkins={workshopSkins}
          canCreateSkins={canCreateSkins}
          equippedSkins={menuEquippedSkins}
          onChangeLang={(next) => {
            setLang(next);
            saveAppLang(next);
          }}
          onChangeNickname={(val) => {
            setNickname(val);
            nickRef.current = val;
          }}
          onSelectServerId={(id) => {
            setSelectedServerId(id);
            localStorage.setItem('ironfall_server_id', id);
          }}
          onConnect={handleConnectFromMenu}
          onApplyAllSettings={handleApplyAllSettings}
          onOpenConsole={() => setConsoleOpen(true)}
          onResetSessionToken={() => {
            const fresh = generateClientToken();
            localStorage.setItem('ironfall_token', fresh);
            setPlayerToken(fresh);
          }}
          onRefreshWorkshop={() => refreshWorkshop(tokenRef.current)}
          onWorkshopVote={handleWorkshopVote}
          onWorkshopFavorite={handleWorkshopFavorite}
          onWorkshopCollect={handleWorkshopCollect}
          onWorkshopSave={handleWorkshopSave}
          onWorkshopDelete={handleWorkshopDelete}
          onEquipSkin={handleEquipSkin}
        />
      )}

      {/* Rust-Style Server Loading Screen */}
      {phase === 'loading' && (
        <ServerLoadingScreen
          lang={lang}
          serverName={activeServerInfo?.name}
          serverMeta={
            activeServerInfo
              ? `${activeServerInfo.mapName} · ${activeServerInfo.region} · ${activeServerInfo.wipeSchedule}`
              : undefined
          }
          stage={loadingProgress.stage}
          loaded={loadingProgress.loaded}
          total={loadingProgress.total}
          errorText={loadingError}
          onCancel={() => abortOrQuitToMenu()}
        />
      )}

      {/* MINIMAL RUST HUD (Image-1 Reference) */}
      {joined && self && (
        <div
          className="pointer-events-none fixed inset-0 z-10 select-none"
          style={{ opacity: interfaceSettings.hudOpacity }}
        >
          {/* Top-Center Sliding Horizontal Compass */}
          <CompassOverlay
            getBearingDeg={getCompassBearing}
            visible={interfaceSettings.showCompass}
          />

          {interfaceSettings.showCoords && (
            <div
              className={`fixed left-1/2 -translate-x-1/2 text-[11px] font-mono-num text-white/85 tracking-wide whitespace-nowrap ${
                interfaceSettings.showCompass ? 'top-11' : 'top-2'
              }`}
              style={{ textShadow: '0 1px 3px rgba(0,0,0,0.95)' }}
            >
              {getMapGridCoord(self.x, self.z)} · {Math.round(self.x)}, {Math.round(self.z)}
            </div>
          )}

          {(interfaceSettings.showFps || graphicsSettings.showStats) && renderStats && (
            <div
              className="fixed top-2 left-3 text-[11px] font-mono-num text-emerald-300/90"
              style={{ textShadow: '0 1px 3px rgba(0,0,0,0.95)' }}
            >
              {renderStats.fps} FPS
            </div>
          )}

          {/* Subtle Ephemeral Toast Notifications */}
          {toasts.length > 0 && (
            <div className="fixed top-14 left-1/2 -translate-x-1/2 flex flex-col gap-1 items-center z-20">
              {toasts.map((t) => (
                <div
                  key={t.id}
                  className={`px-3 py-1 text-xs font-medium shadow-lg border ${
                    t.tone === 'danger'
                      ? 'bg-rose-950/90 border-rose-700/80 text-rose-100'
                      : t.tone === 'warn'
                        ? 'bg-amber-950/90 border-amber-700/80 text-amber-100'
                        : t.tone === 'success'
                          ? 'bg-emerald-950/90 border-emerald-700/80 text-emerald-100'
                          : 'bg-[#141619]/90 border-white/10 text-zinc-100'
                  }`}
                >
                  {t.text}
                </div>
              ))}
            </div>
          )}

          {/* Center Crosshair + Interact Prompt + Radial Build Menu */}
          {activeModal === 'none' && self.alive && !radialMenu.open && (
            <div className="fixed inset-0 flex items-center justify-center">
              <div className="relative flex items-center justify-center">
                <CrosshairGraphic settings={crosshairSettings} hitmarker={hitmarker} />
                {weakspotBonusText && (
                  <div className="absolute -top-8 whitespace-nowrap px-2 py-0.5 bg-[#141619]/85 border border-amber-500/70 text-[11px] font-bold text-amber-300">
                    {weakspotBonusText}
                  </div>
                )}
                {heldDef?.id === 'building_plan' && buildGhostStatus && !buildGhostStatus.valid && buildGhostStatus.reason && (
                  <div className="absolute top-6 whitespace-nowrap bg-rose-950/90 border border-rose-700/80 px-2.5 py-0.5 text-[11px] font-medium text-rose-100">
                    {buildGhostStatus.reason}
                  </div>
                )}
                {prompt && (
                  <div className="absolute top-12 whitespace-nowrap bg-[#141619]/88 border border-white/10 px-3 py-1 text-xs text-zinc-100 text-center">
                    <span className="text-amber-400 font-bold mr-1.5">
                      [{formatKeyCode(controlsSettings.interact)}]
                    </span>
                    {prompt.label}
                    {prompt.subLabel && <div className="text-[11px] text-zinc-400">{prompt.subLabel}</div>}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="fixed inset-0 flex items-center justify-center">
            <BuildingRadialMenu
              open={radialMenu.open && activeModal === 'none' && self.alive}
              dx={radialMenu.dx}
              dy={radialMenu.dy}
              selectedType={selectedBuildType}
              inventory={self.inventory}
              hotbar={self.hotbar}
              buildingAuthorized={self.buildingAuthorized}
            />
          </div>

          {/* Bottom-Left Smart Chat (only interactive when chatOpen, never steals scroll history) */}
          {interfaceSettings.showChat && (chatMessages.length > 0 || chatOpen) && (
            <div
              onWheel={(e) => e.stopPropagation()}
              className={`fixed bottom-3 left-3 w-72 sm:w-80 transition-opacity ${
                chatOpen ? 'pointer-events-auto' : ''
              }`}
              style={{ opacity: chatOpen ? 1 : interfaceSettings.chatOpacity }}
            >
              <div
                className={`relative bg-[#141619]/75 border border-white/10 px-2.5 py-2 text-xs ${
                  chatOpen ? 'shadow-2xl' : ''
                }`}
              >
                <div
                  ref={chatScrollRef}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
                    isChatNearBottomRef.current = near;
                    if (near) setChatHasUnreadBelow(false);
                  }}
                  className="max-h-36 overflow-y-auto space-y-1 pr-1"
                >
                  {chatMessages.map((m) => (
                    <div key={m.id} className="leading-snug break-words">
                      <span
                        className={
                          m.channel === 'system'
                            ? 'text-amber-400 font-semibold'
                            : m.channel === 'team'
                              ? 'text-emerald-400 font-semibold'
                              : 'text-sky-400 font-semibold'
                        }
                      >
                        {m.channel === 'team' ? '[Клан] ' : ''}
                        {m.clanTag ? `[${m.clanTag}] ` : ''}
                        {m.senderName}:{' '}
                      </span>
                      <span className="text-zinc-100">{m.text}</span>
                    </div>
                  ))}
                </div>

                {chatOpen && chatHasUnreadBelow && (
                  <button
                    type="button"
                    onClick={() => {
                      if (chatScrollRef.current) {
                        chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
                        isChatNearBottomRef.current = true;
                        setChatHasUnreadBelow(false);
                      }
                    }}
                    className="mt-1 w-full py-0.5 bg-[#1e242c] hover:bg-[#2a323e] text-[10px] text-sky-300 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ChevronDown className="w-3 h-3" /> Новые сообщения
                  </button>
                )}

                {chatOpen && (
                  <form onSubmit={submitChat} className="mt-2 flex gap-1.5 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => setChatChannel((c) => (c === 'global' ? 'team' : 'global'))}
                      className="px-2 py-1 bg-[#1e2228] text-[10px] text-zinc-200 shrink-0 cursor-pointer"
                    >
                      {chatChannel === 'global' ? 'Мир' : 'Клан'}
                    </button>
                    <input
                      ref={chatInputRef}
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      placeholder="Сообщение (Tab — канал)"
                      className="flex-1 bg-[#0b0d10] border border-zinc-700 px-2 py-1 text-xs text-zinc-100 focus:outline-none"
                    />
                    <button type="submit" className="px-2 py-1 bg-[#cd412b] text-white cursor-pointer">
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* Bottom-Center 6-Slot Hotbar (Image 1 Rust Style) */}
          {interfaceSettings.showHotbar && (
            <div
              className="fixed bottom-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5"
              style={{
                transform:
                  interfaceSettings.hudScale !== 1
                    ? `translateX(-50%) scale(${interfaceSettings.hudScale})`
                    : 'translateX(-50%)',
                transformOrigin: 'bottom center',
              }}
            >
              {self.ridingVehicleId && (() => {
                const veh = vehicles.find((v) => v.id === self.ridingVehicleId);
                if (!veh) return null;
                const cfg = VEHICLE_CONFIG[veh.type];
                const speedKmh = Math.round(Math.abs(veh.speed) * 3.6);
                const hpPct = Math.max(0, Math.min(100, Math.round((veh.hp / veh.maxHp) * 100)));
                const fuelPct = Math.max(0, Math.min(100, Math.round((veh.fuel / veh.maxFuel) * 100)));
                return (
                  <div className="bg-[#141619]/85 border border-white/10 px-3.5 py-1.5 text-xs space-y-1 min-w-[300px]">
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-display font-bold text-amber-400">{cfg?.name || veh.name}</span>
                      <span className="font-mono-num text-zinc-100 flex items-center gap-1">
                        <Gauge className="w-3.5 h-3.5 text-sky-400" /> {speedKmh} км/ч
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-3 font-mono-num text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[#73a934]">HP {Math.round(veh.hp)}</span>
                        <div className="flex-1 h-1.5 bg-black/50 overflow-hidden">
                          <div className="h-full bg-[#73a934]" style={{ width: `${hpPct}%` }} />
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Fuel className="w-3 h-3 text-amber-400 shrink-0" />
                        <div className="flex-1 h-1.5 bg-black/50 overflow-hidden">
                          <div className="h-full bg-[#c66c27]" style={{ width: `${fuelPct}%` }} />
                        </div>
                        <span className="text-zinc-300">{Math.round(veh.fuel)}л</span>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {self.craftingQueue && self.craftingQueue.length > 0 && (() => {
                const q = self.craftingQueue[0];
                const out = ITEMS[q.outputItemId];
                const sec = Math.max(0, (q.endsAt - hudNowMs) / 1000);
                return (
                  <div className="bg-[#141619]/85 px-2.5 py-0.5 text-[11px] flex items-center gap-1.5 font-mono-num">
                    <Clock className="w-3 h-3 text-amber-400" />
                    <span className="text-zinc-200">{out?.name || q.outputItemId}</span>
                    <span className="text-amber-400">{sec.toFixed(1)}с</span>
                  </div>
                );
              })()}

              <div className="flex items-center gap-[5px] pointer-events-auto">
                {self.hotbar.map((stack, idx) => {
                  const def = stack ? ITEMS[stack.itemId] : null;
                  const active = self.selectedHotbar === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => sendWs({ type: 'select_hotbar', slot: idx })}
                      className={`relative w-[52px] h-[52px] flex items-center justify-center transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#3b5d82]/88 shadow-[inset_0_2px_0_rgba(147,197,253,0.75)]'
                          : 'bg-[#1c1f24]/75 hover:bg-[#252930]/85'
                      }`}
                    >
                      {def && stack && (
                        <>
                          <ItemIcon iconKey={def.iconKey} alt={def.name} className="w-8 h-8 drop-shadow" />
                          <span
                            className="absolute bottom-[3px] right-[5px] text-[11px] font-mono-num font-bold text-white leading-none"
                            style={{ textShadow: '0 1px 2px rgba(0,0,0,0.95)' }}
                          >
                            {stack.qty > 1
                              ? `x${stack.qty}`
                              : def.magSize
                                ? `${stack.ammo ?? 0}`
                                : '1'}
                          </span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bottom-Right Compact 3-Bar Vitals Stack (Image 1 Reference) */}
          {interfaceSettings.showVitals && (
            <div
              className="fixed bottom-3 right-3 flex flex-col gap-[3px] w-[196px]"
              style={{
                transform:
                  interfaceSettings.hudScale !== 1
                    ? `scale(${interfaceSettings.hudScale})`
                    : undefined,
                transformOrigin: 'bottom right',
              }}
            >
              {self.rad > 5 && (
                <div className="bg-[#5a1e18]/88 px-2 py-0.5 text-[11px] font-mono-num font-bold text-amber-200 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <Radiation className="w-3.5 h-3.5 text-amber-400" /> РАДИАЦИЯ
                  </span>
                  <span>{Math.round(self.rad)}</span>
                </div>
              )}

              {/* Health */}
              <div className="h-[22px] bg-[#141619]/82 px-1.5 flex items-center gap-1.5">
                <Heart className="w-3.5 h-3.5 text-white/90 fill-white/85 shrink-0" />
                <div className="flex-1 h-[15px] relative flex items-center bg-black/35 overflow-hidden">
                  <div
                    className="h-full bg-[#73a934] transition-all duration-150"
                    style={{ width: `${Math.max(0, Math.min(100, (self.hp / (self.maxHp || 100)) * 100))}%` }}
                  />
                  <span
                    className="absolute left-1.5 text-[11px] font-mono-num font-bold text-white leading-none"
                    style={{ textShadow: '0 1px 2px rgba(0,0,0,0.85)' }}
                  >
                    {Math.round(self.hp)}
                  </span>
                </div>
              </div>

              {/* Hunger */}
              <div className="h-[22px] bg-[#141619]/82 px-1.5 flex items-center gap-1.5">
                <Utensils className="w-3.5 h-3.5 text-white/90 shrink-0" />
                <div className="flex-1 h-[15px] relative flex items-center bg-black/35 overflow-hidden">
                  <div
                    className="h-full bg-[#c66c27] transition-all duration-150"
                    style={{ width: `${Math.max(0, Math.min(100, self.hunger))}%` }}
                  />
                  <span
                    className="absolute left-1.5 text-[11px] font-mono-num font-bold text-white leading-none"
                    style={{ textShadow: '0 1px 2px rgba(0,0,0,0.85)' }}
                  >
                    {Math.round(self.hunger)}
                  </span>
                </div>
              </div>

              {/* Thirst */}
              <div className="h-[22px] bg-[#141619]/82 px-1.5 flex items-center gap-1.5">
                <CupSoda className="w-3.5 h-3.5 text-white/90 shrink-0" />
                <div className="flex-1 h-[15px] relative flex items-center bg-black/35 overflow-hidden">
                  <div
                    className="h-full bg-[#328cc1] transition-all duration-150"
                    style={{ width: `${Math.max(0, Math.min(100, self.thirst))}%` }}
                  />
                  <span
                    className="absolute left-1.5 text-[11px] font-mono-num font-bold text-white leading-none"
                    style={{ textShadow: '0 1px 2px rgba(0,0,0,0.85)' }}
                  >
                    {Math.round(self.thirst)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      {joined && self && activeModal === 'inventory' && (
        <InventoryModal
          self={self}
          openContainer={openContainer}
          onClose={closeModalAndLock}
          onMoveItem={(fromKind: InventorySlotKind, fromSlot, toKind: InventorySlotKind, toSlot, containerId, split) => {
            soundEngine.playInvMove();
            sendWs({ type: 'inv_move', fromKind, fromSlot, toKind, toSlot, containerId, split });
          }}
          onDropItem={(kind, slot) => {
            soundEngine.playItemDrop();
            sendWs({ type: 'inv_drop', kind, slot });
          }}
          onUseInvItem={(kind, slot) => {
            const st = kind === 'hotbar' ? self.hotbar[slot] : kind === 'inv' ? self.inventory[slot] : null;
            if (st && (st.itemId === 'medical_syringe' || st.itemId === 'medkit')) {
              soundEngine.playSyringe();
            } else {
              soundEngine.playInvMove();
            }
            sendWs({ type: 'use_inv_item', kind, slot });
          }}
          onCraft={(recipeId) => {
            soundEngine.playInvMove();
            sendWs({ type: 'craft', recipeId });
          }}
          onCancelCraft={(queueId) => {
            soundEngine.playInvMove();
            sendWs({ type: 'cancel_craft', queueId });
          }}
          onResearch={(recipeId) => {
            soundEngine.playInvMove();
            sendWs({ type: 'research', recipeId });
          }}
          workshopSkins={workshopSkins}
          playerToken={playerToken}
          onEquipSkin={handleEquipSkin}
          onOpenWorkshop={() => {
            refreshWorkshop(playerToken);
            setActiveModal('workshop');
          }}
          onOpenSocial={() => {
            sendWs({ type: 'request_social' });
            setActiveModal('social');
          }}
        />
      )}

      {joined && self && activeModal === 'workshop' && (
        <WorkshopModal
          open
          onClose={() => setActiveModal('inventory')}
          playerToken={playerToken}
          playerName={self.name}
          characterId={self.characterId}
          skins={workshopSkins}
          canCreateSkins={canCreateSkins}
          equippedSkins={self.equippedSkins || {}}
          onVote={handleWorkshopVote}
          onToggleFavorite={handleWorkshopFavorite}
          onCollect={handleWorkshopCollect}
          onEquipSkin={handleEquipSkin}
          onSaveSkin={handleWorkshopSave}
          onDeleteSkin={handleWorkshopDelete}
        />
      )}

      {joined && self && activeModal === 'station' && activeStation && (
        <ProcessingModal
          station={activeStation}
          self={self}
          onClose={closeModalAndLock}
          onToggle={() => sendWs({ type: 'station_action', stationId: activeStation.id, action: 'toggle' })}
          onDeposit={(fromKind, fromSlot, kind) => {
            soundEngine.playInvMove();
            sendWs({ type: 'station_action', stationId: activeStation.id, action: 'deposit', fromKind, fromSlot, kind });
          }}
          onWithdraw={(kind, slot) => {
            soundEngine.playInvMove();
            sendWs({ type: 'station_action', stationId: activeStation.id, action: 'withdraw', kind, slot });
          }}
        />
      )}

      {joined && self && activeModal === 'build' && (
        <BuildSelectorModal
          selected={selectedBuildType}
          onSelect={(t) => {
            setSelectedBuildType(t);
            clientRef.current?.setSelectedBuildType(t);
          }}
          onClose={closeModalAndLock}
        />
      )}

      {joined && self && activeModal === 'map' && (
        <WorldMapModal
          self={self}
          events={events}
          vehicles={vehicles}
          onClose={closeModalAndLock}
          onSendCoordsToTeam={(grid, x, z) => {
            const channel = self.clanId ? 'team' : 'global';
            sendWs({
              type: 'chat',
              channel,
              text: `Мои координаты: квадрат ${grid} (X: ${x}, Z: ${z})`,
            });
            pushToast(`Координаты ${grid} отправлены в ${channel === 'team' ? 'чат клана' : 'общий чат'}!`, 'success');
          }}
        />
      )}

      {joined && self && activeModal === 'social' && (
        <SocialModal
          self={self}
          players={socialState.players}
          clan={socialState.clan}
          invites={socialState.invites}
          leaderboard={socialState.leaderboard}
          baseLogs={socialState.baseLogs}
          onClose={closeModalAndLock}
          onClanAction={(action, payload) => sendWs({ type: 'clan_action', action, ...payload })}
          onFriendToggle={(targetPlayerId) => sendWs({ type: 'friend_toggle', targetPlayerId })}
        />
      )}

      {joined && self && activeModal === 'trader' && (
        <TraderModal
          offers={traderOffers}
          scrapCount={countScrap()}
          onTrade={(offerId) => sendWs({ type: 'trade', offerId })}
          onClose={closeModalAndLock}
        />
      )}

      {joined && self && activeModal === 'upgrade' && upgradeTarget && (
        <UpgradeLockModal
          structure={upgradeTarget}
          ownedSkins={ownedWorkshopSkins}
          onUpgrade={(structureId, targetTier: BuildingTier) => sendWs({ type: 'upgrade_structure', structureId, targetTier })}
          onRepair={(structureId) => sendWs({ type: 'repair_structure', structureId })}
          onSetCodeLock={(structureId, code) => sendWs({ type: 'set_code_lock', structureId, code })}
          onApplySkin={(structureId, skinId) => {
            soundEngine.playInvMove();
            sendWs({ type: 'apply_structure_skin', structureId, skinId });
          }}
          onClose={closeModalAndLock}
        />
      )}

      {activeModal === 'settings' && (
        <SettingsModal
          lang={lang}
          initial={{
            graphics: graphicsSettings,
            controls: controlsSettings,
            sensitivity: sensitivitySettings,
            crosshair: crosshairSettings,
            audio: audioSettings,
            interfaceSettings,
          }}
          isSoftwareGl={clientRef.current?.isSoftwareGl ?? false}
          maxTextureSize={clientRef.current?.maxTextureSize ?? 4096}
          onApplyAll={handleApplyAllSettings}
          onClose={closeModalAndLock}
          onExitToMenu={joined ? () => abortOrQuitToMenu() : undefined}
        />
      )}

      {/* Death & Respawn Screen */}
      {joined && self && !self.alive && (
        <DeathScreen
          self={self}
          onRespawn={(bagId) => sendWs({ type: 'respawn', bagId })}
          onRenameBag={(bagId, name) => sendWs({ type: 'rename_bag', bagId, name })}
          onQuitToMenu={() => abortOrQuitToMenu()}
        />
      )}

      {/* F1 Developer & Admin Console */}
      <F1ConsoleModal
        open={consoleOpen}
        lang={lang}
        isAdmin={isAdminSession}
        lines={consoleLines}
        onClose={() => {
          setConsoleOpen(false);
          if (phase === 'playing' && activeModal === 'none') {
            clientRef.current?.requestPointerLock();
          }
        }}
        onClear={() => setConsoleLines([])}
        onExecute={executeConsoleCommand}
      />
    </div>
  );
}
