import argparse
from datetime import datetime, timezone
from pathlib import Path
import sys

import joblib
import numpy as np
from sklearn.preprocessing import StandardScaler
from tensorflow.keras.callbacks import EarlyStopping, ModelCheckpoint

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import (
    ARTIFACTS_DIR,
    DEFAULT_BATCH_SIZE,
    DEFAULT_EPOCHS,
    DEFAULT_PREDICTION_HORIZON,
    DEFAULT_SEQUENCE_LENGTH,
    DROPOUT_RATE,
    EARLY_STOPPING_PATIENCE,
    L2_REGULARIZATION,
    LSTM_FEATURES,
    LSTM_MODEL_PATH,
    LSTM_SCALER_PATH,
    LSTM_TARGET_SCALER_PATH,
    RANDOM_SEED,
    RESULTS_DIR,
)
from app.models.lstm_model import build_lstm_forecaster
from app.preprocessing.feature_engineering import fit_feature_scaler
from app.preprocessing.sequence_builder import create_sliding_window_sequences
from app.training.common import (
    detect_overfitting,
    load_and_split_corridor_data,
    save_loss_curve,
    update_model_metadata,
)
from app.utils.io_utils import ensure_dir, save_json, set_reproducible_seeds
from app.utils.logging_utils import get_logger

logger = get_logger("train_lstm")


def train_lstm_model(
    epochs: int = DEFAULT_EPOCHS,
    batch_size: int = DEFAULT_BATCH_SIZE,
    sequence_length: int = DEFAULT_SEQUENCE_LENGTH,
    horizon: int = DEFAULT_PREDICTION_HORIZON,
) -> dict:
    set_reproducible_seeds(RANDOM_SEED)
    ensure_dir(ARTIFACTS_DIR)
    ensure_dir(RESULTS_DIR)

    train_df, val_df, _test_df, medians, _ = load_and_split_corridor_data()

    # Fit scalers STRICTLY on training data
    feature_scaler = fit_feature_scaler(train_df, LSTM_FEATURES)
    target_scaler = StandardScaler()
    target_scaler.fit(train_df[["traffic_volume"]].to_numpy(dtype=np.float32))

    train_scaled = train_df.copy()
    val_scaled = val_df.copy()
    train_scaled[LSTM_FEATURES] = feature_scaler.transform(
        train_df[LSTM_FEATURES].to_numpy(dtype=np.float32)
    )
    val_scaled[LSTM_FEATURES] = feature_scaler.transform(
        val_df[LSTM_FEATURES].to_numpy(dtype=np.float32)
    )
    train_scaled["target_volume_scaled"] = target_scaler.transform(
        train_df[["traffic_volume"]].to_numpy(dtype=np.float32)
    ).reshape(-1)
    val_scaled["target_volume_scaled"] = target_scaler.transform(
        val_df[["traffic_volume"]].to_numpy(dtype=np.float32)
    ).reshape(-1)

    X_train, y_train, _ = create_sliding_window_sequences(
        train_scaled,
        feature_cols=LSTM_FEATURES,
        target_col="target_volume_scaled",
        sequence_length=sequence_length,
        horizon=horizon,
    )
    X_val, y_val, _ = create_sliding_window_sequences(
        val_scaled,
        feature_cols=LSTM_FEATURES,
        target_col="target_volume_scaled",
        sequence_length=sequence_length,
        horizon=horizon,
    )

    model = build_lstm_forecaster(
        sequence_length=sequence_length,
        num_features=len(LSTM_FEATURES),
        dropout_rate=DROPOUT_RATE,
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
            filepath=str(LSTM_MODEL_PATH),
            monitor="val_loss",
            save_best_only=True,
            verbose=0,
        ),
    ]

    history = model.fit(
        X_train,
        y_train,
        validation_data=(X_val, y_val),
        epochs=epochs,
        batch_size=batch_size,
        callbacks=callbacks,
        shuffle=True,
        verbose=1,
    )

    joblib.dump(feature_scaler, LSTM_SCALER_PATH)
    joblib.dump(target_scaler, LSTM_TARGET_SCALER_PATH)

    history_dict = {k: [float(v) for v in vals] for k, vals in history.history.items()}
    overfit_diag = detect_overfitting(history_dict)

    save_json(RESULTS_DIR / "lstm_training_history.json", history_dict)
    save_loss_curve(
        history_dict,
        "LSTM Traffic Volume Forecaster — Training vs Validation Loss",
        RESULTS_DIR / "lstm_loss_curve.png",
    )

    summary = {
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        "artifact_path": str(LSTM_MODEL_PATH.name),
        "sequence_length": sequence_length,
        "prediction_horizon": horizon,
        "train_sequences": int(len(X_train)),
        "val_sequences": int(len(X_val)),
        "batch_size": batch_size,
        "max_epochs": epochs,
        "overfitting_diagnostics": overfit_diag,
    }
    update_model_metadata("lstm", summary, medians, sequence_length, horizon)
    logger.info("LSTM training complete: %s", summary)
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train LSTM traffic volume forecaster.")
    parser.add_argument("--epochs", type=int, default=DEFAULT_EPOCHS)
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH_SIZE)
    parser.add_argument("--sequence-length", type=int, default=DEFAULT_SEQUENCE_LENGTH)
    parser.add_argument("--horizon", type=int, default=DEFAULT_PREDICTION_HORIZON)
    args = parser.parse_args()
    train_lstm_model(args.epochs, args.batch_size, args.sequence_length, args.horizon)
