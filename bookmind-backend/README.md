# BookMind backend
```
docker compose -f docker-compose.infra.yml up -d      # optional local Postgres(pgvector)+Redis
python3.11 -m venv venv && . venv/bin/activate && pip install -r requirements.txt
cp .env.example .env                                   # fill in keys/passwords
uvicorn app.main:app --reload --port 8000              # dev
pm2 start ecosystem.config.js                          # prod
```
Docs: http://localhost:8000/docs · Health: /api/health
