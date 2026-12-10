import React, { useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  Heart,
  Lock,
  PackageCheck,
  Plus,
  Search,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  clampFinish,
  getSkinCategoryForTarget,
  getSkinTargetLabel,
  SKIN_CATEGORIES,
  SKIN_PATTERNS,
  SKIN_TARGET_OPTIONS,
  validateSkinTextureDataUrl,
  type SkinCategory,
  type SkinFinishConfig,
  type SkinPatternType,
  type WorkshopSkinDef,
} from '../shared/skins.ts';
import type { CharacterModelId } from '../shared/types.ts';
import { WorkshopPreview3D } from './WorkshopPreview3D.tsx';

interface WorkshopModalProps {
  open: boolean;
  onClose: () => void;
  playerToken: string;
  playerName: string;
  characterId?: CharacterModelId;
  skins: WorkshopSkinDef[];
  canCreateSkins: boolean;
  equippedSkins: Record<string, string>;
  onVote: (skinId: string, vote: 1 | -1 | 0) => void;
  onToggleFavorite: (skinId: string) => void;
  onCollect: (skinId: string) => void;
  onEquipSkin: (targetItemId: string, skinId: string | null) => void;
  onSaveSkin: (payload: {
    id?: string;
    title: string;
    description: string;
    targetItemId: string;
    finish: SkinFinishConfig;
    published: boolean;
  }) => Promise<{ ok: boolean; error?: string; skin?: WorkshopSkinDef }> | void;
  onDeleteSkin: (skinId: string) => void;
}

const DEFAULT_STUDIO_FINISH: SkinFinishConfig = {
  baseColor: '#222831',
  secondaryColor: '#9c361c',
  accentColor: '#e87a24',
  pattern: 'tiger',
  roughness: 0.36,
  metalness: 0.62,
  emissiveColor: '#000000',
  emissiveIntensity: 0,
  textureDataUrl: null,
};

export const WorkshopModal: React.FC<WorkshopModalProps> = ({
  open,
  onClose,
  playerToken,
  characterId,
  skins,
  canCreateSkins,
  equippedSkins,
  onVote,
  onToggleFavorite,
  onCollect,
  onEquipSkin,
  onSaveSkin,
  onDeleteSkin,
}) => {
  const [tab, setTab] = useState<'browse' | 'favorites' | 'mine' | 'studio'>('browse');
  const [catFilter, setCatFilter] = useState<'all' | SkinCategory>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'popular' | 'newest' | 'favorites'>('popular');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Studio form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('Мой тактический скин');
  const [description, setDescription] = useState('');
  const [targetItemId, setTargetItemId] = useState('assault_rifle');
  const [finish, setFinish] = useState<SkinFinishConfig>({ ...DEFAULT_STUDIO_FINISH });
  const [studioStatus, setStudioStatus] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const visibleSkins = useMemo(() => {
    let list = skins.filter((s) => {
      if (tab === 'browse') return s.published;
      if (tab === 'favorites') return Boolean(s.isFavorited);
      if (tab === 'mine') return s.authorToken === playerToken || s.authorToken === 'system' || Boolean(s.isOwned);
      return true;
    });

    if (catFilter !== 'all') {
      list = list.filter((s) => s.category === catFilter);
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.authorName.toLowerCase().includes(q) ||
          getSkinTargetLabel(s.targetItemId).toLowerCase().includes(q),
      );
    }

    return [...list].sort((a, b) => {
      if (sortBy === 'newest') return b.createdAt - a.createdAt;
      if (sortBy === 'favorites') return b.favoritesCount - a.favoritesCount || b.likes - a.likes;
      return b.likes - b.dislikes - (a.likes - a.dislikes) || b.favoritesCount - a.favoritesCount;
    });
  }, [skins, tab, catFilter, search, sortBy, playerToken]);

  const activeSkin = useMemo(
    () => visibleSkins.find((s) => s.id === selectedId) || visibleSkins[0] || skins[0] || null,
    [visibleSkins, selectedId, skins],
  );

  if (!open) return null;

  const startEditSkin = (sk: WorkshopSkinDef) => {
    setEditingId(sk.id);
    setTitle(sk.title);
    setDescription(sk.description);
    setTargetItemId(sk.targetItemId);
    setFinish({ ...sk.finish });
    setStudioStatus(null);
    setTab('studio');
  };

  const resetStudio = () => {
    setEditingId(null);
    setTitle('Новый скин');
    setDescription('');
    setTargetItemId('assault_rifle');
    setFinish({ ...DEFAULT_STUDIO_FINISH });
    setStudioStatus(null);
  };

  const handleTextureFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 360_000) {
      setStudioStatus({ tone: 'err', text: 'Файл слишком большой. Максимум 350 КБ.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      const check = validateSkinTextureDataUrl(url);
      if (!check.ok) {
        setStudioStatus({ tone: 'err', text: check.error || 'Некорректная текстура.' });
        return;
      }
      setFinish((prev) => ({ ...prev, textureDataUrl: check.value }));
      setStudioStatus({ tone: 'ok', text: 'Пользовательская текстура загружена.' });
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitStudio = async (published: boolean) => {
    if (!canCreateSkins || saving) return;
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      setStudioStatus({ tone: 'err', text: 'Введите название скина (минимум 2 символа).' });
      return;
    }
    setSaving(true);
    setStudioStatus(null);
    try {
      const res = await onSaveSkin({
        id: editingId || undefined,
        title: cleanTitle,
        description: description.trim(),
        targetItemId,
        finish: clampFinish(finish),
        published,
      });
      if (res && !res.ok) {
        setStudioStatus({ tone: 'err', text: res.error || 'Не удалось сохранить скин.' });
      } else {
        if (res?.skin) {
          setEditingId(res.skin.id);
          setSelectedId(res.skin.id);
        }
        setStudioStatus({
          tone: 'ok',
          text: published ? 'Скин опубликован в Мастерскую!' : 'Черновик сохранён в «Мои скины».',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-3 sm:p-5">
      <div className="w-full max-w-[1360px] h-[90vh] bg-[#121418] border border-zinc-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Rust Header */}
        <div className="px-5 py-3 bg-[#181b20] border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Wrench className="w-5 h-5 text-[#cd412b]" />
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold tracking-wider uppercase text-zinc-100">
                МАСТЕРСКАЯ СКИНОВ CASE SURVIVAL
              </h2>
              <div className="text-[11px] text-zinc-400">
                3D-просмотр · Оценка сообщества · Добавление в коллекцию инвентаря
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                ['browse', 'Обзор'],
                ['favorites', 'Избранное'],
                ['mine', 'Мои скины'],
                ['studio', 'Студия создания'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`px-3 py-1.5 text-xs font-display font-bold tracking-wider uppercase cursor-pointer transition-colors ${
                  tab === k
                    ? 'bg-[#cd412b] text-white'
                    : 'bg-[#20242b] text-zinc-300 hover:bg-[#2a2f38]'
                }`}
              >
                {lbl}
              </button>
            ))}

            <button
              type="button"
              onClick={onClose}
              className="ml-2 px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 flex items-center gap-1 cursor-pointer"
            >
              <X className="w-4 h-4" /> Закрыть
            </button>
          </div>
        </div>

        {/* Body */}
        {tab === 'studio' ? (
          <div className="flex-1 overflow-y-auto p-5">
            {!canCreateSkins ? (
              <div className="max-w-xl mx-auto mt-10 p-6 bg-[#171a20] border border-zinc-800 text-center space-y-3">
                <Lock className="w-10 h-10 text-[#cd412b] mx-auto" />
                <h3 className="font-display text-lg font-bold text-zinc-100 uppercase tracking-wide">
                  Доступ к созданию скинов ограничен
                </h3>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Обычные игроки могут просматривать Мастерскую, оценивать работы, добавлять скины в избранное и
                  использовать их в игре. Для создания собственных скинов требуется разрешение создателя от
                  администратора сервера.
                </p>
                <div className="p-3 bg-[#101216] border border-zinc-800 text-[11px] font-mono-num text-zinc-300">
                  Команда администратора в консоли F1: admin.grant_skin_creator &lt;имя_или_id&gt;
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Left: Live 3D Stage */}
                <div className="lg:col-span-6 space-y-3">
                  <WorkshopPreview3D
                    targetItemId={targetItemId}
                    category={getSkinCategoryForTarget(targetItemId)}
                    finish={finish}
                    characterId={characterId}
                    heightClass="h-[440px]"
                  />
                  <div className="p-3 bg-[#16191f] border border-zinc-800 flex items-center justify-between text-xs text-zinc-300">
                    <span>
                      Модель: <strong className="text-white">{getSkinTargetLabel(targetItemId)}</strong>
                    </span>
                    <span className="text-zinc-400">
                      Паттерн: {SKIN_PATTERNS.find((p) => p.id === finish.pattern)?.label}
                    </span>
                  </div>
                </div>

                {/* Right: Studio Controls */}
                <div className="lg:col-span-6 bg-[#16191f] border border-zinc-800 p-4 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold uppercase tracking-wider text-zinc-100">
                      {editingId ? 'Редактирование скина' : 'Создание нового скина'}
                    </h3>
                    {editingId && (
                      <button
                        type="button"
                        onClick={resetStudio}
                        className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" /> Новый скин
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Название скина</label>
                      <input
                        value={title}
                        onChange={(e) => setTitle(e.target.value.slice(0, 48))}
                        className="w-full px-3 py-1.5 bg-[#0f1116] border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-[#cd412b]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Предмет / Постройка</label>
                      <select
                        value={targetItemId}
                        onChange={(e) => setTargetItemId(e.target.value)}
                        className="w-full px-3 py-1.5 bg-[#0f1116] border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-[#cd412b]"
                      >
                        {SKIN_CATEGORIES.map((cat) => (
                          <optgroup key={cat.id} label={cat.label}>
                            {SKIN_TARGET_OPTIONS.filter((o) => o.category === cat.id).map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">Описание</label>
                    <input
                      value={description}
                      onChange={(e) => setDescription(e.target.value.slice(0, 220))}
                      placeholder="Краткое описание концепта и материалов..."
                      className="w-full px-3 py-1.5 bg-[#0f1116] border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-[#cd412b]"
                    />
                  </div>

                  {/* Colors */}
                  <div className="grid grid-cols-3 gap-2.5">
                    {(
                      [
                        ['baseColor', 'Основной цвет'],
                        ['secondaryColor', 'Вторичный'],
                        ['accentColor', 'Акцентный'],
                      ] as const
                    ).map(([field, label]) => (
                      <label key={field} className="block bg-[#101217] border border-zinc-800 p-2 cursor-pointer">
                        <span className="block text-[10px] text-zinc-400 mb-1">{label}</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={finish[field]}
                            onChange={(e) => setFinish((p) => ({ ...p, [field]: e.target.value }))}
                            className="w-7 h-6 bg-transparent border-0 p-0 cursor-pointer"
                          />
                          <span className="font-mono-num text-[11px] text-zinc-200 uppercase">
                            {finish[field]}
                          </span>
                        </div>
                      </label>
                    ))}
                  </div>

                  {/* Pattern */}
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1.5">Паттерн покрытия</label>
                    <div className="grid grid-cols-4 gap-1.5">
                      {SKIN_PATTERNS.map((pat) => (
                        <button
                          key={pat.id}
                          type="button"
                          onClick={() => setFinish((p) => ({ ...p, pattern: pat.id as SkinPatternType }))}
                          className={`px-2 py-1.5 text-[11px] border cursor-pointer transition-colors ${
                            finish.pattern === pat.id
                              ? 'border-[#cd412b] bg-[#cd412b]/20 text-white font-semibold'
                              : 'border-zinc-800 bg-[#101217] text-zinc-300 hover:border-zinc-600'
                          }`}
                        >
                          {pat.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* PBR Sliders */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Шероховатость (Roughness)</span>
                        <span className="font-mono-num text-zinc-200">{finish.roughness.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.05"
                        max="1"
                        step="0.02"
                        value={finish.roughness}
                        onChange={(e) => setFinish((p) => ({ ...p, roughness: Number(e.target.value) }))}
                        className="w-full accent-[#cd412b]"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Металличность (Metalness)</span>
                        <span className="font-mono-num text-zinc-200">{finish.metalness.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.02"
                        value={finish.metalness}
                        onChange={(e) => setFinish((p) => ({ ...p, metalness: Number(e.target.value) }))}
                        className="w-full accent-[#cd412b]"
                      />
                    </div>
                  </div>

                  {/* Emissive + Custom Texture */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                    <div className="bg-[#101217] border border-zinc-800 p-2">
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Свечение (Emissive)</span>
                        <span className="font-mono-num text-zinc-200">{finish.emissiveIntensity.toFixed(2)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={finish.emissiveColor}
                          onChange={(e) => setFinish((p) => ({ ...p, emissiveColor: e.target.value }))}
                          className="w-7 h-6 bg-transparent border-0 p-0 cursor-pointer shrink-0"
                        />
                        <input
                          type="range"
                          min="0"
                          max="1.5"
                          step="0.05"
                          value={finish.emissiveIntensity}
                          onChange={(e) => setFinish((p) => ({ ...p, emissiveIntensity: Number(e.target.value) }))}
                          className="w-full accent-[#cd412b]"
                        />
                      </div>
                    </div>

                    <div className="bg-[#101217] border border-zinc-800 p-2 flex items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-xs text-zinc-200 cursor-pointer hover:text-white">
                        <Upload className="w-3.5 h-3.5 text-[#cd412b]" />
                        <span>{finish.textureDataUrl ? 'Заменить текстуру' : 'Текстура PNG/WebP'}</span>
                        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleTextureFile} className="hidden" />
                      </label>
                      {finish.textureDataUrl && (
                        <button
                          type="button"
                          onClick={() => setFinish((p) => ({ ...p, textureDataUrl: null }))}
                          className="px-2 py-0.5 bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300 cursor-pointer"
                        >
                          Сброс
                        </button>
                      )}
                    </div>
                  </div>

                  {studioStatus && (
                    <div
                      className={`px-3 py-2 text-xs border ${
                        studioStatus.tone === 'ok'
                          ? 'bg-emerald-950/50 border-emerald-700/70 text-emerald-300'
                          : 'bg-rose-950/50 border-rose-700/70 text-rose-300'
                      }`}
                    >
                      {studioStatus.text}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSubmitStudio(false)}
                      className="flex-1 py-2 bg-[#232730] hover:bg-[#2d323e] border border-zinc-700 text-xs font-display font-bold uppercase tracking-wider text-zinc-100 cursor-pointer disabled:opacity-50"
                    >
                      Сохранить черновик
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSubmitStudio(true)}
                      className="flex-1 py-2 bg-[#cd412b] hover:bg-[#dc4b34] text-xs font-display font-bold uppercase tracking-wider text-white cursor-pointer disabled:opacity-50"
                    >
                      Опубликовать в Мастерскую
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
            {/* Left Catalog */}
            <div className="lg:col-span-7 border-r border-zinc-800 flex flex-col min-h-0">
              {/* Filter bar */}
              <div className="p-3 bg-[#15181e] border-b border-zinc-800 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Поиск по названию, автору или предмету..."
                      className="w-full pl-8 pr-3 py-1.5 bg-[#0e1014] border border-zinc-700 text-xs text-zinc-100 focus:outline-none focus:border-[#cd412b]"
                    />
                  </div>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'popular' | 'newest' | 'favorites')}
                    className="px-2.5 py-1.5 bg-[#0e1014] border border-zinc-700 text-xs text-zinc-200 focus:outline-none"
                  >
                    <option value="popular">По рейтингу</option>
                    <option value="favorites">По избранному</option>
                    <option value="newest">Сначала новые</option>
                  </select>
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setCatFilter('all')}
                    className={`px-2.5 py-1 text-[11px] whitespace-nowrap cursor-pointer ${
                      catFilter === 'all' ? 'bg-zinc-200 text-zinc-950 font-semibold' : 'bg-[#1e222a] text-zinc-300 hover:bg-[#272c36]'
                    }`}
                  >
                    Все категории
                  </button>
                  {SKIN_CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCatFilter(c.id)}
                      className={`px-2.5 py-1 text-[11px] whitespace-nowrap cursor-pointer ${
                        catFilter === c.id ? 'bg-zinc-200 text-zinc-950 font-semibold' : 'bg-[#1e222a] text-zinc-300 hover:bg-[#272c36]'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Cards Grid */}
              <div className="flex-1 overflow-y-auto p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 content-start">
                {visibleSkins.length === 0 ? (
                  <div className="col-span-full py-12 text-center text-xs text-zinc-500">
                    В этой категории пока нет скинов.
                  </div>
                ) : (
                  visibleSkins.map((sk) => {
                    const isSelected = activeSkin?.id === sk.id;
                    const isEquipped = equippedSkins[sk.targetItemId] === sk.id;
                    return (
                      <button
                        key={sk.id}
                        type="button"
                        onClick={() => setSelectedId(sk.id)}
                        className={`text-left p-3 border transition-colors cursor-pointer flex gap-3 items-start ${
                          isSelected
                            ? 'border-[#cd412b] bg-[#20242c]'
                            : 'border-zinc-800 bg-[#171a20] hover:border-zinc-600'
                        }`}
                      >
                        {/* Material Swatch */}
                        <div
                          className="w-12 h-12 shrink-0 border border-white/15 relative"
                          style={{
                            background: `linear-gradient(135deg, ${sk.finish.baseColor} 0%, ${sk.finish.secondaryColor} 65%, ${sk.finish.accentColor} 100%)`,
                          }}
                        >
                          {sk.finish.emissiveIntensity > 0.05 && (
                            <span
                              className="absolute bottom-1 right-1 w-2 h-2"
                              style={{ backgroundColor: sk.finish.emissiveColor }}
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-zinc-100 truncate">{sk.title}</span>
                            {isEquipped && (
                              <span className="px-1.5 py-0.5 text-[10px] bg-emerald-700/80 text-white shrink-0">
                                Надето
                              </span>
                            )}
                            {!sk.published && (
                              <span className="px-1.5 py-0.5 text-[10px] bg-amber-700/70 text-white shrink-0">
                                Черновик
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                            {getSkinTargetLabel(sk.targetItemId)}
                          </div>
                          <div className="flex items-center justify-between text-[11px] font-mono-num text-zinc-400 mt-1.5">
                            <span className="truncate">{sk.authorName}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="flex items-center gap-0.5 text-emerald-400">
                                <ThumbsUp className="w-3 h-3" /> {sk.likes}
                              </span>
                              <span className="flex items-center gap-0.5 text-amber-400">
                                <Heart className="w-3 h-3" /> {sk.favoritesCount}
                              </span>
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right 3D Inspector */}
            <div className="lg:col-span-5 bg-[#14171c] p-4 flex flex-col gap-3 overflow-y-auto">
              {activeSkin ? (
                <>
                  <WorkshopPreview3D
                    targetItemId={activeSkin.targetItemId}
                    category={activeSkin.category}
                    finish={activeSkin.finish}
                    characterId={characterId}
                    heightClass="h-72 sm:h-80"
                  />

                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-base font-bold text-zinc-100">{activeSkin.title}</h3>
                        <div className="text-xs text-zinc-400">
                          {getSkinTargetLabel(activeSkin.targetItemId)} · Автор:{' '}
                          <span className="text-zinc-200">{activeSkin.authorName}</span>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 text-[10px] uppercase tracking-wider bg-zinc-800 text-zinc-300 border border-zinc-700">
                        {SKIN_CATEGORIES.find((c) => c.id === activeSkin.category)?.label}
                      </span>
                    </div>

                    {activeSkin.description && (
                      <p className="text-xs text-zinc-300 leading-relaxed">{activeSkin.description}</p>
                    )}

                    {/* Votes & Favorites */}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onVote(activeSkin.id, activeSkin.userVote === 1 ? 0 : 1)}
                        className={`px-3 py-1.5 border text-xs flex items-center gap-1.5 cursor-pointer ${
                          activeSkin.userVote === 1
                            ? 'border-emerald-500 bg-emerald-950/60 text-emerald-300'
                            : 'border-zinc-700 bg-[#1a1d24] text-zinc-200 hover:border-zinc-500'
                        }`}
                      >
                        <ThumbsUp className="w-3.5 h-3.5" /> {activeSkin.likes}
                      </button>

                      <button
                        type="button"
                        onClick={() => onVote(activeSkin.id, activeSkin.userVote === -1 ? 0 : -1)}
                        className={`px-3 py-1.5 border text-xs flex items-center gap-1.5 cursor-pointer ${
                          activeSkin.userVote === -1
                            ? 'border-rose-500 bg-rose-950/60 text-rose-300'
                            : 'border-zinc-700 bg-[#1a1d24] text-zinc-200 hover:border-zinc-500'
                        }`}
                      >
                        <ThumbsDown className="w-3.5 h-3.5" /> {activeSkin.dislikes}
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleFavorite(activeSkin.id)}
                        className={`px-3 py-1.5 border text-xs flex items-center gap-1.5 cursor-pointer ${
                          activeSkin.isFavorited
                            ? 'border-amber-500 bg-amber-950/50 text-amber-300'
                            : 'border-zinc-700 bg-[#1a1d24] text-zinc-200 hover:border-zinc-500'
                        }`}
                      >
                        <Heart className="w-3.5 h-3.5" /> В избранное ({activeSkin.favoritesCount})
                      </button>
                    </div>

                    {/* Collect & Equip Actions */}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {!(activeSkin.isOwned || activeSkin.authorToken === 'system' || activeSkin.authorToken === playerToken) ? (
                        <button
                          type="button"
                          onClick={() => onCollect(activeSkin.id)}
                          className="flex-1 py-2 bg-[#2a5c3a] hover:bg-[#326e45] text-xs font-display font-bold uppercase tracking-wider text-white flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <PackageCheck className="w-4 h-4" /> Добавить в инвентарь
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            onEquipSkin(
                              activeSkin.targetItemId,
                              equippedSkins[activeSkin.targetItemId] === activeSkin.id ? null : activeSkin.id,
                            )
                          }
                          className={`flex-1 py-2 text-xs font-display font-bold uppercase tracking-wider text-white flex items-center justify-center gap-1.5 cursor-pointer ${
                            equippedSkins[activeSkin.targetItemId] === activeSkin.id
                              ? 'bg-zinc-700 hover:bg-zinc-600'
                              : 'bg-[#cd412b] hover:bg-[#df4d36]'
                          }`}
                        >
                          {equippedSkins[activeSkin.targetItemId] === activeSkin.id ? (
                            <>
                              <Check className="w-4 h-4" /> Снять скин
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-4 h-4" /> Применить скин
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Author Edit / Delete */}
                    {canCreateSkins && activeSkin.authorToken === playerToken && (
                      <div className="flex gap-2 pt-2 border-t border-zinc-800">
                        <button
                          type="button"
                          onClick={() => startEditSkin(activeSkin)}
                          className="flex-1 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" /> Редактировать
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSkin(activeSkin.id)}
                          className="px-3 py-1.5 bg-rose-950/70 hover:bg-rose-900 text-xs text-rose-200 flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Удалить
                        </button>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-xs text-zinc-500">
                  Выберите скин из каталога слева для 3D-просмотра.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
