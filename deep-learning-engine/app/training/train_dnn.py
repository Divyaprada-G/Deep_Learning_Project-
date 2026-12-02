import argparse
from datetime import datetime, timezone
from pathlib import Path
import sys

import joblib
import numpy as np
from sklearn.utils.class_weight import compute_class_weight
from tensorflow.keras.callbacks import EarlyStopping, ModelCheckpoint

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import (
    ARTIFACTS_DIR,
    CONGESTION_CLASSES,
    CONGESTION_ENCODER_PATH,
    DEFAULT_BATCH_SIZE,
    DEFAULT_EPOCHS,
    DEFAULT_PREDICTION_HORIZON,
    DEFAULT_SEQUENCE_LENGTH,
    DNN_FEATURES,
    DNN_MODEL_PATH,
    DROPOUT_RATE,
    EARLY_STOPPING_PATIENCE,
    FEATURE_SCALER_PATH,
    L2_REGULARIZATION,
    RANDOM_SEED,
    RESULTS_DIR,
)
from app.models.dnn_model import build_dnn_classifier
from app.preprocessing.feature_engineering import (
    encode_congestion_labels,
    fit_congestion_label_encoder,
    fit_feature_scaler,
)
from app.training.common import (
    detect_overfitting,
    load_and_split_corridor_data,
    save_loss_curve,
    update_model_metadata,
)
from app.utils.io_utils import ensure_dir, save_json, set_reproducible_seeds
from app.utils.logging_utils import get_logger

logger = get_logger("train_dnn")


def train_dnn_model(
    epochs: int = DEFAULT_EPOCHS,
    batch_size: int = DEFAULT_BATCH_SIZE,
) -> dict:
    set_reproducible_seeds(RANDOM_SEED)
    ensure_dir(ARTIFACTS_DIR)
    ensure_dir(RESULTS_DIR)

    train_df, val_df, _test_df, medians, _ = load_and_split_corridor_data()

    # Fit scaler and encoder strictly on training partition
    scaler = fit_feature_scaler(train_df, DNN_FEATURES)
    encoder = fit_congestion_label_encoder()

    X_train = scaler.transform(train_df[DNN_FEATURES].to_numpy(dtype=np.float32))
    y_train = encode_congestion_labels(train_df["congestion_level"], encoder)

    X_val = scaler.transform(val_df[DNN_FEATURES].to_numpy(dtype=np.float32))
    y_val = encode_congestion_labels(val_df["congestion_level"], encoder)

    # Balanced class weights for class imbalance handling
    unique_classes = np.unique(y_train)
    weights = compute_class_weight(
        class_weight="balanced", classes=unique_classes, y=y_train
    )
    class_weight_map = {int(c): float(w) for c, w in zip(unique_classes, weights)}

    model = build_dnn_classifier(
        num_features=len(DNN_FEATURES),
        num_classes=len(CONGESTION_CLASSES),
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
            filepath=str(DNN_MODEL_PATH),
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
        class_weight=class_weight_map,
        callbacks=callbacks,
        shuffle=True,
        verbose=1,
    )

    joblib.dump(scaler, FEATURE_SCALER_PATH)
    joblib.dump(encoder, CONGESTION_ENCODER_PATH)

    history_dict = {k: [float(v) for v in vals] for k, vals in history.history.items()}
    overfit_diag = detect_overfitting(history_dict)

    save_json(RESULTS_DIR / "dnn_training_history.json", history_dict)
    save_loss_curve(
        history_dict,
        "DNN Congestion Classifier — Training vs Validation Loss",
        RESULTS_DIR / "dnn_loss_curve.png",
    )

    summary = {
        "trained_at_utc": datetime.now(timezone.utc).isoformat(),
        "artifact_path": str(DNN_MODEL_PATH.name),
        "train_samples": int(len(X_train)),
        "val_samples": int(len(X_val)),
        "class_weights": class_weight_map,
        "batch_size": batch_size,
        "max_epochs": epochs,
        "overfitting_diagnostics": overfit_diag,
    }
    update_model_metadata(
        "dnn", summary, medians, DEFAULT_SEQUENCE_LENGTH, DEFAULT_PREDICTION_HORIZON
    )
    logger.info("DNN training complete: %s", summary)
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train DNN congestion classifier.")
    parser.add_argument("--epochs", type=int, default=DEFAULT_EPOCHS)
    parser.add_argument("--batch-size", type=int, default=DEFAULT_BATCH_SIZE)
    args = parser.parse_args()
    train_dnn_model(args.epochs, args.batch_size)
