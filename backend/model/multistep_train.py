"""
Multi-Step Flood Forecasting — Training Script

Trains one XGBRegressor per forecast step (6 steps x 5 min = 30 min ahead).
Features: [water_level, rain, elev, drain, wl_rolling_mean_5, wl_rolling_std_5]
Target: water_level at step N

Run: python model/multistep_train.py
Or call train_multistep_models() from the admin API.
"""
import os
import sys
import numpy as np
import pandas as pd
import joblib

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

N_STEPS = 6          # number of forecast steps
STEP_MINUTES = 5     # minutes per step
MIN_READINGS = 10    # minimum readings per sensor to include in training

_MODEL_DIR = os.path.dirname(__file__)
_MULTISTEP_DIR = os.path.join(_MODEL_DIR, "multistep")


def _get_sensor_readings():
    """Fetch all IoT readings grouped by sensor_id from the DB."""
    try:
        from database import get_conn
        with get_conn() as conn:
            rows = conn.execute(
                """SELECT sensor_id, water_level, rain, timestamp
                   FROM iot_data
                   WHERE water_level IS NOT NULL
                   ORDER BY sensor_id, timestamp ASC"""
            ).fetchall()
        data = {}
        for r in rows:
            sid = r["sensor_id"] or "unknown"
            data.setdefault(sid, []).append({
                "water_level": float(r["water_level"]),
                "rain":        1 if r["rain"] else 0,
                "timestamp":   r["timestamp"],
            })
        return data
    except Exception as e:
        print(f"[MultistepTrain] DB error: {e}")
        return {}


def _get_geo(sensor_id):
    """Get elev/drain for a sensor's division."""
    try:
        from routes.ml_admin import get_division_geo
        from database import get_conn
        with get_conn() as conn:
            row = conn.execute(
                "SELECT division FROM sensors WHERE id=?", (sensor_id,)
            ).fetchone()
        division = row["division"] if row else ""
        return get_division_geo(division)
    except Exception:
        return {"elev": 0.4, "drain": 0.4}


def _build_sequences(readings: list, geo: dict) -> list:
    """
    Build training sequences from a list of readings.
    Each sequence: features at time t → target water_level at t+step.
    """
    sequences = []
    wls = [r["water_level"] for r in readings]

    for i in range(5, len(readings) - N_STEPS):
        wl = wls[i]
        rain = readings[i]["rain"]
        elev = geo["elev"]
        drain = geo["drain"]

        # Rolling stats over last 5 readings
        window = wls[max(0, i - 5):i]
        wl_mean = float(np.mean(window)) if window else wl
        wl_std = float(np.std(window)) if len(window) > 1 else 0.0

        features = [wl, rain, elev, drain, wl_mean, wl_std]

        # Targets: water_level at each future step
        targets = [wls[i + step] for step in range(1, N_STEPS + 1)]
        sequences.append((features, targets))

    return sequences


def train_multistep_models() -> dict:
    """
    Train multi-step XGBoost regressors and save to model/multistep/step_N.pkl.
    Returns training metrics dict.
    """
    from xgboost import XGBRegressor

    os.makedirs(_MULTISTEP_DIR, exist_ok=True)

    sensor_data = _get_sensor_readings()

    all_sequences = []
    sensors_used = 0

    for sid, readings in sensor_data.items():
        if len(readings) < MIN_READINGS:
            continue
        geo = _get_geo(sid)
        seqs = _build_sequences(readings, geo)
        all_sequences.extend(seqs)
        sensors_used += 1

    # If no real data, generate synthetic sequences from training_data.csv
    if not all_sequences:
        print("[MultistepTrain] No IoT data — using synthetic sequences from training_data.csv")
        csv_path = os.path.join(os.path.dirname(_MODEL_DIR), "data", "training_data.csv")
        try:
            df = pd.read_csv(csv_path)
            if "water_level" not in df.columns:
                df["water_level"] = 0.0
            wls = df["water_level"].tolist()
            rains = df["rain"].tolist()
            for i in range(5, len(wls) - N_STEPS):
                window = wls[max(0, i - 5):i]
                wl_mean = float(np.mean(window))
                wl_std = float(np.std(window)) if len(window) > 1 else 0.0
                features = [wls[i], rains[i], 0.4, 0.4, wl_mean, wl_std]
                targets = [wls[i + s] for s in range(1, N_STEPS + 1)]
                all_sequences.append((features, targets))
        except Exception as e:
            print(f"[MultistepTrain] CSV fallback error: {e}")

    if not all_sequences:
        raise ValueError("No training sequences available. Need at least 10 IoT readings.")

    X = np.array([s[0] for s in all_sequences])
    Y = np.array([s[1] for s in all_sequences])  # shape: (n, N_STEPS)

    metrics = {"steps": [], "sample_count": len(X), "sensors_used": sensors_used}

    for step_idx in range(N_STEPS):
        step_num = step_idx + 1
        y_step = Y[:, step_idx]

        model = XGBRegressor(
            n_estimators=100,
            max_depth=4,
            learning_rate=0.1,
            random_state=42,
        )
        model.fit(X, y_step)

        preds = model.predict(X)
        rmse = float(np.sqrt(np.mean((preds - y_step) ** 2)))

        model_path = os.path.join(_MULTISTEP_DIR, f"step_{step_num}.pkl")
        joblib.dump(model, model_path)

        metrics["steps"].append({
            "step":         step_num,
            "minutes_ahead": step_num * STEP_MINUTES,
            "rmse":         round(rmse, 4),
        })
        print(f"[MultistepTrain] Step {step_num} ({step_num * STEP_MINUTES}min) RMSE={rmse:.4f} → {model_path}")

    print(f"[MultistepTrain] Done. {len(X)} sequences, {sensors_used} sensors.")
    return metrics


if __name__ == "__main__":
    metrics = train_multistep_models()
    print(f"Training complete: {metrics}")
