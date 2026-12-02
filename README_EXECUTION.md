# Adaptive Real-Time Traffic System — Execution Guide

## 1. Unified AI Studio / Node.js + Python Runtime (Port 3000 + 8090)

This workspace runs the migrated Node.js/TypeScript backend (`server.ts`, `server/trafficEngine.ts`, `server/aiIntegration.ts`) paired with the React + Vite Command Center (`src/`) and the Python 3.11 + TensorFlow FastAPI Deep Learning Engine (`deep-learning-engine/`).

### A. Train & Evaluate Deep Learning Models (Separate from Inference)
```bash
cd deep-learning-engine
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Generate & validate synthetic corridor datasets
python datasets/generate_dataset.py --intervals 2400 --raw-rows 6000 --seed 42
python datasets/validate_dataset.py

# Train LSTM, DNN, and Autoencoder
python app/training/run_all.py --epochs 40 --batch-size 32

# Evaluate models and generate results/ charts
python app/evaluation/run_all.py

# Run Python automated tests
pytest -v
```

### B. Start Full Integrated System
```bash
# Terminal 1 (optional if not using server.ts supervisor):
cd deep-learning-engine && uvicorn app.main:app --host 0.0.0.0 --port 8090

# Terminal 2 (root):
npm install
npm run dev
```
Open `http://localhost:3000` in your browser.

---

## 2. Docker Compose Reference Stack (Kafka + PostgreSQL + Redis + Python DL)

If running the full containerized topology externally:
```bash
# Build all container images
docker compose build

# Start infrastructure & Deep Learning engine
docker compose up -d

# Inspect running containers and healthchecks
docker compose ps

# Follow logs
docker compose logs -f deep-learning-engine
```
