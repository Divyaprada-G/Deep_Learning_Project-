-- Adaptive Real-Time Traffic System — Phase 2 PostgreSQL Schema
-- Stores Deep Learning predictions, congestion classifications, anomaly alerts,
-- model metadata, evaluation history, and adaptive traffic recommendations.

CREATE TABLE IF NOT EXISTS model_metadata (
    id SERIAL PRIMARY KEY,
    model_name VARCHAR(64) NOT NULL,
    model_version VARCHAR(32) NOT NULL,
    dataset_version VARCHAR(64),
    trained_at_utc TIMESTAMPTZ NOT NULL,
    feature_order JSONB NOT NULL,
    preprocessing_config JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (model_name, model_version)
);

CREATE TABLE IF NOT EXISTS model_evaluation_history (
    id SERIAL PRIMARY KEY,
    model_name VARCHAR(64) NOT NULL,
    model_version VARCHAR(32) NOT NULL,
    metrics JSONB NOT NULL,
    evaluated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS traffic_predictions (
    id BIGSERIAL PRIMARY KEY,
    event_id VARCHAR(64) NOT NULL UNIQUE,
    road_id VARCHAR(32) NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    current_volume DOUBLE PRECISION NOT NULL,
    predicted_volume DOUBLE PRECISION NOT NULL,
    prediction_horizon_steps INTEGER NOT NULL,
    prediction_horizon_minutes INTEGER NOT NULL,
    uncertainty_std DOUBLE PRECISION,
    confidence_low DOUBLE PRECISION,
    confidence_high DOUBLE PRECISION,
    model_version VARCHAR(32) NOT NULL,
    is_fallback BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_predictions_road_time
    ON traffic_predictions (road_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS congestion_classifications (
    id BIGSERIAL PRIMARY KEY,
    event_id VARCHAR(64) NOT NULL UNIQUE,
    road_id VARCHAR(32) NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    traffic_volume DOUBLE PRECISION NOT NULL,
    average_speed DOUBLE PRECISION NOT NULL,
    vehicle_density DOUBLE PRECISION NOT NULL,
    queue_length DOUBLE PRECISION NOT NULL,
    congestion_level VARCHAR(16) NOT NULL CHECK (congestion_level IN ('LOW', 'MODERATE', 'HIGH', 'SEVERE')),
    confidence DOUBLE PRECISION NOT NULL,
    class_probabilities JSONB NOT NULL,
    model_version VARCHAR(32) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_congestion_road_time
    ON congestion_classifications (road_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS traffic_anomalies (
    id BIGSERIAL PRIMARY KEY,
    event_id VARCHAR(64) NOT NULL UNIQUE,
    road_id VARCHAR(32) NOT NULL,
    observed_at TIMESTAMPTZ NOT NULL,
    reconstruction_error DOUBLE PRECISION NOT NULL,
    anomaly_threshold DOUBLE PRECISION NOT NULL,
    anomaly_score DOUBLE PRECISION NOT NULL,
    severity VARCHAR(16) NOT NULL CHECK (severity IN ('NORMAL', 'LOW', 'MEDIUM', 'HIGH')),
    traffic_volume DOUBLE PRECISION NOT NULL,
    average_speed DOUBLE PRECISION NOT NULL,
    vehicle_density DOUBLE PRECISION NOT NULL,
    queue_length DOUBLE PRECISION NOT NULL,
    model_version VARCHAR(32) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_anomalies_road_time
    ON traffic_anomalies (road_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS adaptive_recommendations (
    id BIGSERIAL PRIMARY KEY,
    recommendation_id VARCHAR(64) NOT NULL UNIQUE,
    road_id VARCHAR(32) NOT NULL,
    severity VARCHAR(16) NOT NULL,
    rule_triggered VARCHAR(64) NOT NULL,
    message TEXT NOT NULL,
    advisory_only BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
