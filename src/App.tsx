import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Brain,
  Layers,
  Map as MapIcon,
  Radio,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type {
  AiOverview,
  AiServiceHealth,
  AnomalyRecord,
  CongestionCategory,
  CongestionRecord,
  CorridorObservation,
  DashboardOverview,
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

type NavTab = 'map' | 'lstm' | 'dnn' | 'anomalies' | 'performance' | 'telemetry';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'map', label: 'Traffic Map', shortLabel: 'Map', icon: MapIcon },
  { id: 'lstm', label: 'LSTM Forecasting', shortLabel: 'LSTM', icon: Brain },
  { id: 'dnn', label: 'DNN Congestion', shortLabel: 'DNN', icon: Layers },
  { id: 'anomalies', label: 'Anomaly Detection', shortLabel: 'Anomalies', icon: ShieldAlert },
  { id: 'performance', label: 'Model Performance', shortLabel: 'Models', icon: BarChart3 },
  { id: 'telemetry', label: 'Live Telemetry', shortLabel: 'Telemetry', icon: Radio },
];

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('map');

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
        aiOvRes,
        aiHealthRes,
        predRes,
        congRes,
        anomRes,
        timelineRes,
        histRes,
        perfRes,
        statusRes,
      ] = await Promise.all([
        fetch('/api/dashboard/overview'),
        fetch('/api/servers/status'),
        fetch('/api/ai/overview'),
        fetch('/api/ai/health'),
        fetch('/api/ai/predictions?limit=40'),
        fetch('/api/ai/congestion?limit=40'),
        fetch('/api/ai/anomalies?limit=40'),
        fetch('/api/ai/anomaly-timeline?limit=60'),
        fetch('/api/ai/traffic-history'),
        fetch('/api/ai/model-performance'),
        fetch('/api/ai/model-status'),
      ]);

      if (ovRes.ok) setOverview(await ovRes.json());
      if (srvRes.ok) setServers(await srvRes.json());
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

  const toggleNode = useCallback(
    async (server: ServerStatus) => {
      setBusyNode(server.serverName);
      try {
        const action = server.status === 'ACTIVE' ? 'stop' : 'start';
        await fetch(`/api/servers/${server.serverName}/${action}`, { method: 'POST' });
        await fetchAllData();
        if (selectedState !== 'All') await fetchStateRoute(selectedState);
      } finally {
        setBusyNode(null);
      }
    },
    [fetchAllData, fetchStateRoute, selectedState]
  );

  const handleSimulateAnomaly = useCallback(
    async (junctionId: string) => {
      await fetch('/api/ai/simulate-anomaly', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ junctionId }),
      });
      await fetchAllData();
    },
    [fetchAllData]
  );

  const compactNavSwitcher = (
    <div className="flex items-center gap-0.5 bg-slate-900/90 border border-slate-800 rounded-lg p-0.5 overflow-x-auto max-w-full">
      {NAV_ITEMS.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id)}
            className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              active
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
            }`}
          >
            {item.shortLabel}
          </button>
        );
      })}
    </div>
  );

  if (activeTab === 'map') {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[#070b14] text-slate-100">
        <TrafficMap
          events={liveEvents}
          selectedState={selectedState}
          onSelectState={setSelectedState}
          servedBy={servedBy}
          failoverUsed={failoverUsed}
          latestPerJunction={latestPerJunction}
          congestionHistory={congestionHistory}
          predictions={predictions}
          anomalies={anomalies}
          anomalyTimeline={anomalyTimeline}
          corridors={corridorHistories}
          servers={servers}
          aiOverview={aiOverview}
          aiHealth={aiHealth}
          wsConnected={wsConnected}
          onRefresh={fetchAllData}
          onToggleNode={toggleNode}
          onSimulateAnomaly={handleSimulateAnomaly}
          busyNode={busyNode}
          activeNavSlot={compactNavSwitcher}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090E1A] text-slate-100 flex flex-col">
      {/* Compact Top Navigation Header for Analytical Views */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-50 whitespace-nowrap">
              ADAPTIVE TRAFFIC AI
            </div>
            <div className="text-[11px] text-slate-400 whitespace-nowrap hidden sm:block">
              Smart City Traffic Intelligence &amp; Management
            </div>
          </div>
        </div>

        <nav className="flex items-center gap-1 overflow-x-auto max-w-full">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-sky-600/20 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden md:flex items-center gap-2 text-xs font-mono text-slate-400">
            <span className={aiHealth.dlServiceStatus === 'ONLINE' ? 'text-emerald-400' : 'text-amber-400'}>
              DL {aiHealth.dlServiceStatus}
            </span>
            <span className="text-slate-700">|</span>
            <span className={wsConnected ? 'text-emerald-400' : 'text-amber-400'}>
              {wsConnected ? 'Live' : 'Sync'}
            </span>
          </div>
          <button
            onClick={fetchAllData}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg whitespace-nowrap shrink-0 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Data
          </button>
        </div>
      </header>

      <main className="flex-1 p-5 sm:p-6 max-w-[1440px] w-full mx-auto space-y-5">
        {overview.failures > 0 && (
          <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{overview.alerts} — Regional failover active.</span>
          </div>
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
  );
}

export default App;
