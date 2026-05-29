import os
import requests

# ── SMS (Twilio) ───────────────────────────────────────────────────────────────
def send_sms(account_sid, auth_token, from_number, to_number, message):
    url = f"https://api.twilio.com/2010-04-01/Accounts/{account_sid}/Messages.json"
    resp = requests.post(
        url,
        data={"From": from_number, "To": to_number, "Body": message},
        auth=(account_sid, auth_token),
        timeout=10,
    )
    return resp.ok


# ── WhatsApp Channel Broadcast (Meta Cloud API) ────────────────────────────────
# Posts one message → all channel followers receive it (no individual numbers needed).
# Env vars required: META_WHATSAPP_TOKEN, META_PHONE_NUMBER_ID, META_CHANNEL_ID
def send_whatsapp_channel(message):
    token           = os.getenv("META_WHATSAPP_TOKEN", "")
    phone_number_id = os.getenv("META_PHONE_NUMBER_ID", "")
    channel_id      = os.getenv("META_CHANNEL_ID", "")

    if not all([token, phone_number_id, channel_id]):
        return False  # not configured — skip silently

    url = f"https://graph.facebook.com/v19.0/{phone_number_id}/messages"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }
    payload = {
        "messaging_product": "whatsapp",
        "to": channel_id,
        "type": "text",
        "text": {"body": message},
    }
    try:
        resp = requests.post(url, json=payload, headers=headers, timeout=10)
        return resp.ok
    except Exception:
        return False


# ── Telegram Channel Broadcast ─────────────────────────────────────────────────
# Posts to a Telegram channel — all subscribers receive it.
# Env vars required: TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL_ID
# TELEGRAM_CHANNEL_ID format: @yourchannel  or  -100xxxxxxxxxx (numeric)
def send_telegram_channel(message):
    token      = os.getenv("TELEGRAM_BOT_TOKEN", "")
    channel_id = os.getenv("TELEGRAM_CHANNEL_ID", "")

    if not all([token, channel_id]):
        return False  # not configured — skip silently

    url = f"https://api.telegram.org/bot{token}/sendMessage"
    try:
        resp = requests.post(
            url,
            json={"chat_id": channel_id, "text": message, "parse_mode": "HTML"},
            timeout=10,
        )
        return resp.ok
    except Exception:
        return False


# ── Per-user dispatcher (SMS only now) ────────────────────────────────────────
def dispatch_alerts(prefs, message):
    """Send alerts to a specific user's configured channels."""
    results = {}

    if prefs.get("web"):
        results["web"] = True  # handled client-side

    if prefs.get("sms") and prefs.get("phone"):
        results["sms"] = send_sms(
            os.getenv("TWILIO_ACCOUNT_SID", ""),
            os.getenv("TWILIO_AUTH_TOKEN", ""),
            os.getenv("TWILIO_FROM_NUMBER", ""),
            prefs["phone"],
            message,
        )

    return results


# ── Public channel broadcast ───────────────────────────────────────────────────
def dispatch_channel_broadcast(message):
    """Broadcast to all public channel followers (WhatsApp Channel + Telegram Channel)."""
    return {
        "whatsapp_channel": send_whatsapp_channel(message),
        "telegram_channel": send_telegram_channel(message),
    }
