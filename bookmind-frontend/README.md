# BookMind frontend
```
cp .env.example .env.local   # set NEXT_PUBLIC_API_URL / NEXT_PUBLIC_WS_URL
npm install && npm run dev   # or: npm run build && pm2 start ecosystem.config.js
```
NEXT_PUBLIC_* values are baked in at build time — rebuild after changing them. Microphone access needs HTTPS (or localhost).
