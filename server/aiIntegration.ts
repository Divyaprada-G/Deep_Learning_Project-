import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdaptiveAdvisory,
  AiOverview,
  AiServiceHealth,
  AnomalyRecord,
  CongestionCategory,
  CongestionRecord,
  CorridorObservation,
  PredictionRecord,
  TrafficEvent,
} from '../src/types/traffic.js';
import type { TrafficPlatformEngine } from './trafficEngine.js';

interface JunctionDef {
  junctionId: string;
  city: string;
  state: string;
  region: string;
  demand: number;
}

const JUNCTIONS: JunctionDef[] = [
  { junctionId: 'BLR-CORR-01', city: 'Bengaluru', state: 'Karnataka', region: 'SOUTH', demand: 1.15 },
  { junctionId: 'DEL-CORR-01', city: 'Delhi', state: 'Delhi', region: 'NORTH', demand: 1.0 },
  { junctionId: 'MUM-CORR-01', city: 'Mumbai', state: 'Maharashtra', region: 'WEST', demand: 1.08 },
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
    model_version: string;
    processing_time_ms: number;
  };
  processing_time_ms: number;
}

type AiStreamListener = (payload: {
  overview: AiOverview;
  health: AiServiceHealth;
  latestPrediction?: PredictionRecord;
  latestCongestion?: CongestionRecord;
  latestAnomaly?: AnomalyRecord;
  recommendations: AdaptiveAdvisory[];
}) => void;

/**
 * Simple bridge between the simulated traffic stream and the local Python FastAPI
 * Deep Learning Engine (LSTM, DNN, Autoencoder) running without external API keys.
 */
export class DeepLearningIntegrationService {
  private readonly dlEngineUrl: string;
  private readonly rootDir: string;
  private pyProcess: ChildProcess | null = null;

  private readonly rawBuckets = new Map<string, TrafficEvent[]>();
  private readonly junctionHistories = new Map<string, CorridorObservation[]>();
  private readonly predictions: PredictionRecord[] = [];
  private readonly congestions: CongestionRecord[] = [];
  private readonly anomalies: AnomalyRecord[] = [];
  private readonly advisories: AdaptiveAdvisory[] = [];
  private readonly anomalyCooldown = new Map<string, number>();

  private lastSuccessfulInferenceAt: string | null = null;
  private lastError: string | null = null;
  private modelsLoaded = false;
  private online = false;

  private readonly listeners = new Set<AiStreamListener>();
  private timer?: NodeJS.Timeout;
  private cursor = 0;
  private cycleInFlight = false;

  private static readonly WINDOW_INTERVAL_MS = 5000;
  private static readonly MAX_HISTORY_PER_JUNCTION = 60;
  private static readonly MAX_RECORDS = 100;
  private static readonly REQUEST_TIMEOUT_MS = 8000;
  private static readonly ANOMALY_COOLDOWN_MS = 12000;

  constructor(
    private readonly trafficEngine: TrafficPlatformEngine,
    rootDir: string,
    dlEngineUrl = process.env.DL_ENGINE_URL || 'http://127.0.0.1:8090'
  ) {
    this.rootDir = rootDir;
    this.dlEngineUrl = dlEngineUrl.replace(/\/$/, '');

    for (const j of JUNCTIONS) {
      this.rawBuckets.set(j.junctionId, []);
      this.junctionHistories.set(j.junctionId, []);
    }
    this.seedInitialHistory();
  }

  private seedInitialHistory(): void {
    // Seed 18 historical 5-minute simulated intervals so the 12-step LSTM window is ready immediately
    const now = Date.now();
    for (const j of JUNCTIONS) {
      const list: CorridorObservation[] = [];
      for (let i = 18; i >= 1; i--) {
        const ts = new Date(now - i * 5 * 60 * 1000);
        const hour = ts.getUTCHours() + ts.getUTCMinutes() / 60;
        const rush = Math.exp(-((hour - 9) ** 2) / 5) + Math.exp(-((hour - 18.5) ** 2) / 5);
        const density = Number((18 + 34 * rush * j.demand + Math.sin(i * 0.4) * 4).toFixed(2));
        const speed = Number(Math.max(12, 62 - density * 0.62).toFixed(2));
        const volume = Number((density * speed * 0.14).toFixed(2));
        const queue = Number(Math.max(0, (density - 24) * 0.55).toFixed(2));
        list.push({
          junctionId: j.junctionId,
          city: j.city,
          state: j.state,
          region: j.region,
          timestamp: ts.toISOString(),
          traffic_volume: volume,
          average_speed: speed,
          vehicle_density: density,
          queue_length: queue,
          sampleCount: 45,
        });
      }
      this.junctionHistories.set(j.junctionId, list);
    }
  }

  public async start(): Promise<void> {
    await this.ensureLocalPythonService();

    this.trafficEngine.subscribeStream((batch) => {
      for (const ev of batch) {
        const j = JUNCTIONS.find((item) => item.region === ev.region);
        if (j) {
          const bucket = this.rawBuckets.get(j.junctionId)!;
          bucket.push(ev);
          if (bucket.length > 300) bucket.shift();
        }
      }
    });

    setTimeout(() => {
      void this.runCycleForAllJunctions();
    }, 1200);

    this.timer = setInterval(() => {
      void this.runSingleJunctionCycle();
    }, DeepLearningIntegrationService.WINDOW_INTERVAL_MS);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (this.pyProcess) {
      this.pyProcess.kill('SIGTERM');
      this.pyProcess = null;
    }
  }

  private getLocalUvicornPath(): string | null {
    const candidates = [
      path.join(this.rootDir, 'deep-learning-engine/.venv/Scripts/uvicorn.exe'),
      path.join(this.rootDir, 'deep-learning-engine/.venv/bin/uvicorn'),
      '/tmp/dl_venv/bin/uvicorn',
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  public async ensureLocalPythonService(): Promise<boolean> {
    if (await this.probeHealth()) return true;

    const uvicornBin = this.getLocalUvicornPath();
    const dlDir = path.join(this.rootDir, 'deep-learning-engine');
    if (!uvicornBin || this.pyProcess || !fs.existsSync(dlDir)) {
      return false;
    }

    this.pyProcess = spawn(
      uvicornBin,
      ['app.main:app', '--host', '127.0.0.1', '--port', '8090', '--log-level', 'warning'],
      {
        cwd: dlDir,
        env: { ...process.env, PYTHONPATH: dlDir, TF_CPP_MIN_LOG_LEVEL: '2' },
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    this.pyProcess.on('exit', () => {
      this.pyProcess = null;
      this.online = false;
      this.modelsLoaded = false;
    });

    for (let i = 0; i < 24; i++) {
      if (await this.probeHealth()) return true;
      await new Promise((r) => setTimeout(r, 500));
    }
    return false;
  }

  private async probeHealth(): Promise<boolean> {
    try {
      const res = await this.fetchWithTimeout(`${this.dlEngineUrl}/health`, { method: 'GET' }, 1500);
      if (!res.ok) return false;
      const body = (await res.json()) as { models_ready?: boolean };
      this.modelsLoaded = Boolean(body.models_ready);
      this.online = true;
      this.lastError = null;
      return true;
    } catch {
      this.online = false;
      return false;
    }
  }

  public subscribe(listener: AiStreamListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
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
      recommendations: this.advisories.slice(0, 10),
    };
    for (const l of this.listeners) l(payload);
  }

  private aggregateBucketToObservation(j: JunctionDef): CorridorObservation {
    const bucket = this.rawBuckets.get(j.junctionId) || [];
    const batch = bucket.splice(0, bucket.length);
    const history = this.junctionHistories.get(j.junctionId)!;
    const prev = history[history.length - 1];
    const nowIso = new Date().toISOString();

    if (batch.length === 0) {
      const jitter = (Math.random() - 0.5) * 3;
      const density = Number(Math.max(8, Math.min(90, (prev?.vehicle_density ?? 28) + jitter)).toFixed(2));
      const speed = Number(Math.max(10, Math.min(75, 68 - density * 0.6)).toFixed(2));
      const volume = Number((density * speed * 0.14).toFixed(2));
      const queue = Number(Math.max(0, (density - 24) * 0.55).toFixed(2));
      return {
        junctionId: j.junctionId,
        city: j.city,
        state: j.state,
        region: j.region,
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
    const density = Number(Math.max(8, Math.min(95, 12 + avgCong * 0.72 * j.demand)).toFixed(2));
    const speed = Number(Math.max(5, Math.min(82, avgSpeed)).toFixed(2));
    const volume = Number(Math.max(20, density * speed * 0.14).toFixed(2));
    const queue = Number(Math.max(0, (density - 24) * 0.6).toFixed(2));

    return {
      junctionId: j.junctionId,
      city: j.city,
      state: j.state,
      region: j.region,
      timestamp: nowIso,
      traffic_volume: volume,
      average_speed: speed,
      vehicle_density: density,
      queue_length: queue,
      sampleCount: batch.length,
    };
  }

  private async runCycleForAllJunctions(): Promise<void> {
    if (this.cycleInFlight) return;
    this.cycleInFlight = true;
    try {
      for (const j of JUNCTIONS) {
        await this.processObservation(j, this.aggregateBucketToObservation(j));
      }
    } finally {
      this.cycleInFlight = false;
    }
  }

  private async runSingleJunctionCycle(): Promise<void> {
    if (this.cycleInFlight) return;
    this.cycleInFlight = true;
    try {
      const j = JUNCTIONS[this.cursor % JUNCTIONS.length];
      this.cursor += 1;
      await this.processObservation(j, this.aggregateBucketToObservation(j));
    } finally {
      this.cycleInFlight = false;
    }
  }

  public async forecastForJunction(junctionId = 'BLR-CORR-01', horizon = 1): Promise<PredictionRecord | null> {
    const j = JUNCTIONS.find((item) => item.junctionId === junctionId) || JUNCTIONS[0];
    const history = this.junctionHistories.get(j.junctionId) || [];
    if (history.length < 12) return null;

    const latestObs = history[history.length - 1];
    const windowSeq = history.slice(-12).map((item) => ({
      traffic_volume: item.traffic_volume,
      average_speed: item.average_speed,
      vehicle_density: item.vehicle_density,
      queue_length: item.queue_length,
      timestamp: item.timestamp,
      junction_id: item.junctionId,
    }));

    const res = await this.fetchWithTimeout(
      `${this.dlEngineUrl}/api/v1/predict/traffic`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sequence: windowSeq, horizon, include_uncertainty: true }),
      },
      DeepLearningIntegrationService.REQUEST_TIMEOUT_MS
    );
    if (!res.ok) {
      throw new Error(`LSTM endpoint returned HTTP ${res.status}`);
    }
    const pred = (await res.json()) as PyAnalyzeResponse['traffic_prediction'];
    return {
      eventId: crypto.randomUUID(),
      junctionId: j.junctionId,
      city: j.city,
      observedAt: latestObs.timestamp,
      currentVolume: latestObs.traffic_volume,
      predictedVolume: pred.predicted_traffic_volume,
      predictionHorizonSteps: pred.prediction_horizon_steps,
      predictionHorizonMinutes: pred.prediction_horizon_minutes,
      uncertaintyStd: pred.uncertainty_std,
      confidenceInterval95: pred.confidence_interval_95,
      modelVersion: pred.model_version,
      processingTimeMs: pred.processing_time_ms,
      stale: false,
    };
  }

  public async injectSimulatedAnomaly(junctionId = 'BLR-CORR-01'): Promise<{
    accepted: boolean;
    anomaly?: AnomalyRecord;
    error?: string;
  }> {
    const j = JUNCTIONS.find((item) => item.junctionId === junctionId) || JUNCTIONS[0];
    const abnormalObs: CorridorObservation = {
      junctionId: j.junctionId,
      city: j.city,
      state: j.state,
      region: j.region,
      timestamp: new Date().toISOString(),
      traffic_volume: 495.0,
      average_speed: 5.8,
      vehicle_density: 112.0,
      queue_length: 78.0,
      sampleCount: 150,
    };
    const res = await this.processObservation(j, abnormalObs, true);
    return {
      accepted: res !== null,
      anomaly: res?.anomaly,
      error: res === null ? this.lastError || 'Python Deep Learning engine unavailable' : undefined,
    };
  }

  private async processObservation(
    j: JunctionDef,
    obs: CorridorObservation,
    bypassCooldown = false
  ): Promise<{ prediction: PredictionRecord; congestion: CongestionRecord; anomaly: AnomalyRecord } | null> {
    const history = this.junctionHistories.get(j.junctionId)!;
    history.push(obs);
    if (history.length > DeepLearningIntegrationService.MAX_HISTORY_PER_JUNCTION) {
      history.shift();
    }
    if (history.length < 12) return null;

    const windowSeq = history.slice(-12).map((item) => ({
      traffic_volume: item.traffic_volume,
      average_speed: item.average_speed,
      vehicle_density: item.vehicle_density,
      queue_length: item.queue_length,
      timestamp: item.timestamp,
      junction_id: item.junctionId,
    }));

    try {
      const res = await this.fetchWithTimeout(
        `${this.dlEngineUrl}/api/v1/analyze`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sequence: windowSeq, horizon: 1, sensitivity: 1.0 }),
        },
        DeepLearningIntegrationService.REQUEST_TIMEOUT_MS
      );
      if (!res.ok) {
        throw new Error(`Python DL Engine HTTP ${res.status}`);
      }
      const pyRes = (await res.json()) as PyAnalyzeResponse;

      this.online = true;
      this.modelsLoaded = true;
      this.lastError = null;
      this.lastSuccessfulInferenceAt = new Date().toISOString();

      const eventId = crypto.randomUUID();
      const predRec: PredictionRecord = {
        eventId,
        junctionId: j.junctionId,
        city: j.city,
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
        junctionId: j.junctionId,
        city: j.city,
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
        junctionId: j.junctionId,
        city: j.city,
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

      this.predictions.unshift(predRec);
      if (this.predictions.length > DeepLearningIntegrationService.MAX_RECORDS) this.predictions.pop();

      this.congestions.unshift(congRec);
      if (this.congestions.length > DeepLearningIntegrationService.MAX_RECORDS) this.congestions.pop();

      if (anomRec.isAnomaly) {
        const lastAlertAt = this.anomalyCooldown.get(j.junctionId) ?? 0;
        if (bypassCooldown || Date.now() - lastAlertAt > DeepLearningIntegrationService.ANOMALY_COOLDOWN_MS) {
          this.anomalies.unshift(anomRec);
          if (this.anomalies.length > DeepLearningIntegrationService.MAX_RECORDS) this.anomalies.pop();
          this.anomalyCooldown.set(j.junctionId, Date.now());
        }
      }

      this.updateAdvisories(j, obs, predRec, congRec, anomRec);
      this.emitUpdate(predRec, congRec, anomRec.isAnomaly ? anomRec : undefined);

      return { prediction: predRec, congestion: congRec, anomaly: anomRec };
    } catch (err) {
      this.online = false;
      this.lastError = err instanceof Error ? err.message : 'Python DL request failed';
      this.emitUpdate();
      return null;
    }
  }

  private updateAdvisories(
    j: JunctionDef,
    obs: CorridorObservation,
    pred: PredictionRecord,
    cong: CongestionRecord,
    anom: AnomalyRecord
  ): void {
    const candidates: AdaptiveAdvisory[] = [];
    const ts = new Date().toISOString();

    if (cong.congestionLevel === 'SEVERE') {
      candidates.push({
        id: crypto.randomUUID(),
        junctionId: j.junctionId,
        city: j.city,
        severity: 'CRITICAL',
        ruleTriggered: 'SEVERE_CONGESTION',
        message: `Severe congestion detected at ${j.junctionId} (${j.city}) with ${(cong.confidence * 100).toFixed(0)}% DNN confidence.`,
        timestamp: ts,
      });
    } else if (cong.congestionLevel === 'HIGH' && pred.predictedVolume > obs.traffic_volume * 1.08) {
      candidates.push({
        id: crypto.randomUUID(),
        junctionId: j.junctionId,
        city: j.city,
        severity: 'WARNING',
        ruleTriggered: 'RISING_DEMAND_FORECAST',
        message: `High congestion at ${j.junctionId} with rising LSTM volume forecast (${Math.round(pred.predictedVolume)} veh).`,
        timestamp: ts,
      });
    }

    if (anom.isAnomaly) {
      candidates.push({
        id: crypto.randomUUID(),
        junctionId: j.junctionId,
        city: j.city,
        severity: 'CRITICAL',
        ruleTriggered: 'ANOMALY_ALERT',
        message: `Abnormal traffic pattern flagged at ${j.junctionId} (MSE ${anom.reconstructionError.toFixed(4)} > threshold ${anom.effectiveThreshold.toFixed(4)}).`,
        timestamp: ts,
      });
    }

    for (const item of candidates) {
      const duplicate = this.advisories.find(
        (existing) =>
          existing.junctionId === item.junctionId &&
          existing.ruleTriggered === item.ruleTriggered &&
          Date.now() - new Date(existing.timestamp).getTime() < 15000
      );
      if (!duplicate) this.advisories.unshift(item);
    }
    if (this.advisories.length > 25) this.advisories.length = 25;
  }

  private async fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  public getHealth(): AiServiceHealth {
    return {
      dlServiceStatus: this.online ? 'ONLINE' : 'UNAVAILABLE',
      lastSuccessfulInferenceAt: this.lastSuccessfulInferenceAt,
      lastError: this.lastError,
      modelsLoaded: this.modelsLoaded,
    };
  }

  public getOverview(): AiOverview {
    const platform = this.trafficEngine.getDashboardOverview();
    const latestPred = this.predictions[0];
    const latestCong = this.congestions[0];

    const latestVolumes = JUNCTIONS.map((j) => {
      const h = this.junctionHistories.get(j.junctionId);
      return h?.[h.length - 1]?.traffic_volume ?? 0;
    });
    const avgVol = Math.round(latestVolumes.reduce((a, b) => a + b, 0) / Math.max(1, latestVolumes.length));

    return {
      totalVehiclesProcessed: platform.totalProcessed,
      currentTrafficVolume: latestPred ? Math.round(latestPred.currentVolume) : avgVol,
      predictedFutureVolume: latestPred ? Math.round(latestPred.predictedVolume) : avgVol,
      currentCongestionLevel: latestCong ? latestCong.congestionLevel : 'UNKNOWN',
      activeAnomaliesCount: this.anomalies.length,
      totalObservationsAnalyzed: this.predictions.length,
      activeJunctions: JUNCTIONS.length,
      dlServiceStatus: this.online ? 'ONLINE' : 'UNAVAILABLE',
      stale: !this.online,
      lastUpdatedAt: this.lastSuccessfulInferenceAt,
    };
  }

  public getPredictions(junctionId?: string, limit = 40): PredictionRecord[] {
    const list = junctionId ? this.predictions.filter((p) => p.junctionId === junctionId) : this.predictions;
    return list.slice(0, limit).map((p) => ({ ...p, stale: !this.online }));
  }

  public getCongestion(junctionId?: string, limit = 40) {
    const list = junctionId ? this.congestions.filter((c) => c.junctionId === junctionId) : this.congestions;
    const latestPerJunction = JUNCTIONS.map((j) => {
      const latest = this.congestions.find((c) => c.junctionId === j.junctionId);
      return latest ? { ...latest, stale: !this.online } : null;
    }).filter(Boolean);

    const distribution: Record<CongestionCategory, number> = {
      LOW: 0,
      MODERATE: 0,
      HIGH: 0,
      SEVERE: 0,
    };
    for (const item of list) {
      distribution[item.congestionLevel] = (distribution[item.congestionLevel] || 0) + 1;
    }

    return {
      distribution,
      latestPerJunction,
      history: list.slice(0, limit).map((c) => ({ ...c, stale: !this.online })),
    };
  }

  public getAnomalies(junctionId?: string, limit = 40): AnomalyRecord[] {
    const list = junctionId ? this.anomalies.filter((a) => a.junctionId === junctionId) : this.anomalies;
    return list.slice(0, limit);
  }

  public getTrafficHistory(junctionId?: string) {
    if (junctionId && this.junctionHistories.has(junctionId)) {
      return {
        junctionId,
        observations: this.junctionHistories.get(junctionId)!,
        predictions: this.getPredictions(junctionId, 30),
      };
    }
    const all: Record<string, CorridorObservation[]> = {};
    for (const [k, v] of this.junctionHistories.entries()) {
      all[k] = v;
    }
    return {
      corridors: all,
      predictions: this.getPredictions(undefined, 30),
    };
  }

  public getRecommendations(): AdaptiveAdvisory[] {
    return this.advisories.slice(0, 12);
  }

  public async getModelPerformance() {
    try {
      const res = await this.fetchWithTimeout(`${this.dlEngineUrl}/api/v1/metrics`, { method: 'GET' }, 2000);
      if (res.ok) {
        const data = await res.json();
        return { ...data, stale: false, source: 'python-fastapi-engine' };
      }
    } catch {
      // Fallback to reading saved JSON evaluation artifacts directly from disk
    }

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
      stale: !this.online,
      source: 'saved-evaluation-artifacts',
    };
  }

  public async getModelStatus() {
    try {
      const res = await this.fetchWithTimeout(`${this.dlEngineUrl}/api/v1/models/status`, { method: 'GET' }, 2000);
      if (res.ok) return await res.json();
    } catch {
      // Fall back to saved metadata JSON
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
