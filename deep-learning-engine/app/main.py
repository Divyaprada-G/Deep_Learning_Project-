from contextlib import asynccontextmanager
from datetime import datetime, timezone
import time
from typing import Dict

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import DATASET_STATS_JSON, RESULTS_DIR
from app.schemas.traffic import (
    AnomalyDetectRequest,
    AnomalyDetectResponse,
    CombinedAnalyzeRequest,
    CombinedAnalyzeResponse,
    CongestionClassifyRequest,
    CongestionClassifyResponse,
    ModelsStatusResponse,
    TrafficPredictRequest,
    TrafficPredictResponse,
)
from app.services.anomaly_service import AnomalyDetectionService
from app.services.classification_service import CongestionClassificationService
from app.services.model_registry import ModelNotReadyError, ModelRegistry
from app.services.prediction_service import TrafficPredictionService
from app.utils.io_utils import load_json
from app.utils.logging_utils import get_logger

logger = get_logger("dl_api")


def create_app(registry: ModelRegistry | None = None) -> FastAPI:
    reg = registry or ModelRegistry()
    prediction_svc = TrafficPredictionService(reg)
    classification_svc = CongestionClassificationService(reg)
    anomaly_svc = AnomalyDetectionService(reg)

    runtime_stats: Dict[str, float | int] = {
        "total_requests": 0,
        "prediction_requests": 0,
        "classification_requests": 0,
        "anomaly_requests": 0,
        "analyze_requests": 0,
        "total_inference_ms": 0.0,
    }

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        reg.load_all()
        yield

    app = FastAPI(
        title="Adaptive Real-Time Traffic Deep Learning Engine",
        description="Keyless local LSTM Traffic Flow Prediction, DNN Congestion Classification, and Autoencoder Anomaly Detection API",
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.exception_handler(ModelNotReadyError)
    async def model_not_ready_handler(_req: Request, exc: ModelNotReadyError):
        return JSONResponse(
            status_code=503,
            content={
                "detail": str(exc),
                "how_to_train": "Run `python app/training/run_all.py` inside deep-learning-engine to generate trained .keras model artifacts.",
            },
        )

    @app.exception_handler(ValueError)
    async def value_error_handler(_req: Request, exc: ValueError):
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    @app.get("/health")
    def health():
        status = reg.get_status()
        return {
            "status": "ok" if status["all_ready"] else "degraded",
            "models_ready": status["all_ready"],
            "missing_artifacts": status["missing_artifacts"],
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }

    @app.get("/api/v1/models/status", response_model=ModelsStatusResponse)
    def models_status():
        return reg.get_status()

    @app.post("/api/v1/models/reload", response_model=ModelsStatusResponse)
    def reload_models():
        status = reg.load_all()
        if not status["all_ready"]:
            raise HTTPException(
                status_code=503,
                detail={
                    "message": "One or more model artifacts are missing or failed to load",
                    "missing_artifacts": status["missing_artifacts"],
                    "load_errors": status["load_errors"],
                },
            )
        return status

    @app.post("/api/v1/predict/traffic", response_model=TrafficPredictResponse)
    def predict_traffic(req: TrafficPredictRequest):
        res = prediction_svc.predict(req)
        runtime_stats["total_requests"] += 1
        runtime_stats["prediction_requests"] += 1
        runtime_stats["total_inference_ms"] += res.processing_time_ms
        return res

    @app.post("/api/v1/classify/congestion", response_model=CongestionClassifyResponse)
    def classify_congestion(req: CongestionClassifyRequest):
        res = classification_svc.classify(req)
        runtime_stats["total_requests"] += 1
        runtime_stats["classification_requests"] += 1
        runtime_stats["total_inference_ms"] += res.processing_time_ms
        return res

    @app.post("/api/v1/detect/anomaly", response_model=AnomalyDetectResponse)
    def detect_anomaly(req: AnomalyDetectRequest):
        res = anomaly_svc.detect(req)
        runtime_stats["total_requests"] += 1
        runtime_stats["anomaly_requests"] += 1
        runtime_stats["total_inference_ms"] += res.processing_time_ms
        return res

    @app.post("/api/v1/analyze", response_model=CombinedAnalyzeResponse)
    def analyze(req: CombinedAnalyzeRequest):
        t0 = time.perf_counter()
        obs = req.current_observation or req.sequence[-1]

        pred_res = prediction_svc.predict(
            TrafficPredictRequest(sequence=req.sequence, horizon=req.horizon)
        )
        cls_res = classification_svc.classify(
            CongestionClassifyRequest(**obs.model_dump())
        )
        anom_res = anomaly_svc.detect(
            AnomalyDetectRequest(**obs.model_dump(), sensitivity=req.sensitivity)
        )

        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        runtime_stats["total_requests"] += 1
        runtime_stats["analyze_requests"] += 1
        runtime_stats["total_inference_ms"] += elapsed_ms

        return CombinedAnalyzeResponse(
            traffic_prediction=pred_res,
            congestion_classification=cls_res,
            anomaly_detection=anom_res,
            model_versions={
                "lstm_traffic_forecaster": pred_res.model_version,
                "dnn_congestion_classifier": cls_res.model_version,
                "traffic_autoencoder": anom_res.model_version,
            },
            processing_time_ms=round(elapsed_ms, 3),
        )

    @app.get("/api/v1/metrics")
    def get_metrics():
        avg_ms = (
            runtime_stats["total_inference_ms"] / runtime_stats["total_requests"]
            if runtime_stats["total_requests"] > 0
            else 0.0
        )

        def maybe_load(path):
            return load_json(path) if path.exists() else None

        return {
            "runtime_inference_stats": {
                **runtime_stats,
                "average_inference_ms": round(avg_ms, 3),
            },
            "evaluation_metrics": {
                "lstm": maybe_load(RESULTS_DIR / "lstm_metrics.json"),
                "dnn": maybe_load(RESULTS_DIR / "dnn_metrics.json"),
                "autoencoder": maybe_load(RESULTS_DIR / "autoencoder_metrics.json"),
            },
            "dataset_statistics": maybe_load(DATASET_STATS_JSON),
        }

    return app


app = create_app()
