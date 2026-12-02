from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Tuple

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import pandas as pd

from app.config import (
    ARTIFACTS_DIR,
    CONGESTION_CLASSES,
    CORE_TRAFFIC_FEATURES,
    DATASET_VERSION,
    DROPOUT_RATE,
    INTERVAL_MINUTES,
    L2_REGULARIZATION,
    LSTM_FEATURES,
    DNN_FEATURES,
    AUTOENCODER_FEATURES,
    MODEL_METADATA_PATH,
    MODEL_VERSION,
    PROCESSED_CORRIDOR_CSV,
    RANDOM_SEED,
    RESULTS_DIR,
)
from app.preprocessing.data_cleaner import (
    apply_imputation,
    clean_structural_records,
    fit_imputation_medians,
)
from app.preprocessing.feature_engineering import add_temporal_features
from app.preprocessing.sequence_builder import chronological_corridor_split
from app.utils.io_utils import ensure_dir, load_json, save_json
from app.utils.logging_utils import get_logger

logger = get_logger("training_common")


def load_and_split_corridor_data(
    csv_path: Path = PROCESSED_CORRIDOR_CSV,
) -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, Dict[str, float], Dict[str, int]]:
    """Load dataset, clean structurally, split chronologically, and impute leakage-free."""
    if not csv_path.exists():
        raise FileNotFoundError(
            f"Corridor dataset not found at {csv_path}. Run datasets/generate_dataset.py first."
        )

    raw_df = pd.read_csv(csv_path)
    cleaned_df, clean_report = clean_structural_records(raw_df)
    cleaned_df = add_temporal_features(cleaned_df)

    train_raw, val_raw, test_raw = chronological_corridor_split(
        cleaned_df, train_ratio=0.70, val_ratio=0.15
    )

    medians = fit_imputation_medians(train_raw, CORE_TRAFFIC_FEATURES)
    train_df = apply_imputation(train_raw, medians)
    val_df = apply_imputation(val_raw, medians)
    test_df = apply_imputation(test_raw, medians)

    logger.info(
        "Dataset split (chronological): train=%d, val=%d, test=%d | cleaned_removed=%d",
        len(train_df),
        len(val_df),
        len(test_df),
        clean_report["duplicates_or_invalid_removed"],
    )
    return train_df, val_df, test_df, medians, clean_report


def detect_overfitting(history_dict: Dict[str, list]) -> Dict[str, object]:
    train_losses = history_dict.get("loss", [])
    val_losses = history_dict.get("val_loss", [])
    if not train_losses or not val_losses:
        return {"overfitting_detected": False, "reason": "Insufficient history"}

    best_epoch = int(min(range(len(val_losses)), key=lambda i: val_losses[i]))
    best_val_loss = float(val_losses[best_epoch])
    train_at_best = float(train_losses[best_epoch])
    final_train = float(train_losses[-1])
    final_val = float(val_losses[-1])

    gap_ratio = (final_val - final_train) / max(final_train, 1e-8)
    overfit = bool(gap_ratio > 0.35 and final_val > best_val_loss * 1.15)
    return {
        "epochs_trained": len(train_losses),
        "best_epoch": best_epoch + 1,
        "best_val_loss": round(best_val_loss, 6),
        "train_loss_at_best_epoch": round(train_at_best, 6),
        "final_train_loss": round(final_train, 6),
        "final_val_loss": round(final_val, 6),
        "generalization_gap_ratio": round(float(gap_ratio), 4),
        "overfitting_detected": overfit,
    }


def save_loss_curve(
    history_dict: Dict[str, list], title: str, out_path: Path
) -> None:
    ensure_dir(out_path.parent)
    fig, ax = plt.subplots(figsize=(8, 4.5))
    epochs = range(1, len(history_dict["loss"]) + 1)
    ax.plot(epochs, history_dict["loss"], label="Training Loss", linewidth=2)
    if "val_loss" in history_dict:
        ax.plot(epochs, history_dict["val_loss"], label="Validation Loss", linewidth=2)
    ax.set_title(title)
    ax.set_xlabel("Epoch")
    ax.set_ylabel("Loss")
    ax.grid(True, alpha=0.3)
    ax.legend()
    fig.tight_layout()
    fig.savefig(out_path, dpi=150)
    plt.close(fig)


def update_model_metadata(
    section: str,
    section_payload: Dict[str, object],
    imputation_medians: Dict[str, float],
    sequence_length: int,
    prediction_horizon: int,
) -> None:
    ensure_dir(ARTIFACTS_DIR)
    ensure_dir(RESULTS_DIR)

    if MODEL_METADATA_PATH.exists():
        metadata = load_json(MODEL_METADATA_PATH)
    else:
        metadata = {}

    metadata.update(
        {
            "model_version": MODEL_VERSION,
            "dataset_version": DATASET_VERSION,
            "last_updated_utc": datetime.now(timezone.utc).isoformat(),
            "random_seed": RANDOM_SEED,
            "preprocessing": {
                "sequence_length": sequence_length,
                "prediction_horizon": prediction_horizon,
                "interval_minutes": INTERVAL_MINUTES,
                "imputation_medians": imputation_medians,
                "feature_orders": {
                    "lstm": LSTM_FEATURES,
                    "dnn": DNN_FEATURES,
                    "autoencoder": AUTOENCODER_FEATURES,
                },
                "congestion_classes": CONGESTION_CLASSES,
            },
            "regularization": {
                "dropout_rate": DROPOUT_RATE,
                "l2_regularization": L2_REGULARIZATION,
                "early_stopping_enabled": True,
            },
        }
    )
    models_section = metadata.get("models", {})
    models_section[section] = section_payload
    metadata["models"] = models_section

    save_json(MODEL_METADATA_PATH, metadata)
