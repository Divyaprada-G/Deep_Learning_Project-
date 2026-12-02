import argparse
from datetime import datetime, timezone
from pathlib import Path
import sys

import joblib
import numpy as np
from tensorflow.keras.callbacks import EarlyStopping, ModelCheckpoint

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import (
    ANOMALY_THRESHOLD_PATH,
    ANOMALY_THRESHOLD_PERCENTILE,
    ARTIFACTS_DIR,
    AUTOENCODER_FEATURES,
    AUTOENCODER_MODEL_PATH,
    AUTOENCODER_SCALER_PATH,
    DEFAULT_BATCH_SIZE,
    DEFAULT_EPOCHS,
    DEFAULT_PREDICTION_HORIZON,
    DEFAULT_SEQUENCE_LENGTH,
    EARLY_STOPPING_PATIENCE,
    L2_REGULARIZATION,
    RANDOM_SEED,
    RESULTS_DIR,
)
from app.models.autoencoder_model import (
    build_traffic_autoencoder,
    compute_reconstruction_errors,
)
from app.preprocessing.feature_engineering import fit_feature_scaler
from app.training.common import (
    detect_overfitting,
    load_and_split_corridor_data,
    save_loss_curve,
    update_model_metadata,
)
from app.utils.io_utils import ensure_dir, save_json, set_reproducible_seeds
from app.utils.logging_utils import get_logger

logger = get_logger("train_autoencoder")


def train_autoencoder_model(
    epochs: int = DEFAULT_EPOCHS,
    batch_size: int = DEFAULT_BATCH_SIZE,
    threshold_percentile: float = ANOMALY_THRESHOLD_PERCENTILE,
) -> dict:
    set_reproducible_seeds(RANDOM_SEED)
    ensure_dir(ARTIFACTS_DIR)
    ensure_dir(RESULTS_DIR)

    train_df, val_df, _test_df, medians, _ = load_and_split_corridor_data()

    # Train and calibrate threshold ONLY on validated normal traffic patterns
    train_normal = train_df[train_df["anomaly_label"] == 0].copy()
    val_normal = val_df[val_df["anomaly_label"] == 0].copy()

    if len(train_normal) < 50 or len(val_normal) < 20:
        raise ValueError("Insufficient normal-pattern samples for Autoencoder training.")

    scaler = fit_feature_scaler(train_normal, AUTOENCODER_FEATURES)
    X_train_normal = scaler.transform(
        train_normal[AUTOENCODER_FEATURES].to_numpy(dtype=np.float32)
    )
    X_val_normal = scaler.transform(
        val_normal[AUTOENCODER_FEATURES].to_numpy(dtype=np.float32)
    )

    model = build_traffic_autoencoder(
        num_features=len(AUTOENCODER_FEATURES),
        dropout_rate=0.1,
        l2_reg=L2_REGULARIZATION,
    )

    callbacks = [
        EarlyStopping(
            monitor="val_loss",
            patience=EARLY_STOPPING_PATIENCE,
            restore_best_weights=True,
            verbose=1,
        ),
        ModelCheckpoint(
            filepath=str(AUTOENCODER_MODEL_PATH),
            monitor="val_loss",
            save_best_only=True,
            verbose=0,
        ),
    ]

    history = model.fit(
        X_train_normal,
        X_train_normal,
        validation_data=(X_val_normal, X_val_normal),
        epochs=epochs,
        batch_size=batch_size,
        callbacks=callbacks,
        shuffle=True,
        verbose=1,
    )

    # Calibrate reconstruction-error threshold on normal validation samples
    val_errors = compute_reconstruction_errors(model, X_val_normal)
    threshold_val = float(np.percentile(val_errors, threshold_percentile))
    threshold_payload = {
        "threshold": round(threshold_val, 8),
        "percentile": threshold_percentile,
        "val_normal_error_mean": round(float(np.mean(val_errors)), 8),
        "val_normal_error_std": round(float(np.std(val_errors)), 8),
        "val_normal_error_p95": round(float(np.percentile(val_errors, 95)), 8),
        "val_normal_error_p99": round(float(np.percentile(val_errors, 99)), 8),
        "default_sensitivity": 1.0,
        "sensitivity_formula": "effective_threshold = threshold / sensitivity",
    }

    joblib.dump(scaler, AUTOENCODER_SCALER_PATH)
    save_json(ANOMALY_THRESHOLD_PATH, threshold_payload)

    history_dict = {k: [float(v) for v in vals] for k, vals in history.history.items()}
    overfit_diag = detect_overfitting(history_dict)

    save_json(RESULTS_DIR / "autoencoder_training_history.json", history_dict)
    save_loss_curve(
        history_dict,
        "Traffic Autoencoder — Normal Reconstruction Loss",
        RESULTS_DIR / "autoencoder_loss_curve.png",
    )

    summary = {
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        "artifact_path": str(AUTOENCODER_MODEL_PATH.name),
        "train_normal_samples": int(len(X_train_normal)),
        "val_normal_samples": int(len(X_val_normal)),
        "anomaly_threshold": threshold_payload["threshold"],
        "threshold_percentile": threshold_percentile,
        "batch_size": batch_size,
        "max_epochs": epochs,
        "overfitting_diagnostics": overfit_diag,
    }
    update_model_metadata(
        "autoencoder", summary, medians, DEFAULT_SEQUENCE_LENGTH, DEFAULT_PREDICTION_HORIZON
    )
    logger.info("Autoencoder training complete: %s", summary)
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train Autoencoder anomaly detector.")
    parser.add_argument("--epochs", type=int, default=DEFAULT_EPOCHS)
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH_SIZE)
    parser.add_argument("--percentile", type=float, default=ANOMALY_THRESHOLD_PERCENTILE)
    args = parser.parse_args()
    train_autoencoder_model(args.epochs, args.batch_size, args.percentile)
