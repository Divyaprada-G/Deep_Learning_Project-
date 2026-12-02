from pathlib import Path
from typing import Any, Dict, List, Optional

import joblib
import tensorflow as tf

from app.config import (
    ANOMALY_THRESHOLD_PATH,
    AUTOENCODER_MODEL_PATH,
    AUTOENCODER_SCALER_PATH,
    CONGESTION_ENCODER_PATH,
    DNN_MODEL_PATH,
    FEATURE_SCALER_PATH,
    LSTM_MODEL_PATH,
    LSTM_SCALER_PATH,
    LSTM_TARGET_SCALER_PATH,
    MODEL_METADATA_PATH,
    MODEL_VERSION,
)
from app.utils.io_utils import load_json
from app.utils.logging_utils import get_logger

logger = get_logger("model_registry")


class ModelNotReadyError(RuntimeError):
    """Raised when required trained model artifacts are missing or unloaded."""


class ModelRegistry:
    """Singleton registry that loads saved Keras/Joblib/JSON artifacts once at startup."""

    def __init__(self, artifacts_dir: Optional[Path] = None) -> None:
        self.artifacts_dir = artifacts_dir
        self.lstm_model: Optional[tf.keras.Model] = None
        self.dnn_model: Optional[tf.keras.Model] = None
        self.autoencoder_model: Optional[tf.keras.Model] = None

        self.lstm_feature_scaler: Any = None
        self.lstm_target_scaler: Any = None
        self.dnn_scaler: Any = None
        self.autoencoder_scaler: Any = None
        self.congestion_encoder: Any = None
        self.anomaly_threshold_cfg: Dict[str, Any] = {}
        self.metadata: Dict[str, Any] = {}
        self.load_errors: List[str] = []

    def _p(self, default_path: Path) -> Path:
        if self.artifacts_dir is None:
            return default_path
        return self.artifacts_dir / default_path.name

    def required_paths(self) -> Dict[str, Path]:
        return {
            "lstm_model": self._p(LSTM_MODEL_PATH),
            "lstm_feature_scaler": self._p(LSTM_SCALER_PATH),
            "lstm_target_scaler": self._p(LSTM_TARGET_SCALER_PATH),
            "dnn_model": self._p(DNN_MODEL_PATH),
            "feature_scaler": self._p(FEATURE_SCALER_PATH),
            "congestion_label_encoder": self._p(CONGESTION_ENCODER_PATH),
            "autoencoder_model": self._p(AUTOENCODER_MODEL_PATH),
            "autoencoder_scaler": self._p(AUTOENCODER_SCALER_PATH),
            "anomaly_threshold": self._p(ANOMALY_THRESHOLD_PATH),
        }

    def missing_artifacts(self) -> List[str]:
        return [
            name for name, path in self.required_paths().items() if not path.exists()
        ]

    def load_all(self) -> Dict[str, Any]:
        self.load_errors = []
        paths = self.required_paths()

        meta_path = self._p(MODEL_METADATA_PATH)
        self.metadata = load_json(meta_path) if meta_path.exists() else {}

        # Load LSTM artifacts
        try:
            if (
                paths["lstm_model"].exists()
                and paths["lstm_feature_scaler"].exists()
                and paths["lstm_target_scaler"].exists()
            ):
                self.lstm_model = tf.keras.models.load_model(paths["lstm_model"])
                self.lstm_feature_scaler = joblib.load(paths["lstm_feature_scaler"])
                self.lstm_target_scaler = joblib.load(paths["lstm_target_scaler"])
            else:
                self.lstm_model = None
        except Exception as exc:
            self.lstm_model = None
            self.load_errors.append(f"LSTM load error: {exc}")

        # Load DNN artifacts
        try:
            if (
                paths["dnn_model"].exists()
                and paths["feature_scaler"].exists()
                and paths["congestion_label_encoder"].exists()
            ):
                self.dnn_model = tf.keras.models.load_model(paths["dnn_model"])
                self.dnn_scaler = joblib.load(paths["feature_scaler"])
                self.congestion_encoder = joblib.load(paths["congestion_label_encoder"])
            else:
                self.dnn_model = None
        except Exception as exc:
            self.dnn_model = None
            self.load_errors.append(f"DNN load error: {exc}")

        # Load Autoencoder artifacts
        try:
            if (
                paths["autoencoder_model"].exists()
                and paths["autoencoder_scaler"].exists()
                and paths["anomaly_threshold"].exists()
            ):
                self.autoencoder_model = tf.keras.models.load_model(paths["autoencoder_model"])
                self.autoencoder_scaler = joblib.load(paths["autoencoder_scaler"])
                self.anomaly_threshold_cfg = load_json(paths["anomaly_threshold"])
            else:
                self.autoencoder_model = None
        except Exception as exc:
            self.autoencoder_model = None
            self.load_errors.append(f"Autoencoder load error: {exc}")

        status = self.get_status()
        logger.info("Model registry load complete: all_ready=%s", status["all_ready"])
        return status

    def get_status(self) -> Dict[str, Any]:
        paths = self.required_paths()
        missing = self.missing_artifacts()
        models_meta = self.metadata.get("models", {})
        all_ready = (
            self.lstm_model is not None
            and self.dnn_model is not None
            and self.autoencoder_model is not None
            and len(missing) == 0
        )

        return {
            "all_ready": all_ready,
            "model_version": str(self.metadata.get("model_version", MODEL_VERSION)),
            "dataset_version": self.metadata.get("dataset_version"),
            "missing_artifacts": missing,
            "load_errors": self.load_errors,
            "models": {
                "lstm": {
                    "loaded": self.lstm_model is not None,
                    "artifact_exists": paths["lstm_model"].exists(),
                    "artifact_path": str(paths["lstm_model"]),
                    "details": models_meta.get("lstm", {}),
                },
                "dnn": {
                    "loaded": self.dnn_model is not None,
                    "artifact_exists": paths["dnn_model"].exists(),
                    "artifact_path": str(paths["dnn_model"]),
                    "details": models_meta.get("dnn", {}),
                },
                "autoencoder": {
                    "loaded": self.autoencoder_model is not None,
                    "artifact_exists": paths["autoencoder_model"].exists(),
                    "artifact_path": str(paths["autoencoder_model"]),
                    "details": {
                        **models_meta.get("autoencoder", {}),
                        "threshold": self.anomaly_threshold_cfg.get("threshold"),
                    },
                },
            },
        }
