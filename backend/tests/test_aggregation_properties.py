# Feature: block-sensor-aggregation, Property 4: Null auto-score when no active sensor data

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import pytest
from hypothesis import given, settings, strategies as st

from services.aggregation import aggregate_wards


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def make_sensor(sensor_id, ward_name, active, water_level):
    """Build a sensor dict matching the in-memory _sensors schema."""
    if water_level is None:
        latest_reading = None
    else:
        latest_reading = {"water_level": water_level, "rain": None, "timestamp": "2024-01-01T00:00:00"}
    return {
        "id": sensor_id,
        "name": f"sensor-{sensor_id}",
        "division": ward_name,   # aggregate_wards looks for "division" key
        "ward": ward_name,       # kept for DB compatibility
        "active": active,
        "latest_reading": latest_reading,
    }


def make_feature(ward_name, stored_score=50):
    """Build a minimal GeoJSON feature for a single ward."""
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [0, 0]},
        "properties": {
            "division": ward_name,   # aggregate_wards reads "division"
            "ward": ward_name,       # kept for display compatibility
            "score": stored_score,
        },
    }


# ---------------------------------------------------------------------------
# Strategies
# ---------------------------------------------------------------------------

WARD_NAME = "TestWard"

# Strategy: inactive sensor (active=False) with any water_level (including valid ones)
inactive_sensor_st = st.builds(
    make_sensor,
    sensor_id=st.uuids().map(str),
    ward_name=st.just(WARD_NAME),
    active=st.just(False),
    water_level=st.one_of(st.none(), st.floats(min_value=0, max_value=500, allow_nan=False)),
)

# Strategy: active sensor but water_level is None (latest_reading is None)
active_no_reading_st = st.builds(
    make_sensor,
    sensor_id=st.uuids().map(str),
    ward_name=st.just(WARD_NAME),
    active=st.just(True),
    water_level=st.just(None),
)

# Combined: sensors that contribute NO valid active water_level data
no_active_data_sensor_st = st.one_of(inactive_sensor_st, active_no_reading_st)


# ---------------------------------------------------------------------------
# Property 4: Null Auto-Score When No Active Sensor Data
# Validates: Requirements 2.3, 2.4
# ---------------------------------------------------------------------------

@settings(max_examples=100)
@given(sensors=st.lists(no_active_data_sensor_st, min_size=0, max_size=10))
def test_property4_null_auto_score_when_no_active_sensor_data(sensors):
    """
    **Validates: Requirements 2.3, 2.4**

    For any ward that has no active sensors with a valid water_level reading,
    aggregate_wards SHALL set auto_score to None and SHALL NOT modify the
    ward's stored score field.
    """
    stored_score = 50
    feature = make_feature(WARD_NAME, stored_score=stored_score)
    features = [feature]

    # Build sensors dict keyed by sensor id (as expected by aggregate_wards)
    sensors_dict = {s["id"]: s for s in sensors}

    result_features = aggregate_wards(features, sensors_dict)

    assert len(result_features) == 1
    props = result_features[0]["properties"]

    # auto_score must be None — no active sensor has a valid water_level
    assert props["auto_score"] is None, (
        f"Expected auto_score=None but got {props['auto_score']} "
        f"with sensors: {sensors}"
    )

    # stored score field must not be overwritten
    assert props["score"] == stored_score, (
        f"Expected stored score={stored_score} to be unchanged but got {props['score']}"
    )
