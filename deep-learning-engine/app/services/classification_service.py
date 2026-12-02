import time

import numpy as np

from app.config import MODEL_VERSION
from app.schemas.traffic import CongestionClassifyRequest, CongestionClassifyResponse
from app.services.model_registry import ModelNotReadyError, ModelRegistry


class CongestionClassificationService:
    def __init__(self, registry: ModelRegistry) -> None:
        self.registry = registry

    def classify(self, req: CongestionClassifyRequest) -> CongestionClassifyResponse:
        if (
            self.registry.dnn_model is None
            or self.registry.dnn_scaler is None
            or self.registry.congestion_encoder is None
        ):
            raise ModelNotReadyError(
                "DNN congestion classifier artifacts are not loaded. Train models first."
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
        scaled = self.registry.dnn_scaler.transform(raw)
        probs = self.registry.dnn_model.predict(scaled, verbose=0)[0]

        classes = [str(c) for c in self.registry.congestion_encoder.classes_]
        prob_map = {cls: round(float(p), 4) for cls, p in zip(classes, probs)}
        best_idx = int(np.argmax(probs))
        best_class = classes[best_idx]
        confidence = round(float(probs[best_idx]), 4)

        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        version = str(self.registry.metadata.get("model_version", MODEL_VERSION))

        return CongestionClassifyResponse(
            congestion_level=best_class,
            probabilities=prob_map,
            confidence=confidence,
            model_version=version,
            processing_time_ms=round(elapsed_ms, 3),
        )
