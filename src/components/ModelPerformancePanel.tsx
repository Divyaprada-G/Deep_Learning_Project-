import React from 'react';

interface ModelPerformanceData {
  stale?: boolean;
  source?: string;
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
    };
    dnn?: {
      test_samples: number;
      accuracy: number;
      precision_macro: number;
      recall_macro: number;
      f1_macro: number;
      f1_weighted: number;
      class_labels: string[];
      confusion_matrix: number[][];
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
  dataset_statistics?: {
    dataset_version?: string;
    corridor_rows_raw?: number;
    raw_telemetry_rows?: number;
    provenance?: string;
  };
}

interface ModelStatusData {
  all_ready?: boolean;
  model_version?: string;
  dataset_version?: string;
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

interface ModelPerformancePanelProps {
  performance: ModelPerformanceData | null;
  modelStatus: ModelStatusData | null;
}

export const ModelPerformancePanel: React.FC<ModelPerformancePanelProps> = ({
  performance,
  modelStatus,
}) => {
  const lstm = performance?.evaluation_metrics?.lstm;
  const dnn = performance?.evaluation_metrics?.dnn;
  const ae = performance?.evaluation_metrics?.autoencoder;

  const modelVersion =
    modelStatus?.model_version || modelStatus?.metadata?.model_version || '1.0.0';
  const trainedAt =
    modelStatus?.models?.lstm?.details?.trained_at_utc ||
    modelStatus?.metadata?.last_updated_utc ||
    null;

  return (
    <section className="space-y-6">
      {/* Metadata Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-50">
            Model Evaluation &amp; Research Artifacts
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Metrics loaded from executed test-set evaluations · Version{' '}
            <span className="font-mono text-slate-200">{modelVersion}</span>
            {trainedAt && (
              <>
                {' '}
                · Trained{' '}
                <span className="font-mono text-slate-200">
                  {new Date(trainedAt).toLocaleString()}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="text-xs font-mono text-slate-300">
          Status:{' '}
          <span className={modelStatus?.all_ready ? 'text-emerald-400' : 'text-amber-400'}>
            {modelStatus?.all_ready ? 'TRAINED & LOADED' : 'ARTIFACT FALLBACK'}
          </span>
          {performance?.source && (
            <span className="text-slate-500 ml-2">({performance.source})</span>
          )}
        </div>
      </div>

      {/* 3 Model Metric Columns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* LSTM Metrics */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="border-b border-slate-800 pb-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Model 1 · LSTM Traffic Forecaster
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {lstm ? `${lstm.test_sequences} chronological test sequences` : 'Not evaluated'}
            </p>
          </div>

          {lstm && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-2 font-mono">
                <div>
                  <span className="text-slate-400 block">Normal MAE</span>
                  <span className="text-base font-semibold text-sky-400">
                    {(lstm.normal_traffic_mae ?? lstm.mae).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Normal RMSE</span>
                  <span className="text-base font-semibold text-slate-100">
                    {(lstm.normal_traffic_rmse ?? lstm.rmse).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Normal R²</span>
                  <span className="text-base font-semibold text-emerald-400">
                    {(lstm.normal_traffic_r2 ?? lstm.r2).toFixed(3)}
                  </span>
                </div>
              </div>
              <div className="pt-2 border-t border-slate-800/80 text-slate-400 font-mono">
                All-test (incl. 14% anomaly spikes): MAE {lstm.mae.toFixed(2)} · RMSE{' '}
                {lstm.rmse.toFixed(2)} · R² {lstm.r2.toFixed(3)}
              </div>
            </div>
          )}

          <img
            src="/api/ai/plots/lstm_actual_vs_predicted.png"
            alt="LSTM actual versus predicted traffic volume chart"
            className="w-full rounded-lg border border-slate-800 bg-slate-950"
          />
        </div>

        {/* DNN Metrics */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="border-b border-slate-800 pb-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Model 2 · DNN Congestion Classifier
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {dnn ? `${dnn.test_samples} held-out test samples` : 'Not evaluated'}
            </p>
          </div>

          {dnn && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-4 gap-2 font-mono">
                <div>
                  <span className="text-slate-400 block">Accuracy</span>
                  <span className="text-base font-semibold text-emerald-400">
                    {(dnn.accuracy * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Precision</span>
                  <span className="text-base font-semibold text-slate-100">
                    {(dnn.precision_macro * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Recall</span>
                  <span className="text-base font-semibold text-slate-100">
                    {(dnn.recall_macro * 100).toFixed(1)}%
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Macro F1</span>
                  <span className="text-base font-semibold text-sky-400">
                    {(dnn.f1_macro * 100).toFixed(1)}%
                  </span>
                </div>
              </div>

              {/* Confusion Matrix Table */}
              <div className="overflow-x-auto pt-1">
                <table className="w-full text-[11px] font-mono border-collapse">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-800">
                      <th className="py-1 text-left">True \ Pred</th>
                      {dnn.class_labels.map((lbl) => (
                        <th key={lbl} className="py-1 text-right">
                          {lbl.slice(0, 3)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {dnn.confusion_matrix.map((row, rIdx) => (
                      <tr key={dnn.class_labels[rIdx]}>
                        <td className="py-1 text-slate-300 font-medium">
                          {dnn.class_labels[rIdx]}
                        </td>
                        {row.map((val, cIdx) => (
                          <td
                            key={cIdx}
                            className={`py-1 text-right ${
                              rIdx === cIdx ? 'text-emerald-400 font-semibold' : 'text-slate-400'
                            }`}
                          >
                            {val}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <img
            src="/api/ai/plots/dnn_confusion_matrix.png"
            alt="DNN confusion matrix"
            className="w-full rounded-lg border border-slate-800 bg-slate-950"
          />
        </div>

        {/* Autoencoder Metrics */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="border-b border-slate-800 pb-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Model 3 · Autoencoder Anomaly Detector
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {ae
                ? `${ae.normal_test_samples} normal · ${ae.anomaly_test_samples} labeled anomalies`
                : 'Not evaluated'}
            </p>
          </div>

          {ae && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-4 gap-2 font-mono">
                <div>
                  <span className="text-slate-400 block">Precision</span>
                  <span className="text-base font-semibold text-slate-100">
                    {ae.precision !== null ? `${(ae.precision * 100).toFixed(1)}%` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Recall</span>
                  <span className="text-base font-semibold text-emerald-400">
                    {ae.recall !== null ? `${(ae.recall * 100).toFixed(1)}%` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">F1</span>
                  <span className="text-base font-semibold text-sky-400">
                    {ae.f1_score !== null ? `${(ae.f1_score * 100).toFixed(1)}%` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">ROC-AUC</span>
                  <span className="text-base font-semibold text-emerald-400">
                    {ae.roc_auc !== null ? ae.roc_auc.toFixed(3) : '—'}
                  </span>
                </div>
              </div>
              <div className="pt-2 border-t border-slate-800/80 text-slate-400 font-mono">
                Threshold: {ae.threshold.toFixed(5)} · Normal MSE {ae.normal_error_mean?.toFixed(4)} vs Anomaly MSE{' '}
                {ae.anomaly_error_mean?.toFixed(2)}
              </div>
            </div>
          )}

          <img
            src="/api/ai/plots/autoencoder_reconstruction_error_dist.png"
            alt="Autoencoder reconstruction error distribution"
            className="w-full rounded-lg border border-slate-800 bg-slate-950"
          />
        </div>
      </div>

      {/* Training Loss Curves */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-100">
          Regularization &amp; Training Convergence Curves
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <img
            src="/api/ai/plots/lstm_loss_curve.png"
            alt="LSTM training and validation loss curve"
            className="w-full rounded-lg border border-slate-800 bg-slate-950"
          />
          <img
            src="/api/ai/plots/dnn_loss_curve.png"
            alt="DNN training and validation loss curve"
            className="w-full rounded-lg border border-slate-800 bg-slate-950"
          />
          <img
            src="/api/ai/plots/autoencoder_loss_curve.png"
            alt="Autoencoder training and validation loss curve"
            className="w-full rounded-lg border border-slate-800 bg-slate-950"
          />
        </div>
        {performance?.dataset_statistics?.provenance && (
          <p className="text-xs text-slate-400 pt-1">
            Dataset Provenance ({performance.dataset_statistics.dataset_version}):{' '}
            {performance.dataset_statistics.provenance}
          </p>
        )}
      </div>
    </section>
  );
};
