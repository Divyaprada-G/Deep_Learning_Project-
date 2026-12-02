# Deep Learning-Based Adaptive Traffic Management System for Real-Time Traffic Flow Prediction and Congestion Detection

An academic Deep Learning project combining a **local TensorFlow/Keras intelligence engine** (LSTM, DNN, and Autoencoder) with a **React Smart-City Dashboard** and an in-memory **simulated regional traffic generator**.

**Keyless Guarantee:** Runs 100% locally with **zero external API keys**, no paid cloud AI APIs, and no external databases.

---

## 1. Architecture Overview

```text
Simulated Regional Traffic Generator (Bengaluru, Delhi, Mumbai)
                         │
                         ▼
         5-Second Junction Window Aggregator
                         │
                         ▼
        Python FastAPI Deep Learning Engine (:8090)
         ├── Model 1: LSTM (Traffic Volume Prediction)
         ├── Model 2: DNN (4-Class Congestion Classification)
         └── Model 3: Autoencoder (Anomaly Detection)
                         │
                         ▼
    React Smart-City Command Center & WebSocket (:3000)
```

---

## 2. Three Core Deep Learning Models

1. **LSTM (`lstm_traffic_forecaster.keras`)** — Analyzes the previous 12 five-minute intervals (`traffic_volume`, `average_speed`, `vehicle_density`, `queue_length`, and cyclical time features) to forecast future traffic volume. Regularized with `Dropout(0.2)`, `L2(1e-4)`, and `EarlyStopping`.
2. **DNN (`dnn_congestion_classifier.keras`)** — Classifies current road congestion into `LOW`, `MODERATE`, `HIGH`, or `SEVERE` using `Dense` ReLU layers, `Dropout(0.2)`, `L2(1e-4)`, class-balanced weights, and a 4-class `Softmax` output.
3. **Autoencoder (`traffic_autoencoder.keras`)** — Trained exclusively on normal traffic patterns (`anomaly_label == 0`). Flags abnormal traffic observations whenever reconstruction Mean Squared Error (MSE) exceeds the calibrated 95th-percentile threshold (`0.04497543`).

---

## 3. Local Dataset & Simulation Disclosure

- **CSV Files (`deep-learning-engine/datasets/`)**:
  - `raw_traffic_telemetry.csv` (6,000 simulated vehicle events)
  - `processed_traffic_corridors.csv` (7,272 chronological 5-minute junction rows across `BLR-CORR-01`, `DEL-CORR-01`, `MUM-CORR-01` with columns `vehicle_id`, `timestamp`, `junction_id`, `traffic_volume`, `average_speed`, `vehicle_density`, `queue_length`, `congestion_level`, `anomaly_label`)
- **Disclosure**: All CSV datasets and live dashboard streams are **synthetically simulated** for academic demonstration and are **not** real-world municipal sensor feeds.
- **Leakage-Free Preprocessing**: Deduplication and chronological per-junction split (`70% train / 15% val / 15% test`) happen before training-only median imputation and `StandardScaler` fitting.

---

## 4. Actual Evaluated Performance Metrics

| Model | Test Split | Observed Metrics |
|---|---|---|
| **LSTM Forecaster** | 1,044 test sequences (all) | `MAE = 34.6530`, `RMSE = 72.8590`, `R² = 0.2158` |
| **LSTM Forecaster** | 899 normal test sequences | `MAE = 21.8066`, `RMSE = 28.4759`, `R² = 0.6722` |
| **DNN Classifier** | 1,080 test samples | `Accuracy = 92.04%`, `Macro Precision = 0.8512`, `Macro Recall = 0.9032`, `Macro F1 = 0.8643`, `Weighted F1 = 0.9241` |
| **Autoencoder** | 1,080 test samples (935 normal / 145 anomaly) | `Precision = 0.7214`, `Recall = 1.0000`, `F1 = 0.8382`, `ROC-AUC = 1.0000` (`Threshold = 0.04497543`) |

---

## 5. Dashboard Sections

1. **Command Overview** — Live simulated vehicle counts, current/predicted volume, congestion state, anomaly counter, model availability, regional map, advisories, and optional regional node failover demo.
2. **LSTM Prediction** — Junction selector, interactive prediction horizon (`+5 min`, `+10 min`, `+15 min`), historical vs. predicted line chart, and comparison table.
3. **DNN Congestion** — Distribution chart across `LOW`/`MODERATE`/`HIGH`/`SEVERE`, per-junction Softmax probabilities, and classification history.
4. **Anomaly Detection** — Normal vs. abnormal counts, reconstruction MSE vs. threshold, severity table, and a **"Simulate Abnormal Traffic"** demonstration button.
5. **Model Performance** — Held-out evaluation metrics, confusion matrix, and training/evaluation Matplotlib plots.
6. **How It Works** — Architecture diagram, plain-English model summaries, and viva Q&A guide covering LSTM, DNN, Autoencoder, Dropout, L2, Early Stopping, MAE, RMSE, Confusion Matrix, and Reconstruction Error.

---

## 6. How to Run Locally (Windows & macOS/Linux)

See [`README_EXECUTION.md`](README_EXECUTION.md) for step-by-step Windows commands. No API keys are required.
