# Deep Learning Intelligence Engine — Adaptive Real-Time Traffic Management

Standalone Python/TensorFlow microservice implementing three Deep Learning models for the Adaptive Real-Time Traffic System:

1. **LSTM Traffic Flow Forecaster** (`lstm_traffic_forecaster.keras`): Multi-layer LSTM with Dropout, L2 regularization, Early Stopping, and Monte Carlo Dropout uncertainty intervals.
2. **DNN Congestion Classifier** (`dnn_congestion_classifier.keras`): 4-class (`LOW`, `MODERATE`, `HIGH`, `SEVERE`) Dense neural network with balanced class weights, ReLU hidden layers, Dropout, L2 regularization, and Softmax output.
3. **Autoencoder Anomaly Detector** (`traffic_autoencoder.keras`): Symmetric Encoder-Decoder trained exclusively on normal traffic patterns with validation-calibrated reconstruction-error thresholding and configurable sensitivity.

## Quick Start

```bash
cd deep-learning-engine
pip install -r requirements.txt

# 1. Generate & validate simulated traffic datasets
python datasets/generate_dataset.py
python datasets/validate_dataset.py

# 2. Train all 3 Deep Learning models
python app/training/run_all.py

# 3. Evaluate & generate plots in results/
python app/evaluation/run_all.py

# 4. Run automated tests
pytest -v

# 5. Start FastAPI inference service
uvicorn app.main:app --host 0.0.0.0 --port 8090
```

## API Endpoints

- `GET /health`
- `GET /api/v1/models/status`
- `POST /api/v1/predict/traffic`
- `POST /api/v1/classify/congestion`
- `POST /api/v1/detect/anomaly`
- `POST /api/v1/analyze`
- `GET /api/v1/metrics`
- `POST /api/v1/models/reload`
