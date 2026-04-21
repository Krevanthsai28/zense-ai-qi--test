You are implementing Python-based AI agents that will be called via gRPC from our Node.js orchestrator.

This system is designed for **high-scale, asynchronous AI processing**, so strict adherence to the contract and architecture is mandatory.

---

# Core Principles

1. Use the provided `.proto` files strictly (contract-first development)
2. Never change request/response structure without versioning
3. Do NOT implement business logic (tenant validation, authorization decisions, pipelines, etc.)
4. Focus only on:
   - Input processing
   - AI execution
   - Returning structured output

---

# ⚙️ Execution Model (ASYNC – MANDATORY)

We are using a **job-based asynchronous gRPC pattern**.

## Do NOT implement:

- Blocking `Execute` RPC that waits for full processing

## You MUST implement:

### 1. StartExecution RPC

- Accept request
- Validate input
- Push job to background worker (Celery / async worker / queue)
- Return immediately with `jobId`

### 2. GetExecutionResult RPC

- Accept `jobId`
- Return:
  - `status`: IN_PROGRESS | COMPLETED | FAILED
  - `output`: only if COMPLETED
  - `message`: optional error/info

---

## Internal Processing (Python Side)

You must implement:

- Background processing system (Celery / worker threads / async queue)
- Result storage (Redis / DB / in-memory with lifecycle management)

Flow:

StartExecution → Queue → Worker → Process AI → Store Result
GetExecutionResult → Fetch stored result

---

# gRPC Contract (Example)

```proto
syntax = "proto3";

package deepspeci;

service DeepSpeciService {
  rpc StartExecution(DeepSpeciRequest) returns (JobResponse);
  rpc GetExecutionResult(JobRequest) returns (DeepSpeciResponse);
}

message DeepSpeciRequest {
  string requirement = 1;
  string tenantId = 2;
  string executionId = 3;
}

message JobResponse {
  string jobId = 1;
}

message JobRequest {
  string jobId = 1;
}

message DeepSpeciResponse {
  repeated string userStories = 1;
  repeated string testCases = 2;
  string status = 3;   // IN_PROGRESS | COMPLETED | FAILED
  string message = 4;
}
```

---

# Security Requirements (STRICT)

1. Enable **mTLS (Mutual TLS)**
   - Both Node and Python must authenticate each other

2. Validate **Authorization metadata (Bearer token)**
   - Reject requests without valid token

3. Never trust incoming input
   - Always validate request payload before processing

4. Run services only in:
   - Private network / VPC / Kubernetes internal services

5. Do NOT expose gRPC service publicly

---

# Implementation Rules

1. Implement **one gRPC service per agent**
   - Example: DeepSpeciService

2. Ensure responses strictly match `.proto` definitions

3. Do NOT return dynamic or unstructured JSON

4. Ensure:
   - Non-blocking gRPC handlers
   - Background processing for long tasks

---

# Error Handling

Use proper gRPC status codes:

- INVALID_ARGUMENT → input validation errors
- INTERNAL → unexpected failures
- UNAVAILABLE → service/worker unavailable

Also:

- Return meaningful `message` in response
- Do not expose sensitive internal errors

---

# ⚡ Performance & Reliability

1. Avoid blocking operations in gRPC handlers
2. Ensure background workers handle heavy processing
3. Implement timeout handling internally
4. Ensure job result persistence until fetched
5. Clean up old jobs periodically (TTL / retention policy)

---

# Observability (MANDATORY)

Log the following for every request:

- executionId
- tenantId
- jobId
- requestId (if provided)

Logs must help trace:
Node → gRPC → Worker → Result

---

# Constraints

1. Do NOT expose internal implementation details
2. Disable gRPC reflection in production
3. Do NOT include unnecessary or verbose data in response
4. Output must be clean, structured, and predictable

---

# Output Expectations

- Always return structured data (as per proto)
- Ensure consistent format across all responses
- No randomness in keys/structure

---

# Summary

- This is a **strict async job-based system**
- gRPC is used only for:
  - Starting jobs
  - Fetching results

- All heavy AI work must happen in background workers
- Security + contract adherence are critical

This service will be called at scale, so stability, predictability, and strict contract compliance are mandatory.
