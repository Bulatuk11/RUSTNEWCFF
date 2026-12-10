export type SkinCategory =
  | 'weapon'
  | 'tool'
  | 'clothing'
  | 'armor'
  | 'backpack'
  | 'building'
  | 'other';

export type SkinPatternType =
  | 'solid'
  | 'camo'
  | 'tiger'
  | 'hex'
  | 'hazard'
  | 'fade'
  | 'carbon'
  | 'urban';

export interface SkinFinishConfig {
  baseColor: string;
  secondaryColor: string;
  accentColor: string;
  pattern: SkinPatternType;
  roughness: number;
  metalness: number;
  emissiveColor: string;
  emissiveIntensity: number;
  textureDataUrl?: string | null;
}

export interface WorkshopSkinDef {
  id: string;
  title: string;
  description: string;
  category: SkinCategory;
  targetItemId: string;
  authorToken: string;
  authorName: string;
  finish: SkinFinishConfig;
  published: boolean;
  likes: number;
  dislikes: number;
  favoritesCount: number;
  createdAt: number;
  updatedAt: number;
  userVote?: 1 | -1 | 0;
  isFavorited?: boolean;
  isOwned?: boolean;
}

export interface SkinTargetOption {
  id: string;
  label: string;
  category: SkinCategory;
}

export const SKIN_CATEGORIES: { id: SkinCategory; label: string }[] = [
  { id: 'weapon', label: 'Оружие' },
  { id: 'tool', label: 'Инструменты' },
  { id: 'clothing', label: 'Одежда' },
  { id: 'armor', label: 'Броня' },
  { id: 'backpack', label: 'Рюкзаки' },
  { id: 'building', label: 'Постройки' },
  { id: 'other', label: 'Разное' },
];

export const SKIN_PATTERNS: { id: SkinPatternType; label: string }[] = [
  { id: 'solid', label: 'Однотонный' },
  { id: 'camo', label: 'Камуфляж' },
  { id: 'tiger', label: 'Тигровый' },
  { id: 'hex', label: 'Гексагоны' },
  { id: 'hazard', label: 'Техно / Опасность' },
  { id: 'fade', label: 'Градиент' },
  { id: 'carbon', label: 'Карбон' },
  { id: 'urban', label: 'Городской' },
];

export const SKIN_TARGET_OPTIONS: SkinTargetOption[] = [
  // Weapons
  { id: 'assault_rifle', label: 'Штурмовая винтовка АК', category: 'weapon' },
  { id: 'lr300', label: 'Винтовка LR-300', category: 'weapon' },
  { id: 'semi_auto_rifle', label: 'Полуавтомат SAR', category: 'weapon' },
  { id: 'bolt_sniper', label: 'Снайперская винтовка', category: 'weapon' },
  { id: 'mp5', label: 'Пистолет-пулемёт MP5A4', category: 'weapon' },
  { id: 'smg', label: 'Пистолет-пулемёт ПП', category: 'weapon' },
  { id: 'pump_shotgun', label: 'Помповый дробовик', category: 'weapon' },
  { id: 'waterpipe_shotgun', label: 'Самопальный дробовик', category: 'weapon' },
  { id: 'm92_pistol', label: 'Пистолет M92', category: 'weapon' },
  { id: 'revolver', label: 'Револьвер', category: 'weapon' },
  { id: 'hunting_bow', label: 'Охотничий лук', category: 'weapon' },
  { id: 'crossbow', label: 'Арбалет', category: 'weapon' },
  { id: 'combat_knife', label: 'Боевой нож', category: 'weapon' },
  { id: 'spear', label: 'Деревянное копьё', category: 'weapon' },
  { id: 'rocket_launcher', label: 'Ракетная установка', category: 'weapon' },
  // Tools
  { id: 'rock', label: 'Камень выжившего', category: 'tool' },
  { id: 'stone_hatchet', label: 'Каменный топор', category: 'tool' },
  { id: 'stone_pickaxe', label: 'Каменная кирка', category: 'tool' },
  { id: 'metal_hatchet', label: 'Металлический топор', category: 'tool' },
  { id: 'metal_pickaxe', label: 'Металлическая кирка', category: 'tool' },
  { id: 'salvaged_axe', label: 'Самодельный топор', category: 'tool' },
  { id: 'salvaged_icepick', label: 'Ледоруб', category: 'tool' },
  { id: 'jackhammer', label: 'Отбойный инструмент', category: 'tool' },
  { id: 'bone_knife', label: 'Костяной нож', category: 'tool' },
  { id: 'hammer', label: 'Молоток строителя', category: 'tool' },
  // Clothing
  { id: 'burlap_clothes', label: 'Одежда из мешковины', category: 'clothing' },
  { id: 'burlap_trousers', label: 'Штаны выжившего', category: 'clothing' },
  { id: 'burlap_headwrap', label: 'Повязка из мешковины', category: 'clothing' },
  { id: 'bandana_mask', label: 'Бандана', category: 'clothing' },
  { id: 'leather_boots', label: 'Кожаные сапоги', category: 'clothing' },
  { id: 'tactical_gloves', label: 'Тактические перчатки', category: 'clothing' },
  { id: 'arm_guards', label: 'Кожаные наручи', category: 'clothing' },
  // Armor
  { id: 'wood_armor', label: 'Деревянная броня', category: 'armor' },
  { id: 'roadsign_armor', label: 'Металлическая броня', category: 'armor' },
  { id: 'metal_chestplate', label: 'Нагрудник МВК', category: 'armor' },
  { id: 'heavy_armor', label: 'Тяжёлая броня', category: 'armor' },
  { id: 'hazmat_suit', label: 'Костюм Hazmat', category: 'armor' },
  { id: 'coffee_can_helmet', label: 'Шлем из банки', category: 'armor' },
  { id: 'metal_facemask', label: 'Стальная маска МВК', category: 'armor' },
  { id: 'roadsign_kilt', label: 'Стальной килт', category: 'armor' },
  { id: 'respirator_mask', label: 'Респиратор', category: 'armor' },
  // Backpacks
  { id: 'tactical_backpack', label: 'Тактический рюкзак', category: 'backpack' },
  // Building
  { id: 'door', label: 'Дверь', category: 'building' },
  { id: 'double_door', label: 'Двойная дверь', category: 'building' },
  { id: 'wall', label: 'Стена', category: 'building' },
  { id: 'foundation', label: 'Фундамент', category: 'building' },
  { id: 'wood_chest', label: 'Ящик для хранения', category: 'building' },
  { id: 'furnace', label: 'Плавильная печь', category: 'building' },
  { id: 'sleeping_bag', label: 'Спальный мешок', category: 'building' },
  // Other
  { id: 'c4_charge', label: 'Заряд C4', category: 'other' },
  { id: 'satchel_charge', label: 'Связка взрывчатки', category: 'other' },
  { id: 'medical_syringe', label: 'Медицинский шприц', category: 'other' },
  { id: 'building_plan', label: 'План строительства', category: 'other' },
];

export function getSkinCategoryForTarget(targetId: string): SkinCategory {
  const match = SKIN_TARGET_OPTIONS.find((o) => o.id === targetId);
  return match ? match.category : 'other';
}

export function getSkinTargetLabel(targetId: string): string {
  const match = SKIN_TARGET_OPTIONS.find((o) => o.id === targetId);
  return match ? match.label : targetId;
}

const MAX_TEXTURE_DATA_URL_CHARS = 480_000; // ~350KB base64 image

export function validateSkinTextureDataUrl(raw: unknown): { ok: boolean; value: string | null; error?: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, value: null, error: 'Некорректный формат текстуры.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length > MAX_TEXTURE_DATA_URL_CHARS) {
    return { ok: false, value: null, error: 'Размер текстуры не должен превышать 350 КБ.' };
  }
  const allowed = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;
  if (!allowed.test(trimmed)) {
    return { ok: false, value: null, error: 'Разрешены только PNG, JPG или WebP изображения.' };
  }
  return { ok: true, value: trimmed };
}

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

export function clampFinish(raw: Partial<SkinFinishConfig> | undefined): SkinFinishConfig {
  const validPatterns: SkinPatternType[] = ['solid', 'camo', 'tiger', 'hex', 'hazard', 'fade', 'carbon', 'urban'];
  const pattern = raw?.pattern && validPatterns.includes(raw.pattern) ? raw.pattern : 'solid';
  const roughness = typeof raw?.roughness === 'number' && Number.isFinite(raw.roughness)
    ? Math.max(0.05, Math.min(1, raw.roughness))
    : 0.48;
  const metalness = typeof raw?.metalness === 'number' && Number.isFinite(raw.metalness)
    ? Math.max(0, Math.min(1, raw.metalness))
    : 0.35;
  const emissiveIntensity = typeof raw?.emissiveIntensity === 'number' && Number.isFinite(raw.emissiveIntensity)
    ? Math.max(0, Math.min(2.5, raw.emissiveIntensity))
    : 0;
  const texCheck = validateSkinTextureDataUrl(raw?.textureDataUrl ?? null);
  return {
    baseColor: sanitizeHexColor(raw?.baseColor, '#2e353d'),
    secondaryColor: sanitizeHexColor(raw?.secondaryColor, '#8f341c'),
    accentColor: sanitizeHexColor(raw?.accentColor, '#e07a32'),
    pattern,
    roughness,
    metalness,
    emissiveColor: sanitizeHexColor(raw?.emissiveColor, '#000000'),
    emissiveIntensity,
    textureDataUrl: texCheck.ok ? texCheck.value : null,
  };
}

export const DEFAULT_WORKSHOP_SKINS: WorkshopSkinDef[] = [
  {
    id: 'skin-ak-crimson-ember',
    title: 'Багровый Пепел',
    description: 'Тактическое покрытие для АК с тигровыми полосами и тлеющими оранжевыми акцентами.',
    category: 'weapon',
    targetItemId: 'assault_rifle',
    authorToken: 'system',
    authorName: 'IRONFALL Workshop',
    finish: {
      baseColor: '#1f2329',
      secondaryColor: '#7a2016',
      accentColor: '#e85d22',
      pattern: 'tiger',
      roughness: 0.34,
      metalness: 0.65,
      emissiveColor: '#ff5511',
      emissiveIntensity: 0.35,
      textureDataUrl: null,
    },
    published: true,
    likes: 42,
    dislikes: 2,
    favoritesCount: 19,
    createdAt: 1730000000000,
    updatedAt: 1730000000000,
  },
  {
    id: 'skin-lr300-cyber-hex',
    title: 'Неон Гексагон',
    description: 'Карбоново-гексагональный камуфляж с бирюзовой подсветкой прицельной планки.',
    category: 'weapon',
    targetItemId: 'lr300',
    authorToken: 'system',
    authorName: 'IRONFALL Workshop',
    finish: {
      baseColor: '#121820',
      secondaryColor: '#1e3547',
      accentColor: '#2de2e6',
      pattern: 'hex',
      roughness: 0.25,
      metalness: 0.78,
      emissiveColor: '#18c8d8',
      emissiveIntensity: 0.45,
      textureDataUrl: null,
    },
    published: true,
    likes: 37,
    dislikes: 1,
    favoritesCount: 15,
    createdAt: 1730000100000,
    updatedAt: 1730000100000,
  },
  {
    id: 'skin-hatchet-hazard',
    title: 'Индустриальный Лесоруб',
    description: 'Промышленный топор с предупреждающей жёлто-чёрной разметкой.',
    category: 'tool',
    targetItemId: 'metal_hatchet',
    authorToken: 'system',
    authorName: 'IRONFALL Workshop',
    finish: {
      baseColor: '#2a2c30',
      secondaryColor: '#d99616',
      accentColor: '#f2b705',
      pattern: 'hazard',
      roughness: 0.42,
      metalness: 0.68,
      emissiveColor: '#000000',
      emissiveIntensity: 0,
      textureDataUrl: null,
    },
    published: true,
    likes: 28,
    dislikes: 3,
    favoritesCount: 11,
    createdAt: 1730000200000,
    updatedAt: 1730000200000,
  },
  {
    id: 'skin-armor-arctic-camo',
    title: 'Арктический Страж',
    description: 'Снежный тактический камуфляж для стального нагрудника МВК.',
    category: 'armor',
    targetItemId: 'metal_chestplate',
    authorToken: 'system',
    authorName: 'IRONFALL Workshop',
    finish: {
      baseColor: '#d5dde3',
      secondaryColor: '#5c6b78',
      accentColor: '#2f3d4a',
      pattern: 'camo',
      roughness: 0.52,
      metalness: 0.55,
      emissiveColor: '#000000',
      emissiveIntensity: 0,
      textureDataUrl: null,
    },
    published: true,
    likes: 31,
    dislikes: 2,
    favoritesCount: 14,
    createdAt: 1730000300000,
    updatedAt: 1730000300000,
  },
  {
    id: 'skin-backpack-urban',
    title: 'Городской Рейнджер',
    description: 'Тёмный городской узор для тактического рюкзака.',
    category: 'backpack',
    targetItemId: 'tactical_backpack',
    authorToken: 'system',
    authorName: 'IRONFALL Workshop',
    finish: {
      baseColor: '#23262b',
      secondaryColor: '#414852',
      accentColor: '#9e532b',
      pattern: 'urban',
      roughness: 0.72,
      metalness: 0.14,
      emissiveColor: '#000000',
      emissiveIntensity: 0,
      textureDataUrl: null,
    },
    published: true,
    likes: 24,
    dislikes: 1,
    favoritesCount: 10,
    createdAt: 1730000400000,
    updatedAt: 1730000400000,
  },
  {
    id: 'skin-door-bunker-steel',
    title: 'Бункерная Бронедверь',
    description: 'Тяжёлая бункерная облицовка для дверей базы с технической полосой.',
    category: 'building',
    targetItemId: 'door',
    authorToken: 'system',
    authorName: 'IRONFALL Workshop',
    finish: {
      baseColor: '#2c333a',
      secondaryColor: '#9e471a',
      accentColor: '#e08b26',
      pattern: 'hazard',
      roughness: 0.45,
      metalness: 0.72,
      emissiveColor: '#000000',
      emissiveIntensity: 0,
      textureDataUrl: null,
    },
    published: true,
    likes: 33,
    dislikes: 0,
    favoritesCount: 18,
    createdAt: 1730000500000,
    updatedAt: 1730000500000,
  },
];
