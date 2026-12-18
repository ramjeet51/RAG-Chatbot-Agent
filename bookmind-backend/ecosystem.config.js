module.exports = {
  apps: [{
    name: "bookmind-api",
    cwd: __dirname,
    script: "venv/bin/uvicorn",
    args: "app.main:app --host 0.0.0.0 --port 8000 --proxy-headers",
    interpreter: "none",
    autorestart: true,
    max_memory_restart: "3G",
    env: { APP_ENV: "production" },
  }],
};
