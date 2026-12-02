import numpy as np
import pandas as pd

from app.preprocessing.data_cleaner import (
    apply_imputation,
    clean_structural_records,
    fit_imputation_medians,
)
from app.preprocessing.feature_engineering import add_temporal_features
from app.preprocessing.sequence_builder import (
    chronological_corridor_split,
    create_sliding_window_sequences,
)


def _sample_corridor_df(n_per_corridor: int = 30) -> pd.DataFrame:
    rows = []
    for road in ["BLR-CORR-01", "DEL-CORR-01"]:
        for i in range(n_per_corridor):
            rows.append(
                {
                    "vehicle_id": f"KA-01-{1000 + i}",
                    "timestamp": pd.Timestamp("2026-11-01T00:00:00Z") + pd.Timedelta(minutes=5 * i),
                    "junction_id": road,
                    "traffic_volume": 120.0 + i * 2.0,
                    "average_speed": max(10.0, 60.0 - i * 0.5),
                    "vehicle_density": 20.0 + i * 0.8,
                    "queue_length": 4.0 + i * 0.2,
                    "congestion_level": "MODERATE",
                    "anomaly_label": 0,
                }
            )
    return pd.DataFrame(rows)


def test_deduplication_and_missing_value_imputation():
    df = _sample_corridor_df(20)
    # Inject duplicate row and missing/out-of-bounds values
    df = pd.concat([df, df.iloc[[0, 1]]], ignore_index=True)
    df.loc[3, "traffic_volume"] = np.nan
    df.loc[5, "average_speed"] = -25.0  # invalid negative speed -> cleaned to NaN then imputed

    cleaned, report = clean_structural_records(df)
    assert report["duplicates_or_invalid_removed"] == 2
    assert pd.isna(cleaned.loc[cleaned["traffic_volume"].isna(), "traffic_volume"]).sum() >= 1

    train_df, val_df, test_df = chronological_corridor_split(cleaned, 0.70, 0.15)
    medians = fit_imputation_medians(train_df)
    train_imp = apply_imputation(train_df, medians)
    val_imp = apply_imputation(val_df, medians)
    test_imp = apply_imputation(test_df, medians)

    assert not train_imp[["traffic_volume", "average_speed", "vehicle_density", "queue_length"]].isna().any().any()
    assert not val_imp[["traffic_volume", "average_speed", "vehicle_density", "queue_length"]].isna().any().any()
    assert not test_imp[["traffic_volume", "average_speed", "vehicle_density", "queue_length"]].isna().any().any()


def test_chronological_split_and_sliding_window_creation():
    df = _sample_corridor_df(40)
    df = add_temporal_features(df)
    train_df, val_df, test_df = chronological_corridor_split(df, 0.70, 0.15)

    # Ensure strictly chronological order per corridor
    for road in ["BLR-CORR-01", "DEL-CORR-01"]:
        max_train_ts = train_df[train_df["junction_id"] == road]["timestamp"].max()
        min_val_ts = val_df[val_df["junction_id"] == road]["timestamp"].min()
        max_val_ts = val_df[val_df["junction_id"] == road]["timestamp"].max()
        min_test_ts = test_df[test_df["junction_id"] == road]["timestamp"].min()
        assert max_train_ts < min_val_ts
        assert max_val_ts < min_test_ts

    features = ["traffic_volume", "average_speed", "vehicle_density", "queue_length"]
    X, y, ts = create_sliding_window_sequences(
        train_df,
        feature_cols=features,
        target_col="traffic_volume",
        sequence_length=12,
        horizon=1,
    )
    # 28 train rows per corridor -> 28 - 12 - 1 + 1 = 16 sequences per corridor -> 32 total
    assert X.shape == (32, 12, 4)
    assert y.shape == (32,)
    assert len(ts) == 32
