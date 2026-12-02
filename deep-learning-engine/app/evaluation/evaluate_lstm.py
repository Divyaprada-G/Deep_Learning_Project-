from pathlib import Path
import sys

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
import tensorflow as tf

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import (
    DEFAULT_PREDICTION_HORIZON,
    DEFAULT_SEQUENCE_LENGTH,
    LSTM_FEATURES,
    LSTM_MODEL_PATH,
    LSTM_SCALER_PATH,
    LSTM_TARGET_SCALER_PATH,
    MODEL_METADATA_PATH,
    RESULTS_DIR,
)
from app.preprocessing.sequence_builder import create_sliding_window_sequences
from app.training.common import load_and_split_corridor_data
from app.utils.io_utils import ensure_dir, load_json, save_json
from app.utils.logging_utils import get_logger

logger = get_logger("evaluate_lstm")


def evaluate_lstm_model() -> dict:
    ensure_dir(RESULTS_DIR)

    model = tf.keras.models.load_model(LSTM_MODEL_PATH)
    feature_scaler = joblib.load(LSTM_SCALER_PATH)
    target_scaler = joblib.load(LSTM_TARGET_SCALER_PATH)

    seq_len = DEFAULT_SEQUENCE_LENGTH
    horizon = DEFAULT_PREDICTION_HORIZON
    if MODEL_METADATA_PATH.exists():
        meta = load_json(MODEL_METADATA_PATH)
        seq_len = int(meta.get("preprocessing", {}).get("sequence_length", seq_len))
        horizon = int(meta.get("preprocessing", {}).get("prediction_horizon", horizon))

    _train_df, _val_df, test_df, _medians, _ = load_and_split_corridor_data()

    test_scaled = test_df.copy()
    test_scaled[LSTM_FEATURES] = feature_scaler.transform(
        test_df[LSTM_FEATURES].to_numpy(dtype=np.float32)
    )
    test_scaled["target_volume_scaled"] = target_scaler.transform(
        test_df[["traffic_volume"]].to_numpy(dtype=np.float32)
    ).reshape(-1)

    X_test, y_test_scaled, ts_test = create_sliding_window_sequences(
        test_scaled,
        feature_cols=LSTM_FEATURES,
        target_col="target_volume_scaled",
        sequence_length=seq_len,
        horizon=horizon,
    )

    # Track which target intervals are normal vs injected anomalies
    _, y_target_anomaly, _ = create_sliding_window_sequences(
        test_scaled,
        feature_cols=LSTM_FEATURES,
        target_col="anomaly_label",
        sequence_length=seq_len,
        horizon=horizon,
    )
    normal_mask = y_target_anomaly == 0

    y_pred_scaled = model.predict(X_test, verbose=0).reshape(-1, 1)
    y_pred = target_scaler.inverse_transform(y_pred_scaled).reshape(-1)
    y_actual = target_scaler.inverse_transform(y_test_scaled.reshape(-1, 1)).reshape(-1)

    mae = float(mean_absolute_error(y_actual, y_pred))
    rmse = float(np.sqrt(mean_squared_error(y_actual, y_pred)))
    r2 = float(r2_score(y_actual, y_pred))

    normal_mae = float(mean_absolute_error(y_actual[normal_mask], y_pred[normal_mask])) if normal_mask.any() else mae
    normal_rmse = float(np.sqrt(mean_squared_error(y_actual[normal_mask], y_pred[normal_mask]))) if normal_mask.any() else rmse
    normal_r2 = float(r2_score(y_actual[normal_mask], y_pred[normal_mask])) if normal_mask.any() else r2

    # Plot Actual vs Predicted (first 180 chronological test intervals)
    n_plot = min(180, len(y_actual))
    fig, ax = plt.subplots(figsize=(10, 4.5))
    ax.plot(range(n_plot), y_actual[:n_plot], label="Actual Traffic Volume", linewidth=1.8)
    ax.plot(range(n_plot), y_pred[:n_plot], label="Predicted Traffic Volume", linewidth=1.6, linestyle="--")
    ax.set_title(
        f"LSTM Actual vs Predicted (All: MAE={mae:.2f}, R²={r2:.3f} | Normal: MAE={normal_mae:.2f}, R²={normal_r2:.3f})"
    )
    ax.set_xlabel("Chronological Test Interval (5-min steps)")
    ax.set_ylabel("Traffic Volume (vehicles)")
    ax.grid(True, alpha=0.3)
    ax.legend()
    fig.tight_layout()
    fig.savefig(RESULTS_DIR / "lstm_actual_vs_predicted.png", dpi=150)
    plt.close(fig)

    metrics = {
        "model": "lstm_traffic_forecaster",
        "test_sequences": int(len(X_test)),
        "normal_test_sequences": int(normal_mask.sum()),
        "sequence_length": seq_len,
        "prediction_horizon": horizon,
        "mae": round(mae, 4),
        "rmse": round(rmse, 4),
        "r2": round(r2, 4),
        "normal_traffic_mae": round(normal_mae, 4),
        "normal_traffic_rmse": round(normal_rmse, 4),
        "normal_traffic_r2": round(normal_r2, 4),
        "sample_comparisons": [
            {
                "timestamp": str(ts_test[i]),
                "actual_volume": round(float(y_actual[i]), 2),
                "predicted_volume": round(float(y_pred[i]), 2),
            }
            for i in range(min(15, len(y_actual)))
        ],
    }
    save_json(RESULTS_DIR / "lstm_metrics.json", metrics)
    logger.info(
        "LSTM Evaluation: All(MAE=%.4f, RMSE=%.4f, R2=%.4f) | Normal(MAE=%.4f, RMSE=%.4f, R2=%.4f)",
        mae,
        rmse,
        r2,
        normal_mae,
        normal_rmse,
        normal_r2,
    )
    return metrics


if __name__ == "__main__":
    evaluate_lstm_model()
