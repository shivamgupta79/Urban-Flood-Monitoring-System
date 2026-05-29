"""
MQTT client — optional integration for receiving sensor data via MQTT broker.

This is NOT used by default. The primary data path is HTTP POST to /iot/data.
To enable MQTT, call start_mqtt_client() from app.py and configure the broker.

Requires: paho-mqtt (already in requirements.txt)
Broker: Mosquitto or any MQTT v3.1.1 compatible broker
Topic: flood/sensor
Payload: JSON { "sensor_id": "...", "water_level": 12.5, "rain": false }
"""
import json
import paho.mqtt.client as mqtt


BROKER = "localhost"
PORT   = 1883
TOPIC  = "flood/sensor"


def _on_connect(client, userdata, flags, rc):
    if rc == 0:
        print(f"[MQTT] Connected to broker {BROKER}:{PORT}")
        client.subscribe(TOPIC)
    else:
        print(f"[MQTT] Connection failed with code {rc}")


def _on_message(client, userdata, msg):
    """Forward MQTT payload into the same IoT data pipeline as HTTP POST."""
    try:
        data = json.loads(msg.payload.decode())
        print(f"[MQTT] Received on {msg.topic}: {data}")

        # Reuse the same receive_data logic
        from routes.iot import receive_data_internal
        receive_data_internal(data)
    except Exception as e:
        print(f"[MQTT] Error processing message: {e}")


def start_mqtt_client():
    """Start the MQTT client. Call from app.py if MQTT is needed."""
    try:
        from paho.mqtt.enums import CallbackAPIVersion
        client = mqtt.Client(callback_api_version=CallbackAPIVersion.VERSION1)
    except ImportError:
        client = mqtt.Client()

    client.on_connect = _on_connect
    client.on_message = _on_message

    try:
        client.connect(BROKER, PORT, keepalive=60)
        client.loop_start()
        print(f"[MQTT] Client started — broker: {BROKER}:{PORT}, topic: {TOPIC}")
    except Exception as e:
        print(f"[MQTT] Could not connect to broker: {e} — MQTT disabled")
