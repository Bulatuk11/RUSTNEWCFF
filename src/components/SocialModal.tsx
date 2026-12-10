import React, { useState } from 'react';
import { X, Users, Trophy, ShieldAlert, UserPlus, Award, CheckCircle2, UserMinus } from 'lucide-react';
import { ACHIEVEMENTS } from '../shared/items.ts';
import type { BaseLogEntry, ClanInfo, LeaderboardEntry, SelfPlayerState } from '../shared/types.ts';

interface SocialModalProps {
  self: SelfPlayerState;
  players: { id: string; name: string; clanTag: string | null; online: boolean; level?: number }[];
  clan: ClanInfo | null;
  invites: { clanId: string; clanName: string; clanTag: string }[];
  leaderboard: LeaderboardEntry[];
  baseLogs: BaseLogEntry[];
  onClose: () => void;
  onClanAction: (
    action: 'create' | 'invite' | 'join' | 'leave' | 'kick',
    payload?: { name?: string; tag?: string; targetPlayerId?: string },
  ) => void;
  onFriendToggle: (targetPlayerId: string) => void;
}

export const SocialModal: React.FC<SocialModalProps> = ({
  self,
  players,
  clan,
  invites,
  leaderboard,
  baseLogs,
  onClose,
  onClanAction,
  onFriendToggle,
}) => {
  const [tab, setTab] = useState<'players' | 'clan' | 'progress' | 'leaders' | 'logs'>('players');
  const [clanName, setClanName] = useState('');
  const [clanTag, setClanTag] = useState('');

  const xpPct = Math.max(0, Math.min(100, Math.round(((self.xp || 0) / Math.max(1, self.xpNext || 100)) * 100)));
  const isLeader = clan?.leaderId === self.id;

  return (
    <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl bg-zinc-950 border border-zinc-800 rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[86vh]">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-zinc-800 bg-zinc-900/70">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              ['players', `Игроки (${players.length})`, Users],
              ['clan', 'Клан', UserPlus],
              ['progress', `Прогресс · Ур.${self.level || 1}`, Award],
              ['leaders', 'Рейтинг', Trophy],
              ['logs', 'Логи базы', ShieldAlert],
            ].map(([id, label, Icon]: any) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap ${
                  tab === id ? 'bg-amber-600 text-zinc-950' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </button>
            ))}
          </div>
          <button onClick={onClose} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 flex items-center gap-1">
            <X className="w-4 h-4" /> Закрыть (P)
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {tab === 'players' && (
            <div className="space-y-2">
              {players.map((p) => {
                const isFriend = self.friends.includes(p.id);
                return (
                  <div key={p.id} className="flex items-center justify-between p-3 rounded border border-zinc-800 bg-zinc-900/50">
                    <div className="text-sm font-medium text-zinc-100 flex items-center gap-2">
                      <span>
                        {p.clanTag ? <span className="text-amber-400 mr-1.5">[{p.clanTag}]</span> : null}
                        {p.name}
                      </span>
                      {p.level ? <span className="text-xs text-zinc-400 font-mono-num">Ур.{p.level}</span> : null}
                      {p.id === self.id && <span className="text-xs text-sky-400">(Вы)</span>}
                    </div>
                    {p.id !== self.id && (
                      <div className="flex gap-2">
                        <button
                          onClick={() => onFriendToggle(p.id)}
                          className={`px-2.5 py-1 rounded text-xs font-medium ${
                            isFriend ? 'bg-emerald-700 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
                          }`}
                        >
                          {isFriend ? 'В друзьях' : 'Добавить в друзья'}
                        </button>
                        {clan && (
                          <button
                            onClick={() => onClanAction('invite', { targetPlayerId: p.id })}
                            className="px-2.5 py-1 rounded bg-sky-700 hover:bg-sky-600 text-xs text-white"
                          >
                            Пригласить в клан
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'clan' && (
            <div className="space-y-4">
              {invites.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-amber-400">ПРИГЛАШЕНИЯ В КЛАН</div>
                  {invites.map((inv) => (
                    <div key={inv.clanId} className="flex items-center justify-between p-3 rounded border border-amber-700/60 bg-amber-950/30">
                      <span className="text-sm text-zinc-100">
                        [{inv.clanTag}] {inv.clanName}
                      </span>
                      <button
                        onClick={() => onClanAction('join', { targetPlayerId: inv.clanId })}
                        className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-zinc-950"
                      >
                        Вступить
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {clan ? (
                <div className="space-y-3 p-4 rounded border border-zinc-800 bg-zinc-900/50">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-display text-lg font-bold text-amber-400">
                        [{clan.tag}] {clan.name}
                      </div>
                      <div className="text-xs text-zinc-400">Участников: {clan.members.length} · Общий доступ к шкафам, замкам и командный чат</div>
                    </div>
                    <button
                      onClick={() => onClanAction('leave')}
                      className="px-3 py-1.5 rounded bg-rose-900 hover:bg-rose-800 text-xs text-rose-100"
                    >
                      Покинуть клан
                    </button>
                  </div>
                  <div className="space-y-1.5 pt-2 border-t border-zinc-800">
                    {clan.members.map((m) => (
                      <div key={m.id} className="flex items-center justify-between text-xs py-1.5">
                        <div className="flex items-center gap-2">
                          <span className="text-zinc-200 font-medium">{m.name}</span>
                          {m.id === clan.leaderId && <span className="text-amber-400 text-[11px]">Лидер</span>}
                          {m.level ? <span className="text-zinc-500 font-mono-num">Ур.{m.level}</span> : null}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className={m.online ? 'text-emerald-400' : 'text-zinc-500'}>
                            {m.online ? 'В сети' : 'Офлайн'}
                          </span>
                          {isLeader && m.id !== self.id && (
                            <button
                              onClick={() => onClanAction('kick', { targetPlayerId: m.id })}
                              className="px-2 py-0.5 rounded bg-rose-950/80 hover:bg-rose-900 text-rose-300 flex items-center gap-1"
                            >
                              <UserMinus className="w-3 h-3" /> Исключить
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded border border-zinc-800 bg-zinc-900/50 space-y-3">
                  <div className="text-sm font-semibold text-zinc-100">Создать свой клан / команду</div>
                  <div className="flex gap-2">
                    <input
                      value={clanTag}
                      onChange={(e) => setClanTag(e.target.value)}
                      maxLength={4}
                      placeholder="Тег (2-4 симв.)"
                      className="w-32 px-3 py-2 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-100 uppercase"
                    />
                    <input
                      value={clanName}
                      onChange={(e) => setClanName(e.target.value)}
                      maxLength={20}
                      placeholder="Название клана"
                      className="flex-1 px-3 py-2 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-100"
                    />
                    <button
                      onClick={() => onClanAction('create', { name: clanName, tag: clanTag })}
                      className="px-4 py-2 rounded bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-zinc-950"
                    >
                      Создать
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'progress' && (
            <div className="space-y-4">
              <div className="p-4 rounded border border-zinc-800 bg-zinc-900/50 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-display text-lg font-bold text-amber-400">
                      Уровень {self.level || 1}
                    </div>
                    <div className="text-xs text-zinc-400 font-mono-num">
                      Опыт: {self.xp || 0} / {self.xpNext || 100} XP ({xpPct}%)
                    </div>
                  </div>
                  <div className="text-xs text-zinc-300 font-mono-num">
                    Достижений: {self.achievements?.length || 0} / {ACHIEVEMENTS.length}
                  </div>
                </div>
                <div className="h-2.5 bg-zinc-800 rounded overflow-hidden">
                  <div className="h-full bg-amber-500 transition-all" style={{ width: `${xpPct}%` }} />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                {[
                  ['Добыто ресурсов', self.stats?.resourcesHarvested || 0],
                  ['Создано предметов', self.stats?.itemsCrafted || 0],
                  ['Залутано ящиков', self.stats?.itemsLooted || 0],
                  ['Построено конструкций', self.stats?.structuresBuilt || 0],
                  ['Убито NPC / зверей', self.stats?.npcsKilled || 0],
                  ['Побед в PvP', self.stats?.pvpKills || 0],
                  ['Поездок на транспорте', self.stats?.vehiclesDriven || 0],
                  ['Время в игре (мин)', Math.floor((self.stats?.playTimeSec || 0) / 60)],
                ].map(([label, val]) => (
                  <div key={label as string} className="p-2.5 rounded border border-zinc-800 bg-zinc-900/40">
                    <div className="text-[11px] text-zinc-400">{label}</div>
                    <div className="text-base font-bold font-mono-num text-zinc-100 mt-0.5">{val}</div>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-zinc-400">ДОСТИЖЕНИЯ</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {ACHIEVEMENTS.map((ach) => {
                    const curVal = self.stats?.[ach.statKey] ?? 0;
                    const completed = self.achievements?.includes(ach.id) || curVal >= ach.target;
                    const pct = Math.min(100, Math.round((curVal / Math.max(1, ach.target)) * 100));
                    return (
                      <div
                        key={ach.id}
                        className={`p-3 rounded border text-xs ${
                          completed
                            ? 'border-emerald-700/70 bg-emerald-950/25'
                            : 'border-zinc-800 bg-zinc-900/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`font-semibold ${completed ? 'text-emerald-300' : 'text-zinc-100'}`}>
                            {ach.title}
                          </span>
                          <span className="font-mono-num text-[11px] text-amber-400 flex items-center gap-1 shrink-0">
                            {completed ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> : null}
                            +{ach.xpReward} XP
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400 mt-0.5">{ach.description}</p>
                        <div className="flex items-center gap-2 mt-2">
                          <div className="flex-1 h-1.5 bg-zinc-800 rounded overflow-hidden">
                            <div
                              className={`h-full ${completed ? 'bg-emerald-500' : 'bg-amber-500'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono-num text-[10px] text-zinc-400">
                            {Math.min(curVal, ach.target)}/{ach.target}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'leaders' && (
            <div className="space-y-1.5">
              {leaderboard.map((row, idx) => (
                <div key={row.id} className="flex items-center justify-between p-2.5 rounded border border-zinc-800 bg-zinc-900/40 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-mono-num text-zinc-500 w-5">#{idx + 1}</span>
                    <span className="text-zinc-100 font-semibold">
                      {row.clanTag ? `[${row.clanTag}] ` : ''}{row.name}
                    </span>
                    {row.level ? <span className="text-zinc-400 font-mono-num">Ур.{row.level}</span> : null}
                  </div>
                  <div className="font-mono-num text-zinc-300">
                    Убийств: <span className="text-emerald-400">{row.kills}</span> · Смертей: <span className="text-rose-400">{row.deaths}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'logs' && (
            <div className="space-y-2">
              {baseLogs.length === 0 ? (
                <div className="text-xs text-zinc-500 py-6 text-center">Событий безопасности и рейдов пока нет.</div>
              ) : (
                baseLogs.map((l) => (
                  <div key={l.id} className="p-2.5 rounded border border-zinc-800 bg-zinc-900/40 text-xs flex justify-between">
                    <span className="text-zinc-200">{l.message}</span>
                    <span className="text-zinc-500 font-mono-num">{new Date(l.createdAt).toLocaleTimeString()}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
