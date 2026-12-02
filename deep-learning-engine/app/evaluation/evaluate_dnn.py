from pathlib import Path
import sys

import joblib
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    precision_recall_fscore_support,
)
import tensorflow as tf

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import (
    CONGESTION_ENCODER_PATH,
    DNN_FEATURES,
    DNN_MODEL_PATH,
    FEATURE_SCALER_PATH,
    RESULTS_DIR,
)
from app.preprocessing.feature_engineering import encode_congestion_labels
from app.training.common import load_and_split_corridor_data
from app.utils.io_utils import ensure_dir, save_json
from app.utils.logging_utils import get_logger

logger = get_logger("evaluate_dnn")


def evaluate_dnn_model() -> dict:
    ensure_dir(RESULTS_DIR)

    model = tf.keras.models.load_model(DNN_MODEL_PATH)
    scaler = joblib.load(FEATURE_SCALER_PATH)
    encoder = joblib.load(CONGESTION_ENCODER_PATH)

    _train_df, _val_df, test_df, _medians, _ = load_and_split_corridor_data()

    X_test = scaler.transform(test_df[DNN_FEATURES].to_numpy(dtype=np.float32))
    y_test = encode_congestion_labels(test_df["congestion_level"], encoder)

    probs = model.predict(X_test, verbose=0)
    y_pred = np.argmax(probs, axis=1)

    class_names = [str(c) for c in encoder.classes_]
    acc = float(accuracy_score(y_test, y_pred))
    p_macro, r_macro, f1_macro, _ = precision_recall_fscore_support(
        y_test, y_pred, average="macro", zero_division=0
    )
    p_weighted, r_weighted, f1_weighted, _ = precision_recall_fscore_support(
        y_test, y_pred, average="weighted", zero_division=0
    )
    cm = confusion_matrix(y_test, y_pred, labels=list(range(len(class_names))))
    report_str = classification_report(
        y_test, y_pred, target_names=class_names, digits=4, zero_division=0
    )
    report_dict = classification_report(
        y_test, y_pred, target_names=class_names, output_dict=True, zero_division=0
    )

    (RESULTS_DIR / "dnn_classification_report.txt").write_text(
        report_str, encoding="utf-8"
    )

    # Plot Confusion Matrix
    fig, ax = plt.subplots(figsize=(6.5, 5.5))
    im = ax.imshow(cm, interpolation="nearest", cmap="Blues")
    fig.colorbar(im, ax=ax)
    ax.set(
        xticks=np.arange(len(class_names)),
        yticks=np.arange(len(class_names)),
        xticklabels=class_names,
        yticklabels=class_names,
        title=f"DNN Congestion Confusion Matrix (Acc={acc:.3f}, Macro-F1={f1_macro:.3f})",
        ylabel="True Label",
        xlabel="Predicted Label",
    )
    thresh = cm.max() / 2.0 if cm.size else 0.0
    for i in range(cm.shape[0]):
        for j in range(cm.shape[1]):
            ax.text(
                j,
                i,
                format(cm[i, j], "d"),
                ha="center",
                va="center",
                color="white" if cm[i, j] > thresh else "black",
            )
    fig.tight_layout()
    fig.savefig(RESULTS_DIR / "dnn_confusion_matrix.png", dpi=150)
    plt.close(fig)

    metrics = {
        "model": "dnn_congestion_classifier",
        "test_samples": int(len(X_test)),
        "accuracy": round(acc, 4),
        "precision_macro": round(float(p_macro), 4),
        "recall_macro": round(float(r_macro), 4),
        "f1_macro": round(float(f1_macro), 4),
        "precision_weighted": round(float(p_weighted), 4),
        "recall_weighted": round(float(r_weighted), 4),
        "f1_weighted": round(float(f1_weighted), 4),
        "class_labels": class_names,
        "confusion_matrix": cm.tolist(),
        "per_class_report": report_dict,
    }
    save_json(RESULTS_DIR / "dnn_metrics.json", metrics)
    logger.info("DNN Evaluation: Acc=%.4f, Macro-F1=%.4f", acc, float(f1_macro))
    return metrics


if __name__ == "__main__":
    evaluate_dnn_model()
