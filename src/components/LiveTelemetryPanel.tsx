import React, { useMemo, useState } from 'react';
import { ArrowDownUp, Pause, Play, Search } from 'lucide-react';
import type { CongestionCategory, TrafficEvent } from '../types/traffic';

interface LiveTelemetryPanelProps {
  events: TrafficEvent[];
  wsConnected: boolean;
}

type SortKey =
  | 'timestamp'
  | 'vehicleId'
  | 'city'
  | 'junctionId'
  | 'trafficVolume'
  | 'speed'
  | 'vehicleDensity'
  | 'queueLength'
  | 'congestionLevel';

const CONGESTION_CLASS: Record<CongestionCategory, string> = {
  LOW: 'text-emerald-400',
  MODERATE: 'text-yellow-400',
  HIGH: 'text-orange-400',
  SEVERE: 'text-rose-400',
};

const PAGE_SIZE = 15;

export const LiveTelemetryPanel: React.FC<LiveTelemetryPanelProps> = ({
  events,
  wsConnected,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [cityFilter, setCityFilter] = useState('All');
  const [junctionFilter, setJunctionFilter] = useState('All');
  const [congestionFilter, setCongestionFilter] = useState('All');
  const [sortKey, setSortKey] = useState<SortKey>('timestamp');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [paused, setPaused] = useState(false);
  const [frozenEvents, setFrozenEvents] = useState<TrafficEvent[]>([]);

  const activeEvents = paused ? frozenEvents : events;

  const togglePause = () => {
    if (!paused) {
      setFrozenEvents(events);
      setPaused(true);
    } else {
      setPaused(false);
    }
  };

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
    setPage(1);
  };

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = activeEvents.filter((ev) => {
      if (cityFilter !== 'All' && ev.city !== cityFilter) return false;
      if (junctionFilter !== 'All' && ev.junctionId !== junctionFilter) return false;
      if (congestionFilter !== 'All' && ev.congestionCategory !== congestionFilter) return false;
      if (
        q &&
        !ev.vehicleId.toLowerCase().includes(q) &&
        !ev.city.toLowerCase().includes(q) &&
        !ev.junctionId.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [activeEvents, searchQuery, cityFilter, junctionFilter, congestionFilter, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filteredAndSorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <section className="space-y-4">
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-50">
              Live Simulated Vehicle Telemetry Stream
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Synthetically generated telemetry events · Stream:{' '}
              <span className={wsConnected && !paused ? 'text-emerald-400' : 'text-amber-400'}>
                {paused ? 'Paused' : wsConnected ? 'Streaming Live' : 'Reconnecting'}
              </span>
            </p>
          </div>

          <button
            onClick={togglePause}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-slate-950 border border-slate-800 text-slate-200 hover:border-slate-700 whitespace-nowrap shrink-0 transition-colors"
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {paused ? 'Resume Stream' : 'Pause Stream'}
          </button>
        </div>

        {/* Search & Filter Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search Vehicle ID, City, Junction..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
            />
          </div>

          <select
            value={cityFilter}
            onChange={(e) => {
              setCityFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter telemetry by city"
            className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500"
          >
            <option value="All">All Cities</option>
            <option value="Bengaluru">Bengaluru</option>
            <option value="Delhi">Delhi</option>
            <option value="Mumbai">Mumbai</option>
          </select>

          <select
            value={junctionFilter}
            onChange={(e) => {
              setJunctionFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter telemetry by junction"
            className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 font-mono focus:outline-none focus:border-sky-500"
          >
            <option value="All">All Junctions</option>
            <option value="BLR-CORR-01">BLR-CORR-01</option>
            <option value="DEL-CORR-01">DEL-CORR-01</option>
            <option value="MUM-CORR-01">MUM-CORR-01</option>
          </select>

          <select
            value={congestionFilter}
            onChange={(e) => {
              setCongestionFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter telemetry by congestion level"
            className="px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-200 focus:outline-none focus:border-sky-500"
          >
            <option value="All">All Congestion Levels</option>
            <option value="LOW">LOW</option>
            <option value="MODERATE">MODERATE</option>
            <option value="HIGH">HIGH</option>
            <option value="SEVERE">SEVERE</option>
          </select>
        </div>

        {/* Telemetry Table */}
        <div className="overflow-x-auto border border-slate-800 rounded-lg">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/90 text-slate-400 border-b border-slate-800">
              <tr>
                {(
                  [
                    { key: 'vehicleId', label: 'Vehicle ID', align: 'left' },
                    { key: 'city', label: 'City', align: 'left' },
                    { key: 'junctionId', label: 'Junction ID', align: 'left' },
                    { key: 'timestamp', label: 'Timestamp', align: 'left' },
                    { key: 'trafficVolume', label: 'Traffic Volume', align: 'right' },
                    { key: 'speed', label: 'Avg Speed', align: 'right' },
                    { key: 'vehicleDensity', label: 'Density', align: 'right' },
                    { key: 'queueLength', label: 'Queue Length', align: 'right' },
                    { key: 'congestionLevel', label: 'Congestion Level', align: 'right' },
                  ] as const
                ).map((col) => (
                  <th key={col.key} className={`px-3.5 py-2.5 font-medium text-${col.align}`}>
                    <button
                      type="button"
                      onClick={() => handleSort(col.key)}
                      className={`inline-flex items-center gap-1 hover:text-slate-100 whitespace-nowrap ${
                        sortKey === col.key ? 'text-sky-400' : ''
                      }`}
                    >
                      <span>{col.label}</span>
                      <ArrowDownUp className="w-3 h-3 opacity-70" />
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
              {pagedRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center font-sans text-slate-400">
                    No simulated telemetry records match the active filters.
                  </td>
                </tr>
              ) : (
                pagedRows.map((ev) => (
                  <tr key={ev.eventId} className="hover:bg-slate-800/35">
                    <td className="px-3.5 py-2.5 text-slate-100">{ev.vehicleId}</td>
                    <td className="px-3.5 py-2.5 font-sans text-slate-300">{ev.city}</td>
                    <td className="px-3.5 py-2.5 text-slate-300">{ev.junctionId}</td>
                    <td className="px-3.5 py-2.5 text-slate-400">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </td>
                    <td className="px-3.5 py-2.5 text-right text-slate-200">
                      {ev.trafficVolume.toFixed(1)} veh
                    </td>
                    <td className="px-3.5 py-2.5 text-right text-sky-400">{ev.speed} km/h</td>
                    <td className="px-3.5 py-2.5 text-right text-slate-300">
                      {ev.vehicleDensity.toFixed(1)} veh/km
                    </td>
                    <td className="px-3.5 py-2.5 text-right text-slate-300">
                      {ev.queueLength.toFixed(1)}
                    </td>
                    <td
                      className={`px-3.5 py-2.5 text-right font-semibold ${
                        CONGESTION_CLASS[ev.congestionCategory]
                      }`}
                    >
                      {ev.congestionCategory} ({ev.congestionLevel}%)
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <span className="font-mono tabular-nums">
            Showing {pagedRows.length} of {filteredAndSorted.length} buffered simulated events
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              className="px-3 py-1.5 rounded-md bg-slate-950 border border-slate-800 text-slate-200 disabled:opacity-40 hover:border-slate-700"
            >
              Previous
            </button>
            <span className="font-mono tabular-nums text-slate-300">
              Page {safePage} / {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="px-3 py-1.5 rounded-md bg-slate-950 border border-slate-800 text-slate-200 disabled:opacity-40 hover:border-slate-700"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
