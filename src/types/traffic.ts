export type CongestionCategory = 'LOW' | 'MODERATE' | 'HIGH' | 'SEVERE';

export interface TrafficEvent {
  eventId: string;
  vehicleId: string;
  vehicleType?: 'CAR' | 'BUS' | 'TRUCK' | 'MOTORBIKE';
  junctionId: string;
  state: 'Karnataka' | 'Delhi' | 'Maharashtra' | string;
  city: 'Bengaluru' | 'Delhi' | 'Mumbai' | string;
  latitude: number;
  longitude: number;
  speed: number;
  congestionLevel: number;
  congestionCategory: CongestionCategory;
  trafficVolume: number;
  vehicleDensity: number;
  queueLength: number;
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

export interface TrainingHistorySeries {
  loss: number[];
  val_loss: number[];
  mae?: number[];
  val_mae?: number[];
  accuracy?: number[];
  val_accuracy?: number[];
}

export interface ModelPerformanceData {
  stale?: boolean;
  source?: string;
  runtime_inference_stats?: {
    total_requests: number;
    average_inference_ms: number;
  } | null;
  evaluation_metrics?: {
    lstm?: {
      test_sequences: number;
      normal_test_sequences?: number;
      mae: number;
      rmse: number;
      r2: number;
      normal_traffic_mae?: number;
      normal_traffic_rmse?: number;
      normal_traffic_r2?: number;
      sample_comparisons?: Array<{
        timestamp: string;
        actual_volume: number;
        predicted_volume: number;
      }>;
    };
    dnn?: {
      test_samples: number;
      accuracy: number;
      precision_macro: number;
      recall_macro: number;
      f1_macro: number;
      precision_weighted?: number;
      recall_weighted?: number;
      f1_weighted: number;
      class_labels: string[];
      confusion_matrix: number[][];
      per_class_report?: Record<
        string,
        {
          precision: number;
          recall: number;
          'f1-score': number;
          support: number;
        }
      >;
    };
    autoencoder?: {
      test_samples: number;
      normal_test_samples: number;
      anomaly_test_samples: number;
      threshold: number;
      precision: number | null;
      recall: number | null;
      f1_score: number | null;
      roc_auc: number | null;
      normal_error_mean: number | null;
      anomaly_error_mean: number | null;
    };
  };
  training_histories?: {
    lstm?: TrainingHistorySeries | null;
    dnn?: TrainingHistorySeries | null;
    autoencoder?: TrainingHistorySeries | null;
  };
  autoencoder_examples?: Array<{
    timestamp: string;
    junction_id: string;
    traffic_volume: number;
    average_speed: number;
    vehicle_density: number;
    queue_length: number;
    ground_truth_anomaly: number;
    predicted_anomaly: boolean;
    reconstruction_error: number;
    threshold: number;
    severity: string;
  }> | null;
  dataset_statistics?: {
    dataset_version?: string;
    corridor_rows_raw?: number;
    raw_telemetry_rows?: number;
    provenance?: string;
  };
}

export interface ModelStatusData {
  all_ready?: boolean;
  model_version?: string;
  dataset_version?: string;
  mode?: string;
  models?: Record<
    string,
    {
      loaded: boolean;
      details?: {
        trained_at_utc?: string;
      };
    }
  >;
  metadata?: {
    model_version?: string;
    last_updated_utc?: string;
  };
}
