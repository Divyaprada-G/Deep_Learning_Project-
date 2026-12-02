# Deep Learning-Based Adaptive Traffic Management System for Real-Time Traffic Flow Prediction and Congestion Detection

A fault-tolerant, event-driven smart-city traffic platform combining **real-time telemetry streaming**, **geo-distributed regional storage & automatic failover**, and a **three-model TensorFlow/Keras Deep Learning Intelligence Engine** (LSTM, DNN, and Autoencoder) surfaced through a unified command center dashboard.

---

## 1. Project Overview
Modern urban traffic platforms must handle continuous vehicle telemetry, anticipate short-term demand surges, classify corridor congestion accurately, and flag anomalous traffic incidents without introducing single points of failure. This system upgrades the **Adaptive Real-Time Traffic System** with an operational Deep Learning pipeline that consumes aggregated corridor streams, forecasts traffic volume, classifies congestion into four regimes, detects anomalies via reconstruction error, and generates rule-based operational advisories.

## 2. Problem Statement
- Static threshold polling reacts to congestion only after queues have formed.
- Single-node backends fail completely during regional outages.
- Unvalidated telemetry spikes or sensor glitches corrupt downstream analytics unless isolated via Dead-Letter Queues (DLQ) and anomaly detectors.

## 3. Objectives
1. Forecast near-term traffic volume using a regularized multi-layer **LSTM** with Monte Carlo Dropout uncertainty intervals.
2. Classify road congestion into **LOW**, **MODERATE**, **HIGH**, and **SEVERE** regimes using a balanced **DNN** classifier.
3. Detect unexpected traffic anomalies (volume spikes, speed drops, density surges, queue spillovers, irregular feature combinations) via an **Autoencoder** trained solely on normal traffic patterns.
4. Integrate inference asynchronously over event-bus topics (`traffic-events` → `traffic-prediction-results`, `congestion-classification-results`, `traffic-anomaly-alerts`, `deep-learning-analysis-results`) with circuit breaking, timeout/retry protection, and cached stale-fallback guarantees.
5. Expose live predictions, diagnostics, regional node failover controls, and real evaluation artifacts in a responsive React Smart-City Command Center.

---

## 4. Proposed Architecture

```text
  Vehicle Telemetry Simulator (BLR / DEL / MUM)
                   │
                   ▼
     Event Bus Topic: traffic-events  ──► Invalid Payloads ──► DLQ
         │                    │
         ▼                    ▼
Regional Storage Nodes   5s Corridor Window Aggregator (server/aiIntegration.ts)
(BLR -> DEL -> MUM)           │  (Dedup + 12-Step Sliding Window)
         │                    ▼
         │             Circuit Breaker + Retry + Timeout (3.5s)
         │                    │
         │                    ▼
         │         Python FastAPI DL Engine (:8090)
         │          ├── LSTM Forecaster (.keras)
         │          ├── DNN Congestion Classifier (.keras)
         │          └── Autoencoder Anomaly Detector (.keras)
         │                    │
         ▼                    ▼
  Fault Detector        Kafka Result Topics + Cache + PostgreSQL Schema
         │                    │
         └──────────┬─────────┘
                    ▼
        Express API Gateway + WebSocket (/live-updates, :3000)
                    │
                    ▼
       React Smart-City Command Center (5 Views + Live Alerts)
```

---

## 5. Deep Learning Methodology

### 6. Model 1 — LSTM Traffic Flow Prediction
- **Input Shape**: `(12, 9)` sliding window (12 × 5-minute intervals = 60 minutes history).
- **Features**: `traffic_volume`, `average_speed`, `vehicle_density`, `queue_length`, `hour_sin`, `hour_cos`, `dow_sin`, `dow_cos`, `is_rush_hour`.
- **Layers**: `LSTM(64, return_sequences=True, L2=1e-4)` → `Dropout(0.2)` → `LSTM(32, L2=1e-4)` → `Dropout(0.2)` → `Dense(16, relu, L2=1e-4)` → `Dense(1, linear)`.
- **Uncertainty**: 20 stochastic Monte Carlo Dropout forward passes yielding `uncertainty_std` and 95% confidence bounds.

### 7. Model 2 — DNN Congestion Classification
- **Input Shape**: `(4,)` (`traffic_volume`, `average_speed`, `vehicle_density`, `queue_length`).
- **Layers**: `Dense(64, relu, L2=1e-4)` → `Dropout(0.2)` → `Dense(32, relu, L2=1e-4)` → `Dropout(0.2)` → `Dense(16, relu, L2=1e-4)` → `Dense(4, softmax)`.
- **Class Imbalance**: Balanced class weights via `sklearn.utils.class_weight.compute_class_weight`.

### 8. Model 3 — Autoencoder Anomaly Detection
- **Input Shape**: `(4,)` normalized exclusively on validated normal training samples (`anomaly_label == 0`).
- **Encoder**: `Dense(16, relu, L2)` → `Dropout(0.1)` → `Dense(8, relu, L2)` → `Dense(2, relu, L2)`.
- **Decoder**: `Dense(8, relu, L2)` → `Dense(16, relu, L2)` → `Dense(4, linear)`.
- **Thresholding**: 95th percentile of normal validation MSE (`0.04497543`), dynamically scaled by `sensitivity` (`effective_threshold = threshold / sensitivity`).

---

## 9. Dataset Preparation & Provenance Disclosure
- **Simulated Data Disclosure**: All training and evaluation datasets (`deep-learning-engine/datasets/raw_traffic_telemetry.csv` and `processed_traffic_corridors.csv`) are **synthetically generated simulation datasets** aligned with the repository's regional corridors (`BLR-CORR-01`, `DEL-CORR-01`, `MUM-CORR-01`). They are **not** externally collected real-world loop-detector or GPS feeds.
- **Scale & Quality Injection**: `6,000` raw per-vehicle records and `7,272` corridor time-series rows including `72` duplicate records, ~1.5% missing values, Gaussian noise, 4 congestion classes (`LOW: 2,198`, `MODERATE: 2,333`, `HIGH: 1,936`, `SEVERE: 805`), and `181` labeled anomalies.

## 10. Preprocessing Methodology (Leakage-Free)
1. Structural deduplication, timestamp parsing, and sensor range clipping (`clean_structural_records`).
2. Strict chronological split per corridor (`70% train = 5,040`, `15% val = 1,080`, `15% test = 1,080`).
3. Training-only median imputation (`fit_imputation_medians(train_df)`) and training-only `StandardScaler` fitting.
4. Boundary-safe sliding windows generated inside each `(road_id, split)` partition.

## 11. Model Training & 12. Regularization
- Reproducible seed (`42`), `Dropout(0.2 / 0.1)`, `L2(1e-4)`, `EarlyStopping(patience=6, restore_best_weights=True)`, and `ModelCheckpoint`.
- Overfitting diagnostics and loss curves saved to `deep-learning-engine/results/`.

## 13. Evaluation Metrics (Actual Executed Results)

| Model | Dataset Split | Observed Metrics |
|---|---|---|
| **LSTM Forecaster** | 1,044 test sequences (all) | `MAE = 34.6530`, `RMSE = 72.8590`, `R² = 0.2158` |
| **LSTM Forecaster** | 899 normal test sequences | `MAE = 21.8066`, `RMSE = 28.4759`, `R² = 0.6722` |
| **DNN Classifier** | 1,080 test samples | `Accuracy = 92.04%`, `Macro Precision = 0.8512`, `Macro Recall = 0.9032`, `Macro F1 = 0.8643`, `Weighted F1 = 0.9241` |
| **Autoencoder** | 1,080 test samples (935 normal / 145 anomaly) | `Precision = 0.7214`, `Recall = 1.0000`, `F1 = 0.8382`, `ROC-AUC = 1.0000` (`Threshold = 0.04497543`) |

> Note: LSTM all-test RMSE is elevated because 14% of chronological test intervals contain injected unannounced 2.8× anomaly surges; on normal traffic regimes (`anomaly_label == 0`), `R² = 0.6722`.

---

## 14. Event Bus / Kafka Integration
- Consumes `traffic-events` and aggregates per-corridor 5-second windows (preventing per-vehicle DL API flooding).
- Deduplicates `(road_id, timestamp)` windows and routes failed inference calls to `traffic-ai-dlq`.
- Publishes model outputs to `traffic-prediction-results`, `congestion-classification-results`, `traffic-anomaly-alerts`, and `deep-learning-analysis-results`.

## 15. Backend Integration & Fault Tolerance
- `server/aiIntegration.ts` manages Python DL communication (`POST /api/v1/analyze`) with a `3,500 ms` timeout, `1` retry (`200 ms` backoff), and a 3-state **Circuit Breaker** (`CLOSED` → `OPEN` after 3 failures for 15s cooldown → `HALF_OPEN`).
- When the DL service is unavailable, telemetry ingestion and regional storage (`BLR`, `DEL`, `MUM`) continue unaffected, while cached predictions are explicitly flagged `stale: true`.
- Adaptive recommendations (`DNN_SEVERE_CONGESTION`, `LSTM_RISING_DEMAND_HIGH_CONGESTION`, `AUTOENCODER_SPEED_DROP_ANOMALY`, `QUEUE_SPILLOVER_ADVISORY`) operate strictly as an **advisory simulation layer** with no physical traffic-signal hardware actuation.

## 16. React Dashboard & 17. Database Architecture
- **Dashboard (`src/App.tsx`, `src/components/*`)**: 5 operational views covering Overview & Live Grid, LSTM Forecasting, DNN Congestion, Autoencoder Anomaly Detection, and Model Performance.
- **PostgreSQL Schema (`db/schema.sql`)**: Defines `model_metadata`, `model_evaluation_history`, `traffic_predictions`, `congestion_classifications`, `traffic_anomalies`, and `adaptive_recommendations`. (In the unified Node.js sandbox runtime, records are held in memory with Redis-style TTL caching via `redisCache`.)

---

## 18. Installation & 19. Execution
See `README_EXECUTION.md` for local Node.js + Python setup and Docker Compose commands.

## 20. API Documentation

### Python Deep Learning Engine (`:8090`)
- `GET /health`
- `GET /api/v1/models/status`
- `POST /api/v1/predict/traffic`
- `POST /api/v1/classify/congestion`
- `POST /api/v1/detect/anomaly`
- `POST /api/v1/analyze`
- `GET /api/v1/metrics`
- `POST /api/v1/models/reload`

### Unified Gateway AI Endpoints (`:3000`)
- `GET /api/ai/health`
- `GET /api/ai/overview`
- `GET /api/ai/predictions`
- `GET /api/ai/congestion`
- `GET /api/ai/anomalies`
- `GET /api/ai/traffic-history`
- `GET /api/ai/analytics`
- `GET /api/ai/model-performance`
- `GET /api/ai/model-status`
- `POST /api/ai/simulate-anomaly`
- `POST /api/ai/chaos/stop` & `POST /api/ai/chaos/start`
- `GET /api/ai/plots/:filename`

## 21. Testing
- **Python Unit & API Tests**: `pytest deep-learning-engine/tests -v` (9 tests covering preprocessing, imputation, sequence building, all 3 models, FastAPI validation, and missing-artifact `503` degradation).
- **TypeScript / Frontend Build & Lint**: `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`).
- **Live End-to-End & Chaos Verification**: Verified live telemetry → window aggregation → TensorFlow inference → anomaly injection → DL service stop/circuit-breaker fallback → DL service recovery.

## 22. Limitations & Future Improvements
- **Simulated Data**: Trained on synthetic corridor dynamics; production deployment requires calibrating against real municipal loop-detector or GPS probe feeds.
- **Runtime Consolidation**: In the AI Studio sandbox, the Java/Spring Boot backend was consolidated into `server.ts` + `server/trafficEngine.ts`, while `docker-compose.yml` and `db/schema.sql` remain ready for containerized multi-service deployment.
- **Future Work**: Online incremental retraining, multi-junction graph neural spatial dependencies (GCNN/ST-GCN), and OpenTelemetry distributed tracing.
