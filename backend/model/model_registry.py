"""
Model Registry — versioned model artifact management.

Saves each trained model to model/versions/model_<timestamp>.pkl,
updates model/model.pkl to the latest version, and records metadata
in the model_versions SQLite table.
"""
import os
import shutil
import datetime
import joblib
from database import db_insert_model_version, db_get_model_versions, db_get_model_version

# Paths relative to this file's directory (backend/model/)
_MODEL_DIR    = os.path.dirname(__file__)
_ACTIVE_MODEL = os.path.join(_MODEL_DIR, "model.pkl")
_VERSIONS_DIR = os.path.join(_MODEL_DIR, "versions")


def save_version(model, sample_count: int, accuracy: float) -> str:
    """
    Save a trained model as a new versioned artifact.

    Steps:
    1. Generate a version_id from the current UTC timestamp
    2. Save model to model/versions/model_<version_id>.pkl
    3. Copy to model/model.pkl (makes it the active model)
    4. Insert metadata into model_versions table
    5. Return version_id
    """
    os.makedirs(_VERSIONS_DIR, exist_ok=True)

    ts = datetime.datetime.utcnow().strftime("%Y%m%dT%H%M%SZ")
    version_id = ts
    versioned_path = os.path.join(_VERSIONS_DIR, f"model_{version_id}.pkl")

    joblib.dump(model, versioned_path)
    shutil.copy2(versioned_path, _ACTIVE_MODEL)

    timestamp_iso = datetime.datetime.utcnow().isoformat() + "Z"
    db_insert_model_version(version_id, timestamp_iso, sample_count, accuracy, versioned_path)

    print(f"[ModelRegistry] Saved version {version_id} ({sample_count} samples, acc={accuracy:.1%})")
    return version_id


def list_versions() -> list:
    """Return all model versions ordered by timestamp descending."""
    return db_get_model_versions()


def rollback(version_id: str) -> bool:
    """
    Restore a specific model version as the active model.pkl.
    Raises ValueError if version not found, FileNotFoundError if file missing.
    """
    record = db_get_model_version(version_id)
    if record is None:
        raise ValueError(f"Model version '{version_id}' not found")

    file_path = record["file_path"]
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Model file not found: {file_path}")

    shutil.copy2(file_path, _ACTIVE_MODEL)
    invalidate_cache()
    print(f"[ModelRegistry] Rolled back to version {version_id}")
    return True


def invalidate_cache():
    """
    Invalidate the in-memory model cache in routes/predict.py
    so the next prediction reloads model.pkl from disk.
    """
    try:
        import routes.predict as predict_module
        predict_module._model = None
        print("[ModelRegistry] Model cache invalidated")
    except Exception as e:
        print(f"[ModelRegistry] Warning: could not invalidate cache: {e}")
