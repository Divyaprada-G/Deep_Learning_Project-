# Traffic Dataset Documentation

## Provenance & Simulation Disclosure
- **Dataset Version**: `1.0.0-sim-corridors`
- **Source**: Synthetically generated simulation data derived from the repository's regional traffic simulator (`Karnataka / Bengaluru`, `Delhi`, `Maharashtra / Mumbai`).
- **Disclaimer**: This dataset is **not** externally collected real-world sensor data.

## Files
1. `raw_traffic_telemetry.csv` (6000 rows): Raw per-vehicle telemetry matching `TrafficEvent` schema.
2. `processed_traffic_corridors.csv` (7272 rows before deduplication): 5-minute chronological corridor intervals with injected missing values, duplicates, noise, congestion labels, and ground-truth anomaly events.

## Data Quality Summary
- **Duplicate rows present (pre-cleaning)**: 72
- **Corridors**: BLR-CORR-01, DEL-CORR-01, MUM-CORR-01
- **Congestion Class Counts**: {'LOW': 2198, 'MODERATE': 2333, 'HIGH': 1936, 'SEVERE': 805}
- **Anomaly Label Counts**: {'normal_0': 7091, 'anomaly_1': 181}

## Feature Statistics (Pre-Cleaning)
| Feature | Missing | Mean | Std | Min | Median | Max |
|---|---|---|---|---|---|---|
| traffic_volume | 109 | 209.2 | 61.247 | 49.89 | 217.73 | 805.22 |
| average_speed | 109 | 43.469 | 14.935 | 2.12 | 45.02 | 97.87 |
| vehicle_density | 108 | 40.166 | 20.606 | 3.84 | 39.115 | 118.91 |
| queue_length | 111 | 12.517 | 12.831 | 0.0 | 9.93 | 92.43 |

## Train / Validation / Test Split Policy
- Chronological per corridor: **70% Train / 15% Validation / 15% Test**.
- Missing-value imputation medians and feature scalers (`StandardScaler`) are computed exclusively on the training partition to prevent data leakage.
- Autoencoder training uses **normal samples (`anomaly_label == 0`)** from the training partition only, with validation threshold calibration on normal validation samples and evaluation on the labeled test partition.
