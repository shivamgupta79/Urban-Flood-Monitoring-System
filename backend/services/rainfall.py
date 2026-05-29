"""
Fetches real-time rainfall (mm in last 1h) from OpenWeatherMap
for a given lat/lng coordinate.

Free API: https://openweathermap.org/current
Sign up at https://home.openweathermap.org/users/sign_up to get a free API key.
Set OWM_API_KEY in your .env file.
"""
import os
import requests

OWM_API_KEY = os.getenv("OWM_API_KEY", "")
OWM_URL = "https://api.openweathermap.org/data/2.5/weather"


def get_rainfall_mm(lat: float, lng: float) -> dict:
    """
    Returns rainfall data for a coordinate.
    {
        "rain_1h": float | None,   # mm in last 1 hour
        "rain_3h": float | None,   # mm in last 3 hours
        "description": str,        # weather description
        "humidity": int,
        "source": "openweathermap"
    }
    """
    if not OWM_API_KEY:
        return {"error": "OWM_API_KEY not set", "rain_1h": None, "rain_3h": None}

    try:
        resp = requests.get(OWM_URL, params={
            "lat": lat,
            "lon": lng,
            "appid": OWM_API_KEY,
            "units": "metric",
        }, timeout=5)
        resp.raise_for_status()
        data = resp.json()

        rain = data.get("rain", {})
        return {
            "rain_1h":     rain.get("1h", 0.0),
            "rain_3h":     rain.get("3h", None),
            "description": data.get("weather", [{}])[0].get("description", ""),
            "humidity":    data.get("main", {}).get("humidity"),
            "source":      "openweathermap",
        }
    except requests.RequestException as e:
        return {"error": str(e), "rain_1h": None, "rain_3h": None}
