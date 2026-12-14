# TPT VPS Deployment Guide (Ubuntu / Debian + PM2 + Nginx)

## 1. Install Node.js 22 & Build Tools
```bash
sudo apt update && sudo apt install -y curl build-essential python3 nginx
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2
```

## 2. Clone & Configure Environment
```bash
git clone <your-repo-url> /var/www/tpt
cd /var/www/tpt
npm install
cp .env.example .env
nano .env
```

Set at minimum:
- `ADMIN_PASSWORD`: Strong password for `/admin`
- `JWT_SECRET`: Random 32+ character secret for signing HTTP-only user JWT cookies
- `AI_API_BASE_URL`: e.g. `https://openrouter.ai/api/v1` or `https://api.venice.ai/api/v1`
- `AI_API_KEY`: Your OpenAI-compatible provider key
- `AI_MODEL_NAME`: Target model identifier
- `APP_URL`: `https://yourdomain.com`

## 3. Build & Run with PM2
```bash
npm run build
NODE_ENV=production pm2 start "npx tsx server.ts" --name tpt
pm2 save
pm2 startup
```

## 4. Nginx Reverse Proxy (SSE Streaming + Real Client IP)
Create `/etc/nginx/sites-available/tpt`:
```nginx
server {
    listen 80;
    server_name yourdomain.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding off;
    }
}
```

Enable HTTPS with Certbot:
```bash
sudo ln -s /etc/nginx/sites-available/tpt /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com
```
