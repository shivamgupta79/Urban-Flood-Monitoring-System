import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { testAlert, broadcastAlert } from "../services/api";

export default function AlertSettings() {
  const { admin } = useAuth();
  const token = admin?.token;

  const [prefs, setPrefs] = useState({ web: true, sms: false, phone: "" });
  const [channelStatus, setChannelStatus] = useState({ whatsapp_channel: false, telegram_channel: false });
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!token) return;
    fetch("/alerts/preferences/default", { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d) setPrefs(d); })
      .catch(() => {});

    fetch("/alerts/channel-status")
      .then(r => r.json())
      .then(setChannelStatus)
      .catch(() => {});
  }, [token]);

  const toggle = (key) => {
    setPrefs(p => ({ ...p, [key]: !p[key] }));
    setSaved(false);
    setResult(null);
  };

  const handleSave = async () => {
    await fetch("/alerts/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ user_id: "default", ...prefs }),
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  const handleTest = async () => {
    setBusy(true); setResult(null);
    try { setResult(await testAlert(token)); }
    catch (e) { setResult({ error: e.message }); }
    setBusy(false);
  };

  const handleBroadcast = async () => {
    setBusy(true); setResult(null);
    try {
      setResult(await broadcastAlert(
        token,
        "⚠️ Flood Risk Alert! High flood risk detected in your area. Please take precautions immediately."
      ));
    } catch (e) { setResult({ error: e.message }); }
    setBusy(false);
  };

  return (
    <div style={s.card}>
      <h2 style={s.title}>🔔 Alert System</h2>
      <p style={s.subtitle}>Manage how alerts are sent to users and the public</p>

      {/* ── Public Channels ── */}
      <div style={s.section}>
        <div style={s.sectionTitle}>📢 Public Broadcast Channels</div>
        <p style={s.sectionDesc}>
          When a HIGH flood risk is detected, one message is automatically sent to these channels.
          Anyone who follows them receives the alert — no account or subscription needed.
        </p>
        <div style={s.channelRow}>
          <ChannelCard
            icon="💬"
            name="WhatsApp Channel"
            color="#25D366"
            configured={channelStatus.whatsapp_channel}
            setupHint="Set META_WHATSAPP_TOKEN, META_PHONE_NUMBER_ID, META_CHANNEL_ID in .env"
          />
          <ChannelCard
            icon="✈️"
            name="Telegram Channel"
            color="#229ED9"
            configured={channelStatus.telegram_channel}
            setupHint="Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHANNEL_ID in .env"
          />
        </div>
      </div>

      {/* ── Per-user Channels ── */}
      <div style={s.section}>
        <div style={s.sectionTitle}>👤 Per-user Channels</div>
        <p style={s.sectionDesc}>Additional channels for logged-in admin users.</p>
        <div style={s.toggleRow}>
          <ToggleItem label="🌐 Web Alerts" desc="In-browser notifications" active={prefs.web} onToggle={() => toggle("web")} />
          <ToggleItem label="📱 SMS" desc="Text message via Twilio" active={prefs.sms} onToggle={() => toggle("sms")} />
        </div>
        {prefs.sms && (
          <div style={s.inputGroup}>
            <label style={s.label}>📞 Phone Number (with country code)</label>
            <input
              style={s.input} type="tel" name="phone"
              placeholder="+91XXXXXXXXXX" value={prefs.phone}
              onChange={e => { setPrefs(p => ({ ...p, phone: e.target.value })); setSaved(false); }}
            />
          </div>
        )}
      </div>

      {/* ── Actions ── */}
      <div style={s.actions}>
        <button style={s.btnSave} onClick={handleSave}>
          {saved ? "✅ Saved!" : "💾 Save Preferences"}
        </button>
        <button style={s.btnTest} onClick={handleTest} disabled={busy}>
          {busy ? "Sending..." : "🧪 Test All Channels"}
        </button>
        <button style={s.btnBroadcast} onClick={handleBroadcast} disabled={busy}>
          {busy ? "Sending..." : "📢 Broadcast Now"}
        </button>
      </div>

      {result && (
        <div style={s.result}>
          <strong>{result.error ? "❌ Error" : "✅ Result"}:</strong>
          {result.error
            ? <span style={{ marginLeft: 8, color: "#e74c3c" }}>{result.error}</span>
            : <ul style={{ marginTop: 6, paddingLeft: 16 }}>
                {Object.entries(result.channels || {}).map(([ch, ok]) => (
                  <li key={ch}>{ch}: {ok ? "✅ Sent" : "❌ Failed / Not configured"}</li>
                ))}
              </ul>
          }
        </div>
      )}
    </div>
  );
}

function ChannelCard({ icon, name, color, configured, setupHint }) {
  return (
    <div style={{ ...s.chCard, borderColor: configured ? color : "#ddd" }}>
      <div style={s.chTop}>
        <span style={s.chIcon}>{icon}</span>
        <span style={s.chName}>{name}</span>
        <span style={{
          ...s.chBadge,
          background: configured ? color : "#ccc",
          color: "#fff",
        }}>
          {configured ? "Active" : "Not set up"}
        </span>
      </div>
      {!configured && <p style={s.chHint}>{setupHint}</p>}
      {configured && <p style={{ ...s.chHint, color: "#2d7a3a" }}>Broadcasting to all followers automatically on HIGH risk.</p>}
    </div>
  );
}

function ToggleItem({ label, desc, active, onToggle }) {
  return (
    <div style={{ ...s.toggleItem, ...(active ? s.toggleItemOn : {}) }} onClick={onToggle}>
      <div style={s.toggleTop}>
        <span style={s.toggleLabel}>{label}</span>
        <span style={{ ...s.toggleBadge, background: active ? "#1a3c5e" : "#ccc" }}>
          {active ? "ON" : "OFF"}
        </span>
      </div>
      <p style={s.toggleDesc}>{desc}</p>
    </div>
  );
}

const s = {
  card: { background: "#fff", borderRadius: 12, padding: 24, margin: "16px 0", boxShadow: "0 2px 8px rgba(0,0,0,0.1)" },
  title: { fontSize: "1.2rem", marginBottom: 4, color: "#1a3c5e" },
  subtitle: { fontSize: "0.85rem", color: "#666", marginBottom: 20 },

  section: { marginBottom: 24 },
  sectionTitle: { fontWeight: "bold", fontSize: "0.95rem", color: "#1a3c5e", marginBottom: 4 },
  sectionDesc: { fontSize: "0.8rem", color: "#666", marginBottom: 12 },

  channelRow: { display: "flex", gap: 12, flexWrap: "wrap" },
  chCard: { flex: "1 1 220px", border: "2px solid #ddd", borderRadius: 10, padding: 14, background: "#fafafa" },
  chTop: { display: "flex", alignItems: "center", gap: 8, marginBottom: 6 },
  chIcon: { fontSize: "1.4rem" },
  chName: { fontWeight: "bold", fontSize: "0.9rem", flex: 1 },
  chBadge: { fontSize: "0.7rem", fontWeight: "bold", padding: "2px 8px", borderRadius: 4 },
  chHint: { fontSize: "0.73rem", color: "#888", margin: 0 },

  toggleRow: { display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12 },
  toggleItem: { flex: "1 1 180px", border: "2px solid #ddd", borderRadius: 10, padding: 12, cursor: "pointer", background: "#f9f9f9" },
  toggleItemOn: { border: "2px solid #1a3c5e", background: "#e8f0fe" },
  toggleTop: { display: "flex", alignItems: "center", gap: 8, marginBottom: 4 },
  toggleLabel: { fontWeight: "bold", fontSize: "0.88rem", flex: 1 },
  toggleBadge: { fontSize: "0.7rem", fontWeight: "bold", padding: "2px 6px", borderRadius: 4, color: "#fff" },
  toggleDesc: { fontSize: "0.75rem", color: "#666", margin: 0 },

  inputGroup: { marginBottom: 12 },
  label: { display: "block", fontSize: "0.85rem", fontWeight: "bold", marginBottom: 4, color: "#333" },
  input: { width: "100%", padding: "8px 12px", borderRadius: 6, border: "1px solid #ccc", fontSize: "0.9rem", outline: "none", boxSizing: "border-box" },

  actions: { display: "flex", gap: 10, flexWrap: "wrap", marginTop: 4 },
  btnSave: { padding: "8px 18px", background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer", fontWeight: "bold" },
  btnTest: { padding: "8px 18px", background: "#e8a020", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer", fontWeight: "bold" },
  btnBroadcast: { padding: "8px 18px", background: "#25D366", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer", fontWeight: "bold" },

  result: { marginTop: 14, padding: 12, background: "#f0f4f8", borderRadius: 8, fontSize: "0.85rem" },
};
