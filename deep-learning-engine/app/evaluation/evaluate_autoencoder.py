from pathlib import Path
import sys

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.metrics import (
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
import tensorflow as tf

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import (
    ANOMALY_THRESHOLD_PATH,
    AUTOENCODER_FEATURES,
    AUTOENCODER_MODEL_PATH,
    AUTOENCODER_SCALER_PATH,
    RESULTS_DIR,
)
from app.models.autoencoder_model import compute_reconstruction_errors
from app.training.common import load_and_split_corridor_data
from app.utils.io_utils import ensure_dir, load_json, save_json
from app.utils.logging_utils import get_logger

logger = get_logger("evaluate_autoencoder")


def classify_severity(error: float, threshold: float) -> str:
    ratio = error / max(threshold, 1e-8)
    if ratio < 1.0:
        return "NORMAL"
    if ratio < 2.0:
        return "LOW"
    if ratio < 5.0:
        return "MEDIUM"
    return "HIGH"


def evaluate_autoencoder_model() -> dict:
    ensure_dir(RESULTS_DIR)

    model = tf.keras.models.load_model(AUTOENCODER_MODEL_PATH)
    scaler = joblib.load(AUTOENCODER_SCALER_PATH)
    threshold_cfg = load_json(ANOMALY_THRESHOLD_PATH)
    threshold = float(threshold_cfg["threshold"])

    _train_df, _val_df, test_df, _medians, _ = load_and_split_corridor_data()

    X_test = scaler.transform(
        test_df[AUTOENCODER_FEATURES].to_numpy(dtype=np.float32)
    )
    y_true = test_df["anomaly_label"].to_numpy(dtype=int)

    errors = compute_reconstruction_errors(model, X_test)
    y_pred = (errors > threshold).astype(int)

    # Plot reconstruction error distribution
    normal_errors = errors[y_true == 0]
    anomaly_errors = errors[y_true == 1]

    fig, ax = plt.subplots(figsize=(8.5, 4.5))
    upper_clip = float(np.percentile(errors, 98.5))
    ax.hist(
        np.clip(normal_errors, 0, upper_clip),
        bins=40,
        alpha=0.7,
        label=f"Normal (n={len(normal_errors)})",
        density=True,
    )
    if len(anomaly_errors) > 0:
        ax.hist(
            np.clip(anomaly_errors, 0, upper_clip),
            bins=40,
            alpha=0.65,
            label=f"Anomaly (n={len(anomaly_errors)})",
            density=True,
        )
    ax.axvline(
        threshold,
        color="red",
        linestyle="--",
        linewidth=2,
        label=f"Threshold ({threshold:.4f})",
    )
    ax.set_title("Autoencoder Reconstruction Error Distribution (Test Set)")
    ax.set_xlabel("Reconstruction MSE (clipped at 98.5th pct for readability)")
    ax.set_ylabel("Density")
    ax.grid(True, alpha=0.3)
    ax.legend()
    fig.tight_layout()
    fig.savefig(RESULTS_DIR / "autoencoder_reconstruction_error_dist.png", dpi=150)
    plt.close(fig)

    has_ground_truth = len(np.unique(y_true)) > 1
    if has_ground_truth:
        precision = float(precision_score(y_true, y_pred, zero_division=0))
        recall = float(recall_score(y_true, y_pred, zero_division=0))
        f1 = float(f1_score(y_true, y_pred, zero_division=0))
        roc_auc = float(roc_auc_score(y_true, errors))
    else:
        precision = recall = f1 = roc_auc = None

    # Capture top detected anomaly examples
    top_indices = np.argsort(-errors)[:10]
    examples = []
    for idx in top_indices:
        row = test_df.iloc[int(idx)]
        err_val = float(errors[int(idx)])
        examples.append(
            {
                "timestamp": str(row["timestamp"]),
                "junction_id": str(row["junction_id"] if "junction_id" in row else row["road_id"]),
                "traffic_volume": float(row["traffic_volume"]),
                "average_speed": float(row["average_speed"]),
                "vehicle_density": float(row["vehicle_density"]),
                "queue_length": float(row["queue_length"]),
                "ground_truth_anomaly": int(row["anomaly_label"]),
                "predicted_anomaly": bool(err_val > threshold),
                "reconstruction_error": round(err_val, 6),
                "threshold": threshold,
                "severity": classify_severity(err_val, threshold),
            }
        )

    save_json(RESULTS_DIR / "autoencoder_anomaly_examples.json", examples)

    metrics = {
        "model": "traffic_autoencoder",
        "test_samples": int(len(X_test)),
        "normal_test_samples": int(len(normal_errors)),
        "anomaly_test_samples": int(len(anomaly_errors)),
        "threshold": threshold,
        "ground_truth_available": has_ground_truth,
        "precision": round(precision, 4) if precision is not None else None,
        "recall": round(recall, 4) if recall is not None else None,
        "f1_score": round(f1, 4) if f1 is not None else None,
        "roc_auc": round(roc_auc, 4) if roc_auc is not None else None,
        "normal_error_mean": round(float(np.mean(normal_errors)), 6) if len(normal_errors) else None,
        "anomaly_error_mean": round(float(np.mean(anomaly_errors)), 6) if len(anomaly_errors) else None,
    }
    save_json(RESULTS_DIR / "autoencoder_metrics.json", metrics)
    logger.info(
        "Autoencoder Evaluation: Precision=%s, Recall=%s, F1=%s, ROC-AUC=%s",
        metrics["precision"],
        metrics["recall"],
        metrics["f1_score"],
        metrics["roc_auc"],
    )
    return metrics


if __name__ == "__main__":
    evaluate_autoencoder_model()
