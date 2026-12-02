from datetime import datetime, timezone
from typing import Dict, List, Optional

from pydantic import BaseModel, Field, field_validator


class TrafficObservation(BaseModel):
    traffic_volume: float = Field(..., ge=0.0, le=5000.0, description="Vehicles per interval")
    average_speed: float = Field(..., ge=0.0, le=200.0, description="Average speed in km/h")
    vehicle_density: float = Field(..., ge=0.0, le=500.0, description="Vehicles per km per lane")
    queue_length: float = Field(..., ge=0.0, le=500.0, description="Queued vehicles at junction")
    timestamp: Optional[str] = Field(
        default=None,
        description="ISO-8601 timestamp; defaults to current UTC time if omitted",
    )
    junction_id: Optional[str] = Field(default="BLR-CORR-01", max_length=64)
    road_id: Optional[str] = Field(default=None, max_length=64)

    @field_validator("timestamp")
    @classmethod
    def validate_timestamp(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        try:
            datetime.fromisoformat(v.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError(f"Invalid ISO-8601 timestamp: {v}") from exc
        return v


class TrafficPredictRequest(BaseModel):
    sequence: List[TrafficObservation] = Field(
        ...,
        min_length=12,
        max_length=120,
        description="Chronological historical telemetry sequence (at least 12 intervals)",
    )
    horizon: int = Field(default=1, ge=1, le=12, description="Prediction horizon in 5-min intervals")
    include_uncertainty: bool = Field(
        default=True,
        description="Estimate epistemic uncertainty via Monte Carlo Dropout",
    )


class TrafficPredictResponse(BaseModel):
    predicted_traffic_volume: float
    prediction_horizon_steps: int
    prediction_horizon_minutes: int
    uncertainty_std: Optional[float] = None
    confidence_interval_95: Optional[List[float]] = None
    model_version: str
    processing_time_ms: float


class CongestionClassifyRequest(TrafficObservation):
    pass


class CongestionClassifyResponse(BaseModel):
    congestion_level: str
    probabilities: Dict[str, float]
    confidence: float
    model_version: str
    processing_time_ms: float


class AnomalyDetectRequest(TrafficObservation):
    sensitivity: float = Field(
        default=1.0,
        ge=0.1,
        le=10.0,
        description="Sensitivity multiplier (>1 increases sensitivity, lowering threshold)",
    )


class AnomalyDetectResponse(BaseModel):
    is_anomaly: bool
    status: str
    reconstruction_error: float
    anomaly_threshold: float
    effective_threshold: float
    anomaly_score: float
    severity: str
    timestamp: str
    features: Dict[str, float]
    model_version: str
    processing_time_ms: float


class CombinedAnalyzeRequest(BaseModel):
    sequence: List[TrafficObservation] = Field(
        ...,
        min_length=12,
        max_length=120,
        description="Chronological historical telemetry sequence; last item represents current state unless current_observation is provided",
    )
    current_observation: Optional[TrafficObservation] = None
    horizon: int = Field(default=1, ge=1, le=12)
    sensitivity: float = Field(default=1.0, ge=0.1, le=10.0)


class CombinedAnalyzeResponse(BaseModel):
    traffic_prediction: TrafficPredictResponse
    congestion_classification: CongestionClassifyResponse
    anomaly_detection: AnomalyDetectResponse
    model_versions: Dict[str, str]
    processing_time_ms: float


class SingleModelStatus(BaseModel):
    loaded: bool
    artifact_exists: bool
    artifact_path: str
    details: Dict[str, object] = Field(default_factory=dict)


class ModelsStatusResponse(BaseModel):
    all_ready: bool
    model_version: str
    dataset_version: Optional[str] = None
    missing_artifacts: List[str]
    models: Dict[str, SingleModelStatus]
    timestamp_utc: str = Field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )
