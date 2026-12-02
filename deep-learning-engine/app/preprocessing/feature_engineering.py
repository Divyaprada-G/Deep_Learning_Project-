from typing import Dict, List, Tuple

import numpy as np
import pandas as pd
from sklearn.preprocessing import LabelEncoder, StandardScaler

from app.config import CONGESTION_CLASSES, CORE_TRAFFIC_FEATURES, TEMPORAL_FEATURES


def add_temporal_features(df: pd.DataFrame) -> pd.DataFrame:
    """Derive cyclic hour-of-day, day-of-week, and rush-hour indicators from timestamps."""
    out = df.copy()
    ts = pd.to_datetime(out["timestamp"], utc=True)

    hour_float = ts.dt.hour + ts.dt.minute / 60.0
    dow = ts.dt.day_of_week.astype(float)

    out["hour_sin"] = np.sin(2.0 * np.pi * hour_float / 24.0)
    out["hour_cos"] = np.cos(2.0 * np.pi * hour_float / 24.0)
    out["dow_sin"] = np.sin(2.0 * np.pi * dow / 7.0)
    out["dow_cos"] = np.cos(2.0 * np.pi * dow / 7.0)

    is_morning_rush = (hour_float >= 8.0) & (hour_float <= 11.0)
    is_evening_rush = (hour_float >= 17.0) & (hour_float <= 21.0)
    out["is_rush_hour"] = (is_morning_rush | is_evening_rush).astype(float)
    return out


def build_temporal_vector(timestamp_iso: str) -> List[float]:
    ts = pd.to_datetime(timestamp_iso, utc=True)
    hour_float = ts.hour + ts.minute / 60.0
    dow = float(ts.weekday())
    is_rush = 1.0 if (8.0 <= hour_float <= 11.0 or 17.0 <= hour_float <= 21.0) else 0.0
    return [
        float(np.sin(2.0 * np.pi * hour_float / 24.0)),
        float(np.cos(2.0 * np.pi * hour_float / 24.0)),
        float(np.sin(2.0 * np.pi * dow / 7.0)),
        float(np.cos(2.0 * np.pi * dow / 7.0)),
        is_rush,
    ]


def fit_feature_scaler(
    train_df: pd.DataFrame, feature_cols: List[str]
) -> StandardScaler:
    scaler = StandardScaler()
    scaler.fit(train_df[feature_cols].to_numpy(dtype=np.float32))
    return scaler


def fit_congestion_label_encoder() -> LabelEncoder:
    encoder = LabelEncoder()
    encoder.fit(CONGESTION_CLASSES)
    return encoder


def encode_congestion_labels(
    series: pd.Series, encoder: LabelEncoder
) -> np.ndarray:
    return encoder.transform(series.astype(str).to_numpy())


def extract_feature_matrix(
    df: pd.DataFrame, feature_cols: List[str], scaler: StandardScaler
) -> np.ndarray:
    raw = df[feature_cols].to_numpy(dtype=np.float32)
    return scaler.transform(raw)


def validate_feature_columns(df: pd.DataFrame, required: List[str] = None) -> None:
    cols = required or (CORE_TRAFFIC_FEATURES + TEMPORAL_FEATURES)
    missing = [c for c in cols if c not in df.columns]
    if missing:
        raise ValueError(f"Missing engineered feature columns: {missing}")
