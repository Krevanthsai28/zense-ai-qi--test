# QA Autopilot 🚀

> Intelligent test automation project scaffolder — beautiful web UI that generates production-ready test projects in seconds.

![QA Autopilot](https://img.shields.io/badge/QA-Autopilot-blue?style=for-the-badge)
![Node](https://img.shields.io/badge/Node.js-16%2B-green?style=for-the-badge)

---

## Features

- ✅ **Auto-pilot project naming** — project name syncs live from app name + framework
- ✅ **4 Frameworks** — Playwright, Cypress, Selenium, WebdriverIO (+ custom)
- ✅ **4 Languages** — JavaScript, TypeScript, Python, Java (+ custom)
- ✅ **4 Report formats** — Allure, HTML, JUnit XML, Mochawesome (+ custom)
- ✅ **Real project scaffold** — full folder structure, config files, page objects, test stubs
- ✅ **Live config preview** — `project.config.json` updates as you type
- ✅ **REST API** — `/api/generate` for CI/CD integration

---

## Quick Start

```bash
# 1. Clone / extract the project
cd qa-autopilot

# 2. Install dependencies
npm install

# 3. Copy environment config
cp .env.example .env

# 4. Start the server
npm start
# → http://localhost:3000

# Development (auto-restart on changes)
npm run dev
```

---

## Project Structure

```
qa-autopilot/
├── public/
│   └── index.html          # Full UI (standalone, no build step)
├── src/
│   ├── server.js           # Express server + API routes
│   └── generator.js        # Project scaffold logic
├── generated-projects/     # Default output directory (created at runtime)
├── .env.example
├── package.json
└── README.md
```

---

## API Reference

### `POST /api/generate`

Generate a new test automation project.

**Request body:**
```json
{
  "appName": "checkout-service",
  "projectName": "checkout-service-playwright-tests",
  "appUrl": "https://your-app.com",
  "outputFolder": "/home/user/projects",
  "framework": "Playwright",
  "language": "TypeScript",
  "reports": ["Allure", "HTML"],
  "testCases": "TC001: Verify login\nTC002: Verify logout"
}
```

**Response:**
```json
{
  "success": true,
  "projectPath": "/home/user/projects/checkout-service-playwright-tests",
  "filesCreated": ["playwright.config.ts", "tests/verify-login.spec.ts", ...],
  "config": { ... }
}
```

### `GET /api/projects`

List all previously generated projects.

### `GET /api/health`

Health check endpoint.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | Server port |
| `HOST` | `localhost` | Server host |
| `NODE_ENV` | `development` | Environment |
| `BASE_OUTPUT_DIR` | `./generated-projects` | Default output dir |

---

## Deployment

### Local
```bash
npm start
```

### Docker
```bash
docker build -t qa-autopilot .
docker run -p 3000:3000 qa-autopilot
```

### Nginx (reverse proxy)
Point your Nginx config to `localhost:3000`. The app is a standard Express static + API server.

---

## License
MIT — Built with ❤️ for QA teams
