import os
import joblib
import numpy as np

model_path = os.path.join(os.path.dirname(__file__), "model.pkl")
_model = None

FEATURES = ['rain', 'water_level', 'elev', 'drain']


def _get_model():
    global _model
    if _model is None:
        if not os.path.exists(model_path):
            raise FileNotFoundError(
                f"Model not found at {model_path}. Run: python model/train.py"
            )
        _model = joblib.load(model_path)
    return _model


def predict_flood(rain, water_level, elev, drain):
    """
    Predict flood probability from sensor inputs.

    Args:
        rain        : rainfall mm or boolean (0/1)
        water_level : current water level in cm
        elev        : elevation score (0–1, lower = more flood-prone)
        drain       : drainage score (0–1, lower = worse drainage)

    Returns dict with flood_risk (0–1), status, and level label.
    """
    model = _get_model()
    features = np.array([[rain, water_level, elev, drain]])
    prob = float(model.predict_proba(features)[0][1])

    if prob >= 0.75:
        status = "CRITICAL"
        label  = "Imminent Flood"
    elif prob >= 0.55:
        status = "HIGH"
        label  = "High Risk"
    elif prob >= 0.35:
        status = "MEDIUM"
        label  = "Moderate Risk"
    else:
        status = "LOW"
        label  = "Low Risk"

    return {
        "flood_risk": round(prob, 4),
        "status":     status,
        "label":      label,
        "inputs": {
            "rain":        rain,
            "water_level": water_level,
            "elev":        elev,
            "drain":       drain,
        },
    }
