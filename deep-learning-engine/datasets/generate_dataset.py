"""Reproducible Traffic Telemetry & Corridor Dataset Generator.

NOTE ON DATA PROVENANCE:
This module generates synthetic/simulated traffic telemetry aligned with the
existing repository's regional schema (Bengaluru/Karnataka, Delhi, Mumbai).
It is NOT externally collected real-world sensor data.
"""

import argparse
from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys

import numpy as np
import pandas as pd

# Allow running directly as a script
ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.config import (
    DATASETS_DIR,
    PROCESSED_CORRIDOR_CSV,
    RANDOM_SEED,
    RAW_TELEMETRY_CSV,
)
from app.utils.io_utils import ensure_dir, set_reproducible_seeds
from app.utils.logging_utils import get_logger

logger = get_logger("dataset_generator")

CORRIDORS = [
    {
        "junction_id": "BLR-CORR-01",
        "city": "Bengaluru",
        "state": "Karnataka",
        "region": "SOUTH",
        "prefix": "KA",
        "lat": 12.9716,
        "lon": 77.5946,
        "base_demand": 1.15,
    },
    {
        "junction_id": "DEL-CORR-01",
        "city": "Delhi",
        "state": "Delhi",
        "region": "NORTH",
        "prefix": "DL",
        "lat": 28.7041,
        "lon": 77.1025,
        "base_demand": 1.0,
    },
    {
        "junction_id": "MUM-CORR-01",
        "city": "Mumbai",
        "state": "Maharashtra",
        "region": "WEST",
        "prefix": "MH",
        "lat": 19.0760,
        "lon": 72.8777,
        "base_demand": 1.08,
    },
]


def label_congestion_regime(
    density: float, speed: float, queue: float
) -> str:
    """Transparent traffic-engineering-inspired regime labeling.

    Uses instantaneous macroscopic flow indicators (density, speed, queue)
    without any future target leakage.
    """
    score = 0.0
    score += min(density / 80.0, 1.2) * 0.50
    score += max(0.0, (70.0 - speed) / 65.0) * 0.35
    score += min(queue / 45.0, 1.2) * 0.15

    if score < 0.28 and speed >= 45.0 and density <= 24.0:
        return "LOW"
    if score < 0.52:
        return "MODERATE"
    if score < 0.76:
        return "HIGH"
    return "SEVERE"


def generate_raw_vehicle_telemetry(
    rng: np.random.Generator, n_rows: int = 6000
) -> pd.DataFrame:
    """Generate raw vehicle-level events matching the repository TrafficEvent schema."""
    start_time = datetime(2026, 11, 1, 6, 0, 0, tzinfo=timezone.utc)
    rows = []

    for i in range(n_rows):
        # Skew 60% Bengaluru, 20% Delhi, 20% Mumbai (matches TrafficSimulator.java)
        p = rng.random()
        corr = CORRIDORS[0] if p < 0.6 else (CORRIDORS[1] if p < 0.8 else CORRIDORS[2])
        ts = start_time + timedelta(seconds=int(i * 15))
        hour = ts.hour + ts.minute / 60.0

        # Diurnal speed modulation
        rush_factor = np.exp(-((hour - 9.0) ** 2) / 4.5) + np.exp(-((hour - 18.5) ** 2) / 5.0)
        mean_speed = max(12.0, 62.0 - 28.0 * rush_factor)
        speed = float(np.clip(rng.normal(mean_speed, 12.0), 4.0, 98.0))
        congestion_score = int(
            np.clip(
                (70 + rng.integers(0, 30))
                if speed < 20
                else ((30 + rng.integers(0, 40)) if speed < 50 else rng.integers(0, 30)),
                0,
                100,
            )
        )

        rows.append(
            {
                "vehicle_id": f"{corr['prefix']}-0{rng.integers(1, 10)}-{rng.integers(1000, 10000)}",
                "timestamp": ts.isoformat(),
                "junction_id": corr["junction_id"],
                "city": corr["city"],
                "state": corr["state"],
                "region": corr["region"],
                "latitude": round(corr["lat"] + float(rng.uniform(-0.05, 0.05)), 6),
                "longitude": round(corr["lon"] + float(rng.uniform(-0.05, 0.05)), 6),
                "speed": round(speed, 2),
                "congestion_score": congestion_score,
            }
        )

    return pd.DataFrame(rows)


def generate_corridor_timeseries(
    rng: np.random.Generator,
    intervals_per_corridor: int = 2400,
    inject_quality_issues: bool = True,
) -> pd.DataFrame:
    """Generate chronological 5-minute corridor telemetry with normal regimes and anomalies.

    First 70% (chronological training partition) is predominantly normal traffic with
    diverse LOW/MODERATE/HIGH/SEVERE congestion regimes (plus <1% minor anomalies),
    while the final 30% (validation + test) includes labeled incident anomalies for
    unbiased Autoencoder evaluation.
    """
    start_time = datetime(2026, 11, 1, 0, 0, 0, tzinfo=timezone.utc)
    records = []

    for corr in CORRIDORS:
        demand = corr["base_demand"]
        prev_latent = 0.25

        for step in range(intervals_per_corridor):
            ts = start_time + timedelta(minutes=5 * step)
            hour = ts.hour + ts.minute / 60.0
            dow = ts.weekday()
            is_weekend = 1.0 if dow >= 5 else 0.0

            # Morning (8-11) & Evening (17-21) rush peaks + night trough
            morning_peak = np.exp(-((hour - 9.2) ** 2) / 3.8)
            evening_peak = np.exp(-((hour - 18.5) ** 2) / 4.8)
            midday_hum = 0.42 * np.exp(-((hour - 13.5) ** 2) / 10.0)
            night_base = 0.14
            weekend_scale = 0.72 if is_weekend else 1.0

            target_intensity = (
                night_base + (0.72 * morning_peak + 0.85 * evening_peak + midday_hum) * weekend_scale
            ) * demand

            # Smooth autoregressive temporal dynamics for realistic LSTM forecasting
            ar_noise = float(rng.normal(0.0, 0.045))
            latent = float(np.clip(0.82 * prev_latent + 0.18 * target_intensity + ar_noise, 0.06, 1.35))
            prev_latent = latent

            # Macroscopic traffic variables (Greenshields-inspired)
            density = float(np.clip(8.0 + 68.0 * latent + rng.normal(0.0, 2.2), 3.0, 95.0))
            free_flow_speed = 68.0
            jam_density = 100.0
            speed = float(
                np.clip(
                    free_flow_speed * (1.0 - (density / jam_density) ** 1.15) + rng.normal(0.0, 2.5),
                    6.0,
                    82.0,
                )
            )
            # Flow q = k * v scaled to 5-min multi-lane corridor count
            volume = float(np.clip((density * speed * 0.14) + rng.normal(0.0, 6.0), 12.0, 420.0))
            queue_length = float(
                np.clip(
                    max(0.0, (density - 24.0) * 0.65) + rng.normal(0.0, 1.8),
                    0.0,
                    65.0,
                )
            )

            anomaly_label = 0
            progress = step / intervals_per_corridor

            # Inject diverse labeled anomalies mostly in test split (>=0.85) and rare in val (0.70-0.85)
            inject_prob = 0.14 if progress >= 0.85 else (0.04 if progress >= 0.70 else 0.0)
            if rng.random() < inject_prob:
                anomaly_label = 1
                anomaly_type = int(rng.integers(0, 5))
                if anomaly_type == 0:
                    # Sudden traffic-volume spike
                    volume = float(volume * rng.uniform(2.1, 2.8) + 120.0)
                    density = float(np.clip(density + rng.uniform(25.0, 40.0), 40.0, 115.0))
                elif anomaly_type == 1:
                    # Unexpected speed drop (incident / blockage)
                    speed = float(rng.uniform(2.0, 8.5))
                    queue_length = float(queue_length + rng.uniform(22.0, 45.0))
                elif anomaly_type == 2:
                    # Abnormal vehicle-density surge
                    density = float(rng.uniform(85.0, 120.0))
                    speed = float(rng.uniform(4.0, 12.0))
                elif anomaly_type == 3:
                    # Unusual queue-length growth (spillover)
                    queue_length = float(rng.uniform(55.0, 95.0))
                    speed = float(min(speed, rng.uniform(5.0, 14.0)))
                else:
                    # Irregular multi-feature sensor/flow combination (e.g., extreme volume + ultra-low density)
                    volume = float(rng.uniform(360.0, 520.0))
                    density = float(rng.uniform(3.0, 9.0))
                    speed = float(rng.uniform(75.0, 98.0))
                    queue_length = float(rng.uniform(38.0, 65.0))

            congestion = label_congestion_regime(density, speed, queue_length)
            vehicle_id = f"{corr['prefix']}-0{rng.integers(1, 10)}-{rng.integers(1000, 10000)}"

            records.append(
                {
                    "vehicle_id": vehicle_id,
                    "timestamp": ts.isoformat(),
                    "junction_id": corr["junction_id"],
                    "traffic_volume": round(volume, 2),
                    "average_speed": round(speed, 2),
                    "vehicle_density": round(density, 2),
                    "queue_length": round(queue_length, 2),
                    "congestion_level": congestion,
                    "anomaly_label": anomaly_label,
                }
            )

    df = pd.DataFrame(records)

    if inject_quality_issues:
        # Inject ~1.5% missing values across numeric telemetry columns
        numeric_cols = ["traffic_volume", "average_speed", "vehicle_density", "queue_length"]
        n_total = len(df)
        for col in numeric_cols:
            missing_idx = rng.choice(n_total, size=max(1, int(0.015 * n_total)), replace=False)
            df.loc[missing_idx, col] = np.nan

        # Inject ~1% duplicate rows
        dup_idx = rng.choice(n_total, size=max(1, int(0.01 * n_total)), replace=False)
        dups = df.iloc[dup_idx].copy()
        df = pd.concat([df, dups], ignore_index=True)

    return df


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate reproducible traffic datasets.")
    parser.add_argument("--intervals", type=int, default=2400, help="Intervals per corridor")
    parser.add_argument("--raw-rows", type=int, default=6000, help="Raw telemetry rows")
    parser.add_argument("--seed", type=int, default=RANDOM_SEED, help="Random seed")
    args = parser.parse_args()

    set_reproducible_seeds(args.seed)
    ensure_dir(DATASETS_DIR)
    rng = np.random.default_rng(args.seed)

    raw_df = generate_raw_vehicle_telemetry(rng, n_rows=args.raw_rows)
    raw_df.to_csv(RAW_TELEMETRY_CSV, index=False)
    logger.info("Saved raw vehicle telemetry dataset (%d rows) to %s", len(raw_df), RAW_TELEMETRY_CSV)

    corridor_df = generate_corridor_timeseries(rng, intervals_per_corridor=args.intervals)
    corridor_df.to_csv(PROCESSED_CORRIDOR_CSV, index=False)
    logger.info(
        "Saved corridor time-series dataset (%d rows) to %s",
        len(corridor_df),
        PROCESSED_CORRIDOR_CSV,
    )


if __name__ == "__main__":
    main()
