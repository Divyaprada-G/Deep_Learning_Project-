import React, { useMemo } from 'react';
import type {
  ModelPerformanceData,
  ModelStatusData,
  TrainingHistorySeries,
} from '../types/traffic';

interface ModelPerformancePanelProps {
  performance: ModelPerformanceData | null;
  modelStatus: ModelStatusData | null;
}

const LossCurveChart: React.FC<{
  title: string;
  history: TrainingHistorySeries | null | undefined;
  yLabel: string;
}> = ({ title, history, yLabel }) => {
  const geometry = useMemo(() => {
    if (!history || !history.loss?.length) return null;
    const w = 440;
    const h = 190;
    const padL = 44;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const all = [...history.loss, ...(history.val_loss || [])];
    const minVal = Math.min(...all) * 0.92;
    const maxVal = Math.max(...all) * 1.05;
    const span = Math.max(0.001, maxVal - minVal);
    const n = history.loss.length;

    const xAt = (i: number) => padL + (i / Math.max(1, n - 1)) * plotW;
    const yAt = (v: number) => padT + plotH - ((v - minVal) / span) * plotH;

    const trainPath = history.loss
      .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(v).toFixed(1)}`)
      .join(' ');
    const valPath = (history.val_loss || [])
      .map((v, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(v).toFixed(1)}`)
      .join(' ');

    const yTicks = [0, 0.5, 1].map((t) => {
      const v = minVal + t * span;
      return { v, y: yAt(v) };
    });

    return { w, h, padL, padR, trainPath, valPath, yTicks, epochs: n };
  }, [history]);

  if (!geometry) {
    return (
      <div className="h-44 flex items-center justify-center text-xs text-slate-500 bg-slate-950/70 rounded-lg border border-slate-800">
        Training history unavailable
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-200">{title}</span>
        <div className="flex items-center gap-3 text-[11px] text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-sky-400 inline-block" /> Train
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-amber-400 inline-block" /> Validation
          </span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${geometry.w} ${geometry.h}`}
        className="w-full h-48 bg-slate-950/75 rounded-lg border border-slate-800/80"
      >
        {geometry.yTicks.map((t, i) => (
          <g key={i}>
            <line
              x1={geometry.padL}
              y1={t.y}
              x2={geometry.w - geometry.padR}
              y2={t.y}
              stroke="rgba(51,65,85,0.45)"
              strokeWidth="1"
            />
            <text
              x={geometry.padL - 6}
              y={t.y + 3.5}
              textAnchor="end"
              className="fill-slate-400 text-[9px] font-mono"
            >
              {t.v.toFixed(2)}
            </text>
          </g>
        ))}
        <path d={geometry.trainPath} fill="none" stroke="#38bdf8" strokeWidth="2" />
        {geometry.valPath && (
          <path d={geometry.valPath} fill="none" stroke="#fbbf24" strokeWidth="2" />
        )}
        <text
          x={geometry.padL}
          y={geometry.h - 8}
          className="fill-slate-400 text-[9px] font-mono"
        >
          Epoch 1 ({yLabel})
        </text>
        <text
          x={geometry.w - geometry.padR}
          y={geometry.h - 8}
          textAnchor="end"
          className="fill-slate-400 text-[9px] font-mono"
        >
          Epoch {geometry.epochs}
        </text>
      </svg>
    </div>
  );
};

export const ModelPerformancePanel: React.FC<ModelPerformancePanelProps> = ({
  performance,
  modelStatus,
}) => {
  const lstm = performance?.evaluation_metrics?.lstm;
  const dnn = performance?.evaluation_metrics?.dnn;
  const ae = performance?.evaluation_metrics?.autoencoder;
  const histories = performance?.training_histories;
  const examples = performance?.autoencoder_examples || [];

  const modelVersion =
    modelStatus?.model_version || modelStatus?.metadata?.model_version || '1.0.0';
  const trainedAt =
    modelStatus?.models?.lstm?.details?.trained_at_utc ||
    modelStatus?.metadata?.last_updated_utc ||
    null;

  // LSTM Test Sample Actual vs Predicted chart
  const lstmComparisonChart = useMemo(() => {
    const samples = lstm?.sample_comparisons || [];
    if (samples.length === 0) return null;
    const w = 440;
    const h = 190;
    const padL = 44;
    const padR = 16;
    const padT = 18;
    const padB = 28;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const vals = samples.flatMap((s) => [s.actual_volume, s.predicted_volume]);
    const minVal = Math.max(0, Math.min(...vals) * 0.85);
    const maxVal = Math.max(...vals) * 1.08;
    const span = Math.max(10, maxVal - minVal);

    const xAt = (i: number) => padL + (i / Math.max(1, samples.length - 1)) * plotW;
    const yAt = (v: number) => padT + plotH - ((v - minVal) / span) * plotH;

    const actualPath = samples
      .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(s.actual_volume).toFixed(1)}`)
      .join(' ');
    const predPath = samples
      .map((s, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(s.predicted_volume).toFixed(1)}`)
      .join(' ');
    const yTicks = [0, 0.5, 1].map((t) => {
      const v = minVal + t * span;
      return { v: Math.round(v), y: yAt(v) };
    });

    return { w, h, padL, padR, actualPath, predPath, yTicks, count: samples.length };
  }, [lstm]);

  const maxConfCell = useMemo(() => {
    if (!dnn?.confusion_matrix) return 1;
    return Math.max(1, ...dnn.confusion_matrix.flat());
  }, [dnn]);

  return (
    <section className="space-y-6">
      {/* Status & Provenance Header */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-50">
            Model Evaluation &amp; Training Metrics
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Held-out test evaluation artifacts · Model v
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

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-300">
          {performance?.runtime_inference_stats && (
            <span>
              Inferences: {performance.runtime_inference_stats.total_requests} · Avg{' '}
              {performance.runtime_inference_stats.average_inference_ms} ms
            </span>
          )}
          <span className={modelStatus?.all_ready ? 'text-emerald-400' : 'text-amber-400'}>
            {modelStatus?.all_ready ? 'MODELS READY' : 'ARTIFACTS LOADED'}
          </span>
        </div>
      </div>

      {/* Section 1: LSTM Traffic Forecaster */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              LSTM Traffic Flow Forecaster
            </h3>
            <p className="text-xs text-slate-400">
              {lstm
                ? `${lstm.test_sequences} chronological test sequences (${lstm.normal_test_sequences ?? lstm.test_sequences} normal)`
                : 'Metrics unavailable'}
            </p>
          </div>
          {lstm && (
            <div className="flex flex-wrap items-center gap-6 text-xs font-mono tabular-nums">
              <div>
                <span className="text-slate-400">Normal MAE: </span>
                <span className="text-sky-400 font-semibold">
                  {(lstm.normal_traffic_mae ?? lstm.mae).toFixed(2)}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Normal RMSE: </span>
                <span className="text-slate-100 font-semibold">
                  {(lstm.normal_traffic_rmse ?? lstm.rmse).toFixed(2)}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Normal R²: </span>
                <span className="text-emerald-400 font-semibold">
                  {(lstm.normal_traffic_r2 ?? lstm.r2).toFixed(4)}
                </span>
              </div>
              <div>
                <span className="text-slate-400">All-Test MAE: </span>
                <span className="text-slate-300">{lstm.mae.toFixed(2)}</span>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <LossCurveChart
            title="Training vs. Validation Loss"
            history={histories?.lstm}
            yLabel="MSE Loss"
          />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-200">
                Test Sample Actual vs. Predicted Volume
              </span>
              <div className="flex items-center gap-3 text-[11px] text-slate-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-sky-400 inline-block" /> Actual
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3 h-0.5 border-t-2 border-dashed border-amber-400 inline-block" />{' '}
                  Predicted
                </span>
              </div>
            </div>

            {lstmComparisonChart ? (
              <svg
                viewBox={`0 0 ${lstmComparisonChart.w} ${lstmComparisonChart.h}`}
                className="w-full h-48 bg-slate-950/75 rounded-lg border border-slate-800/80"
              >
                {lstmComparisonChart.yTicks.map((t, i) => (
                  <g key={i}>
                    <line
                      x1={lstmComparisonChart.padL}
                      y1={t.y}
                      x2={lstmComparisonChart.w - lstmComparisonChart.padR}
                      y2={t.y}
                      stroke="rgba(51,65,85,0.45)"
                      strokeWidth="1"
                    />
                    <text
                      x={lstmComparisonChart.padL - 6}
                      y={t.y + 3.5}
                      textAnchor="end"
                      className="fill-slate-400 text-[9px] font-mono"
                    >
                      {t.v}
                    </text>
                  </g>
                ))}
                <path
                  d={lstmComparisonChart.actualPath}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2"
                />
                <path
                  d={lstmComparisonChart.predPath}
                  fill="none"
                  stroke="#fbbf24"
                  strokeWidth="2"
                  strokeDasharray="4 3"
                />
                <text
                  x={lstmComparisonChart.padL}
                  y={lstmComparisonChart.h - 8}
                  className="fill-slate-400 text-[9px] font-mono"
                >
                  Test Window Start
                </text>
                <text
                  x={lstmComparisonChart.w - lstmComparisonChart.padR}
                  y={lstmComparisonChart.h - 8}
                  textAnchor="end"
                  className="fill-slate-400 text-[9px] font-mono"
                >
                  +{lstmComparisonChart.count * 5} min
                </text>
              </svg>
            ) : (
              <img
                src="/api/ai/plots/lstm_actual_vs_predicted.png"
                alt="LSTM actual versus predicted chart"
                className="w-full h-48 object-contain rounded-lg border border-slate-800 bg-slate-950"
              />
            )}
          </div>
        </div>
      </div>

      {/* Section 2: DNN Congestion Classifier */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              DNN Congestion Classifier
            </h3>
            <p className="text-xs text-slate-400">
              {dnn ? `${dnn.test_samples} held-out test observations` : 'Metrics unavailable'}
            </p>
          </div>
          {dnn && (
            <div className="flex flex-wrap items-center gap-6 text-xs font-mono tabular-nums">
              <div>
                <span className="text-slate-400">Accuracy: </span>
                <span className="text-emerald-400 font-semibold">
                  {(dnn.accuracy * 100).toFixed(2)}%
                </span>
              </div>
              <div>
                <span className="text-slate-400">Precision: </span>
                <span className="text-slate-100 font-semibold">
                  {(dnn.precision_macro * 100).toFixed(2)}%
                </span>
              </div>
              <div>
                <span className="text-slate-400">Recall: </span>
                <span className="text-slate-100 font-semibold">
                  {(dnn.recall_macro * 100).toFixed(2)}%
                </span>
              </div>
              <div>
                <span className="text-slate-400">Macro F1: </span>
                <span className="text-sky-400 font-semibold">
                  {(dnn.f1_macro * 100).toFixed(2)}%
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Confusion Matrix Heatmap */}
          <div className="lg:col-span-4 space-y-2">
            <span className="text-xs font-medium text-slate-200 block">
              Confusion Matrix (True \ Predicted)
            </span>
            {dnn ? (
              <div className="overflow-x-auto bg-slate-950/75 border border-slate-800 rounded-lg p-3">
                <table className="w-full text-[11px] font-mono tabular-nums border-collapse">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-800">
                      <th className="py-1.5 px-1.5 text-left">Class</th>
                      {dnn.class_labels.map((lbl) => (
                        <th key={lbl} className="py-1.5 px-1.5 text-center">
                          {lbl.slice(0, 3)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dnn.confusion_matrix.map((row, rIdx) => (
                      <tr key={dnn.class_labels[rIdx]} className="border-b border-slate-800/50 last:border-b-0">
                        <td className="py-2 px-1.5 text-slate-300 font-medium">
                          {dnn.class_labels[rIdx]}
                        </td>
                        {row.map((val, cIdx) => {
                          const intensity = Math.max(0.08, val / maxConfCell);
                          const isDiag = rIdx === cIdx;
                          return (
                            <td
                              key={cIdx}
                              className="py-2 px-1.5 text-center rounded"
                              style={{
                                backgroundColor: isDiag
                                  ? `rgba(16, 185, 129, ${Math.min(0.6, intensity * 0.7)})`
                                  : val > 0
                                    ? `rgba(245, 158, 11, ${Math.min(0.45, intensity * 0.6)})`
                                    : 'transparent',
                              }}
                            >
                              <span
                                className={
                                  isDiag
                                    ? 'text-emerald-200 font-semibold'
                                    : val > 0
                                      ? 'text-amber-200'
                                      : 'text-slate-600'
                                }
                              >
                                {val}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>

          {/* Per-Class Classification Report */}
          <div className="lg:col-span-4 space-y-2">
            <span className="text-xs font-medium text-slate-200 block">
              Classification Report
            </span>
            {dnn?.per_class_report && (
              <div className="overflow-x-auto bg-slate-950/75 border border-slate-800 rounded-lg p-3">
                <table className="w-full text-[11px] font-mono tabular-nums">
                  <thead>
                    <tr className="text-slate-400 border-b border-slate-800">
                      <th className="py-1.5 text-left">Class</th>
                      <th className="py-1.5 text-right">Prec</th>
                      <th className="py-1.5 text-right">Recall</th>
                      <th className="py-1.5 text-right">F1</th>
                      <th className="py-1.5 text-right">Sup</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50">
                    {['LOW', 'MODERATE', 'HIGH', 'SEVERE'].map((cls) => {
                      const entry = dnn.per_class_report?.[cls];
                      if (!entry) return null;
                      return (
                        <tr key={cls}>
                          <td className="py-2 text-slate-200 font-medium">{cls}</td>
                          <td className="py-2 text-right text-slate-300">
                            {(entry.precision * 100).toFixed(1)}%
                          </td>
                          <td className="py-2 text-right text-slate-300">
                            {(entry.recall * 100).toFixed(1)}%
                          </td>
                          <td className="py-2 text-right text-sky-400 font-semibold">
                            {(entry['f1-score'] * 100).toFixed(1)}%
                          </td>
                          <td className="py-2 text-right text-slate-400">{entry.support}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* DNN Loss Curve */}
          <div className="lg:col-span-4">
            <LossCurveChart
              title="DNN Training vs. Validation Loss"
              history={histories?.dnn}
              yLabel="Cross-Entropy"
            />
          </div>
        </div>
      </div>

      {/* Section 3: Autoencoder Anomaly Detector */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Autoencoder Anomaly Detector
            </h3>
            <p className="text-xs text-slate-400">
              {ae
                ? `${ae.normal_test_samples} normal · ${ae.anomaly_test_samples} labeled anomaly test samples`
                : 'Metrics unavailable'}
            </p>
          </div>
          {ae && (
            <div className="flex flex-wrap items-center gap-6 text-xs font-mono tabular-nums">
              <div>
                <span className="text-slate-400">Precision: </span>
                <span className="text-slate-100 font-semibold">
                  {ae.precision !== null ? `${(ae.precision * 100).toFixed(1)}%` : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Recall: </span>
                <span className="text-emerald-400 font-semibold">
                  {ae.recall !== null ? `${(ae.recall * 100).toFixed(1)}%` : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">F1: </span>
                <span className="text-sky-400 font-semibold">
                  {ae.f1_score !== null ? `${(ae.f1_score * 100).toFixed(1)}%` : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">ROC-AUC: </span>
                <span className="text-emerald-400 font-semibold">
                  {ae.roc_auc !== null ? ae.roc_auc.toFixed(4) : '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Threshold: </span>
                <span className="text-rose-400 font-semibold">{ae.threshold.toFixed(5)}</span>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5">
            <LossCurveChart
              title="Autoencoder Training vs. Validation Reconstruction Loss"
              history={histories?.autoencoder}
              yLabel="MSE"
            />
          </div>

          <div className="lg:col-span-7 space-y-2">
            <span className="text-xs font-medium text-slate-200 block">
              Reconstruction Error Distribution &amp; Threshold (Test Evaluation)
            </span>
            <img
              src="/api/ai/plots/autoencoder_reconstruction_error_dist.png"
              alt="Autoencoder reconstruction error distribution with threshold"
              className="w-full max-h-60 object-contain rounded-lg border border-slate-800 bg-slate-950"
            />
          </div>
        </div>

        {examples.length > 0 && (
          <div className="overflow-x-auto border-t border-slate-800 pt-4">
            <div className="text-xs font-medium text-slate-300 mb-2">
              Evaluated Test Anomaly Benchmark Samples (Top Reconstruction Errors)
            </div>
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-3 py-2 font-medium">Timestamp</th>
                  <th className="px-3 py-2 font-medium">Junction</th>
                  <th className="px-3 py-2 font-medium text-right">Recon. Error</th>
                  <th className="px-3 py-2 font-medium text-right">Threshold</th>
                  <th className="px-3 py-2 font-medium">Severity</th>
                  <th className="px-3 py-2 font-medium text-right">Ground Truth</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                {examples.slice(0, 6).map((ex, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2 text-slate-300">{ex.timestamp}</td>
                    <td className="px-3 py-2 text-slate-200">{ex.junction_id}</td>
                    <td className="px-3 py-2 text-right text-rose-400">
                      {ex.reconstruction_error.toFixed(5)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-400">
                      {ex.threshold.toFixed(5)}
                    </td>
                    <td className="px-3 py-2 text-amber-300">{ex.severity}</td>
                    <td className="px-3 py-2 text-right text-emerald-400">
                      {ex.ground_truth_anomaly === 1 ? 'ANOMALY (1)' : 'NORMAL (0)'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {performance?.dataset_statistics?.provenance && (
        <div className="text-xs text-slate-500 px-1">
          Dataset ({performance.dataset_statistics.dataset_version}):{' '}
          {performance.dataset_statistics.provenance}
        </div>
      )}
    </section>
  );
};
