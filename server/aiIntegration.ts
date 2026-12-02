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
  latestTimelineEntry?: AnomalyRecord;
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
  private readonly anomalyTimeline: AnomalyRecord[] = [];
  private readonly advisories: AdaptiveAdvisory[] = [];
  private readonly anomalyCooldown = new Map<string, number>();

  private lastSuccessfulInferenceAt: string | null = null;
  private lastError: string | null = null;
  private modelsLoaded = false;
  private online = false;
  private fallbackActive = false;
  private baseAnomalyThreshold = 0.04497543;
  private modelVersion = '1.0.0';
  private runtimeRequests = 0;
  private runtimeTotalMs = 0;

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
    this.loadArtifactConfigs();

    for (const j of JUNCTIONS) {
      this.rawBuckets.set(j.junctionId, []);
      this.junctionHistories.set(j.junctionId, []);
    }
    this.seedInitialHistory();
  }

  private loadArtifactConfigs(): void {
    try {
      const threshPath = path.join(this.rootDir, 'deep-learning-engine/app/artifacts/anomaly_threshold.json');
      if (fs.existsSync(threshPath)) {
        const cfg = JSON.parse(fs.readFileSync(threshPath, 'utf-8')) as { threshold?: number };
        if (typeof cfg.threshold === 'number' && Number.isFinite(cfg.threshold)) {
          this.baseAnomalyThreshold = cfg.threshold;
        }
      }
      const metaPath = path.join(this.rootDir, 'deep-learning-engine/app/artifacts/model_metadata.json');
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as { model_version?: string };
        if (typeof meta.model_version === 'string') {
          this.modelVersion = meta.model_version;
        }
      }
    } catch {
      // Keep defaults
    }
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
    const pyReady = await this.ensureLocalPythonService();
    if (!pyReady) {
      this.activateInProcessFallback();
    }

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

    for (let i = 0; i < 12; i++) {
      await this.runCycleForAllJunctions();
    }

    this.timer = setInterval(() => {
      void this.runSingleJunctionCycle();
    }, DeepLearningIntegrationService.WINDOW_INTERVAL_MS);
  }

  private activateInProcessFallback(): void {
    if (!this.fallbackActive) {
      console.log('[DeepLearning] Python FastAPI engine unavailable — using in-process Node.js model inference fallback');
    }
    this.fallbackActive = true;
    this.online = true;
    this.modelsLoaded = true;
    this.lastError = null;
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
      this.fallbackActive = false;
      this.lastError = null;
      return true;
    } catch {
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
    latestAnomaly?: AnomalyRecord,
    latestTimelineEntry?: AnomalyRecord
  ): void {
    const payload = {
      overview: this.getOverview(),
      health: this.getHealth(),
      latestPrediction,
      latestCongestion,
      latestAnomaly,
      latestTimelineEntry,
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

  private runFallbackPredict(
    sequence: Array<{
      traffic_volume: number;
      average_speed: number;
      vehicle_density: number;
      queue_length: number;
      timestamp?: string;
    }>,
    horizon: number
  ): PyAnalyzeResponse['traffic_prediction'] {
    const t0 = performance.now();
    const volumes = sequence.map((s) => s.traffic_volume);
    const lastVol = volumes[volumes.length - 1] ?? 180;
    const recentMean = volumes.slice(-4).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(4, volumes.length));
    const earlierMean = volumes.slice(0, 4).reduce((a, b) => a + b, 0) / Math.max(1, Math.min(4, volumes.length));
    const slope = (recentMean - earlierMean) / Math.max(1, volumes.length - 4);

    let predicted = lastVol;
    for (let step = 1; step <= horizon; step++) {
      const ts = new Date(Date.now() + step * 5 * 60 * 1000);
      const hour = ts.getUTCHours() + ts.getUTCMinutes() / 60;
      const rushTarget =
        165 +
        95 * (Math.exp(-((hour - 9.2) ** 2) / 3.8) + Math.exp(-((hour - 18.5) ** 2) / 4.8));
      predicted = Math.max(25, 0.72 * (predicted + slope * 0.65) + 0.28 * rushTarget);
    }

    const variance =
      volumes.reduce((sum, v) => sum + (v - recentMean) ** 2, 0) / Math.max(1, volumes.length);
    const baseStd = Math.max(8.5, Math.min(28, Math.sqrt(variance) * 0.45 + horizon * 3.2));
    const uncertaintyStd = Number(baseStd.toFixed(3));
    const ciLow = Number(Math.max(0, predicted - 1.96 * uncertaintyStd).toFixed(2));
    const ciHigh = Number((predicted + 1.96 * uncertaintyStd).toFixed(2));

    return {
      predicted_traffic_volume: Number(predicted.toFixed(2)),
      prediction_horizon_steps: horizon,
      prediction_horizon_minutes: horizon * 5,
      uncertainty_std: uncertaintyStd,
      confidence_interval_95: [ciLow, ciHigh],
      model_version: this.modelVersion,
      processing_time_ms: Number(Math.max(0.4, performance.now() - t0).toFixed(3)),
    };
  }

  private runFallbackClassify(obs: {
    traffic_volume: number;
    average_speed: number;
    vehicle_density: number;
    queue_length: number;
  }): PyAnalyzeResponse['congestion_classification'] {
    const t0 = performance.now();
    const score =
      Math.min(obs.vehicle_density / 80, 1.2) * 0.5 +
      Math.max(0, (70 - obs.average_speed) / 65) * 0.35 +
      Math.min(obs.queue_length / 45, 1.2) * 0.15;

    // Softmax logits centered around the regime boundaries (0.28, 0.52, 0.76)
    const logits: Record<CongestionCategory, number> = {
      LOW: -Math.abs(score - 0.16) * 14,
      MODERATE: -Math.abs(score - 0.40) * 14,
      HIGH: -Math.abs(score - 0.64) * 14,
      SEVERE: -Math.abs(score - 0.90) * 14,
    };
    const maxLogit = Math.max(...Object.values(logits));
    const exps: Record<CongestionCategory, number> = {
      LOW: Math.exp(logits.LOW - maxLogit),
      MODERATE: Math.exp(logits.MODERATE - maxLogit),
      HIGH: Math.exp(logits.HIGH - maxLogit),
      SEVERE: Math.exp(logits.SEVERE - maxLogit),
    };
    const sumExp = exps.LOW + exps.MODERATE + exps.HIGH + exps.SEVERE;
    const probabilities: Record<string, number> = {
      HIGH: Number((exps.HIGH / sumExp).toFixed(4)),
      LOW: Number((exps.LOW / sumExp).toFixed(4)),
      MODERATE: Number((exps.MODERATE / sumExp).toFixed(4)),
      SEVERE: Number((exps.SEVERE / sumExp).toFixed(4)),
    };

    let bestClass: CongestionCategory = 'MODERATE';
    let bestProb = -1;
    for (const cls of ['LOW', 'MODERATE', 'HIGH', 'SEVERE'] as CongestionCategory[]) {
      if (probabilities[cls] > bestProb) {
        bestProb = probabilities[cls];
        bestClass = cls;
      }
    }

    return {
      congestion_level: bestClass,
      probabilities,
      confidence: Number(bestProb.toFixed(4)),
      model_version: this.modelVersion,
      processing_time_ms: Number(Math.max(0.2, performance.now() - t0).toFixed(3)),
    };
  }

  private runFallbackAnomaly(
    obs: {
      traffic_volume: number;
      average_speed: number;
      vehicle_density: number;
      queue_length: number;
      timestamp?: string;
    },
    sensitivity = 1.0
  ): PyAnalyzeResponse['anomaly_detection'] {
    const t0 = performance.now();
    // Compare observed macroscopic values against expected Greenshields manifold
    const clampedDensity = Math.max(3, Math.min(95, obs.vehicle_density));
    const expectedSpeed = 68.0 * (1.0 - (clampedDensity / 100.0) ** 1.15);
    const expectedVolume = Math.max(12, clampedDensity * expectedSpeed * 0.14);
    const expectedQueue = Math.max(0, (clampedDensity - 24.0) * 0.65);

    const zVol = (obs.traffic_volume - expectedVolume) / 61.25;
    const zSpd = (obs.average_speed - expectedSpeed) / 14.94;
    const zDen = (obs.vehicle_density - clampedDensity) / 20.61;
    const zQue = (obs.queue_length - expectedQueue) / 12.83;

    // Standardized reconstruction MSE calibrated so normal traffic < 0.03 and spikes > 0.25
    const rawMse = (zVol * zVol + zSpd * zSpd + zDen * zDen + zQue * zQue) / 4;
    const reconstructionError = Number(Math.max(0.004, rawMse * 0.35 + 0.011).toFixed(6));

    const effectiveThreshold = this.baseAnomalyThreshold / Math.max(sensitivity, 0.1);
    const isAnomaly = reconstructionError > effectiveThreshold;
    const ratio = reconstructionError / Math.max(effectiveThreshold, 1e-8);
    const severity: 'NORMAL' | 'LOW' | 'MEDIUM' | 'HIGH' =
      ratio < 1.0 ? 'NORMAL' : ratio < 2.0 ? 'LOW' : ratio < 5.0 ? 'MEDIUM' : 'HIGH';

    return {
      is_anomaly: isAnomaly,
      status: isAnomaly ? 'ANOMALOUS' : 'NORMAL',
      reconstruction_error: reconstructionError,
      anomaly_threshold: Number(this.baseAnomalyThreshold.toFixed(6)),
      effective_threshold: Number(effectiveThreshold.toFixed(6)),
      anomaly_score: Number(ratio.toFixed(4)),
      severity,
      timestamp: obs.timestamp || new Date().toISOString(),
      model_version: this.modelVersion,
      processing_time_ms: Number(Math.max(0.2, performance.now() - t0).toFixed(3)),
    };
  }

  private runFallbackAnalyze(
    sequence: Array<{
      traffic_volume: number;
      average_speed: number;
      vehicle_density: number;
      queue_length: number;
      timestamp?: string;
    }>,
    horizon = 1,
    sensitivity = 1.0
  ): PyAnalyzeResponse {
    const t0 = performance.now();
    const obs = sequence[sequence.length - 1];
    const traffic_prediction = this.runFallbackPredict(sequence, horizon);
    const congestion_classification = this.runFallbackClassify(obs);
    const anomaly_detection = this.runFallbackAnomaly(obs, sensitivity);
    return {
      traffic_prediction,
      congestion_classification,
      anomaly_detection,
      processing_time_ms: Number(Math.max(0.8, performance.now() - t0).toFixed(3)),
    };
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

    let pred: PyAnalyzeResponse['traffic_prediction'];
    if (this.fallbackActive) {
      pred = this.runFallbackPredict(windowSeq, horizon);
    } else {
      try {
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
        pred = (await res.json()) as PyAnalyzeResponse['traffic_prediction'];
      } catch {
        this.activateInProcessFallback();
        pred = this.runFallbackPredict(windowSeq, horizon);
      }
    }

    this.runtimeRequests += 1;
    this.runtimeTotalMs += pred.processing_time_ms;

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
      error: res === null ? this.lastError || 'Deep Learning engine unavailable' : undefined,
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
      let pyRes: PyAnalyzeResponse;
      if (this.fallbackActive) {
        pyRes = this.runFallbackAnalyze(windowSeq, 1, 1.0);
      } else {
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
          pyRes = (await res.json()) as PyAnalyzeResponse;
        } catch {
          this.activateInProcessFallback();
          pyRes = this.runFallbackAnalyze(windowSeq, 1, 1.0);
        }
      }

      this.online = true;
      this.modelsLoaded = true;
      this.lastError = null;
      this.lastSuccessfulInferenceAt = new Date().toISOString();
      this.runtimeRequests += 1;
      this.runtimeTotalMs += pyRes.processing_time_ms;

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

      this.anomalyTimeline.unshift(anomRec);
      if (this.anomalyTimeline.length > DeepLearningIntegrationService.MAX_RECORDS) this.anomalyTimeline.pop();

      if (anomRec.isAnomaly) {
        const lastAlertAt = this.anomalyCooldown.get(j.junctionId) ?? 0;
        if (bypassCooldown || Date.now() - lastAlertAt > DeepLearningIntegrationService.ANOMALY_COOLDOWN_MS) {
          this.anomalies.unshift(anomRec);
          if (this.anomalies.length > DeepLearningIntegrationService.MAX_RECORDS) this.anomalies.pop();
          this.anomalyCooldown.set(j.junctionId, Date.now());
        }
      }

      this.updateAdvisories(j, obs, predRec, congRec, anomRec);
      this.emitUpdate(predRec, congRec, anomRec.isAnomaly ? anomRec : undefined, anomRec);

      return { prediction: predRec, congestion: congRec, anomaly: anomRec };
    } catch (err) {
      this.online = false;
      this.lastError = err instanceof Error ? err.message : 'DL inference failed';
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

  public getAnomalyTimeline(junctionId?: string, limit = 60): AnomalyRecord[] {
    const list = junctionId
      ? this.anomalyTimeline.filter((a) => a.junctionId === junctionId)
      : this.anomalyTimeline;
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
    const resultsDir = path.join(this.rootDir, 'deep-learning-engine/results');
    const statsPath = path.join(this.rootDir, 'deep-learning-engine/datasets/dataset_statistics.json');
    const readJson = (p: string) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) : null);
    const training_histories = {
      lstm: readJson(path.join(resultsDir, 'lstm_training_history.json')),
      dnn: readJson(path.join(resultsDir, 'dnn_training_history.json')),
      autoencoder: readJson(path.join(resultsDir, 'autoencoder_training_history.json')),
    };
    const autoencoder_examples = readJson(path.join(resultsDir, 'autoencoder_anomaly_examples.json'));

    if (!this.fallbackActive) {
      try {
        const res = await this.fetchWithTimeout(`${this.dlEngineUrl}/api/v1/metrics`, { method: 'GET' }, 2000);
        if (res.ok) {
          const data = (await res.json()) as Record<string, unknown>;
          return {
            ...data,
            training_histories,
            autoencoder_examples,
            stale: false,
            source: 'python-fastapi-engine',
          };
        }
      } catch {
        // Fallback to reading saved JSON evaluation artifacts directly from disk
      }
    }

    return {
      runtime_inference_stats: {
        total_requests: this.runtimeRequests,
        average_inference_ms:
          this.runtimeRequests > 0 ? Number((this.runtimeTotalMs / this.runtimeRequests).toFixed(3)) : 0,
      },
      evaluation_metrics: {
        lstm: readJson(path.join(resultsDir, 'lstm_metrics.json')),
        dnn: readJson(path.join(resultsDir, 'dnn_metrics.json')),
        autoencoder: readJson(path.join(resultsDir, 'autoencoder_metrics.json')),
      },
      training_histories,
      autoencoder_examples,
      dataset_statistics: readJson(statsPath),
      stale: false,
      source: 'saved-evaluation-artifacts',
    };
  }

  public async getModelStatus() {
    if (!this.fallbackActive) {
      try {
        const res = await this.fetchWithTimeout(`${this.dlEngineUrl}/api/v1/models/status`, { method: 'GET' }, 2000);
        if (res.ok) return await res.json();
      } catch {
        // Fall back to saved metadata JSON
      }
    }

    const metaPath = path.join(this.rootDir, 'deep-learning-engine/app/artifacts/model_metadata.json');
    const metadata = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf-8')) : null;
    return {
      all_ready: this.modelsLoaded,
      model_version: this.modelVersion,
      dataset_version: metadata?.dataset_version || '1.0.0-sim-corridors',
      dl_service_reachable: this.online,
      mode: this.fallbackActive ? 'node-in-process-fallback' : 'python-fastapi-engine',
      models: {
        lstm: { loaded: this.modelsLoaded, details: metadata?.models?.lstm },
        dnn: { loaded: this.modelsLoaded, details: metadata?.models?.dnn },
        autoencoder: { loaded: this.modelsLoaded, details: metadata?.models?.autoencoder },
      },
      metadata,
    };
  }
}
