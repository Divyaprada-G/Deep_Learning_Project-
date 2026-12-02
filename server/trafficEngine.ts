import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type {
  AuthResponse,
  DashboardOverview,
  FaultTimelineEntry,
  ReplicationStats,
  ServerStatus,
  StateTrendStats,
  TrafficEvent,
} from '../src/types/traffic.js';

// In-memory Redis cache mock (matches web.md Redis stub pattern)
const redisStore = new Map<string, { value: unknown; expiresAt: number }>();
export const redisCache = {
  get: <T>(key: string): T | null => {
    const entry = redisStore.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      redisStore.delete(key);
      return null;
    }
    return entry.value as T;
  },
  set: (key: string, value: unknown, ttlMs = 2000): void => {
    redisStore.set(key, { value, expiresAt: Date.now() + ttlMs });
  },
  del: (key: string): void => {
    redisStore.delete(key);
  },
};

interface CitySpec {
  state: string;
  city: string;
  region: string;
  prefix: string;
  lat: number;
  lon: number;
}

const CITIES: CitySpec[] = [
  { state: 'Karnataka', city: 'Bengaluru', region: 'SOUTH', prefix: 'KA', lat: 12.9716, lon: 77.5946 },
  { state: 'Delhi', city: 'Delhi', region: 'NORTH', prefix: 'DL', lat: 28.7041, lon: 77.1025 },
  { state: 'Maharashtra', city: 'Mumbai', region: 'WEST', prefix: 'MH', lat: 19.0760, lon: 72.8777 },
];

interface StorageNodeState {
  serverName: string;
  region: string;
  online: boolean;
  events: TrafficEvent[];
  replicatedCount: number;
}

interface StoredUser {
  id: number;
  username: string;
  passwordHash: string;
  fullName: string;
}

type StreamListener = (batch: TrafficEvent[]) => void;

export class TrafficPlatformEngine {
  private readonly storageNodes = new Map<string, StorageNodeState>();
  private readonly healthRegistry = new Map<string, ServerStatus>();
  private readonly replicationQueues = new Map<string, TrafficEvent[]>();
  private readonly stateAnalytics = new Map<string, TrafficEvent[]>();
  private readonly recentEvents: TrafficEvent[] = [];
  private readonly dlqEvents: Array<{ event: Partial<TrafficEvent>; reason: string; timestamp: number }> = [];
  private readonly faultHistory: FaultTimelineEntry[] = [];
  private readonly users = new Map<string, StoredUser>();
  private readonly streamListeners = new Set<StreamListener>();

  private totalProcessed = 0;
  private totalReplicated = 0;
  private lastSecondCount = 0;
  private nextUserId = 1;
  private simulatorTimer?: NodeJS.Timeout;
  private heartbeatTimer?: NodeJS.Timeout;
  private healthCheckTimer?: NodeJS.Timeout;
  private replicationTimer?: NodeJS.Timeout;

  private static readonly MAX_NODE_EVENTS = 4000;
  private static readonly MAX_ANALYTICS_PER_STATE = 5000;
  private static readonly MAX_RECENT_EVENTS = 300;
  private static readonly HEARTBEAT_TIMEOUT_MS = 15000;

  constructor() {
    this.initNodes();
    this.initUsers();
    this.seedInitialTelemetry();
  }

  private initNodes(): void {
    const defs = [
      { name: 'server-blr', region: 'SOUTH' },
      { name: 'server-del', region: 'NORTH' },
      { name: 'server-mum', region: 'WEST' },
    ];

    const now = Date.now();
    for (const d of defs) {
      this.storageNodes.set(d.name, {
        serverName: d.name,
        region: d.region,
        online: true,
        events: [],
        replicatedCount: 0,
      });
      this.healthRegistry.set(d.name, {
        serverName: d.name,
        region: d.region,
        status: 'ACTIVE',
        lastHeartbeat: now,
      });
    }

    this.replicationQueues.set('DELHI', []);
    this.replicationQueues.set('MUMBAI', []);

    this.stateAnalytics.set('Karnataka', []);
    this.stateAnalytics.set('Delhi', []);
    this.stateAnalytics.set('Maharashtra', []);
  }

  private initUsers(): void {
    const hash = bcrypt.hashSync('admin123', 8);
    this.users.set('operator', {
      id: this.nextUserId++,
      username: 'operator',
      passwordHash: hash,
      fullName: 'Traffic Operations Lead',
    });
  }

  private seedInitialTelemetry(): void {
    // Seed realistic initial state (matching 10k+ scale metric without slow startup)
    for (let i = 0; i < 18; i++) {
      const batch = this.generateBatch(140);
      this.ingestBatch(batch, false);
    }
  }

  public start(): void {
    if (this.simulatorTimer) return;

    // 1. Producer simulator every 1000ms
    this.simulatorTimer = setInterval(() => {
      const batchSize = 100 + Math.floor(Math.random() * 100);
      const batch = this.generateBatch(batchSize);
      this.ingestBatch(batch, true);
    }, 1000);

    // 2. Storage node heartbeats every 5000ms
    this.heartbeatTimer = setInterval(() => {
      const now = Date.now();
      for (const node of this.storageNodes.values()) {
        if (node.online) {
          this.processHeartbeat({
            serverName: node.serverName,
            region: node.region,
            status: 'ACTIVE',
            lastHeartbeat: now,
          });
        }
      }
    }, 5000);

    // 3. Fault detector check every 2000ms (15s timeout or instant failure tracking)
    this.healthCheckTimer = setInterval(() => {
      this.checkServerHealth();
    }, 2000);

    // 4. Replication manager push every 5000ms (BLR -> DEL -> MUM)
    this.replicationTimer = setInterval(() => {
      this.pushReplication();
    }, 5000);
  }

  public stop(): void {
    if (this.simulatorTimer) clearInterval(this.simulatorTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.healthCheckTimer) clearInterval(this.healthCheckTimer);
    if (this.replicationTimer) clearInterval(this.replicationTimer);
    this.simulatorTimer = undefined;
    this.heartbeatTimer = undefined;
    this.healthCheckTimer = undefined;
    this.replicationTimer = undefined;
  }

  public subscribeStream(listener: StreamListener): () => void {
    this.streamListeners.add(listener);
    return () => {
      this.streamListeners.delete(listener);
    };
  }

  private generateBatch(batchSize: number): TrafficEvent[] {
    const batch: TrafficEvent[] = [];
    const now = Date.now();

    for (let i = 0; i < batchSize; i++) {
      // Skew 60% Bengaluru / Karnataka, 20% Delhi, 20% Mumbai
      const r = Math.random();
      const idx = r < 0.6 ? 0 : r < 0.8 ? 1 : 2;
      const spec = CITIES[idx];

      const lat = spec.lat + (Math.random() - 0.5) * 0.12;
      const lon = spec.lon + (Math.random() - 0.5) * 0.12;
      const speed = Math.floor(Math.random() * 100);
      const congestionLevel =
        speed < 20
          ? Math.floor(Math.random() * 30) + 70
          : speed < 50
            ? Math.floor(Math.random() * 40) + 30
            : Math.floor(Math.random() * 30);

      batch.push({
        eventId: crypto.randomUUID(),
        vehicleId: `${spec.prefix}-0${Math.floor(Math.random() * 9) + 1}-${1000 + Math.floor(Math.random() * 9000)}`,
        state: spec.state,
        city: spec.city,
        region: spec.region,
        latitude: Number(lat.toFixed(6)),
        longitude: Number(lon.toFixed(6)),
        speed,
        congestionLevel,
        timestamp: now,
      });
    }
    return batch;
  }

  // Ingestion Service + Event Bus fan-out
  public ingestBatch(events: Partial<TrafficEvent>[], broadcast = true): { accepted: number; rejected: number } {
    if (!Array.isArray(events) || events.length === 0) {
      return { accepted: 0, rejected: 0 };
    }

    const validBatch: TrafficEvent[] = [];

    for (const raw of events) {
      if (
        !raw.vehicleId ||
        typeof raw.vehicleId !== 'string' ||
        raw.vehicleId.trim().length === 0 ||
        typeof raw.latitude !== 'number' ||
        typeof raw.longitude !== 'number' ||
        typeof raw.speed !== 'number' ||
        raw.speed < 0
      ) {
        this.dlqEvents.unshift({
          event: raw,
          reason: 'Validation failed: missing vehicleId or invalid telemetry fields',
          timestamp: Date.now(),
        });
        if (this.dlqEvents.length > 200) this.dlqEvents.pop();
        continue;
      }

      const event: TrafficEvent = {
        eventId: raw.eventId || crypto.randomUUID(),
        vehicleId: raw.vehicleId,
        state: raw.state || 'Karnataka',
        city: raw.city || 'Bengaluru',
        region: raw.region || 'SOUTH',
        latitude: raw.latitude,
        longitude: raw.longitude,
        speed: raw.speed,
        congestionLevel: typeof raw.congestionLevel === 'number' ? raw.congestionLevel : 25,
        timestamp: raw.timestamp || Date.now(),
      };

      validBatch.push(event);
      this.dispatchEvent(event);
    }

    this.lastSecondCount = validBatch.length;
    this.totalProcessed += validBatch.length;

    if (broadcast && validBatch.length > 0) {
      for (const listener of this.streamListeners) {
        listener(validBatch.slice(0, 25));
      }
    }

    return { accepted: validBatch.length, rejected: events.length - validBatch.length };
  }

  private dispatchEvent(event: TrafficEvent): void {
    // 1. Gateway recent events buffer
    this.recentEvents.unshift(event);
    if (this.recentEvents.length > TrafficPlatformEngine.MAX_RECENT_EVENTS) {
      this.recentEvents.pop();
    }

    // 2. Regional Storage Node consumers
    for (const node of this.storageNodes.values()) {
      if (node.online && node.region === event.region) {
        node.events.unshift(event);
        if (node.events.length > TrafficPlatformEngine.MAX_NODE_EVENTS) {
          node.events.pop();
        }
      }
    }

    // 3. Replication Manager consumer (BLR -> DEL, DEL -> MUM)
    if (event.region === 'SOUTH') {
      const q = this.replicationQueues.get('DELHI')!;
      q.push(event);
      if (q.length > 1000) q.shift();
    } else if (event.region === 'NORTH') {
      const q = this.replicationQueues.get('MUMBAI')!;
      q.push(event);
      if (q.length > 1000) q.shift();
    }

    // 4. Analytics Engine consumer
    if (!this.stateAnalytics.has(event.state)) {
      this.stateAnalytics.set(event.state, []);
    }
    const stateList = this.stateAnalytics.get(event.state)!;
    stateList.unshift(event);
    if (stateList.length > TrafficPlatformEngine.MAX_ANALYTICS_PER_STATE) {
      stateList.pop();
    }
  }

  private pushReplication(): void {
    this.replicateToTarget('DELHI', 'server-del');
    this.replicateToTarget('MUMBAI', 'server-mum');
  }

  private replicateToTarget(queueName: string, targetServerName: string): void {
    const queue = this.replicationQueues.get(queueName);
    const targetNode = this.storageNodes.get(targetServerName);
    if (!queue || queue.length === 0 || !targetNode || !targetNode.online) {
      return;
    }

    const batch = queue.splice(0, queue.length);
    for (const evt of batch) {
      targetNode.events.unshift(evt);
      if (targetNode.events.length > TrafficPlatformEngine.MAX_NODE_EVENTS) {
        targetNode.events.pop();
      }
    }
    targetNode.replicatedCount += batch.length;
    this.totalReplicated += batch.length;
  }

  public processHeartbeat(status: ServerStatus): void {
    const existing = this.healthRegistry.get(status.serverName);
    if (existing && existing.status === 'FAILED') {
      this.recordFaultEvent(
        status.serverName,
        'RECOVERED',
        `${status.serverName} heartbeat restored (${status.region}). Rejoining active cluster.`
      );
    }
    this.healthRegistry.set(status.serverName, {
      ...status,
      status: 'ACTIVE',
      lastHeartbeat: status.lastHeartbeat || Date.now(),
    });
  }

  private checkServerHealth(): void {
    const now = Date.now();
    for (const server of this.healthRegistry.values()) {
      const node = this.storageNodes.get(server.serverName);
      const isOnline = node ? node.online : true;
      if (!isOnline || now - server.lastHeartbeat > TrafficPlatformEngine.HEARTBEAT_TIMEOUT_MS) {
        if (server.status !== 'FAILED') {
          server.status = 'FAILED';
          this.recordFaultEvent(
            server.serverName,
            'FAILED',
            `${server.serverName} (${server.region}) heartbeat timeout. Automatic regional failover activated.`
          );
        }
      } else if (server.status === 'FAILED') {
        server.status = 'ACTIVE';
        this.recordFaultEvent(
          server.serverName,
          'RECOVERED',
          `${server.serverName} (${server.region}) recovered and marked ACTIVE.`
        );
      }
    }
  }

  private recordFaultEvent(
    serverName: string,
    event: FaultTimelineEntry['event'],
    message: string
  ): void {
    this.faultHistory.unshift({
      id: crypto.randomUUID(),
      serverName,
      event,
      message,
      timestamp: Date.now(),
    });
    if (this.faultHistory.length > 50) {
      this.faultHistory.pop();
    }
    redisCache.del('overview');
  }

  // Chaos testing controls (mirrors docker stop/start server-blr)
  public stopNode(serverName: string): ServerStatus | null {
    const node = this.storageNodes.get(serverName);
    const status = this.healthRegistry.get(serverName);
    if (!node || !status) return null;

    node.online = false;
    status.status = 'FAILED';
    this.recordFaultEvent(
      serverName,
      'FAILED',
      `Node ${serverName} (${node.region}) stopped. Rerouting regional traffic to healthy fallback node.`
    );
    return this.enrichStatus(status);
  }

  public startNode(serverName: string): ServerStatus | null {
    const node = this.storageNodes.get(serverName);
    const status = this.healthRegistry.get(serverName);
    if (!node || !status) return null;

    node.online = true;
    status.lastHeartbeat = Date.now();
    status.status = 'ACTIVE';
    this.recordFaultEvent(
      serverName,
      'RECOVERED',
      `Node ${serverName} (${node.region}) started and rejoined active routing pool.`
    );
    return this.enrichStatus(status);
  }

  private enrichStatus(s: ServerStatus): ServerStatus {
    const node = this.storageNodes.get(s.serverName);
    return {
      ...s,
      storedCount: node ? node.events.length : 0,
      replicatedCount: node ? node.replicatedCount : 0,
    };
  }

  public getServersStatus(): ServerStatus[] {
    return Array.from(this.healthRegistry.values()).map((s) => this.enrichStatus(s));
  }

  public getFaults(): ServerStatus[] {
    return this.getServersStatus().filter((s) => s.status === 'FAILED');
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
      const health = this.healthRegistry.get(candidateName);
      const node = this.storageNodes.get(candidateName);
      if (health?.status === 'ACTIVE' && node?.online) {
        const events = node.events.filter((e) => e.state.toLowerCase() === normalized).slice(0, 100);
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

  public getAnalyticsTrends(timeframe: 'today' | 'week' | 'month' = 'today'): Record<string, StateTrendStats> {
    const multiplier = timeframe === 'month' ? 28 : timeframe === 'week' ? 7 : 1;
    const speedOffset = timeframe === 'month' ? -2.4 : timeframe === 'week' ? -1.1 : 0;
    const trends: Record<string, StateTrendStats> = {};

    for (const [state, events] of this.stateAnalytics.entries()) {
      const count = events.length;
      const avgSpeed =
        count > 0
          ? events.reduce((acc, e) => acc + e.speed, 0) / count + speedOffset
          : 0;
      const avgCongestion =
        count > 0
          ? events.reduce((acc, e) => acc + e.congestionLevel, 0) / count
          : 0;
      const bottlenecks = events.filter((e) => e.congestionLevel >= 70).length;

      trends[state] = {
        totalVehicles: count * multiplier,
        averageSpeed: Number(Math.max(0, avgSpeed).toFixed(1)),
        averageCongestion: Number(avgCongestion.toFixed(1)),
        bottleneckCount: bottlenecks * multiplier,
      };
    }

    return trends;
  }

  public getKarnatakaAnalytics(timeframe: 'today' | 'week' | 'month' = 'today'): StateTrendStats {
    const trends = this.getAnalyticsTrends(timeframe);
    return trends['Karnataka'] || { totalVehicles: 0, averageSpeed: 0, averageCongestion: 0, bottleneckCount: 0 };
  }

  public getDashboardOverview(): DashboardOverview {
    const cached = redisCache.get<DashboardOverview>('overview');
    if (cached) return cached;

    const statuses = this.getServersStatus();
    const activeServers = statuses.filter((s) => s.status === 'ACTIVE').length;
    const failures = statuses.filter((s) => s.status === 'FAILED').length;
    const trends = this.getAnalyticsTrends('today');

    let trafficLoad = 0;
    for (const stats of Object.values(trends)) {
      trafficLoad += stats.totalVehicles;
    }

    const totalServers = activeServers + failures;
    const systemHealth =
      failures === 0 ? '100%' : `${Math.round((activeServers * 100) / Math.max(1, totalServers))}%`;

    const overview: DashboardOverview = {
      trafficLoad,
      activeServers,
      failures,
      alerts: failures > 0 ? 'Server Down! Tracking Failover' : 'All Systems Normal',
      systemHealth,
      eventsPerSecond: this.lastSecondCount,
      dlqCount: this.dlqEvents.length,
      totalProcessed: this.totalProcessed,
    };

    redisCache.set('overview', overview, 1500);
    return overview;
  }

  public getReplicationStats(): ReplicationStats {
    const delOnline = this.storageNodes.get('server-del')?.online ?? false;
    const mumOnline = this.storageNodes.get('server-mum')?.online ?? false;
    const blrOnline = this.storageNodes.get('server-blr')?.online ?? false;

    const blrToDel = !blrOnline ? 'Source Offline' : delOnline ? 'Synced' : 'Buffering (DEL Down)';
    const delToMum = !delOnline ? 'Source Offline' : mumOnline ? 'Synced' : 'Buffering (MUM Down)';
    const healthy = blrToDel === 'Synced' && delToMum === 'Synced';

    return {
      status: healthy ? 'Healthy' : 'Degraded (Failover Buffering)',
      'BLR->DEL': blrToDel,
      'DEL->MUM': delToMum,
      queuedForDelhi: this.replicationQueues.get('DELHI')?.length ?? 0,
      queuedForMumbai: this.replicationQueues.get('MUMBAI')?.length ?? 0,
      totalReplicated: this.totalReplicated,
    };
  }

  public getDlqEvents() {
    return this.dlqEvents;
  }

  public getStorageNodeData(nodeName: string): TrafficEvent[] | null {
    const node = this.storageNodes.get(nodeName);
    if (!node || !node.online) return null;
    return node.events.slice(0, 100);
  }

  public getStorageNodeDataByState(nodeName: string, state: string): TrafficEvent[] | null {
    const node = this.storageNodes.get(nodeName);
    if (!node || !node.online) return null;
    return node.events.filter((e) => e.state.toLowerCase() === state.toLowerCase()).slice(0, 100);
  }

  public replicateToNode(nodeName: string, events: TrafficEvent[]): boolean {
    const node = this.storageNodes.get(nodeName);
    if (!node || !node.online) return false;
    for (const e of events) {
      node.events.unshift(e);
      if (node.events.length > TrafficPlatformEngine.MAX_NODE_EVENTS) {
        node.events.pop();
      }
    }
    node.replicatedCount += events.length;
    this.totalReplicated += events.length;
    return true;
  }

  public async signup(username: string, password: string, fullName: string): Promise<{ status: number; body: AuthResponse }> {
    const cleanUsername = username?.trim();
    const cleanName = fullName?.trim();
    if (!cleanUsername || !password || !cleanName) {
      return {
        status: 400,
        body: { success: false, message: 'Username, password, and full name are required', username: null },
      };
    }

    if (this.users.has(cleanUsername)) {
      return {
        status: 400,
        body: { success: false, message: 'Username already exists', username: null },
      };
    }

    const passwordHash = await bcrypt.hash(password, 8);
    this.users.set(cleanUsername, {
      id: this.nextUserId++,
      username: cleanUsername,
      passwordHash,
      fullName: cleanName,
    });

    return {
      status: 200,
      body: { success: true, message: 'Account created successfully', username: cleanUsername },
    };
  }

  public async login(username: string, password: string): Promise<{ status: number; body: AuthResponse }> {
    const user = this.users.get(username?.trim());
    if (!user || !password) {
      return {
        status: 401,
        body: { success: false, message: 'Invalid username or password', username: null },
      };
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return {
        status: 401,
        body: { success: false, message: 'Invalid username or password', username: null },
      };
    }

    return {
      status: 200,
      body: { success: true, message: 'Login successful', username: user.username },
    };
  }
}
