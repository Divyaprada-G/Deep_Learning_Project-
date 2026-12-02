from typing import Dict, List, Tuple

import numpy as np
import pandas as pd


def chronological_corridor_split(
    df: pd.DataFrame,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Split each corridor strictly chronologically into train / val / test.

    Prevents temporal leakage across splits.
    """
    if not (0.0 < train_ratio < 1.0 and 0.0 < val_ratio < 1.0 and train_ratio + val_ratio < 1.0):
        raise ValueError("Invalid split ratios; train + val must be < 1.0")

    train_parts: List[pd.DataFrame] = []
    val_parts: List[pd.DataFrame] = []
    test_parts: List[pd.DataFrame] = []

    key_col = "junction_id" if "junction_id" in df.columns else "road_id"
    for _, group in df.groupby(key_col, sort=True):
        g = group.sort_values("timestamp").reset_index(drop=True)
        n = len(g)
        train_end = int(n * train_ratio)
        val_end = int(n * (train_ratio + val_ratio))

        train_parts.append(g.iloc[:train_end].copy())
        val_parts.append(g.iloc[train_end:val_end].copy())
        test_parts.append(g.iloc[val_end:].copy())

    train_df = pd.concat(train_parts, ignore_index=True)
    val_df = pd.concat(val_parts, ignore_index=True)
    test_df = pd.concat(test_parts, ignore_index=True)
    return train_df, val_df, test_df


def create_sliding_window_sequences(
    df: pd.DataFrame,
    feature_cols: List[str],
    target_col: str,
    sequence_length: int = 12,
    horizon: int = 1,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Create sliding-window sequences (X, y, timestamps) per corridor without crossing boundaries."""
    if sequence_length < 1:
        raise ValueError("sequence_length must be >= 1")
    if horizon < 1:
        raise ValueError("horizon must be >= 1")

    X_list: List[np.ndarray] = []
    y_list: List[float] = []
    ts_list: List[str] = []

    key_col = "junction_id" if "junction_id" in df.columns else "road_id"
    for _, group in df.groupby(key_col, sort=True):
        g = group.sort_values("timestamp").reset_index(drop=True)
        features = g[feature_cols].to_numpy(dtype=np.float32)
        targets = g[target_col].to_numpy(dtype=np.float32)
        timestamps = g["timestamp"].astype(str).to_numpy()

        max_start = len(g) - sequence_length - horizon + 1
        if max_start <= 0:
            continue

        for i in range(max_start):
            target_idx = i + sequence_length + horizon - 1
            X_list.append(features[i : i + sequence_length])
            y_list.append(float(targets[target_idx]))
            ts_list.append(timestamps[target_idx])

    if not X_list:
        return (
            np.empty((0, sequence_length, len(feature_cols)), dtype=np.float32),
            np.empty((0,), dtype=np.float32),
            np.empty((0,), dtype=object),
        )

    return (
        np.stack(X_list, axis=0),
        np.array(y_list, dtype=np.float32),
        np.array(ts_list, dtype=object),
    )
