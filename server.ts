import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { TrafficPlatformEngine } from './server/trafficEngine.js';
import { DeepLearningIntegrationService } from './server/aiIntegration.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);

const ALLOWED_PLOTS = new Set([
  'lstm_loss_curve.png',
  'lstm_actual_vs_predicted.png',
  'dnn_loss_curve.png',
  'dnn_confusion_matrix.png',
  'autoencoder_loss_curve.png',
  'autoencoder_reconstruction_error_dist.png',
]);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const engine = new TrafficPlatformEngine();
  engine.start();

  const aiService = new DeepLearningIntegrationService(engine, __dirname);
  await aiService.start();

  // =========================================================================
  // API GATEWAY ROUTES (preserved from Phase 1 / GatewayController.java)
  // =========================================================================
  app.get('/api/dashboard/overview', (_req, res) => {
    res.json(engine.getDashboardOverview());
  });

  app.get('/api/traffic/live', (_req, res) => {
    res.json(engine.getLiveTraffic(50));
  });

  app.get('/api/traffic/state/:state', (req, res) => {
    const result = engine.getTrafficByState(req.params.state);
    res.setHeader('X-Served-By', result.servedBy);
    res.setHeader('X-Primary-Node', result.primaryNode);
    res.setHeader('X-Failover-Used', String(result.failoverUsed));
    res.json(result.events);
  });

  app.get('/api/servers/status', (_req, res) => {
    res.json(engine.getServersStatus());
  });

  app.post('/api/servers/:serverName/stop', (req, res) => {
    const updated = engine.stopNode(req.params.serverName);
    if (!updated) {
      return res.status(404).json({ error: 'Unknown storage node' });
    }
    return res.json(updated);
  });

  app.post('/api/servers/:serverName/start', (req, res) => {
    const updated = engine.startNode(req.params.serverName);
    if (!updated) {
      return res.status(404).json({ error: 'Unknown storage node' });
    }
    return res.json(updated);
  });

  app.get('/api/data/replication', (_req, res) => {
    res.json(engine.getReplicationStats());
  });

  app.get('/api/faults', (_req, res) => {
    res.json(engine.getFaults());
  });

  app.get('/api/faults/history', (_req, res) => {
    res.json(engine.getFaultHistory());
  });

  // =========================================================================
  // ANALYTICS ENGINE ROUTES (preserved from AnalyticsController.java)
  // =========================================================================
  app.get('/api/analytics/trends', (req, res) => {
    const timeframe = (req.query.timeframe as 'today' | 'week' | 'month') || 'today';
    res.json(engine.getAnalyticsTrends(timeframe));
  });

  app.get('/api/analytics/karnataka', (req, res) => {
    const timeframe = (req.query.timeframe as 'today' | 'week' | 'month') || 'today';
    res.json(engine.getKarnatakaAnalytics(timeframe));
  });

  // =========================================================================
  // INGESTION & DLQ ROUTES (preserved from IngestionController.java)
  // =========================================================================
  app.post('/api/ingest/batch', (req, res) => {
    const events = req.body;
    if (!Array.isArray(events) || events.length === 0) {
      return res.status(400).send('Empty payload');
    }
    const result = engine.ingestBatch(events, true);
    return res.json({ status: 'Received', ...result });
  });

  app.get('/api/ingest/dlq', (_req, res) => {
    res.json(engine.getDlqEvents());
  });

  // =========================================================================
  // FAULT DETECTOR & STORAGE NODE ROUTES
  // =========================================================================
  app.post('/api/health/heartbeat', (req, res) => {
    engine.processHeartbeat(req.body);
    res.status(200).send('OK');
  });

  app.get('/api/health/status', (_req, res) => {
    res.json(engine.getServersStatus());
  });

  app.get('/api/storage/:node/health', (req, res) => {
    const data = engine.getStorageNodeData(req.params.node);
    if (data === null) return res.status(503).send('Node offline');
    return res.send('OK');
  });

  app.get('/api/storage/:node/data', (req, res) => {
    const data = engine.getStorageNodeData(req.params.node);
    if (data === null) return res.status(503).json({ error: 'Storage node offline' });
    return res.json(data);
  });

  app.get('/api/storage/:node/state/:state', (req, res) => {
    const data = engine.getStorageNodeDataByState(req.params.node, req.params.state);
    if (data === null) return res.status(503).json({ error: 'Storage node offline' });
    return res.json(data);
  });

  app.post('/api/storage/:node/replicate', (req, res) => {
    const ok = engine.replicateToNode(req.params.node, Array.isArray(req.body) ? req.body : []);
    if (!ok) return res.status(503).send('Node offline');
    return res.send('Replication Successful');
  });

  // =========================================================================
  // USER AUTH ROUTES (preserved from UserController.java)
  // =========================================================================
  app.post('/auth/signup', async (req, res) => {
    const { username, password, fullName } = req.body || {};
    const result = await engine.signup(username, password, fullName);
    res.status(result.status).json(result.body);
  });

  app.post('/auth/login', async (req, res) => {
    const { username, password } = req.body || {};
    const result = await engine.login(username, password);
    res.status(result.status).json(result.body);
  });

  // =========================================================================
  // PHASE 2: DEEP LEARNING INTEGRATION ENDPOINTS (/api/ai/*)
  // =========================================================================
  app.get('/api/ai/health', (_req, res) => {
    res.json(aiService.getHealth());
  });

  app.get('/api/ai/overview', (_req, res) => {
    res.json(aiService.getOverview());
  });

  app.get('/api/ai/predictions', (req, res) => {
    const roadId = typeof req.query.roadId === 'string' ? req.query.roadId : undefined;
    const limit = Number(req.query.limit || 50);
    res.json(aiService.getPredictions(roadId, Number.isFinite(limit) ? limit : 50));
  });

  app.get('/api/ai/congestion', (req, res) => {
    const roadId = typeof req.query.roadId === 'string' ? req.query.roadId : undefined;
    const limit = Number(req.query.limit || 50);
    res.json(aiService.getCongestion(roadId, Number.isFinite(limit) ? limit : 50));
  });

  app.get('/api/ai/anomalies', (req, res) => {
    const roadId = typeof req.query.roadId === 'string' ? req.query.roadId : undefined;
    const limit = Number(req.query.limit || 50);
    res.json(aiService.getAnomalies(roadId, Number.isFinite(limit) ? limit : 50));
  });

  app.get('/api/ai/traffic-history', (req, res) => {
    const roadId = typeof req.query.roadId === 'string' ? req.query.roadId : undefined;
    res.json(aiService.getTrafficHistory(roadId));
  });

  app.get('/api/ai/analytics', (_req, res) => {
    res.json(aiService.getAnalytics());
  });

  app.get('/api/ai/model-performance', async (_req, res) => {
    const perf = await aiService.getModelPerformance();
    res.json(perf);
  });

  app.get('/api/ai/model-status', async (_req, res) => {
    const status = await aiService.getModelStatus();
    res.json(status);
  });

  app.post('/api/ai/simulate-anomaly', async (req, res) => {
    const roadId = typeof req.body?.roadId === 'string' ? req.body.roadId : 'BLR-CORR-01';
    const result = await aiService.injectSimulatedAnomaly(roadId);
    if (!result.accepted) {
      return res.status(503).json(result);
    }
    return res.json(result);
  });

  app.post('/api/ai/chaos/stop', (_req, res) => {
    aiService.stopLocalPythonService(true);
    res.json(aiService.getHealth());
  });

  app.post('/api/ai/chaos/start', async (_req, res) => {
    await aiService.startLocalPythonService();
    res.json(aiService.getHealth());
  });

  app.get('/api/ai/plots/:filename', (req, res) => {
    const filename = path.basename(req.params.filename);
    if (!ALLOWED_PLOTS.has(filename)) {
      return res.status(404).json({ error: 'Unknown evaluation plot' });
    }
    const plotPath = path.join(__dirname, 'deep-learning-engine/results', filename);
    if (!fs.existsSync(plotPath)) {
      return res.status(404).json({ error: 'Evaluation plot not generated yet' });
    }
    return res.sendFile(plotPath);
  });

  // =========================================================================
  // VITE / STATIC FRONTEND SERVING
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // =========================================================================
  // HTTP + WEBSOCKET SERVER ON PORT 3000
  // =========================================================================
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/live-updates' });

  wss.on('connection', (ws) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'snapshot',
          events: engine.getLiveTraffic(50),
          overview: engine.getDashboardOverview(),
          servers: engine.getServersStatus(),
          replication: engine.getReplicationStats(),
          aiOverview: aiService.getOverview(),
          aiHealth: aiService.getHealth(),
        })
      );
    }
  });

  engine.subscribeStream((batch) => {
    if (wss.clients.size === 0) return;
    const payload = JSON.stringify({
      type: 'traffic',
      events: batch,
      overview: engine.getDashboardOverview(),
      servers: engine.getServersStatus(),
      replication: engine.getReplicationStats(),
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  });

  aiService.subscribe((aiPayload) => {
    if (wss.clients.size === 0) return;
    const payload = JSON.stringify({
      type: 'ai_update',
      ...aiPayload,
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  });

  const cleanup = () => {
    aiService.stop();
    engine.stop();
  };
  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Adaptive Real-Time Traffic System running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
