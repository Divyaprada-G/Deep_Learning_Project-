import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
APP_DIR = BASE_DIR / "app"
DATASETS_DIR = BASE_DIR / "datasets"
ARTIFACTS_DIR = APP_DIR / "artifacts"
RESULTS_DIR = BASE_DIR / "results"

RAW_TELEMETRY_CSV = DATASETS_DIR / "raw_traffic_telemetry.csv"
PROCESSED_CORRIDOR_CSV = DATASETS_DIR / "processed_traffic_corridors.csv"
DATASET_STATS_JSON = DATASETS_DIR / "dataset_statistics.json"

# Model Artifact Paths
LSTM_MODEL_PATH = ARTIFACTS_DIR / "lstm_traffic_forecaster.keras"
DNN_MODEL_PATH = ARTIFACTS_DIR / "dnn_congestion_classifier.keras"
AUTOENCODER_MODEL_PATH = ARTIFACTS_DIR / "traffic_autoencoder.keras"

LSTM_SCALER_PATH = ARTIFACTS_DIR / "lstm_feature_scaler.joblib"
LSTM_TARGET_SCALER_PATH = ARTIFACTS_DIR / "lstm_target_scaler.joblib"
FEATURE_SCALER_PATH = ARTIFACTS_DIR / "feature_scaler.joblib"
AUTOENCODER_SCALER_PATH = ARTIFACTS_DIR / "autoencoder_scaler.joblib"
CONGESTION_ENCODER_PATH = ARTIFACTS_DIR / "congestion_label_encoder.joblib"
ANOMALY_THRESHOLD_PATH = ARTIFACTS_DIR / "anomaly_threshold.json"
MODEL_METADATA_PATH = ARTIFACTS_DIR / "model_metadata.json"

# Reproducibility & Training Defaults
RANDOM_SEED = int(os.getenv("DL_RANDOM_SEED", "42"))
DEFAULT_EPOCHS = int(os.getenv("DL_EPOCHS", "40"))
DEFAULT_BATCH_SIZE = int(os.getenv("DL_BATCH_SIZE", "32"))
DEFAULT_SEQUENCE_LENGTH = int(os.getenv("DL_SEQUENCE_LENGTH", "12"))
DEFAULT_PREDICTION_HORIZON = int(os.getenv("DL_PREDICTION_HORIZON", "1"))
INTERVAL_MINUTES = 5

L2_REGULARIZATION = float(os.getenv("DL_L2_REG", "0.0001"))
DROPOUT_RATE = float(os.getenv("DL_DROPOUT_RATE", "0.2"))
EARLY_STOPPING_PATIENCE = int(os.getenv("DL_EARLY_STOPPING_PATIENCE", "6"))
ANOMALY_THRESHOLD_PERCENTILE = float(os.getenv("DL_ANOMALY_PERCENTILE", "95.0"))

DATASET_VERSION = "1.0.0-sim-corridors"
MODEL_VERSION = "1.0.0"

# Canonical Feature Orders
CORE_TRAFFIC_FEATURES = [
    "traffic_volume",
    "average_speed",
    "vehicle_density",
    "queue_length",
]

TEMPORAL_FEATURES = [
    "hour_sin",
    "hour_cos",
    "dow_sin",
    "dow_cos",
    "is_rush_hour",
]

LSTM_FEATURES = CORE_TRAFFIC_FEATURES + TEMPORAL_FEATURES
DNN_FEATURES = CORE_TRAFFIC_FEATURES
AUTOENCODER_FEATURES = CORE_TRAFFIC_FEATURES

CONGESTION_CLASSES = ["LOW", "MODERATE", "HIGH", "SEVERE"]

# Transparent Traffic-Engineering-Inspired Threshold Rules (no target leakage)
# Based on Highway Capacity Manual / Greenshields congestion regimes for urban corridors:
# - vehicle_density (veh/km/lane) and average_speed (km/h) and queue_length (vehicles)
CONGESTION_THRESHOLDS = {
    "LOW": {"max_density": 22.0, "min_speed": 48.0},
    "MODERATE": {"max_density": 42.0, "min_speed": 30.0},
    "HIGH": {"max_density": 65.0, "min_speed": 16.0},
    "SEVERE": {"min_density": 65.0, "max_speed": 16.0},
}
