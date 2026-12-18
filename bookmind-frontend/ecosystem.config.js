module.exports = {
  apps: [{
    name: "bookmind-web",
    cwd: __dirname,
    script: "node_modules/next/dist/bin/next",
    args: "start",
    env: { NODE_ENV: "production", PORT: 3000 },
    autorestart: true,
    max_memory_restart: "800M",
  }],
};
