import React, { useMemo, useState } from 'react';
import type { CorridorObservation, PredictionRecord } from '../types/traffic';

interface LstmForecastPanelProps {
  corridors: Record<string, CorridorObservation[]>;
  predictions: PredictionRecord[];
  stale: boolean;
}

const CORRIDOR_OPTIONS = [
  { id: 'BLR-CORR-01', label: 'Bengaluru (BLR-CORR-01)' },
  { id: 'DEL-CORR-01', label: 'Delhi (DEL-CORR-01)' },
  { id: 'MUM-CORR-01', label: 'Mumbai (MUM-CORR-01)' },
];

export const LstmForecastPanel: React.FC<LstmForecastPanelProps> = ({
  corridors,
  predictions,
  stale,
}) => {
  const [selectedCorridor, setSelectedCorridor] = useState('BLR-CORR-01');
  const [rangeLimit, setRangeLimit] = useState<12 | 24 | 48>(24);

  const historyPoints = useMemo(() => {
    const raw = corridors[selectedCorridor] || [];
    return raw.slice(-rangeLimit);
  }, [corridors, selectedCorridor, rangeLimit]);

  const corridorPredictions = useMemo(
    () => predictions.filter((p) => p.roadId === selectedCorridor).slice(0, 15),
    [predictions, selectedCorridor]
  );

  const latestPred = corridorPredictions[0] ?? null;

  const chartGeometry = useMemo(() => {
    const w = 780;
    const h = 260;
    const padL = 48;
    const padR = 28;
    const padT = 20;
    const padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const histVals = historyPoints.map((d) => d.traffic_volume);
    const predVals = latestPred
      ? [
          latestPred.predictedVolume,
          ...(latestPred.confidenceInterval95 || []),
        ]
      : [];
    const allVals = [...histVals, ...predVals];
    const minVal = allVals.length ? Math.max(0, Math.min(...allVals) * 0.85) : 0;
    const maxVal = allVals.length ? Math.max(...allVals) * 1.12 : 300;
    const span = Math.max(10, maxVal - minVal);

    const totalPoints = historyPoints.length + (latestPred ? 1 : 0);
    const xAt = (idx: number) =>
      padL + (idx / Math.max(1, totalPoints - 1)) * plotW;
    const yAt = (val: number) =>
      padT + plotH - ((val - minVal) / span) * plotH;

    const histPath = historyPoints
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(pt.traffic_volume).toFixed(1)}`)
      .join(' ');

    const lastHistIdx = Math.max(0, historyPoints.length - 1);
    const lastHistPt = historyPoints[lastHistIdx];
    const forecastX = xAt(historyPoints.length);
    const forecastY = latestPred ? yAt(latestPred.predictedVolume) : 0;

    const forecastPath =
      lastHistPt && latestPred
        ? `M ${xAt(lastHistIdx).toFixed(1)} ${yAt(lastHistPt.traffic_volume).toFixed(1)} L ${forecastX.toFixed(1)} ${forecastY.toFixed(1)}`
        : '';

    const ciLowY =
      latestPred?.confidenceInterval95 && latestPred.confidenceInterval95.length === 2
        ? yAt(latestPred.confidenceInterval95[0])
        : forecastY;
    const ciHighY =
      latestPred?.confidenceInterval95 && latestPred.confidenceInterval95.length === 2
        ? yAt(latestPred.confidenceInterval95[1])
        : forecastY;

    const ciPolygon =
      lastHistPt && latestPred?.confidenceInterval95
        ? `${xAt(lastHistIdx).toFixed(1)},${yAt(lastHistPt.traffic_volume).toFixed(1)} ${forecastX.toFixed(1)},${ciHighY.toFixed(1)} ${forecastX.toFixed(1)},${ciLowY.toFixed(1)}`
        : '';

    const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const val = minVal + t * span;
      return { val: Math.round(val), y: yAt(val) };
    });

    return {
      w,
      h,
      padL,
      padR,
      padT,
      padB,
      histPath,
      forecastPath,
      forecastX,
      forecastY,
      ciPolygon,
      yTicks,
      xAt,
      yAt,
    };
  }, [historyPoints, latestPred]);

  return (
    <section className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-50">
              LSTM Sequential Traffic Volume Forecasting
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {stale
                ? 'Cached Last-Known Forecast · Deep Learning Service Offline'
                : 'Live 12-Step Sliding Window · Monte Carlo Dropout 95% Confidence Band'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-1 text-xs">
              {CORRIDOR_OPTIONS.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedCorridor(c.id)}
                  className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selectedCorridor === c.id
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {c.id}
                </button>
              ))}
            </div>

            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-1 text-xs">
              {([12, 24, 48] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRangeLimit(r)}
                  className={`px-2.5 py-1.5 rounded-md font-mono whitespace-nowrap shrink-0 transition-colors ${
                    rangeLimit === r
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {r} pts
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Summary figures without nested boxes */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-800 text-xs">
          <div>
            <span className="text-slate-400 block">Current Observed Volume</span>
            <span className="text-lg font-semibold font-mono text-slate-100 mt-0.5 block">
              {historyPoints.length
                ? Math.round(historyPoints[historyPoints.length - 1].traffic_volume)
                : '—'}{' '}
              <span className="text-xs font-normal text-slate-400">veh</span>
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Next-Horizon LSTM Forecast</span>
            <span className="text-lg font-semibold font-mono text-amber-400 mt-0.5 block">
              {latestPred ? Math.round(latestPred.predictedVolume) : '—'}{' '}
              <span className="text-xs font-normal text-slate-400">
                veh (+{latestPred?.predictionHorizonMinutes ?? 5}m)
              </span>
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">95% MC Dropout Interval</span>
            <span className="text-sm font-mono text-slate-200 mt-1.5 block">
              {latestPred?.confidenceInterval95
                ? `${Math.round(latestPred.confidenceInterval95[0])} – ${Math.round(
                    latestPred.confidenceInterval95[1]
                  )}`
                : '—'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Model / Latency</span>
            <span className="text-sm font-mono text-slate-200 mt-1.5 block">
              {latestPred ? `v${latestPred.modelVersion} · ${latestPred.processingTimeMs.toFixed(1)} ms` : 'Awaiting tick'}
            </span>
          </div>
        </div>

        {/* Time-series line chart */}
        {historyPoints.length === 0 ? (
          <div className="h-56 flex items-center justify-center text-xs text-slate-400">
            Waiting for corridor aggregation history...
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-end gap-5 text-xs text-slate-400">
              <span className="flex items-center gap-2">
                <span className="w-4 h-0.5 bg-sky-400 inline-block" /> Historical Volume
              </span>
              <span className="flex items-center gap-2">
                <span className="w-4 h-0.5 border-t-2 border-dashed border-amber-400 inline-block" /> Future Prediction
              </span>
              <span className="flex items-center gap-2">
                <span className="w-3 h-3 bg-amber-500/20 border border-amber-500/40 inline-block" /> 95% Uncertainty
              </span>
            </div>

            <svg
              viewBox={`0 0 ${chartGeometry.w} ${chartGeometry.h}`}
              className="w-full h-64 bg-slate-950/70 rounded-lg border border-slate-800/80"
            >
              {chartGeometry.yTicks.map((tick) => (
                <g key={tick.val}>
                  <line
                    x1={chartGeometry.padL}
                    y1={tick.y}
                    x2={chartGeometry.w - chartGeometry.padR}
                    y2={tick.y}
                    stroke="rgba(51,65,85,0.45)"
                    strokeWidth="1"
                  />
                  <text
                    x={chartGeometry.padL - 8}
                    y={tick.y + 4}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {tick.val}
                  </text>
                </g>
              ))}

              {chartGeometry.ciPolygon && (
                <polygon points={chartGeometry.ciPolygon} fill="rgba(245, 158, 11, 0.18)" />
              )}

              {chartGeometry.histPath && (
                <path
                  d={chartGeometry.histPath}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2.2"
                />
              )}

              {chartGeometry.forecastPath && (
                <path
                  d={chartGeometry.forecastPath}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="2.2"
                  strokeDasharray="5 4"
                />
              )}

              {historyPoints.map((pt, i) => (
                <circle
                  key={`${pt.timestamp}-${i}`}
                  cx={chartGeometry.xAt(i)}
                  cy={chartGeometry.yAt(pt.traffic_volume)}
                  r="2.5"
                  fill="#38bdf8"
                />
              ))}

              {latestPred && (
                <circle
                  cx={chartGeometry.forecastX}
                  cy={chartGeometry.forecastY}
                  r="4.5"
                  fill="#fbbf24"
                  stroke="#090e1a"
                  strokeWidth="1.5"
                />
              )}
            </svg>
          </div>
        )}
      </div>

      {/* Actual vs Predicted Comparison Log */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            Recent Corridor Predictions ({selectedCorridor})
          </h3>
          <span className="text-xs font-mono text-slate-400">
            {corridorPredictions.length} logged intervals
          </span>
        </div>

        {corridorPredictions.length === 0 ? (
          <div className="p-6 text-xs text-slate-400">
            No LSTM predictions logged for {selectedCorridor} yet. Inference runs automatically every 5 seconds.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Observed At</th>
                  <th className="px-4 py-2.5 font-medium text-right">Current Vol</th>
                  <th className="px-4 py-2.5 font-medium text-right">Predicted Vol</th>
                  <th className="px-4 py-2.5 font-medium text-right">Delta</th>
                  <th className="px-4 py-2.5 font-medium text-right">95% CI</th>
                  <th className="px-4 py-2.5 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono">
                {corridorPredictions.map((row) => {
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
                          ? `[${row.confidenceInterval95[0].toFixed(0)}, ${row.confidenceInterval95[1].toFixed(0)}]`
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-300">
                        {row.stale ? 'STALE' : 'LIVE'}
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
