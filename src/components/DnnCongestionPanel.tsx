import React from 'react';
import type { CongestionCategory, CongestionRecord } from '../types/traffic';

interface DnnCongestionPanelProps {
  distribution: Record<CongestionCategory, number>;
  latestPerJunction: CongestionRecord[];
  history: CongestionRecord[];
  stale: boolean;
}

const CATEGORY_STYLES: Record<
  CongestionCategory,
  { bar: string; text: string; label: string }
> = {
  LOW: { bar: 'bg-emerald-500', text: 'text-emerald-400', label: 'LOW · Free Flow' },
  MODERATE: { bar: 'bg-sky-500', text: 'text-sky-400', label: 'MODERATE · Steady' },
  HIGH: { bar: 'bg-amber-500', text: 'text-amber-400', label: 'HIGH · Congested' },
  SEVERE: { bar: 'bg-rose-500', text: 'text-rose-400', label: 'SEVERE · Saturated' },
};

const ORDER: CongestionCategory[] = ['LOW', 'MODERATE', 'HIGH', 'SEVERE'];

export const DnnCongestionPanel: React.FC<DnnCongestionPanelProps> = ({
  distribution,
  latestPerJunction,
  history,
  stale,
}) => {
  const total = ORDER.reduce((sum, key) => sum + (distribution[key] || 0), 0);

  return (
    <section className="space-y-6">
      {/* Distribution & Junction-wise Status */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-50">
              DNN Congestion Distribution
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {stale
                ? 'Cached classification distribution · DL Service Offline'
                : `${total} live Softmax classifications across 4 regimes`}
            </p>
          </div>

          <div className="space-y-3 pt-1">
            {ORDER.map((cat) => {
              const count = distribution[cat] || 0;
              const pct = total > 0 ? Math.round((count / total) * 100) : 0;
              const style = CATEGORY_STYLES[cat];
              return (
                <div key={cat} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-medium ${style.text}`}>{style.label}</span>
                    <span className="font-mono text-slate-300">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-slate-950 rounded-full overflow-hidden border border-slate-800/80">
                    <div
                      className={`h-full ${style.bar} transition-all duration-300`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Junction-wise Congestion Status & Density */}
        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-50">
                Junction-Wise Classification &amp; Density
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Real-time Softmax probabilities &amp; macroscopic vehicle density
              </p>
            </div>
          </div>

          {latestPerJunction.length === 0 ? (
            <div className="py-10 text-xs text-slate-400 text-center">
              Awaiting initial DNN classification cycle...
            </div>
          ) : (
            <div className="divide-y divide-slate-800">
              {latestPerJunction.map((item) => {
                const style = CATEGORY_STYLES[item.congestionLevel] || CATEGORY_STYLES.MODERATE;
                const densityPct = Math.min(100, Math.round((item.vehicleDensity / 100) * 100));
                return (
                  <div key={item.roadId} className="py-3.5 first:pt-1 last:pb-1 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs">
                        <span className="font-mono font-semibold text-slate-100">{item.roadId}</span>
                        <span className="text-slate-500 mx-1.5">·</span>
                        <span className="text-slate-300">{item.city}</span>
                        <span className="text-slate-500 mx-1.5">·</span>
                        <span className="font-mono text-slate-400">
                          {new Date(item.observedAt).toLocaleTimeString()}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 text-xs font-mono">
                        <span className={`font-semibold ${style.text}`}>
                          {item.congestionLevel}
                        </span>
                        <span className="text-slate-400">
                          {(item.confidence * 100).toFixed(1)}% conf
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1">
                        <div className="flex justify-between text-slate-400">
                          <span>Density</span>
                          <span className="font-mono text-slate-200">
                            {item.vehicleDensity.toFixed(1)} veh/km
                          </span>
                        </div>
                        <div className="h-1.5 bg-slate-950 rounded-full overflow-hidden">
                          <div
                            className={`h-full ${style.bar}`}
                            style={{ width: `${densityPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-slate-400 font-mono text-[11px]">
                        <span>Vol: {item.trafficVolume.toFixed(0)}</span>
                        <span>Spd: {item.averageSpeed.toFixed(1)} km/h</span>
                        <span>Queue: {item.queueLength.toFixed(1)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Classification History Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            Congestion Classification History
          </h3>
          <span className="text-xs font-mono text-slate-400">
            Latest {history.length} records
          </span>
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800 sticky top-0">
              <tr>
                <th className="px-4 py-2.5 font-medium">Timestamp</th>
                <th className="px-4 py-2.5 font-medium">Corridor</th>
                <th className="px-4 py-2.5 font-medium text-right">Volume</th>
                <th className="px-4 py-2.5 font-medium text-right">Speed</th>
                <th className="px-4 py-2.5 font-medium text-right">Density</th>
                <th className="px-4 py-2.5 font-medium text-right">Queue</th>
                <th className="px-4 py-2.5 font-medium text-right">Class</th>
                <th className="px-4 py-2.5 font-medium text-right">Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono">
              {history.slice(0, 20).map((row) => {
                const st = CATEGORY_STYLES[row.congestionLevel] || CATEGORY_STYLES.MODERATE;
                return (
                  <tr key={row.eventId} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2 text-slate-300">
                      {new Date(row.observedAt).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-2 text-slate-200">{row.roadId}</td>
                    <td className="px-4 py-2 text-right text-slate-300">
                      {row.trafficVolume.toFixed(1)}
                    </td>
                    <td className="px-4 py-2 text-right text-sky-400">
                      {row.averageSpeed.toFixed(1)}
                    </td>
                    <td className="px-4 py-2 text-right text-slate-300">
                      {row.vehicleDensity.toFixed(1)}
                    </td>
                    <td className="px-4 py-2 text-right text-slate-300">
                      {row.queueLength.toFixed(1)}
                    </td>
                    <td className={`px-4 py-2 text-right font-semibold ${st.text}`}>
                      {row.congestionLevel}
                    </td>
                    <td className="px-4 py-2 text-right text-slate-300">
                      {(row.confidence * 100).toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
