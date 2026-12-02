import React, { useState } from 'react';
import { AlertTriangle, Play, ShieldAlert, Square } from 'lucide-react';
import type { AiServiceHealth, AnomalyRecord } from '../types/traffic';

interface AutoencoderAnomalyPanelProps {
  anomalies: AnomalyRecord[];
  totalAnalyzed: number;
  health: AiServiceHealth;
  configuredThreshold?: number;
  onSimulateAnomaly: (roadId: string) => Promise<void>;
  onToggleDlService: (action: 'stop' | 'start') => Promise<void>;
}

const SEVERITY_TEXT: Record<AnomalyRecord['severity'], string> = {
  NORMAL: 'text-emerald-400',
  LOW: 'text-sky-400',
  MEDIUM: 'text-amber-400',
  HIGH: 'text-rose-400',
};

export const AutoencoderAnomalyPanel: React.FC<AutoencoderAnomalyPanelProps> = ({
  anomalies,
  totalAnalyzed,
  health,
  configuredThreshold,
  onSimulateAnomaly,
  onToggleDlService,
}) => {
  const [simulating, setSimulating] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [selectedRoad, setSelectedRoad] = useState('BLR-CORR-01');

  const normalObservations = Math.max(0, totalAnalyzed - anomalies.length);
  const latest = anomalies[0] ?? null;
  const thresholdDisplay = latest?.anomalyThreshold ?? configuredThreshold ?? 0.044975;

  const handleSimulate = async () => {
    setSimulating(true);
    try {
      await onSimulateAnomaly(selectedRoad);
    } finally {
      setSimulating(false);
    }
  };

  const handleChaosToggle = async () => {
    setToggling(true);
    try {
      await onToggleDlService(health.dlServiceStatus === 'ONLINE' ? 'stop' : 'start');
    } finally {
      setToggling(false);
    }
  };

  return (
    <section className="space-y-6">
      {/* Control & Summary Strip */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-50">
              Autoencoder Traffic Anomaly Monitoring
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Reconstruction MSE compared against calibrated normal-traffic threshold (95th percentile)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedRoad}
              onChange={(e) => setSelectedRoad(e.target.value)}
              aria-label="Select corridor for anomaly test"
              className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 font-mono focus:outline-none focus:border-sky-500"
            >
              <option value="BLR-CORR-01">BLR-CORR-01</option>
              <option value="DEL-CORR-01">DEL-CORR-01</option>
              <option value="MUM-CORR-01">MUM-CORR-01</option>
            </select>

            <button
              onClick={handleSimulate}
              disabled={simulating || health.dlServiceStatus !== 'ONLINE'}
              className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white whitespace-nowrap shrink-0 transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {simulating ? 'Injecting...' : 'Inject Anomaly Event'}
            </button>

            <button
              onClick={handleChaosToggle}
              disabled={toggling}
              className={`flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                health.dlServiceStatus === 'ONLINE'
                  ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border-rose-500/30'
                  : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30'
              }`}
            >
              {health.dlServiceStatus === 'ONLINE' ? (
                <>
                  <Square className="w-3.5 h-3.5" /> Stop DL Service
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" /> Restore DL Service
                </>
              )}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-800 text-xs">
          <div>
            <span className="text-slate-400 block">Total Anomalies Detected</span>
            <span className="text-lg font-semibold font-mono text-rose-400 mt-0.5 block">
              {anomalies.length}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Normal vs Anomalous Windows</span>
            <span className="text-lg font-semibold font-mono text-slate-100 mt-0.5 block">
              {normalObservations} / {anomalies.length}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Configured MSE Threshold</span>
            <span className="text-lg font-semibold font-mono text-sky-400 mt-0.5 block">
              {thresholdDisplay.toFixed(6)}
            </span>
          </div>
          <div>
            <span className="text-slate-400 block">Circuit Breaker State</span>
            <span
              className={`text-sm font-semibold font-mono mt-1.5 block ${
                health.circuitBreakerState === 'CLOSED' ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {health.circuitBreakerState} · {health.dlServiceStatus}
            </span>
          </div>
        </div>

        {health.dlServiceStatus !== 'ONLINE' && (
          <div className="flex items-center gap-2.5 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-4 py-2.5">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              Deep Learning service unavailable ({health.lastError || 'circuit open'}). Telemetry ingestion and regional storage remain active; cached predictions are marked stale.
            </span>
          </div>
        )}
      </div>

      {/* Anomaly History Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">Detected Anomaly Event Log</h3>
          <span className="text-xs font-mono text-slate-400">
            Deduplicated per corridor (12s cooldown)
          </span>
        </div>

        {anomalies.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400 space-y-2">
            <p>
              No abnormal reconstruction errors detected yet across live corridor windows.
            </p>
            <p className="text-slate-500">
              Use &ldquo;Inject Anomaly Event&rdquo; above to test an extreme speed-drop and traffic-spike observation through the live Autoencoder.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800 sticky top-0">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Timestamp</th>
                  <th className="px-4 py-2.5 font-medium">Corridor</th>
                  <th className="px-4 py-2.5 font-medium">Severity</th>
                  <th className="px-4 py-2.5 font-medium text-right">Recon. Error</th>
                  <th className="px-4 py-2.5 font-medium text-right">Threshold</th>
                  <th className="px-4 py-2.5 font-medium text-right">Vol</th>
                  <th className="px-4 py-2.5 font-medium text-right">Speed</th>
                  <th className="px-4 py-2.5 font-medium text-right">Density</th>
                  <th className="px-4 py-2.5 font-medium text-right">Queue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono">
                {anomalies.map((row) => (
                  <tr key={row.eventId} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 text-slate-300">
                      {new Date(row.observedAt).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-2.5 text-slate-100">{row.roadId}</td>
                    <td className={`px-4 py-2.5 font-semibold ${SEVERITY_TEXT[row.severity]}`}>
                      {row.severity}
                    </td>
                    <td className="px-4 py-2.5 text-right text-rose-400">
                      {row.reconstructionError.toFixed(5)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-400">
                      {row.effectiveThreshold.toFixed(5)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-200">
                      {row.trafficVolume.toFixed(0)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-amber-400">
                      {row.averageSpeed.toFixed(1)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-200">
                      {row.vehicleDensity.toFixed(1)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-200">
                      {row.queueLength.toFixed(1)}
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
