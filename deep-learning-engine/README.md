# Deep Learning Engine — Local Python & FastAPI Service

Keyless local inference and training engine for the Adaptive Real-Time Traffic Management project:

1. **LSTM Traffic Flow Forecaster** (`lstm_traffic_forecaster.keras`)
2. **DNN Congestion Classifier** (`dnn_congestion_classifier.keras`)
3. **Autoencoder Anomaly Detector** (`traffic_autoencoder.keras`)

## Windows Setup & Commands

```bat
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

REM Optional: regenerate CSV dataset & retrain models
python datasets\generate_dataset.py
python datasets\validate_dataset.py
python app\training\run_all.py
python app\evaluation\run_all.py

REM Run unit & API tests
pytest -v

REM Start FastAPI backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8090 --reload
```
