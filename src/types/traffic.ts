export interface TrafficEvent {
  eventId: string;
  vehicleId: string;
  state: 'Karnataka' | 'Delhi' | 'Maharashtra' | string;
  city: 'Bengaluru' | 'Delhi' | 'Mumbai' | string;
  latitude: number;
  longitude: number;
  speed: number;
  congestionLevel: number;
  timestamp: number;
  region: 'SOUTH' | 'NORTH' | 'WEST' | string;
}

export interface ServerStatus {
  serverName: 'server-blr' | 'server-del' | 'server-mum' | string;
  region: 'SOUTH' | 'NORTH' | 'WEST' | string;
  status: 'ACTIVE' | 'FAILED';
  lastHeartbeat: number;
  storedCount: number;
}

export interface DashboardOverview {
  trafficLoad: number;
  activeServers: number;
  failures: number;
  alerts: string;
  systemHealth: string;
  eventsPerSecond: number;
  totalProcessed: number;
}

export interface FaultTimelineEntry {
  id: string;
  serverName: string;
  event: 'FAILED' | 'RECOVERED';
  message: string;
  timestamp: number;
}

export type CongestionCategory = 'LOW' | 'MODERATE' | 'HIGH' | 'SEVERE';

export interface CorridorObservation {
  junctionId: string;
  city: string;
  state: string;
  region: string;
  timestamp: string;
  traffic_volume: number;
  average_speed: number;
  vehicle_density: number;
  queue_length: number;
  sampleCount: number;
}

export interface PredictionRecord {
  eventId: string;
  junctionId: string;
  city: string;
  observedAt: string;
  currentVolume: number;
  predictedVolume: number;
  predictionHorizonSteps: number;
  predictionHorizonMinutes: number;
  uncertaintyStd: number | null;
  confidenceInterval95: [number, number] | null;
  modelVersion: string;
  processingTimeMs: number;
  stale: boolean;
}

export interface CongestionRecord {
  eventId: string;
  junctionId: string;
  city: string;
  observedAt: string;
  trafficVolume: number;
  averageSpeed: number;
  vehicleDensity: number;
  queueLength: number;
  congestionLevel: CongestionCategory;
  confidence: number;
  probabilities: Record<string, number>;
  modelVersion: string;
  stale: boolean;
}

export interface AnomalyRecord {
  eventId: string;
  junctionId: string;
  city: string;
  observedAt: string;
  isAnomaly: boolean;
  status: 'ANOMALOUS' | 'NORMAL';
  reconstructionError: number;
  anomalyThreshold: number;
  effectiveThreshold: number;
  anomalyScore: number;
  severity: 'NORMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
  trafficVolume: number;
  averageSpeed: number;
  vehicleDensity: number;
  queueLength: number;
  modelVersion: string;
}

export interface AdaptiveAdvisory {
  id: string;
  junctionId: string;
  city: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  ruleTriggered: string;
  message: string;
  timestamp: string;
}

export interface AiServiceHealth {
  dlServiceStatus: 'ONLINE' | 'UNAVAILABLE';
  lastSuccessfulInferenceAt: string | null;
  lastError: string | null;
  modelsLoaded: boolean;
}

export interface AiOverview {
  totalVehiclesProcessed: number;
  currentTrafficVolume: number;
  predictedFutureVolume: number;
  currentCongestionLevel: CongestionCategory | 'UNKNOWN';
  activeAnomaliesCount: number;
  totalObservationsAnalyzed: number;
  activeJunctions: number;
  dlServiceStatus: AiServiceHealth['dlServiceStatus'];
  stale: boolean;
  lastUpdatedAt: string | null;
}
