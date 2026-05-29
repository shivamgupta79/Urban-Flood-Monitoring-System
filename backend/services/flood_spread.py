"""
Flood Spread Prediction Service

Builds a ward adjacency graph from GeoJSON polygon boundaries.
Two wards are adjacent if any vertex of one polygon is within
0.001 decimal degrees of any vertex of the other.

Computes spread probability for neighbor wards using:
  spread_prob = source_flood_risk * (1 - neighbor_elev) * (1 - neighbor_drain) * adjacency_weight

adjacency_weight: 1.0 for direct neighbors, 0.5 for second-degree neighbors
"""
import math
from database import (
    db_get_ward_adjacency, db_upsert_ward_adjacency, db_clear_ward_adjacency,
    db_get_all_wards,
)

ADJACENCY_THRESHOLD = 0.001  # decimal degrees

# In-memory adjacency graph: ward_id -> list of adjacent ward_ids
_adjacency: dict = {}


def _distance(p1, p2) -> float:
    """Euclidean distance between two [lng, lat] points in decimal degrees."""
    return math.sqrt((p1[0] - p2[0]) ** 2 + (p1[1] - p2[1]) ** 2)


def _get_polygon_vertices(feature: dict) -> list:
    """Extract all vertices from a GeoJSON Polygon feature."""
    try:
        coords = feature["geometry"]["coordinates"]
        if not coords:
            return []
        # coords[0] is the outer ring
        return coords[0]
    except (KeyError, IndexError, TypeError):
        return []


def build_adjacency_graph(wards: list) -> dict:
    """
    Build the ward adjacency graph from a list of GeoJSON Feature dicts.
    Persists to ward_adjacency table and updates in-memory cache.

    Args:
        wards: list of GeoJSON Feature dicts with Polygon geometry

    Returns:
        adjacency dict: ward_id -> list of adjacent ward_ids
    """
    global _adjacency

    if len(wards) < 2:
        print("[FloodSpread] Warning: fewer than 2 wards — empty adjacency graph")
        _adjacency = {}
        return _adjacency

    # Build vertex lists per ward
    ward_vertices = {}
    ward_ids = []
    for feat in wards:
        wid = feat.get("properties", {}).get("_id") or feat.get("properties", {}).get("division", "")
        if not wid:
            continue
        vertices = _get_polygon_vertices(feat)
        if vertices:
            ward_vertices[wid] = vertices
            ward_ids.append(wid)

    adjacency = {}

    # Compare all pairs
    for i, wid_a in enumerate(ward_ids):
        for wid_b in ward_ids[i + 1:]:
            verts_a = ward_vertices[wid_a]
            verts_b = ward_vertices[wid_b]

            # Check if any vertex pair is within threshold
            is_adjacent = False
            for va in verts_a:
                for vb in verts_b:
                    if _distance(va, vb) <= ADJACENCY_THRESHOLD:
                        is_adjacent = True
                        break
                if is_adjacent:
                    break

            if is_adjacent:
                adjacency.setdefault(wid_a, []).append(wid_b)
                adjacency.setdefault(wid_b, []).append(wid_a)

    # Persist to DB
    try:
        db_clear_ward_adjacency()
        for ward_id, neighbors in adjacency.items():
            for neighbor_id in neighbors:
                db_upsert_ward_adjacency(ward_id, neighbor_id, 1.0)
    except Exception as e:
        print(f"[FloodSpread] DB persist error: {e}")

    _adjacency = adjacency
    print(f"[FloodSpread] Built adjacency graph: {len(ward_ids)} wards, "
          f"{sum(len(v) for v in adjacency.values()) // 2} pairs")
    return adjacency


def build_adjacency_graph_on_startup():
    """Load adjacency from DB on startup, or build from wards if DB is empty."""
    global _adjacency

    # Try loading from DB first
    try:
        stored = db_get_ward_adjacency()
        if stored:
            # Convert to simple list format
            _adjacency = {wid: [n["adjacent_ward_id"] for n in neighbors]
                          for wid, neighbors in stored.items()}
            print(f"[FloodSpread] Loaded adjacency from DB: {len(_adjacency)} wards")
            return
    except Exception as e:
        print(f"[FloodSpread] DB load error: {e}")

    # Build from current wards
    try:
        wards_dict = db_get_all_wards()
        wards_list = list(wards_dict.values())
        if len(wards_list) >= 2:
            build_adjacency_graph(wards_list)
        else:
            print("[FloodSpread] Not enough wards to build adjacency graph on startup")
    except Exception as e:
        print(f"[FloodSpread] Startup build error: {e}")


def compute_spread_probability(source_flood_risk: float, neighbor_elev: float,
                                neighbor_drain: float, adjacency_weight: float) -> float:
    """
    Compute flood spread probability for a neighbor ward.

    Formula: source_flood_risk * (1 - neighbor_elev) * (1 - neighbor_drain) * adjacency_weight
    """
    prob = source_flood_risk * (1.0 - neighbor_elev) * (1.0 - neighbor_drain) * adjacency_weight
    return round(min(max(prob, 0.0), 1.0), 4)


def _get_ward_risk(ward_id: str) -> tuple:
    """
    Get current risk level and flood_risk score for a ward.
    Returns (risk_level_str, flood_risk_float).
    """
    try:
        from routes.sensors import _sensors
        from routes.predict import get_model, _clamp_features, _risk_label
        from routes.ml_admin import get_division_geo
        import numpy as np

        # Find sensors for this ward
        ward_id_lower = ward_id.lower()
        for sensor in _sensors.values():
            div = (sensor.get("division") or "").strip().lower()
            if div == ward_id_lower:
                reading = sensor.get("latest_reading")
                if reading and reading.get("water_level") is not None:
                    wl = float(reading["water_level"])
                    rain = 1 if reading.get("rain") else 0
                    geo = get_division_geo(sensor.get("division", ""))
                    r, wl_c, e, d = _clamp_features(rain, wl, geo["elev"], geo["drain"])
                    model = get_model()
                    features = np.array([[r, wl_c, e, d]])
                    prob = float(model.predict_proba(features)[0][1])
                    status, _ = _risk_label(prob)
                    return status, prob
    except Exception:
        pass
    return "LOW", 0.0


def get_spread_for_ward(ward_id: str) -> dict:
    """
    Compute flood spread prediction for a source ward.

    Returns dict with source ward risk and neighbor spread probabilities.
    """
    source_risk, source_flood_risk = _get_ward_risk(ward_id)

    direct_neighbors = _adjacency.get(ward_id, [])

    # Second-degree neighbors (neighbors of neighbors, excluding source and direct)
    second_degree = set()
    for n in direct_neighbors:
        for nn in _adjacency.get(n, []):
            if nn != ward_id and nn not in direct_neighbors:
                second_degree.add(nn)

    def _neighbor_entry(nid, weight):
        from routes.ml_admin import get_division_geo
        geo = get_division_geo(nid)
        n_risk, _ = _get_ward_risk(nid)
        prob = compute_spread_probability(source_flood_risk, geo["elev"], geo["drain"], weight)
        return {
            "ward_id":           nid,
            "risk_level":        n_risk,
            "spread_probability": prob,
        }

    direct_entries = [_neighbor_entry(n, 1.0) for n in direct_neighbors]
    second_entries = [_neighbor_entry(n, 0.5) for n in second_degree]

    # Sort by spread_probability descending
    direct_entries.sort(key=lambda x: x["spread_probability"], reverse=True)
    second_entries.sort(key=lambda x: x["spread_probability"], reverse=True)

    return {
        "source_ward":              ward_id,
        "source_risk_level":        source_risk,
        "source_flood_risk":        round(source_flood_risk, 4),
        "direct_neighbors":         direct_entries,
        "second_degree_neighbors":  second_entries,
    }
