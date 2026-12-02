import React, { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { AiServiceHealth, AnomalyRecord } from '../types/traffic';

interface AutoencoderAnomalyPanelProps {
  anomalies: AnomalyRecord[];
  timeline: AnomalyRecord[];
  totalAnalyzed: number;
  health: AiServiceHealth;
  onSimulateAnomaly: (junctionId: string) => Promise<void>;
}

const SEVERITY_TEXT: Record<AnomalyRecord['severity'], string> = {
  NORMAL: 'text-emerald-400',
  LOW: 'text-yellow-400',
  MEDIUM: 'text-orange-400',
  HIGH: 'text-rose-400',
};

export const AutoencoderAnomalyPanel: React.FC<AutoencoderAnomalyPanelProps> = ({
  anomalies,
  timeline,
  totalAnalyzed,
  health,
  onSimulateAnomaly,
}) => {
  const [simulating, setSimulating] = useState(false);
  const [selectedJunction, setSelectedJunction] = useState('BLR-CORR-01');
  const [filterJunction, setFilterJunction] = useState('All');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const filteredTimeline = useMemo(() => {
    const list =
      filterJunction === 'All'
        ? timeline
        : timeline.filter((t) => t.junctionId === filterJunction);
    return [...list].slice(0, 40).reverse();
  }, [timeline, filterJunction]);

  const filteredAnomalies = useMemo(() => {
    return filterJunction === 'All'
      ? anomalies
      : anomalies.filter((a) => a.junctionId === filterJunction);
  }, [anomalies, filterJunction]);

  const normalObservations = Math.max(0, totalAnalyzed - anomalies.length);
  const latestPoint = filteredTimeline[filteredTimeline.length - 1] ?? anomalies[0] ?? null;
  const thresholdDisplay = latestPoint?.effectiveThreshold ?? 0.044975;

  const handleSimulate = async () => {
    setSimulating(true);
    try {
      await onSimulateAnomaly(selectedJunction);
    } finally {
      setSimulating(false);
    }
  };

  // Reconstruction Error Timeline Geometry
  const chart = useMemo(() => {
    const w = 920;
    const h = 290;
    const padL = 64;
    const padR = 28;
    const padT = 24;
    const padB = 36;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const errs = filteredTimeline.map((p) => p.reconstructionError);
    const maxErr = Math.max(thresholdDisplay * 2.2, ...errs, 0.1);
    // Log-compressed visual scaling when spikes are orders of magnitude above threshold
    const scaleVal = (v: number) => Math.log10(1 + v * 25);
    const maxScaled = scaleVal(maxErr);

    const xAt = (idx: number) =>
      padL + (idx / Math.max(1, filteredTimeline.length - 1)) * plotW;
    const yAt = (val: number) =>
      padT + plotH - (scaleVal(Math.max(0, val)) / Math.max(0.01, maxScaled)) * plotH;

    const linePath = filteredTimeline
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(pt.reconstructionError).toFixed(1)}`)
      .join(' ');

    const threshY = yAt(thresholdDisplay);
    const yTicks = [0, thresholdDisplay, maxErr * 0.35, maxErr].map((val) => ({
      val,
      y: yAt(val),
    }));

    return { w, h, padL, padR, padT, plotH, linePath, threshY, yTicks, xAt, yAt };
  }, [filteredTimeline, thresholdDisplay]);

  const hoveredPoint = hoveredIdx !== null ? filteredTimeline[hoveredIdx] : null;

  return (
    <section className="space-y-6">
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-50">
              Autoencoder Reconstruction Error Timeline
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Real-time MSE reconstruction error plotted against calibrated anomaly threshold
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={filterJunction}
              onChange={(e) => setFilterJunction(e.target.value)}
              aria-label="Filter anomaly timeline by junction"
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 font-mono focus:outline-none focus:border-sky-500"
            >
              <option value="All">All Junctions</option>
              <option value="BLR-CORR-01">BLR-CORR-01</option>
              <option value="DEL-CORR-01">DEL-CORR-01</option>
              <option value="MUM-CORR-01">MUM-CORR-01</option>
            </select>

            <select
              value={selectedJunction}
              onChange={(e) => setSelectedJunction(e.target.value)}
              aria-label="Target junction for anomaly simulation"
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 font-mono focus:outline-none focus:border-sky-500"
            >
              <option value="BLR-CORR-01">Target: BLR-CORR-01</option>
              <option value="DEL-CORR-01">Target: DEL-CORR-01</option>
              <option value="MUM-CORR-01">Target: MUM-CORR-01</option>
            </select>

            <button
              onClick={handleSimulate}
              disabled={simulating || health.dlServiceStatus !== 'ONLINE'}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white whitespace-nowrap shrink-0 transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {simulating ? 'Running Inference...' : 'Simulate Traffic Anomaly'}
            </button>
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-800 text-xs">
          <div>
            <span className="text-slate-400 block">Normal Observations</span>
            <span className="text-lg font-semibold font-mono tabular-nums text-emerald-400 mt-0.5 block">
              {normalObservations}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Detected Anomalies</span>
            <span className="text-lg font-semibold font-mono tabular-nums text-rose-400 mt-0.5 block">
              {anomalies.length}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Latest Reconstruction Error</span>
            <span className="text-lg font-semibold font-mono tabular-nums text-amber-400 mt-0.5 block">
              {latestPoint ? latestPoint.reconstructionError.toFixed(5) : '0.00000'}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Configured Threshold (MSE)</span>
            <span className="text-lg font-semibold font-mono tabular-nums text-sky-400 mt-0.5 block">
              {thresholdDisplay.toFixed(6)}
            </span>
          </div>
        </div>

        {/* Reconstruction Error Timeline SVG Chart */}
        {filteredTimeline.length === 0 ? (
          <div className="h-64 flex items-center justify-center text-xs text-slate-400">
            Waiting for Autoencoder observation stream...
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span className="font-mono">
                {hoveredPoint
                  ? `${hoveredPoint.junctionId} · ${new Date(hoveredPoint.observedAt).toLocaleTimeString()} · MSE ${hoveredPoint.reconstructionError.toFixed(5)} · ${hoveredPoint.status} (${hoveredPoint.severity})`
                  : 'Log-compressed Reconstruction MSE over consecutive intervals'}
              </span>
              <div className="flex flex-wrap items-center gap-5">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" /> Normal
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> Anomaly
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-4 h-0.5 border-t-2 border-dashed border-rose-400 inline-block" />{' '}
                  Threshold ({thresholdDisplay.toFixed(4)})
                </span>
              </div>
            </div>

            <svg
              viewBox={`0 0 ${chart.w} ${chart.h}`}
              className="w-full h-72 bg-slate-950/75 rounded-lg border border-slate-800/80"
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {/* Anomalous Zone Shading above threshold */}
              <rect
                x={chart.padL}
                y={chart.padT}
                width={chart.w - chart.padL - chart.padR}
                height={Math.max(0, chart.threshY - chart.padT)}
                fill="rgba(244, 63, 94, 0.06)"
              />

              {/* Y-Axis Gridlines */}
              {chart.yTicks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={chart.padL}
                    y1={tick.y}
                    x2={chart.w - chart.padR}
                    y2={tick.y}
                    stroke="rgba(51,65,85,0.4)"
                    strokeWidth="1"
                  />
                  <text
                    x={chart.padL - 8}
                    y={tick.y + 4}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {tick.val.toFixed(3)}
                  </text>
                </g>
              ))}

              {/* Calibrated Anomaly Threshold Line */}
              <line
                x1={chart.padL}
                y1={chart.threshY}
                x2={chart.w - chart.padR}
                y2={chart.threshY}
                stroke="#fb7185"
                strokeWidth="1.8"
                strokeDasharray="6 4"
              />
              <text
                x={chart.w - chart.padR - 4}
                y={chart.threshY - 6}
                textAnchor="end"
                className="fill-rose-300 text-[10px] font-mono"
              >
                Threshold {thresholdDisplay.toFixed(5)}
              </text>

              {/* MSE Polyline */}
              {chart.linePath && (
                <path d={chart.linePath} fill="none" stroke="#38bdf8" strokeWidth="2" />
              )}

              {/* Observation Points */}
              {filteredTimeline.map((pt, i) => {
                const cx = chart.xAt(i);
                const cy = chart.yAt(pt.reconstructionError);
                return (
                  <g key={`${pt.eventId}-${i}`}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={pt.isAnomaly ? 5 : 3}
                      fill={pt.isAnomaly ? '#f43f5e' : '#34d399'}
                      stroke="#090e1a"
                      strokeWidth="1.2"
                    />
                    <rect
                      x={cx - 10}
                      y={chart.padT}
                      width={20}
                      height={chart.plotH}
                      fill="transparent"
                      onMouseEnter={() => setHoveredIdx(i)}
                    />
                  </g>
                );
              })}

              {/* X-Axis Endpoints */}
              {filteredTimeline.length > 0 && (
                <>
                  <text
                    x={chart.padL}
                    y={chart.h - 12}
                    textAnchor="start"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {new Date(filteredTimeline[0].observedAt).toLocaleTimeString()}
                  </text>
                  <text
                    x={chart.w - chart.padR}
                    y={chart.h - 12}
                    textAnchor="end"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {new Date(
                      filteredTimeline[filteredTimeline.length - 1].observedAt
                    ).toLocaleTimeString()}
                  </text>
                </>
              )}
            </svg>
          </div>
        )}
      </div>

      {/* Anomaly Event Table */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">Detected Anomaly Events</h3>
          <span className="text-xs font-mono text-slate-400">
            {filteredAnomalies.length} anomalous intervals flagged
          </span>
        </div>

        {filteredAnomalies.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No anomalies detected yet. Click &ldquo;Simulate Traffic Anomaly&rdquo; to submit an
            abnormal observation through the Autoencoder endpoint.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800 sticky top-0">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Timestamp</th>
                  <th className="px-4 py-2.5 font-medium">Junction</th>
                  <th className="px-4 py-2.5 font-medium text-right">Reconstruction Error</th>
                  <th className="px-4 py-2.5 font-medium text-right">Threshold</th>
                  <th className="px-4 py-2.5 font-medium">Severity</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Volume / Speed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                {filteredAnomalies.map((row) => (
                  <tr key={row.eventId} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 text-slate-300">
                      {new Date(row.observedAt).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-2.5 text-slate-100">{row.junctionId}</td>
                    <td className="px-4 py-2.5 text-right text-rose-400 font-semibold">
                      {row.reconstructionError.toFixed(6)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-400">
                      {row.effectiveThreshold.toFixed(6)}
                    </td>
                    <td className={`px-4 py-2.5 font-semibold ${SEVERITY_TEXT[row.severity]}`}>
                      {row.severity}
                    </td>
                    <td className="px-4 py-2.5 text-rose-400 font-semibold">{row.status}</td>
                    <td className="px-4 py-2.5 text-right text-slate-300">
                      {row.trafficVolume.toFixed(0)} veh · {row.averageSpeed.toFixed(1)} km/h
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
