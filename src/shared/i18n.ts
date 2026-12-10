export type AppLang = 'ru' | 'en';

const LANG_KEY = 'ironfall_lang';

export function loadAppLang(): AppLang {
  if (typeof window === 'undefined') return 'ru';
  try {
    const val = localStorage.getItem(LANG_KEY);
    return val === 'en' ? 'en' : 'ru';
  } catch {
    return 'ru';
  }
}

export function saveAppLang(lang: AppLang): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore storage failures
  }
}

export interface CosmeticPreset {
  id: string;
  nameRu: string;
  nameEn: string;
  descRu: string;
  descEn: string;
  previewArmor: string | null;
  accentHex: string;
}

export const COSMETIC_PRESETS: CosmeticPreset[] = [
  {
    id: 'survivor_default',
    nameRu: 'Классический выживший',
    nameEn: 'Classic Castaway',
    descRu: 'Стандартная пляжная экипировка выжившего без броневых накладок.',
    descEn: 'Standard castaway starter kit without extra armor plates.',
    previewArmor: null,
    accentHex: '#d97706',
  },
  {
    id: 'oil_rig_raider',
    nameRu: 'Штурмовик Oil Rig',
    nameEn: 'Oil Rig Raider',
    descRu: 'Дорожная броня и стальной набор для абордажа морской платформы.',
    descEn: 'Roadsign armor kit built for offshore Oil Rig boarding.',
    previewArmor: 'roadsign_armor',
    accentHex: '#cd412b',
  },
  {
    id: 'cobalt_heavy',
    nameRu: 'Элитный комплект МВК',
    nameEn: 'Cobalt Heavy HQM',
    descRu: 'Усиленный нагрудник и маска МВК для защиты в боях с Heavy Scientists.',
    descEn: 'Heavy metal chestplate loadout for Heavy Scientist encounters.',
    previewArmor: 'metal_chestplate',
    accentHex: '#38bdf8',
  },
  {
    id: 'hazmat_cobalt',
    nameRu: 'Спецзащита Cobalt RHBZ',
    nameEn: 'Cobalt Hazmat Suit',
    descRu: 'Ярко-жёлтый герметичный костюм для радиационных монументов и шахт.',
    descEn: 'Sealed chemical protection suit for high-radiation zones.',
    previewArmor: 'hazmat_suit',
    accentHex: '#eab308',
  },
];

export const SKIN_PRESET_KEY = 'ironfall_skin_preset';

export function loadSelectedSkinPreset(): string {
  if (typeof window === 'undefined') return 'survivor_default';
  try {
    return localStorage.getItem(SKIN_PRESET_KEY) || 'survivor_default';
  } catch {
    return 'survivor_default';
  }
}

export function saveSelectedSkinPreset(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SKIN_PRESET_KEY, id);
  } catch {
    // ignore
  }
}

export const I18N = {
  ru: {
    subtitle: 'MULTIPLAYER SURVIVAL FPS · OIL RIG UPDATE',
    nav: {
      play: 'ИГРАТЬ',
      news: 'НОВОСТИ',
      inventory: 'ИНВЕНТАРЬ',
      store: 'МАГАЗИН',
      workshop: 'МАСТЕРСКАЯ',
      options: 'НАСТРОЙКИ',
      quit: 'ВЫХОД',
    },
    play: {
      heading: 'ПОДКЛЮЧЕНИЕ К СЕРВЕРУ',
      nicknameLabel: 'Позывной выжившего',
      serverName: 'IRONFALL OFFICIAL · EU/RU MAIN',
      mapSummary: 'Карта 2600×2600м · 22 монумента · Нефтяная вышка (Oil Rig) · PvP/PvE',
      connectBtn: 'ПОДКЛЮЧИТЬСЯ К СЕРВЕРУ',
      activePreset: 'Выбранный визуальный пресет:',
    },
    news: {
      heading: 'ОБНОВЛЕНИЕ: OIL RIG, МЕНЮ И КОНСОЛЬ',
      items: [
        {
          tag: 'МОНУМЕНТ',
          title: 'Нефтяная вышка (Large Oil Rig) в открытом океане',
          body: 'Многоуровневая морская платформа (x: 1030, z: -880): причал для RIB-лодок, электрощитовая с рубильником, комнаты с зелёной/синей/красной ключ-картами, переработчик, тяжёлый взламываемый ящик, стелс-маршрут по восточным мосткам и прибытие транспортного вертолёта с Heavy Scientists.',
        },
        {
          tag: 'МЕНЮ И ЗАГРУЗКА',
          title: 'Переработанное главное меню и 7-этапная загрузка',
          body: 'Атмосферное меню в духе классического выживания, полная поддержка RU/EN, встроенный калькулятор рецептов Мастерской, 3D-просмотр снаряжения и реальный экран загрузки с кнопкой отмены.',
        },
        {
          tag: 'РАЗРАБОТКА',
          title: 'Консоль разработчика и администратора (F1)',
          body: 'Открывается в любой момент клавишей F1. Поддерживает диагностику FPS/пинга, смену графики и биндов, а также авторизованные команды управления миром (admin.claim, admin.time, admin.weather, admin.logs).',
        },
      ],
    },
    loading: {
      title: 'ЗАГРУЗКА',
      cancel: 'ОТМЕНА',
      f1Hint: 'F1 — Консоль · Нажмите ОТМЕНА для возврата в меню',
      stages: [
        '',
        'Подключение к серверу',
        'Получение состояния мира',
        'Построение чанков ландшафта',
        'Спавн объектов, баз и монументов',
        'Загрузка транспорта и 3D-моделей',
        'Компиляция сцены и инициализация звука',
        'Вход в игровой мир',
      ],
    },
    pause: {
      quitToMenu: 'В меню',
      quitConfirmTitle: 'Выход и управление сессией',
      quitConfirmBody: 'Вы находитесь в главном меню IRONFALL. При необходимости можно сбросить локальный токен выжившего (новый старт на берегу) или закрыть окно.',
      resetSession: 'Сбросить токен персонажа',
      sessionCleared: 'Токен персонажа сброшен — при следующем входе будет создан новый профиль.',
      stayBtn: 'Вернуться в меню',
    },
  },
  en: {
    subtitle: 'MULTIPLAYER SURVIVAL FPS · OIL RIG UPDATE',
    nav: {
      play: 'PLAY GAME',
      news: 'NEWS',
      inventory: 'INVENTORY',
      store: 'ITEM STORE',
      workshop: 'WORKSHOP',
      options: 'OPTIONS',
      quit: 'QUIT',
    },
    play: {
      heading: 'JOIN SURVIVAL SERVER',
      nicknameLabel: 'Survivor Callsign',
      serverName: 'IRONFALL OFFICIAL · MAIN CLUSTER',
      mapSummary: '2600×2600m Island · 22 Monuments · Offshore Oil Rig · Full Loot PvP/PvE',
      connectBtn: 'CONNECT TO SERVER',
      activePreset: 'Active visual kit preset:',
    },
    news: {
      heading: 'PATCH NOTES: OIL RIG, MAIN MENU & F1 CONSOLE',
      items: [
        {
          tag: 'MONUMENT',
          title: 'Offshore Large Oil Rig (x: 1030, z: -880)',
          body: 'Full multi-deck oceanic platform with RIB boats on shore and dock, Deck 1 fuse breaker switch, Green/Blue/Red keycard puzzle rooms, Recycler, Heavy Locked Crate, stealth flank ladders, and CH-47 Transport Helicopter deploying Heavy Scientists.',
        },
        {
          tag: 'MENU & LOADER',
          title: 'Rust-Inspired Main Menu & Real 7-Stage Loader',
          body: 'Dark atmospheric compound backdrop, interactive RU/EN toggle, live Workshop craft cost calculator, 3D armor showcase, and real 7-stage progressive server loader with clean Cancel support.',
        },
        {
          tag: 'CONSOLE',
          title: 'F1 Developer & Server Admin Console',
          body: 'Press F1 anywhere to check ping/FPS, adjust graphics or bindings, or run authenticated server admin commands (admin.claim, admin.time, admin.weather, admin.respawn_resources, admin.logs).',
        },
      ],
    },
    loading: {
      title: 'LOADING',
      cancel: 'CANCEL',
      f1Hint: 'F1 — Developer Console · Click CANCEL to abort connection',
      stages: [
        '',
        'Connecting to server',
        'Receiving server welcome',
        'Building terrain chunks',
        'Spawning world objects & monuments',
        'Loading vehicles & 3D characters',
        'Compiling shaders & spatial audio',
        'Entering world',
      ],
    },
    pause: {
      quitToMenu: 'Main Menu',
      quitConfirmTitle: 'Session & Exit Options',
      quitConfirmBody: 'You are on the IRONFALL main menu. You can reset your saved survivor auth token to start fresh on the beach, or return to the lobby.',
      resetSession: 'Reset Survivor Session Token',
      sessionCleared: 'Local survivor token cleared — next join creates a fresh character session.',
      stayBtn: 'Back to Menu',
    },
  },
} as const;
