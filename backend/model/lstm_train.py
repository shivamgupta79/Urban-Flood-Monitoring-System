"""
LSTM Water Level Forecasting — Training Script

Architecture: LSTM(64) -> Dropout(0.2) -> Dense(1)
Input: sequence of last 20 (water_level_norm, rain) readings per sensor
Output: predicted water_level_norm at Forecast_Horizon

Normalization: water_level / 50.0 (50 cm channel max)

Run: python model/lstm_train.py
Or call train_lstm_model() from the admin API.
"""
import os
import sys
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

SEQ_LEN = 20          # number of past readings per sequence
MIN_READINGS = 30     # minimum readings per sensor to include
FORECAST_HORIZON = int(os.getenv("LSTM_FORECAST_HORIZON_MINUTES", "30"))
WL_MAX = 50.0         # sensor channel maximum (cm)

_MODEL_DIR = os.path.dirname(__file__)
_LSTM_MODEL_PATH = os.path.join(_MODEL_DIR, "lstm_model.h5")


def _get_sensor_sequences():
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
            })
        return data
    except Exception as e:
        print(f"[LSTMTrain] DB error: {e}")
        return {}


def _build_sequences(readings: list) -> list:
    """
    Build (X, y) pairs from a list of readings.
    X: (SEQ_LEN, 2) normalized [wl_norm, rain]
    y: scalar wl_norm at SEQ_LEN + 1 (next step as proxy for horizon)
    """
    sequences = []
    wls = [r["water_level"] / WL_MAX for r in readings]
    rains = [float(r["rain"]) for r in readings]

    for i in range(SEQ_LEN, len(readings) - 1):
        x_seq = [[wls[j], rains[j]] for j in range(i - SEQ_LEN, i)]
        y_val = wls[i]  # predict next water level
        sequences.append((x_seq, y_val))

    return sequences


def train_lstm_model() -> dict:
    """
    Train the LSTM model and save to model/lstm_model.h5.
    Returns training metrics dict.
    """
    import tensorflow as tf
    from tensorflow import keras

    sensor_data = _get_sensor_sequences()

    all_X = []
    all_y = []
    sensors_used = 0

    for sid, readings in sensor_data.items():
        if len(readings) < MIN_READINGS:
            continue
        seqs = _build_sequences(readings)
        for x_seq, y_val in seqs:
            all_X.append(x_seq)
            all_y.append(y_val)
        sensors_used += 1

    # Fallback: generate synthetic sequences if no real data
    if not all_X:
        print("[LSTMTrain] No IoT data — generating synthetic sequences")
        import pandas as pd
        csv_path = os.path.join(os.path.dirname(_MODEL_DIR), "data", "training_data.csv")
        try:
            df = pd.read_csv(csv_path)
            if "water_level" not in df.columns:
                df["water_level"] = 0.0
            wls = (df["water_level"] / WL_MAX).tolist()
            rains = df["rain"].tolist()
            # Repeat the data to get enough sequences
            wls = wls * 10
            rains = rains * 10
            for i in range(SEQ_LEN, len(wls) - 1):
                x_seq = [[wls[j], float(rains[j])] for j in range(i - SEQ_LEN, i)]
                all_X.append(x_seq)
                all_y.append(wls[i])
        except Exception as e:
            print(f"[LSTMTrain] CSV fallback error: {e}")

    if not all_X:
        raise ValueError("No training sequences available. Need at least 30 IoT readings per sensor.")

    X = np.array(all_X, dtype=np.float32)   # (n, SEQ_LEN, 2)
    y = np.array(all_y, dtype=np.float32)   # (n,)

    print(f"[LSTMTrain] Training on {len(X)} sequences from {sensors_used} sensors")

    # Build LSTM model
    model = keras.Sequential([
        keras.layers.LSTM(64, input_shape=(SEQ_LEN, 2), return_sequences=False),
        keras.layers.Dropout(0.2),
        keras.layers.Dense(1),
    ])
    model.compile(optimizer="adam", loss="mse")

    # Train with validation split
    history = model.fit(
        X, y,
        epochs=30,
        batch_size=32,
        validation_split=0.2,
        verbose=0,
    )

    # Save model
    model.save(_LSTM_MODEL_PATH)
    print(f"[LSTMTrain] Model saved to {_LSTM_MODEL_PATH}")

    final_loss = float(history.history["loss"][-1])
    final_val_loss = float(history.history["val_loss"][-1])
    epochs_run = len(history.history["loss"])

    metrics = {
        "loss":          round(final_loss, 6),
        "val_loss":      round(final_val_loss, 6),
        "epochs":        epochs_run,
        "sample_count":  len(X),
        "sensors_used":  sensors_used,
        "model_path":    _LSTM_MODEL_PATH,
    }
    print(f"[LSTMTrain] Done. loss={final_loss:.6f} val_loss={final_val_loss:.6f}")
    return metrics


if __name__ == "__main__":
    metrics = train_lstm_model()
    print(f"Training complete: {metrics}")
