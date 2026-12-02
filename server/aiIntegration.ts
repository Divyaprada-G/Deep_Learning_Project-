import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdaptiveRecommendation,
  AiOverview,
  AiServiceHealth,
  AnomalyRecord,
  CircuitState,
  CongestionCategory,
  CongestionRecord,
  CorridorObservation,
  KafkaTopicStats,
  PredictionRecord,
  TrafficEvent,
} from '../src/types/traffic.js';
import { redisCache, type TrafficPlatformEngine } from './trafficEngine.js';

interface CorridorDef {
  roadId: string;
  city: string;
  state: string;
  region: string;
  demand: number;
}

const CORRIDORS: CorridorDef[] = [
  { roadId: 'BLR-CORR-01', city: 'Bengaluru', state: 'Karnataka', region: 'SOUTH', demand: 1.15 },
  { roadId: 'DEL-CORR-01', city: 'Delhi', state: 'Delhi', region: 'NORTH', demand: 1.0 },
  { roadId: 'MUM-CORR-01', city: 'Mumbai', state: 'Maharashtra', region: 'WEST', demand: 1.08 },
];

interface PyAnalyzeResponse {
  traffic_prediction: {
    predicted_traffic_volume: number;
    prediction_horizon_steps: number;
    prediction_horizon_minutes: number;
    uncertainty_std: number | null;
    confidence_interval_95: [number, number] | null;
    model_version: string;
    processing_time_ms: number;
  };
  congestion_classification: {
    congestion_level: CongestionCategory;
    probabilities: Record<string, number>;
    confidence: number;
    model_version: string;
    processing_time_ms: number;
  };
  anomaly_detection: {
    is_anomaly: boolean;
    status: 'ANOMALOUS' | 'NORMAL';
    reconstruction_error: number;
    anomaly_threshold: number;
    effective_threshold: number;
    anomaly_score: number;
    severity: 'NORMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
    timestamp: string;
    features: Record<string, number>;
    model_version: string;
    processing_time_ms: number;
  };
  model_versions: Record<string, string>;
  processing_time_ms: number;
}

type AiStreamListener = (payload: {
  overview: AiOverview;
  health: AiServiceHealth;
  latestPrediction?: PredictionRecord;
  latestCongestion?: CongestionRecord;
  latestAnomaly?: AnomalyRecord;
  recommendations: AdaptiveRecommendation[];
}) => void;

export class DeepLearningIntegrationService {
  private readonly dlEngineUrl: string;
  private readonly rootDir: string;
  private pyProcess: ChildProcess | null = null;
  private pyManaged = false;
  private manuallyStopped = false;

  // Time-window aggregation buffers per corridor
  private readonly rawBuckets = new Map<string, TrafficEvent[]>();
  private readonly corridorHistories = new Map<string, CorridorObservation[]>();
  private readonly processedWindowKeys = new Set<string>();

  // Persisted AI result stores (mirrors PostgreSQL schema tables)
  private readonly predictions: PredictionRecord[] = [];
  private readonly congestions: CongestionRecord[] = [];
  private readonly anomalies: AnomalyRecord[] = [];
  private readonly anomalyCooldown = new Map<string, number>();
  private readonly recommendations: AdaptiveRecommendation[] = [];
  private readonly aiDlq: Array<{ roadId: string; reason: string; timestamp: string }> = [];

  // Kafka topic counters
  private readonly topicStats = new Map<string, KafkaTopicStats>();

  // Circuit breaker & resilience state
  private circuitState: CircuitState = 'CLOSED';
  private consecutiveFailures = 0;
  private circuitOpenedAt = 0;
  private lastSuccessfulInferenceAt: string | null = null;
  private lastError: string | null = null;
  private modelsLoaded = false;

  private readonly listeners = new Set<AiStreamListener>();
  private aggregationTimer?: NodeJS.Timeout;
  private cursor = 0;
  private cycleInFlight = false;

  private static readonly WINDOW_INTERVAL_MS = 5000;
  private static readonly MAX_HISTORY_PER_CORRIDOR = 60;
  private static readonly MAX_RECORDS = 150;
  private static readonly CIRCUIT_FAILURE_THRESHOLD = 3;
  private static readonly CIRCUIT_COOLDOWN_MS = 15000;
  private static readonly REQUEST_TIMEOUT_MS = 8000;
  private static readonly ANOMALY_DEDUP_MS = 12000;

  constructor(
    private readonly trafficEngine: TrafficPlatformEngine,
    rootDir: string,
    dlEngineUrl = process.env.DL_ENGINE_URL || 'http://127.0.0.1:8090'
  ) {
    this.rootDir = rootDir;
    this.dlEngineUrl = dlEngineUrl.replace(/\/$/, '');

    for (const c of CORRIDORS) {
      this.rawBuckets.set(c.roadId, []);
      this.corridorHistories.set(c.roadId, []);
    }

    const topics = [
      'traffic-events',
      'traffic-prediction-results',
      'congestion-classification-results',
      'traffic-anomaly-alerts',
      'deep-learning-analysis-results',
      'traffic-ai-dlq',
    ];
    for (const t of topics) {
      this.topicStats.set(t, { topic: t, publishedCount: 0, lastEventAt: null });
    }

    this.seedCorridorHistory();
  }

  private seedCorridorHistory(): void {
    // Seed 18 historical 5-minute corridor intervals so LSTM sliding windows (len=12)
    // are immediately available on boot.
    const now = Date.now();
    for (const corr of CORRIDORS) {
      const list: CorridorObservation[] = [];
      for (let i = 18; i >= 1; i--) {
        const ts = new Date(now - i * 5 * 60 * 1000);
        const hour = ts.getUTCHours() + ts.getUTCMinutes() / 60;
        const rush = Math.exp(-((hour - 9) ** 2) / 5) + Math.exp(-((hour - 18.5) ** 2) / 5);
        const density = Number((18 + 34 * rush * corr.demand + Math.sin(i * 0.4) * 4).toFixed(2));
        const speed = Number(Math.max(12, 62 - density * 0.62).toFixed(2));
        const volume = Number((density * speed * 0.14).toFixed(2));
        const queue = Number(Math.max(0, (density - 24) * 0.55).toFixed(2));
        list.push({
          roadId: corr.roadId,
          city: corr.city,
          state: corr.state,
          region: corr.region,
          timestamp: ts.toISOString(),
          traffic_volume: volume,
          average_speed: speed,
          vehicle_density: density,
          queue_length: queue,
          sampleCount: 45,
        });
      }
      this.corridorHistories.set(corr.roadId, list);
    }
  }

  public async start(): Promise<void> {
    await this.ensureLocalPythonService();

    // Subscribe to live traffic-events stream and buffer per corridor
    this.trafficEngine.subscribeStream((batch) => {
      this.recordTopicEvent('traffic-events', batch.length);
      for (const ev of batch) {
        const corr = CORRIDORS.find((c) => c.region === ev.region);
        if (corr) {
          const bucket = this.rawBuckets.get(corr.roadId)!;
          bucket.push(ev);
          if (bucket.length > 500) bucket.shift();
        }
      }
    });

    // Run immediate initial inference cycle once Python is warm, then every 5s
    setTimeout(() => {
      void this.runCycleForAllCorridors();
    }, 1500);

    this.aggregationTimer = setInterval(() => {
      void this.runSingleCorridorCycle();
    }, DeepLearningIntegrationService.WINDOW_INTERVAL_MS);
  }

  public stop(): void {
    if (this.aggregationTimer) {
      clearInterval(this.aggregationTimer);
      this.aggregationTimer = undefined;
    }
    this.stopLocalPythonService(false);
  }

  private getLocalUvicornPath(): string | null {
    const candidates = [
      '/tmp/dl_venv/bin/uvicorn',
      path.join(this.rootDir, 'deep-learning-engine/.venv/bin/uvicorn'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  public async ensureLocalPythonService(): Promise<boolean> {
    if (this.manuallyStopped) return false;
    // First probe if external/existing service is already listening
    if (await this.probeHealth()) {
      return true;
    }

    const uvicornBin = this.getLocalUvicornPath();
    if (!uvicornBin || this.pyProcess) {
      return false;
    }

    const dlDir = path.join(this.rootDir, 'deep-learning-engine');
    if (!fs.existsSync(dlDir)) return false;

    this.pyManaged = true;
    this.pyProcess = spawn(
      uvicornBin,
      ['app.main:app', '--host', '127.0.0.1', '--port', '8090', '--log-level', 'warning'],
      {
        cwd: dlDir,
        env: {
          ...process.env,
          PYTHONPATH: dlDir,
          TF_CPP_MIN_LOG_LEVEL: '2',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    this.pyProcess.on('exit', () => {
      this.pyProcess = null;
      this.modelsLoaded = false;
    });

    // Wait briefly up to 12s for TensorFlow FastAPI startup
    for (let i = 0; i < 24; i++) {
      if (await this.probeHealth()) {
        this.circuitState = 'CLOSED';
        this.consecutiveFailures = 0;
        this.lastError = null;
        return true;
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  }

  public stopLocalPythonService(markManual = true): void {
    if (markManual) this.manuallyStopped = true;
    if (this.pyProcess) {
      this.pyProcess.kill('SIGTERM');
      this.pyProcess = null;
    }
    this.modelsLoaded = false;
    if (markManual) {
      this.circuitState = 'OPEN';
      this.circuitOpenedAt = Date.now();
      this.lastError = 'Deep Learning service stopped for fault-tolerance simulation';
      this.emitUpdate();
    }
  }

  public async startLocalPythonService(): Promise<boolean> {
    this.manuallyStopped = false;
    this.circuitState = 'HALF_OPEN';
    const ok = await this.ensureLocalPythonService();
    if (ok) {
      await this.runCycleForAllCorridors();
    }
    this.emitUpdate();
    return ok;
  }

  private async probeHealth(): Promise<boolean> {
    try {
      const res = await this.fetchWithTimeout(`${this.dlEngineUrl}/health`, { method: 'GET' }, 1500);
      if (!res.ok) return false;
      const body = (await res.json()) as { models_ready?: boolean };
      this.modelsLoaded = Boolean(body.models_ready);
      return true;
    } catch {
      return false;
    }
  }

  public subscribe(listener: AiStreamListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitUpdate(
    latestPrediction?: PredictionRecord,
    latestCongestion?: CongestionRecord,
    latestAnomaly?: AnomalyRecord
  ): void {
    const payload = {
      overview: this.getOverview(),
      health: this.getHealth(),
      latestPrediction,
      latestCongestion,
      latestAnomaly,
      recommendations: this.recommendations.slice(0, 10),
    };
    for (const l of this.listeners) {
      l(payload);
    }
  }

  private recordTopicEvent(topic: string, count = 1): void {
    const entry = this.topicStats.get(topic);
    if (entry) {
      entry.publishedCount += count;
      entry.lastEventAt = new Date().toISOString();
    }
  }

  private aggregateBucketToObservation(corr: CorridorDef): CorridorObservation {
    const bucket = this.rawBuckets.get(corr.roadId) || [];
    const batch = bucket.splice(0, bucket.length);

    const history = this.corridorHistories.get(corr.roadId)!;
    const prev = history[history.length - 1];
    const nowIso = new Date().toISOString();

    if (batch.length === 0) {
      // Smooth continuation if no new raw events arrived in this 5s window
      const jitter = (Math.random() - 0.5) * 3;
      const density = Number(Math.max(8, Math.min(90, (prev?.vehicle_density ?? 28) + jitter)).toFixed(2));
      const speed = Number(Math.max(10, Math.min(75, 68 - density * 0.6)).toFixed(2));
      const volume = Number((density * speed * 0.14).toFixed(2));
      const queue = Number(Math.max(0, (density - 24) * 0.55).toFixed(2));
      return {
        roadId: corr.roadId,
        city: corr.city,
        state: corr.state,
        region: corr.region,
        timestamp: nowIso,
        traffic_volume: volume,
        average_speed: speed,
        vehicle_density: density,
        queue_length: queue,
        sampleCount: 0,
      };
    }

    const avgSpeed = batch.reduce((s, e) => s + e.speed, 0) / batch.length;
    const avgCong = batch.reduce((s, e) => s + e.congestionLevel, 0) / batch.length;
    const density = Number(Math.max(8, Math.min(95, 12 + avgCong * 0.72 * corr.demand)).toFixed(2));
    const speed = Number(Math.max(5, Math.min(82, avgSpeed)).toFixed(2));
    const volume = Number(Math.max(20, density * speed * 0.14).toFixed(2));
    const queue = Number(Math.max(0, (density - 24) * 0.6).toFixed(2));

    return {
      roadId: corr.roadId,
      city: corr.city,
      state: corr.state,
      region: corr.region,
      timestamp: nowIso,
      traffic_volume: volume,
      average_speed: speed,
      vehicle_density: density,
      queue_length: queue,
      sampleCount: batch.length,
    };
  }

  private async runCycleForAllCorridors(): Promise<void> {
    if (this.cycleInFlight) return;
    this.cycleInFlight = true;
    try {
      for (const corr of CORRIDORS) {
        const obs = this.aggregateBucketToObservation(corr);
        await this.processCorridorObservation(corr, obs);
      }
    } finally {
      this.cycleInFlight = false;
    }
  }

  private async runSingleCorridorCycle(): Promise<void> {
    if (this.cycleInFlight) return;
    this.cycleInFlight = true;
    try {
      const corr = CORRIDORS[this.cursor % CORRIDORS.length];
      this.cursor += 1;
      const obs = this.aggregateBucketToObservation(corr);
      await this.processCorridorObservation(corr, obs);
    } finally {
      this.cycleInFlight = false;
    }
  }

  public async injectSimulatedAnomaly(roadId = 'BLR-CORR-01'): Promise<{
    accepted: boolean;
    anomaly?: AnomalyRecord;
    error?: string;
  }> {
    const corr = CORRIDORS.find((c) => c.roadId === roadId) || CORRIDORS[0];
    const anomalousObs: CorridorObservation = {
      roadId: corr.roadId,
      city: corr.city,
      state: corr.state,
      region: corr.region,
      timestamp: new Date().toISOString(),
      traffic_volume: 495.0,
      average_speed: 5.8,
      vehicle_density: 112.0,
      queue_length: 78.0,
      sampleCount: 150,
    };
    const res = await this.processCorridorObservation(corr, anomalousObs, true);
    return {
      accepted: res !== null,
      anomaly: res?.anomaly,
      error: res === null ? this.lastError || 'Deep Learning service unavailable' : undefined,
    };
  }

  private async processCorridorObservation(
    corr: CorridorDef,
    obs: CorridorObservation,
    bypassCooldown = false
  ): Promise<{ prediction: PredictionRecord; congestion: CongestionRecord; anomaly: AnomalyRecord } | null> {
    const dedupKey = `${corr.roadId}::${obs.timestamp}`;
    if (this.processedWindowKeys.has(dedupKey)) return null;
    this.processedWindowKeys.add(dedupKey);
    if (this.processedWindowKeys.size > 1000) {
      const first = this.processedWindowKeys.values().next().value;
      if (first) this.processedWindowKeys.delete(first);
    }

    const history = this.corridorHistories.get(corr.roadId)!;
    history.push(obs);
    if (history.length > DeepLearningIntegrationService.MAX_HISTORY_PER_CORRIDOR) {
      history.shift();
    }

    if (history.length < 12) return null;

    // Circuit Breaker Check
    if (this.circuitState === 'OPEN') {
      if (Date.now() - this.circuitOpenedAt < DeepLearningIntegrationService.CIRCUIT_COOLDOWN_MS) {
        return null;
      }
      this.circuitState = 'HALF_OPEN';
    }

    const windowSeq = history.slice(-12).map((item) => ({
      traffic_volume: item.traffic_volume,
      average_speed: item.average_speed,
      vehicle_density: item.vehicle_density,
      queue_length: item.queue_length,
      timestamp: item.timestamp,
      road_id: item.roadId,
    }));

    try {
      const pyRes = await this.callPythonAnalyzeWithRetry({
        sequence: windowSeq,
        horizon: 1,
        sensitivity: 1.0,
      });

      this.circuitState = 'CLOSED';
      this.consecutiveFailures = 0;
      this.modelsLoaded = true;
      this.lastError = null;
      this.lastSuccessfulInferenceAt = new Date().toISOString();

      const eventId = crypto.randomUUID();
      const predRec: PredictionRecord = {
        eventId,
        roadId: corr.roadId,
        city: corr.city,
        observedAt: obs.timestamp,
        currentVolume: obs.traffic_volume,
        predictedVolume: pyRes.traffic_prediction.predicted_traffic_volume,
        predictionHorizonSteps: pyRes.traffic_prediction.prediction_horizon_steps,
        predictionHorizonMinutes: pyRes.traffic_prediction.prediction_horizon_minutes,
        uncertaintyStd: pyRes.traffic_prediction.uncertainty_std,
        confidenceInterval95: pyRes.traffic_prediction.confidence_interval_95,
        modelVersion: pyRes.traffic_prediction.model_version,
        processingTimeMs: pyRes.processing_time_ms,
        stale: false,
      };

      const congRec: CongestionRecord = {
        eventId,
        roadId: corr.roadId,
        city: corr.city,
        observedAt: obs.timestamp,
        trafficVolume: obs.traffic_volume,
        averageSpeed: obs.average_speed,
        vehicleDensity: obs.vehicle_density,
        queueLength: obs.queue_length,
        congestionLevel: pyRes.congestion_classification.congestion_level,
        confidence: pyRes.congestion_classification.confidence,
        probabilities: pyRes.congestion_classification.probabilities,
        modelVersion: pyRes.congestion_classification.model_version,
        stale: false,
      };

      const anomRec: AnomalyRecord = {
        eventId,
        roadId: corr.roadId,
        city: corr.city,
        observedAt: pyRes.anomaly_detection.timestamp || obs.timestamp,
        isAnomaly: pyRes.anomaly_detection.is_anomaly,
        status: pyRes.anomaly_detection.status,
        reconstructionError: pyRes.anomaly_detection.reconstruction_error,
        anomalyThreshold: pyRes.anomaly_detection.anomaly_threshold,
        effectiveThreshold: pyRes.anomaly_detection.effective_threshold,
        anomalyScore: pyRes.anomaly_detection.anomaly_score,
        severity: pyRes.anomaly_detection.severity,
        trafficVolume: obs.traffic_volume,
        averageSpeed: obs.average_speed,
        vehicleDensity: obs.vehicle_density,
        queueLength: obs.queue_length,
        modelVersion: pyRes.anomaly_detection.model_version,
      };

      // Persist & publish to Kafka result topics
      this.predictions.unshift(predRec);
      if (this.predictions.length > DeepLearningIntegrationService.MAX_RECORDS) this.predictions.pop();
      this.recordTopicEvent('traffic-prediction-results');

      this.congestions.unshift(congRec);
      if (this.congestions.length > DeepLearningIntegrationService.MAX_RECORDS) this.congestions.pop();
      this.recordTopicEvent('congestion-classification-results');

      this.recordTopicEvent('deep-learning-analysis-results');

      if (anomRec.isAnomaly) {
        const lastAlertAt = this.anomalyCooldown.get(corr.roadId) ?? 0;
        if (bypassCooldown || Date.now() - lastAlertAt > DeepLearningIntegrationService.ANOMALY_DEDUP_MS) {
          this.anomalies.unshift(anomRec);
          if (this.anomalies.length > DeepLearningIntegrationService.MAX_RECORDS) this.anomalies.pop();
          this.anomalyCooldown.set(corr.roadId, Date.now());
          this.recordTopicEvent('traffic-anomaly-alerts');
        }
      }

      this.evaluateAdaptiveRules(corr, obs, predRec, congRec, anomRec);
      redisCache.set('ai-overview', this.getOverview(), 4000);
      this.emitUpdate(predRec, congRec, anomRec.isAnomaly ? anomRec : undefined);

      return { prediction: predRec, congestion: congRec, anomaly: anomRec };
    } catch (err) {
      this.consecutiveFailures += 1;
      this.lastError = err instanceof Error ? err.message : 'Inference call failed';
      if (this.consecutiveFailures >= DeepLearningIntegrationService.CIRCUIT_FAILURE_THRESHOLD) {
        this.circuitState = 'OPEN';
        this.circuitOpenedAt = Date.now();
      }
      this.aiDlq.unshift({
        roadId: corr.roadId,
        reason: this.lastError,
        timestamp: new Date().toISOString(),
      });
      if (this.aiDlq.length > 50) this.aiDlq.pop();
      this.recordTopicEvent('traffic-ai-dlq');
      this.emitUpdate();
      return null;
    }
  }

  private evaluateAdaptiveRules(
    corr: CorridorDef,
    obs: CorridorObservation,
    pred: PredictionRecord,
    cong: CongestionRecord,
    anom: AnomalyRecord
  ): void {
    const newRecs: AdaptiveRecommendation[] = [];
    const ts = new Date().toISOString();

    if (cong.congestionLevel === 'SEVERE') {
      newRecs.push({
        id: crypto.randomUUID(),
        roadId: corr.roadId,
        city: corr.city,
        severity: 'CRITICAL',
        ruleTriggered: 'DNN_SEVERE_CONGESTION',
        message: `Prioritize inspection on ${corr.roadId} (${corr.city}); severe congestion detected (${Math.round(cong.confidence * 100)}% confidence). Recommend reviewing signal timing.`,
        advisoryOnly: true,
        timestamp: ts,
      });
    } else if (
      cong.congestionLevel === 'HIGH' &&
      pred.predictedVolume > obs.traffic_volume * 1.08
    ) {
      const pct = Math.round(((pred.predictedVolume - obs.traffic_volume) / Math.max(1, obs.traffic_volume)) * 100);
      newRecs.push({
        id: crypto.randomUUID(),
        roadId: corr.roadId,
        city: corr.city,
        severity: 'WARNING',
        ruleTriggered: 'LSTM_RISING_DEMAND_HIGH_CONGESTION',
        message: `Increase monitoring on ${corr.roadId}: high congestion with +${pct}% forecasted volume in next ${pred.predictionHorizonMinutes}m.`,
        advisoryOnly: true,
        timestamp: ts,
      });
    }

    if (anom.isAnomaly && obs.average_speed < 15) {
      newRecs.push({
        id: crypto.randomUUID(),
        roadId: corr.roadId,
        city: corr.city,
        severity: 'CRITICAL',
        ruleTriggered: 'AUTOENCODER_SPEED_DROP_ANOMALY',
        message: `Flag unusual speed reduction (${obs.average_speed} km/h) on ${corr.roadId}; Autoencoder MSE ${anom.reconstructionError.toFixed(4)} > threshold ${anom.effectiveThreshold.toFixed(4)}.`,
        advisoryOnly: true,
        timestamp: ts,
      });
    }

    if (obs.queue_length >= 22) {
      newRecs.push({
        id: crypto.randomUUID(),
        roadId: corr.roadId,
        city: corr.city,
        severity: 'WARNING',
        ruleTriggered: 'QUEUE_SPILLOVER_ADVISORY',
        message: `Increasing queue length (${obs.queue_length} vehicles) on ${corr.roadId}; recommend reviewing upstream intersection cycle split.`,
        advisoryOnly: true,
        timestamp: ts,
      });
    }

    for (const r of newRecs) {
      // Avoid immediate duplicate rule spam for same corridor within 15s
      const recentSame = this.recommendations.find(
        (existing) =>
          existing.roadId === r.roadId &&
          existing.ruleTriggered === r.ruleTriggered &&
          Date.now() - new Date(existing.timestamp).getTime() < 15000
      );
      if (!recentSame) {
        this.recommendations.unshift(r);
      }
    }
    if (this.recommendations.length > 40) {
      this.recommendations.length = 40;
    }
  }

  private async callPythonAnalyzeWithRetry(payload: unknown): Promise<PyAnalyzeResponse> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await this.fetchWithTimeout(
          `${this.dlEngineUrl}/api/v1/analyze`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          },
          DeepLearningIntegrationService.REQUEST_TIMEOUT_MS
        );
        if (!res.ok) {
          throw new Error(`DL Engine HTTP ${res.status}`);
        }
        return (await res.json()) as PyAnalyzeResponse;
      } catch (err) {
        lastErr = err;
        if (attempt === 0) await new Promise((r) => setTimeout(r, 200));
      }
    }
    throw lastErr;
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  public getHealth(): AiServiceHealth {
    const running = this.pyProcess !== null || this.modelsLoaded;
    const status: AiServiceHealth['dlServiceStatus'] =
      this.circuitState === 'OPEN' || !running
        ? 'UNAVAILABLE'
        : this.consecutiveFailures > 0
          ? 'DEGRADED'
          : 'ONLINE';

    return {
      dlServiceStatus: status,
      circuitBreakerState: this.circuitState,
      consecutiveFailures: this.consecutiveFailures,
      lastSuccessfulInferenceAt: this.lastSuccessfulInferenceAt,
      lastError: this.lastError,
      staleFallbackActive: status !== 'ONLINE' && this.predictions.length > 0,
      modelsLoaded: this.modelsLoaded,
      pythonProcessManaged: this.pyManaged,
      pythonProcessRunning: this.pyProcess !== null,
    };
  }

  public getOverview(): AiOverview {
    const platformOverview = this.trafficEngine.getDashboardOverview();
    const health = this.getHealth();
    const isStale = health.dlServiceStatus !== 'ONLINE';
    const latestPred = this.predictions[0];
    const latestCong = this.congestions[0];

    const latestByCorridor = CORRIDORS.map((c) => {
      const h = this.corridorHistories.get(c.roadId);
      return h?.[h.length - 1]?.traffic_volume ?? 0;
    });
    const avgCurrentVol = Math.round(
      latestByCorridor.reduce((a, b) => a + b, 0) / Math.max(1, latestByCorridor.length)
    );

    return {
      totalVehiclesProcessed: platformOverview.totalProcessed ?? platformOverview.trafficLoad,
      currentTrafficVolume: latestPred ? Math.round(latestPred.currentVolume) : avgCurrentVol,
      predictedFutureVolume: latestPred ? Math.round(latestPred.predictedVolume) : avgCurrentVol,
      currentCongestionLevel: latestCong ? latestCong.congestionLevel : 'UNKNOWN',
      activeAnomaliesCount: this.anomalies.length,
      totalObservationsAnalyzed: this.predictions.length,
      activeJunctions: CORRIDORS.length,
      dlServiceStatus: health.dlServiceStatus,
      circuitBreakerState: health.circuitBreakerState,
      stale: isStale,
      lastUpdatedAt: this.lastSuccessfulInferenceAt,
    };
  }

  public getPredictions(roadId?: string, limit = 50): PredictionRecord[] {
    const isStale = this.getHealth().dlServiceStatus !== 'ONLINE';
    const filtered = roadId ? this.predictions.filter((p) => p.roadId === roadId) : this.predictions;
    return filtered.slice(0, limit).map((p) => ({ ...p, stale: isStale }));
  }

  public getCongestion(roadId?: string, limit = 50) {
    const isStale = this.getHealth().dlServiceStatus !== 'ONLINE';
    const filtered = roadId ? this.congestions.filter((c) => c.roadId === roadId) : this.congestions;
    const latestPerJunction = CORRIDORS.map((c) => {
      const latest = this.congestions.find((item) => item.roadId === c.roadId);
      return latest ? { ...latest, stale: isStale } : null;
    }).filter(Boolean);

    const distribution: Record<CongestionCategory, number> = {
      LOW: 0,
      MODERATE: 0,
      HIGH: 0,
      SEVERE: 0,
    };
    for (const item of filtered) {
      distribution[item.congestionLevel] = (distribution[item.congestionLevel] || 0) + 1;
    }

    return {
      distribution,
      latestPerJunction,
      history: filtered.slice(0, limit).map((c) => ({ ...c, stale: isStale })),
    };
  }

  public getAnomalies(roadId?: string, limit = 50): AnomalyRecord[] {
    const filtered = roadId ? this.anomalies.filter((a) => a.roadId === roadId) : this.anomalies;
    return filtered.slice(0, limit);
  }

  public getTrafficHistory(roadId?: string) {
    if (roadId && this.corridorHistories.has(roadId)) {
      return {
        roadId,
        observations: this.corridorHistories.get(roadId)!,
        predictions: this.getPredictions(roadId, 30),
      };
    }
    const all: Record<string, CorridorObservation[]> = {};
    for (const [k, v] of this.corridorHistories.entries()) {
      all[k] = v;
    }
    return {
      corridors: all,
      predictions: this.getPredictions(undefined, 30),
    };
  }

  public getAnalytics() {
    return {
      kafkaTopics: Array.from(this.topicStats.values()),
      recommendations: this.recommendations.slice(0, 12),
      aiDeadLetterQueue: this.aiDlq.slice(0, 15),
      health: this.getHealth(),
    };
  }

  public async getModelPerformance() {
    const cacheKey = 'ai-model-performance';
    try {
      const res = await this.fetchWithTimeout(`${this.dlEngineUrl}/api/v1/metrics`, { method: 'GET' }, 2000);
      if (res.ok) {
        const data = await res.json();
        redisCache.set(cacheKey, data, 30000);
        return { ...data, stale: false, source: 'live-python-engine' };
      }
    } catch {
      // Fallback to disk results or cached metrics if Python engine is temporarily offline
    }

    const cached = redisCache.get<Record<string, unknown>>(cacheKey);
    if (cached) {
      return { ...cached, stale: true, source: 'redis-cache-fallback' };
    }

    // Read real saved Phase 1 evaluation artifacts from disk so metrics are always real, never fabricated
    const resultsDir = path.join(this.rootDir, 'deep-learning-engine/results');
    const statsPath = path.join(this.rootDir, 'deep-learning-engine/datasets/dataset_statistics.json');
    const readJson = (p: string) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) : null);

    return {
      runtime_inference_stats: null,
      evaluation_metrics: {
        lstm: readJson(path.join(resultsDir, 'lstm_metrics.json')),
        dnn: readJson(path.join(resultsDir, 'dnn_metrics.json')),
        autoencoder: readJson(path.join(resultsDir, 'autoencoder_metrics.json')),
      },
      dataset_statistics: readJson(statsPath),
      stale: this.getHealth().dlServiceStatus !== 'ONLINE',
      source: 'saved-evaluation-artifacts',
    };
  }

  public async getModelStatus() {
    try {
      const res = await this.fetchWithTimeout(`${this.dlEngineUrl}/api/v1/models/status`, { method: 'GET' }, 2000);
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Fall back to saved model_metadata.json status
    }

    const metaPath = path.join(this.rootDir, 'deep-learning-engine/app/artifacts/model_metadata.json');
    const metadata = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf-8')) : null;
    return {
      all_ready: false,
      dl_service_reachable: false,
      metadata,
    };
  }
}
