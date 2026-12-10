import {
  getFavoriteServerIds,
  getServerHistory,
  getServerRowById,
  getServerRows,
  openWorldDb,
  recordServerHistory,
  setServerFavorite,
  setSkinCreator,
  isSkinCreator,
  type DbServerRow,
  type WorldDb,
} from './db.ts';
import { GameEngine } from './gameEngine.ts';
import { POIS } from '../src/shared/world.ts';
import type { ServerConnectionHistoryItem, ServerInfo } from '../src/shared/types.ts';

export interface ServerInstanceEntry {
  row: DbServerRow;
  worldDb: WorldDb | null;
  engine: GameEngine | null;
}

export class ServerRegistry {
  private entries = new Map<string, ServerInstanceEntry>();

  constructor() {
    const rows = getServerRows();
    for (const row of rows) {
      if (row.status === 'online') {
        const worldDb = openWorldDb(row.db_file);
        const wipeId = row.wipe_id || `wipe_${row.last_wipe_at}`;
        const engine = new GameEngine(
          worldDb,
          {
            id: row.id,
            name: row.name,
            wipeId,
            gatherScale: row.gather_scale,
            craftScale: row.craft_scale,
          },
          {
            isCreatorByToken: (token) => isSkinCreator(token),
            grantCreatorAcrossCluster: (query, enabled, grantedBy) =>
              this.setSkinCreatorAcrossWorlds(query, enabled, grantedBy),
          },
        );
        this.entries.set(row.id, { row, worldDb, engine });
      } else {
        this.entries.set(row.id, { row, worldDb: null, engine: null });
      }
    }
  }

  public getEntry(serverId: string): ServerInstanceEntry | null {
    return this.entries.get(serverId) ?? null;
  }

  public getEngine(serverId: string): GameEngine | null {
    return this.entries.get(serverId)?.engine ?? null;
  }

  public listServers(token = ''): { servers: ServerInfo[]; history: ServerConnectionHistoryItem[] } {
    const rows = getServerRows();
    const favs = getFavoriteServerIds(token);
    const history = getServerHistory(token);
    const historyMap = new Map<string, number>();
    for (const h of history) {
      historyMap.set(h.serverId, h.connectedAt);
    }

    const servers: ServerInfo[] = rows.map((row) => {
      const entry = this.entries.get(row.id);
      const online = entry?.engine ? entry.engine.getStats().online : 0;
      let tags: string[] = [];
      try {
        const parsed = JSON.parse(row.tags_json);
        if (Array.isArray(parsed)) tags = parsed.filter((t): t is string => typeof t === 'string');
      } catch {
        tags = [];
      }
      const wipeId = row.wipe_id || `wipe_${row.last_wipe_at}`;
      const mode: 'PvP' | 'PvE' =
        row.mode === 'PvE' || tags.some((t) => t.toLowerCase() === 'pve') ? 'PvE' : 'PvP';
      return {
        id: row.id,
        name: row.name,
        description: row.description,
        category: row.category,
        region: row.region,
        mapName: row.map_name,
        mapSize: row.map_size,
        monumentCount: POIS.length,
        mode,
        wipeId,
        wipeSchedule: row.wipe_schedule,
        lastWipeAt: row.last_wipe_at,
        tags,
        maxPlayers: row.max_players,
        onlinePlayers: online,
        gatherScale: row.gather_scale,
        craftScale: row.craft_scale,
        status: entry?.engine && row.status === 'online' ? 'online' : 'offline',
        verified: row.verified === 1,
        bannerKey: row.banner_key,
        favorite: favs.has(row.id),
        lastConnectedAt: historyMap.get(row.id) ?? null,
      };
    });

    return { servers, history };
  }

  public toggleFavorite(
    token: string,
    serverId: string,
    favorite?: boolean,
  ): { ok: boolean; favorite: boolean } {
    const row = getServerRowById(serverId);
    if (!row) return { ok: false, favorite: false };
    const next = typeof favorite === 'boolean' ? favorite : !getFavoriteServerIds(token).has(serverId);
    setServerFavorite(token, serverId, next);
    return { ok: true, favorite: next };
  }

  public recordConnection(token: string, serverId: string): void {
    recordServerHistory(token, serverId);
  }

  public getAggregateStats(): { online: number; structures: number; npcs: number; serversOnline: number } {
    let online = 0;
    let structures = 0;
    let npcs = 0;
    let serversOnline = 0;
    for (const entry of this.entries.values()) {
      if (entry.engine) {
        serversOnline += 1;
        const st = entry.engine.getStats();
        online += st.online;
        structures += st.structures;
        npcs += st.npcs;
      }
    }
    return { online, structures, npcs, serversOnline };
  }

  public setSkinCreatorAcrossWorlds(
    query: string,
    enabled: boolean,
    grantedBy: string,
  ): { ok: boolean; matchedName?: string; token?: string; error?: string } {
    const clean = query.trim();
    if (!clean) return { ok: false, error: 'Укажите имя или ID игрока.' };

    // 1. Check live online players across all engines first
    for (const entry of this.entries.values()) {
      if (!entry.engine) continue;
      const matched = entry.engine.findPlayerToken(clean);
      if (matched) {
        setSkinCreator(matched.token, enabled, grantedBy);
        // Notify player across all online engines
        for (const e2 of this.entries.values()) {
          e2.engine?.notifySkinCreatorUpdated(matched.token, enabled);
        }
        return { ok: true, matchedName: matched.name, token: matched.token };
      }
    }

    // 2. Check persisted players in every world DB
    for (const entry of this.entries.values()) {
      if (!entry.worldDb) continue;
      const rows = entry.worldDb.stmts.FindPlayersByQuery.all(clean, clean) as {
        id: string;
        token: string;
        name: string;
      }[];
      if (rows.length > 0) {
        const hit = rows[0];
        setSkinCreator(hit.token, enabled, grantedBy);
        for (const e2 of this.entries.values()) {
          e2.engine?.notifySkinCreatorUpdated(hit.token, enabled);
        }
        return { ok: true, matchedName: hit.name, token: hit.token };
      }
    }

    return { ok: false, error: `Игрок "${clean}" не найден.` };
  }
}
