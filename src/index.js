var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/index.js
async function generateToken(payload, secret) {
  const header = { alg: "HS256", typ: "JWT" };
  const now = Math.floor(Date.now() / 1e3);
  const tokenPayload = { ...payload, iat: now, exp: now + 7 * 24 * 60 * 60 };
  const headerB64 = btoa(JSON.stringify(header)).replace(/=/g, "");
  const payloadB64 = btoa(JSON.stringify(tokenPayload)).replace(/=/g, "");
  const message = `${headerB64}.${payloadB64}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  const signatureB64 = btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${message}.${signatureB64}`;
}
__name(generateToken, "generateToken");
async function verifyToken(token, secret) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, signatureB64] = parts;
    const message = `${headerB64}.${payloadB64}`;
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sigB64 = signatureB64.replace(/-/g, "+").replace(/_/g, "/");
    const sigPadded = sigB64 + "=".repeat((4 - sigB64.length % 4) % 4);
    const sigBytes = Uint8Array.from(atob(sigPadded), (c) => c.charCodeAt(0));
    const valid = await crypto.subtle.verify("HMAC", key, sigBytes, new TextEncoder().encode(message));
    if (!valid) return null;
    const payloadB64Padded = payloadB64 + "=".repeat((4 - payloadB64.length % 4) % 4);
    const payload = JSON.parse(atob(payloadB64Padded));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1e3)) {
      return null;
    }
    return payload;
  } catch (e) {
    return null;
  }
}
__name(verifyToken, "verifyToken");
async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const saltB64 = btoa(String.fromCharCode(...salt));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations: 1e5
    },
    key,
    256
  );
  const hashB64 = btoa(String.fromCharCode(...new Uint8Array(bits)));
  return `pbkdf2:sha256:100000:${saltB64}:${hashB64}`;
}
__name(hashPassword, "hashPassword");
async function verifyPassword(password, storedHash) {
  try {
    const parts = storedHash.split(":");
    if (parts.length !== 5) return false;
    const [, , iterations, saltB64, hashB64] = parts;
    const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      { name: "PBKDF2" },
      false,
      ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt,
        iterations: parseInt(iterations)
      },
      key,
      256
    );
    const computedHashB64 = btoa(String.fromCharCode(...new Uint8Array(bits)));
    return computedHashB64 === hashB64;
  } catch (e) {
    return false;
  }
}
__name(verifyPassword, "verifyPassword");
var TELEGRAM_API = "https://api.telegram.org/bot";
async function sendTelegramNotification(chatId, message, env) {
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  await fetch(`${TELEGRAM_API}${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: message,
      parse_mode: "Markdown"
    })
  });
}
__name(sendTelegramNotification, "sendTelegramNotification");
async function handleTelegramWebhook(request, ctx) {
  const { env } = ctx;
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) return new Response("No bot token", { status: 500 });
  const update = await request.json();
  if (update.message && update.message.text) {
    const chatId = update.message.chat.id;
    const text = update.message.text.trim();
    if (text === "/start") {
      await sendMessage(
        token,
        chatId,
        `\u{1F3CD} *Selamat datang di OTOMOTO!*

Bot ini akan mengirim reminder service kendaraan kamu.

Untuk menghubungkan akun:
1. Buka OTOMOTO app
2. Masuk ke Settings
3. Klik "Hubungkan Telegram"
4. Kirim kode yang muncul ke sini

_Ketik /help untuk bantuan_`
      );
    } else if (text === "/help") {
      await sendMessage(
        token,
        chatId,
        `\u{1F4CB} *Perintah OTOMOTO Bot*

/start - Mulai bot
/help - Bantuan
/link <kode> - Hubungkan akun
/status - Cek status kendaraan
/id - Lihat Chat ID kamu`
      );
    } else if (text === "/id") {
      await sendMessage(
        token,
        chatId,
        `\u{1F194} Chat ID kamu:
\`${chatId}\`

Gunakan ID ini untuk menghubungkan akun OTOMOTO.`
      );
    } else if (text.startsWith("/link ")) {
      const code = text.slice(6).trim();
      const user = await env.DB.prepare(
        "SELECT * FROM users WHERE email = ?"
      ).bind(code).first();
      if (user) {
        await env.DB.prepare(
          "UPDATE users SET telegram_chat_id = ? WHERE id = ?"
        ).bind(String(chatId), user.id).run();
        await sendMessage(
          token,
          chatId,
          `\u2705 *Berhasil terhubung!*

Akun: ${user.name} (${user.email})

Kamu akan menerima reminder service kendaraan via Telegram.`
        );
      } else {
        await sendMessage(
          token,
          chatId,
          `\u274C Kode tidak ditemukan.

Pastikan kamu mengirim email yang sama dengan yang digunakan di OTOMOTO.`
        );
      }
    } else if (text === "/status") {
      const user = await env.DB.prepare(
        "SELECT * FROM users WHERE telegram_chat_id = ?"
      ).bind(String(chatId)).first();
      if (!user) {
        await sendMessage(
          token,
          chatId,
          `\u26A0\uFE0F Akun belum terhubung.

Ketik /link <email> untuk menghubungkan.`
        );
        return new Response("OK");
      }
      const vehicles = await env.DB.prepare(
        "SELECT * FROM vehicles WHERE user_id = ?"
      ).bind(user.id).all();
      if (vehicles.results.length === 0) {
        await sendMessage(token, chatId, `\u{1F4ED} Belum ada kendaraan terdaftar.`);
        return new Response("OK");
      }
      let statusText = `\u{1F4CA} *Status Kendaraan*

`;
      for (const v of vehicles.results) {
        statusText += `*${v.name}* (${v.plate || "-"})
`;
        statusText += `\u{1F4CA} KM: ${v.current_km.toLocaleString()} km
`;
        const serviceTypes = await env.DB.prepare(
          "SELECT * FROM service_types WHERE vehicle_id = ?"
        ).bind(v.id).all();
        for (const st of serviceTypes.results) {
          const lastRecord = await env.DB.prepare(
            "SELECT * FROM service_records WHERE vehicle_id = ? AND service_type_id = ? ORDER BY date DESC LIMIT 1"
          ).bind(v.id, st.id).first();
          if (!lastRecord) continue;
          if (st.interval_km && v.daily_avg_km > 0) {
            const targetKm = lastRecord.km_at_service + st.interval_km;
            const remainingKm = targetKm - v.current_km;
            const daysLeft = Math.ceil(remainingKm / v.daily_avg_km);
            if (daysLeft <= 7) {
              const icon = daysLeft <= 0 ? "\u{1F6A8}" : "\u26A0\uFE0F";
              statusText += `  ${icon} ${st.name}: ${daysLeft <= 0 ? "SUDAH LEWAT" : daysLeft + " hari lagi"}
`;
            }
          }
        }
        statusText += "\n";
      }
      await sendMessage(token, chatId, statusText);
    }
  }
  return new Response("OK");
}
__name(handleTelegramWebhook, "handleTelegramWebhook");
async function sendMessage(token, chatId, text) {
  await fetch(`${TELEGRAM_API}${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "Markdown"
    })
  });
}
__name(sendMessage, "sendMessage");
var HTML_CONTENT = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no">
  <meta name="theme-color" content="#2563eb">
  <title>OTOMOTO</title>
  <link href="https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@300;400;500;600;700&family=Source+Code+Pro:wght@400;500;700&display=swap" rel="stylesheet">
  <style>
/* OTOMOTO - Stripe + Neobrutalism */
:root {
  --white: #ffffff; --bg: #f6f9fc; --heading: #061b31;
  --body: #64748d; --label: #273951; --purple: #2563eb;
 --purple-hover: #1d4ed8; --purple-light: #eff6ff;
  --green: #15be53; --green-text: #108c3d; --green-bg: rgba(21,190,83,0.12);
  --yellow: #f5a623; --yellow-text: #9b6829; --yellow-bg: rgba(245,166,35,0.12);
  --red: #ea2261; --red-text: #c41e4a; --red-bg: rgba(234,34,97,0.10);
  --blue: #2874ad; --blue-bg: rgba(40,116,173,0.08); --border: #e5edf5;
}
* { margin:0; padding:0; box-sizing:border-box; }
body {
  font-family: 'Source Sans 3', system-ui, sans-serif;
  background: var(--bg); color: var(--heading);
  min-height:100vh; max-width:430px; margin:0 auto;
  padding:0 0 80px; -webkit-font-smoothing:antialiased;
}
.mono { font-family: 'Source Code Pro', monospace; }
.hidden { display:none !important; }

/* Header */
.header {
  background:var(--white); padding:14px 16px;
  display:flex; justify-content:space-between; align-items:center;
  border-bottom:1px solid var(--border); position:sticky; top:0; z-index:50;
}
.header-left { display:flex; align-items:center; gap:8px; }
.logo-icon {
  width:30px; height:30px; background:var(--purple); border-radius:6px;
  display:flex; align-items:center; justify-content:center; font-size:14px;
  border:2px solid #000; box-shadow:2px 2px 0 #000;
}
.logo-text { font-size:17px; font-weight:600; letter-spacing:-0.3px; }
.logo-text span { color:var(--purple); }
.btn-icon {
  width:36px; height:36px; border-radius:6px; background:var(--purple);
  border:2px solid #000; color:#fff; font-size:20px; font-weight:600;
  cursor:pointer; display:flex; align-items:center; justify-content:center;
  transition:all 0.15s; box-shadow:3px 3px 0 #000;
}
.btn-icon:active { transform:translate(3px,3px); box-shadow:0 0 0 #000; }

/* Hero */
.hero {
  background:linear-gradient(135deg, var(--purple) 0%, #7b61ff 50%, var(--red) 100%);
  padding:20px; color:white; border:2px solid #000; border-radius:12px;
  margin:12px 16px 0; box-shadow:5px 5px 0 #000;
}
.hero-greeting { font-size:13px; opacity:0.85; margin-bottom:2px; }
.hero-title { font-size:22px; font-weight:300; letter-spacing:-0.5px; margin-bottom:16px; }
.summary-row { display:flex; gap:8px; }
.summary-item {
  flex:1; background:rgba(255,255,255,0.2); border-radius:6px; padding:10px;
  border:2px solid #000; box-shadow:3px 3px 0 #000;
}
.summary-num { font-family:'Source Code Pro',monospace; font-size:26px; font-weight:700; line-height:1; }
.summary-label { font-size:10px; font-weight:600; text-transform:uppercase; letter-spacing:0.8px; opacity:0.8; margin-top:3px; }

/* Content */
.content { padding:0 16px; }
.section-label { font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:1.2px; color:var(--body); padding:18px 0 10px; }

/* Cards */
.vehicle-card {
  background:var(--white); border:2px solid #000; border-radius:8px;
  padding:14px; margin-bottom:12px; cursor:pointer;
  transition:all 0.15s; box-shadow:5px 5px 0 #000;
}
.vehicle-card:active { transform:translate(5px,5px); box-shadow:0 0 0 #000; }
.card-top { display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; }
.vehicle-info { display:flex; align-items:center; gap:10px; }
.vehicle-icon {
  width:38px; height:38px; border-radius:8px;
  display:flex; align-items:center; justify-content:center;
  font-size:16px; border:2px solid #000;
}
.vehicle-icon.motor { background:var(--purple-light); }
.vehicle-icon.car { background:var(--blue-bg); }
.vehicle-name { font-weight:600; font-size:15px; }
.vehicle-plate { font-family:'Source Code Pro',monospace; font-size:11px; color:var(--body); }
.vehicle-sim { font-size:11px; color:var(--body); margin-top:1px; }

.badge { padding:4px 10px; border-radius:4px; font-size:11px; font-weight:700; border:2px solid #000; }
.badge.ok { background:var(--green); color:#fff; }
.badge.warning { background:var(--yellow); color:#000; }
.badge.due { background:var(--red); color:#fff; }

/* Estimation */
.estimation-strip {
  border:2px solid #000; border-radius:6px; padding:10px 12px; margin-top:10px;
  display:flex; align-items:center; gap:10px; background:var(--purple-light);
}
.estimation-strip.urgent { background:var(--red-bg); }
.estimation-strip.soon { background:var(--yellow-bg); }
.est-icon { font-size:20px; }
.est-body { flex:1; }
.est-title { font-size:13px; font-weight:600; }
.est-detail { font-size:11px; color:var(--body); }
.est-days-group { text-align:center; }
.est-days { font-family:'Source Code Pro',monospace; font-size:20px; font-weight:700; color:var(--purple); line-height:1; }
.est-days-label { font-size:9px; font-weight:600; text-transform:uppercase; color:var(--body); }
.estimation-strip.urgent .est-days { color:var(--red); }
.estimation-strip.soon .est-days { color:var(--yellow-text); }

.usage-tag {
  display:inline-flex; align-items:center; gap:4px;
  font-family:'Source Code Pro',monospace; font-size:11px; color:var(--body);
  background:var(--bg); border:1.5px solid var(--border); border-radius:4px;
  padding:2px 8px; margin-top:8px;
}

/* Filter */
.filter-bar { display:flex; gap:6px; padding:14px 0 6px; overflow-x:auto; }
.filter-pill {
  padding:6px 14px; border-radius:6px; font-size:13px; font-weight:600;
  border:2px solid #000; background:var(--white); cursor:pointer;
  white-space:nowrap; box-shadow:3px 3px 0 #000; transition:all 0.15s;
}
.filter-pill.active { background:var(--purple); color:#fff; box-shadow:3px 3px 0 var(--purple); }
.filter-pill:active { transform:translate(3px,3px); box-shadow:0 0 0 #000; }

/* Buttons */
.btn {
  padding:12px; border-radius:6px; font-family:'Source Sans 3',sans-serif;
  font-weight:700; font-size:14px; cursor:pointer; border:2px solid #000;
  transition:all 0.15s; text-align:center;
}
.btn-primary { background:var(--purple); color:#fff; box-shadow:4px 4px 0 #000; }
.btn-primary:active { transform:translate(4px,4px); box-shadow:0 0 0 #000; }
.btn-secondary { background:var(--white); color:var(--heading); box-shadow:4px 4px 0 #000; }
.btn-secondary:active { transform:translate(4px,4px); box-shadow:0 0 0 #000; }

/* Form */
.form-group { margin-bottom:14px; }
.form-label { font-size:13px; font-weight:600; color:var(--label); margin-bottom:6px; display:block; }
.form-input {
  width:100%; padding:12px; border:2px solid #000; border-radius:6px;
  font-family:'Source Sans 3',sans-serif; font-size:15px; color:var(--heading);
  background:var(--white); box-shadow:3px 3px 0 #000;
}
.form-input:focus { outline:none; border-color:var(--purple); box-shadow:3px 3px 0 var(--purple); }
.form-input::placeholder { color:#ccc; }
.form-select {
  appearance:none;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2364748d' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
  background-repeat:no-repeat; background-position:right 12px center;
}

/* Bottom Nav */
.bottom-nav {
  position:fixed; bottom:0; left:50%; transform:translateX(-50%);
  width:100%; max-width:430px; background:var(--white);
  border-top:2px solid #000; display:flex; justify-content:space-around;
  padding:6px 0 8px; padding-bottom:max(8px,env(safe-area-inset-bottom)); z-index:50;
}
.nav-item {
  display:flex; flex-direction:column; align-items:center; gap:3px;
  color:var(--body); font-size:10px; font-weight:600; text-transform:uppercase;
  letter-spacing:0.5px; cursor:pointer; border:none; background:none;
  padding:4px 16px; border-radius:6px; transition:all 0.15s;
}
.nav-item svg { width:22px; height:22px; stroke:var(--body); fill:none; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
.nav-item.active { color:var(--purple); background:var(--purple-light); }
.nav-item.active svg { stroke:var(--purple); }

/* Modal */
.modal-overlay {
  display:none; position:fixed; top:0; left:0; right:0; bottom:0;
  background:rgba(6,27,49,0.4); backdrop-filter:blur(4px);
  z-index:100; justify-content:center; align-items:flex-end;
}
.modal-overlay.show { display:flex; }
.modal-sheet {
  width:100%; max-width:430px; background:var(--white);
  border-radius:16px 16px 0 0; padding:20px;
  max-height:85vh; overflow-y:auto; animation:slideUp 0.3s ease;
  border:2px solid #000; border-bottom:none; box-shadow:0 -8px 0 #000;
}
@keyframes slideUp { from{transform:translateY(100%)} to{transform:translateY(0)} }
.modal-handle { width:36px; height:4px; background:#000; border-radius:2px; margin:0 auto 16px; }

/* Auth */
.auth-screen {
  min-height:100vh; display:flex; flex-direction:column;
  justify-content:center; padding:32px 24px;
}
.auth-logo { text-align:center; margin-bottom:32px; }
.auth-logo .logo-icon { width:60px; height:60px; font-size:28px; margin:0 auto 12px; }
.auth-logo h1 { font-size:28px; font-weight:300; letter-spacing:-0.5px; }
.auth-logo h1 span { color:var(--purple); font-weight:600; }
.auth-logo p { color:var(--body); font-size:14px; margin-top:4px; }
.auth-toggle { text-align:center; margin-top:16px; font-size:14px; color:var(--body); }
.auth-toggle a { color:var(--purple); font-weight:600; cursor:pointer; text-decoration:none; }

/* Toast */
.toast {
  position:fixed; top:20px; left:50%; transform:translateX(-50%);
  background:var(--heading); color:#fff; padding:10px 20px; border-radius:6px;
  font-size:14px; font-weight:500; z-index:200; animation:fadeIn 0.3s;
  border:2px solid #000; box-shadow:3px 3px 0 #000;
}
@keyframes fadeIn { from{opacity:0;transform:translateX(-50%) translateY(-10px)} to{opacity:1;transform:translateX(-50%) translateY(0)} }

/* Empty */
.empty-state { text-align:center; padding:40px 20px; }
.empty-state .emoji { font-size:48px; margin-bottom:12px; }
.empty-state p { color:var(--body); font-size:14px; margin-bottom:16px; }
</style>
</head>
<body>
  <div id="app"></div>
  <script>
// OTOMOTO - Frontend App
const API = '/api';
let token = localStorage.getItem('otomoto_token');
let currentUser = null;
let vehicles = [];
let estimates = {};
let userLicenses = [];

// ===== API =====
async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer '+token;
  const res = await fetch(API + path, { ...opts, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

// ===== RENDER ENGINE =====
function render(html) {
  document.getElementById('app').innerHTML = html;
}

// ===== AUTH SCREENS =====
function showAuthScreen() {
  render(\`
    <div class="auth-screen">
      <div class="auth-logo">
        <div class="logo-icon">\u{1F527}</div>
        <h1>OTO<span>MOTO</span></h1>
        <p>Kelola service kendaraanmu</p>
      </div>
      <form id="login-form">
        <div class="form-group">
          <label class="form-label">Email</label>
          <input type="email" class="form-input" id="login-email" placeholder="email@contoh.com" required>
        </div>
        <div class="form-group">
          <label class="form-label">Password</label>
          <input type="password" class="form-input" id="login-password" placeholder="\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" required>
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%">Masuk</button>
        <div class="auth-toggle">Belum punya akun? <a onclick="showRegisterScreen()">Daftar</a></div>
      </form>
    </div>
  \`);
  document.getElementById('login-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: document.getElementById('login-email').value,
          password: document.getElementById('login-password').value,
        }),
      });
      token = data.token;
      localStorage.setItem('otomoto_token', token);
      currentUser = data.user;
      showApp();
    } catch (err) { toast('Login gagal: ' + err.message); }
  };
}

function showRegisterScreen() {
  render(\`
    <div class="auth-screen">
      <div class="auth-logo">
        <div class="logo-icon">\u{1F527}</div>
        <h1>OTO<span>MOTO</span></h1>
        <p>Kelola service kendaraanmu</p>
      </div>
      <form id="register-form">
        <div class="form-group">
          <label class="form-label">Nama</label>
          <input type="text" class="form-input" id="reg-name" placeholder="Nama kamu" required>
        </div>
        <div class="form-group">
          <label class="form-label">Email</label>
          <input type="email" class="form-input" id="reg-email" placeholder="email@contoh.com" required>
        </div>
        <div class="form-group">
          <label class="form-label">Password</label>
          <input type="password" class="form-input" id="reg-password" placeholder="Min 6 karakter" required>
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%">Daftar</button>
        <div class="auth-toggle">Sudah punya akun? <a onclick="showAuthScreen()">Masuk</a></div>
      </form>
    </div>
  \`);
  document.getElementById('register-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('reg-name').value,
          email: document.getElementById('reg-email').value,
          password: document.getElementById('reg-password').value,
        }),
      });
      token = data.token;
      localStorage.setItem('otomoto_token', token);
      currentUser = data.user;
      showApp();
    } catch (err) { toast('Registrasi gagal: ' + err.message); }
  };
}

// ===== MAIN APP =====
async function showApp() {
  try {
    const me = await api('/auth/me');
    currentUser = me.user;
  } catch (err) {
    logout();
    return;
  }
  await loadVehicles();
  renderHomePage();
  renderNav('home');
}

function renderNav(active) {
  let nav = document.getElementById('bottom-nav');
  if (!nav) {
    nav = document.createElement('div');
    nav.id = 'bottom-nav';
    nav.className = 'bottom-nav';
    document.body.appendChild(nav);
  }
  nav.innerHTML = \`
    <button class="nav-item \${active==='home'?'active':''}" onclick="renderHomePage();renderNav('home')">
      <svg viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
      Home
    </button>
    <button class="nav-item \${active==='history'?'active':''}" onclick="renderHistoryPage();renderNav('history')">
      <svg viewBox="0 0 24 24"><path d="M12 2v10l4.5 4.5"/><circle cx="12" cy="12" r="10"/></svg>
      Riwayat
    </button>
    <button class="nav-item \${active==='settings'?'active':''}" onclick="renderSettingsPage();renderNav('settings')">
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/></svg>
      Settings
    </button>\`;
  nav.style.display = 'flex';
}

// ===== VEHICLES =====
async function loadVehicles() {
  try {
    const [vData, lData] = await Promise.all([
      api('/vehicles'),
      api('/licenses').catch(() => ({ licenses: [] }))
    ]);
    vehicles = vData.vehicles;
    userLicenses = lData.licenses || [];
    await loadAllEstimates();
  } catch (err) { toast('Gagal load kendaraan'); }
}

async function loadAllEstimates() {
  estimates = {};
  var months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
  for (var vi = 0; vi < vehicles.length; vi++) {
    var v = vehicles[vi];
    try {
      var data = await api('/vehicles/' + v.id + '/estimates');
      var ests = data.estimates;
      for (var ei = 0; ei < ests.length; ei++) {
        var e = ests[ei];
        var daysKm = e.km_estimate ? e.km_estimate.days_left : null;
        var daysTime = e.time_estimate ? e.time_estimate.days_left : null;
        var bestDays = null;
        if (daysKm != null && daysTime != null) bestDays = Math.min(daysKm, daysTime);
        else if (daysKm != null) bestDays = daysKm;
        else if (daysTime != null) bestDays = daysTime;
        if (bestDays != null) {
          if (bestDays <= 0) { e.display_text = 'Lewat deadline'; }
          else if (bestDays <= 30) { e.display_text = bestDays + ' hari lagi'; }
          else {
            var tDate = new Date();
            tDate.setDate(tDate.getDate() + bestDays);
            e.display_text = months[tDate.getMonth()] + ' ' + tDate.getFullYear();
          }
        } else { e.display_text = '-'; }
      }
      estimates[v.id] = ests;
    } catch (e) {}
  }
}

// ===== HOME PAGE =====
let currentFilter = 'all';

function renderHomePage() {
  let dueCount = 0, soonCount = 0;
  vehicles.forEach(v => {
    const est = estimates[v.id] || [];
    if (est.some(e => e.status === 'due')) dueCount++;
    else if (est.some(e => e.status === 'soon')) soonCount++;
  });

  let filtered = vehicles;
  if (currentFilter === 'motor') filtered = vehicles.filter(v => v.type === 'motor');
  else if (currentFilter === 'mobil') filtered = vehicles.filter(v => v.type === 'mobil');
  else if (currentFilter === 'due') filtered = vehicles.filter(v => (estimates[v.id]||[]).some(e => e.status === 'due'));

  const vehicleCards = filtered.length === 0
    ? \`<div class="empty-state"><div class="emoji">\u{1F3CD}</div><p>Belum ada kendaraan</p><button class="btn btn-primary" onclick="showAddVehicleModal()">+ Tambah Kendaraan</button></div>\`
    : filtered.map(v => renderVehicleCard(v)).join('');

  render(\`
    <div class="header">
      <div class="header-left">
        <div class="logo-icon">\u{1F527}</div>
        <div class="logo-text">Oto<span>moto</span></div>
      </div>
      <button class="btn-icon" onclick="showAddVehicleModal()">+</button>
    </div>
    <div class="hero">
      <div class="hero-greeting">Halo, \${currentUser?.name || ''} \u{1F44B}</div>
      <div class="hero-title">Status Kendaraanmu</div>
      <div class="summary-row">
        <div class="summary-item"><div class="summary-num">\${vehicles.length}</div><div class="summary-label">Kendaraan</div></div>
        <div class="summary-item"><div class="summary-num">\${soonCount}</div><div class="summary-label">Mendekati</div></div>
        <div class="summary-item"><div class="summary-num">\${dueCount}</div><div class="summary-label">Terlambat</div></div>
      </div>
    </div>
    <div class="content">
      <div class="filter-bar">
        <button class="filter-pill \${currentFilter==='all'?'active':''}" onclick="currentFilter='all';renderHomePage()">Semua</button>
        <button class="filter-pill \${currentFilter==='mobil'?'active':''}" onclick="currentFilter='mobil';renderHomePage()">\u{1F697} Mobil</button>
        <button class="filter-pill \${currentFilter==='motor'?'active':''}" onclick="currentFilter='motor';renderHomePage()">\u{1F3CD} Motor</button>
        <button class="filter-pill \${currentFilter==='due'?'active':''}" onclick="currentFilter='due';renderHomePage()">\u26A0\uFE0F Perlu Service</button>
      </div>
      \${vehicleCards}
    </div>
  \`);
}

function renderVehicleCard(v) {
  const est = estimates[v.id] || [];
  const urgentEst = est.find(e => e.status === 'due');
  const soonEst = est.find(e => e.status === 'soon');
  const bestEst = urgentEst || soonEst;
  const statusBadge = urgentEst ? 'due' : soonEst ? 'warning' : 'ok';
  const statusText = urgentEst ? 'Terlambat' : soonEst ? 'Mendekati' : 'Aman';
  const icon = v.type === 'motor' ? '\\u{1F3CD}' : '\\u{1F697}';

  const relevantSIM = v.type === 'motor'
    ? userLicenses.filter(l => l.type === 'SIM C')
    : userLicenses.filter(l => ['SIM A','SIM B1','SIM B2'].includes(l.type));
  const simHtml = relevantSIM.length > 0
    ? relevantSIM.map(function(l) {
        var exp = new Date(l.expiry_date);
        var now = new Date();
        var daysLeft = Math.ceil((exp - now) / (86400000));
        var color = daysLeft <= 0 ? 'var(--red)' : daysLeft <= 30 ? 'var(--yellow)' : 'var(--body)';
        var label = daysLeft <= 0 ? 'Expired' : 'Exp ' + l.expiry_date;
        var numPart = l.number ? ' ' + l.number : '';
        return '<div class="sim-tag" style="font-size:10px;color:' + color + '">\u{1FAAA} ' + l.type + numPart + ' \xB7 ' + label + '</div>';
      }).join('')
    : '';

  let estHtml = '';
  if (bestEst) {
    const stripClass = bestEst.status === 'due' ? 'urgent' : bestEst.status === 'soon' ? 'soon' : '';
    const days = bestEst.km_estimate?.days_left ?? bestEst.time_estimate?.days_left ?? '?';
    estHtml = \`
      <div class="estimation-strip \${stripClass}">
        <div class="est-icon">\${bestEst.status === 'due' ? '\u{1F6A8}' : '\u{1F4C5}'}</div>
        <div class="est-body">
          <div class="est-title">\${bestEst.service_type?.name || ''}</div>
          <div class="est-detail">\${v.daily_avg_km ? v.daily_avg_km + ' km/hari' : ''}</div>
        </div>
        <div class="est-days-group">
          <div class="est-days">\${bestEst.status === 'due' ? '!' : days}</div>
          <div class="est-days-label">\${bestEst.status === 'due' ? 'Overdue' : 'hari lagi'}</div>
        </div>
      </div>\`;
  }

  return \`
    <div class="vehicle-card" onclick="showVehicleDetail(\${v.id})">
      <div class="card-top">
        <div class="vehicle-info">
          <div class="vehicle-icon \${v.type}">\${icon}</div>
          <div>
            <div class="vehicle-name">\${v.name}</div>
            <div class="vehicle-plate">\${v.plate || '-'}</div>
            \${simHtml}
          </div>
        </div>
        <div class="badge \${statusBadge}">\${statusText}</div>
      </div>
      \${estHtml}
      \${v.daily_avg_km ? \`<div class="usage-tag">\u26A1 \${v.daily_avg_km} km/hari</div>\` : ''}
    </div>\`;
}

// ===== VEHICLE DETAIL =====
async function showVehicleDetail(id) {
  const v = vehicles.find(v => v.id === id);
  if (!v) return;
  const [records, kmLogs, serviceTypes] = await Promise.all([
    api(\`/vehicles/\${id}/service-records\`),
    api(\`/vehicles/\${id}/km-logs\`),
    api(\`/vehicles/\${id}/service-types\`),
  ]);
  const est = estimates[id] || [];

  const estList = est.map(e => {
    const daysKm = e.km_estimate?.days_left;
    const daysTime = e.time_estimate?.days_left;
    const color = e.status === 'due' ? 'var(--red)' : e.status === 'soon' ? 'var(--yellow)' : 'var(--green)';
    return \`<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border)">
      <div><div style="font-size:14px;font-weight:500">\${e.service_type.name}</div>
      <div style="font-size:11px;color:var(--body)">\${e.display_text || '-'}</div></div>
      <div style="width:8px;height:8px;border-radius:50%;background:\${color}"></div></div>\`;
  }).join('');

  const recordList = records.service_records.slice(0,5).map(r =>
    \`<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border)">
      <div><div style="font-size:14px;font-weight:500">\${r.service_type_name||'Service'}</div>
      <div style="font-size:12px;color:var(--body)">\${r.date} \xB7 \${r.km_at_service.toLocaleString()} km\${r.location?' \xB7 '+r.location:''}</div></div>
      <div class="mono" style="font-size:14px;font-weight:500;color:var(--purple)">Rp \${r.cost.toLocaleString()}</div></div>\`
  ).join('') || '<div style="font-size:14px;color:var(--body);padding:8px 0">Belum ada riwayat</div>';

  const kmList = kmLogs.km_logs.slice(0,5).map(l =>
    \`<div style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border)">
      <span style="font-size:13px;color:var(--body)">\${l.date}</span>
      <span class="mono" style="font-size:13px;font-weight:500">\${l.km.toLocaleString()} km</span></div>\`
  ).join('') || '<div style="font-size:14px;color:var(--body);padding:8px 0">Belum ada log</div>';

  const detailSIM = v.type === 'motor'
    ? userLicenses.filter(function(l) { return l.type === 'SIM C'; })
    : userLicenses.filter(function(l) { return l.type === 'SIM A' || l.type === 'SIM B1' || l.type === 'SIM B2'; });
  const detailSimHtml = detailSIM.map(function(l) {
    var exp = new Date(l.expiry_date);
    var now = new Date();
    var daysLeft = Math.ceil((exp - now) / (86400000));
    var color = daysLeft <= 0 ? 'var(--red)' : daysLeft <= 30 ? 'var(--yellow)' : 'var(--body)';
    var numPart = l.number ? ' ' + l.number : '';
    return '<span style="font-size:11px;color:' + color + '">\u{1FAAA} ' + l.type + numPart + ' \xB7 ' + (daysLeft <= 0 ? 'Expired' : 'Exp ' + l.expiry_date) + '</span>';
  }).join(' &nbsp; ');

  showModal('vehicle-detail', \`
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px">
      <div><div style="font-size:20px;font-weight:600">\${v.name}</div>
      <div class="mono" style="font-size:12px;color:var(--body)">\${v.plate||'-'} \xB7 \${v.current_km.toLocaleString()} km</div>
      \${detailSimHtml ? '<div style="margin-top:4px">' + detailSimHtml + '</div>' : ''}
      </div>
      <div class="badge \${est.some(e=>e.status==='due')?'due':est.some(e=>e.status==='soon')?'warning':'ok'}">
        \${est.some(e=>e.status==='due')?'Terlambat':est.some(e=>e.status==='soon')?'Mendekati':'Aman'}</div>
    </div>
    <div style="display:flex;gap:8px;margin-bottom:16px">
      <button class="btn btn-primary" style="flex:1;font-size:13px;padding:10px" onclick="showAddRecordModal(\${id})">+ Catat Service</button>
      <button class="btn btn-secondary" style="flex:1;font-size:13px;padding:10px" onclick="showAddKmModal(\${id})">\u{1F4CA} Update KM</button>
    </div>
    <div style="display:flex;gap:8px;margin-bottom:16px">
      <button class="btn btn-secondary" style="flex:1;font-size:13px;padding:10px" onclick="showManageServiceTypes(\${id})">\u2699 Kelola Jenis Service</button>
    </div>
    <div class="section-label" style="padding-top:0">Estimasi Service</div>
    \${estList}
    <div class="section-label">Riwayat Terakhir</div>
    \${recordList}
    <div class="section-label">Log KM</div>
    \${kmList}
    <div style="display:flex;gap:8px;margin-top:20px">
      <button class="btn btn-secondary" style="flex:1;font-size:13px;padding:10px;color:var(--red)" onclick="deleteVehicle(\${id})">\u{1F5D1} Hapus</button>
      <button class="btn btn-primary" style="flex:1;font-size:13px;padding:10px" onclick="hideModal('vehicle-detail')">Tutup</button>
    </div>
  \`);
}

// ===== MODALS =====
function showModal(name, content) {
  let overlay = document.getElementById('modal-' + name);
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'modal-' + name;
    overlay.className = 'modal-overlay show';
    overlay.onclick = (e) => { if (e.target === overlay) overlay.classList.remove('show'); };
    document.body.appendChild(overlay);
  }
  overlay.innerHTML = \`<div class="modal-sheet" onclick="event.stopPropagation()"><div class="modal-handle"></div>\${content}</div>\`;
  overlay.classList.add('show');
}

function hideModal(name) {
  const el = document.getElementById('modal-' + name);
  if (el) el.classList.remove('show');
}

// ===== ADD VEHICLE =====
function showAddVehicleModal() {
  showModal('add-vehicle', \`
    <h3 style="font-size:18px;font-weight:600;margin-bottom:16px">Tambah Kendaraan</h3>
    <form id="add-vehicle-form">
      <div class="form-group"><label class="form-label">Nama</label><input type="text" class="form-input" id="av-name" placeholder="Honda Vario 125" required></div>
      <div class="form-group"><label class="form-label">Plat Nomor</label><input type="text" class="form-input" id="av-plate" placeholder="B 1234 ABC"></div>
      <div class="form-group"><label class="form-label">Tipe</label><select class="form-input form-select" id="av-type"><option value="motor">\u{1F3CD} Motor</option><option value="mobil">\u{1F697} Mobil</option></select></div>
      <div class="form-group"><label class="form-label">KM Saat Ini</label><input type="number" class="form-input" id="av-km" placeholder="0"></div>
      <div style="display:flex;gap:10px;margin-top:16px">
        <button type="button" class="btn btn-secondary" style="flex:1" onclick="hideModal('add-vehicle')">Batal</button>
        <button type="submit" class="btn btn-primary" style="flex:1">Simpan</button>
      </div>
    </form>
  \`);
  document.getElementById('add-vehicle-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/vehicles', { method:'POST', body: JSON.stringify({
        name: document.getElementById('av-name').value,
        plate: document.getElementById('av-plate').value,
        type: document.getElementById('av-type').value,
        current_km: parseInt(document.getElementById('av-km').value) || 0,
      })});
      hideModal('add-vehicle');
      await loadVehicles();
      renderHomePage();
      toast('Kendaraan ditambahkan! \u2705');
    } catch (err) { toast('Gagal: ' + err.message); }
  };
}

// ===== ADD SERVICE RECORD =====
async function showAddRecordModal(vehicleId) {
  const v = vehicles.find(v => v.id === vehicleId);
  const types = await api(\`/vehicles/\${vehicleId}/service-types\`);
  hideModal('vehicle-detail');

  showModal('add-record', \`
    <h3 style="font-size:18px;font-weight:600;margin-bottom:16px">Catat Service</h3>
    <form id="add-record-form">
      <div class="form-group"><label class="form-label">Jenis Service</label>
        <select class="form-input form-select" id="ar-service-type">\${types.service_types.map(t=>\`<option value="\${t.id}">\${t.name}</option>\`).join('')}</select></div>
      <div class="form-group"><label class="form-label">Tanggal</label><input type="date" class="form-input" id="ar-date" value="\${new Date().toISOString().split('T')[0]}" required></div>
      <div class="form-group"><label class="form-label">KM Saat Service</label><input type="number" class="form-input" id="ar-km" value="\${v?.current_km||''}" required></div>
      <div class="form-group"><label class="form-label">Biaya (Rp)</label><input type="number" class="form-input" id="ar-cost" placeholder="0" required></div>
      <div class="form-group"><label class="form-label">Lokasi</label><input type="text" class="form-input" id="ar-location" placeholder="Nama bengkel/toko"></div>
      <div class="form-group"><label class="form-label">Catatan</label><input type="text" class="form-input" id="ar-notes" placeholder="Opsional"></div>
      <div style="display:flex;gap:10px;margin-top:16px">
        <button type="button" class="btn btn-secondary" style="flex:1" onclick="hideModal('add-record')">Batal</button>
        <button type="submit" class="btn btn-primary" style="flex:1">Simpan</button>
      </div>
    </form>
  \`);
  document.getElementById('add-record-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(\`/vehicles/\${vehicleId}/service-records\`, { method:'POST', body: JSON.stringify({
        service_type_id: parseInt(document.getElementById('ar-service-type').value),
        date: document.getElementById('ar-date').value,
        km_at_service: parseInt(document.getElementById('ar-km').value),
        cost: parseInt(document.getElementById('ar-cost').value),
        location: document.getElementById('ar-location').value,
        notes: document.getElementById('ar-notes').value,
      })});
      hideModal('add-record');
      await loadVehicles();
      renderHomePage();
      toast('Service tercatat! \u2705');
    } catch (err) { toast('Gagal: ' + err.message); }
  };
}

// ===== ADD KM LOG =====
function showAddKmModal(vehicleId) {
  const v = vehicles.find(v => v.id === vehicleId);
  hideModal('vehicle-detail');

  showModal('add-km', \`
    <h3 style="font-size:18px;font-weight:600;margin-bottom:16px">\u{1F4CA} Update KM</h3>
    <form id="add-km-form">
      <div class="form-group"><label class="form-label">KM Odometer Saat Ini</label><input type="number" class="form-input" id="ak-km" value="\${v?.current_km||''}" required></div>
      <div class="form-group"><label class="form-label">Tanggal</label><input type="date" class="form-input" id="ak-date" value="\${new Date().toISOString().split('T')[0]}" required></div>
      <div style="display:flex;gap:10px;margin-top:16px">
        <button type="button" class="btn btn-secondary" style="flex:1" onclick="hideModal('add-km')">Batal</button>
        <button type="submit" class="btn btn-primary" style="flex:1">Simpan</button>
      </div>
    </form>
  \`);
  document.getElementById('add-km-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(\`/vehicles/\${vehicleId}/km-logs\`, { method:'POST', body: JSON.stringify({
        km: parseInt(document.getElementById('ak-km').value),
        date: document.getElementById('ak-date').value,
      })});
      hideModal('add-km');
      await loadVehicles();
      renderHomePage();
      toast('KM tercatat! \u2705');
    } catch (err) { toast('Gagal: ' + err.message); }
  };
}


// ===== MANAGE SERVICE TYPES =====
async function showManageServiceTypes(vehicleId) {
  const v = vehicles.find(v => v.id === vehicleId);
  const data = await api(\`/vehicles/\${vehicleId}/service-types\`);
  hideModal('vehicle-detail');

  const typeList = data.service_types.map(t =>
    \`<div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid var(--border)">
      <div style="flex:1">
        <div style="font-size:14px;font-weight:500">\${t.name}</div>
        <div style="font-size:12px;color:var(--body)">\${t.wear_type === 'km' ? t.interval_km ? t.interval_km.toLocaleString() + ' km' : '-' : t.wear_type === 'time' ? (t.interval_months || '-') + ' bulan' : (t.interval_km ? t.interval_km.toLocaleString() + ' km' : '') + (t.interval_months ? ' / ' + t.interval_months + ' bulan' : '')}\${t.estimated_cost ? ' \xB7 Rp ' + t.estimated_cost.toLocaleString() : ''}</div>
      </div>
      <div style="display:flex;gap:6px">
        <button class="btn btn-secondary" style="font-size:11px;padding:4px 8px" onclick="editServiceType(\${vehicleId},\${t.id},'\${t.name}',\${t.wear_type === 'km' || t.wear_type === 'both' ? (t.interval_km||'null') : 'null'},\${t.wear_type === 'time' || t.wear_type === 'both' ? (t.interval_months||'null') : 'null'},\${t.estimated_cost||'null'},'\${t.wear_type}')">Edit</button>
        <button class="btn btn-secondary" style="font-size:11px;padding:4px 8px;color:var(--red)" onclick="deleteServiceType(\${vehicleId},\${t.id})">Hapus</button>
      </div>
    </div>\`
  ).join('') || '<div style="font-size:14px;color:var(--body);padding:8px 0">Belum ada jenis service</div>';

  showModal('manage-types', \`
    <h3 style="font-size:18px;font-weight:600;margin-bottom:16px">\u2699 Kelola Jenis Service</h3>
    <div style="font-size:13px;color:var(--body);margin-bottom:12px">\${v ? v.name : ''}</div>
    \${typeList}
    <div style="margin-top:16px;padding-top:12px;border-top:2px solid var(--border)">
      <div style="font-size:14px;font-weight:600;margin-bottom:10px">+ Tambah Jenis Baru</div>
      <form id="add-type-form">
        <div class="form-group"><label class="form-label">Nama Jenis</label><input type="text" class="form-input" id="mt-name" placeholder="Ganti Racksteer" required></div>
        <div class="form-group"><label class="form-label">Tipe Penggunaan</label>
          <select class="form-input form-select" id="mt-wear">
            <option value="both">KM + Waktu</option>
            <option value="km">KM saja</option>
            <option value="time">Waktu saja</option>
          </select>
        </div>
        <div style="display:flex;gap:8px">
          <div class="form-group" style="flex:1"><label class="form-label">Interval KM</label><input type="number" class="form-input" id="mt-km" placeholder="0"></div>
          <div class="form-group" style="flex:1"><label class="form-label">Interval Bulan</label><input type="number" class="form-input" id="mt-months" placeholder="0"></div>
        </div>
        <div class="form-group"><label class="form-label">Estimasi Biaya (Rp)</label><input type="number" class="form-input" id="mt-cost" placeholder="0"></div>
        <div style="display:flex;gap:10px;margin-top:12px">
          <button type="button" class="btn btn-secondary" style="flex:1" onclick="hideModal('manage-types')">Tutup</button>
          <button type="submit" class="btn btn-primary" style="flex:1">Tambah</button>
        </div>
      </form>
    </div>
  \`);

  document.getElementById('add-type-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(\`/vehicles/\${vehicleId}/service-types\`, { method:'POST', body: JSON.stringify({
        name: document.getElementById('mt-name').value,
        wear_type: document.getElementById('mt-wear').value,
        interval_km: parseInt(document.getElementById('mt-km').value) || null,
        interval_months: parseInt(document.getElementById('mt-months').value) || null,
        estimated_cost: parseInt(document.getElementById('mt-cost').value) || null,
      })});
      toast('Jenis service ditambahkan! \u2705');
      await showManageServiceTypes(vehicleId);
    } catch (err) { toast('Gagal: ' + err.message); }
  };
}

async function editServiceType(vehicleId, id, name, interval_km, interval_months, estimated_cost, wear_type) {
  showModal('edit-type', \`
    <h3 style="font-size:18px;font-weight:600;margin-bottom:16px">Edit Jenis Service</h3>
    <form id="edit-type-form">
      <div class="form-group"><label class="form-label">Nama Jenis</label><input type="text" class="form-input" id="et-name" value="\${name}" required></div>
      <div class="form-group"><label class="form-label">Tipe Penggunaan</label>
        <select class="form-input form-select" id="et-wear">
          <option value="both" \${wear_type==='both'?'selected':''}>KM + Waktu</option>
          <option value="km" \${wear_type==='km'?'selected':''}>KM saja</option>
          <option value="time" \${wear_type==='time'?'selected':''}>Waktu saja</option>
        </select>
      </div>
      <div style="display:flex;gap:8px">
        <div class="form-group" style="flex:1"><label class="form-label">Interval KM</label><input type="number" class="form-input" id="et-km" value="\${interval_km||''}"></div>
        <div class="form-group" style="flex:1"><label class="form-label">Interval Bulan</label><input type="number" class="form-input" id="et-months" value="\${interval_months||''}"></div>
      </div>
      <div class="form-group"><label class="form-label">Estimasi Biaya (Rp)</label><input type="number" class="form-input" id="et-cost" value="\${estimated_cost||''}"></div>
      <div style="display:flex;gap:10px;margin-top:12px">
        <button type="button" class="btn btn-secondary" style="flex:1" onclick="hideModal('edit-type')">Batal</button>
        <button type="submit" class="btn btn-primary" style="flex:1">Simpan</button>
      </div>
    </form>
  \`);

  document.getElementById('edit-type-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api(\`/service-types/\${id}\`, { method:'PUT', body: JSON.stringify({
        name: document.getElementById('et-name').value,
        wear_type: document.getElementById('et-wear').value,
        interval_km: parseInt(document.getElementById('et-km').value) || null,
        interval_months: parseInt(document.getElementById('et-months').value) || null,
        estimated_cost: parseInt(document.getElementById('et-cost').value) || null,
      })});
      hideModal('edit-type');
      toast('Jenis service diupdate! \u2705');
      await showManageServiceTypes(vehicleId);
    } catch (err) { toast('Gagal: ' + err.message); }
  };
}

async function deleteServiceType(vehicleId, id) {
  if (!confirm('Hapus jenis service ini?')) return;
  try {
    await api(\`/service-types/\${id}\`, { method: 'DELETE' });
    toast('Jenis service dihapus! \u2705');
    await showManageServiceTypes(vehicleId);
  } catch (err) { toast('Gagal: ' + err.message); }
}
// ===== DELETE VEHICLE =====
async function deleteVehicle(id) {
  if (!confirm('Hapus kendaraan ini? Semua data service akan ikut terhapus.')) return;
  try {
    await api(\`/vehicles/\${id}\`, { method: 'DELETE' });
    hideModal('vehicle-detail');
    await loadVehicles();
    renderHomePage();
    toast('Kendaraan dihapus');
  } catch (err) { toast('Gagal: ' + err.message); }
}

// ===== HISTORY PAGE =====
async function renderHistoryPage() {
  render(\`
    <div class="header">
      <div class="header-left"><div class="logo-icon">\u{1F527}</div><div class="logo-text">Oto<span>moto</span></div></div>
    </div>
    <div class="content" style="padding-top:16px"><div style="text-align:center;padding:40px;color:var(--body)">Loading...</div></div>
  \`);
  try {
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    const data = await api(\`/expenses?from=\${sixMonthsAgo.toISOString().split('T')[0]}&to=\${new Date().toISOString().split('T')[0]}\`);
    const monthCards = Object.entries(data.summary.by_month).map(([m,t]) =>
      \`<div style="flex:1;min-width:120px;background:var(--white);border:2px solid #000;border-radius:6px;padding:10px;box-shadow:3px 3px 0 #000">
        <div style="font-size:11px;color:var(--body)">\${m}</div><div class="mono" style="font-size:14px;font-weight:600">Rp \${t.toLocaleString()}</div></div>\`
    ).join('');
    const recordList = data.records.map(r =>
      \`<div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border)">
        <div><div style="font-size:14px;font-weight:500">\${r.service_type_name||'Service'}</div>
        <div style="font-size:12px;color:var(--body)">\${r.vehicle_name} \xB7 \${r.date}\${r.location?' \xB7 '+r.location:''}</div></div>
        <div class="mono" style="font-size:14px;font-weight:500;color:var(--purple)">Rp \${r.cost.toLocaleString()}</div></div>\`
    ).join('') || '<div style="font-size:14px;color:var(--body);padding:16px 0;text-align:center">Belum ada pengeluaran</div>';

    render(\`
      <div class="header"><div class="header-left"><div class="logo-icon">\u{1F527}</div><div class="logo-text">Oto<span>moto</span></div></div></div>
      <div class="content" style="padding-top:16px">
        <h2 style="font-size:20px;font-weight:600;margin-bottom:16px">Riwayat & Pengeluaran</h2>
        <div style="background:var(--white);border:2px solid #000;border-radius:8px;padding:16px;margin-bottom:16px;box-shadow:4px 4px 0 #000">
          <div style="font-size:12px;color:var(--body);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px">Total 6 Bulan Terakhir</div>
          <div class="mono" style="font-size:28px;font-weight:700;color:var(--purple)">Rp \${data.summary.total.toLocaleString()}</div>
          <div style="font-size:13px;color:var(--body);margin-top:4px">\${data.summary.count} transaksi</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:16px">\${monthCards}</div>
        \${recordList}
      </div>
    \`);
  } catch (err) {
    render(\`<div class="header"><div class="header-left"><div class="logo-icon">\u{1F527}</div><div class="logo-text">Oto<span>moto</span></div></div></div>
      <div class="content" style="padding-top:16px"><div style="text-align:center;padding:40px;color:var(--red)">Gagal load data</div></div>\`);
  }
}

// ===== SETTINGS PAGE =====
// ===== USER THEME =====
const THEME_PRESETS = [
  {name:'Biru',color:'#2563eb'},{name:'Ungu',color:'#7c3aed'},
  {name:'Hijau',color:'#16a34a'},{name:'Merah',color:'#dc2626'},
  {name:'Oranye',color:'#ea580c'},{name:'Pink',color:'#db2777'},
  {name:'Teal',color:'#0d9488'},{name:'Indigo',color:'#4f46e5'}
];
async function setUserTheme(color){
  try{
    if(color){
      await api('/theme/user',{method:'POST',body:JSON.stringify({color})});
      currentUser.theme_color=color;
    }else{
      await api('/theme/user',{method:'POST',body:JSON.stringify({color:''})});
      delete currentUser.theme_color;
      // Reset to global
      const r=await fetch('/api/theme');const d=await r.json();
      color=d.global_color;
    }
    document.documentElement.style.setProperty('--purple',color);
    document.querySelector('meta[name="theme-color"]').content=color;
    renderSettingsPage();
    toast(color?'Warna diubah! \u2705':'Warna direset');
  }catch(err){toast('Gagal: '+err.message)}
}
function renderThemeColors(){
  var el=document.getElementById('theme-colors');if(!el)return;
  var current=(currentUser&&currentUser.theme_color)?currentUser.theme_color:'#2563eb';
  var html='';
  for(var i=0;i<THEME_PRESETS.length;i++){
    var p=THEME_PRESETS[i];
    var bd=(current===p.color)?'#000':'transparent';
    var sh=(current===p.color)?'3px 3px 0 #000':'none';
    html+='<button onclick="setUserTheme(&#39;'+p.color+'&#39;)" title="'+p.name+'" style="width:32px;height:32px;border-radius:6px;border:2px solid '+bd+';background:'+p.color+';cursor:pointer;box-shadow:'+sh+'"></button>';
  }
  el.innerHTML=html;
  setTimeout(renderThemeColors,100);
}
async function renderSettingsPage() {
  let licenses = [];
  try { const d = await api('/licenses'); licenses = d.licenses; } catch(e) {}

  const licList = licenses.length === 0
    ? '<div style="font-size:14px;color:var(--body)">Belum ada SIM terdaftar</div>'
    : licenses.map(l => {
        const daysLeft = Math.ceil((new Date(l.expiry_date) - new Date()) / (1000*60*60*24));
        const color = daysLeft <= 0 ? 'var(--red)' : daysLeft <= 30 ? 'var(--yellow)' : 'var(--green)';
        return \`<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-bottom:1px solid var(--border)">
          <div><div style="font-size:14px;font-weight:500">\${l.type}\${l.number?' \xB7 '+l.number:''}</div>
          <div style="font-size:12px;color:var(--body)">Exp: \${l.expiry_date}</div></div>
          <div style="display:flex;align-items:center;gap:6px">
            <div style="width:8px;height:8px;border-radius:50%;background:\${color}"></div>
            <button style="background:none;border:none;cursor:pointer;font-size:14px" onclick="deleteLicense(\${l.id})">\u{1F5D1}</button></div></div>\`;
      }).join('');

  render(\`
    <div class="header"><div class="header-left"><div class="logo-icon">\u{1F527}</div><div class="logo-text">Oto<span>moto</span></div></div></div>
    <div class="content" style="padding-top:16px">
      <h2 style="font-size:20px;font-weight:600;margin-bottom:16px">Settings</h2>
      <div style="background:var(--white);border:2px solid #000;border-radius:8px;padding:16px;margin-bottom:12px;box-shadow:4px 4px 0 #000">
        <div style="font-weight:600;margin-bottom:4px">Akun</div>
        <div style="font-size:14px;color:var(--body)">\${currentUser?.name||''}</div>
        <div style="font-size:14px;color:var(--body)">\${currentUser?.email||''}</div>
      </div>
      <div style="background:var(--white);border:2px solid #000;border-radius:8px;padding:16px;margin-bottom:12px;box-shadow:4px 4px 0 #000">
        <div style="font-weight:600;margin-bottom:8px">Telegram Notifikasi</div>
        <div style="font-size:14px;color:var(--body);margin-bottom:8px">\${currentUser?.telegram_chat_id ? '\u2705 Terhubung' : '\u26A0\uFE0F Belum terhubung'}</div>
        <button class="btn btn-primary" style="font-size:13px;padding:10px" onclick="showLinkTelegram()">Hubungkan Telegram</button>
      </div>
      <div style="background:var(--white);border:2px solid #000;border-radius:8px;padding:16px;margin-bottom:12px;box-shadow:4px 4px 0 #000">
        <div style="font-weight:600;margin-bottom:8px">\u{1F3A8} Warna Tema</div>
        <div id="theme-colors" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px"></div>
        <div style="display:flex;gap:6px;align-items:center">
          <input type="color" id="user-color-pick" value="\${currentUser?.theme_color||'#2563eb'}" style="width:36px;height:32px;border:2px solid #000;border-radius:4px;cursor:pointer">
          <button class="btn btn-secondary" style="font-size:12px;padding:6px 10px" onclick="setUserTheme(document.getElementById('user-color-pick').value)">Custom</button>
          <button class="btn btn-secondary" style="font-size:12px;padding:6px 10px" onclick="setUserTheme(null)">Reset</button>
        </div>
      </div>
      <div style="background:var(--white);border:2px solid #000;border-radius:8px;padding:16px;margin-bottom:12px;box-shadow:4px 4px 0 #000">
        <div style="font-weight:600;margin-bottom:8px">SIM</div>
        \${licList}
        <button class="btn btn-secondary" style="font-size:13px;padding:10px;margin-top:8px" onclick="showAddLicenseModal()">+ Tambah SIM</button>
      </div>
      <button class="btn btn-secondary" style="width:100%;margin-top:16px;color:var(--red)" onclick="logout()">Keluar</button>
      <div style="text-align:center;margin-top:24px;padding-top:16px;border-top:1px solid var(--border)">
        <div style="font-size:12px;color:var(--body)">Dirancang oleh <span style="font-weight:600;color:var(--heading)">Andika Setiawan</span></div>
        <div style="font-size:11px;color:var(--body);margin-top:2px">OTOMOTO v1.0</div>
      </div>
    </div>
  \`);
  renderThemeColors();
}

// ===== TELEGRAM LINK =====
function showLinkTelegram() {
  showModal('link-telegram', \`
    <h3 style="font-size:18px;font-weight:600;margin-bottom:8px">Hubungkan Telegram</h3>
    <ol style="font-size:14px;color:var(--label);padding-left:20px;margin-bottom:16px;line-height:1.8">
      <li>Buka <a href="https://t.me/myotomoto_bot" target="_blank" style="color:var(--purple);font-weight:600">@myotomoto_bot</a></li>
      <li>Ketik <code style="background:var(--bg);padding:2px 6px;border-radius:4px;font-family:'Source Code Pro',monospace">/start</code></li>
      <li>Ketik <code style="background:var(--bg);padding:2px 6px;border-radius:4px;font-family:'Source Code Pro',monospace">/link \${currentUser?.email||''}</code></li>
    </ol>
    <button class="btn btn-primary" style="width:100%" onclick="hideModal('link-telegram');renderSettingsPage()">Sudah Terhubung</button>
  \`);
}

// ===== ADD LICENSE =====
function showAddLicenseModal() {
  showModal('add-license', \`
    <h3 style="font-size:18px;font-weight:600;margin-bottom:16px">\u{1FAAA} Tambah SIM</h3>
    <form id="add-license-form">
      <div class="form-group"><label class="form-label">Tipe SIM</label>
        <select class="form-input form-select" id="al-type">
          <option value="SIM A">SIM A (Mobil)</option><option value="SIM B1">SIM B1</option>
          <option value="SIM B2">SIM B2</option><option value="SIM C">SIM C (Motor)</option>
          <option value="SIM D">SIM D</option></select></div>
      <div class="form-group"><label class="form-label">Nomor SIM (opsional)</label><input type="text" class="form-input" id="al-number"></div>
      <div class="form-group"><label class="form-label">Tanggal Terbit</label><input type="date" class="form-input" id="al-issued" required></div>
      <div class="form-group"><label class="form-label">Tanggal Expired</label><input type="date" class="form-input" id="al-expiry" required></div>
      <div style="display:flex;gap:10px;margin-top:16px">
        <button type="button" class="btn btn-secondary" style="flex:1" onclick="hideModal('add-license')">Batal</button>
        <button type="submit" class="btn btn-primary" style="flex:1">Simpan</button>
      </div>
    </form>
  \`);
  document.getElementById('add-license-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/licenses', { method:'POST', body: JSON.stringify({
        type: document.getElementById('al-type').value,
        number: document.getElementById('al-number').value,
        issued_date: document.getElementById('al-issued').value,
        expiry_date: document.getElementById('al-expiry').value,
      })});
      hideModal('add-license');
      renderSettingsPage();
      toast('SIM ditambahkan! \u2705');
    } catch (err) { toast('Gagal: ' + err.message); }
  };
}

async function deleteLicense(id) {
  if (!confirm('Hapus SIM ini?')) return;
  try {
    await api(\`/licenses/\${id}\`, { method: 'DELETE' });
    renderSettingsPage();
    toast('SIM dihapus');
  } catch (err) { toast('Gagal: ' + err.message); }
}

// ===== LOGOUT =====
function logout() {
  token = null;
  localStorage.removeItem('otomoto_token');
  const nav = document.getElementById('bottom-nav');
  if (nav) nav.style.display = 'none';
  showAuthScreen();
}

// ===== TOAST =====
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ===== INIT =====
// Load theme color from API
async function loadTheme(){try{const r=await fetch('/api/theme',{headers:token?{Authorization:'Bearer '+token}:{}});
const d=await r.json();if(d.active_color){document.documentElement.style.setProperty('--purple',d.active_color);
document.querySelector('meta[name="theme-color"]').content=d.active_color;}}catch(e){}}
loadTheme();
if (token) { showApp(); } else { showAuthScreen(); }
<\/script>
</body>
</html>`;
function router(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  };
  if (method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  const routes = {
    "POST /api/auth/register": handleRegister,
    "POST /api/auth/login": handleLogin,
    "POST /api/auth/link-telegram": handleLinkTelegram,
    "GET /api/auth/me": handleMe,
    "GET /api/vehicles": handleGetVehicles,
    "POST /api/vehicles": handleCreateVehicle,
    "PUT /api/vehicles/:id": handleUpdateVehicle,
    "DELETE /api/vehicles/:id": handleDeleteVehicle,
    "GET /api/vehicles/:id/service-types": handleGetServiceTypes,
    "POST /api/vehicles/:id/service-types": handleCreateServiceType,
    "PUT /api/service-types/:id": handleUpdateServiceType,
    "DELETE /api/service-types/:id": handleDeleteServiceType,
    "GET /api/vehicles/:id/service-records": handleGetServiceRecords,
    "POST /api/vehicles/:id/service-records": handleCreateServiceRecord,
    "PUT /api/service-records/:id": handleUpdateServiceRecord,
    "DELETE /api/service-records/:id": handleDeleteServiceRecord,
    "GET /api/vehicles/:id/km-logs": handleGetKmLogs,
    "POST /api/vehicles/:id/km-logs": handleCreateKmLog,
    "GET /api/vehicles/:id/estimates": handleGetEstimates,
    "GET /api/licenses": handleGetLicenses,
    "POST /api/licenses": handleCreateLicense,
    "PUT /api/licenses/:id": handleUpdateLicense,
    "DELETE /api/licenses/:id": handleDeleteLicense,
    "GET /api/expenses": handleGetExpenses,
    "POST /api/telegram/webhook": handleTelegramWebhook,
    "GET /api/theme": handleGetTheme,
    "POST /api/theme/user": handleSetUserTheme,
    "POST /api/theme/global": handleSetGlobalTheme,
    "GET /api/settings": handleGetAppSettings,
    "POST /api/settings": handleSetAppSettings,
    "GET /api/admin/users": handleAdminGetUsers,
    "GET /api/admin/users/:id": handleAdminGetUser,
    "PUT /api/admin/users/:id": handleAdminUpdateUser,
    "DELETE /api/admin/users/:id": handleAdminDeleteUser,
    "POST /api/admin/users/:id/reset-password": handleAdminResetPassword,
    "GET /api/admin/stats": handleAdminStats,
    "POST /api/admin/broadcast": handleAdminBroadcast
  };
  for (const [pattern, handler] of Object.entries(routes)) {
    const [routeMethod, routePath] = pattern.split(" ");
    if (method !== routeMethod) continue;
    const params = matchPath(routePath, path);
    if (params !== null) {
      return handler(request, { env, params, corsHeaders });
    }
  }
  if (url.pathname === "/admin") {
    return new Response(`<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>OTOMOTO Admin</title>
<link href="https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@300;400;500;600;700&family=Source+Code+Pro:wght@400;500;700&display=swap" rel="stylesheet">
<style>
:root{--white:#fff;--bg:#f6f9fc;--heading:#061b31;--body:#64748d;--label:#273951;--purple:#2563eb;--purple-light:#eff6ff;--green:#15be53;--yellow:#f5a623;--red:#ea2261;--border:#e5edf5}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'Source Sans 3',system-ui,sans-serif;background:var(--bg);color:var(--heading);-webkit-font-smoothing:antialiased}
.mono{font-family:'Source Code Pro',monospace}
a{color:var(--purple);text-decoration:none;font-weight:600}

.sidebar{position:fixed;left:0;top:0;bottom:0;width:220px;background:var(--white);border-right:2px solid #000;padding:20px 16px;z-index:50}
.sidebar .logo{display:flex;align-items:center;gap:8px;margin-bottom:24px}
.sidebar .logo-icon{width:30px;height:30px;background:var(--purple);border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:14px;border:2px solid #000;box-shadow:2px 2px 0 #000}
.sidebar .logo-text{font-size:16px;font-weight:600}.sidebar .logo-text span{color:var(--purple)}
.sidebar nav a{display:flex;align-items:center;gap:8px;padding:10px 12px;border-radius:6px;font-size:14px;font-weight:500;color:var(--body);margin-bottom:4px;transition:all 0.15s}
.sidebar nav a:hover,.sidebar nav a.active{background:var(--purple-light);color:var(--purple)}
.sidebar nav a svg{width:18px;height:18px;stroke:currentColor;fill:none;stroke-width:1.8}

.main{margin-left:220px;padding:24px}
.page-title{font-size:24px;font-weight:600;margin-bottom:20px}

.stats-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:24px}
.stat-card{background:var(--white);border:2px solid #000;border-radius:8px;padding:16px;box-shadow:4px 4px 0 #000}
.stat-label{font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:1px;color:var(--body);margin-bottom:4px}
.stat-value{font-family:'Source Code Pro',monospace;font-size:28px;font-weight:700}

.card{background:var(--white);border:2px solid #000;border-radius:8px;padding:16px;box-shadow:4px 4px 0 #000;margin-bottom:16px}
.card-title{font-size:16px;font-weight:600;margin-bottom:12px}

table{width:100%;border-collapse:collapse}
th{text-align:left;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:1px;color:var(--body);padding:8px 12px;border-bottom:2px solid var(--border)}
td{padding:10px 12px;border-bottom:1px solid var(--border);font-size:14px}
tr:hover{background:var(--bg)}

.badge{padding:3px 8px;border-radius:4px;font-size:11px;font-weight:700;border:2px solid #000;display:inline-block}
.badge-admin{background:var(--purple);color:#fff}
.badge-user{background:var(--bg);color:var(--body)}

.btn{padding:8px 16px;border-radius:6px;font-family:'Source Sans 3',sans-serif;font-weight:700;font-size:13px;cursor:pointer;border:2px solid #000;transition:all 0.15s;display:inline-flex;align-items:center;gap:6px}
.btn-sm{padding:6px 12px;font-size:12px}
.btn-primary{background:var(--purple);color:#fff;box-shadow:3px 3px 0 #000}
.btn-primary:active{transform:translate(3px,3px);box-shadow:0 0 0 #000}
.btn-secondary{background:var(--white);color:var(--heading);box-shadow:3px 3px 0 #000}
.btn-secondary:active{transform:translate(3px,3px);box-shadow:0 0 0 #000}
.btn-danger{background:var(--red);color:#fff;box-shadow:3px 3px 0 #000}
.btn-danger:active{transform:translate(3px,3px);box-shadow:0 0 0 #000}
.btn-success{background:var(--green);color:#fff;box-shadow:3px 3px 0 #000}

.form-group{margin-bottom:14px}
.form-label{font-size:13px;font-weight:600;color:var(--label);margin-bottom:6px;display:block}
.form-input{width:100%;padding:10px;border:2px solid #000;border-radius:6px;font-family:'Source Sans 3',sans-serif;font-size:14px;background:var(--white);box-shadow:3px 3px 0 #000}
.form-input:focus{outline:none;border-color:var(--purple);box-shadow:3px 3px 0 var(--purple)}
textarea.form-input{min-height:100px;resize:vertical}

.modal-overlay{display:none;position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(6,27,49,0.4);backdrop-filter:blur(4px);z-index:100;justify-content:center;align-items:center}
.modal-overlay.show{display:flex}
.modal-box{background:var(--white);border:2px solid #000;border-radius:12px;padding:24px;max-width:500px;width:90%;max-height:85vh;overflow-y:auto;box-shadow:6px 6px 0 #000}

.toast{position:fixed;top:20px;right:20px;background:var(--heading);color:#fff;padding:10px 20px;border-radius:6px;font-size:14px;z-index:200;border:2px solid #000;box-shadow:3px 3px 0 #000}

.empty{text-align:center;padding:40px;color:var(--body)}

.sidebar-expand{position:absolute;bottom:16px;left:50%;transform:translateX(-50%);width:28px;height:28px;border-radius:50%;background:var(--white);border:2px solid #000;cursor:pointer;font-size:14px;font-weight:700;color:var(--heading);display:none;align-items:center;justify-content:center;box-shadow:2px 2px 0 #000;transition:transform 0.2s;z-index:10}
@media(max-width:768px){
  .sidebar{width:56px;padding:12px 0;display:flex;flex-direction:column;align-items:center;transition:width 0.25s ease;overflow:hidden}
  .sidebar .logo{justify-content:center;margin-bottom:16px;min-width:34px}
  .sidebar .logo-text{display:none}
  .sidebar .logo-icon{width:34px;height:34px;font-size:16px}
  .sidebar nav{width:100%}
  .sidebar nav a{justify-content:center;padding:12px 0;font-size:0;gap:0;white-space:nowrap;overflow:hidden}
  .sidebar nav a svg{min-width:22px;width:22px;height:22px;flex-shrink:0}
  .sidebar-expand{display:flex}
  .sidebar.open{width:220px}
  .sidebar.open .logo-text{display:inline}
  .sidebar.open .logo{justify-content:flex-start}
  .sidebar.open nav a{justify-content:flex-start;padding:10px 12px;font-size:14px;gap:8px}
  .sidebar.open .sidebar-expand{transform:translateX(-50%) rotate(180deg)}
  .main{margin-left:56px;padding:20px;transition:margin-left 0.25s ease}
  .sidebar.open ~ .main{margin-left:220px}
  .stats-grid{grid-template-columns:1fr 1fr !important}
}
@media(max-width:480px){
  .stats-grid{grid-template-columns:1fr !important}
}
</style>
</head>
<body>
<div class="sidebar">
  <div class="logo"><div class="logo-icon">\u{1F527}</div><div class="logo-text">Oto<span>moto</span></div></div>
  <nav>
    <a href="#" data-page="dashboard" class="active"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg> Dashboard</a>
    <a href="#" data-page="users" data-tip="Users"><svg viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg> Users</a>
    <a href="#" data-page="broadcast" data-tip="Broadcast"><svg viewBox="0 0 24 24"><path d="M22 2L11 13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg> Broadcast</a>
    <a href="#" data-page="theme" data-tip="Theme"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 2a10 10 0 0110 10c0 5.52-4.48 10-10 10S2 17.52 2 12"/></svg> Theme</a>
    <a href="#" data-page="branding" data-tip="Brand"><svg viewBox="0 0 24 24"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg> Branding</a>
    <a href="/" data-tip="App"><svg viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg> Back to App</a>
  </nav>
  <button class="sidebar-expand" id="sidebar-toggle" onclick="document.querySelector('.sidebar').classList.toggle('open')">&gt;</button>
</div>

<div class="main" id="content">
  <div class="empty">Loading...</div>
</div>

<div class="modal-overlay" id="modal" onclick="if(event.target===this)this.classList.remove('show')">
  <div class="modal-box" id="modal-content"></div>
</div>

<script>
const API='/api';
let token=localStorage.getItem('otomoto_token');
let currentUser=null;

async function api(path,opts={}){
  const headers={'Content-Type':'application/json'};
  if(token)headers['Authorization']='Bearer '+token;
  const res=await fetch(API+path,{...opts,headers});
  const data=await res.json();
  if(!res.ok)throw new Error(data.error||'Request failed');
  return data;
}

function showModal(html){
  document.getElementById('modal-content').innerHTML=html;
  document.getElementById('modal').classList.add('show');
}
function hideModal(){document.getElementById('modal').classList.remove('show')}
function toast(msg){
  const el=document.createElement('div');el.className='toast';el.textContent=msg;
  document.body.appendChild(el);setTimeout(()=>el.remove(),3000);
}
function formatRp(n){return'Rp '+Number(n).toLocaleString('id')}

// Nav
document.querySelectorAll('.sidebar nav a[data-page]').forEach(a=>{
  a.addEventListener('click',e=>{
    e.preventDefault();
    document.querySelectorAll('.sidebar nav a').forEach(n=>n.classList.remove('active'));
    a.classList.add('active');
    const page=a.dataset.page;
    if(page==='dashboard')loadDashboard();
    else if(page==='users')loadUsers();
    else if(page==='broadcast')loadBroadcast();
    else if(page==='theme')loadThemePage();
    else if(page==='branding')loadBrandingPage();
  });
});

// Dashboard
async function loadDashboard(){
  const el=document.getElementById('content');
  el.innerHTML='<div class="empty">Loading...</div>';
  try{
    const {stats}=await api('/admin/stats');
    el.innerHTML=\`
      <div class="page-title">Dashboard</div>
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-label">Total Users</div><div class="stat-value">\${stats.total_users}</div></div>
        <div class="stat-card"><div class="stat-label">Active Users (30d)</div><div class="stat-value" style="color:var(--green)">\${stats.active_users}</div></div>
        <div class="stat-card"><div class="stat-label">Total Vehicles</div><div class="stat-value">\${stats.total_vehicles}</div></div>
        <div class="stat-card"><div class="stat-label">Motor / Mobil</div><div class="stat-value">\${stats.motor_count} / \${stats.mobil_count}</div></div>
        <div class="stat-card"><div class="stat-label">Service Records</div><div class="stat-value">\${stats.total_records}</div></div>
        <div class="stat-card"><div class="stat-label">Total Pengeluaran</div><div class="stat-value" style="color:var(--purple);font-size:20px">\${formatRp(stats.total_spent)}</div></div>
        <div class="stat-card"><div class="stat-label">Rata-rata/User</div><div class="stat-value" style="font-size:20px">\${formatRp(stats.avg_spent_per_user)}</div></div>
      </div>\`;
  }catch(err){el.innerHTML=\`<div class="empty">Error: \${err.message}</div>\`}
}

// Users
async function loadUsers(){
  const el=document.getElementById('content');
  el.innerHTML='<div class="empty">Loading...</div>';
  try{
    const {users}=await api('/admin/users');
    el.innerHTML=\`
      <div class="page-title">User Management</div>
      <div class="card">
        <table>
          <thead><tr><th>ID</th><th>Nama</th><th>Email</th><th>Kendaraan</th><th>Service</th><th>Pengeluaran</th><th>Role</th><th>Aksi</th></tr></thead>
          <tbody>\${users.map(u=>\`
            <tr>
              <td class="mono">\${u.id}</td>
              <td><strong>\${u.name}</strong></td>
              <td>\${u.email}</td>
              <td class="mono">\${u.vehicle_count}</td>
              <td class="mono">\${u.service_count}</td>
              <td class="mono">\${formatRp(u.total_spent)}</td>
              <td><span class="badge \${u.is_admin?'badge-admin':'badge-user'}">\${u.is_admin?'Admin':'User'}</span></td>
              <td>
                <button class="btn btn-sm btn-secondary" onclick="showUserDetail(\${u.id})">Detail</button>
                <button class="btn btn-sm btn-secondary" onclick="showEditUser(\${u.id},'\${u.name.replace(/'/g,"\\\\'")}','\${u.email}',\${u.is_admin})">Edit</button>
              </td>
            </tr>\`).join('')}
          </tbody>
        </table>
      </div>\`;
  }catch(err){el.innerHTML=\`<div class="empty">Error: \${err.message}</div>\`}
}

async function showUserDetail(id){
  try{
    const {user,vehicles}=await api(\`/admin/users/\${id}\`);
    const vList=vehicles.length?vehicles.map(v=>\`<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border)"><div><strong>\${v.name}</strong><br><span class="mono" style="font-size:12px;color:var(--body)">\${v.plate||'-'}</span></div><span class="mono">\${v.current_km.toLocaleString()} km</span></div>\`).join(''):'<div style="color:var(--body);padding:8px 0">Belum ada kendaraan</div>';

    showModal(\`
      <h3 style="font-size:18px;font-weight:600;margin-bottom:16px">\${user.name}</h3>
      <div style="font-size:14px;color:var(--body);margin-bottom:4px">\u{1F4E7} \${user.email}</div>
      <div style="font-size:14px;color:var(--body);margin-bottom:4px">\u{1FAAA} ID: \${user.id}</div>
      <div style="font-size:14px;color:var(--body);margin-bottom:4px">\u{1F4F1} Telegram: \${user.telegram_chat_id||'Belum terhubung'}</div>
      <div style="font-size:14px;color:var(--body);margin-bottom:4px">\u{1F4C5} Daftar: \${user.created_at}</div>
      <div style="font-size:14px;color:var(--body);margin-bottom:16px">\u{1F4B0} Total: \${formatRp(user.total_spent)}</div>
      <div style="font-weight:600;margin-bottom:8px">Kendaraan (\${vehicles.length})</div>
      \${vList}
      <div style="display:flex;gap:8px;margin-top:16px">
        <button class="btn btn-secondary" onclick="showResetPassword(\${id},'\${user.name}')">\u{1F511} Reset Password</button>
        \${id!==(currentUser?currentUser.id:0)?\`<button class="btn btn-danger" onclick="deleteUser(\${id},'\${user.name}')">\u{1F5D1} Hapus</button>\`:''}
        <button class="btn btn-primary" onclick="hideModal()">Tutup</button>
      </div>
    \`);
  }catch(err){toast('Error: '+err.message)}
}

function showEditUser(id,name,email,isAdmin){
  showModal(\`
    <h3 style="font-size:18px;font-weight:600;margin-bottom:16px">Edit User #\${id}</h3>
    <form id="edit-user-form">
      <div class="form-group"><label class="form-label">Nama</label><input type="text" class="form-input" id="eu-name" value="\${name}"></div>
      <div class="form-group"><label class="form-label">Email</label><input type="email" class="form-input" id="eu-email" value="\${email}"></div>
      <div class="form-group"><label class="form-label">Admin</label><select class="form-input" id="eu-admin"><option value="0" \${!isAdmin?'selected':''}>User</option><option value="1" \${isAdmin?'selected':''}>Admin</option></select></div>
      <div style="display:flex;gap:8px;margin-top:16px">
        <button type="button" class="btn btn-secondary" onclick="hideModal()">Batal</button>
        <button type="submit" class="btn btn-primary">Simpan</button>
      </div>
    </form>
  \`);
  document.getElementById('edit-user-form').onsubmit=async e=>{
    e.preventDefault();
    try{
      await api(\`/admin/users/\${id}\`,{method:'PUT',body:JSON.stringify({
        name:document.getElementById('eu-name').value,
        email:document.getElementById('eu-email').value,
        is_admin:parseInt(document.getElementById('eu-admin').value),
      })});
      hideModal();loadUsers();toast('User updated! \u2705');
    }catch(err){toast('Error: '+err.message)}
  };
}

function showResetPassword(id,name){
  showModal(\`
    <h3 style="font-size:18px;font-weight:600;margin-bottom:8px">Reset Password</h3>
    <p style="color:var(--body);margin-bottom:16px">Reset password untuk <strong>\${name}</strong></p>
    <form id="reset-pass-form">
      <div class="form-group"><label class="form-label">Password Baru</label><input type="text" class="form-input" id="rp-pass" placeholder="Min 6 karakter" required></div>
      <div style="display:flex;gap:8px;margin-top:16px">
        <button type="button" class="btn btn-secondary" onclick="hideModal()">Batal</button>
        <button type="submit" class="btn btn-danger">Reset</button>
      </div>
    </form>
  \`);
  document.getElementById('reset-pass-form').onsubmit=async e=>{
    e.preventDefault();
    try{
      await api(\`/admin/users/\${id}/reset-password\`,{method:'POST',body:JSON.stringify({password:document.getElementById('rp-pass').value})});
      hideModal();toast('Password berhasil direset! \u2705');
    }catch(err){toast('Error: '+err.message)}
  };
}

async function deleteUser(id,name){
  if(!confirm(\`Hapus user "\${name}"? Semua data (kendaraan, service, dll) akan ikut terhapus.\`))return;
  try{
    await api(\`/admin/users/\${id}\`,{method:'DELETE'});
    loadUsers();toast('User dihapus');
  }catch(err){toast('Error: '+err.message)}
}

// Broadcast
function loadBroadcast(){
  document.getElementById('content').innerHTML=\`
    <div class="page-title">Broadcast</div>
    <div class="card">
      <div class="card-title">Kirim Notifikasi</div>
      <form id="broadcast-form">
        <div class="form-group"><label class="form-label">Tipe</label><select class="form-input" id="bc-type"><option value="announcement">\u{1F4E2} Announcement</option><option value="maintenance">\u{1F527} Maintenance</option></select></div>
        <div class="form-group"><label class="form-label">Pesan</label><textarea class="form-input" id="bc-message" placeholder="Tulis pesan broadcast..." required></textarea></div>
        <button type="submit" class="btn btn-primary">Kirim Broadcast</button>
      </form>
    </div>\`;
  document.getElementById('broadcast-form').onsubmit=async e=>{
    e.preventDefault();
    try{
      const {sent,total}=await api('/admin/broadcast',{method:'POST',body:JSON.stringify({
        message:document.getElementById('bc-message').value,
        type:document.getElementById('bc-type').value,
      })});
      toast(\`Terkirim ke \${sent}/\${total} user \u2705\`);
      document.getElementById('bc-message').value='';
    }catch(err){toast('Error: '+err.message)}
  };
}

// Theme Settings
async function loadThemePage(){
  const el=document.getElementById('content');
  el.innerHTML='<div class="empty">Loading...</div>';
  try{
    const theme=await api('/theme');
    const presets=[
      {name:'Biru',color:'#2563eb'},
      {name:'Ungu',color:'#7c3aed'},
      {name:'Hijau',color:'#16a34a'},
      {name:'Merah',color:'#dc2626'},
      {name:'Oranye',color:'#ea580c'},
      {name:'Pink',color:'#db2777'},
      {name:'Teal',color:'#0d9488'},
      {name:'Indigo',color:'#4f46e5'}
    ];
    el.innerHTML=\`
      <div class="page-title">Theme Settings</div>
      <div class="card">
        <div class="card-title">Global Theme (untuk semua user)</div>
        <p style="color:var(--body);font-size:13px;margin-bottom:12px">Warna ini dipakai semua user yang belum set warna sendiri</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
          \${presets.map(p=>\`<button class="btn btn-sm" style="background:\${p.color};color:#fff;border-color:#000;\${theme.global_color===p.color?'box-shadow:0 0 0 3px #fff,0 0 0 5px '+p.color:''}" onclick="setGlobalTheme('\${p.color}')">\${p.name}</button>\`).join('')}
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          <label class="form-label" style="margin:0">Custom:</label>
          <input type="color" id="global-color" value="\${theme.global_color}" style="width:40px;height:36px;border:2px solid #000;border-radius:4px;cursor:pointer">
          <button class="btn btn-sm btn-primary" onclick="setGlobalTheme(document.getElementById('global-color').value)">Apply</button>
        </div>
        <div style="margin-top:12px;font-size:13px;color:var(--body)">Current: <span class="mono" style="color:var(--purple)">\${theme.global_color}</span></div>
      </div>
      <div class="card">
        <div class="card-title">Preview</div>
        <div style="display:flex;gap:8px;margin-top:8px">
          <div class="btn btn-primary">Button Primary</div>
          <div class="btn btn-secondary">Button Secondary</div>
        </div>
        <div style="margin-top:12px;padding:12px;border:2px solid var(--purple);border-radius:8px;background:var(--purple-light)">
          <span style="color:var(--purple);font-weight:600">Preview Card</span>
          <span style="color:var(--body);font-size:13px;margin-left:8px">ini contoh card</span>
        </div>
      </div>\`;
  }catch(err){el.innerHTML=\`<div class="empty">Error: \${err.message}</div>\`}
}
async function setGlobalTheme(color){
  try{
    await api('/theme/global',{method:'POST',body:JSON.stringify({color})});
    document.documentElement.style.setProperty('--purple',color);
    toast('Theme updated! \u2705');
    loadThemePage();
  }catch(err){toast('Error: '+err.message)}
}

async function loadBrandingPage(){
  var el=document.getElementById('content');
  el.innerHTML='<div class="empty">Loading...</div>';
  api('/settings').then(function(s){
    var logoHtml = s.app_logo
      ? '<img src="'+s.app_logo+'" style="height:32px;max-width:120px;object-fit:contain;border:2px solid #000;border-radius:4px;padding:2px">'
      : '<div style="width:32px;height:32px;background:var(--purple);border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:16px;border:2px solid #000">\u{1F527}</div>';
    var faviconHtml = s.app_favicon
      ? '<div style="margin-top:12px;font-size:12px;color:var(--body)">Favicon: <img src="'+s.app_favicon+'" style="height:16px;vertical-align:middle;border:1px solid #000;border-radius:2px"> '+s.app_favicon+'</div>'
      : '<div style="margin-top:12px;font-size:12px;color:var(--body)">Favicon: default \u{1F697}</div>';
    el.innerHTML = ''
      + '<div class="page-title">Branding</div>'
      + '<div class="card">'
      + '<div class="card-title">App Settings</div>'
      + '<div class="form-group">'
      + '<label class="form-label">App Title</label>'
      + '<input type="text" class="form-input" id="bs-title" value="'+(s.app_title||'OTOMOTO')+'" placeholder="OTOMOTO">'
      + '</div>'
      + '<div class="form-group">'
      + '<label class="form-label">Logo URL (header &amp; login)</label>'
      + '<input type="text" class="form-input" id="bs-logo" value="'+(s.app_logo||'')+'" placeholder="https://...png atau kosongkan untuk emoji default">'
      + '<div style="margin-top:6px;font-size:12px;color:var(--body)">Kosongkan untuk pakai emoji \u{1F527} default</div>'
      + '</div>'
      + '<div class="form-group">'
      + '<label class="form-label">Favicon URL</label>'
      + '<input type="text" class="form-input" id="bs-favicon" value="'+(s.app_favicon||'')+'" placeholder="https://...ico/png">'
      + '<div style="margin-top:6px;font-size:12px;color:var(--body)">Kosongkan untuk pakai default \u{1F697}</div>'
      + '</div>'
      + '<div style="display:flex;gap:8px;margin-top:16px">'
      + '<button class="btn btn-primary" onclick="saveBranding()">Simpan</button>'
      + '<button class="btn btn-secondary" onclick="loadBrandingPage()">Reset</button>'
      + '</div>'
      + '</div>'
      + '<div class="card">'
      + '<div class="card-title">Preview</div>'
      + '<div style="display:flex;align-items:center;gap:12px;margin-top:8px">'
      + logoHtml
      + '<div style="font-size:18px;font-weight:600">'+(s.app_title||'OTOMOTO')+'</div>'
      + '</div>'
      + faviconHtml
      + '</div>';
  }).catch(function(err){
    el.innerHTML='<div class="empty">Error: '+err.message+'</div>';
  });
}
async function saveBranding(){
  try{
    var title=document.getElementById('bs-title').value.trim();
    var logo=document.getElementById('bs-logo').value.trim();
    var favicon=document.getElementById('bs-favicon').value.trim();
    await api('/settings',{method:'POST',body:JSON.stringify({app_title:title,app_logo:logo,app_favicon:favicon})});
    toast('Branding updated! \u2705');
    loadBrandingPage();
  }catch(err){toast('Error: '+err.message)}
}

// Init
async function init(){
  // Load theme
  try{const r=await fetch('/api/theme',{headers:token?{Authorization:'Bearer '+token}:{}});
  const d=await r.json();if(d.active_color){document.documentElement.style.setProperty('--purple',d.active_color);}}catch(e){}
  if(!token){showAdminLogin();return}
  try{
    const me=await api('/auth/me');
    currentUser=me.user;
    if(!currentUser.is_admin){document.getElementById('content').innerHTML='<div class="empty">\u{1F6AB} Akses ditolak. Kamu bukan admin.</div>';return}
    loadDashboard();
  }catch(err){showAdminLogin()}
}
function showAdminLogin(){
  document.getElementById('content').innerHTML=\`
    <div style="max-width:360px;margin:60px auto">
      <div style="text-align:center;margin-bottom:24px">
        <div class="logo-icon" style="margin:0 auto 12px;width:48px;height:48px;font-size:22px">\u{1F527}</div>
        <h2 style="font-size:20px;font-weight:600">Admin Login</h2>
        <p style="color:var(--body);font-size:14px;margin-top:4px">OTOMOTO Admin Panel</p>
      </div>
      <div class="card">
        <form id="admin-login-form">
          <div class="form-group"><label class="form-label">Email</label><input type="email" class="form-input" id="al-email" placeholder="email@contoh.com" required></div>
          <div class="form-group"><label class="form-label">Password</label><input type="password" class="form-input" id="al-pass" placeholder="\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" required></div>
          <div id="al-error" style="color:var(--red);font-size:13px;margin-bottom:12px;display:none"></div>
          <button type="submit" class="btn btn-primary" style="width:100%">Masuk</button>
          <div style="text-align:center;margin-top:12px"><a href="/" style="font-size:13px;color:var(--body)">\u2190 Kembali ke aplikasi</a></div>
        </form>
      </div>
    </div>\`;
  document.getElementById('admin-login-form').onsubmit=async e=>{
    e.preventDefault();
    const errEl=document.getElementById('al-error');errEl.style.display='none';
    try{
      const data=await api('/auth/login',{method:'POST',body:JSON.stringify({
        email:document.getElementById('al-email').value,
        password:document.getElementById('al-pass').value
      })});
      token=data.token;localStorage.setItem('otomoto_token',token);
      const me=await api('/auth/me');currentUser=me.user;
      if(!currentUser.is_admin){errEl.textContent='Akun ini bukan admin';errEl.style.display='block';return}
      document.getElementById('content').innerHTML='<div class="empty">Loading...</div>';loadDashboard();
    }catch(err){errEl.textContent=err.message;errEl.style.display='block'}
  };
}
init();
<\/script>
</body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8" } });
  }
  return new Response(HTML_CONTENT, {
    headers: { "Content-Type": "text/html; charset=utf-8" }
  });
}
__name(router, "router");
function matchPath(pattern, path) {
  const patternParts = pattern.split("/");
  const pathParts = path.split("/");
  if (patternParts.length !== pathParts.length) return null;
  const params = {};
  for (let i = 0; i < patternParts.length; i++) {
    if (patternParts[i].startsWith(":")) {
      params[patternParts[i].slice(1)] = pathParts[i];
    } else if (patternParts[i] !== pathParts[i]) {
      return null;
    }
  }
  return params;
}
__name(matchPath, "matchPath");
async function authenticate(request, env) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  return await verifyToken(authHeader.slice(7), env.JWT_SECRET);
}
__name(authenticate, "authenticate");
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers }
  });
}
__name(json, "json");
function error(message, status = 400) {
  return json({ error: message }, status);
}
__name(error, "error");
async function handleRegister(request, ctx) {
  const { email, password, name } = await request.json();
  if (!email || !password || !name) return error("Email, password, and name are required");
  const existing = await ctx.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (existing) return error("Email already registered", 409);
  const passwordHash = await hashPassword(password);
  const result = await ctx.env.DB.prepare("INSERT INTO users (email, password_hash, name) VALUES (?, ?, ?)").bind(email, passwordHash, name).run();
  const token = await generateToken({ id: result.meta.last_row_id, email }, ctx.env.JWT_SECRET);
  return json({ user: { id: result.meta.last_row_id, email, name }, token }, 201);
}
__name(handleRegister, "handleRegister");
async function handleLogin(request, ctx) {
  const { email, password } = await request.json();
  const user = await ctx.env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
  if (!user) return error("Invalid credentials", 401);
  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) return error("Invalid credentials", 401);
  const token = await generateToken({ id: user.id, email: user.email }, ctx.env.JWT_SECRET);
  return json({ user: { id: user.id, email: user.email, name: user.name }, token });
}
__name(handleLogin, "handleLogin");
async function handleMe(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const userData = await ctx.env.DB.prepare("SELECT id, email, name, is_admin, telegram_chat_id, created_at FROM users WHERE id = ?").bind(user.id).first();
  return json({ user: userData });
}
__name(handleMe, "handleMe");
async function handleLinkTelegram(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { chat_id } = await request.json();
  await ctx.env.DB.prepare("UPDATE users SET telegram_chat_id = ? WHERE id = ?").bind(chat_id, user.id).run();
  return json({ success: true });
}
__name(handleLinkTelegram, "handleLinkTelegram");
async function handleGetVehicles(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const vehicles = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE user_id = ? ORDER BY created_at DESC").bind(user.id).all();
  return json({ vehicles: vehicles.results });
}
__name(handleGetVehicles, "handleGetVehicles");
async function handleCreateVehicle(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { name, plate, type, current_km, notes } = await request.json();
  if (!name || !type) return error("Name and type are required");
  const result = await ctx.env.DB.prepare("INSERT INTO vehicles (user_id, name, plate, type, current_km, notes) VALUES (?, ?, ?, ?, ?, ?)").bind(user.id, name, plate || null, type, current_km || 0, notes || null).run();
  const templates = type === "motor" ? MOTOR_TEMPLATES : CAR_TEMPLATES;
  for (const tpl of templates) {
    await ctx.env.DB.prepare("INSERT INTO service_types (vehicle_id, name, wear_type, interval_km, interval_months, estimated_cost) VALUES (?, ?, ?, ?, ?, ?)").bind(result.meta.last_row_id, tpl.name, tpl.wear_type, tpl.interval_km, tpl.interval_months, tpl.estimated_cost).run();
  }
  const vehicle = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ?").bind(result.meta.last_row_id).first();
  return json({ vehicle }, 201);
}
__name(handleCreateVehicle, "handleCreateVehicle");
async function handleUpdateVehicle(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id } = ctx.params;
  const { name, plate, type, current_km, daily_avg_km, notes } = await request.json();
  const vehicle = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ? AND user_id = ?").bind(id, user.id).first();
  if (!vehicle) return error("Vehicle not found", 404);
  await ctx.env.DB.prepare("UPDATE vehicles SET name = ?, plate = ?, type = ?, current_km = ?, daily_avg_km = ?, notes = ?, updated_at = datetime('now') WHERE id = ?").bind(name ?? vehicle.name, plate ?? vehicle.plate, type ?? vehicle.type, current_km ?? vehicle.current_km, daily_avg_km ?? vehicle.daily_avg_km, notes ?? vehicle.notes, id).run();
  const updated = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ?").bind(id).first();
  return json({ vehicle: updated });
}
__name(handleUpdateVehicle, "handleUpdateVehicle");
async function handleDeleteVehicle(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id } = ctx.params;
  const vehicle = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ? AND user_id = ?").bind(id, user.id).first();
  if (!vehicle) return error("Vehicle not found", 404);
  await ctx.env.DB.prepare("DELETE FROM vehicles WHERE id = ?").bind(id).run();
  return json({ success: true });
}
__name(handleDeleteVehicle, "handleDeleteVehicle");
async function handleGetServiceTypes(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id: vehicleId } = ctx.params;
  const vehicle = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ? AND user_id = ?").bind(vehicleId, user.id).first();
  if (!vehicle) return error("Vehicle not found", 404);
  const types = await ctx.env.DB.prepare("SELECT * FROM service_types WHERE vehicle_id = ? ORDER BY created_at").bind(vehicleId).all();
  return json({ service_types: types.results });
}
__name(handleGetServiceTypes, "handleGetServiceTypes");
async function handleCreateServiceType(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id: vehicleId } = ctx.params;
  const { name, wear_type, interval_km, interval_months, estimated_cost } = await request.json();
  const vehicle = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ? AND user_id = ?").bind(vehicleId, user.id).first();
  if (!vehicle) return error("Vehicle not found", 404);
  const result = await ctx.env.DB.prepare("INSERT INTO service_types (vehicle_id, name, wear_type, interval_km, interval_months, estimated_cost, is_custom) VALUES (?, ?, ?, ?, ?, ?, 1)").bind(vehicleId, name, wear_type, interval_km || null, interval_months || null, estimated_cost || null).run();
  const serviceType = await ctx.env.DB.prepare("SELECT * FROM service_types WHERE id = ?").bind(result.meta.last_row_id).first();
  return json({ service_type: serviceType }, 201);
}
__name(handleCreateServiceType, "handleCreateServiceType");
async function handleUpdateServiceType(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id } = ctx.params;
  const { name, wear_type, interval_km, interval_months, estimated_cost } = await request.json();
  const st = await ctx.env.DB.prepare("SELECT st.*, v.user_id FROM service_types st JOIN vehicles v ON st.vehicle_id = v.id WHERE st.id = ?").bind(id).first();
  if (!st || st.user_id !== user.id) return error("Not found", 404);
  await ctx.env.DB.prepare("UPDATE service_types SET name = ?, wear_type = ?, interval_km = ?, interval_months = ?, estimated_cost = ? WHERE id = ?").bind(name ?? st.name, wear_type ?? st.wear_type, interval_km ?? st.interval_km, interval_months ?? st.interval_months, estimated_cost ?? st.estimated_cost, id).run();
  const updated = await ctx.env.DB.prepare("SELECT * FROM service_types WHERE id = ?").bind(id).first();
  return json({ service_type: updated });
}
__name(handleUpdateServiceType, "handleUpdateServiceType");
async function handleDeleteServiceType(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id } = ctx.params;
  const st = await ctx.env.DB.prepare("SELECT st.*, v.user_id FROM service_types st JOIN vehicles v ON st.vehicle_id = v.id WHERE st.id = ?").bind(id).first();
  if (!st || st.user_id !== user.id) return error("Not found", 404);
  await ctx.env.DB.prepare("DELETE FROM service_types WHERE id = ?").bind(id).run();
  return json({ success: true });
}
__name(handleDeleteServiceType, "handleDeleteServiceType");
async function handleGetServiceRecords(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id: vehicleId } = ctx.params;
  const vehicle = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ? AND user_id = ?").bind(vehicleId, user.id).first();
  if (!vehicle) return error("Vehicle not found", 404);
  const records = await ctx.env.DB.prepare("SELECT sr.*, st.name as service_type_name FROM service_records sr LEFT JOIN service_types st ON sr.service_type_id = st.id WHERE sr.vehicle_id = ? ORDER BY sr.date DESC").bind(vehicleId).all();
  return json({ service_records: records.results });
}
__name(handleGetServiceRecords, "handleGetServiceRecords");
async function handleCreateServiceRecord(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id: vehicleId } = ctx.params;
  const { service_type_id, date, km_at_service, cost, location, notes } = await request.json();
  const vehicle = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ? AND user_id = ?").bind(vehicleId, user.id).first();
  if (!vehicle) return error("Vehicle not found", 404);
  const result = await ctx.env.DB.prepare("INSERT INTO service_records (vehicle_id, service_type_id, date, km_at_service, cost, location, notes) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(vehicleId, service_type_id || null, date, km_at_service, cost, location || null, notes || null).run();
  if (km_at_service > vehicle.current_km) {
    await ctx.env.DB.prepare("UPDATE vehicles SET current_km = ?, updated_at = datetime('now') WHERE id = ?").bind(km_at_service, vehicleId).run();
  }
  await ctx.env.DB.prepare("INSERT INTO km_logs (vehicle_id, km, date) VALUES (?, ?, ?)").bind(vehicleId, km_at_service, date).run();
  const record = await ctx.env.DB.prepare("SELECT * FROM service_records WHERE id = ?").bind(result.meta.last_row_id).first();
  return json({ service_record: record }, 201);
}
__name(handleCreateServiceRecord, "handleCreateServiceRecord");
async function handleUpdateServiceRecord(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id } = ctx.params;
  const { service_type_id, date, km_at_service, cost, location, notes } = await request.json();
  const record = await ctx.env.DB.prepare("SELECT sr.*, v.user_id FROM service_records sr JOIN vehicles v ON sr.vehicle_id = v.id WHERE sr.id = ?").bind(id).first();
  if (!record || record.user_id !== user.id) return error("Not found", 404);
  await ctx.env.DB.prepare("UPDATE service_records SET service_type_id = ?, date = ?, km_at_service = ?, cost = ?, location = ?, notes = ? WHERE id = ?").bind(service_type_id ?? record.service_type_id, date ?? record.date, km_at_service ?? record.km_at_service, cost ?? record.cost, location ?? record.location, notes ?? record.notes, id).run();
  const updated = await ctx.env.DB.prepare("SELECT * FROM service_records WHERE id = ?").bind(id).first();
  return json({ service_record: updated });
}
__name(handleUpdateServiceRecord, "handleUpdateServiceRecord");
async function handleDeleteServiceRecord(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id } = ctx.params;
  const record = await ctx.env.DB.prepare("SELECT sr.*, v.user_id FROM service_records sr JOIN vehicles v ON sr.vehicle_id = v.id WHERE sr.id = ?").bind(id).first();
  if (!record || record.user_id !== user.id) return error("Not found", 404);
  await ctx.env.DB.prepare("DELETE FROM service_records WHERE id = ?").bind(id).run();
  return json({ success: true });
}
__name(handleDeleteServiceRecord, "handleDeleteServiceRecord");
async function handleGetKmLogs(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id: vehicleId } = ctx.params;
  const vehicle = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ? AND user_id = ?").bind(vehicleId, user.id).first();
  if (!vehicle) return error("Vehicle not found", 404);
  const logs = await ctx.env.DB.prepare("SELECT * FROM km_logs WHERE vehicle_id = ? ORDER BY date DESC LIMIT 50").bind(vehicleId).all();
  return json({ km_logs: logs.results });
}
__name(handleGetKmLogs, "handleGetKmLogs");
async function handleCreateKmLog(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id: vehicleId } = ctx.params;
  const { km, date } = await request.json();
  const vehicle = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ? AND user_id = ?").bind(vehicleId, user.id).first();
  if (!vehicle) return error("Vehicle not found", 404);
  await ctx.env.DB.prepare("INSERT INTO km_logs (vehicle_id, km, date) VALUES (?, ?, ?)").bind(vehicleId, km, date).run();
  if (km > vehicle.current_km) {
    await ctx.env.DB.prepare("UPDATE vehicles SET current_km = ?, updated_at = datetime('now') WHERE id = ?").bind(km, vehicleId).run();
  }
  const recentLogs = await ctx.env.DB.prepare("SELECT km, date FROM km_logs WHERE vehicle_id = ? ORDER BY date DESC LIMIT 10").bind(vehicleId).all();
  if (recentLogs.results.length >= 2) {
    const logs = recentLogs.results;
    let totalKm = 0, totalDays = 0;
    for (let i = 0; i < logs.length - 1; i++) {
      const kmDelta = logs[i].km - logs[i + 1].km;
      const dateDelta = (new Date(logs[i].date) - new Date(logs[i + 1].date)) / (1e3 * 60 * 60 * 24);
      if (kmDelta > 0 && dateDelta > 0) {
        totalKm += kmDelta;
        totalDays += dateDelta;
      }
    }
    if (totalDays > 0) {
      await ctx.env.DB.prepare("UPDATE vehicles SET daily_avg_km = ? WHERE id = ?").bind(Math.round(totalKm / totalDays), vehicleId).run();
    }
  }
  return json({ success: true }, 201);
}
__name(handleCreateKmLog, "handleCreateKmLog");
async function handleGetEstimates(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id: vehicleId } = ctx.params;
  const vehicle = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE id = ? AND user_id = ?").bind(vehicleId, user.id).first();
  if (!vehicle) return error("Vehicle not found", 404);
  const serviceTypes = await ctx.env.DB.prepare("SELECT * FROM service_types WHERE vehicle_id = ?").bind(vehicleId).all();
  const estimates = [];
  for (const st of serviceTypes.results) {
    const lastRecord = await ctx.env.DB.prepare("SELECT * FROM service_records WHERE vehicle_id = ? AND service_type_id = ? ORDER BY date DESC LIMIT 1").bind(vehicleId, st.id).first();
    let kmEstimate = null, timeEstimate = null, status = "ok";
    if (lastRecord) {
      if (st.interval_km && vehicle.daily_avg_km > 0) {
        const targetKm = lastRecord.km_at_service + st.interval_km;
        const remainingKm = targetKm - vehicle.current_km;
        const daysLeft = Math.ceil(remainingKm / vehicle.daily_avg_km);
        const targetDate = /* @__PURE__ */ new Date();
        targetDate.setDate(targetDate.getDate() + daysLeft);
        kmEstimate = { remaining_km: remainingKm, days_left: daysLeft, target_date: targetDate.toISOString().split("T")[0], target_km: targetKm };
        if (remainingKm <= 0) status = "due";
        else if (daysLeft <= 7) status = "soon";
      }
      if (st.interval_months) {
        const lastDate = new Date(lastRecord.date);
        const targetDate = new Date(lastDate);
        targetDate.setMonth(targetDate.getMonth() + st.interval_months);
        const daysLeft = Math.ceil((targetDate - /* @__PURE__ */ new Date()) / (1e3 * 60 * 60 * 24));
        timeEstimate = { days_left: daysLeft, target_date: targetDate.toISOString().split("T")[0] };
        if (daysLeft <= 0 && status !== "due") status = "due";
        else if (daysLeft <= 30 && status === "ok") status = "soon";
      }
    }
    estimates.push({ service_type: st, last_record: lastRecord, km_estimate: kmEstimate, time_estimate: timeEstimate, status });
  }
  return json({ estimates });
}
__name(handleGetEstimates, "handleGetEstimates");
async function handleGetLicenses(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const licenses = await ctx.env.DB.prepare("SELECT * FROM licenses WHERE user_id = ? ORDER BY expiry_date").bind(user.id).all();
  return json({ licenses: licenses.results });
}
__name(handleGetLicenses, "handleGetLicenses");
async function handleCreateLicense(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { type, number, issued_date, expiry_date, notes } = await request.json();
  const result = await ctx.env.DB.prepare("INSERT INTO licenses (user_id, type, number, issued_date, expiry_date, notes) VALUES (?, ?, ?, ?, ?, ?)").bind(user.id, type, number || null, issued_date, expiry_date, notes || null).run();
  const license = await ctx.env.DB.prepare("SELECT * FROM licenses WHERE id = ?").bind(result.meta.last_row_id).first();
  return json({ license }, 201);
}
__name(handleCreateLicense, "handleCreateLicense");
async function handleUpdateLicense(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id } = ctx.params;
  const { type, number, issued_date, expiry_date, notes } = await request.json();
  const license = await ctx.env.DB.prepare("SELECT * FROM licenses WHERE id = ? AND user_id = ?").bind(id, user.id).first();
  if (!license) return error("Not found", 404);
  await ctx.env.DB.prepare("UPDATE licenses SET type = ?, number = ?, issued_date = ?, expiry_date = ?, notes = ?, updated_at = datetime('now') WHERE id = ?").bind(type ?? license.type, number ?? license.number, issued_date ?? license.issued_date, expiry_date ?? license.expiry_date, notes ?? license.notes, id).run();
  const updated = await ctx.env.DB.prepare("SELECT * FROM licenses WHERE id = ?").bind(id).first();
  return json({ license: updated });
}
__name(handleUpdateLicense, "handleUpdateLicense");
async function handleDeleteLicense(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { id } = ctx.params;
  const license = await ctx.env.DB.prepare("SELECT * FROM licenses WHERE id = ? AND user_id = ?").bind(id, user.id).first();
  if (!license) return error("Not found", 404);
  await ctx.env.DB.prepare("DELETE FROM licenses WHERE id = ?").bind(id).run();
  return json({ success: true });
}
__name(handleDeleteLicense, "handleDeleteLicense");
async function handleGetExpenses(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const vehicleId = url.searchParams.get("vehicle_id");
  let query = "SELECT sr.*, st.name as service_type_name, v.name as vehicle_name FROM service_records sr JOIN vehicles v ON sr.vehicle_id = v.id LEFT JOIN service_types st ON sr.service_type_id = st.id WHERE v.user_id = ?";
  const params = [user.id];
  if (from) {
    query += " AND sr.date >= ?";
    params.push(from);
  }
  if (to) {
    query += " AND sr.date <= ?";
    params.push(to);
  }
  if (vehicleId) {
    query += " AND sr.vehicle_id = ?";
    params.push(vehicleId);
  }
  query += " ORDER BY sr.date DESC";
  const records = await ctx.env.DB.prepare(query).bind(...params).all();
  const total = records.results.reduce((sum, r) => sum + r.cost, 0);
  const byMonth = {};
  for (const r of records.results) {
    const month = r.date.substring(0, 7);
    byMonth[month] = (byMonth[month] || 0) + r.cost;
  }
  return json({ records: records.results, summary: { total, by_month: byMonth, count: records.results.length } });
}
__name(handleGetExpenses, "handleGetExpenses");
async function requireAdmin(request, env) {
  const user = await authenticate(request, env);
  if (!user) return null;
  const userData = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
  if (!userData || !userData.is_admin) return null;
  return userData;
}
__name(requireAdmin, "requireAdmin");
async function handleAdminGetUsers(request, ctx) {
  const admin = await requireAdmin(request, ctx.env);
  if (!admin) return error("Forbidden", 403);
  const users = await ctx.env.DB.prepare(`
    SELECT u.*,
      (SELECT COUNT(*) FROM vehicles WHERE user_id = u.id) as vehicle_count,
      (SELECT COUNT(*) FROM service_records sr JOIN vehicles v ON sr.vehicle_id = v.id WHERE v.user_id = u.id) as service_count,
      (SELECT COALESCE(SUM(sr.cost), 0) FROM service_records sr JOIN vehicles v ON sr.vehicle_id = v.id WHERE v.user_id = u.id) as total_spent
    FROM users u ORDER BY u.created_at DESC
  `).all();
  return json({ users: users.results });
}
__name(handleAdminGetUsers, "handleAdminGetUsers");
async function handleAdminGetUser(request, ctx) {
  const admin = await requireAdmin(request, ctx.env);
  if (!admin) return error("Forbidden", 403);
  const { id } = ctx.params;
  const user = await ctx.env.DB.prepare(`
    SELECT u.*,
      (SELECT COUNT(*) FROM vehicles WHERE user_id = u.id) as vehicle_count,
      (SELECT COUNT(*) FROM service_records sr JOIN vehicles v ON sr.vehicle_id = v.id WHERE v.user_id = u.id) as service_count,
      (SELECT COALESCE(SUM(sr.cost), 0) FROM service_records sr JOIN vehicles v ON sr.vehicle_id = v.id WHERE v.user_id = u.id) as total_spent
    FROM users u WHERE u.id = ?
  `).bind(id).first();
  if (!user) return error("User not found", 404);
  const vehicles = await ctx.env.DB.prepare("SELECT * FROM vehicles WHERE user_id = ?").bind(id).all();
  return json({ user, vehicles: vehicles.results });
}
__name(handleAdminGetUser, "handleAdminGetUser");
async function handleAdminUpdateUser(request, ctx) {
  const admin = await requireAdmin(request, ctx.env);
  if (!admin) return error("Forbidden", 403);
  const { id } = ctx.params;
  const { name, email, is_admin } = await request.json();
  const user = await ctx.env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
  if (!user) return error("User not found", 404);
  await ctx.env.DB.prepare(
    "UPDATE users SET name = ?, email = ?, is_admin = ?, updated_at = datetime('now') WHERE id = ?"
  ).bind(
    name ?? user.name,
    email ?? user.email,
    is_admin !== void 0 ? is_admin : user.is_admin,
    id
  ).run();
  const updated = await ctx.env.DB.prepare("SELECT id, email, name, is_admin, telegram_chat_id, created_at FROM users WHERE id = ?").bind(id).first();
  return json({ user: updated });
}
__name(handleAdminUpdateUser, "handleAdminUpdateUser");
async function handleAdminDeleteUser(request, ctx) {
  const admin = await requireAdmin(request, ctx.env);
  if (!admin) return error("Forbidden", 403);
  const { id } = ctx.params;
  if (parseInt(id) === admin.id) return error("Cannot delete yourself", 400);
  const user = await ctx.env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
  if (!user) return error("User not found", 404);
  const vehicles = await ctx.env.DB.prepare("SELECT id FROM vehicles WHERE user_id = ?").bind(id).all();
  for (const v of vehicles.results) {
    await ctx.env.DB.prepare("DELETE FROM service_records WHERE vehicle_id = ?").bind(v.id).run();
    await ctx.env.DB.prepare("DELETE FROM km_logs WHERE vehicle_id = ?").bind(v.id).run();
    await ctx.env.DB.prepare("DELETE FROM service_types WHERE vehicle_id = ?").bind(v.id).run();
  }
  await ctx.env.DB.prepare("DELETE FROM vehicles WHERE user_id = ?").bind(id).run();
  await ctx.env.DB.prepare("DELETE FROM licenses WHERE user_id = ?").bind(id).run();
  await ctx.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id).run();
  return json({ success: true });
}
__name(handleAdminDeleteUser, "handleAdminDeleteUser");
async function handleAdminResetPassword(request, ctx) {
  const admin = await requireAdmin(request, ctx.env);
  if (!admin) return error("Forbidden", 403);
  const { id } = ctx.params;
  const { password } = await request.json();
  if (!password || password.length < 6) return error("Password min 6 characters");
  const user = await ctx.env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
  if (!user) return error("User not found", 404);
  const passwordHash = await hashPassword(password);
  await ctx.env.DB.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").bind(passwordHash, id).run();
  return json({ success: true });
}
__name(handleAdminResetPassword, "handleAdminResetPassword");
async function handleAdminStats(request, ctx) {
  const admin = await requireAdmin(request, ctx.env);
  if (!admin) return error("Forbidden", 403);
  const totalUsers = await ctx.env.DB.prepare("SELECT COUNT(*) as count FROM users").first();
  const activeUsers = await ctx.env.DB.prepare(`
    SELECT COUNT(DISTINCT v.user_id) as count FROM service_records sr
    JOIN vehicles v ON sr.vehicle_id = v.id
    WHERE sr.date >= date('now', '-30 days')
  `).first();
  const totalVehicles = await ctx.env.DB.prepare("SELECT COUNT(*) as count FROM vehicles").first();
  const motorCount = await ctx.env.DB.prepare("SELECT COUNT(*) as count FROM vehicles WHERE type = 'motor'").first();
  const mobilCount = await ctx.env.DB.prepare("SELECT COUNT(*) as count FROM vehicles WHERE type = 'mobil'").first();
  const totalRecords = await ctx.env.DB.prepare("SELECT COUNT(*) as count FROM service_records").first();
  const totalSpent = await ctx.env.DB.prepare("SELECT COALESCE(SUM(cost), 0) as total FROM service_records").first();
  const avgSpent = await ctx.env.DB.prepare(`
    SELECT COALESCE(AVG(total), 0) as avg FROM (
      SELECT SUM(sr.cost) as total FROM service_records sr
      JOIN vehicles v ON sr.vehicle_id = v.id
      GROUP BY v.user_id
    )
  `).first();
  return json({
    stats: {
      total_users: totalUsers.count,
      active_users: activeUsers.count,
      total_vehicles: totalVehicles.count,
      motor_count: motorCount.count,
      mobil_count: mobilCount.count,
      total_records: totalRecords.count,
      total_spent: totalSpent.total,
      avg_spent_per_user: Math.round(avgSpent.avg)
    }
  });
}
__name(handleAdminStats, "handleAdminStats");
async function handleAdminBroadcast(request, ctx) {
  const admin = await requireAdmin(request, ctx.env);
  if (!admin) return error("Forbidden", 403);
  const { message, type } = await request.json();
  if (!message) return error("Message is required");
  const prefix = type === "maintenance" ? "\u{1F527} *OTOMOTO Maintenance*" : "\u{1F4E2} *OTOMOTO Announcement*";
  const fullMessage = `${prefix}

${message}`;
  const users = await ctx.env.DB.prepare("SELECT telegram_chat_id FROM users WHERE telegram_chat_id IS NOT NULL").all();
  let sent = 0;
  for (const user of users.results) {
    try {
      await sendTelegramNotification(user.telegram_chat_id, fullMessage, ctx.env);
      sent++;
    } catch (e) {
    }
  }
  return json({ success: true, sent, total: users.results.length });
}
__name(handleAdminBroadcast, "handleAdminBroadcast");
async function handleGetTheme(request, ctx) {
  const url = new URL(request.url);
  const userId = url.searchParams.get("user_id");
  const globalSetting = await ctx.env.DB.prepare("SELECT value FROM site_settings WHERE key = 'theme_color'").first();
  const globalColor = globalSetting ? globalSetting.value : "#2563eb";
  let userColor = null;
  const user = await authenticate(request, ctx.env);
  if (user) {
    const userData = await ctx.env.DB.prepare("SELECT theme_color FROM users WHERE id = ?").bind(user.id).first();
    userColor = userData?.theme_color || null;
  }
  return json({
    global_color: globalColor,
    user_color: userColor,
    active_color: userColor || globalColor
  });
}
__name(handleGetTheme, "handleGetTheme");
async function handleSetUserTheme(request, ctx) {
  const user = await authenticate(request, ctx.env);
  if (!user) return error("Unauthorized", 401);
  const { color } = await request.json();
  if (color === undefined || color === null) return error("Color is required");
  const value = color === '' ? null : color;
  await ctx.env.DB.prepare("UPDATE users SET theme_color = ?, updated_at = datetime('now') WHERE id = ?").bind(value, user.id).run();
  return json({ success: true, color: value });
}
__name(handleSetUserTheme, "handleSetUserTheme");
async function handleSetGlobalTheme(request, ctx) {
  const admin = await requireAdmin(request, ctx.env);
  if (!admin) return error("Forbidden", 403);
  const { color } = await request.json();
  if (!color) return error("Color is required");
  await ctx.env.DB.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('theme_color', ?, datetime('now'))").bind(color).run();
  return json({ success: true, color });
}
__name(handleSetGlobalTheme, "handleSetGlobalTheme");
async function handleGetAppSettings(request, ctx) {
  const keys = ["app_title", "app_logo", "app_favicon"];
  const settings = {};
  for (const key of keys) {
    const row = await ctx.env.DB.prepare("SELECT value FROM site_settings WHERE key = ?").bind(key).first();
    settings[key] = row ? row.value : "";
  }
  return json(settings);
}
__name(handleGetAppSettings, "handleGetAppSettings");
async function handleSetAppSettings(request, ctx) {
  const admin = await requireAdmin(request, ctx.env);
  if (!admin) return error("Forbidden", 403);
  const { app_title, app_logo, app_favicon } = await request.json();
  const updates = [
    { key: "app_title", value: app_title || "OTOMOTO" },
    { key: "app_logo", value: app_logo || "" },
    { key: "app_favicon", value: app_favicon || "" }
  ];
  for (const u of updates) {
    await ctx.env.DB.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))").bind(u.key, u.value).run();
  }
  return json({ success: true });
}
__name(handleSetAppSettings, "handleSetAppSettings");
var MOTOR_TEMPLATES = [
  { name: "Oli Mesin", wear_type: "both", interval_km: 3e3, interval_months: 6, estimated_cost: 5e4 },
  { name: "Oli Gardan", wear_type: "km", interval_km: 6e3, interval_months: null, estimated_cost: 3e4 },
  { name: "Kampas Rem", wear_type: "both", interval_km: 15e3, interval_months: 24, estimated_cost: 8e4 },
  { name: "Ban", wear_type: "both", interval_km: 2e4, interval_months: 36, estimated_cost: 3e5 },
  { name: "Rantai & Gir", wear_type: "km", interval_km: 25e3, interval_months: null, estimated_cost: 2e5 },
  { name: "Filter Udara", wear_type: "both", interval_km: 1e4, interval_months: 12, estimated_cost: 4e4 },
  { name: "Busi", wear_type: "km", interval_km: 1e4, interval_months: null, estimated_cost: 25e3 }
];
var CAR_TEMPLATES = [
  { name: "Oli Mesin", wear_type: "both", interval_km: 5e3, interval_months: 6, estimated_cost: 1e5 },
  { name: "Oli Transmisi", wear_type: "both", interval_km: 4e4, interval_months: 24, estimated_cost: 2e5 },
  { name: "Kampas Rem", wear_type: "both", interval_km: 25e3, interval_months: 24, estimated_cost: 15e4 },
  { name: "Ban", wear_type: "both", interval_km: 4e4, interval_months: 48, estimated_cost: 8e5 },
  { name: "Filter Udara", wear_type: "both", interval_km: 15e3, interval_months: 12, estimated_cost: 6e4 },
  { name: "Aki", wear_type: "time", interval_km: null, interval_months: 24, estimated_cost: 5e5 },
  { name: "Busi", wear_type: "km", interval_km: 2e4, interval_months: null, estimated_cost: 5e4 },
  { name: "Coolant", wear_type: "time", interval_km: null, interval_months: 24, estimated_cost: 8e4 }
];
var index_default = {
  async fetch(request, env, ctx) {
    env.JWT_SECRET = env.JWT_SECRET || "otomoto-secret-key-change-this";
    return router(request, env, ctx);
  },
  async scheduled(event, env, ctx) {
    await checkAndSendNotifications(env);
  }
};
async function checkAndSendNotifications(env) {
  const NOTIFICATION_DAYS = [30, 14, 7, 3, 1];
  const today = new Date();
  const todayStr = today.toISOString().split("T")[0];
  const users = await env.DB.prepare("SELECT * FROM users WHERE telegram_chat_id IS NOT NULL").all();
  for (const user of users.results) {
    const vehicles = await env.DB.prepare("SELECT * FROM vehicles WHERE user_id = ?").bind(user.id).all();
    for (const vehicle of vehicles.results) {
      const serviceTypes = await env.DB.prepare("SELECT * FROM service_types WHERE vehicle_id = ?").bind(vehicle.id).all();
      for (const st of serviceTypes.results) {
        const lastRecord = await env.DB.prepare("SELECT * FROM service_records WHERE vehicle_id = ? AND service_type_id = ? ORDER BY date DESC LIMIT 1").bind(vehicle.id, st.id).first();
        if (!lastRecord) continue;
        let daysLeft = null;
        if (st.interval_km && vehicle.daily_avg_km > 0) {
          const targetKm = lastRecord.km_at_service + st.interval_km;
          const remainingKm = targetKm - vehicle.current_km;
          daysLeft = Math.ceil(remainingKm / vehicle.daily_avg_km);
        }
        if (st.interval_months) {
          const lastDate = new Date(lastRecord.date);
          const targetDate = new Date(lastDate);
          targetDate.setMonth(targetDate.getMonth() + st.interval_months);
          const daysLeftTime = Math.ceil((targetDate - today) / (1e3 * 60 * 60 * 24));
          if (daysLeft === null || daysLeftTime < daysLeft) daysLeft = daysLeftTime;
        }
        if (daysLeft === null) continue;
        let shouldNotify = false;
        let urgencyLabel = "";
        if (daysLeft <= 0) {
          shouldNotify = true;
          urgencyLabel = "\u{1F6A8} SUDAH MELEWATI DEADLINE";
        } else if (NOTIFICATION_DAYS.includes(daysLeft)) {
          shouldNotify = true;
          urgencyLabel = `\u23F0 ${daysLeft} hari lagi`;
        }
        if (!shouldNotify) continue;
        const notifyKey = `service:${vehicle.id}:${st.id}`;
        const existing = await env.DB.prepare("SELECT id FROM notifications_log WHERE user_id = ? AND notification_key = ? AND notified_at >= ?").bind(user.id, notifyKey, todayStr).first();
        if (existing) continue;
        const targetDate = new Date(today);
        targetDate.setDate(targetDate.getDate() + daysLeft);
        const targetMonth = targetDate.toLocaleDateString("id-ID", { month: "short", year: "numeric" });
        const message = `\u{1F527} *OTOMOTO Reminder*

\u{1F697} ${vehicle.name} (${vehicle.plate || "-"})
\u{1F4CB} ${st.name}
\u{1F4CA} KM: ${vehicle.current_km.toLocaleString()} km

${urgencyLabel}
\u{1F4C5} Estimasi: ${targetMonth}

Buka OTOMOTO untuk catat service \u2192`;
        await sendTelegramNotification(user.telegram_chat_id, message, env);
        await env.DB.prepare("INSERT INTO notifications_log (user_id, notification_key) VALUES (?, ?)").bind(user.id, notifyKey).run();
      }
    }
    const licenses = await env.DB.prepare("SELECT * FROM licenses WHERE user_id = ?").bind(user.id).all();
    for (const lic of licenses.results) {
      const daysLeft = Math.ceil((new Date(lic.expiry_date) - today) / (1e3 * 60 * 60 * 24));
      let shouldNotify = false;
      let urgencyLabel = "";
      if (daysLeft <= 0) {
        shouldNotify = true;
        urgencyLabel = "\u{1F6A8} SUDAH EXPIRED";
      } else if (NOTIFICATION_DAYS.includes(daysLeft)) {
        shouldNotify = true;
        urgencyLabel = `\u23F0 ${daysLeft} hari lagi`;
      }
      if (!shouldNotify) continue;
      const notifyKey = `license:${lic.id}`;
      const existing = await env.DB.prepare("SELECT id FROM notifications_log WHERE user_id = ? AND notification_key = ? AND notified_at >= ?").bind(user.id, notifyKey, todayStr).first();
      if (existing) continue;
      const message = `\u{1FAAA} *OTOMOTO SIM Reminder*

${lic.type} ${lic.number || ""}
${urgencyLabel}

Expired: ${lic.expiry_date}

Segera perpanjang!`;
      await sendTelegramNotification(user.telegram_chat_id, message, env);
      await env.DB.prepare("INSERT INTO notifications_log (user_id, notification_key) VALUES (?, ?)").bind(user.id, notifyKey).run();
    }
  }
}
__name(checkAndSendNotifications, "checkAndSendNotifications");
export {
  index_default as default
};
//# sourceMappingURL=index.js.map