import crypto from 'node:crypto';
import type {
  CongestionCategory,
  DashboardOverview,
  FaultTimelineEntry,
  ServerStatus,
  TrafficEvent,
} from '../src/types/traffic.js';

interface RoadSegmentSpec {
  startLat: number;
  startLon: number;
  endLat: number;
  endLon: number;
}

interface CitySpec {
  state: string;
  city: string;
  junctionId: string;
  region: string;
  prefix: string;
  lat: number;
  lon: number;
  corridors: RoadSegmentSpec[];
}

const CITIES: CitySpec[] = [
  {
    state: 'Karnataka',
    city: 'Bengaluru',
    junctionId: 'BLR-CORR-01',
    region: 'SOUTH',
    prefix: 'KA',
    lat: 12.9716,
    lon: 77.5946,
    corridors: [
      { startLat: 12.9172, startLon: 77.6228, endLat: 12.9716, endLon: 77.5946 }, // Silk Board -> MG Road
      { startLat: 12.9716, startLon: 77.5946, endLat: 13.0358, endLon: 77.5970 }, // MG Road -> Hebbal
      { startLat: 12.9562, startLon: 77.7019, endLat: 12.9716, endLon: 77.5946 }, // Marathahalli -> MG Road
    ],
  },
  {
    state: 'Delhi',
    city: 'Delhi',
    junctionId: 'DEL-CORR-01',
    region: 'NORTH',
    prefix: 'DL',
    lat: 28.6315,
    lon: 77.2167,
    corridors: [
      { startLat: 28.5672, startLon: 77.2100, endLat: 28.6315, endLon: 77.2167 }, // AIIMS -> Connaught Place
      { startLat: 28.6315, startLon: 77.2167, endLat: 28.6692, endLon: 77.2290 }, // CP -> Kashmere Gate
      { startLat: 28.5921, startLon: 77.0460, endLat: 28.6315, endLon: 77.2167 }, // Dwarka Link -> CP
    ],
  },
  {
    state: 'Maharashtra',
    city: 'Mumbai',
    junctionId: 'MUM-CORR-01',
    region: 'WEST',
    prefix: 'MH',
    lat: 19.0760,
    lon: 72.8777,
    corridors: [
      { startLat: 18.9220, startLon: 72.8347, endLat: 19.0178, endLon: 72.8478 }, // Colaba -> Dadar
      { startLat: 19.0178, startLon: 72.8478, endLat: 19.0760, endLon: 72.8777 }, // Dadar -> BKC / Kurla
      { startLat: 19.0760, startLon: 72.8777, endLat: 19.1663, endLon: 72.8526 }, // BKC -> Goregaon WEH
    ],
  },
];

interface RegionalNode {
  serverName: string;
  region: string;
  online: boolean;
  lastHeartbeat: number;
  events: TrafficEvent[];
}

type StreamListener = (batch: TrafficEvent[]) => void;

/**
 * In-memory simulated regional traffic generator and simple 3-node failover engine.
 * Note: All telemetry is synthetically simulated for demonstration purposes.
 */
export class TrafficPlatformEngine {
  private readonly nodes = new Map<string, RegionalNode>();
  private readonly recentEvents: TrafficEvent[] = [];
  private readonly faultHistory: FaultTimelineEntry[] = [];
  private readonly streamListeners = new Set<StreamListener>();

  private totalProcessed = 0;
  private lastSecondCount = 0;
  private simulatorTimer?: NodeJS.Timeout;

  private static readonly MAX_NODE_EVENTS = 1500;
  private static readonly MAX_RECENT_EVENTS = 300;

  constructor() {
    const now = Date.now();
    for (const def of [
      { name: 'server-blr', region: 'SOUTH' },
      { name: 'server-del', region: 'NORTH' },
      { name: 'server-mum', region: 'WEST' },
    ]) {
      this.nodes.set(def.name, {
        serverName: def.name,
        region: def.region,
        online: true,
        lastHeartbeat: now,
        events: [],
      });
    }

    // Seed initial simulated events so the map and telemetry table populate immediately
    for (let i = 0; i < 10; i++) {
      this.ingestBatch(this.generateBatch(120), false);
    }
  }

  public start(): void {
    if (this.simulatorTimer) return;
    this.simulatorTimer = setInterval(() => {
      const batchSize = 90 + Math.floor(Math.random() * 80);
      this.ingestBatch(this.generateBatch(batchSize), true);
      const now = Date.now();
      for (const node of this.nodes.values()) {
        if (node.online) node.lastHeartbeat = now;
      }
    }, 1000);
  }

  public stop(): void {
    if (this.simulatorTimer) {
      clearInterval(this.simulatorTimer);
      this.simulatorTimer = undefined;
    }
  }

  public subscribeStream(listener: StreamListener): () => void {
    this.streamListeners.add(listener);
    return () => this.streamListeners.delete(listener);
  }

  private generateBatch(batchSize: number): TrafficEvent[] {
    const batch: TrafficEvent[] = [];
    const now = Date.now();

    for (let i = 0; i < batchSize; i++) {
      const r = Math.random();
      const spec = r < 0.55 ? CITIES[0] : r < 0.78 ? CITIES[1] : CITIES[2];
      const seg = spec.corridors[Math.floor(Math.random() * spec.corridors.length)];
      const t = Math.random();
      const jitterLat = (Math.random() - 0.5) * 0.0045;
      const jitterLon = (Math.random() - 0.5) * 0.0045;
      const lat = seg.startLat + (seg.endLat - seg.startLat) * t + jitterLat;
      const lon = seg.startLon + (seg.endLon - seg.startLon) * t + jitterLon;

      const speed = Math.floor(Math.random() * 78) + 6;
      const congestionLevel =
        speed < 18
          ? Math.floor(Math.random() * 25) + 75
          : speed < 36
            ? Math.floor(Math.random() * 25) + 50
            : speed < 54
              ? Math.floor(Math.random() * 25) + 25
              : Math.floor(Math.random() * 24);
      const congestionCategory: CongestionCategory =
        congestionLevel >= 75
          ? 'SEVERE'
          : congestionLevel >= 55
            ? 'HIGH'
            : congestionLevel >= 30
              ? 'MODERATE'
              : 'LOW';

      const vehicleDensity = Number(Math.max(8, Math.min(96, 10 + congestionLevel * 0.82)).toFixed(1));
      const trafficVolume = Number(Math.max(24, vehicleDensity * speed * 0.14).toFixed(1));
      const queueLength = Number(Math.max(0, (vehicleDensity - 22) * 0.58).toFixed(1));

      batch.push({
        eventId: crypto.randomUUID(),
        vehicleId: `${spec.prefix}-0${Math.floor(Math.random() * 9) + 1}-${1000 + Math.floor(Math.random() * 9000)}`,
        junctionId: spec.junctionId,
        state: spec.state,
        city: spec.city,
        region: spec.region,
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lon.toFixed(6)),
        speed,
        congestionLevel,
        congestionCategory,
        trafficVolume,
        vehicleDensity,
        queueLength,
        timestamp: now,
      });
    }
    return batch;
  }

  private ingestBatch(events: TrafficEvent[], broadcast = true): void {
    for (const ev of events) {
      this.recentEvents.unshift(ev);
      if (this.recentEvents.length > TrafficPlatformEngine.MAX_RECENT_EVENTS) {
        this.recentEvents.pop();
      }
      for (const node of this.nodes.values()) {
        if (node.online && (node.region === ev.region || node.serverName === 'server-del')) {
          node.events.unshift(ev);
          if (node.events.length > TrafficPlatformEngine.MAX_NODE_EVENTS) {
            node.events.pop();
          }
        }
      }
    }

    this.lastSecondCount = events.length;
    this.totalProcessed += events.length;

    if (broadcast && events.length > 0) {
      const sample = events.slice(0, 20);
      for (const listener of this.streamListeners) {
        listener(sample);
      }
    }
  }

  public stopNode(serverName: string): ServerStatus | null {
    const node = this.nodes.get(serverName);
    if (!node) return null;
    node.online = false;
    this.faultHistory.unshift({
      id: crypto.randomUUID(),
      serverName,
      event: 'FAILED',
      message: `Simulated node ${serverName} (${node.region}) stopped. Requests fail over to an active node.`,
      timestamp: Date.now(),
    });
    if (this.faultHistory.length > 30) this.faultHistory.pop();
    return this.toServerStatus(node);
  }

  public startNode(serverName: string): ServerStatus | null {
    const node = this.nodes.get(serverName);
    if (!node) return null;
    node.online = true;
    node.lastHeartbeat = Date.now();
    this.faultHistory.unshift({
      id: crypto.randomUUID(),
      serverName,
      event: 'RECOVERED',
      message: `Simulated node ${serverName} (${node.region}) restored to active pool.`,
      timestamp: Date.now(),
    });
    if (this.faultHistory.length > 30) this.faultHistory.pop();
    return this.toServerStatus(node);
  }

  private toServerStatus(node: RegionalNode): ServerStatus {
    return {
      serverName: node.serverName,
      region: node.region,
      status: node.online ? 'ACTIVE' : 'FAILED',
      lastHeartbeat: node.lastHeartbeat,
      storedCount: node.events.length,
    };
  }

  public getServersStatus(): ServerStatus[] {
    return Array.from(this.nodes.values()).map((n) => this.toServerStatus(n));
  }

  public getFaultHistory(): FaultTimelineEntry[] {
    return this.faultHistory;
  }

  public getLiveTraffic(limit = 50): TrafficEvent[] {
    return this.recentEvents.slice(0, limit);
  }

  public getTrafficByState(state: string): {
    events: TrafficEvent[];
    servedBy: string;
    primaryNode: string;
    failoverUsed: boolean;
  } {
    const normalized = state.toLowerCase();
    let primary = 'server-mum';
    let order = ['server-mum', 'server-blr', 'server-del'];

    if (normalized === 'karnataka') {
      primary = 'server-blr';
      order = ['server-blr', 'server-del', 'server-mum'];
    } else if (normalized === 'delhi') {
      primary = 'server-del';
      order = ['server-del', 'server-mum', 'server-blr'];
    }

    for (const candidateName of order) {
      const node = this.nodes.get(candidateName);
      if (node?.online) {
        const events = node.events
          .filter((e) => e.state.toLowerCase() === normalized)
          .slice(0, 100);
        return {
          events,
          servedBy: candidateName,
          primaryNode: primary,
          failoverUsed: candidateName !== primary,
        };
      }
    }

    return {
      events: [],
      servedBy: 'none',
      primaryNode: primary,
      failoverUsed: true,
    };
  }

  public getDashboardOverview(): DashboardOverview {
    const statuses = this.getServersStatus();
    const activeServers = statuses.filter((s) => s.status === 'ACTIVE').length;
    const failures = statuses.length - activeServers;
    const systemHealth = `${Math.round((activeServers * 100) / Math.max(1, statuses.length))}%`;

    return {
      trafficLoad: this.totalProcessed,
      activeServers,
      failures,
      alerts: failures > 0 ? 'Simulated Node Offline (Failover Active)' : 'All Simulated Nodes Active',
      systemHealth,
      eventsPerSecond: this.lastSecondCount,
      totalProcessed: this.totalProcessed,
    };
  }
}
