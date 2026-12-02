from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import create_app
from app.services.model_registry import ModelRegistry


def _valid_sequence(length: int = 12):
    base = datetime(2026, 11, 15, 18, 0, tzinfo=timezone.utc)
    return [
        {
            "traffic_volume": 250.0 + i,
            "average_speed": 31.0,
            "vehicle_density": 48.0,
            "queue_length": 15.0,
            "timestamp": (base + timedelta(minutes=5 * i)).isoformat(),
            "junction_id": "BLR-CORR-01",
        }
        for i in range(length)
    ]


def test_api_health_status_and_reload():
    with TestClient(create_app()) as client:
        h = client.get("/health")
        assert h.status_code == 200
        assert h.json()["models_ready"] is True

        status = client.get("/api/v1/models/status")
        assert status.status_code == 200
        assert status.json()["all_ready"] is True

        reloaded = client.post("/api/v1/models/reload")
        assert reloaded.status_code == 200
        assert reloaded.json()["all_ready"] is True


def test_api_inference_and_combined_analyze():
    with TestClient(create_app()) as client:
        seq = _valid_sequence(12)

        pred = client.post("/api/v1/predict/traffic", json={"sequence": seq, "horizon": 1})
        assert pred.status_code == 200
        assert "predicted_traffic_volume" in pred.json()

        cls_res = client.post(
            "/api/v1/classify/congestion",
            json={
                "traffic_volume": 260.0,
                "average_speed": 22.0,
                "vehicle_density": 58.0,
                "queue_length": 24.0,
            },
        )
        assert cls_res.status_code == 200
        assert cls_res.json()["congestion_level"] in {"LOW", "MODERATE", "HIGH", "SEVERE"}

        anom = client.post(
            "/api/v1/detect/anomaly",
            json={
                "traffic_volume": 490.0,
                "average_speed": 5.0,
                "vehicle_density": 110.0,
                "queue_length": 80.0,
                "sensitivity": 1.0,
            },
        )
        assert anom.status_code == 200
        assert anom.json()["is_anomaly"] is True

        combined = client.post(
            "/api/v1/analyze",
            json={"sequence": seq, "horizon": 1, "sensitivity": 1.0},
        )
        assert combined.status_code == 200
        body = combined.json()
        assert "traffic_prediction" in body
        assert "congestion_classification" in body
        assert "anomaly_detection" in body
        assert "model_versions" in body
        assert "processing_time_ms" in body

        metrics = client.get("/api/v1/metrics")
        assert metrics.status_code == 200
        assert metrics.json()["runtime_inference_stats"]["total_requests"] >= 4


def test_api_request_validation_and_invalid_inputs():
    with TestClient(create_app()) as client:
        # Sequence too short (<12)
        short_resp = client.post("/api/v1/predict/traffic", json={"sequence": _valid_sequence(5)})
        assert short_resp.status_code == 422

        # Negative speed
        neg_resp = client.post(
            "/api/v1/classify/congestion",
            json={
                "traffic_volume": 100.0,
                "average_speed": -5.0,
                "vehicle_density": 20.0,
                "queue_length": 2.0,
            },
        )
        assert neg_resp.status_code == 422

        # Invalid timestamp
        ts_resp = client.post(
            "/api/v1/detect/anomaly",
            json={
                "traffic_volume": 100.0,
                "average_speed": 50.0,
                "vehicle_density": 20.0,
                "queue_length": 2.0,
                "timestamp": "not-a-timestamp",
            },
        )
        assert ts_resp.status_code == 422


def test_missing_model_artifacts_graceful_503(tmp_path):
    missing_reg = ModelRegistry(artifacts_dir=tmp_path)
    with TestClient(create_app(registry=missing_reg)) as client:
        h = client.get("/health")
        assert h.status_code == 200
        assert h.json()["status"] == "degraded"
        assert h.json()["models_ready"] is False
        assert len(h.json()["missing_artifacts"]) > 0

        cls_resp = client.post(
            "/api/v1/classify/congestion",
            json={
                "traffic_volume": 150.0,
                "average_speed": 40.0,
                "vehicle_density": 30.0,
                "queue_length": 5.0,
            },
        )
        assert cls_resp.status_code == 503

        reload_resp = client.post("/api/v1/models/reload")
        assert reload_resp.status_code == 503
