import React from 'react';
import { ArrowRight } from 'lucide-react';

const PIPELINE_STEPS = [
  { title: 'Input Data', detail: 'Volume, speed, density, queue length' },
  { title: 'Preprocessing', detail: 'Cleaning, median fill & scaling' },
  { title: 'Deep Learning Model', detail: 'LSTM, DNN & Autoencoder' },
  { title: 'Prediction', detail: 'Forecast, class & anomaly score' },
  { title: 'Dashboard', detail: 'Live charts & advisories' },
];

const MODEL_CARDS = [
  {
    name: 'LSTM (Long Short-Term Memory)',
    summary: 'Analyzes previous traffic observations and predicts future traffic volume.',
    inputs: '12 historical intervals of volume, speed, density, queue length, and time features',
    output: 'Next-interval predicted traffic volume (vehicles)',
  },
  {
    name: 'DNN (Deep Neural Network)',
    summary: 'Uses current traffic parameters to classify congestion into four levels.',
    inputs: 'Traffic volume, average speed, vehicle density, and queue length',
    output: 'Congestion class (LOW, MODERATE, HIGH, SEVERE) with Softmax probabilities',
  },
  {
    name: 'Autoencoder',
    summary:
      'Learns normal traffic patterns and detects unusual observations using reconstruction error.',
    inputs: 'Traffic volume, average speed, vehicle density, and queue length',
    output: 'Normal or Anomaly status, reconstruction MSE, threshold, and severity',
  },
];

const VIVA_CONCEPTS = [
  {
    q: 'What is LSTM?',
    a: 'Long Short-Term Memory is a Recurrent Neural Network designed for time-series sequences. It keeps track of past traffic trends across earlier 5-minute intervals to forecast the next interval.',
  },
  {
    q: 'What is DNN?',
    a: 'A Deep Neural Network passes current road measurements through stacked Dense (ReLU) layers and a 4-unit Softmax output layer to classify congestion into LOW, MODERATE, HIGH, or SEVERE.',
  },
  {
    q: 'What is an Autoencoder?',
    a: 'An unsupervised neural network that compresses normal traffic readings into a small bottleneck (encoder) and tries to rebuild them (decoder). It is trained only on normal traffic.',
  },
  {
    q: 'Why are these three models used?',
    a: 'Each solves a different traffic problem: LSTM forecasts future volume, DNN classifies current congestion severity, and Autoencoder detects sudden abnormal events like accidents or sensor spikes.',
  },
  {
    q: 'What is the purpose of Dropout?',
    a: 'Dropout randomly turns off a fraction of neurons (for example 20%) during training so the network does not memorize training examples and generalizes better to unseen traffic.',
  },
  {
    q: 'What is L2 Regularization?',
    a: 'L2 regularization adds a small penalty on large network weights to the loss function, keeping the model smooth and preventing overfitting.',
  },
  {
    q: 'What is Early Stopping?',
    a: 'Early Stopping monitors validation loss after each epoch and stops training when validation error stops improving, automatically restoring the best weights.',
  },
  {
    q: 'What are MAE and RMSE?',
    a: 'Mean Absolute Error (MAE) is the average absolute difference between predicted and actual vehicle counts. Root Mean Squared Error (RMSE) penalizes larger forecasting errors more strongly.',
  },
  {
    q: 'What is a Confusion Matrix?',
    a: 'A table comparing true congestion classes against predicted classes across LOW, MODERATE, HIGH, and SEVERE, showing exactly where the DNN classifier is accurate or confuses adjacent levels.',
  },
  {
    q: 'What is Reconstruction Error?',
    a: 'The Mean Squared Error (MSE) between the Autoencoder input and its reconstructed output. Normal traffic yields low error; unusual traffic produces high error above the calibrated threshold.',
  },
];

export const HowItWorksPanel: React.FC = () => {
  return (
    <section className="space-y-6">
      {/* Simple System Pipeline Diagram */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-50">
            End-to-End Deep Learning Pipeline
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            All three Keras models run locally in Python without any external API keys
          </p>
        </div>

        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2 pt-1">
          {PIPELINE_STEPS.map((step, idx) => (
            <React.Fragment key={step.title}>
              <div className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3.5 py-3">
                <div className="text-xs font-semibold text-sky-400">{step.title}</div>
                <div className="text-[11px] text-slate-400 mt-1">{step.detail}</div>
              </div>
              {idx < PIPELINE_STEPS.length - 1 && (
                <ArrowRight className="w-4 h-4 text-slate-500 shrink-0 hidden md:block" />
              )}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Three Models in Plain English */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {MODEL_CARDS.map((m) => (
          <div
            key={m.name}
            className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-100">{m.name}</h3>
            <p className="text-xs text-slate-200 leading-relaxed">{m.summary}</p>
            <div className="pt-2 border-t border-slate-800 space-y-1.5 text-xs">
              <div>
                <span className="text-slate-400 font-medium">Inputs: </span>
                <span className="text-slate-300">{m.inputs}</span>
              </div>
              <div>
                <span className="text-slate-400 font-medium">Output: </span>
                <span className="text-slate-300">{m.output}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Viva & Academic Concept Reference */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            Key Deep Learning Concepts (Project Viva Guide)
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Concise explanations of the architecture, regularization, and evaluation metrics used in this project
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {VIVA_CONCEPTS.map((item) => (
            <div
              key={item.q}
              className="bg-slate-950/70 border border-slate-800/80 rounded-lg p-4 space-y-1.5"
            >
              <h4 className="text-xs font-semibold text-sky-400">{item.q}</h4>
              <p className="text-xs text-slate-300 leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
