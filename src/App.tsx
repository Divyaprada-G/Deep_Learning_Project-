import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Brain,
  Database,
  Layers,
  LogOut,
  Play,
  RefreshCw,
  Server,
  ShieldAlert,
  Square,
  User,
} from 'lucide-react';
import type {
  AdaptiveRecommendation,
  AiOverview,
  AiServiceHealth,
  AnomalyRecord,
  CongestionCategory,
  CongestionRecord,
  CorridorObservation,
  DashboardOverview,
  FaultTimelineEntry,
  KafkaTopicStats,
  PredictionRecord,
  ReplicationStats,
  ServerStatus,
  TrafficEvent,
} from './types/traffic';
import { TrafficMap } from './components/TrafficMap';
import { AuthModal } from './components/AuthModal';
import { LstmForecastPanel } from './components/LstmForecastPanel';
import { DnnCongestionPanel } from './components/DnnCongestionPanel';
import { AutoencoderAnomalyPanel } from './components/AutoencoderAnomalyPanel';
import { ModelPerformancePanel } from './components/ModelPerformancePanel';

type NavTab = 'overview' | 'lstm' | 'dnn' | 'anomalies' | 'performance';
const STATES = ['All', 'Karnataka', 'Delhi', 'Maharashtra'] as const;

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Command Overview', icon: Activity },
  { id: 'lstm', label: 'LSTM Forecasting', icon: Brain },
  { id: 'dnn', label: 'DNN Congestion', icon: Layers },
  { id: 'anomalies', label: 'Anomaly Detection', icon: ShieldAlert },
  { id: 'performance', label: 'Model Performance', icon: BarChart3 },
];

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');

  // Existing distributed infrastructure state
  const [overview, setOverview] = useState<DashboardOverview>({
    trafficLoad: 0,
    activeServers: 3,
    failures: 0,
    alerts: 'All Systems Normal',
    systemHealth: '100%',
    eventsPerSecond: 0,
    dlqCount: 0,
    totalProcessed: 0,
  });
  const [servers, setServers] = useState<ServerStatus[]>([]);
  const [replication, setReplication] = useState<ReplicationStats>({
    status: 'Healthy',
    'BLR->DEL': 'Synced',
    'DEL->MUM': 'Synced',
  });
  const [liveEvents, setLiveEvents] = useState<TrafficEvent[]>([]);
  const [faultHistory, setFaultHistory] = useState<FaultTimelineEntry[]>([]);
  const [selectedState, setSelectedState] = useState<(typeof STATES)[number]>('All');
  const [servedBy, setServedBy] = useState<string | null>(null);
  const [failoverUsed, setFailoverUsed] = useState(false);

  // Phase 2 Deep Learning Integration state
  const [aiOverview, setAiOverview] = useState<AiOverview>({
    totalVehiclesProcessed: 0,
    currentTrafficVolume: 0,
    predictedFutureVolume: 0,
    currentCongestionLevel: 'UNKNOWN',
    activeAnomaliesCount: 0,
    totalObservationsAnalyzed: 0,
    activeJunctions: 3,
    dlServiceStatus: 'ONLINE',
    circuitBreakerState: 'CLOSED',
    stale: false,
    lastUpdatedAt: null,
  });
  const [aiHealth, setAiHealth] = useState<AiServiceHealth>({
    dlServiceStatus: 'ONLINE',
    circuitBreakerState: 'CLOSED',
    consecutiveFailures: 0,
    lastSuccessfulInferenceAt: null,
    lastError: null,
    staleFallbackActive: false,
    modelsLoaded: true,
    pythonProcessManaged: true,
    pythonProcessRunning: true,
  });
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [corridorHistories, setCorridorHistories] = useState<Record<string, CorridorObservation[]>>({});
  const [congestionDist, setCongestionDist] = useState<Record<CongestionCategory, number>>({
    LOW: 0,
    MODERATE: 0,
    HIGH: 0,
    SEVERE: 0,
  });
  const [latestPerJunction, setLatestPerJunction] = useState<CongestionRecord[]>([]);
  const [congestionHistory, setCongestionHistory] = useState<CongestionRecord[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyRecord[]>([]);
  const [recommendations, setRecommendations] = useState<AdaptiveRecommendation[]>([]);
  const [kafkaTopics, setKafkaTopics] = useState<KafkaTopicStats[]>([]);
  const [performanceData, setPerformanceData] = useState<Record<string, unknown> | null>(null);
  const [modelStatusData, setModelStatusData] = useState<Record<string, unknown> | null>(null);

  const [wsConnected, setWsConnected] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState<string | null>(null);
  const [busyNode, setBusyNode] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const fetchAllData = useCallback(async () => {
    try {
      const [
        ovRes,
        srvRes,
        repRes,
        fhRes,
        aiOvRes,
        aiHealthRes,
        predRes,
        congRes,
        anomRes,
        histRes,
        anaRes,
        perfRes,
        statusRes,
      ] = await Promise.all([
        fetch('/api/dashboard/overview'),
        fetch('/api/servers/status'),
        fetch('/api/data/replication'),
        fetch('/api/faults/history'),
        fetch('/api/ai/overview'),
        fetch('/api/ai/health'),
        fetch('/api/ai/predictions?limit=40'),
        fetch('/api/ai/congestion?limit=30'),
        fetch('/api/ai/anomalies?limit=40'),
        fetch('/api/ai/traffic-history'),
        fetch('/api/ai/analytics'),
        fetch('/api/ai/model-performance'),
        fetch('/api/ai/model-status'),
      ]);

      if (ovRes.ok) setOverview(await ovRes.json());
      if (srvRes.ok) setServers(await srvRes.json());
      if (repRes.ok) setReplication(await repRes.json());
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
      if (histRes.ok) {
        const h = await histRes.json();
        if (h.corridors) setCorridorHistories(h.corridors);
      }
      if (anaRes.ok) {
        const a = await anaRes.json();
        if (a.recommendations) setRecommendations(a.recommendations);
        if (a.kafkaTopics) setKafkaTopics(a.kafkaTopics);
      }
      if (perfRes.ok) setPerformanceData(await perfRes.json());
      if (statusRes.ok) setModelStatusData(await statusRes.json());
    } catch {
      // Preserve last known state on transient network glitch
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
      setLiveEvents((prev) => [...events, ...prev.filter((e) => e.state !== stateName)].slice(0, 160));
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
        if (!closed) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
      ws.onmessage = (msg) => {
        try {
          const data = JSON.parse(msg.data);
          if (data.overview) setOverview(data.overview);
          if (data.servers) setServers(data.servers);
          if (data.replication) setReplication(data.replication);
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
            }
            if (data.latestAnomaly) {
              setAnomalies((prev) => [data.latestAnomaly, ...prev].slice(0, 50));
            }
          }
          if (Array.isArray(data.events) && data.events.length > 0) {
            setLiveEvents((prev) => [...data.events, ...prev].slice(0, 160));
          }
        } catch {
          // Ignore malformed WS payload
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
      if (selectedState !== 'All') {
        await fetchStateRoute(selectedState);
      }
    } finally {
      setBusyNode(null);
    }
  };

  const handleSimulateAnomaly = async (roadId: string) => {
    await fetch('/api/ai/simulate-anomaly', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roadId }),
    });
    await fetchAllData();
  };

  const handleToggleDlService = async (action: 'stop' | 'start') => {
    await fetch(`/api/ai/chaos/${action}`, { method: 'POST' });
    await fetchAllData();
  };

  const activeTabLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Command Overview';

  return (
    <div className="min-h-screen bg-[#090E1A] text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950/80 flex flex-col justify-between">
        <div>
          <div className="px-5 py-5 border-b border-slate-800">
            <div className="text-sm font-bold tracking-tight text-slate-50 whitespace-nowrap">
              Adaptive Traffic Command
            </div>
            <div className="text-xs text-slate-400 mt-1">
              Deep Learning · Distributed Grid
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

        {/* Quiet Infrastructure Summary */}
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
            <span>Circuit Breaker</span>
            <span className="font-mono text-slate-200">{aiHealth.circuitBreakerState}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>WebSocket</span>
            <span
              className={`font-mono ${wsConnected ? 'text-emerald-400' : 'text-amber-400'}`}
            >
              {wsConnected ? 'Connected' : 'Reconnecting'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb — Stream Metadata — Primary Action */}
        <header className="sticky top-0 z-20 border-b border-slate-800 bg-[#090E1A]/95 backdrop-blur px-6 py-3.5 flex items-center justify-between gap-6">
          <div className="text-sm font-medium text-slate-200 truncate">
            Smart City Grid <span className="text-slate-500 mx-1.5">/</span>{' '}
            <span className="text-slate-50 font-semibold">{activeTabLabel}</span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <button
              onClick={fetchAllData}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-slate-100 bg-slate-900 border border-slate-800 rounded-lg whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>

            {currentUser ? (
              <div className="flex items-center gap-2 text-xs text-slate-200 whitespace-nowrap shrink-0">
                <User className="w-3.5 h-3.5 text-sky-400" />
                <span className="font-medium">{currentUser}</span>
                <button
                  onClick={() => setCurrentUser(null)}
                  className="text-slate-400 hover:text-slate-200 p-1"
                  title="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded-lg whitespace-nowrap shrink-0 transition-colors"
              >
                <User className="w-3.5 h-3.5" />
                Operator Sign In
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {/* Stale / Fault Banner */}
          {(overview.failures > 0 || aiOverview.stale) && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  {overview.failures > 0 && `Regional Storage Alert: ${overview.alerts}. `}
                  {aiOverview.stale &&
                    `Deep Learning Engine ${aiHealth.dlServiceStatus} (Circuit ${aiHealth.circuitBreakerState}) — showing cached last-known results; ingestion continues normally.`}
                </span>
              </div>
              {aiOverview.stale && (
                <button
                  onClick={() => handleToggleDlService('start')}
                  className="px-3 py-1 bg-slate-900 border border-slate-700 rounded text-slate-100 hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Reconnect DL Engine
                </button>
              )}
            </div>
          )}

          {/* Section A: Traffic Intelligence Overview Strip (always accessible on Overview, or top KPIs) */}
          {activeTab === 'overview' && (
            <>
              <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-400 block">Vehicles Processed</span>
                  <span className="text-xl font-bold font-mono text-slate-50 mt-1.5 block">
                    {aiOverview.totalVehiclesProcessed.toLocaleString()}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1 block font-mono">
                    {overview.eventsPerSecond ?? 0} ev/s live
                  </span>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-400 block">Current Corridor Vol</span>
                  <span className="text-xl font-bold font-mono text-sky-400 mt-1.5 block">
                    {aiOverview.currentTrafficVolume}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1 block">5-min aggregate</span>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-400 block">LSTM Predicted Vol</span>
                  <span className="text-xl font-bold font-mono text-amber-400 mt-1.5 block">
                    {aiOverview.predictedFutureVolume}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1 block">
                    {aiOverview.stale ? 'Cached · Stale' : '+5m forecast'}
                  </span>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-400 block">Congestion State</span>
                  <span className="text-xl font-bold font-mono text-slate-50 mt-1.5 block">
                    {aiOverview.currentCongestionLevel}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1 block">DNN classifier</span>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-400 block">Active Anomalies</span>
                  <span className="text-xl font-bold font-mono text-rose-400 mt-1.5 block">
                    {aiOverview.activeAnomaliesCount}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1 block">
                    Autoencoder alerts
                  </span>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <span className="text-xs text-slate-400 block">Active Junctions / DL</span>
                  <span className="text-xl font-bold font-mono text-emerald-400 mt-1.5 block">
                    {aiOverview.activeJunctions} · {aiOverview.dlServiceStatus}
                  </span>
                  <span className="text-[11px] text-slate-400 mt-1 block font-mono">
                    Nodes {overview.activeServers}/{overview.activeServers + overview.failures}
                  </span>
                </div>
              </section>

              {/* Main 2-Column Operational Workspace */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* Left 7 Cols: Regional Map + Live Telemetry + Adaptive Recommendations */}
                <div className="xl:col-span-7 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-1">
                      {STATES.map((st) => (
                        <button
                          key={st}
                          onClick={() => setSelectedState(st)}
                          className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                            selectedState === st
                              ? 'bg-sky-600 text-white'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>

                    <span className="text-xs text-slate-400 font-mono">
                      Cluster Health: {overview.systemHealth}
                    </span>
                  </div>

                  <TrafficMap
                    events={liveEvents}
                    selectedState={selectedState}
                    servedBy={servedBy}
                    failoverUsed={failoverUsed}
                  />

                  {/* Adaptive Traffic Intelligence Recommendations */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold text-slate-100">
                          Adaptive Traffic Intelligence Advisories
                        </h2>
                        <p className="text-xs text-slate-400">
                          Rule-based decision layer driven by LSTM + DNN + Autoencoder outputs (advisory simulation only)
                        </p>
                      </div>
                    </div>

                    {recommendations.length === 0 ? (
                      <p className="text-xs text-slate-400 py-2">
                        Traffic flows are within nominal thresholds; no advisory interventions triggered.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-800">
                        {recommendations.slice(0, 5).map((rec) => (
                          <div key={rec.id} className="py-2.5 first:pt-1 last:pb-1 text-xs space-y-1">
                            <div className="flex items-center justify-between">
                              <span
                                className={`font-semibold font-mono ${
                                  rec.severity === 'CRITICAL'
                                    ? 'text-rose-400'
                                    : rec.severity === 'WARNING'
                                      ? 'text-amber-400'
                                      : 'text-sky-400'
                                }`}
                              >
                                {rec.roadId} · {rec.ruleTriggered}
                              </span>
                              <span className="text-slate-500 font-mono">
                                {new Date(rec.timestamp).toLocaleTimeString()}
                              </span>
                            </div>
                            <p className="text-slate-300">{rec.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Section F: Live Telemetry Table */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
                    <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
                      <h2 className="text-sm font-semibold text-slate-100">
                        Live Vehicle Telemetry Stream
                      </h2>
                      <span className="text-xs font-mono text-slate-400">
                        WebSocket {wsConnected ? 'Active' : 'Reconnecting'}
                      </span>
                    </div>
                    <div className="overflow-x-auto max-h-64 overflow-y-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800 sticky top-0">
                          <tr>
                            <th className="px-4 py-2.5 font-medium">Vehicle</th>
                            <th className="px-4 py-2.5 font-medium">City / Region</th>
                            <th className="px-4 py-2.5 font-medium text-right">Speed</th>
                            <th className="px-4 py-2.5 font-medium text-right">Congestion</th>
                            <th className="px-4 py-2.5 font-medium text-right">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70 font-mono">
                          {liveEvents
                            .filter(
                              (e) =>
                                selectedState === 'All' ||
                                e.state.toLowerCase() === selectedState.toLowerCase()
                            )
                            .slice(0, 12)
                            .map((ev) => (
                              <tr key={ev.eventId} className="hover:bg-slate-800/30">
                                <td className="px-4 py-2 text-slate-200">{ev.vehicleId}</td>
                                <td className="px-4 py-2 font-sans text-slate-300">
                                  {ev.city} · {ev.region}
                                </td>
                                <td className="px-4 py-2 text-right text-sky-400">
                                  {ev.speed} km/h
                                </td>
                                <td className="px-4 py-2 text-right text-slate-200">
                                  {ev.congestionLevel}%
                                </td>
                                <td className="px-4 py-2 text-right text-slate-400">
                                  {new Date(ev.timestamp).toLocaleTimeString()}
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Right 5 Cols: Distributed Storage Failover, Replication, Kafka AI Topics & Fault Log */}
                <div className="xl:col-span-5 space-y-6">
                  {/* Regional Storage Nodes */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Server className="w-4 h-4 text-sky-400" />
                        <h2 className="text-sm font-semibold text-slate-100">
                          Regional Storage &amp; Failover
                        </h2>
                      </div>
                      <span className="text-xs font-mono text-slate-400">HB 5s / TO 15s</span>
                    </div>

                    <div className="divide-y divide-slate-800">
                      {servers.map((srv) => {
                        const isActive = srv.status === 'ACTIVE';
                        return (
                          <div
                            key={srv.serverName}
                            className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                          >
                            <div className="text-xs">
                              <div className="font-mono font-semibold text-slate-100">
                                {srv.serverName} · {srv.region}{' '}
                                <span
                                  className={`ml-1.5 ${
                                    isActive ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  ({srv.status})
                                </span>
                              </div>
                              <div className="text-slate-400 font-mono mt-0.5">
                                Stored {(srv.storedCount ?? 0).toLocaleString()} · Replicated{' '}
                                {(srv.replicatedCount ?? 0).toLocaleString()}
                              </div>
                            </div>

                            <button
                              disabled={busyNode === srv.serverName}
                              onClick={() => toggleNode(srv)}
                              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition-colors ${
                                isActive
                                  ? 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border-rose-500/30'
                                  : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30'
                              }`}
                            >
                              {isActive ? (
                                <>
                                  <Square className="w-3 h-3" /> Stop Node
                                </>
                              ) : (
                                <>
                                  <Play className="w-3 h-3" /> Restore
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Cross-Region Replication */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Database className="w-4 h-4 text-sky-400" />
                        <h2 className="text-sm font-semibold text-slate-100">
                          Replication Pipeline
                        </h2>
                      </div>
                      <span
                        className={`text-xs font-medium ${
                          replication.status === 'Healthy' ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {replication.status}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono">
                      <div>
                        <span className="text-slate-100 font-semibold block">BLR</span>
                        <span className="text-[10px] text-slate-500">SOUTH</span>
                      </div>
                      <div className="text-center">
                        <ArrowRight className="w-4 h-4 text-sky-400 mx-auto" />
                        <span className="text-[10px] text-slate-400">{replication['BLR->DEL']}</span>
                      </div>
                      <div>
                        <span className="text-slate-100 font-semibold block">DEL</span>
                        <span className="text-[10px] text-slate-500">NORTH</span>
                      </div>
                      <div className="text-center">
                        <ArrowRight className="w-4 h-4 text-sky-400 mx-auto" />
                        <span className="text-[10px] text-slate-400">{replication['DEL->MUM']}</span>
                      </div>
                      <div>
                        <span className="text-slate-100 font-semibold block">MUM</span>
                        <span className="text-[10px] text-slate-500">WEST</span>
                      </div>
                    </div>
                  </div>

                  {/* Kafka Event Bus Topics */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
                    <h2 className="text-sm font-semibold text-slate-100">
                      Kafka Event Bus Topics
                    </h2>
                    <div className="divide-y divide-slate-800 text-xs font-mono">
                      {kafkaTopics.map((t) => (
                        <div key={t.topic} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between">
                          <span className="text-slate-300 truncate pr-2">{t.topic}</span>
                          <span className="text-sky-400 shrink-0">
                            {t.publishedCount.toLocaleString()} msgs
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Fault Timeline */}
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
                    <h2 className="text-sm font-semibold text-slate-100">
                      Cluster Fault &amp; Recovery Timeline
                    </h2>
                    {faultHistory.length === 0 ? (
                      <p className="text-xs text-slate-400">
                        All regional storage nodes nominal. Stop a node above to observe automatic failover.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-800 max-h-48 overflow-y-auto">
                        {faultHistory.slice(0, 8).map((entry) => (
                          <div key={entry.id} className="py-2 first:pt-0 last:pb-0 text-xs">
                            <div className="flex items-center justify-between font-mono">
                              <span
                                className={
                                  entry.event === 'FAILED' ? 'text-rose-400' : 'text-emerald-400'
                                }
                              >
                                {entry.serverName} · {entry.event}
                              </span>
                              <span className="text-slate-500">
                                {new Date(entry.timestamp).toLocaleTimeString()}
                              </span>
                            </div>
                            <p className="text-slate-300 mt-0.5">{entry.message}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {activeTab === 'lstm' && (
            <LstmForecastPanel
              corridors={corridorHistories}
              predictions={predictions}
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
              totalAnalyzed={aiOverview.totalObservationsAnalyzed}
              health={aiHealth}
              onSimulateAnomaly={handleSimulateAnomaly}
              onToggleDlService={handleToggleDlService}
            />
          )}

          {activeTab === 'performance' && (
            <ModelPerformancePanel
              performance={performanceData as never}
              modelStatus={modelStatusData as never}
            />
          )}
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(u) => setCurrentUser(u)}
      />
    </div>
  );
}

export default App;
