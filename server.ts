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
  app.use(express.json({ limit: '1mb' }));

  const engine = new TrafficPlatformEngine();
  engine.start();

  const aiService = new DeepLearningIntegrationService(engine, __dirname);
  await aiService.start();

  // Simulated Regional Traffic & Failover Routes
  app.get('/api/dashboard/overview', (_req, res) => {
    res.json(engine.getDashboardOverview());
  });

  app.get('/api/traffic/live', (_req, res) => {
    res.json(engine.getLiveTraffic(120));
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
    if (!updated) return res.status(404).json({ error: 'Unknown simulated node' });
    return res.json(updated);
  });

  app.post('/api/servers/:serverName/start', (req, res) => {
    const updated = engine.startNode(req.params.serverName);
    if (!updated) return res.status(404).json({ error: 'Unknown simulated node' });
    return res.json(updated);
  });

  app.get('/api/faults/history', (_req, res) => {
    res.json(engine.getFaultHistory());
  });

  // Deep Learning Integration Routes (proxied to local Python FastAPI engine)
  app.get('/api/ai/health', (_req, res) => {
    res.json(aiService.getHealth());
  });

  app.get('/api/ai/overview', (_req, res) => {
    res.json(aiService.getOverview());
  });

  app.get('/api/ai/predictions', (req, res) => {
    const junctionId = typeof req.query.junctionId === 'string' ? req.query.junctionId : undefined;
    const limit = Number(req.query.limit || 40);
    res.json(aiService.getPredictions(junctionId, Number.isFinite(limit) ? limit : 40));
  });

  app.post('/api/ai/predict', async (req, res) => {
    const junctionId = typeof req.body?.junctionId === 'string' ? req.body.junctionId : 'BLR-CORR-01';
    const rawHorizon = Number(req.body?.horizon || 1);
    const horizon = Number.isFinite(rawHorizon) ? Math.max(1, Math.min(6, Math.round(rawHorizon))) : 1;
    try {
      const pred = await aiService.forecastForJunction(junctionId, horizon);
      if (!pred) return res.status(400).json({ error: 'Insufficient historical intervals for LSTM window' });
      return res.json(pred);
    } catch (err) {
      return res.status(503).json({
        error: err instanceof Error ? err.message : 'Python Deep Learning engine unavailable',
      });
    }
  });

  app.get('/api/ai/congestion', (req, res) => {
    const junctionId = typeof req.query.junctionId === 'string' ? req.query.junctionId : undefined;
    const limit = Number(req.query.limit || 40);
    res.json(aiService.getCongestion(junctionId, Number.isFinite(limit) ? limit : 40));
  });

  app.get('/api/ai/anomalies', (req, res) => {
    const junctionId = typeof req.query.junctionId === 'string' ? req.query.junctionId : undefined;
    const limit = Number(req.query.limit || 40);
    res.json(aiService.getAnomalies(junctionId, Number.isFinite(limit) ? limit : 40));
  });

  app.get('/api/ai/anomaly-timeline', (req, res) => {
    const junctionId = typeof req.query.junctionId === 'string' ? req.query.junctionId : undefined;
    const limit = Number(req.query.limit || 60);
    res.json(aiService.getAnomalyTimeline(junctionId, Number.isFinite(limit) ? limit : 60));
  });

  app.get('/api/ai/traffic-history', (req, res) => {
    const junctionId = typeof req.query.junctionId === 'string' ? req.query.junctionId : undefined;
    res.json(aiService.getTrafficHistory(junctionId));
  });

  app.get('/api/ai/recommendations', (_req, res) => {
    res.json(aiService.getRecommendations());
  });

  app.get('/api/ai/model-performance', async (_req, res) => {
    res.json(await aiService.getModelPerformance());
  });

  app.get('/api/ai/model-status', async (_req, res) => {
    res.json(await aiService.getModelStatus());
  });

  app.post('/api/ai/simulate-anomaly', async (req, res) => {
    const junctionId = typeof req.body?.junctionId === 'string' ? req.body.junctionId : 'BLR-CORR-01';
    const result = await aiService.injectSimulatedAnomaly(junctionId);
    if (!result.accepted) return res.status(503).json(result);
    return res.json(result);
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

  // Vite Dev Middleware / Production Static Serving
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
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // HTTP + WebSocket Server on Port 3000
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
    });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(payload);
    }
  });

  aiService.subscribe((aiPayload) => {
    if (wss.clients.size === 0) return;
    const payload = JSON.stringify({ type: 'ai_update', ...aiPayload });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(payload);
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
