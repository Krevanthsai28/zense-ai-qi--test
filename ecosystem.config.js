/**
 * PM2 Ecosystem Configuration — ZenseAI.QI Production
 *
 * Usage:
 *   pm2 start ecosystem.config.js
 *   pm2 restart all
 *   pm2 logs
 *   pm2 status
 */

// Resolve paths relative to this file so the config works both locally and
// in production (where /opt/zenseai is the deploy root).
const ROOT   = __dirname;
const AGENTS = `${ROOT}/agents`;

module.exports = {
  apps: [
    // ─── Core Services ──────────────────────────────────────────────────

    {
      name: 'backend',
      cwd: `${ROOT}/backend`,
      script: 'node',
      args: 'dist/server.js',
      env: {
        NODE_ENV: 'production',
        PORT: 3001,
      },
    },
    {
      name: 'frontend',
      cwd: `${ROOT}/frontend`,
      script: 'node_modules/.bin/next',
      args: 'start --port 3000',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
    },

    // ─── Python Agents (uvicorn) ────────────────────────────────────────

    {
      name: 'deepspeci',
      cwd: `${AGENTS}/deepspeci`,
      script: `${AGENTS}/deepspeci/.venv/bin/uvicorn`,
      args: 'backend.main:app --host 0.0.0.0 --port 8000 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'casegeni',
      cwd: `${AGENTS}/casegeni`,
      script: `${AGENTS}/casegeni/.venv/bin/uvicorn`,
      args: 'backend.main:app --host 0.0.0.0 --port 8001 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'secure-xi',
      cwd: `${AGENTS}/secure-xi`,
      script: `${AGENTS}/secure-xi/.venv/bin/uvicorn`,
      args: 'api_server:app --host 0.0.0.0 --port 8004 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'game-xi',
      cwd: `${AGENTS}/game-xi`,
      script: `${AGENTS}/game-xi/.venv/bin/uvicorn`,
      args: 'backend.main:app --host 0.0.0.0 --port 8006 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'datageni',
      cwd: `${AGENTS}/datageni`,
      script: `${AGENTS}/datageni/.venv/bin/uvicorn`,
      args: 'backend.main:app --host 0.0.0.0 --port 8007 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'perf-xi',
      cwd: `${AGENTS}/perf-xi`,
      script: `${AGENTS}/perf-xi/.venv/bin/uvicorn`,
      args: 'api_server:app --host 0.0.0.0 --port 8008 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'knowledge',
      cwd: `${AGENTS}/knowledge`,
      script: `${AGENTS}/knowledge/.venv/bin/uvicorn`,
      args: 'main:app --host 0.0.0.0 --port 8009 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'ria',
      cwd: `${AGENTS}/ria`,
      script: `${AGENTS}/ria/.venv/bin/uvicorn`,
      args: 'main:app --host 0.0.0.0 --port 8010 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'defect-intelligence',
      cwd: `${AGENTS}/defect-intelligence`,
      script: `${AGENTS}/defect-intelligence/.venv/bin/uvicorn`,
      args: 'backend.main:app --host 0.0.0.0 --port 8011 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'payments-rail',
      cwd: `${AGENTS}/payments-rail`,
      script: `${AGENTS}/payments-rail/.venv/bin/uvicorn`,
      args: 'backend.main:app --host 0.0.0.0 --port 8012 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'visual-detector',
      cwd: `${AGENTS}/visual-detector/backend`,
      script: `${AGENTS}/visual-detector/backend/.venv/bin/uvicorn`,
      args: 'main:app --host 0.0.0.0 --port 8013 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'pdf-validator',
      cwd: `${AGENTS}/pdf-validator/backend`,
      script: `${AGENTS}/pdf-validator/backend/.venv/bin/uvicorn`,
      args: 'main:app --host 0.0.0.0 --port 8014 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },
    {
      name: 'impact-analyzer',
      cwd: `${AGENTS}/impact-analyzer`,
      script: `${AGENTS}/impact-analyzer/.venv/bin/uvicorn`,
      args: 'backend.main:app --host 0.0.0.0 --port 8015 --workers 2',
      interpreter: 'none',
      env: { PYTHONUNBUFFERED: '1' },
    },

    // ─── Node Agents ────────────────────────────────────────────────────

    {
      name: 'auto-playpilot',
      cwd: `${AGENTS}/auto-playpilot/autopilot-ui`,
      script: 'src/server.js',
      env: {
        NODE_ENV: 'production',
        PORT: 8002,
      },
    },
    {
      name: 'other-agents',
      cwd: `${AGENTS}/other-agents`,
      script: 'node_modules/.bin/next',
      args: 'start --port 8003',
      env: {
        NODE_ENV: 'production',
        PORT: 8003,
      },
    },
    {
      name: 'accessibility',
      cwd: `${AGENTS}/Accessibility`,
      script: 'server.js',
      env: {
        NODE_ENV: 'production',
        PORT: 8005,
      },
    },
  ],
};
