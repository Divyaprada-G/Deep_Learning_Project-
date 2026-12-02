import React, { useMemo, useState } from 'react';
import type { TrafficEvent } from '../types/traffic';

interface TrafficMapProps {
  events: TrafficEvent[];
  selectedState: string;
  servedBy: string | null;
  failoverUsed: boolean;
}

const REGION_CENTERS: Record<string, { lat: number; lon: number; label: string }> = {
  Karnataka: { lat: 12.9716, lon: 77.5946, label: 'Bengaluru Metro Grid (SOUTH)' },
  Delhi: { lat: 28.7041, lon: 77.1025, label: 'Delhi NCR Grid (NORTH)' },
  Maharashtra: { lat: 19.0760, lon: 72.8777, label: 'Mumbai Coastal Grid (WEST)' },
};

export const TrafficMap: React.FC<TrafficMapProps> = ({
  events,
  selectedState,
  servedBy,
  failoverUsed,
}) => {
  const [hovered, setHovered] = useState<TrafficEvent | null>(null);

  const visibleEvents = useMemo(() => {
    const filtered =
      selectedState === 'All'
        ? events
        : events.filter((e) => e.state.toLowerCase() === selectedState.toLowerCase());
    return filtered.slice(0, 140);
  }, [events, selectedState]);

  const points = useMemo(() => {
    const width = 760;
    const height = 320;

    if (selectedState !== 'All' && REGION_CENTERS[selectedState]) {
      const center = REGION_CENTERS[selectedState];
      const span = 0.14;
      return visibleEvents.map((ev) => {
        const x = ((ev.longitude - (center.lon - span / 2)) / span) * (width - 80) + 40;
        const y =
          height - (((ev.latitude - (center.lat - span / 2)) / span) * (height - 60) + 30);
        return {
          ev,
          x: Math.max(20, Math.min(width - 20, x)),
          y: Math.max(20, Math.min(height - 20, y)),
        };
      });
    }

    // All-India regional cluster layout (Bengaluru / Delhi / Mumbai hubs)
    const hubs: Record<string, { cx: number; cy: number; lat: number; lon: number }> = {
      Karnataka: { cx: 210, cy: 235, lat: 12.9716, lon: 77.5946 },
      Delhi: { cx: 380, cy: 85, lat: 28.7041, lon: 77.1025 },
      Maharashtra: { cx: 560, cy: 190, lat: 19.0760, lon: 72.8777 },
    };

    return visibleEvents.map((ev) => {
      const hub = hubs[ev.state] || hubs.Karnataka;
      const dx = (ev.longitude - hub.lon) * 1400;
      const dy = -(ev.latitude - hub.lat) * 1400;
      return {
        ev,
        x: Math.max(24, Math.min(width - 24, hub.cx + dx)),
        y: Math.max(24, Math.min(height - 24, hub.cy + dy)),
      };
    });
  }, [visibleEvents, selectedState]);

  const getDotColor = (congestion: number) => {
    if (congestion >= 70) return '#f43f5e';
    if (congestion >= 35) return '#f59e0b';
    return '#10b981';
  };

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-xl overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            {selectedState === 'All'
              ? 'Geo-Distributed Vehicle Telemetry Grid'
              : REGION_CENTERS[selectedState]?.label || `${selectedState} Telemetry Grid`}
          </h2>
          <p className="text-xs text-slate-400">
            Showing {points.length} active vehicle signals
            {servedBy && (
              <span className="ml-2 text-slate-300">
                • Routed via <span className="font-mono text-sky-400">{servedBy}</span>
                {failoverUsed && (
                  <span className="ml-1.5 px-1.5 py-0.5 text-[10px] font-medium bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded">
                    FAILOVER ACTIVE
                  </span>
                )}
              </span>
            )}
          </p>
        </div>

        <div className="flex items-center gap-3 text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Clear (&lt;35%)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500" /> Moderate (35-69%)
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-500" /> Bottleneck (&ge;70%)
          </span>
        </div>
      </div>

      <div className="relative bg-slate-950/80 p-2">
        <svg viewBox="0 0 760 320" className="w-full h-72 select-none">
          <defs>
            <pattern id="grid" width="38" height="32" patternUnits="userSpaceOnUse">
              <path
                d="M 38 0 L 0 0 0 32"
                fill="none"
                stroke="rgba(51, 65, 85, 0.35)"
                strokeWidth="0.75"
              />
            </pattern>
          </defs>
          <rect width="760" height="320" fill="url(#grid)" />

          {selectedState === 'All' && (
            <g className="text-[11px] fill-slate-400 font-medium">
              <line
                x1="210"
                y1="235"
                x2="380"
                y2="85"
                stroke="rgba(56, 189, 248, 0.25)"
                strokeDasharray="4 4"
                strokeWidth="1.5"
              />
              <line
                x1="380"
                y1="85"
                x2="560"
                y2="190"
                stroke="rgba(56, 189, 248, 0.25)"
                strokeDasharray="4 4"
                strokeWidth="1.5"
              />
              <circle cx="210" cy="235" r="58" fill="rgba(16,185,129,0.05)" stroke="rgba(16,185,129,0.25)" />
              <text x="210" y="306" textAnchor="middle">Bengaluru (server-blr)</text>

              <circle cx="380" cy="85" r="52" fill="rgba(56,189,248,0.05)" stroke="rgba(56,189,248,0.25)" />
              <text x="380" y="24" textAnchor="middle">Delhi (server-del)</text>

              <circle cx="560" cy="190" r="52" fill="rgba(168,85,247,0.05)" stroke="rgba(168,85,247,0.25)" />
              <text x="560" y="256" textAnchor="middle">Mumbai (server-mum)</text>
            </g>
          )}

          {points.map(({ ev, x, y }) => {
            const color = getDotColor(ev.congestionLevel);
            const isHovered = hovered?.eventId === ev.eventId;
            return (
              <g
                key={ev.eventId}
                onMouseEnter={() => setHovered(ev)}
                onMouseLeave={() => setHovered(null)}
                className="cursor-pointer"
              >
                {ev.congestionLevel >= 70 && (
                  <circle cx={x} cy={y} r={9} fill={color} opacity={0.18} />
                )}
                <circle
                  cx={x}
                  cy={y}
                  r={isHovered ? 5.5 : 3.5}
                  fill={color}
                  stroke="#020617"
                  strokeWidth="1"
                />
              </g>
            );
          })}
        </svg>

        {hovered && (
          <div className="absolute bottom-4 left-4 bg-slate-900/95 border border-slate-700 rounded-lg px-3 py-2 text-xs shadow-xl pointer-events-none">
            <div className="font-mono font-semibold text-slate-100">{hovered.vehicleId}</div>
            <div className="text-slate-400">
              {hovered.city}, {hovered.state} ({hovered.region})
            </div>
            <div className="mt-1 flex items-center gap-3">
              <span className="text-sky-400">{hovered.speed} km/h</span>
              <span
                className={
                  hovered.congestionLevel >= 70
                    ? 'text-rose-400'
                    : hovered.congestionLevel >= 35
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }
              >
                {hovered.congestionLevel}% congestion
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
