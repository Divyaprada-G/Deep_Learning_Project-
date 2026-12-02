# Execution Guide — Keyless Local Setup (Windows & macOS/Linux)

This project requires **zero external API keys**, no paid AI subscriptions, and no external databases. Pre-trained `.keras` model artifacts and evaluation plots are already saved in `deep-learning-engine/app/artifacts/` and `deep-learning-engine/results/`.

---

## Windows Laptop Execution (Step-by-Step)

### Step 1: Install Python Dependencies
Open Command Prompt or PowerShell in the repository root:

```bat
cd deep-learning-engine
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

### Step 2 (Optional): Train Models Only If Artifacts Are Missing
Trained artifacts are already included. Only run this if `.keras` files are missing or you want to retrain:

```bat
python datasets\generate_dataset.py
python datasets\validate_dataset.py
python app\training\run_all.py
python app\evaluation\run_all.py
```

### Step 3: Start the FastAPI Backend
In the `deep-learning-engine` folder (with `.venv` activated):

```bat
python -m uvicorn app.main:app --host 127.0.0.1 --port 8090 --reload
```
Verify FastAPI Swagger docs at `http://127.0.0.1:8090/docs` or health check at `http://127.0.0.1:8090/health`.

### Step 4: Install & Start the Dashboard Frontend
Open a second terminal in the repository root:

```bat
npm install
npm run dev
```

### Step 5: Open in Browser
Open `http://localhost:3000`.

> Note: On startup, `npm run dev` also automatically starts `uvicorn` on port `8090` if `.venv` is present and port `8090` is not already running.

---

## macOS / Linux Execution

```bash
cd deep-learning-engine
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8090 --reload
```

In a second terminal from the repository root:

```bash
npm install
npm run dev
```

---

## Automated Tests & Build Checks

```bash
# Python tests (preprocessing, all 3 DL models, FastAPI endpoints)
cd deep-learning-engine
pytest -v

# TypeScript & React production build check (from repository root)
npm run lint
npm run build
```
