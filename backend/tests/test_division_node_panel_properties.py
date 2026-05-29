# Feature: division-node-panel, Property 8: API case-insensitive division matching

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

import pytest
from unittest.mock import patch
from hypothesis import given, settings, strategies as st

import app as flask_app_module


# ---------------------------------------------------------------------------
# Strategies
# ---------------------------------------------------------------------------

# Division name: non-empty ASCII letters/digits/spaces/hyphens/underscores.
# Restricted to ASCII to avoid Unicode case-folding edge cases (e.g. ß -> SS).
division_name_st = st.text(
    alphabet="abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -_",
    min_size=1,
    max_size=20,
).filter(lambda s: s.strip())


def make_sensor(sensor_id, division):
    return {
        "id": sensor_id,
        "name": f"sensor-{sensor_id}",
        "division": division,
        "active": True,
        "lat": 25.0,
        "lng": 81.0,
        "latest_reading": {
            "water_level": 42.0,
            "rain": False,
            "timestamp": "2024-01-01 12:00:00 UTC",
        },
    }


def casing_variations(name):
    """Return a list of casing variants for a division name."""
    return [
        name,
        name.lower(),
        name.upper(),
        name.capitalize(),
        name.swapcase(),
    ]


# ---------------------------------------------------------------------------
# Property 8: API Case-Insensitive Division Matching
# Validates: Requirements 5.1
# ---------------------------------------------------------------------------

@settings(max_examples=100)
@given(
    division=division_name_st,
    sensor_ids=st.lists(
        st.text(alphabet="abcdefghijklmnopqrstuvwxyz0123456789", min_size=3, max_size=8),
        min_size=1,
        max_size=5,
        unique=True,
    ),
)
def test_api_case_insensitive_division_matching(division, sensor_ids):
    """
    **Validates: Requirements 5.1**

    For any division name string, querying GET /wards/<name>/nodes with any
    casing variation of that name should return the same set of sensor ids.
    """
    # Build sensors dict: each sensor's division is stored in a random casing
    sensors_dict = {}
    for i, sid in enumerate(sensor_ids):
        # Alternate casings for stored division to ensure matching is truly case-insensitive
        stored_division = division.upper() if i % 2 == 0 else division.lower()
        sensors_dict[sid] = make_sensor(sid, stored_division)

    expected_ids = set(sensor_ids)

    with flask_app_module.app.test_client() as client:
        with patch("routes.sensors._sensors", sensors_dict):
            for variant in casing_variations(division):
                response = client.get(f"/wards/{variant}/nodes")
                assert response.status_code == 200, (
                    f"Expected 200 for division variant '{variant}', got {response.status_code}"
                )
                data = response.get_json()
                returned_ids = {node["id"] for node in data["nodes"]}
                assert returned_ids == expected_ids, (
                    f"Casing variant '{variant}' returned ids {returned_ids}, "
                    f"expected {expected_ids} (division='{division}')"
                )


# ---------------------------------------------------------------------------
# Property 9: API Response Schema Completeness
# Feature: division-node-panel, Property 9: API response schema completeness
# Validates: Requirements 5.2, 5.5
# ---------------------------------------------------------------------------

_TOP_LEVEL_FIELDS = {"division", "active_count", "inactive_count", "total_count", "nodes"}
_NODE_FIELDS = {"id", "name", "active", "lat", "lng", "latest_reading"}

sensor_st = st.fixed_dictionaries({
    "id":   st.text(alphabet="abcdefghijklmnopqrstuvwxyz0123456789", min_size=3, max_size=8),
    "name": st.text(min_size=1, max_size=20),
    "active": st.booleans(),
    "lat":  st.floats(min_value=-90.0, max_value=90.0, allow_nan=False),
    "lng":  st.floats(min_value=-180.0, max_value=180.0, allow_nan=False),
    "latest_reading": st.one_of(
        st.none(),
        st.fixed_dictionaries({
            "water_level": st.floats(min_value=0.0, max_value=500.0, allow_nan=False),
            "rain": st.one_of(st.none(), st.booleans()),
            "timestamp": st.just("2024-01-01 12:00:00 UTC"),
        }),
    ),
})


@settings(max_examples=100)
@given(
    division=division_name_st,
    sensors=st.lists(sensor_st, min_size=0, max_size=10),
)
def test_api_response_schema_completeness(division, sensors):
    """
    **Validates: Requirements 5.2, 5.5**

    For any division name and any list of sensors, the GET /wards/<division_name>/nodes
    response must contain the top-level fields: division, active_count, inactive_count,
    total_count, nodes; and each node object must contain: id, name, active, lat, lng,
    latest_reading.
    """
    # Build sensors dict keyed by id, all assigned to the given division
    sensors_dict = {}
    for s in sensors:
        sensor_copy = dict(s)
        sensor_copy["division"] = division
        sensors_dict[s["id"]] = sensor_copy

    with flask_app_module.app.test_client() as client:
        with patch("routes.sensors._sensors", sensors_dict):
            response = client.get(f"/wards/{division}/nodes")
            assert response.status_code == 200, (
                f"Expected 200, got {response.status_code}"
            )
            data = response.get_json()

            # Assert top-level fields are present
            missing_top = _TOP_LEVEL_FIELDS - set(data.keys())
            assert not missing_top, (
                f"Response missing top-level fields: {missing_top}"
            )

            # Assert each node contains required fields
            for node in data["nodes"]:
                missing_node = _NODE_FIELDS - set(node.keys())
                assert not missing_node, (
                    f"Node {node.get('id', '?')} missing fields: {missing_node}"
                )


# ---------------------------------------------------------------------------
# Feature: division-node-panel, Property 3: active_count + inactive_count == total_count
# Validates: Requirements 2.1, 2.2, 2.3
# ---------------------------------------------------------------------------

_sensor_st = st.fixed_dictionaries({
    "id":   st.text(alphabet="abcdefghijklmnopqrstuvwxyz0123456789", min_size=3, max_size=8),
    "name": st.text(min_size=1, max_size=20),
    "active": st.booleans(),
    "lat":  st.floats(min_value=-90.0, max_value=90.0, allow_nan=False),
    "lng":  st.floats(min_value=-180.0, max_value=180.0, allow_nan=False),
    "latest_reading": st.one_of(
        st.none(),
        st.fixed_dictionaries({
            "water_level": st.one_of(
                st.none(),
                st.floats(min_value=0.0, max_value=500.0, allow_nan=False),
            ),
            "rain": st.one_of(st.none(), st.booleans()),
            "timestamp": st.just("2024-01-01 12:00:00 UTC"),
        }),
    ),
})


@settings(max_examples=100)
@given(
    division=division_name_st,
    sensors=st.lists(_sensor_st, min_size=0, max_size=15),
)
def test_count_arithmetic_invariant(division, sensors):
    """
    **Validates: Requirements 2.1, 2.2, 2.3**

    For any division name and any list of sensors, the GET /wards/<division_name>/nodes
    response must satisfy:
      - active_count + inactive_count == total_count
      - total_count == len(nodes)
      - active_count matches the count of nodes where active==True and
        latest_reading is not None and latest_reading["water_level"] is not None
    """
    # Build sensors dict keyed by id, all assigned to the given division.
    # Deduplicate by id (last one wins) to avoid key collisions.
    sensors_dict = {}
    for s in sensors:
        sensor_copy = dict(s)
        sensor_copy["division"] = division
        sensors_dict[s["id"]] = sensor_copy

    with flask_app_module.app.test_client() as client:
        with patch("routes.sensors._sensors", sensors_dict):
            response = client.get(f"/wards/{division}/nodes")
            assert response.status_code == 200, (
                f"Expected 200, got {response.status_code}"
            )
            data = response.get_json()

            active_count   = data["active_count"]
            inactive_count = data["inactive_count"]
            total_count    = data["total_count"]
            nodes          = data["nodes"]

            # Invariant 1: counts sum to total
            assert active_count + inactive_count == total_count, (
                f"active_count ({active_count}) + inactive_count ({inactive_count}) "
                f"!= total_count ({total_count})"
            )

            # Invariant 2: total_count matches actual node list length
            assert total_count == len(nodes), (
                f"total_count ({total_count}) != len(nodes) ({len(nodes)})"
            )

            # Invariant 3: active_count matches the active-node definition
            expected_active = sum(
                1 for node in nodes
                if node.get("active") is True
                and node.get("latest_reading") is not None
                and node["latest_reading"].get("water_level") is not None
            )
            assert active_count == expected_active, (
                f"active_count ({active_count}) != expected active nodes ({expected_active})"
            )
