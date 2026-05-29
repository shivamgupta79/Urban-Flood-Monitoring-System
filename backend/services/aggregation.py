from services.scoring import calculate_score


def water_level_to_risk(water_level: float) -> float:
    """Normalize raw water_level (cm) to a risk float in [0, 1]. Max range = 30 cm."""
    return min(water_level / 30.0, 1.0)


def classify_zone_type(score) -> str:
    """Map a Flood_Score to a Zone_Type string."""
    if score is None:
        return "Unknown"
    if score < 35:
        return "Danger"
    if score < 50:
        return "High Risk"
    if score < 70:
        return "Moderate"
    return "Safe"


def aggregate_wards(features: list, sensors: dict) -> list:
    """
    Enriches each GeoJSON feature's properties with:
      - sensor_count
      - active_sensor_count
      - auto_score (float | None)
      - zone_type (str)
      - rain_detected (bool | None)
    Returns the mutated features list.
    """
    for feature in features:
        props = feature.get("properties", {})
        division_name = (props.get("division") or "").strip().lower()

        matching = [
            s for s in sensors.values()
            if (s.get("division") or s.get("ward") or "").strip().lower() == division_name
        ]

        sensor_count = len(matching)

        active_sensors = []
        rain_readings  = []
        for s in matching:
            if not s.get("active"):
                continue
            reading = s.get("latest_reading")
            if reading is None:
                continue
            wl = reading.get("water_level")
            if wl is None:
                continue
            active_sensors.append(wl)
            r = reading.get("rain")
            if r is not None:
                rain_readings.append(bool(r))

        active_sensor_count = len(active_sensors)

        # Rain detected if ANY active sensor reports rain
        rain_detected = True if any(rain_readings) else (False if rain_readings else None)

        auto_score = None
        if active_sensors:
            scores = []
            for wl in active_sensors:
                try:
                    risk = water_level_to_risk(wl)
                    # Higher water level → higher elevation risk (lower score)
                    # elevation_proxy: 1.0 = high elevation risk (low-lying area flooded)
                    elevation_proxy = min(wl / 30.0, 1.0)
                    # drain_proxy: 1.0 = good drainage (water level low)
                    drain_proxy = max(1.0 - (wl / 30.0), 0.0)
                    # Apply rain penalty: rain increases risk by 10%
                    rain_penalty = 0.1 if rain_detected else 0.0
                    adjusted_risk = min(risk + rain_penalty, 1.0)
                    scores.append(calculate_score(adjusted_risk, elevation_proxy, drain_proxy))
                except Exception:
                    pass
            if scores:
                auto_score = round(sum(scores) / len(scores), 2)

        props["sensor_count"]        = sensor_count
        props["active_sensor_count"] = active_sensor_count
        props["auto_score"]          = auto_score
        props["zone_type"]           = classify_zone_type(auto_score)
        props["rain_detected"]       = rain_detected

    return features
