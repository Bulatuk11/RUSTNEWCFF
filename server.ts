import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocketServer } from 'ws';
import {
  collectWorkshopSkin,
  createWorkshopSkin,
  deleteWorkshopSkin,
  favoriteWorkshopSkin,
  isSkinCreator,
  listWorkshopSkins,
  publishWorkshopSkin,
  updateWorkshopSkin,
  voteWorkshopSkin,
} from './server/db.ts';
import { ServerRegistry } from './server/serverRegistry.ts';
import { buildProjectZip } from './server/zip.ts';

const PORT = 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '700kb' }));

  const server = http.createServer(app);
  const registry = new ServerRegistry();

  app.get('/api/ping', (_req, res) => {
    res.json({ ok: true, ts: Date.now() });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ...registry.getAggregateStats() });
  });

  app.get('/api/servers', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    res.json(registry.listServers(token));
  });

  app.post('/api/servers/:id/favorite', (req, res) => {
    const serverId = req.params.id;
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const requestedFavorite =
      typeof req.body?.favorite === 'boolean' ? req.body.favorite : undefined;
    if (!token) {
      res.status(400).json({ ok: false, error: 'Missing token' });
      return;
    }
    const result = registry.toggleFavorite(token, serverId, requestedFavorite);
    if (!result.ok) {
      res.status(404).json({ ok: false, error: 'Server not found' });
      return;
    }
    res.json({ ok: true, favorite: result.favorite });
  });

  app.get('/api/workshop', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    res.json({
      skins: listWorkshopSkins(token),
      canCreateSkins: isSkinCreator(token),
    });
  });

  app.post('/api/workshop', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const result = createWorkshopSkin({
      token,
      authorName: typeof req.body?.authorName === 'string' ? req.body.authorName : 'Выживший',
      title: typeof req.body?.title === 'string' ? req.body.title : '',
      description: typeof req.body?.description === 'string' ? req.body.description : '',
      category: req.body?.category,
      targetItemId: typeof req.body?.targetItemId === 'string' ? req.body.targetItemId : 'assault_rifle',
      finish: req.body?.finish || {},
      publish: Boolean(req.body?.publish),
    });
    if (!result.ok) {
      res.status(403).json(result);
      return;
    }
    res.json({ ok: true, skin: result.skin, skins: listWorkshopSkins(token), canCreateSkins: isSkinCreator(token) });
  });

  app.patch('/api/workshop/:id', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    if (typeof req.body?.published === 'boolean' && Object.keys(req.body).length <= 2) {
      const pubRes = publishWorkshopSkin({ token, skinId: req.params.id, published: req.body.published });
      if (!pubRes.ok) {
        res.status(403).json(pubRes);
        return;
      }
      res.json({ ok: true, skin: pubRes.skin, skins: listWorkshopSkins(token), canCreateSkins: isSkinCreator(token) });
      return;
    }
    const resUpd = updateWorkshopSkin({
      token,
      skinId: req.params.id,
      title: req.body?.title,
      description: req.body?.description,
      category: req.body?.category,
      targetItemId: req.body?.targetItemId,
      finish: req.body?.finish,
    });
    if (!resUpd.ok) {
      res.status(403).json(resUpd);
      return;
    }
    res.json({ ok: true, skin: resUpd.skin, skins: listWorkshopSkins(token), canCreateSkins: isSkinCreator(token) });
  });

  app.delete('/api/workshop/:id', (req, res) => {
    const token = typeof req.query.token === 'string'
      ? req.query.token
      : (typeof req.body?.token === 'string' ? req.body.token : '');
    const result = deleteWorkshopSkin({ token, skinId: req.params.id });
    if (!result.ok) {
      res.status(403).json(result);
      return;
    }
    res.json({ ok: true, skins: listWorkshopSkins(token), canCreateSkins: isSkinCreator(token) });
  });

  app.post('/api/workshop/:id/vote', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const vote = req.body?.vote === 1 ? 1 : req.body?.vote === -1 ? -1 : 0;
    const result = voteWorkshopSkin(token, req.params.id, vote);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json({ ok: true, skins: listWorkshopSkins(token), canCreateSkins: isSkinCreator(token) });
  });

  app.post('/api/workshop/:id/favorite', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const result = favoriteWorkshopSkin(token, req.params.id, Boolean(req.body?.favorite));
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json({ ok: true, skins: listWorkshopSkins(token), canCreateSkins: isSkinCreator(token) });
  });

  app.post('/api/workshop/:id/collect', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const result = collectWorkshopSkin(token, req.params.id, Boolean(req.body?.collect));
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json({ ok: true, skins: listWorkshopSkins(token), canCreateSkins: isSkinCreator(token) });
  });

  app.get('/api/project.zip', (_req, res) => {
    try {
      const zipBuffer = buildProjectZip(process.cwd());
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="ironfall-survival-project.zip"');
      res.send(zipBuffer);
    } catch {
      res.status(500).json({ error: 'Failed to generate zip' });
    }
  });

  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws, req) => {
    let serverId = 'official-eu-main';
    try {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const requested = url.searchParams.get('server');
      if (requested) serverId = requested;
    } catch {
      serverId = 'official-eu-main';
    }

    const entry = registry.getEntry(serverId);
    if (!entry || !entry.engine || entry.row.status !== 'online') {
      try {
        ws.send(
          JSON.stringify({
            type: 'auth_error',
            message: 'Выбранный сервер недоступен или находится на техническом обслуживании (Offline).',
          }),
        );
      } catch {
        // ignore
      }
      ws.close(4004, 'Server offline');
      return;
    }

    entry.engine.handleConnection(ws, (token) => {
      registry.recordConnection(token, entry.row.id);
    });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`IRONFALL Survival Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot failed:', err);
  process.exit(1);
});
