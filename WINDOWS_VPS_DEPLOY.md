# WormGPT — Windows Server 2025 VPS Deployment Checklist

This project is **100% self-contained**: Express backend + React frontend + built-in SQLite database (`wormgpt.db`) + built-in authentication (`scrypt` password hashing + signed HTTP-only cookies) + Venice AI streaming.

> **Important Note on Firebase:** This codebase does **not** use Firebase Auth, Firestore, or Firebase Storage—everything runs locally on your VPS via SQLite and server-side sessions. That means **you do NOT need Firebase Hosting, Firebase Admin JSON keys, or Firebase Authorized Domains**, and custom domains or raw VPS IPs work immediately without Firebase auth errors.

---

## Step 1: Install Prerequisites on Your Fresh Windows Server 2025 VPS

1. **Install Node.js 22 LTS (64-bit Windows Installer `.msi`)**
   - Download from: `https://nodejs.org/` (pick the **LTS** version).
   - During setup, check **"Automatically install the necessary tools"** (this installs Python + Visual Studio C++ Build Tools automatically if `better-sqlite3` needs to compile; usually prebuilt binaries download automatically on Node 22 LTS).
2. **Verify installation** in PowerShell or Command Prompt:
   ```cmd
   node -v
   npm -v
   ```
   *(No separate Python or database server install is needed.)*

---

## Step 2: Copy Project & Configure Single `.env` File

1. Copy/extract the project folder onto your VPS (for example `C:\wormgpt`).
2. Copy `.env.example` to `.env` (or double-click `start-server.bat` once and it will create `.env` automatically).
3. Open `.env` in Notepad and set your values:
   ```env
   NODE_ENV=production
   PORT=3000
   APP_URL=http://YOUR_VPS_IP:3000
   COOKIE_SECURE=auto
   ADMIN_PASSWORD=YourStrongAdminPasswordHere
   JWT_SECRET=paste-a-32-char-random-secret-here
   VENICE_API_KEY=your-venice-ai-api-key
   VENICE_API_BASE_URL=https://api.venice.ai/api/v1
   VENICE_MODEL_NAME=venice-uncensored
   DB_PATH=./wormgpt.db
   ```
   - Want to serve directly on port `80` (no `:3000` in URL)? Change `PORT=80` and `APP_URL=http://YOUR_VPS_IP`.
   - Using a custom domain with HTTPS (via Caddy, Nginx, or Cloudflare)? Set `APP_URL=https://yourdomain.com` and leave `COOKIE_SECURE=auto` (or set `COOKIE_SECURE=true`).

---

## Step 3: Open Port in Windows Defender Firewall

Run **PowerShell as Administrator** on your Windows Server 2025 VPS:

- If using **Port 3000**:
  ```powershell
  New-NetFirewallRule -DisplayName "WormGPT Port 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
  ```
- If using **Port 80 / 443** (direct HTTP or HTTPS reverse proxy):
  ```powershell
  New-NetFirewallRule -DisplayName "WormGPT HTTP 80" -Direction Inbound -Protocol TCP -LocalPort 80 -Action Allow
  New-NetFirewallRule -DisplayName "WormGPT HTTPS 443" -Direction Inbound -Protocol TCP -LocalPort 443 -Action Allow
  ```
*(Also open the same port in your VPS provider's cloud firewall / Security Group if your host has one.)*

---

## Step 4: Start the Server in One Click

Double-click **`start-server.bat`** (or run it from Command Prompt inside `C:\wormgpt`):

- Installs `node_modules` automatically (`npm install`)
- Builds the production React bundle (`dist\`) automatically (`npm run build`)
- Starts the single-port production server (`NODE_ENV=production`)

Open in your browser:
- Main Site: `http://YOUR_VPS_IP:3000`
- Super Admin Panel: `http://YOUR_VPS_IP:3000/admin`
- Sub-Admin / Manager Panel: `http://YOUR_VPS_IP:3000/manager`

*(Tip: Run `start-server.bat --rebuild` anytime you edit frontend code, or `start-server.bat --reinstall` to refresh packages.)*

---

## Step 5 (Optional): Keep Running 24/7 After Reboot + Free HTTPS Domain

1. **Auto-restart in background with PM2**:
   ```cmd
   npm install -g pm2
   set NODE_ENV=production
   pm2 start "npm run start:prod" --name wormgpt
   pm2 save
   ```
2. **Custom Domain + Automatic Free SSL (Recommended)**:
   - Point an `A` DNS record for `yourdomain.com` to your Windows VPS IP.
   - Install **Caddy** (`https://caddyserver.com/download`) with a 3-line `Caddyfile`:
     ```
     yourdomain.com {
       reverse_proxy 127.0.0.1:3000
     }
     ```
   - Caddy automatically provisions Let's Encrypt HTTPS certificates and forwards `X-Forwarded-Proto: https` so WormGPT automatically upgrades session cookies to `Secure`.

---

## Backup Note

All accounts, Telegram handles, trial keys, crypto orders, chat logs, settings, and security events live inside a single SQLite file (`wormgpt.db`). Back up `wormgpt.db` regularly to keep all your data safe.
