# 🔧 OTOMOTO

**Vehicle Service Tracker** — App untuk mencatat jadwal service kendaraan (motor/mobil), tracking KM odometer, biaya, dan SIM. Dengan notifikasi Telegram otomatis.

Built with **Cloudflare Workers + D1** (serverless, zero cost).

🔗 **Live:** [otomoto.dik.my.id](https://otomoto.dik.my.id)

---

## ✨ Fitur

- 🚗 **Multi-kendaraan** — Motor & mobil dalam satu akun
- 🔧 **Catatan Service** — Jenis (oli, busi, dll), tanggal, KM, biaya, lokasi
- 📊 **Estimasi Service** — Prediksi berdasarkan interval KM & waktu
- 📏 **Tracking KM** — Log odometer harian
- 💰 **Pengeluaran** — Ringkasan biaya per periode
- 🪪 **SIM Tracker** — Masa berlaku SIM + notifikasi expiry
- 📱 **Telegram Notifikasi** — Reminder H-30, H-14, H-7, H-3, H-1
- 🎨 **Custom Theme** — Pilih warna, global & per-user
- 👤 **Admin Panel** — User management, broadcast, branding
- 📱 **Mobile-first** — Responsive, PWA-ready

---

## 🛠 Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Cloudflare Workers |
| Database | Cloudflare D1 (SQLite) |
| Bot | Telegram Bot API |
| Design | Stripe + Neobrutalism |
| Auth | JWT (bcrypt) |

---

## 📋 Prerequisites

- [Cloudflare account](https://dash.cloudflare.com) (free tier OK)
- [Wrangler CLI](https://developers.cloudflare.com/workers/wrangler/install-and-update/) installed
- [Telegram Bot](https://t.me/BotFather) token
- Node.js 18+

---

## 🚀 Setup (Step-by-Step)

### 1. Clone & Install

```bash
git clone https://github.com/dikdotcom/otomoto.git
cd otomoto
npm install -g wrangler   # if not installed
```

### 2. Login Cloudflare

```bash
wrangler login
```

### 3. Create D1 Database

```bash
wrangler d1 create otomoto
```

Copy the `database_id` from the output and paste it into `wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "otomoto"
database_id = "YOUR_DATABASE_ID_HERE"
```

### 4. Apply Database Schema

```bash
wrangler d1 execute otomoto --remote --file=schema.sql
```

### 5. Create Telegram Bot

1. Chat with [@BotFather](https://t.me/BotFather) on Telegram
2. Send `/newbot` and follow the prompts
3. Copy the bot token

### 6. Set Secrets

```bash
# Generate a random JWT secret (32 bytes hex)
wrangler secret put JWT_SECRET
# Paste: openssl rand -hex 32

# Set Telegram bot token
wrangler secret put TELEGRAM_BOT_TOKEN
# Paste: your-bot-token-from-botfather
```

### 7. Deploy

```bash
wrangler deploy
```

Your app is now live at `https://otomoto-api.<your-subdomain>.workers.dev`

### 8. Setup Telegram Webhook

```bash
curl "https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook?url=https://otomoto-api.<your-subdomain>.workers.dev/webhook"
```

### 9. (Optional) Custom Domain

1. Go to Cloudflare Dashboard → Workers → your worker → Triggers → Custom Domains
2. Add your domain (e.g. `otomoto.yourdomain.com`)
3. Or add a route in `wrangler.toml`:

```toml
routes = [
  { pattern = "otomoto.yourdomain.com/*", zone_name = "yourdomain.com" }
]
```

Then re-deploy:

```bash
wrangler deploy
```

### 10. Create Admin User

```bash
# Replace PASSWORD_HASH with bcrypt hash of your password
# Generate hash: node -e "console.log(require('bcryptjs').hashSync('your-password', 10))"

wrangler d1 execute otomoto --remote --command \
  "INSERT INTO users (email, password_hash, name, is_admin) VALUES ('admin@example.com', 'HASH_HERE', 'Admin', 1)"
```

Or register via the app and manually set `is_admin = 1`:

```bash
wrangler d1 execute otomoto --remote --command \
  "UPDATE users SET is_admin = 1 WHERE email = 'your-email@example.com'"
```

---

## 📁 Project Structure

```
otomoto/
├── index.js          # Main Worker source (API + frontend)
├── src/index.js      # Deployed copy (wrangler deploys this)
├── wrangler.toml     # Cloudflare Worker config
├── schema.sql        # D1 database schema
└── .gitignore
```

### Key Files

- **`index.js`** — Single-file Worker containing:
  - REST API (auth, vehicles, service types, records, KM logs, expenses, SIM)
  - Admin API (users, stats, broadcast, theme, branding)
  - Full frontend HTML/CSS/JS (served inline)
  - Telegram bot webhook handler
  - Notification cron job

---

## 🔌 API Endpoints

### Auth
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/auth/register` | Register new user |
| POST | `/api/auth/login` | Login, returns JWT |
| GET | `/api/auth/me` | Get current user |

### Vehicles
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/vehicles` | List user's vehicles |
| POST | `/api/vehicles` | Add vehicle |
| DELETE | `/api/vehicles/:id` | Delete vehicle |

### Service
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/vehicles/:id/service-types` | List service types |
| POST | `/api/vehicles/:id/service-types` | Add service type |
| PUT | `/api/service-types/:id` | Update service type |
| DELETE | `/api/service-types/:id` | Delete service type |
| GET | `/api/vehicles/:id/service-records` | List service records |
| POST | `/api/vehicles/:id/service-records` | Add service record |

### Tracking
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET/POST | `/api/vehicles/:id/km-logs` | KM odometer logs |
| GET | `/api/expenses` | Expense summary |
| GET | `/api/estimates` | Service estimates |

### SIM / Licenses
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET/POST | `/api/licenses` | SIM records |
| DELETE | `/api/licenses/:id` | Delete SIM |

### Settings
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/theme` | Get global theme |
| POST | `/api/theme` | Set global theme (admin) |
| GET/POST | `/api/user/theme` | Get/set user theme |
| GET/POST | `/api/settings` | App branding (admin) |

### Admin
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/admin/stats` | Dashboard stats |
| GET | `/api/admin/users` | List all users |
| PUT | `/api/admin/users/:id` | Update user |
| DELETE | `/api/admin/users/:id` | Delete user |
| POST | `/api/admin/broadcast` | Send broadcast |

---

## 🧪 Local Development

```bash
# Start local dev server with D1 binding
wrangler dev

# App available at http://localhost:8787
```

---

## ⚙️ Configuration

### Environment Variables (Secrets)

| Secret | Description |
|--------|-------------|
| `JWT_SECRET` | Random 32-byte hex string for JWT signing |
| `TELEGRAM_BOT_TOKEN` | Token from @BotFather |

### wrangler.toml

```toml
name = "otomoto-api"
main = "src/index.js"
compatibility_date = "2024-12-01"

[vars]
ENVIRONMENT = "production"

[[d1_databases]]
binding = "DB"
database_name = "otomoto"
database_id = "YOUR_DATABASE_ID"

[triggers]
cron = ["0 2 * * *"]  # Daily notification check at 2AM UTC (9AM WIB)
```

---

## 🤝 Contributing

1. Fork the repo
2. Create a feature branch (`git checkout -b fitur-baru`)
3. Commit changes (`git commit -m 'Add fitur baru'`)
4. Push to branch (`git push origin fitur-baru`)
5. Open a Pull Request

---

## 📄 License

MIT License — free to use, modify, and distribute.

---

## 🙏 Credits

Designed & built by [Andika Setiawan](https://github.com/dikdotcom)

---

> **OTOMOTO** — Service kendaraan terencana, bukan dadakan. 🔧
