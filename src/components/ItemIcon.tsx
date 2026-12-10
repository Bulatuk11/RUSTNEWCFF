import React, { useState } from 'react';
import type { ItemRarity } from '../shared/types.ts';

export const RARITY_BORDER: Record<ItemRarity, string> = {
  common: 'border-zinc-700',
  uncommon: 'border-emerald-600/70',
  rare: 'border-sky-500/80',
  epic: 'border-amber-500/80',
  legendary: 'border-rose-500/90',
};

export const RARITY_TEXT: Record<ItemRarity, string> = {
  common: 'text-zinc-200',
  uncommon: 'text-emerald-400',
  rare: 'text-sky-400',
  epic: 'text-amber-400',
  legendary: 'text-rose-400',
};

export const RARITY_LABELS: Record<ItemRarity, string> = {
  common: 'Обычный',
  uncommon: 'Необычный',
  rare: 'Редкий',
  epic: 'Эпический',
  legendary: 'Легендарный',
};

export const ItemIcon: React.FC<{ iconKey: string; alt?: string; className?: string }> = ({
  iconKey,
  alt,
  className = 'w-6 h-6',
}) => {
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const safeKey = (iconKey || '_fallback').replace(/[^a-zA-Z0-9_-]/g, '');
  const src = failedKey === safeKey ? '/assets/icons/_fallback.svg' : `/assets/icons/${safeKey || '_fallback'}.svg`;

  return (
    <img
      src={src}
      alt={alt || iconKey || 'item'}
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => {
        if (failedKey !== safeKey) setFailedKey(safeKey);
      }}
      className={`object-contain select-none pointer-events-none ${className}`}
    />
  );
};
