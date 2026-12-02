import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Layers, MapPin, Navigation } from 'lucide-react';
import type {
  CongestionCategory,
  CongestionRecord,
  CorridorObservation,
  PredictionRecord,
  TrafficEvent,
} from '../types/traffic';

interface TrafficMapProps {
  events: TrafficEvent[];
  selectedState: string;
  onSelectState?: (state: 'All' | 'Karnataka' | 'Delhi' | 'Maharashtra') => void;
  servedBy: string | null;
  failoverUsed: boolean;
  latestPerJunction: CongestionRecord[];
  predictions: PredictionRecord[];
  corridors: Record<string, CorridorObservation[]>;
  expanded?: boolean;
}

interface JunctionGeo {
  junctionId: string;
  city: string;
  state: 'Karnataka' | 'Delhi' | 'Maharashtra';
  region: string;
  lat: number;
  lon: number;
  corridorName: string;
  roads: Array<{
    name: string;
    coords: Array<[number, number]>;
  }>;
}

const JUNCTION_GEO: JunctionGeo[] = [
  {
    junctionId: 'BLR-CORR-01',
    city: 'Bengaluru',
    state: 'Karnataka',
    region: 'SOUTH',
    lat: 12.9716,
    lon: 77.5946,
    corridorName: 'MG Road – Silk Board – Hebbal Corridor',
    roads: [
      {
        name: 'Hosur Rd / Silk Board – MG Road',
        coords: [
          [12.9172, 77.6228],
          [12.9352, 77.6145],
          [12.9554, 77.6032],
          [12.9716, 77.5946],
        ],
      },
      {
        name: 'Bellary Rd / MG Road – Hebbal',
        coords: [
          [12.9716, 77.5946],
          [12.9985, 77.5920],
          [13.0358, 77.5970],
        ],
      },
      {
        name: 'Old Airport Rd / Marathahalli – MG Road',
        coords: [
          [12.9562, 77.7019],
          [12.9610, 77.6480],
          [12.9716, 77.5946],
        ],
      },
    ],
  },
  {
    junctionId: 'DEL-CORR-01',
    city: 'Delhi',
    state: 'Delhi',
    region: 'NORTH',
    lat: 28.6315,
    lon: 77.2167,
    corridorName: 'Connaught Place – Ring Road – Dwarka Link',
    roads: [
      {
        name: 'Aurobindo Marg / AIIMS – Connaught Place',
        coords: [
          [28.5672, 77.2100],
          [28.5980, 77.2145],
          [28.6315, 77.2167],
        ],
      },
      {
        name: 'Ring Rd North / CP – Kashmere Gate',
        coords: [
          [28.6315, 77.2167],
          [28.6502, 77.2235],
          [28.6692, 77.2290],
        ],
      },
      {
        name: 'NH-48 / Dwarka Link – Connaught Place',
        coords: [
          [28.5921, 77.0460],
          [28.6139, 77.1350],
          [28.6315, 77.2167],
        ],
      },
    ],
  },
  {
    junctionId: 'MUM-CORR-01',
    city: 'Mumbai',
    state: 'Maharashtra',
    region: 'WEST',
    lat: 19.0760,
    lon: 72.8777,
    corridorName: 'Western Express Hwy – BKC – Colaba Corridor',
    roads: [
      {
        name: 'Dr Annie Besant Rd / Colaba – Dadar',
        coords: [
          [18.9220, 72.8347],
          [18.9720, 72.8295],
          [19.0178, 72.8478],
        ],
      },
      {
        name: 'BKC – Sion – Kurla Arterial',
        coords: [
          [19.0178, 72.8478],
          [19.0544, 72.8615],
          [19.0760, 72.8777],
        ],
      },
      {
        name: 'Western Express Hwy / BKC – Goregaon',
        coords: [
          [19.0760, 72.8777],
          [19.1197, 72.8555],
          [19.1663, 72.8526],
        ],
      },
    ],
  },
];

// Simplified India coastline polygon for local vector GIS fallback (lon, lat pairs)
const INDIA_OUTLINE_COORDS: Array<[number, number]> = [
  [23.5, 68.2],
  [21.5, 69.5],
  [20.2, 72.7],
  [19.0, 72.8],
  [16.0, 73.5],
  [13.0, 74.8],
  [8.1, 77.5],
  [10.2, 79.8],
  [13.1, 80.3],
  [16.5, 82.2],
  [20.5, 86.9],
  [22.0, 88.8],
  [26.5, 89.8],
  [27.8, 88.2],
  [27.5, 84.5],
  [29.5, 80.5],
  [32.5, 77.2],
  [34.2, 74.8],
  [31.5, 74.5],
  [28.0, 70.5],
  [24.5, 68.8],
  [23.5, 68.2],
];

const CATEGORY_COLOR: Record<CongestionCategory, string> = {
  LOW: '#22c55e',
  MODERATE: '#eab308',
  HIGH: '#f97316',
  SEVERE: '#ef4444',
};

const CATEGORY_TEXT_CLASS: Record<CongestionCategory, string> = {
  LOW: 'text-emerald-400',
  MODERATE: 'text-yellow-400',
  HIGH: 'text-orange-400',
  SEVERE: 'text-rose-400',
};

function getCongestionColorFromPct(pct: number): string {
  if (pct >= 75) return CATEGORY_COLOR.SEVERE;
  if (pct >= 55) return CATEGORY_COLOR.HIGH;
  if (pct >= 30) return CATEGORY_COLOR.MODERATE;
  return CATEGORY_COLOR.LOW;
}

export const TrafficMap: React.FC<TrafficMapProps> = ({
  events,
  selectedState,
  onSelectState,
  servedBy,
  failoverUsed,
  latestPerJunction,
  predictions,
  corridors,
  expanded = false,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const roadLayerRef = useRef<L.LayerGroup | null>(null);
  const vehicleLayerRef = useRef<L.LayerGroup | null>(null);
  const junctionLayerRef = useRef<L.LayerGroup | null>(null);

  const [selectedJunctionId, setSelectedJunctionId] = useState<string>('BLR-CORR-01');
  const [tilesOffline, setTilesOffline] = useState(false);
  const [forceVectorMode, setForceVectorMode] = useState(false);
  const [showVehicles, setShowVehicles] = useState(true);

  const useVectorFallback = tilesOffline || forceVectorMode;

  // Keep selected junction synced when filtering by state
  useEffect(() => {
    if (selectedState !== 'All') {
      const match = JUNCTION_GEO.find((j) => j.state === selectedState);
      if (match) setSelectedJunctionId(match.junctionId);
    }
  }, [selectedState]);

  const visibleEvents = useMemo(() => {
    const filtered =
      selectedState === 'All'
        ? events
        : events.filter((e) => e.state.toLowerCase() === selectedState.toLowerCase());
    return filtered.slice(0, 120);
  }, [events, selectedState]);

  const junctionMetrics = useMemo(() => {
    return JUNCTION_GEO.map((geo) => {
      const cong = latestPerJunction.find((c) => c.junctionId === geo.junctionId);
      const pred = predictions.find((p) => p.junctionId === geo.junctionId);
      const obsList = corridors[geo.junctionId] || [];
      const latestObs = obsList[obsList.length - 1];
      const activeSignals = events.filter((e) => e.junctionId === geo.junctionId).length;
      const category: CongestionCategory = cong?.congestionLevel ?? 'MODERATE';
      return {
        geo,
        category,
        color: CATEGORY_COLOR[category],
        confidence: cong?.confidence ?? null,
        trafficVolume: cong?.trafficVolume ?? latestObs?.traffic_volume ?? 0,
        averageSpeed: cong?.averageSpeed ?? latestObs?.average_speed ?? 0,
        vehicleDensity: cong?.vehicleDensity ?? latestObs?.vehicle_density ?? 0,
        queueLength: cong?.queueLength ?? latestObs?.queue_length ?? 0,
        predictedVolume: pred?.predictedVolume ?? null,
        activeSignals,
      };
    });
  }, [latestPerJunction, predictions, corridors, events]);

  const selectedDetail =
    junctionMetrics.find((m) => m.geo.junctionId === selectedJunctionId) || junctionMetrics[0];

  // Initialize Leaflet Map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [21.15, 76.5],
      zoom: 5,
      zoomControl: true,
      attributionControl: true,
    });

    let tileErrors = 0;
    const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    });

    tileLayer.on('tileerror', () => {
      tileErrors += 1;
      if (tileErrors >= 4) {
        setTilesOffline(true);
      }
    });

    tileLayer.on('tileload', () => {
      tileErrors = 0;
      setTilesOffline(false);
    });

    tileLayer.addTo(map);

    const roadGroup = L.layerGroup().addTo(map);
    const vehicleGroup = L.layerGroup().addTo(map);
    const junctionGroup = L.layerGroup().addTo(map);

    mapRef.current = map;
    tileLayerRef.current = tileLayer;
    roadLayerRef.current = roadGroup;
    vehicleLayerRef.current = vehicleGroup;
    junctionLayerRef.current = junctionGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      roadLayerRef.current = null;
      vehicleLayerRef.current = null;
      junctionLayerRef.current = null;
    };
  }, []);

  // Toggle OSM tile visibility when switching between OpenStreetMap and Vector Fallback
  useEffect(() => {
    const map = mapRef.current;
    const tileLayer = tileLayerRef.current;
    if (!map || !tileLayer) return;
    if (useVectorFallback) {
      if (map.hasLayer(tileLayer)) map.removeLayer(tileLayer);
    } else if (!map.hasLayer(tileLayer)) {
      tileLayer.addTo(map);
    }
  }, [useVectorFallback]);

  // Fit bounds or pan smoothly when city/state filter changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (selectedState === 'All') {
      map.fitBounds(
        [
          [12.85, 72.75],
          [28.72, 77.75],
        ],
        { padding: [36, 36], animate: true }
      );
    } else {
      const geo = JUNCTION_GEO.find((j) => j.state === selectedState);
      if (geo) {
        map.setView([geo.lat, geo.lon], 12, { animate: true });
      }
    }
    setTimeout(() => map.invalidateSize(), 80);
  }, [selectedState, expanded]);

  // Render road corridor overlays, junction markers, and vehicle positions on Leaflet
  useEffect(() => {
    const roadGroup = roadLayerRef.current;
    const vehicleGroup = vehicleLayerRef.current;
    const junctionGroup = junctionLayerRef.current;
    if (!roadGroup || !vehicleGroup || !junctionGroup) return;

    roadGroup.clearLayers();
    vehicleGroup.clearLayers();
    junctionGroup.clearLayers();

    if (useVectorFallback) {
      L.polygon(INDIA_OUTLINE_COORDS, {
        color: '#1e293b',
        weight: 1.5,
        fillColor: '#0f172a',
        fillOpacity: 0.7,
        interactive: false,
      }).addTo(roadGroup);
    }

    for (const item of junctionMetrics) {
      const isSelected = item.geo.junctionId === selectedJunctionId;
      for (const road of item.geo.roads) {
        L.polyline(road.coords, {
          color: item.color,
          weight: isSelected ? 5 : 3.5,
          opacity: 0.85,
        })
          .bindTooltip(`${road.name} · ${item.category} (${Math.round(item.averageSpeed)} km/h)`, {
            className: 'traffic-leaflet-tooltip',
          })
          .addTo(roadGroup);
      }

      // Outer coverage ring
      L.circleMarker([item.geo.lat, item.geo.lon], {
        radius: isSelected ? 18 : 14,
        color: item.color,
        weight: isSelected ? 2 : 1.2,
        fillColor: item.color,
        fillOpacity: isSelected ? 0.22 : 0.1,
      }).addTo(junctionGroup);

      // Core junction marker
      const marker = L.circleMarker([item.geo.lat, item.geo.lon], {
        radius: isSelected ? 8.5 : 7,
        color: '#090e1a',
        weight: 2,
        fillColor: item.color,
        fillOpacity: 1,
      }).addTo(junctionGroup);

      marker.bindTooltip(
        `${item.geo.junctionId} · ${item.geo.city} (${item.geo.region}) — ${item.category}`,
        {
          direction: 'top',
          offset: [0, -8],
          className: 'traffic-leaflet-tooltip',
        }
      );

      marker.on('click', () => {
        setSelectedJunctionId(item.geo.junctionId);
        if (mapRef.current && selectedState === 'All') {
          mapRef.current.setView([item.geo.lat, item.geo.lon], 12, { animate: true });
        }
      });
    }

    if (showVehicles) {
      for (const ev of visibleEvents) {
        const vColor = getCongestionColorFromPct(ev.congestionLevel);
        L.circleMarker([ev.latitude, ev.longitude], {
          radius: 3.2,
          color: '#020617',
          weight: 0.7,
          fillColor: vColor,
          fillOpacity: 0.88,
        })
          .bindTooltip(
            `${ev.vehicleId} · ${ev.city} · ${ev.speed} km/h · ${ev.congestionCategory}`,
            { className: 'traffic-leaflet-tooltip' }
          )
          .addTo(vehicleGroup);
      }
    }
  }, [junctionMetrics, visibleEvents, selectedJunctionId, showVehicles, useVectorFallback, selectedState]);

  const mapHeightClass = expanded ? 'h-[560px]' : 'h-[430px]';

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-xl overflow-hidden flex flex-col">
      {/* Map Toolbar */}
      <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-100">
              Regional GIS Corridor &amp; Junction Map
            </h2>
            <span className="text-xs text-slate-500">·</span>
            <span className="text-xs text-slate-400">
              Simulated road corridors ({visibleEvents.length} vehicle signals)
            </span>
          </div>
          {servedBy && (
            <p className="text-xs text-slate-400 mt-0.5">
              Routed via <span className="font-mono text-sky-400">{servedBy}</span>
              {failoverUsed && <span className="text-amber-300 ml-1.5">(Failover Active)</span>}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onSelectState && (
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg p-0.5 text-xs">
              {(['All', 'Karnataka', 'Delhi', 'Maharashtra'] as const).map((st) => {
                const label =
                  st === 'All'
                    ? 'All Cities'
                    : st === 'Karnataka'
                      ? 'Bengaluru'
                      : st === 'Maharashtra'
                        ? 'Mumbai'
                        : 'Delhi';
                return (
                  <button
                    key={st}
                    onClick={() => onSelectState(st)}
                    className={`px-2.5 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                      selectedState === st
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          <button
            onClick={() => setShowVehicles((v) => !v)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
              showVehicles
                ? 'bg-slate-800 text-slate-100 border-slate-700'
                : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
            }`}
          >
            <Navigation className="w-3.5 h-3.5" />
            {showVehicles ? 'Vehicles: On' : 'Vehicles: Off'}
          </button>

          <button
            onClick={() => setForceVectorMode((m) => !m)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-950 border border-slate-800 text-slate-300 hover:text-white whitespace-nowrap shrink-0 transition-colors"
          >
            <Layers className="w-3.5 h-3.5" />
            {useVectorFallback ? 'Vector Basemap' : 'OpenStreetMap'}
          </button>
        </div>
      </div>

      {/* Main Map Viewport + Selected Junction Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div className={`${expanded ? 'lg:col-span-8' : 'lg:col-span-8'} relative`}>
          <div ref={mapContainerRef} className={`w-full ${mapHeightClass} traffic-leaflet-container z-0`} />

          {/* Map Legend Bar */}
          <div className="px-4 py-2 bg-slate-950/90 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> LOW (Normal)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-yellow-500 inline-block" /> MODERATE
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-orange-500 inline-block" /> HIGH
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" /> SEVERE
              </span>
            </div>
            <span className="text-[11px] text-slate-500">
              {tilesOffline ? 'Offline GIS vector fallback active · ' : ''}
              Synthetic coordinates along city arterial corridors
            </span>
          </div>
        </div>

        {/* Selected Junction Details Panel */}
        <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-950/60 p-4 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs text-sky-400 font-medium">
                  <MapPin className="w-3.5 h-3.5" />
                  Selected Junction
                </div>
                <h3 className="text-base font-semibold font-mono text-slate-50 mt-0.5">
                  {selectedDetail.geo.junctionId}
                </h3>
                <p className="text-xs text-slate-400">
                  {selectedDetail.geo.city} · {selectedDetail.geo.region} Grid
                </p>
              </div>
              <span
                className={`text-xs font-mono font-semibold ${CATEGORY_TEXT_CLASS[selectedDetail.category]}`}
              >
                {selectedDetail.category}
              </span>
            </div>

            {/* Junction Selector Tabs */}
            <div className="grid grid-cols-3 gap-1 bg-slate-900 border border-slate-800 rounded-lg p-1 text-xs">
              {junctionMetrics.map((m) => (
                <button
                  key={m.geo.junctionId}
                  onClick={() => {
                    setSelectedJunctionId(m.geo.junctionId);
                    if (mapRef.current) {
                      mapRef.current.setView([m.geo.lat, m.geo.lon], 12, { animate: true });
                    }
                  }}
                  className={`py-1.5 px-2 rounded-md font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors ${
                    selectedJunctionId === m.geo.junctionId
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {m.geo.city}
                </button>
              ))}
            </div>

            {/* Junction Telemetry Metrics */}
            <div className="divide-y divide-slate-800/80 border-y border-slate-800 text-xs">
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">Coordinates</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {selectedDetail.geo.lat.toFixed(4)}° N, {selectedDetail.geo.lon.toFixed(4)}° E
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">Vehicle Count (5-min / Live)</span>
                <span className="font-mono tabular-nums text-slate-100 font-semibold">
                  {Math.round(selectedDetail.trafficVolume)} veh / {selectedDetail.activeSignals}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">Average Speed</span>
                <span className="font-mono tabular-nums text-sky-400">
                  {selectedDetail.averageSpeed.toFixed(1)} km/h
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">Vehicle Density</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {selectedDetail.vehicleDensity.toFixed(1)} veh/km
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">Queue Length</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {selectedDetail.queueLength.toFixed(1)} veh
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">DNN Classification</span>
                <span className={`font-mono font-semibold ${CATEGORY_TEXT_CLASS[selectedDetail.category]}`}>
                  {selectedDetail.category}
                  {selectedDetail.confidence !== null
                    ? ` (${(selectedDetail.confidence * 100).toFixed(0)}%)`
                    : ''}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-400">LSTM Forecast (+5 min)</span>
                <span className="font-mono tabular-nums text-amber-400 font-semibold">
                  {selectedDetail.predictedVolume !== null
                    ? `${Math.round(selectedDetail.predictedVolume)} veh`
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500">
            Corridor: <span className="text-slate-300">{selectedDetail.geo.corridorName}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
