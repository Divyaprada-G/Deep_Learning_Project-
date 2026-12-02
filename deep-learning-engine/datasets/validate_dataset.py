"""Dataset validation, feature statistics, and documentation generator."""

from pathlib import Path
import sys

import pandas as pd

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import (
    CONGESTION_CLASSES,
    DATASET_STATS_JSON,
    DATASET_VERSION,
    DATASETS_DIR,
    PROCESSED_CORRIDOR_CSV,
    RAW_TELEMETRY_CSV,
)
from app.utils.io_utils import save_json
from app.utils.logging_utils import get_logger

logger = get_logger("dataset_validator")

REQUIRED_COLUMNS = [
    "vehicle_id",
    "timestamp",
    "junction_id",
    "traffic_volume",
    "average_speed",
    "vehicle_density",
    "queue_length",
    "congestion_level",
    "anomaly_label",
]


def validate_corridor_dataset(csv_path: Path = PROCESSED_CORRIDOR_CSV) -> dict:
    if not csv_path.exists():
        raise FileNotFoundError(f"Dataset not found at {csv_path}")

    df = pd.read_csv(csv_path)
    missing_cols = [c for c in REQUIRED_COLUMNS if c not in df.columns]
    if missing_cols:
        raise ValueError(f"Missing required columns: {missing_cols}")

    numeric_cols = ["traffic_volume", "average_speed", "vehicle_density", "queue_length"]
    feature_stats = {}
    for col in numeric_cols:
        s = df[col].dropna()
        feature_stats[col] = {
            "count": int(s.count()),
            "missing": int(df[col].isna().sum()),
            "mean": round(float(s.mean()), 3),
            "std": round(float(s.std()), 3),
            "min": round(float(s.min()), 3),
            "p25": round(float(s.quantile(0.25)), 3),
            "median": round(float(s.median()), 3),
            "p75": round(float(s.quantile(0.75)), 3),
            "max": round(float(s.max()), 3),
        }

    duplicate_count = int(df.duplicated().sum())
    class_dist = {
        cls: int((df["congestion_level"] == cls).sum()) for cls in CONGESTION_CLASSES
    }
    anomaly_dist = {
        "normal_0": int((df["anomaly_label"] == 0).sum()),
        "anomaly_1": int((df["anomaly_label"] == 1).sum()),
    }

    stats = {
        "dataset_version": DATASET_VERSION,
        "provenance": "Synthetically simulated using macroscopic traffic-flow dynamics aligned with repository regional nodes (BLR, DEL, MUM). Not externally collected real-world sensor data.",
        "raw_telemetry_rows": int(len(pd.read_csv(RAW_TELEMETRY_CSV))) if RAW_TELEMETRY_CSV.exists() else 0,
        "corridor_rows_raw": int(len(df)),
        "duplicate_rows": duplicate_count,
        "corridors": sorted(df["junction_id"].dropna().unique().tolist()),
        "congestion_distribution": class_dist,
        "anomaly_distribution": anomaly_dist,
        "feature_statistics": feature_stats,
        "split_strategy": {
            "method": "chronological_per_corridor",
            "train_ratio": 0.70,
            "validation_ratio": 0.15,
            "test_ratio": 0.15,
            "leakage_prevention": "Median imputation and StandardScaler are fit strictly on training split only; sliding windows do not cross split or corridor boundaries.",
        },
    }

    save_json(DATASET_STATS_JSON, stats)

    doc_md = f"""# Traffic Dataset Documentation

## Provenance & Simulation Disclosure
- **Dataset Version**: `{DATASET_VERSION}`
- **Source**: Synthetically generated simulation data derived from the repository's regional traffic simulator (`Karnataka / Bengaluru`, `Delhi`, `Maharashtra / Mumbai`).
- **Disclaimer**: This dataset is **not** externally collected real-world sensor data.

## Files
1. `raw_traffic_telemetry.csv` ({stats['raw_telemetry_rows']} rows): Raw per-vehicle telemetry matching `TrafficEvent` schema.
2. `processed_traffic_corridors.csv` ({stats['corridor_rows_raw']} rows before deduplication): 5-minute chronological corridor intervals with injected missing values, duplicates, noise, congestion labels, and ground-truth anomaly events.

## Data Quality Summary
- **Duplicate rows present (pre-cleaning)**: {duplicate_count}
- **Corridors**: {', '.join(stats['corridors'])}
- **Congestion Class Counts**: {class_dist}
- **Anomaly Label Counts**: {anomaly_dist}

## Feature Statistics (Pre-Cleaning)
| Feature | Missing | Mean | Std | Min | Median | Max |
|---|---|---|---|---|---|---|
""" + "\n".join(
        f"| {k} | {v['missing']} | {v['mean']} | {v['std']} | {v['min']} | {v['median']} | {v['max']} |"
        for k, v in feature_stats.items()
    ) + """

## Train / Validation / Test Split Policy
- Chronological per corridor: **70% Train / 15% Validation / 15% Test**.
- Missing-value imputation medians and feature scalers (`StandardScaler`) are computed exclusively on the training partition to prevent data leakage.
- Autoencoder training uses **normal samples (`anomaly_label == 0`)** from the training partition only, with validation threshold calibration on normal validation samples and evaluation on the labeled test partition.
"""
    (DATASETS_DIR / "DATASET_DOCUMENTATION.md").write_text(doc_md, encoding="utf-8")
    logger.info("Validated dataset and wrote statistics to %s", DATASET_STATS_JSON)
    return stats


if __name__ == "__main__":
    validate_corridor_dataset()
