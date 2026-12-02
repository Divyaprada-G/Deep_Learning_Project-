import React, { useMemo, useState } from 'react';
import type { CongestionCategory, CongestionRecord } from '../types/traffic';

interface DnnCongestionPanelProps {
  distribution: Record<CongestionCategory, number>;
  latestPerJunction: CongestionRecord[];
  history: CongestionRecord[];
  stale: boolean;
}

const CATEGORY_STYLES: Record<
  CongestionCategory,
  { bar: string; cell: string; text: string; label: string }
> = {
  LOW: {
    bar: 'bg-emerald-500',
    cell: 'bg-emerald-500/80 border-emerald-400/50',
    text: 'text-emerald-400',
    label: 'LOW · Normal',
  },
  MODERATE: {
    bar: 'bg-yellow-500',
    cell: 'bg-yellow-500/80 border-yellow-400/50',
    text: 'text-yellow-400',
    label: 'MODERATE',
  },
  HIGH: {
    bar: 'bg-orange-500',
    cell: 'bg-orange-500/85 border-orange-400/50',
    text: 'text-orange-400',
    label: 'HIGH',
  },
  SEVERE: {
    bar: 'bg-rose-500',
    cell: 'bg-rose-500/90 border-rose-400/50',
    text: 'text-rose-400',
    label: 'SEVERE',
  },
};

const ORDER: CongestionCategory[] = ['LOW', 'MODERATE', 'HIGH', 'SEVERE'];
const JUNCTIONS = [
  { id: 'BLR-CORR-01', city: 'Bengaluru' },
  { id: 'DEL-CORR-01', city: 'Delhi' },
  { id: 'MUM-CORR-01', city: 'Mumbai' },
];

export const DnnCongestionPanel: React.FC<DnnCongestionPanelProps> = ({
  latestPerJunction,
  history,
  stale,
}) => {
  const [selectedCity, setSelectedCity] = useState<string>('All');
  const [selectedJunction, setSelectedJunction] = useState<string>('All');
  const [hoveredCell, setHoveredCell] = useState<CongestionRecord | null>(null);

  const filteredJunctionList = useMemo(() => {
    return JUNCTIONS.filter((j) => {
      if (selectedCity !== 'All' && j.city !== selectedCity) return false;
      if (selectedJunction !== 'All' && j.id !== selectedJunction) return false;
      return true;
    });
  }, [selectedCity, selectedJunction]);

  const filteredHistory = useMemo(() => {
    return history.filter((item) => {
      if (selectedCity !== 'All' && item.city !== selectedCity) return false;
      if (selectedJunction !== 'All' && item.junctionId !== selectedJunction) return false;
      return true;
    });
  }, [history, selectedCity, selectedJunction]);

  const filteredLatest = useMemo(() => {
    return latestPerJunction.filter((item) => {
      if (selectedCity !== 'All' && item.city !== selectedCity) return false;
      if (selectedJunction !== 'All' && item.junctionId !== selectedJunction) return false;
      return true;
    });
  }, [latestPerJunction, selectedCity, selectedJunction]);

  const filteredDistribution = useMemo(() => {
    const dist: Record<CongestionCategory, number> = {
      LOW: 0,
      MODERATE: 0,
      HIGH: 0,
      SEVERE: 0,
    };
    for (const item of filteredHistory) {
      dist[item.congestionLevel] = (dist[item.congestionLevel] || 0) + 1;
    }
    return dist;
  }, [filteredHistory]);

  const totalFiltered = ORDER.reduce((sum, key) => sum + (filteredDistribution[key] || 0), 0);

  // Build heatmap rows: per junction chronological sequence (latest 14 observations)
  const heatmapRows = useMemo(() => {
    return filteredJunctionList.map((j) => {
      const cells = history
        .filter((h) => h.junctionId === j.id)
        .slice(0, 14)
        .reverse();
      return { junction: j, cells };
    });
  }, [filteredJunctionList, history]);

  return (
    <section className="space-y-6">
      {/* Corridor Congestion Heatmap */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-50">
              City &amp; Corridor Congestion Heatmap
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {stale
                ? 'Displaying cached DNN classification history'
                : 'Chronological DNN congestion regime matrix across monitored urban corridors'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedCity}
              onChange={(e) => {
                setSelectedCity(e.target.value);
                setSelectedJunction('All');
              }}
              aria-label="Filter by city"
              className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500"
            >
              <option value="All">All Cities</option>
              <option value="Bengaluru">Bengaluru</option>
              <option value="Delhi">Delhi</option>
              <option value="Mumbai">Mumbai</option>
            </select>

            <select
              value={selectedJunction}
              onChange={(e) => setSelectedJunction(e.target.value)}
              aria-label="Filter by junction"
              className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 font-mono focus:outline-none focus:border-sky-500"
            >
              <option value="All">All Junctions</option>
              {JUNCTIONS.filter((j) => selectedCity === 'All' || j.city === selectedCity).map(
                (j) => (
                  <option key={j.id} value={j.id}>
                    {j.id}
                  </option>
                )
              )}
            </select>
          </div>
        </div>

        {/* Heatmap Matrix */}
        <div className="space-y-3 pt-1">
          {heatmapRows.map(({ junction, cells }) => (
            <div
              key={junction.id}
              className="grid grid-cols-1 md:grid-cols-12 items-center gap-3 py-2 border-b border-slate-800/70 last:border-b-0"
            >
              <div className="md:col-span-3 text-xs">
                <span className="font-mono font-semibold text-slate-100">{junction.id}</span>
                <span className="text-slate-500 mx-1.5">·</span>
                <span className="text-slate-300">{junction.city}</span>
              </div>

              <div className="md:col-span-9 flex items-center gap-1.5 overflow-x-auto">
                {cells.length === 0 ? (
                  <span className="text-xs text-slate-500">Waiting for classifications...</span>
                ) : (
                  cells.map((cell) => {
                    const style = CATEGORY_STYLES[cell.congestionLevel] || CATEGORY_STYLES.MODERATE;
                    return (
                      <button
                        type="button"
                        key={cell.eventId}
                        onMouseEnter={() => setHoveredCell(cell)}
                        onMouseLeave={() => setHoveredCell(null)}
                        title={`${cell.junctionId} · ${cell.congestionLevel} (${(cell.confidence * 100).toFixed(0)}%)`}
                        className={`h-8 min-w-[36px] flex-1 rounded border ${style.cell} transition-transform hover:scale-105 flex items-center justify-center text-[10px] font-mono font-semibold text-slate-950`}
                      >
                        {cell.congestionLevel.slice(0, 3)}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Heatmap Legend & Inspector Strip */}
        <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4 text-slate-400">
            {ORDER.map((cat) => (
              <span key={cat} className="flex items-center gap-1.5">
                <span className={`w-3 h-3 rounded-sm ${CATEGORY_STYLES[cat].bar}`} />
                {CATEGORY_STYLES[cat].label}
              </span>
            ))}
          </div>
          <div className="font-mono tabular-nums text-slate-300">
            {hoveredCell ? (
              <span>
                {hoveredCell.junctionId} · {new Date(hoveredCell.observedAt).toLocaleTimeString()} ·{' '}
                <span className={CATEGORY_STYLES[hoveredCell.congestionLevel].text}>
                  {hoveredCell.congestionLevel}
                </span>{' '}
                · Vol {hoveredCell.trafficVolume.toFixed(0)} · Speed{' '}
                {hoveredCell.averageSpeed.toFixed(1)} km/h · Density{' '}
                {hoveredCell.vehicleDensity.toFixed(1)}
              </span>
            ) : (
              <span className="text-slate-500">Hover any heatmap cell to inspect interval metrics</span>
            )}
          </div>
        </div>
      </div>

      {/* Distribution & Junction Softmax Probabilities */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Congestion Class Distribution
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {totalFiltered} DNN classifications in current filter
            </p>
          </div>

          <div className="space-y-3.5 pt-1">
            {ORDER.map((cat) => {
              const count = filteredDistribution[cat] || 0;
              const pct = totalFiltered > 0 ? Math.round((count / totalFiltered) * 100) : 0;
              const style = CATEGORY_STYLES[cat];
              return (
                <div key={cat} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-medium ${style.text}`}>{style.label}</span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800/80">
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

        <div className="lg:col-span-7 bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Junction Softmax Probabilities &amp; Macroscopic Flow
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Latest DNN classification output per corridor
            </p>
          </div>

          {filteredLatest.length === 0 ? (
            <div className="py-10 text-xs text-slate-400 text-center">
              Waiting for DNN classification results...
            </div>
          ) : (
            <div className="divide-y divide-slate-800">
              {filteredLatest.map((item) => {
                const style = CATEGORY_STYLES[item.congestionLevel] || CATEGORY_STYLES.MODERATE;
                return (
                  <div key={item.junctionId} className="py-3.5 first:pt-1 last:pb-1 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-mono font-semibold text-slate-100">
                          {item.junctionId}
                        </span>
                        <span className="text-slate-500 mx-1.5">·</span>
                        <span className="text-slate-300">{item.city}</span>
                        <span className="text-slate-500 mx-1.5">·</span>
                        <span className="font-mono text-slate-400">
                          {new Date(item.observedAt).toLocaleTimeString()}
                        </span>
                      </div>

                      <div className="font-mono tabular-nums">
                        <span className={`font-semibold ${style.text}`}>
                          {item.congestionLevel}
                        </span>
                        <span className="text-slate-400 ml-2">
                          ({(item.confidence * 100).toFixed(1)}%)
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                      {ORDER.map((cls) => {
                        const prob = item.probabilities?.[cls] ?? 0;
                        return (
                          <div key={cls} className="space-y-1">
                            <div className="flex justify-between text-slate-400">
                              <span>{cls.slice(0, 3)}</span>
                              <span
                                className={
                                  cls === item.congestionLevel
                                    ? `${style.text} font-semibold`
                                    : 'text-slate-300'
                                }
                              >
                                {(prob * 100).toFixed(0)}%
                              </span>
                            </div>
                            <div className="h-1 bg-slate-950 rounded overflow-hidden">
                              <div
                                className={`h-full ${CATEGORY_STYLES[cls].bar}`}
                                style={{ width: `${Math.min(100, prob * 100)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400 font-mono tabular-nums text-[11px]">
                      <span>Volume: {item.trafficVolume.toFixed(0)} veh</span>
                      <span>Speed: {item.averageSpeed.toFixed(1)} km/h</span>
                      <span>Density: {item.vehicleDensity.toFixed(1)} veh/km</span>
                      <span>Queue: {item.queueLength.toFixed(1)} veh</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Classification History Table */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100">
            DNN Classification History
          </h3>
          <span className="text-xs font-mono text-slate-400">
            {filteredHistory.length} intervals
          </span>
        </div>

        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800 sticky top-0">
              <tr>
                <th className="px-4 py-2.5 font-medium">Timestamp</th>
                <th className="px-4 py-2.5 font-medium">City</th>
                <th className="px-4 py-2.5 font-medium">Junction</th>
                <th className="px-4 py-2.5 font-medium text-right">Volume</th>
                <th className="px-4 py-2.5 font-medium text-right">Speed</th>
                <th className="px-4 py-2.5 font-medium text-right">Density</th>
                <th className="px-4 py-2.5 font-medium text-right">Queue</th>
                <th className="px-4 py-2.5 font-medium text-right">Class</th>
                <th className="px-4 py-2.5 font-medium text-right">Confidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
              {filteredHistory.slice(0, 25).map((row) => {
                const st = CATEGORY_STYLES[row.congestionLevel] || CATEGORY_STYLES.MODERATE;
                return (
                  <tr key={row.eventId} className="hover:bg-slate-800/30">
                    <td className="px-4 py-2 text-slate-300">
                      {new Date(row.observedAt).toLocaleTimeString()}
                    </td>
                    <td className="px-4 py-2 font-sans text-slate-300">{row.city}</td>
                    <td className="px-4 py-2 text-slate-200">{row.junctionId}</td>
                    <td className="px-4 py-2 text-right text-slate-300">
                      {row.trafficVolume.toFixed(1)}
                    </td>
                    <td className="px-4 py-2 text-right text-sky-400">
                      {row.averageSpeed.toFixed(1)} km/h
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
