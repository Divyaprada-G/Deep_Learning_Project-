from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from app.config import CONGESTION_CLASSES, CORE_TRAFFIC_FEATURES
from app.utils.logging_utils import get_logger

logger = get_logger("data_cleaner")

NUMERIC_BOUNDS = {
    "traffic_volume": (0.0, 2000.0),
    "average_speed": (0.0, 160.0),
    "vehicle_density": (0.0, 250.0),
    "queue_length": (0.0, 300.0),
}


def clean_structural_records(df: pd.DataFrame) -> Tuple[pd.DataFrame, Dict[str, int]]:
    """Deduplicate, parse timestamps, validate keys, and sort chronologically.

    Does NOT perform statistical imputation yet so training medians are fit
    strictly after the chronological split (preventing data leakage).
    """
    initial_rows = len(df)
    cleaned = df.copy()

    # Normalize column name to junction_id for consistent preprocessing
    if "junction_id" not in cleaned.columns and "road_id" in cleaned.columns:
        cleaned = cleaned.rename(columns={"road_id": "junction_id"})

    # Drop exact duplicates and duplicate junction-timestamp entries
    cleaned = cleaned.drop_duplicates()
    if {"junction_id", "timestamp"}.issubset(cleaned.columns):
        cleaned = cleaned.drop_duplicates(subset=["junction_id", "timestamp"], keep="first")

    # Parse timestamps and drop invalid/missing keys
    cleaned["timestamp"] = pd.to_datetime(cleaned["timestamp"], errors="coerce", utc=True)
    cleaned = cleaned.dropna(subset=["timestamp", "junction_id"])

    # Coerce numeric columns and invalidate out-of-bounds sensor glitches to NaN
    for col, (low, high) in NUMERIC_BOUNDS.items():
        if col in cleaned.columns:
            cleaned[col] = pd.to_numeric(cleaned[col], errors="coerce")
            invalid_mask = (cleaned[col] < low) | (cleaned[col] > high)
            if invalid_mask.any():
                cleaned.loc[invalid_mask, col] = np.nan

    if "congestion_level" in cleaned.columns:
        cleaned["congestion_level"] = cleaned["congestion_level"].astype(str).str.upper().str.strip()
        cleaned = cleaned[cleaned["congestion_level"].isin(CONGESTION_CLASSES)]

    if "anomaly_label" in cleaned.columns:
        cleaned["anomaly_label"] = pd.to_numeric(cleaned["anomaly_label"], errors="coerce").fillna(0).astype(int)

    cleaned = cleaned.sort_values(["junction_id", "timestamp"]).reset_index(drop=True)
    report = {
        "initial_rows": int(initial_rows),
        "after_dedup_and_key_validation": int(len(cleaned)),
        "duplicates_or_invalid_removed": int(initial_rows - len(cleaned)),
    }
    return cleaned, report


def fit_imputation_medians(
    train_df: pd.DataFrame, columns: Optional[List[str]] = None
) -> Dict[str, float]:
    cols = columns or CORE_TRAFFIC_FEATURES
    medians: Dict[str, float] = {}
    for col in cols:
        val = train_df[col].median(skipna=True)
        medians[col] = float(0.0 if pd.isna(val) else val)
    return medians


def apply_imputation(
    df: pd.DataFrame, medians: Dict[str, float]
) -> pd.DataFrame:
    out = df.copy()
    for col, med in medians.items():
        if col in out.columns:
            out[col] = out[col].fillna(med)
    return out
