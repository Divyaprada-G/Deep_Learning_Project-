import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Activity,
  AlertTriangle,
  Crosshair,
  Layers,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Server,
  X,
} from 'lucide-react';
import type {
  AiOverview,
  AiServiceHealth,
  AnomalyRecord,
  CongestionCategory,
  CongestionRecord,
  CorridorObservation,
  PredictionRecord,
  ServerStatus,
  TrafficEvent,
} from '../types/traffic';
import {
  INDIA_OUTLINE_COORDS,
  JUNCTION_GEO_DEFS,
  ROAD_CORRIDORS,
  interpolateCorridorPoint,
  type RoadCorridorDef,
} from '../data/corridors';

export type TrafficLayerMode =
  | 'live'
  | 'lstm'
  | 'dnn'
  | 'anomalies'
  | 'density'
  | 'volume';

export type BasemapMode = 'dark-gis' | 'osm-street' | 'satellite' | 'vector';

export type TimelineSlot =
  | 'past-60'
  | 'past-30'
  | 'past-15'
  | 'live'
  | 'future-5'
  | 'future-10'
  | 'future-15';

interface TrafficMapProps {
  events: TrafficEvent[];
  selectedState: 'All' | 'Karnataka' | 'Delhi' | 'Maharashtra';
  onSelectState: (state: 'All' | 'Karnataka' | 'Delhi' | 'Maharashtra') => void;
  servedBy: string | null;
  failoverUsed: boolean;
  latestPerJunction: CongestionRecord[];
  congestionHistory: CongestionRecord[];
  predictions: PredictionRecord[];
  anomalies: AnomalyRecord[];
  anomalyTimeline: AnomalyRecord[];
  corridors: Record<string, CorridorObservation[]>;
  servers: ServerStatus[];
  aiOverview: AiOverview;
  aiHealth: AiServiceHealth;
  wsConnected: boolean;
  onRefresh: () => void;
  onToggleNode: (server: ServerStatus) => Promise<void>;
  onSimulateAnomaly: (junctionId: string) => Promise<void>;
  busyNode: string | null;
  activeNavSlot?: React.ReactNode;
}

const CATEGORY_COLOR: Record<CongestionCategory, string> = {
  LOW: '#22c55e',
  MODERATE: '#eab308',
  HIGH: '#f97316',
  SEVERE: '#ef4444',
};

const CATEGORY_TEXT: Record<CongestionCategory, string> = {
  LOW: 'text-emerald-400',
  MODERATE: 'text-yellow-400',
  HIGH: 'text-orange-400',
  SEVERE: 'text-rose-400',
};

const LAYER_OPTIONS: Array<{ id: TrafficLayerMode; label: string }> = [
  { id: 'live', label: 'Live Traffic' },
  { id: 'lstm', label: 'LSTM Predicted Traffic' },
  { id: 'dnn', label: 'DNN Congestion' },
  { id: 'anomalies', label: 'Autoencoder Anomalies' },
  { id: 'density', label: 'Vehicle Density' },
  { id: 'volume', label: 'Traffic Volume' },
];

const TIMELINE_OPTIONS: Array<{ id: TimelineSlot; label: string }> = [
  { id: 'past-60', label: 'Last 1h' },
  { id: 'past-30', label: 'Last 30m' },
  { id: 'past-15', label: 'Last 15m' },
  { id: 'live', label: 'Live' },
  { id: 'future-5', label: '+5 min' },
  { id: 'future-10', label: '+10 min' },
  { id: 'future-15', label: '+15 min' },
];

function classifyByScore(density: number, speed: number, queue: number): CongestionCategory {
  const score =
    Math.min(density / 80, 1.2) * 0.5 +
    Math.max(0, (70 - speed) / 65) * 0.35 +
    Math.min(queue / 45, 1.2) * 0.15;
  if (score < 0.28 && speed >= 45 && density <= 24) return 'LOW';
  if (score < 0.52) return 'MODERATE';
  if (score < 0.76) return 'HIGH';
  return 'SEVERE';
}

function classifyByVolume(volume: number, speed: number): CongestionCategory {
  if (volume >= 320 || speed < 22) return 'SEVERE';
  if (volume >= 245 || speed < 34) return 'HIGH';
  if (volume >= 165 || speed < 48) return 'MODERATE';
  return 'LOW';
}

function colorForDensity(density: number): string {
  if (density >= 65) return CATEGORY_COLOR.SEVERE;
  if (density >= 45) return CATEGORY_COLOR.HIGH;
  if (density >= 26) return CATEGORY_COLOR.MODERATE;
  return CATEGORY_COLOR.LOW;
}

interface CorridorSimVehicle {
  id: string;
  corridorId: string;
  junctionId: string;
  city: string;
  type: 'CAR' | 'BUS' | 'TRUCK' | 'MOTORBIKE';
  progress: number;
  direction: 1 | -1;
}

function buildDeterministicFleet(): CorridorSimVehicle[] {
  const types: CorridorSimVehicle['type'][] = [
    'CAR',
    'CAR',
    'MOTORBIKE',
    'CAR',
    'BUS',
    'TRUCK',
    'CAR',
    'MOTORBIKE',
  ];
  const fleet: CorridorSimVehicle[] = [];
  ROAD_CORRIDORS.forEach((corr, cIdx) => {
    const prefix = corr.city === 'Bengaluru' ? 'KA' : corr.city === 'Delhi' ? 'DL' : 'MH';
    for (let i = 0; i < 8; i++) {
      fleet.push({
        id: `${prefix}-0${(cIdx % 9) + 1}-${1100 + cIdx * 37 + i * 113}`,
        corridorId: corr.id,
        junctionId: corr.junctionId,
        city: corr.city,
        type: types[i % types.length],
        progress: (i * 0.125 + (cIdx % 3) * 0.04) % 1,
        direction: i % 2 === 0 ? 1 : -1,
      });
    }
  });
  return fleet;
}

export const TrafficMap: React.FC<TrafficMapProps> = ({
  events,
  selectedState,
  onSelectState,
  servedBy,
  failoverUsed,
  latestPerJunction,
  congestionHistory,
  predictions,
  anomalies,
  anomalyTimeline,
  corridors,
  servers,
  aiOverview,
  aiHealth,
  wsConnected,
  onRefresh,
  onToggleNode,
  onSimulateAnomaly,
  busyNode,
  activeNavSlot,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const vectorLayerRef = useRef<L.LayerGroup | null>(null);
  const roadLayerRef = useRef<L.LayerGroup | null>(null);
  const junctionLayerRef = useRef<L.LayerGroup | null>(null);
  const vehicleLayerRef = useRef<L.LayerGroup | null>(null);
  const anomalyLayerRef = useRef<L.LayerGroup | null>(null);

  const [activeLayer, setActiveLayer] = useState<TrafficLayerMode>('live');
  const [basemap, setBasemap] = useState<BasemapMode>('dark-gis');
  const [tilesOffline, setTilesOffline] = useState(false);
  const [timeline, setTimeline] = useState<TimelineSlot>('live');
  const [mapZoom, setMapZoom] = useState<number>(5);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lon: number }>({
    lat: 21.15,
    lon: 76.5,
  });
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedJunctionId, setSelectedJunctionId] = useState<string | null>(null);
  const [selectedCorridorId, setSelectedCorridorId] = useState<string | null>(null);
  const [selectedAnomalyId, setSelectedAnomalyId] = useState<string | null>(null);
  const [showLayerMenu, setShowLayerMenu] = useState(true);
  const [simulatingAnomaly, setSimulatingAnomaly] = useState(false);

  const [horizonPredictions, setHorizonPredictions] = useState<
    Record<string, PredictionRecord>
  >({});
  const [fleetTick, setFleetTick] = useState(0);
  const fleetRef = useRef<CorridorSimVehicle[]>(buildDeterministicFleet());

  const effectiveBasemap: BasemapMode = tilesOffline ? 'vector' : basemap;
  const futureHorizonSteps: 1 | 2 | 3 =
    timeline === 'future-15' ? 3 : timeline === 'future-10' ? 2 : 1;
  const isFutureTimeline =
    timeline === 'future-5' || timeline === 'future-10' || timeline === 'future-15';
  const isPredictionView = activeLayer === 'lstm' || isFutureTimeline;

  // Fetch real LSTM multi-horizon predictions from backend when future timeline or LSTM layer is active
  useEffect(() => {
    if (!isPredictionView) return;
    let cancelled = false;
    const fetchAllHorizons = async () => {
      try {
        const results = await Promise.all(
          JUNCTION_GEO_DEFS.map(async (j) => {
            const res = await fetch('/api/ai/predict', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                junctionId: j.junctionId,
                horizon: futureHorizonSteps,
              }),
            });
            if (!res.ok) return null;
            const data = (await res.json()) as PredictionRecord;
            return [j.junctionId, data] as const;
          })
        );
        if (cancelled) return;
        const next: Record<string, PredictionRecord> = {};
        for (const entry of results) {
          if (entry) next[entry[0]] = entry[1];
        }
        setHorizonPredictions(next);
      } catch {
        // Keep last valid predictions
      }
    };
    void fetchAllHorizons();
    return () => {
      cancelled = true;
    };
  }, [isPredictionView, futureHorizonSteps, predictions.length]);

  // Compute snapshot for each junction at the selected timeline slot (historical, live, or LSTM forecast)
  const junctionStates = useMemo(() => {
    const minutesBack =
      timeline === 'past-60'
        ? 60
        : timeline === 'past-30'
          ? 30
          : timeline === 'past-15'
            ? 15
            : 0;

    return JUNCTION_GEO_DEFS.map((geo) => {
      const obsHistory = corridors[geo.junctionId] || [];
      const latestObs = obsHistory[obsHistory.length - 1];
      let targetObs = latestObs;

      if (minutesBack > 0 && obsHistory.length > 0) {
        const stepsBack = Math.min(obsHistory.length - 1, Math.round(minutesBack / 5));
        targetObs = obsHistory[Math.max(0, obsHistory.length - 1 - stepsBack)];
      }

      const liveCong = latestPerJunction.find((c) => c.junctionId === geo.junctionId);
      const livePred =
        horizonPredictions[geo.junctionId] ||
        predictions.find((p) => p.junctionId === geo.junctionId);
      const latestAnom =
        anomalies.find((a) => a.junctionId === geo.junctionId) ||
        anomalyTimeline.find((a) => a.junctionId === geo.junctionId);

      const volume = targetObs?.traffic_volume ?? liveCong?.trafficVolume ?? 180;
      const speed = targetObs?.average_speed ?? liveCong?.averageSpeed ?? 42;
      const density = targetObs?.vehicle_density ?? liveCong?.vehicleDensity ?? 35;
      const queue = targetObs?.queue_length ?? liveCong?.queueLength ?? 8;

      const currentCategory: CongestionCategory =
        minutesBack === 0 && liveCong
          ? liveCong.congestionLevel
          : classifyByScore(density, speed, queue);

      const predictedVolume = livePred?.predictedVolume ?? volume;
      const predictedSpeed = Math.max(
        10,
        speed * (volume > 0 ? Math.min(1.25, Math.max(0.65, volume / Math.max(1, predictedVolume))) : 1)
      );
      const predictedCategory = classifyByVolume(predictedVolume, predictedSpeed);

      const activeAnomaly = anomalies.find((a) => a.junctionId === geo.junctionId) || null;
      const hasAnomaly = activeAnomaly !== null;

      const regionalServer = servers.find((s) => s.region === geo.region) || null;
      const activeVehicleCount = events.filter((e) => e.junctionId === geo.junctionId).length;

      return {
        geo,
        obsHistory,
        targetObs,
        volume,
        speed,
        density,
        queue,
        currentCategory,
        predictedVolume,
        predictedCategory,
        livePred,
        liveCong,
        hasAnomaly,
        activeAnomaly,
        latestAnom,
        regionalServer,
        activeVehicleCount,
      };
    });
  }, [
    timeline,
    corridors,
    latestPerJunction,
    horizonPredictions,
    predictions,
    anomalies,
    anomalyTimeline,
    servers,
    events,
  ]);

  // Compute road-level metrics per corridor segment using its parent junction + corridor loadBias
  const corridorStates = useMemo(() => {
    return ROAD_CORRIDORS.map((road) => {
      const jState =
        junctionStates.find((j) => j.geo.junctionId === road.junctionId) || junctionStates[0];
      const density = Number(Math.min(115, jState.density * road.loadBias).toFixed(1));
      const speed = Number(Math.max(8, Math.min(82, jState.speed / Math.sqrt(road.loadBias))).toFixed(1));
      const volume = Number((jState.volume * road.loadBias).toFixed(1));
      const queue = Number(Math.max(0, jState.queue * road.loadBias).toFixed(1));
      const predictedVolume = Number((jState.predictedVolume * road.loadBias).toFixed(1));

      const dnnCategory = classifyByScore(density, speed, queue);
      const lstmCategory = classifyByVolume(predictedVolume, speed);
      const activeCategory = isPredictionView ? lstmCategory : dnnCategory;

      let strokeColor = CATEGORY_COLOR[activeCategory];
      let strokeWeight = 5;

      if (activeLayer === 'density') {
        strokeColor = colorForDensity(density);
        strokeWeight = 5.5;
      } else if (activeLayer === 'volume') {
        const displayVol = isFutureTimeline ? predictedVolume : volume;
        strokeColor = CATEGORY_COLOR[classifyByVolume(displayVol, speed)];
        strokeWeight = Math.max(4, Math.min(11, 3 + displayVol / 45));
      } else if (activeLayer === 'anomalies') {
        strokeColor = jState.hasAnomaly ? '#ef4444' : '#334155';
        strokeWeight = jState.hasAnomaly ? 6 : 3.5;
      }

      return {
        road,
        jState,
        density,
        speed,
        volume,
        queue,
        predictedVolume,
        dnnCategory,
        lstmCategory,
        activeCategory,
        strokeColor,
        strokeWeight,
      };
    });
  }, [junctionStates, activeLayer, isPredictionView, isFutureTimeline]);

  // Smooth deterministic vehicle movement along road corridors
  useEffect(() => {
    const timer = setInterval(() => {
      fleetRef.current = fleetRef.current.map((v) => {
        const corrState = corridorStates.find((c) => c.road.id === v.corridorId);
        const speedKmh = corrState?.speed ?? 35;
        const delta = Math.max(0.004, (speedKmh / 65) * 0.018);
        let nextProg = v.progress + v.direction * delta;
        let nextDir = v.direction;
        if (nextProg >= 1) {
          nextProg = 1;
          nextDir = -1;
        } else if (nextProg <= 0) {
          nextProg = 0;
          nextDir = 1;
        }
        return { ...v, progress: nextProg, direction: nextDir };
      });
      setFleetTick((t) => (t + 1) % 10000);
    }, 650);
    return () => clearInterval(timer);
  }, [corridorStates]);

  // Search autocomplete results (Cities, Junctions, Road Corridors)
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const items: Array<{
      id: string;
      label: string;
      sublabel: string;
      type: 'junction' | 'road';
      state: 'Karnataka' | 'Delhi' | 'Maharashtra';
      lat: number;
      lon: number;
      junctionId: string;
      corridorId?: string;
    }> = [];

    for (const j of JUNCTION_GEO_DEFS) {
      if (
        j.city.toLowerCase().includes(q) ||
        j.junctionId.toLowerCase().includes(q) ||
        j.name.toLowerCase().includes(q)
      ) {
        items.push({
          id: j.junctionId,
          label: `${j.city} — ${j.junctionId}`,
          sublabel: j.name,
          type: 'junction',
          state: j.state,
          lat: j.lat,
          lon: j.lon,
          junctionId: j.junctionId,
        });
      }
    }

    for (const r of ROAD_CORRIDORS) {
      if (r.name.toLowerCase().includes(q) || r.city.toLowerCase().includes(q)) {
        const mid = r.coords[Math.floor(r.coords.length / 2)];
        items.push({
          id: r.id,
          label: r.name,
          sublabel: `${r.city} · ${r.junctionId}`,
          type: 'road',
          state: r.state,
          lat: mid[0],
          lon: mid[1],
          junctionId: r.junctionId,
          corridorId: r.id,
        });
      }
    }
    return items.slice(0, 7);
  }, [searchQuery]);

  // Initialize Leaflet Map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [21.15, 76.5],
      zoom: 5,
      zoomControl: false,
      attributionControl: true,
    });

    const vectorGroup = L.layerGroup().addTo(map);
    const roadGroup = L.layerGroup().addTo(map);
    const vehicleGroup = L.layerGroup().addTo(map);
    const junctionGroup = L.layerGroup().addTo(map);
    const anomalyGroup = L.layerGroup().addTo(map);

    map.on('zoomend', () => {
      setMapZoom(map.getZoom());
    });
    map.on('moveend', () => {
      const c = map.getCenter();
      setMapCenter({ lat: Number(c.lat.toFixed(4)), lon: Number(c.lng.toFixed(4)) });
    });

    mapRef.current = map;
    vectorLayerRef.current = vectorGroup;
    roadLayerRef.current = roadGroup;
    vehicleLayerRef.current = vehicleGroup;
    junctionLayerRef.current = junctionGroup;
    anomalyLayerRef.current = anomalyGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      vectorLayerRef.current = null;
      roadLayerRef.current = null;
      vehicleLayerRef.current = null;
      junctionLayerRef.current = null;
      anomalyLayerRef.current = null;
    };
  }, []);

  // Switch tile basemap source cleanly
  useEffect(() => {
    const map = mapRef.current;
    const vectorGroup = vectorLayerRef.current;
    if (!map || !vectorGroup) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
      tileLayerRef.current = null;
    }
    vectorGroup.clearLayers();

    if (effectiveBasemap === 'vector') {
      L.polygon(INDIA_OUTLINE_COORDS, {
        color: '#334155',
        weight: 1.5,
        fillColor: '#0f172a',
        fillOpacity: 0.85,
        interactive: false,
      }).addTo(vectorGroup);
      return;
    }

    const url =
      effectiveBasemap === 'satellite'
        ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

    const attribution =
      effectiveBasemap === 'satellite'
        ? '&copy; Esri World Imagery'
        : '&copy; OpenStreetMap contributors';

    let errorCount = 0;
    const layer = L.tileLayer(url, { attribution, maxZoom: 18 });
    layer.on('tileerror', () => {
      errorCount += 1;
      if (errorCount >= 5) {
        setTilesOffline(true);
      }
    });
    layer.on('tileload', () => {
      errorCount = 0;
      setTilesOffline(false);
    });
    layer.addTo(map);
    tileLayerRef.current = layer;
  }, [effectiveBasemap]);

  // Pan/zoom when city filter changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (selectedState === 'All') {
      map.fitBounds(
        [
          [12.75, 72.65],
          [28.85, 77.85],
        ],
        { padding: [60, 60], animate: true }
      );
    } else {
      const geo = JUNCTION_GEO_DEFS.find((j) => j.state === selectedState);
      if (geo) {
        map.setView([geo.lat, geo.lon], geo.zoom, { animate: true });
      }
    }
  }, [selectedState]);

  // Render Road Network Polylines (Google Maps-style cased traffic strokes)
  useEffect(() => {
    const roadGroup = roadLayerRef.current;
    if (!roadGroup) return;
    roadGroup.clearLayers();

    for (const item of corridorStates) {
      const isSelected = selectedCorridorId === item.road.id;

      // Dark outer casing for crisp road contrast over OSM or Satellite
      L.polyline(item.road.coords, {
        color: isSelected ? '#f8fafc' : '#020617',
        weight: item.strokeWeight + (isSelected ? 5 : 3.5),
        opacity: isSelected ? 0.9 : 0.8,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(roadGroup);

      // Colored traffic condition stroke directly on the road
      const trafficLine = L.polyline(item.road.coords, {
        color: item.strokeColor,
        weight: item.strokeWeight,
        opacity: 0.95,
        dashArray: isPredictionView ? '8 6' : undefined,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(roadGroup);

      trafficLine.bindTooltip(
        `${item.road.name} · ${item.activeCategory} · ${item.speed} km/h · ${Math.round(
          isPredictionView ? item.predictedVolume : item.volume
        )} veh`,
        { sticky: true, className: 'traffic-leaflet-tooltip' }
      );

      trafficLine.on('click', () => {
        setSelectedCorridorId(item.road.id);
        setSelectedJunctionId(item.road.junctionId);
        setSelectedAnomalyId(null);
      });
    }
  }, [corridorStates, selectedCorridorId, isPredictionView]);

  // Render Junction Markers
  useEffect(() => {
    const junctionGroup = junctionLayerRef.current;
    if (!junctionGroup) return;
    junctionGroup.clearLayers();

    for (const j of junctionStates) {
      const cat = isPredictionView ? j.predictedCategory : j.currentCategory;
      const color = j.hasAnomaly && activeLayer === 'anomalies' ? '#f43f5e' : CATEGORY_COLOR[cat];
      const isSelected = selectedJunctionId === j.geo.junctionId;

      L.circleMarker([j.geo.lat, j.geo.lon], {
        radius: isSelected ? 22 : 16,
        color,
        weight: isSelected ? 2.5 : 1.5,
        fillColor: color,
        fillOpacity: isSelected ? 0.25 : 0.14,
      }).addTo(junctionGroup);

      const marker = L.circleMarker([j.geo.lat, j.geo.lon], {
        radius: isSelected ? 9 : 7.5,
        color: '#090e1a',
        weight: 2,
        fillColor: color,
        fillOpacity: 1,
      }).addTo(junctionGroup);

      marker.bindTooltip(
        `${j.geo.junctionId} · ${j.geo.city} · ${cat}${j.hasAnomaly ? ' (Anomaly Detected)' : ''}`,
        { direction: 'top', offset: [0, -10], className: 'traffic-leaflet-tooltip' }
      );

      marker.on('click', () => {
        setSelectedJunctionId(j.geo.junctionId);
        setSelectedCorridorId(null);
        setSelectedAnomalyId(null);
        if (mapRef.current && mapZoom < 11) {
          mapRef.current.setView([j.geo.lat, j.geo.lon], 12, { animate: true });
        }
      });

      // Clean city / junction label
      const labelIcon = L.divIcon({
        className: 'junction-label-icon',
        html: `<div style="transform:translate(-50%, 14px);white-space:nowrap;background:rgba(9,14,26,0.88);border:1px solid rgba(51,65,85,0.85);color:#f1f5f9;padding:2px 7px;border-radius:5px;font-size:11px;font-weight:600;box-shadow:0 4px 12px rgba(0,0,0,0.45);">${j.geo.city} <span style="color:#94a3b8;font-family:monospace;font-size:10px;">${j.geo.junctionId}</span></div>`,
        iconSize: [0, 0],
      });
      L.marker([j.geo.lat, j.geo.lon], { icon: labelIcon, interactive: false }).addTo(
        junctionGroup
      );
    }
  }, [junctionStates, selectedJunctionId, isPredictionView, activeLayer, mapZoom]);

  // Render Autoencoder Anomaly Warning Markers
  useEffect(() => {
    const anomalyGroup = anomalyLayerRef.current;
    if (!anomalyGroup) return;
    anomalyGroup.clearLayers();

    const showAnomalies =
      activeLayer === 'anomalies' || activeLayer === 'live' || activeLayer === 'dnn';
    if (!showAnomalies) return;

    for (const j of junctionStates) {
      if (!j.activeAnomaly) continue;
      const anom = j.activeAnomaly;
      const icon = L.divIcon({
        className: 'anomaly-div-icon',
        html: `<div style="transform:translate(-50%,-145%);display:flex;align-items:center;gap:4px;background:#e11d48;color:#fff;padding:2px 7px;border-radius:6px;border:1.5px solid #fecdd3;font-size:10px;font-weight:700;font-family:monospace;white-space:nowrap;box-shadow:0 4px 14px rgba(225,29,72,0.55);">! ANOMALY (${anom.severity})</div>`,
        iconSize: [0, 0],
      });
      const m = L.marker([j.geo.lat, j.geo.lon], { icon }).addTo(anomalyGroup);
      m.on('click', () => {
        setSelectedJunctionId(j.geo.junctionId);
        setSelectedAnomalyId(anom.eventId);
        setSelectedCorridorId(null);
      });
    }
  }, [junctionStates, activeLayer]);

  // Render Live Corridor Vehicle Movement (Clustered at low zoom, individual directional icons at high zoom)
  useEffect(() => {
    const vehicleGroup = vehicleLayerRef.current;
    if (!vehicleGroup) return;
    vehicleGroup.clearLayers();

    if (isFutureTimeline) return;

    const visibleRoads =
      selectedState === 'All'
        ? corridorStates
        : corridorStates.filter((c) => c.road.state === selectedState);

    if (mapZoom < 11) {
      // Regional clustering per junction
      for (const j of junctionStates) {
        if (selectedState !== 'All' && j.geo.state !== selectedState) continue;
        const count = fleetRef.current.filter((v) => v.junctionId === j.geo.junctionId).length;
        const icon = L.divIcon({
          className: 'cluster-div-icon',
          html: `<div style="transform:translate(14px,-22px);background:#0f172a;border:1.5px solid #38bdf8;color:#e0f2fe;border-radius:9999px;padding:2px 7px;font-size:10px;font-family:monospace;font-weight:700;white-space:nowrap;box-shadow:0 2px 10px rgba(0,0,0,0.6);">${count} veh · ${Math.round(j.speed)} km/h</div>`,
          iconSize: [0, 0],
        });
        const cm = L.marker([j.geo.lat, j.geo.lon], { icon }).addTo(vehicleGroup);
        cm.on('click', () => {
          onSelectState(j.geo.state);
          setSelectedJunctionId(j.geo.junctionId);
        });
      }
      return;
    }

    const allowedIds = new Set(visibleRoads.map((r) => r.road.id));
    for (const v of fleetRef.current) {
      if (!allowedIds.has(v.corridorId)) continue;
      const corrState = visibleRoads.find((r) => r.road.id === v.corridorId);
      if (!corrState) continue;
      const pos = interpolateCorridorPoint(corrState.road.coords, v.progress);
      const bearing = v.direction === 1 ? pos.bearingDeg : (pos.bearingDeg + 180) % 360;
      const fill =
        v.type === 'BUS'
          ? '#38bdf8'
          : v.type === 'TRUCK'
            ? '#f59e0b'
            : v.type === 'MOTORBIKE'
              ? '#a78bfa'
              : '#f8fafc';

      const icon = L.divIcon({
        className: 'vehicle-div-icon',
        html: `<svg width="16" height="16" viewBox="0 0 16 16" style="transform:translate(-8px,-8px) rotate(${bearing.toFixed(
          0
        )}deg);filter:drop-shadow(0 1px 2px rgba(0,0,0,0.85));"><path d="M8 1.5 L12.5 13 L8 10.5 L3.5 13 Z" fill="${fill}" stroke="#090e1a" stroke-width="1.2"/></svg>`,
        iconSize: [16, 16],
      });
      L.marker([pos.lat, pos.lon], { icon })
        .bindTooltip(`${v.id} (${v.type}) · ${Math.round(corrState.speed)} km/h · ${corrState.road.name}`, {
          className: 'traffic-leaflet-tooltip',
        })
        .addTo(vehicleGroup);
    }
  }, [fleetTick, mapZoom, selectedState, corridorStates, junctionStates, isFutureTimeline, onSelectState]);

  const toggleFullscreen = useCallback(async () => {
    const el = wrapperRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen?.();
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.();
      setIsFullscreen(false);
    }
  }, []);

  const handleSelectSearch = (item: (typeof searchResults)[number]) => {
    setSearchQuery('');
    setSearchFocused(false);
    onSelectState(item.state);
    setSelectedJunctionId(item.junctionId);
    setSelectedCorridorId(item.corridorId ?? null);
    if (mapRef.current) {
      mapRef.current.setView([item.lat, item.lon], item.type === 'road' ? 13 : 12, {
        animate: true,
      });
    }
  };

  // Inspector selection data
  const inspectedJunction = selectedJunctionId
    ? junctionStates.find((j) => j.geo.junctionId === selectedJunctionId) || null
    : null;
  const inspectedCorridor = selectedCorridorId
    ? corridorStates.find((c) => c.road.id === selectedCorridorId) || null
    : null;
  const inspectedAnomaly = selectedAnomalyId
    ? anomalies.find((a) => a.eventId === selectedAnomalyId) ||
      inspectedJunction?.activeAnomaly ||
      null
    : inspectedJunction?.activeAnomaly || null;

  // City-Wide Overview computations
  const congestedCorridorCount = corridorStates.filter(
    (c) => c.activeCategory === 'HIGH' || c.activeCategory === 'SEVERE'
  ).length;
  const avgCurrentVol =
    junctionStates.reduce((s, j) => s + j.volume, 0) / Math.max(1, junctionStates.length);
  const avgPredVol =
    junctionStates.reduce((s, j) => s + j.predictedVolume, 0) /
    Math.max(1, junctionStates.length);
  const predDeltaPct =
    avgCurrentVol > 0 ? ((avgPredVol - avgCurrentVol) / avgCurrentVol) * 100 : 0;

  return (
    <div
      ref={wrapperRef}
      className="relative w-full h-full min-h-[calc(100vh-0px)] bg-[#070b14] overflow-hidden select-none"
    >
      {/* Full-Screen Leaflet Map Canvas */}
      <div
        ref={mapContainerRef}
        className={`w-full h-full traffic-leaflet-container ${
          effectiveBasemap === 'dark-gis' ? 'basemap-dark-gis' : ''
        }`}
      />

      {/* TOP LEFT: Floating Navigation + Search + City Selector + Compact Overview */}
      <div className="absolute top-3 left-3 z-[400] flex flex-col gap-2 max-w-[calc(100vw-24px)] sm:max-w-[540px]">
        <div className="bg-slate-950/92 backdrop-blur-md border border-slate-800 rounded-xl shadow-2xl p-2 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold tracking-tight text-slate-50 whitespace-nowrap">
                ADAPTIVE TRAFFIC AI
              </span>
              <span className="text-[11px] text-slate-400 hidden sm:inline whitespace-nowrap">
                · Smart City GIS
              </span>
            </div>
            {activeNavSlot}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* City / Junction / Road Search */}
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Bengaluru, Delhi, Mumbai, junction or road..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
              {searchFocused && searchResults.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 bg-slate-950 border border-slate-700 rounded-lg shadow-2xl overflow-hidden z-[500]">
                  {searchResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onMouseDown={() => handleSelectSearch(item)}
                      className="w-full text-left px-3 py-2 hover:bg-slate-800/80 border-b border-slate-800/70 last:border-b-0"
                    >
                      <div className="text-xs font-medium text-slate-100">{item.label}</div>
                      <div className="text-[11px] text-slate-400">{item.sublabel}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* City Selector */}
            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-xs">
              {(
                [
                  { state: 'All', label: 'All' },
                  { state: 'Karnataka', label: 'Bengaluru' },
                  { state: 'Delhi', label: 'Delhi' },
                  { state: 'Maharashtra', label: 'Mumbai' },
                ] as const
              ).map((c) => (
                <button
                  key={c.state}
                  onClick={() => onSelectState(c.state)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selectedState === c.state
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Compact Floating City-Wide Traffic Overview */}
        <div className="bg-slate-950/88 backdrop-blur-md border border-slate-800 rounded-xl shadow-xl px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Status:</span>
            <span className={`font-mono font-semibold ${CATEGORY_TEXT[aiOverview.currentCongestionLevel === 'UNKNOWN' ? 'MODERATE' : aiOverview.currentCongestionLevel]}`}>
              {aiOverview.currentCongestionLevel}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Vehicles:</span>
            <span className="font-mono tabular-nums text-slate-100 font-semibold">
              {aiOverview.totalVehiclesProcessed.toLocaleString()}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Congested Roads:</span>
            <span className="font-mono tabular-nums text-amber-400 font-semibold">
              {congestedCorridorCount}/{corridorStates.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Anomalies:</span>
            <span className="font-mono tabular-nums text-rose-400 font-semibold">
              {aiOverview.activeAnomaliesCount}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">LSTM Trend:</span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                predDeltaPct >= 0 ? 'text-amber-400' : 'text-emerald-400'
              }`}
            >
              {predDeltaPct >= 0 ? '+' : ''}
              {predDeltaPct.toFixed(1)}%
            </span>
          </div>
        </div>
      </div>

      {/* TOP RIGHT: Refresh, Live Status, Fullscreen */}
      <div className="absolute top-3 right-3 z-[400] flex items-center gap-2">
        <div className="bg-slate-950/90 backdrop-blur-md border border-slate-800 rounded-lg px-3 py-1.5 text-xs flex items-center gap-2.5 shadow-xl">
          <span className="flex items-center gap-1.5 text-slate-300 font-mono">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            {wsConnected ? 'Live' : 'Sync'}
          </span>
          <span className="text-slate-600">|</span>
          <span className="font-mono text-slate-300">
            DL:{' '}
            <span
              className={
                aiHealth.dlServiceStatus === 'ONLINE' ? 'text-emerald-400' : 'text-amber-400'
              }
            >
              {aiHealth.dlServiceStatus}
            </span>
          </span>
          {servedBy && (
            <>
              <span className="text-slate-600 hidden md:inline">|</span>
              <span className="font-mono text-sky-400 hidden md:inline">
                {servedBy}
                {failoverUsed ? ' (Failover)' : ''}
              </span>
            </>
          )}
        </div>

        <button
          onClick={onRefresh}
          title="Refresh telemetry and predictions"
          className="bg-slate-950/90 backdrop-blur-md border border-slate-800 hover:border-slate-700 text-slate-200 hover:text-white rounded-lg p-2 shadow-xl transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
        </button>

        <button
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen map'}
          className="bg-slate-950/90 backdrop-blur-md border border-slate-800 hover:border-slate-700 text-slate-200 hover:text-white rounded-lg p-2 shadow-xl transition-colors"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>
      </div>

      {/* RIGHT SIDE: Floating Layer Selector, Basemap Switcher, Zoom & Center Readout */}
      <div className="absolute top-16 right-3 z-[400] flex flex-col items-end gap-2">
        <div className="bg-slate-950/92 backdrop-blur-md border border-slate-800 rounded-xl shadow-2xl w-56 overflow-hidden">
          <button
            onClick={() => setShowLayerMenu((v) => !v)}
            className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold text-slate-100 border-b border-slate-800/80"
          >
            <span className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              Traffic Layers
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {showLayerMenu ? 'Hide' : 'Show'}
            </span>
          </button>

          {showLayerMenu && (
            <div className="p-2 space-y-2">
              <div className="space-y-1">
                {LAYER_OPTIONS.map((layer) => {
                  const active = activeLayer === layer.id;
                  return (
                    <button
                      key={layer.id}
                      onClick={() => setActiveLayer(layer.id)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center justify-between ${
                        active
                          ? 'bg-sky-600/20 text-sky-300 border border-sky-500/40'
                          : 'text-slate-300 hover:bg-slate-900 border border-transparent'
                      }`}
                    >
                      <span>{layer.label}</span>
                      {layer.id === 'anomalies' && anomalies.length > 0 && (
                        <span className="font-mono text-[10px] text-rose-400">
                          {anomalies.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Basemap Selector */}
              <div className="pt-2 border-t border-slate-800">
                <div className="text-[10px] font-medium text-slate-400 mb-1.5 px-1">
                  Map Source
                </div>
                <div className="grid grid-cols-2 gap-1 text-[11px]">
                  {(
                    [
                      { id: 'dark-gis', label: 'Dark GIS' },
                      { id: 'osm-street', label: 'Street OSM' },
                      { id: 'satellite', label: 'Satellite' },
                      { id: 'vector', label: 'Offline Vector' },
                    ] as const
                  ).map((bm) => (
                    <button
                      key={bm.id}
                      onClick={() => {
                        setTilesOffline(false);
                        setBasemap(bm.id);
                      }}
                      className={`px-2 py-1 rounded text-center transition-colors ${
                        effectiveBasemap === bm.id
                          ? 'bg-slate-800 text-sky-300 border border-slate-600'
                          : 'bg-slate-900/70 text-slate-400 hover:text-slate-200 border border-slate-800'
                      }`}
                    >
                      {bm.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Zoom Controls + Map Center Readout */}
        <div className="bg-slate-950/92 backdrop-blur-md border border-slate-800 rounded-xl shadow-xl flex flex-col overflow-hidden text-slate-200">
          <button
            onClick={() => mapRef.current?.zoomIn()}
            title="Zoom in"
            className="p-2 hover:bg-slate-800 border-b border-slate-800 transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            onClick={() => mapRef.current?.zoomOut()}
            title="Zoom out"
            className="p-2 hover:bg-slate-800 border-b border-slate-800 transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            onClick={() => {
              onSelectState('All');
              setSelectedJunctionId(null);
              setSelectedCorridorId(null);
            }}
            title="Reset map extent"
            className="p-2 hover:bg-slate-800 transition-colors"
          >
            <Crosshair className="w-4 h-4" />
          </button>
        </div>

        <div className="bg-slate-950/88 backdrop-blur-md border border-slate-800 rounded-lg px-2.5 py-1 text-[10px] font-mono tabular-nums text-slate-400 shadow-lg">
          {mapCenter.lat.toFixed(3)}°N, {mapCenter.lon.toFixed(3)}°E · z{mapZoom}
        </div>
      </div>

      {/* LEFT FLOATING INSPECTOR: Google Maps-Style Junction / Road / Anomaly Details */}
      {inspectedJunction && (
        <div className="absolute top-[132px] left-3 z-[400] w-[330px] max-w-[calc(100vw-24px)] max-h-[calc(100%-210px)] overflow-y-auto bg-slate-950/94 backdrop-blur-md border border-slate-700/80 rounded-xl shadow-2xl p-4 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-mono text-sky-400">
                {inspectedCorridor ? inspectedCorridor.road.name : inspectedJunction.geo.name}
              </div>
              <h3 className="text-sm font-bold font-mono text-slate-50 mt-0.5">
                {inspectedJunction.geo.junctionId} · {inspectedJunction.geo.city}
              </h3>
              <div className="text-[11px] font-mono text-slate-400">
                {inspectedJunction.geo.lat.toFixed(4)}° N,{' '}
                {inspectedJunction.geo.lon.toFixed(4)}° E
              </div>
            </div>
            <button
              onClick={() => {
                setSelectedJunctionId(null);
                setSelectedCorridorId(null);
                setSelectedAnomalyId(null);
              }}
              className="p-1 text-slate-400 hover:text-white rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Core Numerical Measurements */}
          <div className="grid grid-cols-2 gap-2 text-xs bg-slate-900/90 border border-slate-800 rounded-lg p-2.5">
            <div>
              <span className="text-[10px] text-slate-400 block">Traffic Volume</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-slate-100">
                {Math.round(inspectedCorridor ? inspectedCorridor.volume : inspectedJunction.volume)}{' '}
                veh
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Average Speed</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-sky-400">
                {(inspectedCorridor ? inspectedCorridor.speed : inspectedJunction.speed).toFixed(1)}{' '}
                km/h
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Vehicle Density</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-slate-100">
                {(inspectedCorridor ? inspectedCorridor.density : inspectedJunction.density).toFixed(
                  1
                )}{' '}
                veh/km
              </span>
            </div>
            <div>
              <span className="text-[10px] text-slate-400 block">Queue Length</span>
              <span className="font-mono tabular-nums text-sm font-semibold text-slate-100">
                {(inspectedCorridor ? inspectedCorridor.queue : inspectedJunction.queue).toFixed(1)}{' '}
                veh
              </span>
            </div>
          </div>

          {/* Mini Volume Trend Sparkline */}
          {inspectedJunction.obsHistory.length > 1 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Recent Volume Sparkline</span>
                <span className="font-mono">{inspectedJunction.obsHistory.length} intervals</span>
              </div>
              <svg viewBox="0 0 260 44" className="w-full h-11 bg-slate-900/70 rounded border border-slate-800">
                {(() => {
                  const pts = inspectedJunction.obsHistory.slice(-16);
                  const vals = pts.map((p) => p.traffic_volume);
                  const minV = Math.min(...vals) * 0.9;
                  const maxV = Math.max(...vals) * 1.08;
                  const span = Math.max(10, maxV - minV);
                  const d = pts
                    .map((p, i) => {
                      const x = 6 + (i / Math.max(1, pts.length - 1)) * 248;
                      const y = 38 - ((p.traffic_volume - minV) / span) * 32;
                      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return <path d={d} fill="none" stroke="#38bdf8" strokeWidth="2" />;
                })()}
              </svg>
            </div>
          )}

          {/* DNN & LSTM Readouts */}
          <div className="space-y-2 border-t border-slate-800 pt-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">DNN Classification</span>
              <span
                className={`font-mono font-semibold ${
                  CATEGORY_TEXT[
                    inspectedCorridor
                      ? inspectedCorridor.dnnCategory
                      : inspectedJunction.currentCategory
                  ]
                }`}
              >
                {inspectedCorridor
                  ? inspectedCorridor.dnnCategory
                  : inspectedJunction.currentCategory}
                {inspectedJunction.liveCong
                  ? ` (${(inspectedJunction.liveCong.confidence * 100).toFixed(0)}%)`
                  : ''}
              </span>
            </div>

            {inspectedJunction.liveCong?.probabilities && (
              <div className="grid grid-cols-4 gap-1.5 text-[10px] font-mono tabular-nums">
                {(['LOW', 'MODERATE', 'HIGH', 'SEVERE'] as CongestionCategory[]).map((cls) => {
                  const prob = inspectedJunction.liveCong?.probabilities?.[cls] ?? 0;
                  return (
                    <div key={cls} className="bg-slate-900 rounded px-1.5 py-1 text-center">
                      <div className="text-slate-400">{cls.slice(0, 3)}</div>
                      <div className="text-slate-200">{(prob * 100).toFixed(0)}%</div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-slate-400">
                LSTM Forecast (+{futureHorizonSteps * 5}m)
              </span>
              <span className="font-mono tabular-nums text-amber-400 font-semibold">
                {Math.round(
                  inspectedCorridor
                    ? inspectedCorridor.predictedVolume
                    : inspectedJunction.predictedVolume
                )}{' '}
                veh
              </span>
            </div>
          </div>

          {/* Autoencoder Anomaly Status */}
          <div className="border-t border-slate-800 pt-2.5 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Autoencoder Status</span>
              <span
                className={`font-mono font-semibold ${
                  inspectedAnomaly ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {inspectedAnomaly ? `ANOMALOUS (${inspectedAnomaly.severity})` : 'NORMAL'}
              </span>
            </div>

            {inspectedAnomaly ? (
              <div className="bg-rose-950/40 border border-rose-500/30 rounded-lg p-2.5 font-mono text-[11px] space-y-1">
                <div className="flex justify-between">
                  <span className="text-rose-200">Recon. Error:</span>
                  <span className="text-rose-400 font-semibold">
                    {inspectedAnomaly.reconstructionError.toFixed(5)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-rose-200">Threshold:</span>
                  <span className="text-slate-300">
                    {inspectedAnomaly.effectiveThreshold.toFixed(5)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-rose-200">Detected:</span>
                  <span className="text-slate-300">
                    {new Date(inspectedAnomaly.observedAt).toLocaleTimeString()}
                  </span>
                </div>
              </div>
            ) : (
              inspectedJunction.latestAnom && (
                <div className="flex justify-between font-mono text-[11px] text-slate-400">
                  <span>Latest MSE: {inspectedJunction.latestAnom.reconstructionError.toFixed(5)}</span>
                  <span>Thresh: {inspectedJunction.latestAnom.effectiveThreshold.toFixed(5)}</span>
                </div>
              )
            )}

            <button
              disabled={simulatingAnomaly || aiHealth.dlServiceStatus !== 'ONLINE'}
              onClick={async () => {
                setSimulatingAnomaly(true);
                try {
                  await onSimulateAnomaly(inspectedJunction.geo.junctionId);
                } finally {
                  setSimulatingAnomaly(false);
                }
              }}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-medium bg-rose-600/90 hover:bg-rose-500 disabled:opacity-50 text-white transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {simulatingAnomaly ? 'Running Autoencoder...' : 'Simulate Traffic Anomaly'}
            </button>
          </div>

          {/* Regional Node Failover Control */}
          {inspectedJunction.regionalServer && (
            <div className="border-t border-slate-800 pt-2.5 flex items-center justify-between text-xs">
              <div className="flex items-center gap-1.5 font-mono text-slate-300">
                <Server className="w-3.5 h-3.5 text-sky-400" />
                <span>{inspectedJunction.regionalServer.serverName}</span>
                <span
                  className={
                    inspectedJunction.regionalServer.status === 'ACTIVE'
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }
                >
                  ({inspectedJunction.regionalServer.status})
                </span>
              </div>
              <button
                disabled={busyNode === inspectedJunction.regionalServer.serverName}
                onClick={() => onToggleNode(inspectedJunction.regionalServer!)}
                className="px-2.5 py-1 rounded bg-slate-900 border border-slate-700 hover:border-slate-500 text-[11px] text-slate-200"
              >
                {inspectedJunction.regionalServer.status === 'ACTIVE' ? 'Stop Node' : 'Restore'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* BOTTOM LEFT: Traffic Color Legend */}
      <div className="absolute bottom-16 sm:bottom-4 left-3 z-[400] bg-slate-950/90 backdrop-blur-md border border-slate-800 rounded-xl px-3 py-2 shadow-xl text-[11px] text-slate-300 space-y-1">
        <div className="font-semibold text-slate-200">
          {LAYER_OPTIONS.find((l) => l.id === activeLayer)?.label}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="w-3 h-1.5 rounded-sm bg-emerald-500 inline-block" /> Clear
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-1.5 rounded-sm bg-yellow-500 inline-block" /> Moderate
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-1.5 rounded-sm bg-orange-500 inline-block" /> High
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-1.5 rounded-sm bg-rose-500 inline-block" /> Severe
          </span>
          {activeLayer === 'anomalies' && (
            <span className="flex items-center gap-1 text-rose-400 font-mono">
              ! Autoencoder Alert
            </span>
          )}
        </div>
        <div className="text-[10px] text-slate-500">
          Simulated road telemetry · {tilesOffline ? 'Offline GIS Vector' : 'OSM / Esri GIS'}
        </div>
      </div>

      {/* BOTTOM CENTER: Floating Traffic Timeline Control */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-[400] max-w-[calc(100vw-24px)] bg-slate-950/94 backdrop-blur-md border border-slate-800 rounded-xl shadow-2xl px-2 py-1.5 flex items-center gap-1 overflow-x-auto">
        {TIMELINE_OPTIONS.map((opt) => {
          const active = timeline === opt.id;
          const isFuture = opt.id.startsWith('future-');
          return (
            <button
              key={opt.id}
              onClick={() => {
                setTimeline(opt.id);
                if (isFuture) setActiveLayer('lstm');
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-mono whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? isFuture
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : opt.id === 'live'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-sky-600/25 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
