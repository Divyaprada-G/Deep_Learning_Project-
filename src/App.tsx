import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Brain,
  Layers,
  Map as MapIcon,
  Play,
  Radio,
  RefreshCw,
  Server,
  ShieldAlert,
  Square,
} from 'lucide-react';
import type {
  AdaptiveAdvisory,
  AiOverview,
  AiServiceHealth,
  AnomalyRecord,
  CongestionCategory,
  CongestionRecord,
  CorridorObservation,
  DashboardOverview,
  FaultTimelineEntry,
  ModelPerformanceData,
  ModelStatusData,
  PredictionRecord,
  ServerStatus,
  TrafficEvent,
} from './types/traffic';
import { TrafficMap } from './components/TrafficMap';
import { LstmForecastPanel } from './components/LstmForecastPanel';
import { DnnCongestionPanel } from './components/DnnCongestionPanel';
import { AutoencoderAnomalyPanel } from './components/AutoencoderAnomalyPanel';
import { ModelPerformancePanel } from './components/ModelPerformancePanel';
import { LiveTelemetryPanel } from './components/LiveTelemetryPanel';

type NavTab =
  | 'overview'
  | 'map'
  | 'lstm'
  | 'dnn'
  | 'anomalies'
  | 'performance'
  | 'telemetry';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Command Overview', icon: Activity },
  { id: 'map', label: 'Traffic Map', icon: MapIcon },
  { id: 'lstm', label: 'LSTM Forecasting', icon: Brain },
  { id: 'dnn', label: 'DNN Congestion', icon: Layers },
  { id: 'anomalies', label: 'Anomaly Detection', icon: ShieldAlert },
  { id: 'performance', label: 'Model Performance', icon: BarChart3 },
  { id: 'telemetry', label: 'Live Telemetry', icon: Radio },
];

const CONGESTION_COLOR: Record<CongestionCategory | 'UNKNOWN', string> = {
  LOW: 'text-emerald-400',
  MODERATE: 'text-yellow-400',
  HIGH: 'text-orange-400',
  SEVERE: 'text-rose-400',
  UNKNOWN: 'text-slate-400',
};

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');

  const [overview, setOverview] = useState<DashboardOverview>({
    trafficLoad: 0,
    activeServers: 3,
    failures: 0,
    alerts: 'All Regional Nodes Active',
    systemHealth: '100%',
    eventsPerSecond: 0,
    totalProcessed: 0,
  });
  const [servers, setServers] = useState<ServerStatus[]>([]);
  const [liveEvents, setLiveEvents] = useState<TrafficEvent[]>([]);
  const [faultHistory, setFaultHistory] = useState<FaultTimelineEntry[]>([]);
  const [selectedState, setSelectedState] = useState<
    'All' | 'Karnataka' | 'Delhi' | 'Maharashtra'
  >('All');
  const [servedBy, setServedBy] = useState<string | null>(null);
  const [failoverUsed, setFailoverUsed] = useState(false);

  const [aiOverview, setAiOverview] = useState<AiOverview>({
    totalVehiclesProcessed: 0,
    currentTrafficVolume: 0,
    predictedFutureVolume: 0,
    currentCongestionLevel: 'UNKNOWN',
    activeAnomaliesCount: 0,
    totalObservationsAnalyzed: 0,
    activeJunctions: 3,
    dlServiceStatus: 'ONLINE',
    stale: false,
    lastUpdatedAt: null,
  });
  const [aiHealth, setAiHealth] = useState<AiServiceHealth>({
    dlServiceStatus: 'ONLINE',
    lastSuccessfulInferenceAt: null,
    lastError: null,
    modelsLoaded: true,
  });
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [corridorHistories, setCorridorHistories] = useState<
    Record<string, CorridorObservation[]>
  >({});
  const [congestionDist, setCongestionDist] = useState<Record<CongestionCategory, number>>({
    LOW: 0,
    MODERATE: 0,
    HIGH: 0,
    SEVERE: 0,
  });
  const [latestPerJunction, setLatestPerJunction] = useState<CongestionRecord[]>([]);
  const [congestionHistory, setCongestionHistory] = useState<CongestionRecord[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyRecord[]>([]);
  const [anomalyTimeline, setAnomalyTimeline] = useState<AnomalyRecord[]>([]);
  const [recommendations, setRecommendations] = useState<AdaptiveAdvisory[]>([]);
  const [performanceData, setPerformanceData] = useState<ModelPerformanceData | null>(null);
  const [modelStatusData, setModelStatusData] = useState<ModelStatusData | null>(null);

  const [wsConnected, setWsConnected] = useState(false);
  const [busyNode, setBusyNode] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const fetchAllData = useCallback(async () => {
    try {
      const [
        ovRes,
        srvRes,
        fhRes,
        aiOvRes,
        aiHealthRes,
        predRes,
        congRes,
        anomRes,
        timelineRes,
        histRes,
        recRes,
        perfRes,
        statusRes,
      ] = await Promise.all([
        fetch('/api/dashboard/overview'),
        fetch('/api/servers/status'),
        fetch('/api/faults/history'),
        fetch('/api/ai/overview'),
        fetch('/api/ai/health'),
        fetch('/api/ai/predictions?limit=40'),
        fetch('/api/ai/congestion?limit=40'),
        fetch('/api/ai/anomalies?limit=40'),
        fetch('/api/ai/anomaly-timeline?limit=60'),
        fetch('/api/ai/traffic-history'),
        fetch('/api/ai/recommendations'),
        fetch('/api/ai/model-performance'),
        fetch('/api/ai/model-status'),
      ]);

      if (ovRes.ok) setOverview(await ovRes.json());
      if (srvRes.ok) setServers(await srvRes.json());
      if (fhRes.ok) setFaultHistory(await fhRes.json());
      if (aiOvRes.ok) setAiOverview(await aiOvRes.json());
      if (aiHealthRes.ok) setAiHealth(await aiHealthRes.json());
      if (predRes.ok) setPredictions(await predRes.json());
      if (congRes.ok) {
        const c = await congRes.json();
        if (c.distribution) setCongestionDist(c.distribution);
        if (c.latestPerJunction) setLatestPerJunction(c.latestPerJunction);
        if (c.history) setCongestionHistory(c.history);
      }
      if (anomRes.ok) setAnomalies(await anomRes.json());
      if (timelineRes.ok) setAnomalyTimeline(await timelineRes.json());
      if (histRes.ok) {
        const h = await histRes.json();
        if (h.corridors) setCorridorHistories(h.corridors);
      }
      if (recRes.ok) setRecommendations(await recRes.json());
      if (perfRes.ok) setPerformanceData(await perfRes.json());
      if (statusRes.ok) setModelStatusData(await statusRes.json());
    } catch {
      // Preserve last known state on transient refresh error
    }
  }, []);

  const fetchStateRoute = useCallback(async (stateName: string) => {
    if (stateName === 'All') {
      setServedBy(null);
      setFailoverUsed(false);
      const res = await fetch('/api/traffic/live');
      if (res.ok) setLiveEvents(await res.json());
      return;
    }

    const res = await fetch(`/api/traffic/state/${encodeURIComponent(stateName)}`);
    setServedBy(res.headers.get('X-Served-By'));
    setFailoverUsed(res.headers.get('X-Failover-Used') === 'true');
    if (res.ok) {
      const events: TrafficEvent[] = await res.json();
      setLiveEvents((prev) =>
        [...events, ...prev.filter((e) => e.state !== stateName)].slice(0, 180)
      );
    }
  }, []);

  useEffect(() => {
    fetchAllData();
    const timer = setInterval(fetchAllData, 5000);
    return () => clearInterval(timer);
  }, [fetchAllData]);

  useEffect(() => {
    fetchStateRoute(selectedState);
  }, [selectedState, fetchStateRoute]);

  useEffect(() => {
    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/live-updates`);
      wsRef.current = ws;

      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) reconnectTimer = setTimeout(connect, 2500);
      };
      ws.onmessage = (msg) => {
        try {
          const data = JSON.parse(msg.data);
          if (data.overview) setOverview(data.overview);
          if (data.servers) setServers(data.servers);
          if (data.aiOverview) setAiOverview(data.aiOverview);
          if (data.aiHealth) setAiHealth(data.aiHealth);
          if (data.type === 'ai_update') {
            if (data.overview) setAiOverview(data.overview);
            if (data.health) setAiHealth(data.health);
            if (data.recommendations) setRecommendations(data.recommendations);
            if (data.latestPrediction) {
              setPredictions((prev) => [data.latestPrediction, ...prev].slice(0, 50));
            }
            if (data.latestCongestion) {
              setCongestionHistory((prev) => [data.latestCongestion, ...prev].slice(0, 50));
              setLatestPerJunction((prev) => {
                const rest = prev.filter(
                  (p) => p.junctionId !== data.latestCongestion.junctionId
                );
                return [data.latestCongestion, ...rest];
              });
            }
            if (data.latestAnomaly) {
              setAnomalies((prev) => [data.latestAnomaly, ...prev].slice(0, 50));
            }
            if (data.latestTimelineEntry) {
              setAnomalyTimeline((prev) => [data.latestTimelineEntry, ...prev].slice(0, 60));
            }
          }
          if (Array.isArray(data.events) && data.events.length > 0) {
            setLiveEvents((prev) => [...data.events, ...prev].slice(0, 200));
          }
        } catch {
          // Ignore malformed WS message
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, []);

  const toggleNode = async (server: ServerStatus) => {
    setBusyNode(server.serverName);
    try {
      const action = server.status === 'ACTIVE' ? 'stop' : 'start';
      await fetch(`/api/servers/${server.serverName}/${action}`, { method: 'POST' });
      await fetchAllData();
      if (selectedState !== 'All') await fetchStateRoute(selectedState);
    } finally {
      setBusyNode(null);
    }
  };

  const handleSimulateAnomaly = async (junctionId: string) => {
    await fetch('/api/ai/simulate-anomaly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ junctionId }),
    });
    await fetchAllData();
  };

  // Multi-corridor volume trend chart for Command Overview bottom section
  const volumeTrendChart = useMemo(() => {
    const keys = ['BLR-CORR-01', 'DEL-CORR-01', 'MUM-CORR-01'] as const;
    const colors: Record<string, string> = {
      'BLR-CORR-01': '#38bdf8',
      'DEL-CORR-01': '#22c55e',
      'MUM-CORR-01': '#fbbf24',
    };
    const series = keys.map((k) => ({
      id: k,
      color: colors[k],
      points: (corridorHistories[k] || []).slice(-18),
    }));
    const allVols = series.flatMap((s) => s.points.map((p) => p.traffic_volume));
    if (allVols.length === 0) return null;

    const w = 720;
    const h = 210;
    const padL = 44;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const minVal = Math.max(0, Math.min(...allVols) * 0.85);
    const maxVal = Math.max(...allVols) * 1.1;
    const span = Math.max(10, maxVal - minVal);
    const maxLen = Math.max(2, ...series.map((s) => s.points.length));

    const xAt = (i: number, len: number) =>
      padL + (i / Math.max(1, (len || maxLen) - 1)) * plotW;
    const yAt = (v: number) => padT + plotH - ((v - minVal) / span) * plotH;

    const paths = series.map((s) => ({
      id: s.id,
      color: s.color,
      d: s.points
        .map(
          (pt, i) =>
            `${i === 0 ? 'M' : 'L'} ${xAt(i, s.points.length).toFixed(1)} ${yAt(pt.traffic_volume).toFixed(1)}`
        )
        .join(' '),
      latest: s.points[s.points.length - 1]?.traffic_volume ?? null,
    }));

    const yTicks = [0, 0.5, 1].map((t) => {
      const val = minVal + t * span;
      return { val: Math.round(val), y: yAt(val) };
    });

    const refPoints = series[0].points;
    return { w, h, padL, padR, paths, yTicks, refPoints };
  }, [corridorHistories]);

  const activeTabLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Command Overview';

  return (
    <div className="min-h-screen bg-[#090E1A] text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950/85 flex flex-col justify-between">
        <div>
          <div className="px-5 py-5 border-b border-slate-800">
            <div className="text-sm font-bold tracking-tight text-slate-50 whitespace-nowrap">
              ADAPTIVE TRAFFIC AI
            </div>
            <div className="text-[11px] text-slate-400 mt-1 leading-snug">
              Smart City Traffic Intelligence &amp; Management
            </div>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-sky-600/15 text-sky-300 border border-sky-500/30'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900 border border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block p-4 border-t border-slate-800 text-xs space-y-2 text-slate-400">
          <div className="flex items-center justify-between">
            <span>DL Engine</span>
            <span
              className={`font-mono font-medium ${
                aiHealth.dlServiceStatus === 'ONLINE' ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {aiHealth.dlServiceStatus}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Telemetry Stream</span>
            <span className={`font-mono ${wsConnected ? 'text-emerald-400' : 'text-amber-400'}`}>
              {wsConnected ? 'Live' : 'Reconnecting'}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 pt-1">
            Simulated urban corridors · Local inference
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 border-b border-slate-800 bg-[#090E1A]/95 backdrop-blur px-6 py-3.5 flex items-center justify-between gap-6">
          <div className="text-sm font-medium text-slate-300 truncate">
            Adaptive Traffic AI <span className="text-slate-600 mx-1.5">/</span>{' '}
            <span className="text-slate-50 font-semibold">{activeTabLabel}</span>
          </div>

          <button
            onClick={fetchAllData}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-100 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg whitespace-nowrap shrink-0 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Data
          </button>
        </header>

        <main className="flex-1 p-5 sm:p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {overview.failures > 0 && (
            <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{overview.alerts} — Regional failover active.</span>
            </div>
          )}

          {activeTab === 'overview' && (
            <>
              {/* Compact Operational Summary Strip */}
              <section className="bg-slate-900/90 border border-slate-800 rounded-xl grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 divide-y md:divide-y-0 md:divide-x divide-slate-800">
                <div className="px-4 py-3">
                  <span className="text-[11px] text-slate-400 block">
                    Total Vehicles Processed
                  </span>
                  <span className="text-lg font-semibold font-mono tabular-nums text-slate-50 mt-0.5 block">
                    {aiOverview.totalVehiclesProcessed.toLocaleString()}
                  </span>
                </div>

                <div className="px-4 py-3">
                  <span className="text-[11px] text-slate-400 block">Current Traffic Volume</span>
                  <span className="text-lg font-semibold font-mono tabular-nums text-sky-400 mt-0.5 block">
                    {aiOverview.currentTrafficVolume}{' '}
                    <span className="text-xs font-normal text-slate-400">veh</span>
                  </span>
                </div>

                <div className="px-4 py-3">
                  <span className="text-[11px] text-slate-400 block">Predicted Traffic Volume</span>
                  <span className="text-lg font-semibold font-mono tabular-nums text-amber-400 mt-0.5 block">
                    {aiOverview.predictedFutureVolume}{' '}
                    <span className="text-xs font-normal text-slate-400">veh</span>
                  </span>
                </div>

                <div className="px-4 py-3">
                  <span className="text-[11px] text-slate-400 block">Current Congestion Level</span>
                  <span
                    className={`text-lg font-semibold font-mono mt-0.5 block ${
                      CONGESTION_COLOR[aiOverview.currentCongestionLevel]
                    }`}
                  >
                    {aiOverview.currentCongestionLevel}
                  </span>
                </div>

                <div className="px-4 py-3">
                  <span className="text-[11px] text-slate-400 block">Active Anomalies</span>
                  <span className="text-lg font-semibold font-mono tabular-nums text-rose-400 mt-0.5 block">
                    {aiOverview.activeAnomaliesCount}
                  </span>
                </div>

                <div className="px-4 py-3">
                  <span className="text-[11px] text-slate-400 block">Active Junctions</span>
                  <span className="text-lg font-semibold font-mono tabular-nums text-emerald-400 mt-0.5 block">
                    {aiOverview.activeJunctions} / 3
                  </span>
                </div>
              </section>

              {/* Main Control Center Split: Map (Left) + Operations Panel (Right) */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                <div className="xl:col-span-8">
                  <TrafficMap
                    events={liveEvents}
                    selectedState={selectedState}
                    onSelectState={setSelectedState}
                    servedBy={servedBy}
                    failoverUsed={failoverUsed}
                    latestPerJunction={latestPerJunction}
                    predictions={predictions}
                    corridors={corridorHistories}
                  />
                </div>

                {/* Right Operational Column */}
                <div className="xl:col-span-4 space-y-5">
                  {/* Regional Node Status */}
                  <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Server className="w-4 h-4 text-sky-400" />
                        <h2 className="text-sm font-semibold text-slate-100">
                          Regional Node Status
                        </h2>
                      </div>
                      <span className="text-xs font-mono text-slate-400">
                        {overview.systemHealth} online
                      </span>
                    </div>

                    <div className="divide-y divide-slate-800">
                      {servers.map((srv) => {
                        const isActive = srv.status === 'ACTIVE';
                        return (
                          <div
                            key={srv.serverName}
                            className="py-2.5 first:pt-1 last:pb-1 flex items-center justify-between gap-2"
                          >
                            <div className="text-xs">
                              <div className="font-mono font-medium text-slate-100">
                                {srv.serverName} · {srv.region}{' '}
                                <span className={isActive ? 'text-emerald-400' : 'text-rose-400'}>
                                  ({srv.status})
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                Buffer: {srv.storedCount.toLocaleString()} events
                              </div>
                            </div>

                            <button
                              disabled={busyNode === srv.serverName}
                              onClick={() => toggleNode(srv)}
                              className={`flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
                                isActive
                                  ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border-rose-500/30'
                                  : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30'
                              }`}
                            >
                              {isActive ? (
                                <>
                                  <Square className="w-3 h-3" /> Stop
                                </>
                              ) : (
                                <>
                                  <Play className="w-3 h-3" /> Start
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Current Congestion Summary */}
                  <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-100">
                        Current Congestion Summary
                      </h2>
                      <button
                        onClick={() => setActiveTab('dnn')}
                        className="text-xs text-sky-400 hover:text-sky-300"
                      >
                        Details
                      </button>
                    </div>

                    <div className="divide-y divide-slate-800 text-xs">
                      {latestPerJunction.map((j) => (
                        <div
                          key={j.junctionId}
                          className="py-2 first:pt-0 last:pb-0 flex items-center justify-between"
                        >
                          <div>
                            <span className="font-mono text-slate-200">{j.junctionId}</span>
                            <span className="text-slate-500 mx-1.5">·</span>
                            <span className="text-slate-400">{j.city}</span>
                          </div>
                          <div className="font-mono tabular-nums">
                            <span className={`font-semibold ${CONGESTION_COLOR[j.congestionLevel]}`}>
                              {j.congestionLevel}
                            </span>
                            <span className="text-slate-400 ml-2">
                              {j.averageSpeed.toFixed(0)} km/h
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Active Anomaly Notifications */}
                  <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-100">
                        Active Anomaly Notifications
                      </h2>
                      <button
                        onClick={() => setActiveTab('anomalies')}
                        className="text-xs text-sky-400 hover:text-sky-300"
                      >
                        Inspect
                      </button>
                    </div>

                    {recommendations.length === 0 && anomalies.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        No active anomalies or severe corridor alerts.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-800 max-h-40 overflow-y-auto">
                        {recommendations.slice(0, 4).map((rec) => (
                          <div key={rec.id} className="py-2 first:pt-0 last:pb-0 text-xs space-y-0.5">
                            <div className="flex items-center justify-between font-mono">
                              <span
                                className={
                                  rec.severity === 'CRITICAL'
                                    ? 'text-rose-400 font-semibold'
                                    : 'text-amber-400 font-semibold'
                                }
                              >
                                {rec.junctionId} · {rec.ruleTriggered}
                              </span>
                              <span className="text-slate-500">
                                {new Date(rec.timestamp).toLocaleTimeString()}
                              </span>
                            </div>
                            <p className="text-slate-300">{rec.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Traffic System Status */}
                  <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-2 text-xs">
                    <h2 className="text-sm font-semibold text-slate-100">
                      Traffic System Status
                    </h2>
                    <div className="flex items-center justify-between text-slate-400">
                      <span>Ingestion Rate</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {overview.eventsPerSecond} events/sec
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-400">
                      <span>Inference Models</span>
                      <span className="font-mono text-emerald-400">
                        {aiHealth.modelsLoaded ? 'LSTM · DNN · AE Ready' : 'Loading'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-400">
                      <span>Observations Analyzed</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {aiOverview.totalObservationsAnalyzed}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Section: Volume Trend + Live Telemetry & Recent Events */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* Traffic Volume Trend */}
                <div className="xl:col-span-5 bg-slate-900/90 border border-slate-800 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-100">
                      Traffic Volume Trend (5-min Corridors)
                    </h2>
                    <div className="flex items-center gap-3 text-[11px] font-mono">
                      <span className="text-sky-400">BLR</span>
                      <span className="text-emerald-400">DEL</span>
                      <span className="text-amber-400">MUM</span>
                    </div>
                  </div>

                  {volumeTrendChart ? (
                    <svg
                      viewBox={`0 0 ${volumeTrendChart.w} ${volumeTrendChart.h}`}
                      className="w-full h-52 bg-slate-950/75 rounded-lg border border-slate-800/80"
                    >
                      {volumeTrendChart.yTicks.map((t, idx) => (
                        <g key={idx}>
                          <line
                            x1={volumeTrendChart.padL}
                            y1={t.y}
                            x2={volumeTrendChart.w - volumeTrendChart.padR}
                            y2={t.y}
                            stroke="rgba(51,65,85,0.4)"
                            strokeWidth="1"
                          />
                          <text
                            x={volumeTrendChart.padL - 6}
                            y={t.y + 3.5}
                            textAnchor="end"
                            className="fill-slate-400 text-[10px] font-mono"
                          >
                            {t.val}
                          </text>
                        </g>
                      ))}
                      {volumeTrendChart.paths.map((p) => (
                        <path
                          key={p.id}
                          d={p.d}
                          fill="none"
                          stroke={p.color}
                          strokeWidth="2"
                        />
                      ))}
                      {volumeTrendChart.refPoints.length > 0 && (
                        <>
                          <text
                            x={volumeTrendChart.padL}
                            y={volumeTrendChart.h - 8}
                            className="fill-slate-400 text-[10px] font-mono"
                          >
                            {new Date(
                              volumeTrendChart.refPoints[0].timestamp
                            ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </text>
                          <text
                            x={volumeTrendChart.w - volumeTrendChart.padR}
                            y={volumeTrendChart.h - 8}
                            textAnchor="end"
                            className="fill-slate-400 text-[10px] font-mono"
                          >
                            {new Date(
                              volumeTrendChart.refPoints[
                                volumeTrendChart.refPoints.length - 1
                              ].timestamp
                            ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </text>
                        </>
                      )}
                    </svg>
                  ) : (
                    <div className="h-52 flex items-center justify-center text-xs text-slate-500">
                      Collecting corridor intervals...
                    </div>
                  )}
                </div>

                {/* Live Telemetry Table & Recent Events */}
                <div className="xl:col-span-7 bg-slate-900/90 border border-slate-800 rounded-xl overflow-hidden flex flex-col">
                  <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-slate-100">
                      Live Simulated Telemetry &amp; Recent Events
                    </h2>
                    <button
                      onClick={() => setActiveTab('telemetry')}
                      className="text-xs text-sky-400 hover:text-sky-300"
                    >
                      Open Full Telemetry
                    </button>
                  </div>

                  <div className="overflow-x-auto max-h-56 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-950/75 text-slate-400 border-b border-slate-800 sticky top-0">
                        <tr>
                          <th className="px-3.5 py-2 font-medium">Vehicle ID</th>
                          <th className="px-3.5 py-2 font-medium">City / Junction</th>
                          <th className="px-3.5 py-2 font-medium text-right">Speed</th>
                          <th className="px-3.5 py-2 font-medium text-right">Congestion</th>
                          <th className="px-3.5 py-2 font-medium text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                        {liveEvents
                          .filter(
                            (e) =>
                              selectedState === 'All' ||
                              e.state.toLowerCase() === selectedState.toLowerCase()
                          )
                          .slice(0, 10)
                          .map((ev) => (
                            <tr key={ev.eventId} className="hover:bg-slate-800/30">
                              <td className="px-3.5 py-2 text-slate-200">{ev.vehicleId}</td>
                              <td className="px-3.5 py-2 font-sans text-slate-300">
                                {ev.city} · <span className="font-mono text-slate-400">{ev.junctionId}</span>
                              </td>
                              <td className="px-3.5 py-2 text-right text-sky-400">
                                {ev.speed} km/h
                              </td>
                              <td
                                className={`px-3.5 py-2 text-right font-semibold ${
                                  CONGESTION_COLOR[ev.congestionCategory]
                                }`}
                              >
                                {ev.congestionCategory}
                              </td>
                              <td className="px-3.5 py-2 text-right text-slate-400">
                                {new Date(ev.timestamp).toLocaleTimeString()}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>

                  {faultHistory.length > 0 && (
                    <div className="px-4 py-2 border-t border-slate-800 bg-slate-950/50 text-xs text-slate-400 flex items-center justify-between">
                      <span className="truncate">
                        Recent Node Event:{' '}
                        <span className="font-mono text-slate-200">
                          {faultHistory[0].serverName} ({faultHistory[0].event})
                        </span>{' '}
                        — {faultHistory[0].message}
                      </span>
                      <span className="font-mono text-slate-500 ml-2 shrink-0">
                        {new Date(faultHistory[0].timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}

          {activeTab === 'map' && (
            <TrafficMap
              events={liveEvents}
              selectedState={selectedState}
              onSelectState={setSelectedState}
              servedBy={servedBy}
              failoverUsed={failoverUsed}
              latestPerJunction={latestPerJunction}
              predictions={predictions}
              corridors={corridorHistories}
              expanded
            />
          )}

          {activeTab === 'lstm' && (
            <LstmForecastPanel
              corridors={corridorHistories}
              predictions={predictions}
              performance={performanceData}
              stale={aiOverview.stale}
            />
          )}

          {activeTab === 'dnn' && (
            <DnnCongestionPanel
              distribution={congestionDist}
              latestPerJunction={latestPerJunction}
              history={congestionHistory}
              stale={aiOverview.stale}
            />
          )}

          {activeTab === 'anomalies' && (
            <AutoencoderAnomalyPanel
              anomalies={anomalies}
              timeline={anomalyTimeline}
              totalAnalyzed={aiOverview.totalObservationsAnalyzed}
              health={aiHealth}
              onSimulateAnomaly={handleSimulateAnomaly}
            />
          )}

          {activeTab === 'performance' && (
            <ModelPerformancePanel
              performance={performanceData}
              modelStatus={modelStatusData}
            />
          )}

          {activeTab === 'telemetry' && (
            <LiveTelemetryPanel events={liveEvents} wsConnected={wsConnected} />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
