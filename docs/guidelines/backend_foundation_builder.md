You are a senior backend architect. I am building a modular monolith backend using Node.js, Express, TypeScript, Prisma ORM, and PostgreSQL.

IMPORTANT:

- Follow the modular monolith folder structure provided in the attached markdown file.

---

## 🎯 Goal

Implement the foundational backend for an AI agent execution flow.

We are skipping real authentication for now, but the system must behave as if authentication exists.

---

## 🔐 Authentication (Mock)

- Create a middleware: `mockAuthMiddleware`
- It should:
  - Always attach a user object to request:

    ```ts
    req.user = {
      userId: "admin-1",
      tenantId: "tenant-1",
      role: "ADMIN",
    };
    ```

- This middleware should be used globally

---

## 🧩 Core Flow to Implement

### Step 1: Get Enabled Agents (Homepage)

API:

```
GET /agents
```

Behavior:

- Fetch enabled agents for tenant (use mock tenantId from middleware)
- Return list of agents

---

### Step 2: Execute Agent (DeepSpeci)

API:

```
POST /agents/:agentCode/execute
```

Payload:

```json
{
  "input": {
    "requirement": "User should login with email and password"
  }
}
```

Flow:

1. Validate agent exists and is enabled for tenant
2. Create execution record (status = "PENDING")
3. Call external Python agent via gRPC (mock this with a service)
4. Save response in DB
5. Update execution status = "COMPLETED"
6. Return executionId

---

### Step 3: Get Execution Result

API:

```
GET /executions/:executionId
```

Return:

- Input
- Output
- Status
- Agent info

---

## 🧠 Architecture Rules

- Follow modular monolith pattern
- Each module should have:
  - controller
  - service
  - repository (prisma)
  - routes

---

## 🧩 Modules to Implement

### 1. Agent Module

- List agents
- Validate agent

### 2. Execution Module

- Create execution
- Update execution
- Fetch execution

### 3. External Agent Service

- Create a service:

  ```
  deepSpeciService.execute(input)
  ```

- Mock response like:

  ```json
  {
    "userStories": ["As a user, I want to login..."],
    "testCases": ["Verify login with valid credentials"]
  }
  ```

---

## 🧱 Prisma Models Needed

- Tenant
- Agent
- TenantAgent (mapping enabled agents)
- Execution

---

## ⚙️ Technical Requirements

- Use TypeScript strictly
- Use Prisma for DB access
- Use async/await properly
- Use service layer (no DB in controller)
- Proper error handling
- Use enums for execution status

---

## 🔄 Execution Status Enum

```
PENDING
IN_PROGRESS
COMPLETED
FAILED
```

---

## 📦 Deliverables

Generate:

1. Controllers
2. Services
3. Repositories (Prisma usage)
4. Routes
5. Middleware (mock auth)
6. Prisma schema
7. Example request/response

---

## 🚫 Avoid

- No authentication system implementation
- No frontend
- No unnecessary abstractions
- No microservices

---

## ✅ Focus

- Clean architecture
- Scalable base
- Easy to extend for orchestrator later

---

Start implementing step by step.
