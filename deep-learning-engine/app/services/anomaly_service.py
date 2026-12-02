from datetime import datetime, timezone
import time

import numpy as np

from app.config import MODEL_VERSION
from app.evaluation.evaluate_autoencoder import classify_severity
from app.models.autoencoder_model import compute_reconstruction_errors
from app.schemas.traffic import AnomalyDetectRequest, AnomalyDetectResponse
from app.services.model_registry import ModelNotReadyError, ModelRegistry


class AnomalyDetectionService:
    def __init__(self, registry: ModelRegistry) -> None:
        self.registry = registry

    def detect(self, req: AnomalyDetectRequest) -> AnomalyDetectResponse:
        if (
            self.registry.autoencoder_model is None
            or self.registry.autoencoder_scaler is None
            or "threshold" not in self.registry.anomaly_threshold_cfg
        ):
            raise ModelNotReadyError(
                "Autoencoder anomaly detector artifacts are not loaded. Train models first."
            )

        t0 = time.perf_counter()
        raw = np.array(
            [
                [
                    req.traffic_volume,
                    req.average_speed,
                    req.vehicle_density,
                    req.queue_length,
                ]
            ],
            dtype=np.float32,
        )
        scaled = self.registry.autoencoder_scaler.transform(raw)
        error = float(compute_reconstruction_errors(self.registry.autoencoder_model, scaled)[0])

        base_threshold = float(self.registry.anomaly_threshold_cfg["threshold"])
        effective_threshold = base_threshold / max(req.sensitivity, 0.1)
        is_anomaly = bool(error > effective_threshold)
        anomaly_score = error / max(effective_threshold, 1e-8)
        severity = classify_severity(error, effective_threshold)

        ts = req.timestamp or datetime.now(timezone.utc).isoformat()
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        version = str(self.registry.metadata.get("model_version", MODEL_VERSION))

        return AnomalyDetectResponse(
            is_anomaly=is_anomaly,
            status="ANOMALOUS" if is_anomaly else "NORMAL",
            reconstruction_error=round(error, 6),
            anomaly_threshold=round(base_threshold, 6),
            effective_threshold=round(effective_threshold, 6),
            anomaly_score=round(anomaly_score, 4),
            severity=severity,
            timestamp=ts,
            features={
                "traffic_volume": req.traffic_volume,
                "average_speed": req.average_speed,
                "vehicle_density": req.vehicle_density,
                "queue_length": req.queue_length,
            },
            model_version=version,
            processing_time_ms=round(elapsed_ms, 3),
        )
