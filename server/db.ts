import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import {
  DEFAULT_WORKSHOP_SKINS,
  clampFinish,
  getSkinCategoryForTarget,
  type SkinCategory,
  type SkinFinishConfig,
  type WorkshopSkinDef,
} from '../src/shared/skins.ts';
import type { ServerCategory, ServerConnectionHistoryItem } from '../src/shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const PRIMARY_DB_PATH = path.join(DATA_DIR, 'ironfall.db');

function openHealthyDb(dbPath: string, allowResetOnCorrupt = false): DatabaseSync {
  const cleanDbFiles = () => {
    for (const suffix of ['', '-wal', '-shm']) {
      const target = `${dbPath}${suffix}`;
      if (fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
        } catch {
          // ignore
        }
      }
    }
  };

  let instance = new DatabaseSync(dbPath);
  try {
    const check = instance.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
    if (check?.quick_check !== 'ok') {
      throw new Error('quick_check failed');
    }
  } catch (err) {
    if (!allowResetOnCorrupt) {
      throw err;
    }
    try {
      instance.close();
    } catch {
      // ignore
    }
    cleanDbFiles();
    instance = new DatabaseSync(dbPath);
  }
  return instance;
}

// Cluster / Meta DB lives in data/ironfall.db alongside primary server world tables
export const metaDb = openHealthyDb(PRIMARY_DB_PATH, true);

metaDb.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS servers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    region TEXT NOT NULL,
    map_name TEXT NOT NULL,
    map_size INTEGER NOT NULL DEFAULT 2200,
    wipe_schedule TEXT NOT NULL,
    last_wipe_at INTEGER NOT NULL,
    tags_json TEXT NOT NULL DEFAULT '[]',
    max_players INTEGER NOT NULL DEFAULT 100,
    gather_scale REAL NOT NULL DEFAULT 1,
    craft_scale REAL NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'online',
    verified INTEGER NOT NULL DEFAULT 0,
    banner_key TEXT NOT NULL DEFAULT 'oil_rig',
    db_file TEXT,
    wipe_id TEXT,
    mode TEXT NOT NULL DEFAULT 'PvP'
  );
`);

for (const sql of [
  'ALTER TABLE servers ADD COLUMN wipe_id TEXT',
  "ALTER TABLE servers ADD COLUMN mode TEXT DEFAULT 'PvP'",
]) {
  try {
    metaDb.exec(sql);
  } catch {
    // column already exists
  }
}

metaDb.exec(`
  CREATE TABLE IF NOT EXISTS server_favorites (
    token TEXT NOT NULL,
    server_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (token, server_id)
  );

  CREATE TABLE IF NOT EXISTS server_history (
    token TEXT NOT NULL,
    server_id TEXT NOT NULL,
    connected_at INTEGER NOT NULL,
    PRIMARY KEY (token, server_id)
  );

  CREATE TABLE IF NOT EXISTS workshop_skins (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    target_item_id TEXT NOT NULL,
    author_token TEXT NOT NULL,
    author_name TEXT NOT NULL,
    finish_json TEXT NOT NULL,
    published INTEGER NOT NULL DEFAULT 1,
    likes INTEGER NOT NULL DEFAULT 0,
    dislikes INTEGER NOT NULL DEFAULT 0,
    favorites_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS skin_votes (
    token TEXT NOT NULL,
    skin_id TEXT NOT NULL,
    vote INTEGER NOT NULL,
    PRIMARY KEY (token, skin_id)
  );

  CREATE TABLE IF NOT EXISTS skin_favorites (
    token TEXT NOT NULL,
    skin_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (token, skin_id)
  );

  CREATE TABLE IF NOT EXISTS player_owned_skins (
    token TEXT NOT NULL,
    skin_id TEXT NOT NULL,
    acquired_at INTEGER NOT NULL,
    PRIMARY KEY (token, skin_id)
  );

  CREATE TABLE IF NOT EXISTS skin_creators (
    token TEXT PRIMARY KEY,
    granted_by TEXT NOT NULL,
    granted_at INTEGER NOT NULL
  );
`);

export interface DbServerRow {
  id: string;
  name: string;
  description: string;
  category: ServerCategory;
  region: string;
  map_name: string;
  map_size: number;
  wipe_schedule: string;
  last_wipe_at: number;
  tags_json: string;
  max_players: number;
  gather_scale: number;
  craft_scale: number;
  status: 'online' | 'offline';
  verified: number;
  banner_key: string;
  db_file: string | null;
  wipe_id?: string | null;
  mode?: string | null;
}

const now = Date.now();
const DAY_MS = 86_400_000;

function seedInitialData(): void {
  const stmtSeedServer = metaDb.prepare(`
    INSERT OR IGNORE INTO servers (
      id, name, description, category, region, map_name, map_size,
      wipe_schedule, last_wipe_at, tags_json, max_players,
      gather_scale, craft_scale, status, verified, banner_key, db_file
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const servers = [
    {
      id: 'official-eu-main',
      name: 'CASE SURVIVAL · EU Main',
      description: 'Основной официальный сервер с классическими рейтами, полным PvP, Oil Rig и Missile Silo.',
      category: 'official',
      region: 'Europe',
      map_name: 'Procedural Island',
      map_size: 2200,
      wipe_schedule: 'Monthly',
      last_wipe_at: now - 3 * DAY_MS,
      tags: ['Vanilla', '1x', 'Monthly'],
      max_players: 120,
      gather_scale: 1,
      craft_scale: 1,
      status: 'online',
      verified: 1,
      banner_key: 'silo',
      db_file: null,
    },
    {
      id: 'official-eu-2x',
      name: 'CASE SURVIVAL · EU Small 2x',
      description: 'Официальный ускоренный сервер 2x для динамичного строительства, быстрых рейдов и перестрелок.',
      category: 'official',
      region: 'Europe',
      map_name: 'Barren Archipelago',
      map_size: 2200,
      wipe_schedule: 'Biweekly',
      last_wipe_at: now - 2 * DAY_MS,
      tags: ['Vanilla+', '2x', 'Biweekly'],
      max_players: 100,
      gather_scale: 2,
      craft_scale: 1.5,
      status: 'online',
      verified: 1,
      banner_key: 'oilrig',
      db_file: 'world_official_eu_2x.db',
    },
    {
      id: 'community-solo-duo',
      name: 'RUSTIC · Solo / Duo | EU',
      description: 'Сервер сообщества для одиночек и дуэтов. Сбалансированная добыча, честная конкуренция без зергов.',
      category: 'community',
      region: 'Europe',
      map_name: 'Procedural Island',
      map_size: 2200,
      wipe_schedule: 'Weekly',
      last_wipe_at: now - 1 * DAY_MS,
      tags: ['Solo/Duo', 'Weekly', 'Active Admins'],
      max_players: 80,
      gather_scale: 1.25,
      craft_scale: 1.25,
      status: 'online',
      verified: 0,
      banner_key: 'outpost',
      db_file: 'world_community_solo_duo.db',
    },
    {
      id: 'community-asia-monthly',
      name: 'IRONFALL · Asia Pacific',
      description: 'Региональный сервер сообщества на плановом техническом обслуживании перед вайпом.',
      category: 'community',
      region: 'Asia',
      map_name: 'Hapis Wasteland',
      map_size: 2200,
      wipe_schedule: 'Monthly',
      last_wipe_at: now - 14 * DAY_MS,
      tags: ['Vanilla', 'Monthly', 'Maintenance'],
      max_players: 100,
      gather_scale: 1,
      craft_scale: 1,
      status: 'offline',
      verified: 0,
      banner_key: 'airfield',
      db_file: 'world_community_asia.db',
    },
    {
      id: 'modded-3x-arena',
      name: 'WARZONE 3x · Kits | Fast Craft',
      description: 'Модифицированный сервер x3 с ускоренным крафтом, частым патрулём боссов и рейдами.',
      category: 'modded',
      region: 'Europe',
      map_name: 'Combat Arena',
      map_size: 2200,
      wipe_schedule: 'Weekly',
      last_wipe_at: now - 1 * DAY_MS,
      tags: ['3x', 'Fast Craft', 'PvP'],
      max_players: 150,
      gather_scale: 3,
      craft_scale: 2.5,
      status: 'online',
      verified: 1,
      banner_key: 'launch',
      db_file: 'world_modded_3x_arena.db',
    },
    {
      id: 'modded-5x-raid',
      name: 'OVERDRIVE 5x · Raid Weekend',
      description: 'Экстремальный модифицированный сервер x5 для масштабных клановых осад и тестов баз.',
      category: 'modded',
      region: 'North America',
      map_name: 'Barren Archipelago',
      map_size: 2200,
      wipe_schedule: 'Biweekly',
      last_wipe_at: now - 4 * DAY_MS,
      tags: ['5x', 'Instant Craft', 'Raid'],
      max_players: 200,
      gather_scale: 5,
      craft_scale: 4,
      status: 'online',
      verified: 0,
      banner_key: 'oilrig',
      db_file: 'world_modded_5x_raid.db',
    },
  ];

  for (const s of servers) {
    stmtSeedServer.run(
      s.id,
      s.name,
      s.description,
      s.category,
      s.region,
      s.map_name,
      s.map_size,
      s.wipe_schedule,
      s.last_wipe_at,
      JSON.stringify(s.tags),
      s.max_players,
      s.gather_scale,
      s.craft_scale,
      s.status,
      s.verified,
      s.banner_key,
      s.db_file,
    );
  }

  const stmtSeedSkin = metaDb.prepare(`
    INSERT OR IGNORE INTO workshop_skins (
      id, title, description, category, target_item_id, author_token, author_name,
      finish_json, published, likes, dislikes, favorites_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const skin of DEFAULT_WORKSHOP_SKINS) {
    stmtSeedSkin.run(
      skin.id,
      skin.title,
      skin.description,
      skin.category,
      skin.targetItemId,
      skin.authorToken,
      skin.authorName,
      JSON.stringify(skin.finish),
      skin.published ? 1 : 0,
      skin.likes,
      skin.dislikes,
      skin.favoritesCount,
      skin.createdAt,
      skin.updatedAt,
    );
  }
}

seedInitialData();

export interface WorldDbStatements {
  GetPlayerByToken: StatementSync;
  GetAllPlayers: StatementSync;
  FindPlayersByQuery: StatementSync;
  UpsertPlayer: StatementSync;
  GetAllStructures: StatementSync;
  UpsertStructure: StatementSync;
  DeleteStructure: StatementSync;
  GetAllContainers: StatementSync;
  UpsertContainer: StatementSync;
  DeleteContainer: StatementSync;
  GetBagsByOwner: StatementSync;
  GetAllBags: StatementSync;
  UpsertBag: StatementSync;
  DeleteBag: StatementSync;
  GetAllClans: StatementSync;
  UpsertClan: StatementSync;
  DeleteClan: StatementSync;
  InsertBaseLog: StatementSync;
  GetBaseLogs: StatementSync;
  GetWorldMeta: StatementSync;
  SetWorldMeta: StatementSync;
  GetAllStations: StatementSync;
  UpsertStation: StatementSync;
  DeleteStation: StatementSync;
  GetAllVehicles: StatementSync;
  UpsertVehicle: StatementSync;
  DeleteVehicle: StatementSync;
  InsertServerLog: StatementSync;
  GetServerLogs: StatementSync;
}

export interface WorldDb {
  sqlite: DatabaseSync;
  stmts: WorldDbStatements;
}

export function openWorldDb(dbFile: string | null): WorldDb {
  const targetPath = dbFile ? path.join(DATA_DIR, dbFile) : PRIMARY_DB_PATH;
  const sqlite = targetPath === PRIMARY_DB_PATH ? metaDb : openHealthyDb(targetPath, true);

  sqlite.exec(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      token TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      z REAL NOT NULL,
      yaw REAL NOT NULL DEFAULT 0,
      pitch REAL NOT NULL DEFAULT 0,
      hp REAL NOT NULL DEFAULT 100,
      hunger REAL NOT NULL DEFAULT 100,
      thirst REAL NOT NULL DEFAULT 100,
      temp REAL NOT NULL DEFAULT 20,
      rad REAL NOT NULL DEFAULT 0,
      alive INTEGER NOT NULL DEFAULT 1,
      killed_by TEXT,
      kills INTEGER NOT NULL DEFAULT 0,
      deaths INTEGER NOT NULL DEFAULT 0,
      clan_id TEXT,
      friends_json TEXT NOT NULL DEFAULT '[]',
      inventory_json TEXT NOT NULL DEFAULT '[]',
      hotbar_json TEXT NOT NULL DEFAULT '[]',
      armor_json TEXT,
      selected_hotbar INTEGER NOT NULL DEFAULT 0,
      unlocked_recipes_json TEXT NOT NULL DEFAULT '[]',
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS structures (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      tier TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      z REAL NOT NULL,
      rot_y REAL NOT NULL,
      hp REAL NOT NULL,
      max_hp REAL NOT NULL,
      owner_id TEXT NOT NULL,
      owner_name TEXT NOT NULL,
      clan_id TEXT,
      has_code_lock INTEGER NOT NULL DEFAULT 0,
      code_hash TEXT,
      is_locked INTEGER NOT NULL DEFAULT 0,
      is_open INTEGER NOT NULL DEFAULT 0,
      authorized_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS containers (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      z REAL NOT NULL,
      rot_y REAL NOT NULL DEFAULT 0,
      items_json TEXT NOT NULL DEFAULT '[]',
      structure_id TEXT,
      respawn_at INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sleeping_bags (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      z REAL NOT NULL,
      cooldown_until INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS clans (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tag TEXT NOT NULL,
      leader_id TEXT NOT NULL,
      members_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS base_logs (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS world_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stations (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      label TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      z REAL NOT NULL,
      rot_y REAL NOT NULL DEFAULT 0,
      structure_id TEXT,
      fuel_json TEXT,
      inputs_json TEXT NOT NULL DEFAULT '[]',
      outputs_json TEXT NOT NULL DEFAULT '[]',
      is_running INTEGER NOT NULL DEFAULT 0,
      progress REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      name TEXT NOT NULL,
      x REAL NOT NULL,
      y REAL NOT NULL,
      z REAL NOT NULL,
      rot_y REAL NOT NULL DEFAULT 0,
      hp REAL NOT NULL,
      max_hp REAL NOT NULL,
      fuel REAL NOT NULL,
      max_fuel REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      command TEXT NOT NULL,
      result TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  const alterStatements = [
    'ALTER TABLE players ADD COLUMN last_death_json TEXT',
    "ALTER TABLE players ADD COLUMN character_id TEXT DEFAULT 'female_bald'",
    "ALTER TABLE players ADD COLUMN hair_style TEXT DEFAULT 'default'",
    'ALTER TABLE players ADD COLUMN appearance_wipe_id TEXT',
    'ALTER TABLE players ADD COLUMN born_at INTEGER DEFAULT 0',
    'ALTER TABLE players ADD COLUMN xp INTEGER DEFAULT 0',
    'ALTER TABLE players ADD COLUMN level INTEGER DEFAULT 1',
    "ALTER TABLE players ADD COLUMN stats_json TEXT DEFAULT '{}'",
    "ALTER TABLE players ADD COLUMN achievements_json TEXT DEFAULT '[]'",
    "ALTER TABLE players ADD COLUMN equipment_json TEXT DEFAULT '{}'",
    "ALTER TABLE players ADD COLUMN equipped_skins_json TEXT DEFAULT '{}'",
    'ALTER TABLE structures ADD COLUMN skin_id TEXT',
  ];

  for (const sql of alterStatements) {
    try {
      sqlite.exec(sql);
    } catch {
      // column already exists
    }
  }

  const stmts: WorldDbStatements = {
    GetPlayerByToken: sqlite.prepare('SELECT * FROM players WHERE token = ?'),
    GetAllPlayers: sqlite.prepare('SELECT id, name, clan_id, kills, deaths, level, updated_at FROM players ORDER BY kills DESC'),
    FindPlayersByQuery: sqlite.prepare('SELECT id, token, name FROM players WHERE id = ? OR LOWER(name) = LOWER(?) LIMIT 5'),
    UpsertPlayer: sqlite.prepare(`
      INSERT INTO players (
        id, token, name, character_id, hair_style, appearance_wipe_id, born_at, x, y, z, yaw, pitch, hp, hunger, thirst, temp, rad,
        alive, killed_by, kills, deaths, clan_id, friends_json, inventory_json,
        hotbar_json, armor_json, equipment_json, equipped_skins_json, selected_hotbar, unlocked_recipes_json, last_death_json,
        xp, level, stats_json, achievements_json, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        character_id = excluded.character_id,
        hair_style = excluded.hair_style,
        appearance_wipe_id = excluded.appearance_wipe_id,
        born_at = excluded.born_at,
        x = excluded.x,
        y = excluded.y,
        z = excluded.z,
        yaw = excluded.yaw,
        pitch = excluded.pitch,
        hp = excluded.hp,
        hunger = excluded.hunger,
        thirst = excluded.thirst,
        temp = excluded.temp,
        rad = excluded.rad,
        alive = excluded.alive,
        killed_by = excluded.killed_by,
        kills = excluded.kills,
        deaths = excluded.deaths,
        clan_id = excluded.clan_id,
        friends_json = excluded.friends_json,
        inventory_json = excluded.inventory_json,
        hotbar_json = excluded.hotbar_json,
        armor_json = excluded.armor_json,
        equipment_json = excluded.equipment_json,
        equipped_skins_json = excluded.equipped_skins_json,
        selected_hotbar = excluded.selected_hotbar,
        unlocked_recipes_json = excluded.unlocked_recipes_json,
        last_death_json = excluded.last_death_json,
        xp = excluded.xp,
        level = excluded.level,
        stats_json = excluded.stats_json,
        achievements_json = excluded.achievements_json,
        updated_at = excluded.updated_at
    `),
    GetAllStructures: sqlite.prepare('SELECT * FROM structures'),
    UpsertStructure: sqlite.prepare(`
      INSERT INTO structures (
        id, type, tier, x, y, z, rot_y, hp, max_hp, owner_id, owner_name, clan_id,
        has_code_lock, code_hash, is_locked, is_open, authorized_ids_json, skin_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        tier = excluded.tier,
        hp = excluded.hp,
        max_hp = excluded.max_hp,
        clan_id = excluded.clan_id,
        has_code_lock = excluded.has_code_lock,
        code_hash = excluded.code_hash,
        is_locked = excluded.is_locked,
        is_open = excluded.is_open,
        authorized_ids_json = excluded.authorized_ids_json,
        skin_id = excluded.skin_id
    `),
    DeleteStructure: sqlite.prepare('DELETE FROM structures WHERE id = ?'),
    GetAllContainers: sqlite.prepare('SELECT * FROM containers'),
    UpsertContainer: sqlite.prepare(`
      INSERT INTO containers (id, type, x, y, z, rot_y, items_json, structure_id, respawn_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        items_json = excluded.items_json,
        respawn_at = excluded.respawn_at
    `),
    DeleteContainer: sqlite.prepare('DELETE FROM containers WHERE id = ?'),
    GetBagsByOwner: sqlite.prepare('SELECT * FROM sleeping_bags WHERE owner_id = ?'),
    GetAllBags: sqlite.prepare('SELECT * FROM sleeping_bags'),
    UpsertBag: sqlite.prepare(`
      INSERT INTO sleeping_bags (id, owner_id, name, x, y, z, cooldown_until)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        cooldown_until = excluded.cooldown_until
    `),
    DeleteBag: sqlite.prepare('DELETE FROM sleeping_bags WHERE id = ?'),
    GetAllClans: sqlite.prepare('SELECT * FROM clans'),
    UpsertClan: sqlite.prepare(`
      INSERT INTO clans (id, name, tag, leader_id, members_json)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        tag = excluded.tag,
        leader_id = excluded.leader_id,
        members_json = excluded.members_json
    `),
    DeleteClan: sqlite.prepare('DELETE FROM clans WHERE id = ?'),
    InsertBaseLog: sqlite.prepare('INSERT INTO base_logs (id, owner_id, message, created_at) VALUES (?, ?, ?, ?)'),
    GetBaseLogs: sqlite.prepare('SELECT id, message, created_at FROM base_logs WHERE owner_id = ? ORDER BY created_at DESC LIMIT 30'),
    GetWorldMeta: sqlite.prepare('SELECT value FROM world_meta WHERE key = ?'),
    SetWorldMeta: sqlite.prepare(`
      INSERT INTO world_meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `),
    GetAllStations: sqlite.prepare('SELECT * FROM stations'),
    UpsertStation: sqlite.prepare(`
      INSERT INTO stations (
        id, kind, label, x, y, z, rot_y, structure_id, fuel_json, inputs_json, outputs_json, is_running, progress
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        fuel_json = excluded.fuel_json,
        inputs_json = excluded.inputs_json,
        outputs_json = excluded.outputs_json,
        is_running = excluded.is_running,
        progress = excluded.progress
    `),
    DeleteStation: sqlite.prepare('DELETE FROM stations WHERE id = ?'),
    GetAllVehicles: sqlite.prepare('SELECT * FROM vehicles'),
    UpsertVehicle: sqlite.prepare(`
      INSERT INTO vehicles (id, type, name, x, y, z, rot_y, hp, max_hp, fuel, max_fuel)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        x = excluded.x,
        y = excluded.y,
        z = excluded.z,
        rot_y = excluded.rot_y,
        hp = excluded.hp,
        max_hp = excluded.max_hp,
        fuel = excluded.fuel,
        max_fuel = excluded.max_fuel
    `),
    DeleteVehicle: sqlite.prepare('DELETE FROM vehicles WHERE id = ?'),
    InsertServerLog: sqlite.prepare(
      'INSERT INTO server_logs (id, actor_id, actor_name, command, result, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    GetServerLogs: sqlite.prepare(
      'SELECT id, actor_id, actor_name, command, result, created_at FROM server_logs ORDER BY created_at DESC LIMIT ?',
    ),
  };

  return { sqlite, stmts };
}

// =====================================================================
// CLUSTER / SERVER BROWSER HELPERS
// =====================================================================

const stmtListServers = metaDb.prepare('SELECT * FROM servers ORDER BY verified DESC, name ASC');
const stmtGetServer = metaDb.prepare('SELECT * FROM servers WHERE id = ?');
const stmtGetServerFavs = metaDb.prepare('SELECT server_id FROM server_favorites WHERE token = ?');
const stmtAddServerFav = metaDb.prepare('INSERT OR REPLACE INTO server_favorites (token, server_id, created_at) VALUES (?, ?, ?)');
const stmtDelServerFav = metaDb.prepare('DELETE FROM server_favorites WHERE token = ? AND server_id = ?');
const stmtGetServerHistory = metaDb.prepare('SELECT server_id, connected_at FROM server_history WHERE token = ? ORDER BY connected_at DESC LIMIT 20');
const stmtUpsertServerHistory = metaDb.prepare('INSERT OR REPLACE INTO server_history (token, server_id, connected_at) VALUES (?, ?, ?)');

export function getServerRows(): DbServerRow[] {
  return stmtListServers.all() as unknown as DbServerRow[];
}

export function getServerRowById(serverId: string): DbServerRow | null {
  const row = stmtGetServer.get(serverId) as unknown as DbServerRow | undefined;
  return row ?? null;
}

export function getFavoriteServerIds(token: string): Set<string> {
  if (!token) return new Set();
  const rows = stmtGetServerFavs.all(token) as { server_id: string }[];
  return new Set(rows.map((r) => r.server_id));
}

export function setServerFavorite(token: string, serverId: string, favorite: boolean): void {
  if (!token || !serverId) return;
  if (favorite) {
    stmtAddServerFav.run(token, serverId, Date.now());
  } else {
    stmtDelServerFav.run(token, serverId);
  }
}

export function getServerHistory(token: string): ServerConnectionHistoryItem[] {
  if (!token) return [];
  const rows = stmtGetServerHistory.all(token) as { server_id: string; connected_at: number }[];
  return rows.map((r) => ({ serverId: r.server_id, connectedAt: r.connected_at }));
}

export function recordServerHistory(token: string, serverId: string): void {
  if (!token || !serverId) return;
  stmtUpsertServerHistory.run(token, serverId, Date.now());
}

// =====================================================================
// WORKSHOP SKINS & CREATOR PERMISSIONS
// =====================================================================

const stmtGetCreator = metaDb.prepare('SELECT token FROM skin_creators WHERE token = ?');
const stmtAddCreator = metaDb.prepare('INSERT OR REPLACE INTO skin_creators (token, granted_by, granted_at) VALUES (?, ?, ?)');
const stmtDelCreator = metaDb.prepare('DELETE FROM skin_creators WHERE token = ?');

export function isSkinCreator(token: string | undefined | null): boolean {
  if (!token) return false;
  return Boolean(stmtGetCreator.get(token));
}

export function setSkinCreator(token: string, enabled: boolean, grantedBy = 'admin'): void {
  if (!token) return;
  if (enabled) {
    stmtAddCreator.run(token, grantedBy, Date.now());
  } else {
    stmtDelCreator.run(token);
  }
}

interface DbSkinRow {
  id: string;
  title: string;
  description: string;
  category: SkinCategory;
  target_item_id: string;
  author_token: string;
  author_name: string;
  finish_json: string;
  published: number;
  likes: number;
  dislikes: number;
  favorites_count: number;
  created_at: number;
  updated_at: number;
}

const stmtListSkins = metaDb.prepare(
  'SELECT * FROM workshop_skins WHERE published = 1 OR author_token = ? ORDER BY (likes - dislikes) DESC, created_at DESC',
);
const stmtGetSkinById = metaDb.prepare('SELECT * FROM workshop_skins WHERE id = ?');
const stmtInsertSkin = metaDb.prepare(`
  INSERT INTO workshop_skins (
    id, title, description, category, target_item_id, author_token, author_name,
    finish_json, published, likes, dislikes, favorites_count, created_at, updated_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)
`);
const stmtUpdateSkin = metaDb.prepare(`
  UPDATE workshop_skins
  SET title = ?, description = ?, category = ?, target_item_id = ?, finish_json = ?, updated_at = ?
  WHERE id = ?
`);
const stmtSetSkinPublished = metaDb.prepare('UPDATE workshop_skins SET published = ?, updated_at = ? WHERE id = ?');
const stmtDeleteSkin = metaDb.prepare('DELETE FROM workshop_skins WHERE id = ?');

const stmtGetVotesForToken = metaDb.prepare('SELECT skin_id, vote FROM skin_votes WHERE token = ?');
const stmtUpsertVote = metaDb.prepare('INSERT OR REPLACE INTO skin_votes (token, skin_id, vote) VALUES (?, ?, ?)');
const stmtDelVote = metaDb.prepare('DELETE FROM skin_votes WHERE token = ? AND skin_id = ?');
const stmtCountVotes = metaDb.prepare(`
  SELECT
    SUM(CASE WHEN vote = 1 THEN 1 ELSE 0 END) AS likes,
    SUM(CASE WHEN vote = -1 THEN 1 ELSE 0 END) AS dislikes
  FROM skin_votes WHERE skin_id = ?
`);
const stmtUpdateSkinVotes = metaDb.prepare('UPDATE workshop_skins SET likes = ?, dislikes = ? WHERE id = ?');

const stmtGetSkinFavsForToken = metaDb.prepare('SELECT skin_id FROM skin_favorites WHERE token = ?');
const stmtAddSkinFav = metaDb.prepare('INSERT OR REPLACE INTO skin_favorites (token, skin_id, created_at) VALUES (?, ?, ?)');
const stmtDelSkinFav = metaDb.prepare('DELETE FROM skin_favorites WHERE token = ? AND skin_id = ?');
const stmtCountSkinFavs = metaDb.prepare('SELECT COUNT(*) AS cnt FROM skin_favorites WHERE skin_id = ?');
const stmtUpdateSkinFavCount = metaDb.prepare('UPDATE workshop_skins SET favorites_count = ? WHERE id = ?');

const stmtGetOwnedSkinsForToken = metaDb.prepare('SELECT skin_id FROM player_owned_skins WHERE token = ?');
const stmtAddOwnedSkin = metaDb.prepare('INSERT OR REPLACE INTO player_owned_skins (token, skin_id, acquired_at) VALUES (?, ?, ?)');
const stmtDelOwnedSkin = metaDb.prepare('DELETE FROM player_owned_skins WHERE token = ? AND skin_id = ?');

function rowToWorkshopSkin(
  row: DbSkinRow,
  voteMap: Map<string, number>,
  favSet: Set<string>,
  ownedSet: Set<string>,
): WorkshopSkinDef {
  let finish: SkinFinishConfig;
  try {
    finish = clampFinish(JSON.parse(row.finish_json));
  } catch {
    finish = clampFinish(undefined);
  }
  const vote = voteMap.get(row.id);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    targetItemId: row.target_item_id,
    authorToken: row.author_token,
    authorName: row.author_name,
    finish,
    published: row.published === 1,
    likes: row.likes,
    dislikes: row.dislikes,
    favoritesCount: row.favorites_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    userVote: vote === 1 ? 1 : vote === -1 ? -1 : 0,
    isFavorited: favSet.has(row.id),
    isOwned: ownedSet.has(row.id),
  };
}

export function listWorkshopSkins(token = ''): WorkshopSkinDef[] {
  const rows = stmtListSkins.all(token) as unknown as DbSkinRow[];
  const voteMap = new Map<string, number>();
  const favSet = new Set<string>();
  const ownedSet = new Set<string>();
  if (token) {
    for (const v of stmtGetVotesForToken.all(token) as { skin_id: string; vote: number }[]) {
      voteMap.set(v.skin_id, v.vote);
    }
    for (const f of stmtGetSkinFavsForToken.all(token) as { skin_id: string }[]) {
      favSet.add(f.skin_id);
    }
    for (const o of stmtGetOwnedSkinsForToken.all(token) as { skin_id: string }[]) {
      ownedSet.add(o.skin_id);
    }
  }
  return rows.map((r) => rowToWorkshopSkin(r, voteMap, favSet, ownedSet));
}

export function getWorkshopSkinById(skinId: string, token = ''): WorkshopSkinDef | null {
  const row = stmtGetSkinById.get(skinId) as unknown as DbSkinRow | undefined;
  if (!row) return null;
  const voteMap = new Map<string, number>();
  const favSet = new Set<string>();
  const ownedSet = new Set<string>();
  if (token) {
    for (const v of stmtGetVotesForToken.all(token) as { skin_id: string; vote: number }[]) {
      voteMap.set(v.skin_id, v.vote);
    }
    for (const f of stmtGetSkinFavsForToken.all(token) as { skin_id: string }[]) {
      favSet.add(f.skin_id);
    }
    for (const o of stmtGetOwnedSkinsForToken.all(token) as { skin_id: string }[]) {
      ownedSet.add(o.skin_id);
    }
  }
  return rowToWorkshopSkin(row, voteMap, favSet, ownedSet);
}

export function isSkinOwnedOrPublic(skinId: string, token: string): boolean {
  const row = stmtGetSkinById.get(skinId) as unknown as DbSkinRow | undefined;
  if (!row) return false;
  if (row.author_token === token) return true;
  const owned = stmtGetOwnedSkinsForToken.all(token) as { skin_id: string }[];
  return owned.some((o) => o.skin_id === skinId);
}

export function createWorkshopSkin(params: {
  token: string;
  authorName: string;
  title: string;
  description: string;
  category?: SkinCategory;
  targetItemId: string;
  finish: Partial<SkinFinishConfig>;
  publish?: boolean;
}): { ok: boolean; error?: string; skin?: WorkshopSkinDef } {
  if (!isSkinCreator(params.token)) {
    return { ok: false, error: 'Недостаточно прав: создание скинов разрешено только сервером.' };
  }
  const title = (params.title || '').trim().slice(0, 48);
  const description = (params.description || '').trim().slice(0, 240);
  if (title.length < 2) {
    return { ok: false, error: 'Название скина должно содержать минимум 2 символа.' };
  }
  const targetItemId = (params.targetItemId || 'assault_rifle').trim();
  const category = params.category || getSkinCategoryForTarget(targetItemId);
  const finish = clampFinish(params.finish);
  const id = `skin-${crypto.randomUUID().slice(0, 12)}`;
  const ts = Date.now();
  stmtInsertSkin.run(
    id,
    title,
    description,
    category,
    targetItemId,
    params.token,
    (params.authorName || 'Выживший').trim().slice(0, 24),
    JSON.stringify(finish),
    params.publish ? 1 : 0,
    ts,
    ts,
  );
  stmtAddOwnedSkin.run(params.token, id, ts);
  return { ok: true, skin: getWorkshopSkinById(id, params.token) || undefined };
}

export function updateWorkshopSkin(params: {
  token: string;
  skinId: string;
  title?: string;
  description?: string;
  category?: SkinCategory;
  targetItemId?: string;
  finish?: Partial<SkinFinishConfig>;
}): { ok: boolean; error?: string; skin?: WorkshopSkinDef } {
  if (!isSkinCreator(params.token)) {
    return { ok: false, error: 'Недостаточно прав для редактирования скинов.' };
  }
  const existing = stmtGetSkinById.get(params.skinId) as unknown as DbSkinRow | undefined;
  if (!existing) return { ok: false, error: 'Скин не найден.' };
  if (existing.author_token !== params.token) {
    return { ok: false, error: 'Редактировать можно только свои скины.' };
  }
  const nextTitle = (params.title !== undefined ? params.title : existing.title).trim().slice(0, 48);
  if (nextTitle.length < 2) {
    return { ok: false, error: 'Название слишком короткое.' };
  }
  const nextDesc = (params.description !== undefined ? params.description : existing.description).trim().slice(0, 240);
  const nextTarget = (params.targetItemId || existing.target_item_id).trim();
  const nextCategory = params.category || existing.category || getSkinCategoryForTarget(nextTarget);
  const nextFinish = params.finish ? clampFinish(params.finish) : clampFinish(JSON.parse(existing.finish_json));
  stmtUpdateSkin.run(nextTitle, nextDesc, nextCategory, nextTarget, JSON.stringify(nextFinish), Date.now(), params.skinId);
  return { ok: true, skin: getWorkshopSkinById(params.skinId, params.token) || undefined };
}

export function publishWorkshopSkin(params: {
  token: string;
  skinId: string;
  published: boolean;
}): { ok: boolean; error?: string; skin?: WorkshopSkinDef } {
  if (!isSkinCreator(params.token)) {
    return { ok: false, error: 'Недостаточно прав для публикации скинов.' };
  }
  const existing = stmtGetSkinById.get(params.skinId) as unknown as DbSkinRow | undefined;
  if (!existing) return { ok: false, error: 'Скин не найден.' };
  if (existing.author_token !== params.token) {
    return { ok: false, error: 'Публиковать можно только свои скины.' };
  }
  stmtSetSkinPublished.run(params.published ? 1 : 0, Date.now(), params.skinId);
  return { ok: true, skin: getWorkshopSkinById(params.skinId, params.token) || undefined };
}

export function deleteWorkshopSkin(params: { token: string; skinId: string }): { ok: boolean; error?: string } {
  if (!isSkinCreator(params.token)) {
    return { ok: false, error: 'Недостаточно прав для удаления скинов.' };
  }
  const existing = stmtGetSkinById.get(params.skinId) as unknown as DbSkinRow | undefined;
  if (!existing) return { ok: false, error: 'Скин не найден.' };
  if (existing.author_token !== params.token) {
    return { ok: false, error: 'Удалять можно только свои скины.' };
  }
  stmtDeleteSkin.run(params.skinId);
  return { ok: true };
}

export function voteWorkshopSkin(token: string, skinId: string, vote: 1 | -1 | 0): { ok: boolean; error?: string } {
  if (!token) return { ok: false, error: 'Требуется токен игрока.' };
  const existing = stmtGetSkinById.get(skinId) as unknown as DbSkinRow | undefined;
  if (!existing) return { ok: false, error: 'Скин не найден.' };
  if (vote === 0) {
    stmtDelVote.run(token, skinId);
  } else {
    stmtUpsertVote.run(token, skinId, vote);
  }
  // Keep seeded base votes + user votes intact by adding system baseline only if default
  const isDefault = DEFAULT_WORKSHOP_SKINS.find((d) => d.id === skinId);
  const counts = stmtCountVotes.get(skinId) as { likes?: number | null; dislikes?: number | null } | undefined;
  const baseLikes = isDefault ? isDefault.likes : 0;
  const baseDislikes = isDefault ? isDefault.dislikes : 0;
  stmtUpdateSkinVotes.run(baseLikes + (counts?.likes || 0), baseDislikes + (counts?.dislikes || 0), skinId);
  return { ok: true };
}

export function favoriteWorkshopSkin(token: string, skinId: string, favorite: boolean): { ok: boolean; error?: string } {
  if (!token) return { ok: false, error: 'Требуется токен игрока.' };
  const existing = stmtGetSkinById.get(skinId) as unknown as DbSkinRow | undefined;
  if (!existing) return { ok: false, error: 'Скин не найден.' };
  if (favorite) {
    stmtAddSkinFav.run(token, skinId, Date.now());
  } else {
    stmtDelSkinFav.run(token, skinId);
  }
  const isDefault = DEFAULT_WORKSHOP_SKINS.find((d) => d.id === skinId);
  const baseFavs = isDefault ? isDefault.favoritesCount : 0;
  const row = stmtCountSkinFavs.get(skinId) as { cnt?: number } | undefined;
  stmtUpdateSkinFavCount.run(baseFavs + (row?.cnt || 0), skinId);
  return { ok: true };
}

export function collectWorkshopSkin(token: string, skinId: string, collect: boolean): { ok: boolean; error?: string } {
  if (!token) return { ok: false, error: 'Требуется токен игрока.' };
  const existing = stmtGetSkinById.get(skinId) as unknown as DbSkinRow | undefined;
  if (!existing) return { ok: false, error: 'Скин не найден.' };
  if (!existing.published && existing.author_token !== token) {
    return { ok: false, error: 'Этот скин ещё не опубликован.' };
  }
  if (collect) {
    stmtAddOwnedSkin.run(token, skinId, Date.now());
  } else {
    stmtDelOwnedSkin.run(token, skinId);
  }
  return { ok: true };
}
