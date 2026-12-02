from datetime import datetime, timedelta, timezone
import time

import numpy as np

from app.config import DEFAULT_SEQUENCE_LENGTH, INTERVAL_MINUTES, MODEL_VERSION
from app.models.lstm_model import predict_with_mc_dropout
from app.preprocessing.feature_engineering import build_temporal_vector
from app.schemas.traffic import TrafficPredictRequest, TrafficPredictResponse
from app.services.model_registry import ModelNotReadyError, ModelRegistry


class TrafficPredictionService:
    def __init__(self, registry: ModelRegistry) -> None:
        self.registry = registry

    def predict(self, req: TrafficPredictRequest) -> TrafficPredictResponse:
        if (
            self.registry.lstm_model is None
            or self.registry.lstm_feature_scaler is None
            or self.registry.lstm_target_scaler is None
        ):
            raise ModelNotReadyError(
                "LSTM traffic forecaster artifacts are not loaded. Train models first."
            )

        t0 = time.perf_counter()
        seq_len = int(
            self.registry.metadata.get("preprocessing", {}).get(
                "sequence_length", DEFAULT_SEQUENCE_LENGTH
            )
        )
        if len(req.sequence) < seq_len:
            raise ValueError(
                f"At least {seq_len} historical intervals are required; received {len(req.sequence)}."
            )

        window = req.sequence[-seq_len:]
        base_now = datetime.now(timezone.utc)
        rows = []
        for idx, obs in enumerate(window):
            ts_str = obs.timestamp or (
                base_now - timedelta(minutes=INTERVAL_MINUTES * (len(window) - 1 - idx))
            ).isoformat()
            temporal = build_temporal_vector(ts_str)
            rows.append(
                [
                    obs.traffic_volume,
                    obs.average_speed,
                    obs.vehicle_density,
                    obs.queue_length,
                    *temporal,
                ]
            )

        raw_matrix = np.array(rows, dtype=np.float32)
        scaled_matrix = self.registry.lstm_feature_scaler.transform(raw_matrix)
        X_input = np.expand_dims(scaled_matrix, axis=0)  # (1, seq_len, 9)

        # Iterative multi-step rollout if horizon > 1 (or single-step direct forecast)
        current_seq = X_input.copy()
        last_obs = window[-1]
        last_ts = datetime.fromisoformat(
            (last_obs.timestamp or base_now.isoformat()).replace("Z", "+00:00")
        )

        pred_scaled_val = 0.0
        uncertainty_std = None
        ci_95 = None

        for step in range(req.horizon):
            if req.include_uncertainty and step == req.horizon - 1:
                mean_scaled, std_scaled = predict_with_mc_dropout(
                    self.registry.lstm_model, current_seq, n_samples=20
                )
                pred_scaled_val = float(mean_scaled[0])
                std_float = float(std_scaled[0])
                target_scale = float(self.registry.lstm_target_scaler.scale_[0])
                uncertainty_std = round(std_float * target_scale, 3)
            else:
                pred_scaled_val = float(
                    self.registry.lstm_model.predict(current_seq, verbose=0)[0, 0]
                )

            if step < req.horizon - 1:
                # Shift window and carry forward predicted volume + updated temporal vector
                next_ts = last_ts + timedelta(minutes=INTERVAL_MINUTES * (step + 1))
                pred_vol_unscaled = float(
                    self.registry.lstm_target_scaler.inverse_transform(
                        [[pred_scaled_val]]
                    )[0, 0]
                )
                next_raw = np.array(
                    [
                        [
                            max(0.0, pred_vol_unscaled),
                            last_obs.average_speed,
                            last_obs.vehicle_density,
                            last_obs.queue_length,
                            *build_temporal_vector(next_ts.isoformat()),
                        ]
                    ],
                    dtype=np.float32,
                )
                next_scaled = self.registry.lstm_feature_scaler.transform(next_raw)
                current_seq = np.concatenate(
                    [current_seq[:, 1:, :], np.expand_dims(next_scaled, axis=0)], axis=1
                )

        predicted_volume = float(
            self.registry.lstm_target_scaler.inverse_transform([[pred_scaled_val]])[0, 0]
        )
        predicted_volume = max(0.0, predicted_volume)

        if uncertainty_std is not None:
            ci_low = max(0.0, predicted_volume - 1.96 * uncertainty_std)
            ci_high = predicted_volume + 1.96 * uncertainty_std
            ci_95 = [round(ci_low, 2), round(ci_high, 2)]

        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        version = str(self.registry.metadata.get("model_version", MODEL_VERSION))

        return TrafficPredictResponse(
            predicted_traffic_volume=round(predicted_volume, 2),
            prediction_horizon_steps=req.horizon,
            prediction_horizon_minutes=req.horizon * INTERVAL_MINUTES,
            uncertainty_std=uncertainty_std,
            confidence_interval_95=ci_95,
            model_version=version,
            processing_time_ms=round(elapsed_ms, 3),
        )
