import React, { useEffect, useMemo, useState } from 'react';
import type {
  CorridorObservation,
  ModelPerformanceData,
  PredictionRecord,
} from '../types/traffic';

interface LstmForecastPanelProps {
  corridors: Record<string, CorridorObservation[]>;
  predictions: PredictionRecord[];
  performance: ModelPerformanceData | null;
  stale: boolean;
}

const CITY_JUNCTIONS = [
  { city: 'Bengaluru', junctionId: 'BLR-CORR-01' },
  { city: 'Delhi', junctionId: 'DEL-CORR-01' },
  { city: 'Mumbai', junctionId: 'MUM-CORR-01' },
] as const;

const HORIZON_OPTIONS = [
  { steps: 1, label: '5 min' },
  { steps: 2, label: '10 min' },
  { steps: 3, label: '15 min' },
] as const;

const RANGE_OPTIONS = [
  { count: 12, label: '1 hour (12)' },
  { count: 24, label: '2 hours (24)' },
  { count: 36, label: '3 hours (36)' },
] as const;

export const LstmForecastPanel: React.FC<LstmForecastPanelProps> = ({
  corridors,
  predictions,
  performance,
  stale,
}) => {
  const [selectedCity, setSelectedCity] = useState<string>('All');
  const [selectedJunction, setSelectedJunction] = useState<string>('BLR-CORR-01');
  const [timeRangeCount, setTimeRangeCount] = useState<number>(24);
  const [horizonSteps, setHorizonSteps] = useState<1 | 2 | 3>(1);
  const [horizonForecast, setHorizonForecast] = useState<PredictionRecord | null>(null);
  const [loadingForecast, setLoadingForecast] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const availableJunctions = useMemo(() => {
    if (selectedCity === 'All') return CITY_JUNCTIONS;
    return CITY_JUNCTIONS.filter((j) => j.city === selectedCity);
  }, [selectedCity]);

  useEffect(() => {
    if (!availableJunctions.some((j) => j.junctionId === selectedJunction)) {
      setSelectedJunction(availableJunctions[0].junctionId);
    }
  }, [availableJunctions, selectedJunction]);

  const historyPoints = useMemo(() => {
    const raw = corridors[selectedJunction] || [];
    return raw.slice(-timeRangeCount);
  }, [corridors, selectedJunction, timeRangeCount]);

  const junctionPredictions = useMemo(
    () => predictions.filter((p) => p.junctionId === selectedJunction).slice(0, 15),
    [predictions, selectedJunction]
  );

  // Query live LSTM endpoint whenever junction or selected prediction horizon changes
  useEffect(() => {
    let cancelled = false;
    const runForecast = async () => {
      if (horizonSteps === 1) {
        setHorizonForecast(null);
        return;
      }
      setLoadingForecast(true);
      try {
        const res = await fetch('/api/ai/predict', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ junctionId: selectedJunction, horizon: horizonSteps }),
        });
        if (res.ok && !cancelled) {
          setHorizonForecast(await res.json());
        }
      } catch {
        // Keep last valid prediction on transient network error
      } finally {
        if (!cancelled) setLoadingForecast(false);
      }
    };
    void runForecast();
    return () => {
      cancelled = true;
    };
  }, [selectedJunction, horizonSteps, historyPoints.length]);

  const activePred =
    horizonSteps > 1 && horizonForecast ? horizonForecast : junctionPredictions[0] ?? null;

  const lstmEval = performance?.evaluation_metrics?.lstm;

  const chart = useMemo(() => {
    const w = 920;
    const h = 320;
    const padL = 56;
    const padR = 36;
    const padT = 28;
    const padB = 42;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const histVals = historyPoints.map((d) => d.traffic_volume);
    const predVals = activePred
      ? [activePred.predictedVolume, ...(activePred.confidenceInterval95 || [])]
      : [];
    const allVals = [...histVals, ...predVals];
    const minVal = allVals.length ? Math.max(0, Math.min(...allVals) * 0.84) : 0;
    const maxVal = allVals.length ? Math.max(...allVals) * 1.12 : 300;
    const span = Math.max(10, maxVal - minVal);

    const futureSlots = activePred ? Math.max(1, horizonSteps) : 0;
    const totalPoints = historyPoints.length + futureSlots;
    const xAt = (idx: number) => padL + (idx / Math.max(1, totalPoints - 1)) * plotW;
    const yAt = (val: number) => padT + plotH - ((val - minVal) / span) * plotH;

    const histPath = historyPoints
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(pt.traffic_volume).toFixed(1)}`)
      .join(' ');

    const lastHistIdx = Math.max(0, historyPoints.length - 1);
    const lastHistPt = historyPoints[lastHistIdx];
    const boundaryX = xAt(lastHistIdx);
    const forecastX = xAt(historyPoints.length + futureSlots - 1);
    const forecastY = activePred ? yAt(activePred.predictedVolume) : 0;

    const forecastPath =
      lastHistPt && activePred
        ? `M ${boundaryX.toFixed(1)} ${yAt(lastHistPt.traffic_volume).toFixed(1)} L ${forecastX.toFixed(1)} ${forecastY.toFixed(1)}`
        : '';

    let ciPolygon = '';
    if (lastHistPt && activePred?.confidenceInterval95) {
      const yLast = yAt(lastHistPt.traffic_volume).toFixed(1);
      const yLow = yAt(activePred.confidenceInterval95[0]).toFixed(1);
      const yHigh = yAt(activePred.confidenceInterval95[1]).toFixed(1);
      ciPolygon = `${boundaryX.toFixed(1)},${yLast} ${forecastX.toFixed(1)},${yHigh} ${forecastX.toFixed(1)},${yLow}`;
    }

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const val = minVal + t * span;
      return { val: Math.round(val), y: yAt(val) };
    });

    const xTickIndices =
      historyPoints.length > 1
        ? [0, Math.floor(historyPoints.length / 2), historyPoints.length - 1]
        : [0];

    return {
      w,
      h,
      padL,
      padR,
      padT,
      padB,
      plotH,
      histPath,
      forecastPath,
      ciPolygon,
      boundaryX,
      forecastX,
      forecastY,
      yTicks,
      xTickIndices,
      xAt,
      yAt,
    };
  }, [historyPoints, activePred, horizonSteps]);

  const hoveredPoint = hoveredIdx !== null ? historyPoints[hoveredIdx] : null;

  return (
    <section className="space-y-6">
      {/* Main Forecasting Workspace */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-50">
              LSTM Time-Series Traffic Volume Forecast
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {stale
                ? 'Displaying cached inference output'
                : '12-interval autoregressive sequence forecast with 95% uncertainty interval'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* City Filter */}
            <select
              value={selectedCity}
              onChange={(e) => setSelectedCity(e.target.value)}
              aria-label="Filter by city"
              className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500"
            >
              <option value="All">All Cities</option>
              <option value="Bengaluru">Bengaluru</option>
              <option value="Delhi">Delhi</option>
              <option value="Mumbai">Mumbai</option>
            </select>

            {/* Junction Filter */}
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-xs">
              {availableJunctions.map((j) => (
                <button
                  key={j.junctionId}
                  onClick={() => setSelectedJunction(j.junctionId)}
                  className={`px-2.5 py-1.5 rounded-md font-mono whitespace-nowrap shrink-0 transition-colors ${
                    selectedJunction === j.junctionId
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {j.junctionId}
                </button>
              ))}
            </div>

            {/* Time Range Filter */}
            <select
              value={timeRangeCount}
              onChange={(e) => setTimeRangeCount(Number(e.target.value))}
              aria-label="Historical time range"
              className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500"
            >
              {RANGE_OPTIONS.map((opt) => (
                <option key={opt.count} value={opt.count}>
                  {opt.label}
                </option>
              ))}
            </select>

            {/* Horizon Filter */}
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-xs">
              {HORIZON_OPTIONS.map((opt) => (
                <button
                  key={opt.steps}
                  onClick={() => setHorizonSteps(opt.steps)}
                  className={`px-2.5 py-1.5 rounded-md font-mono whitespace-nowrap shrink-0 transition-colors ${
                    horizonSteps === opt.steps
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  +{opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Summary Telemetry & Evaluated Accuracy Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 py-3 border-y border-slate-800 text-xs">
          <div>
            <span className="text-slate-400 block">Current Volume</span>
            <span className="text-lg font-semibold font-mono tabular-nums text-slate-100 mt-0.5 block">
              {historyPoints.length
                ? Math.round(historyPoints[historyPoints.length - 1].traffic_volume)
                : '—'}{' '}
              <span className="text-xs font-normal text-slate-400">veh</span>
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Forecast (+{horizonSteps * 5}m)</span>
            <span className="text-lg font-semibold font-mono tabular-nums text-amber-400 mt-0.5 block">
              {loadingForecast ? '...' : activePred ? Math.round(activePred.predictedVolume) : '—'}{' '}
              <span className="text-xs font-normal text-slate-400">veh</span>
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">95% Confidence Band</span>
            <span className="text-sm font-mono tabular-nums text-slate-200 mt-1.5 block">
              {activePred?.confidenceInterval95
                ? `${Math.round(activePred.confidenceInterval95[0])} – ${Math.round(activePred.confidenceInterval95[1])}`
                : '—'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Model MAE</span>
            <span className="text-sm font-mono tabular-nums text-sky-400 mt-1.5 block">
              {lstmEval ? `${(lstmEval.normal_traffic_mae ?? lstmEval.mae).toFixed(2)} veh` : '—'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Model RMSE</span>
            <span className="text-sm font-mono tabular-nums text-slate-200 mt-1.5 block">
              {lstmEval ? `${(lstmEval.normal_traffic_rmse ?? lstmEval.rmse).toFixed(2)} veh` : '—'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Model R²</span>
            <span className="text-sm font-mono tabular-nums text-emerald-400 mt-1.5 block">
              {lstmEval ? (lstmEval.normal_traffic_r2 ?? lstmEval.r2).toFixed(4) : '—'}
            </span>
          </div>
        </div>

        {/* Large Interactive Time-Series Chart */}
        {historyPoints.length === 0 ? (
          <div className="h-72 flex items-center justify-center text-xs text-slate-400">
            Waiting for junction telemetry history...
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>
                {hoveredPoint
                  ? `${new Date(hoveredPoint.timestamp).toLocaleTimeString()} · Volume: ${hoveredPoint.traffic_volume.toFixed(1)} veh · Speed: ${hoveredPoint.average_speed.toFixed(1)} km/h`
                  : `Unit: Vehicles per 5-minute interval (${selectedJunction})`}
              </span>
              <div className="flex flex-wrap items-center gap-5">
                <span className="flex items-center gap-2">
                  <span className="w-4 h-0.5 bg-sky-400 inline-block" /> Historical Actual
                </span>
                <span className="flex items-center gap-2">
                  <span className="w-4 h-0.5 border-t-2 border-dashed border-amber-400 inline-block" />{' '}
                  LSTM Forecast (+{horizonSteps * 5}m)
                </span>
                <span className="flex items-center gap-2">
                  <span className="w-3 h-3 bg-amber-400/20 border border-amber-400/40 inline-block" />{' '}
                  95% CI
                </span>
              </div>
            </div>

            <svg
              viewBox={`0 0 ${chart.w} ${chart.h}`}
              className="w-full h-80 bg-slate-950/75 rounded-lg border border-slate-800/80"
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {/* Future Horizon Background Zone */}
              {activePred && (
                <rect
                  x={chart.boundaryX}
                  y={chart.padT}
                  width={Math.max(0, chart.w - chart.padR - chart.boundaryX)}
                  height={chart.plotH}
                  fill="rgba(251, 191, 36, 0.05)"
                />
              )}

              {/* Horizontal Gridlines & Y-Axis Labels */}
              {chart.yTicks.map((tick) => (
                <g key={tick.val}>
                  <line
                    x1={chart.padL}
                    y1={tick.y}
                    x2={chart.w - chart.padR}
                    y2={tick.y}
                    stroke="rgba(51,65,85,0.45)"
                    strokeWidth="1"
                  />
                  <text
                    x={chart.padL - 8}
                    y={tick.y + 4}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {tick.val}
                  </text>
                </g>
              ))}

              {/* Historical / Future Boundary Line */}
              <line
                x1={chart.boundaryX}
                y1={chart.padT}
                x2={chart.boundaryX}
                y2={chart.padT + chart.plotH}
                stroke="#94a3b8"
                strokeWidth="1"
                strokeDasharray="4 4"
              />
              <text
                x={chart.boundaryX}
                y={chart.padT - 8}
                textAnchor="middle"
                className="fill-slate-300 text-[10px] font-mono"
              >
                Forecast Boundary
              </text>

              {/* 95% Uncertainty Band */}
              {chart.ciPolygon && (
                <polygon
                  points={chart.ciPolygon}
                  fill="rgba(251, 191, 36, 0.16)"
                  stroke="rgba(251, 191, 36, 0.35)"
                  strokeWidth="1"
                />
              )}

              {/* Historical Path */}
              {chart.histPath && (
                <path d={chart.histPath} fill="none" stroke="#38bdf8" strokeWidth="2.4" />
              )}

              {/* Forecast Path */}
              {chart.forecastPath && (
                <path
                  d={chart.forecastPath}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="2.4"
                  strokeDasharray="6 4"
                />
              )}

              {/* Historical Points + Hover Targets */}
              {historyPoints.map((pt, i) => (
                <g key={`${pt.timestamp}-${i}`}>
                  <circle
                    cx={chart.xAt(i)}
                    cy={chart.yAt(pt.traffic_volume)}
                    r={hoveredIdx === i ? 4.5 : 2.5}
                    fill={hoveredIdx === i ? '#f8fafc' : '#38bdf8'}
                  />
                  <rect
                    x={chart.xAt(i) - 10}
                    y={chart.padT}
                    width={20}
                    height={chart.plotH}
                    fill="transparent"
                    onMouseEnter={() => setHoveredIdx(i)}
                  />
                </g>
              ))}

              {/* Forecast Point */}
              {activePred && (
                <g>
                  <circle
                    cx={chart.forecastX}
                    cy={chart.forecastY}
                    r="5"
                    fill="#fbbf24"
                    stroke="#090e1a"
                    strokeWidth="1.5"
                  />
                  <text
                    x={chart.forecastX - 6}
                    y={chart.forecastY - 10}
                    textAnchor="end"
                    className="fill-amber-300 text-[11px] font-mono font-semibold"
                  >
                    {Math.round(activePred.predictedVolume)} veh
                  </text>
                </g>
              )}

              {/* X-Axis Timestamp Labels */}
              {chart.xTickIndices.map((idx) => {
                const pt = historyPoints[idx];
                if (!pt) return null;
                return (
                  <text
                    key={idx}
                    x={chart.xAt(idx)}
                    y={chart.h - 14}
                    textAnchor="middle"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {new Date(pt.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </text>
                );
              })}
              {activePred && (
                <text
                  x={chart.forecastX}
                  y={chart.h - 14}
                  textAnchor="end"
                  className="fill-amber-400 text-[10px] font-mono"
                >
                  +{horizonSteps * 5}m
                </text>
              )}
            </svg>
          </div>
        )}
      </div>

      {/* Actual vs Predicted Comparison Table */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            Actual vs. Predicted Traffic Volume Log ({selectedJunction})
          </h3>
          <span className="text-xs font-mono text-slate-400">
            {junctionPredictions.length} inference intervals
          </span>
        </div>

        {junctionPredictions.length === 0 ? (
          <div className="p-6 text-xs text-slate-400">
            No LSTM predictions logged for {selectedJunction} yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Observed At</th>
                  <th className="px-4 py-2.5 font-medium text-right">Actual Volume</th>
                  <th className="px-4 py-2.5 font-medium text-right">Predicted Volume</th>
                  <th className="px-4 py-2.5 font-medium text-right">Delta</th>
                  <th className="px-4 py-2.5 font-medium text-right">95% CI</th>
                  <th className="px-4 py-2.5 font-medium text-right">Horizon</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                {junctionPredictions.map((row) => {
                  const delta = row.predictedVolume - row.currentVolume;
                  return (
                    <tr key={row.eventId} className="hover:bg-slate-800/30">
                      <td className="px-4 py-2.5 text-slate-300">
                        {new Date(row.observedAt).toLocaleTimeString()}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-200">
                        {row.currentVolume.toFixed(1)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-amber-400 font-medium">
                        {row.predictedVolume.toFixed(1)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right ${
                          delta >= 0 ? 'text-emerald-400' : 'text-sky-400'
                        }`}
                      >
                        {delta >= 0 ? '+' : ''}
                        {delta.toFixed(1)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-400">
                        {row.confidenceInterval95
                          ? `${Math.round(row.confidenceInterval95[0])} – ${Math.round(row.confidenceInterval95[1])}`
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-400">
                        +{row.predictionHorizonMinutes} min
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
