from datetime import datetime, timedelta, timezone

from app.config import CONGESTION_CLASSES
from app.schemas.traffic import (
    AnomalyDetectRequest,
    CongestionClassifyRequest,
    TrafficObservation,
    TrafficPredictRequest,
)
from app.services.anomaly_service import AnomalyDetectionService
from app.services.classification_service import CongestionClassificationService
from app.services.model_registry import ModelRegistry
from app.services.prediction_service import TrafficPredictionService


def _get_loaded_registry() -> ModelRegistry:
    reg = ModelRegistry()
    status = reg.load_all()
    assert status["all_ready"], f"Models must be trained before running model tests: {status}"
    return reg


def test_lstm_inference_and_uncertainty():
    reg = _get_loaded_registry()
    svc = TrafficPredictionService(reg)
    base = datetime(2026, 11, 15, 9, 0, tzinfo=timezone.utc)
    seq = [
        TrafficObservation(
            traffic_volume=240.0 + i * 2.0,
            average_speed=36.0 - i * 0.3,
            vehicle_density=42.0 + i * 0.5,
            queue_length=12.0 + i * 0.2,
            timestamp=(base + timedelta(minutes=5 * i)).isoformat(),
        )
        for i in range(12)
    ]

    res = svc.predict(TrafficPredictRequest(sequence=seq, horizon=2, include_uncertainty=True))
    assert res.predicted_traffic_volume > 0
    assert res.prediction_horizon_steps == 2
    assert res.prediction_horizon_minutes == 10
    assert res.uncertainty_std is not None and res.uncertainty_std >= 0
    assert res.confidence_interval_95 is not None and len(res.confidence_interval_95) == 2


def test_dnn_congestion_classification():
    reg = _get_loaded_registry()
    svc = CongestionClassificationService(reg)

    low_res = svc.classify(
        CongestionClassifyRequest(
            traffic_volume=95.0,
            average_speed=64.0,
            vehicle_density=12.0,
            queue_length=0.5,
        )
    )
    assert low_res.congestion_level in CONGESTION_CLASSES
    assert abs(sum(low_res.probabilities.values()) - 1.0) < 0.02

    severe_res = svc.classify(
        CongestionClassifyRequest(
            traffic_volume=110.0,
            average_speed=8.0,
            vehicle_density=86.0,
            queue_length=48.0,
        )
    )
    assert severe_res.congestion_level in {"HIGH", "SEVERE"}


def test_autoencoder_anomaly_detection_and_sensitivity():
    reg = _get_loaded_registry()
    svc = AnomalyDetectionService(reg)

    normal_res = svc.detect(
        AnomalyDetectRequest(
            traffic_volume=185.0,
            average_speed=46.0,
            vehicle_density=29.0,
            queue_length=3.5,
            sensitivity=1.0,
        )
    )
    assert normal_res.status == "NORMAL"
    assert not normal_res.is_anomaly

    spike_res = svc.detect(
        AnomalyDetectRequest(
            traffic_volume=520.0,
            average_speed=6.0,
            vehicle_density=115.0,
            queue_length=85.0,
            sensitivity=1.0,
        )
    )
    assert spike_res.status == "ANOMALOUS"
    assert spike_res.is_anomaly
    assert spike_res.reconstruction_error > normal_res.reconstruction_error

    higher_sens = svc.detect(
        AnomalyDetectRequest(
            traffic_volume=185.0,
            average_speed=46.0,
            vehicle_density=29.0,
            queue_length=3.5,
            sensitivity=2.0,
        )
    )
    assert higher_sens.effective_threshold < normal_res.effective_threshold
