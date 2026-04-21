# 🧠 Knowledge Graph Report

**Generated:** 3/4/2026, 5:47:54 pm  
**Agent:** ZenseAI.QI — Knowledge Intelligence & Visualization Agent

---

## 📊 Knowledge Summary

| Metric | Value |
|--------|-------|
| Pages Analyzed | 1 |
| Concepts Identified | 20 |
| Processes Found | 1 |
| Decisions Documented | 15 |
| Knowledge Gaps Detected | 6 |
| Visuals Generated | 3 |

---

As a Knowledge Intelligence & Visualization Agent, I have analyzed the provided documentation for the Python AI Agent Team Guidelines. My objective is to transform this content into structured, visual, and human-friendly knowledge artifacts.

## KNOWLEDGE SUMMARY
- Total Pages Analyzed: 1
- Concepts Identified: 20+
- Processes Found: 1 (Asynchronous AI Job Execution)
- Decisions Documented: 15+ (Do NOT / MUST rules)
- Knowledge Gaps Detected: 6
- Visuals Generated: 3

## EXECUTIVE OVERVIEW
This documentation outlines the mandatory guidelines for implementing Python-based AI agents that integrate with a Node.js orchestrator via gRPC. The core of the system is a **high-scale, asynchronous, job-based AI processing model**. Key principles include strict adherence to `.proto` contracts, a clear separation of concerns (agents focus solely on AI execution, not business logic), and a non-blocking execution pattern where jobs are started and results are fetched asynchronously. Security (mTLS, authorization, input validation) and observability are paramount. The document emphasizes stability, predictability, and strict compliance to ensure the system operates effectively at scale.

## KNOWLEDGE TYPES CLASSIFICATION

-   **Type: Conceptual**
    -   Source: "Core Principles", "Execution Model (ASYNC – MANDATORY)", "Internal Processing (Python Side)", "Security Requirements", "Observability (MANDATORY)", "Constraints", "Output Expectations", "Summary"
    -   Summary: Defines the fundamental tenets, architectural model, security posture, quality attributes, and operational boundaries for Python AI agents.
-   **Type: Procedural**
    -   Source: "Execution Model (ASYNC – MANDATORY) - StartExecution RPC", "Execution Model (ASYNC – MANDATORY) - GetExecutionResult RPC", "Internal Processing (Python Side) - Flow", "Error Handling - Use proper gRPC status codes", "Observability (MANDATORY) - Log the following"
    -   Summary: Details the step-by-step implementation requirements for the gRPC RPCs, the internal asynchronous processing flow, and guidelines for error handling and logging.
-   **Type: Decision-oriented**
    -   Source: "Core Principles", "Execution Model (ASYNC – MANDATORY) - Do NOT implement / You MUST implement", "Security Requirements", "Implementation Rules", "Error Handling", "Performance & Reliability", "Constraints"
    -   Summary: Specifies mandatory rules, prohibitions, and critical considerations that dictate how agents must be designed, implemented, and operated, covering architectural choices, security measures, and quality standards.
-   **Type: Reference**
    -   Source: "gRPC Contract (Example)"
    -   Summary: Provides a concrete example of the `.proto` definition, illustrating the expected gRPC service and message structures.
-   **Type: Governance**
    -   Source: "Core Principles", "Security Requirements (STRICT)", "Implementation Rules", "Performance & Reliability", "Observability (MANDATORY)", "Constraints"
    -   Summary: Establishes the policies, standards, and non-negotiable requirements that govern the development and operation of all Python AI agents, ensuring consistency, security, and reliability across the enterprise.

## CONCEPT HIERARCHY

-   **AI Agent System**
    -   **gRPC Communication**
        -   RPCs: `StartExecution`, `GetExecutionResult`
        -   Contracts: `.proto` files, `DeepSpeciRequest`, `JobResponse`, `JobRequest`, `DeepSpeciResponse`
        -   Security: mTLS, Authorization (Bearer Token), Input Validation
        -   Error Handling: gRPC Status Codes (`INVALID_ARGUMENT`, `INTERNAL`, `UNAVAILABLE`)
    -   **Python Agent Internal Processing**
        -   Components: Background Worker (Celery/async), Queue, Result Storage (Redis/DB)
        -   Flow: StartExecution → Queue → Worker → Process AI → Store Result → GetExecutionResult
    -   **System Qualities**
        -   Performance & Reliability: Asynchronous, Non-blocking, Timeouts, Persistence, Cleanup
        -   Observability: Logging (`executionId`, `tenantId`, `jobId`, `requestId`)
        -   Constraints: No public exposure, No reflection, Structured output

## RELATIONSHIP MAP

| From                      | To                        | Type          | Description                                                              |
| :------------------------ | :------------------------ | :------------ | :----------------------------------------------------------------------- |
| Node.js Orchestrator      | Python Agent              | Calls         | Initiates AI jobs and fetches results via gRPC.                          |
| Python Agent (gRPC Handler) | Background Worker Queue   | Pushes to     | Enqueues AI processing jobs for asynchronous execution.                  |
| Background Worker Queue   | Background Worker         | Feeds         | Provides jobs to be processed by the worker.                             |
| Background Worker         | AI Execution              | Performs      | Executes the core AI logic.                                              |
| Background Worker         | Result Storage            | Stores        | Persists the outcome and status of AI jobs.                              |
| Python Agent (gRPC Handler) | Result Storage            | Fetches from  | Retrieves job status and results for `GetExecutionResult` RPC.           |
| Python Agent              | `.proto` Contract         | Adheres to    | Must strictly follow the defined gRPC interface.                         |
| Python Agent              | mTLS                      | Requires      | Mutual TLS for secure communication.                                     |
| Python Agent              | Authorization Token       | Validates     | Ensures requests are authorized.                                         |
| Python Agent              | Private Network / VPC     | Deploys in    | Must run within a secure, internal network.                              |
| Python Agent              | Observability Logging     | Implements    | Logs key identifiers for traceability.                                   |
| Python Agent              | Old Jobs                  | Cleans up     | Manages lifecycle and retention of job results.                          |

## PROCESS FLOWS

### Process: Asynchronous AI Job Execution

-   **Trigger:** Node.js Orchestrator calls the `StartExecution` RPC on the Python Agent.
-   **Steps:**
    1.  **Orchestrator Initiates:** Node.js Orchestrator sends a `DeepSpeciRequest` (containing `requirement`, `tenantId`, `executionId`) to the Python Agent.
    2.  **Agent Receives & Validates:** Python Agent's `StartExecution` gRPC handler receives the request and performs input validation.
    3.  **Job Enqueue:** If validation passes, the handler pushes the AI processing job (with its context) to a background worker queue (e.g., Celery, async queue).
    4.  **Immediate Response:** The `StartExecution` handler immediately returns a `JobResponse` containing a unique `jobId` to the Orchestrator.
    5.  **Worker Processes (Async):** A background worker picks up the job from the queue.
    6.  **AI Execution:** The worker performs the core AI execution logic.
    7.  **Result Storage:** Upon completion (success or failure), the worker stores the job's status (`IN_PROGRESS`, `COMPLETED`, `FAILED`) and any output in a persistent result storage (e.g., Redis, DB).
    8.  **Orchestrator Polls:** The Node.js Orchestrator periodically calls the `GetExecutionResult` RPC with the `jobId` it received earlier.
    9.  **Agent Fetches Result:** Python Agent's `GetExecutionResult` gRPC handler fetches the current status and result from the result storage.
    10. **Result Response:** The handler returns a `DeepSpeciResponse` containing the `status`, `output` (if completed), and an optional `message`.
-   **Decision Points:**
    -   Input validation in `StartExecution`: If invalid, return `INVALID_ARGUMENT`.
    -   Job status in `GetExecutionResult`: Determines what data is returned (`output` only if `COMPLETED`).
-   **Variants/Exceptions:**
    -   `StartExecution` can return `INVALID_ARGUMENT` for bad input.
    -   `GetExecutionResult` can return `INTERNAL` for unexpected failures or `UNAVAILABLE` if the service/worker is down.
    -   Job results must be persisted until fetched and cleaned up periodically based on a TTL/retention policy.
-   **Exit Conditions:**
    -   `StartExecution` successfully returns a `jobId`.
    -   `GetExecutionResult` successfully returns a `COMPLETED` status with AI output, or a `FAILED` status with an error message.

## MERMAID DIAGRAMS

### Mind Map: Python AI Agent System Overview
**Rationale:** This visualization is ideal for presenting the hierarchical structure of the guidelines, showing core principles, architectural components, and cross-cutting concerns like security and observability in a digestible, interconnected format.
**Assumptions:** Grouping related rules and requirements under logical parent nodes for clarity.
```mermaid
mindmap
  root((Python AI Agent System))
    Core Principles
      Strict .proto adherence
      Contract-first development
      No request/response changes without versioning
      No business logic (tenant validation, auth, pipelines)
      Focus on: Input processing, AI execution, Structured output
    ⚙️ Execution Model (ASYNC - MANDATORY)
      Job-based asynchronous gRPC pattern
      Do NOT: Blocking Execute RPC
      MUST Implement:
        StartExecution RPC
          Accept request
          Validate input
          Push job to background worker
          Return immediately with jobId
        GetExecutionResult RPC
          Accept jobId
          Return: status (IN_PROGRESS|COMPLETED|FAILED), output (if COMPLETED), message (optional)
    Internal Processing (Python Side)
      Background processing system (Celery/worker threads/async queue)
      Result storage (Redis/DB/in-memory with lifecycle)
      Flow: StartExecution --> Queue --> Worker --> Process AI --> Store Result
      Flow: GetExecutionResult --> Fetch stored result
    gRPC Contract (Example)
      Service: DeepSpeciService
      RPCs: StartExecution, GetExecutionResult
      Messages: DeepSpeciRequest, JobResponse, JobRequest, DeepSpeciResponse
    Security Requirements (STRICT)
      Enable mTLS (Mutual TLS)
      Validate Authorization metadata (Bearer token)
      Never trust incoming input (validate payload)
      Run services only in: Private network / VPC / Kubernetes internal
      Do NOT expose gRPC service publicly
    Implementation Rules
      One gRPC service per agent
      Responses strictly match .proto
      Do NOT return dynamic/unstructured JSON
      Ensure: Non-blocking gRPC handlers, Background processing for long tasks
    Error Handling
      Use proper gRPC status codes: INVALID_ARGUMENT, INTERNAL, UNAVAILABLE
      Return meaningful message in response
      Do NOT expose sensitive internal errors
    ⚡ Performance & Reliability
      Avoid blocking operations in gRPC handlers
      Background workers handle heavy processing
      Implement timeout handling internally
      Ensure job result persistence until fetched
      Clean up old jobs periodically (TTL/retention)
    Observability (MANDATORY)
      Log for every request: executionId, tenantId, jobId, requestId
      Logs must help trace: Node --> gRPC --> Worker --> Result
    Constraints
      Do NOT expose internal implementation details
      Disable gRPC reflection in production
      Do NOT include unnecessary/verbose data in response
      Output must be clean, structured, predictable
    Output Expectations
      Always return structured data (as per proto)
      Ensure consistent format across all responses
      No randomness in keys/structure
```

### Flow Diagram: Asynchronous AI Job Execution Flow
**Rationale:** This diagram clearly illustrates the sequential and asynchronous nature of the AI job execution, showing the interaction points between the gRPC handler, the queue, the worker, and the result storage. It highlights the non-blocking pattern.
**Assumptions:** The "Process AI" step is a single, atomic action from the perspective of the overall flow. The orchestrator polls for results.
```mermaid
graph TD
    subgraph Node.js Orchestrator
        A[Call StartExecution RPC] --> B{DeepSpeciRequest}
    end

    subgraph Python AI Agent
        subgraph gRPC Handler
            C[StartExecution Handler] --> D{Validate Input}
            D -- Invalid --> E[Return INVALID_ARGUMENT]
            D -- Valid --> F[Push Job to Background Queue]
            F --> G[Return JobResponse (jobId)]
        end

        subgraph Asynchronous Processing
            H[Background Worker Queue]
            F --> H
            H --> I[Worker Picks Up Job]
            I --> J[Process AI Logic]
            J --> K[Store Result (Status, Output) in Storage]
        end

        subgraph gRPC Handler
            L[GetExecutionResult Handler] --> M{Fetch Result from Storage}
            M --> N{Job Status?}
            N -- IN_PROGRESS --> O[Return DeepSpeciResponse (IN_PROGRESS)]
            N -- COMPLETED --> P[Return DeepSpeciResponse (COMPLETED, Output)]
            N -- FAILED --> Q[Return DeepSpeciResponse (FAILED, Message)]
        end
    end

    G --> R[Orchestrator Receives jobId]
    R --> S[Orchestrator Polls GetExecutionResult RPC]
    S --> L
    O --> S
    P --> T[Orchestrator Receives Final Result]
    Q --> T
```

### BPMN Diagram: Node.js Orchestrator & Python Agent Interaction
**Rationale:** This BPMN diagram provides a higher-level view of the interaction between the two main participants (Node.js Orchestrator and Python Agent) and further delineates responsibilities within the Python Agent using lanes. It clearly shows the message flow and the asynchronous nature of the job processing.
**Assumptions:** The orchestrator is responsible for polling until a final result is received. Error handling for specific RPCs is abstracted to the task level.
```mermaid
bpmn-flowchart
  participant "Node.js Orchestrator" as Orchestrator
  participant "Python AI Agent" as Agent

  pool Orchestrator
    startEvent(start, "Start AI Job")
    task(callStart, "Call StartExecution RPC")
    send(req, "DeepSpeciRequest", Agent)
    receive(jobIdResp, "JobResponse (jobId)", Agent)
    task(storeJobId, "Store Job ID")
    exclusiveGateway(checkStatus, "Check Job Status")
    task(callGetResult, "Call GetExecutionResult RPC")
    send(jobReq, "JobRequest (jobId)", Agent)
    receive(aiResp, "DeepSpeciResponse", Agent)
    exclusiveGateway(isCompleted, "Is Job Completed?")
    isCompleted -- No --> checkStatus
    isCompleted -- Yes --> task(processResult, "Process AI Result")
    endEvent(end, "End AI Job")

  pool Agent
    lane "gRPC Handler" as GRPCHandler
      receive(startReq, "DeepSpeciRequest", Orchestrator)
      task(validateInput, "Validate Input")
      exclusiveGateway(inputValid, "Input Valid?")
      inputValid -- No --> task(returnInvalid, "Return INVALID_ARGUMENT")
      inputValid -- Yes --> task(pushToQueue, "Push Job to Background Queue")
      send(jobIdRes, "JobResponse (jobId)", Orchestrator)
      receive(getResultReq, "JobRequest (jobId)", Orchestrator)
      task(fetchResult, "Fetch Result from Storage")
      exclusiveGateway(resultStatus, "Result Status?")
      resultStatus -- IN_PROGRESS --> task(returnInProgress, "Return IN_PROGRESS")
      resultStatus -- COMPLETED --> task(returnCompleted, "Return COMPLETED with Output")
      resultStatus -- FAILED --> task(returnFailed, "Return FAILED with Message")
      send(aiRes, "DeepSpeciResponse", Orchestrator)
    lane "Background Worker" as Worker
      task(pickJob, "Pick Job from Queue")
      task(processAI, "Process AI Logic")
      task(storeResult, "Store Result in Storage")

  start -- callStart
  callStart --> req
  req --> startReq
  startReq --> validateInput
  validateInput --> inputValid
  inputValid --> returnInvalid
  inputValid --> pushToQueue
  pushToQueue --> jobIdRes
  jobIdRes --> jobIdResp
  jobIdResp --> storeJobId
  storeJobId --> checkStatus
  checkStatus --> callGetResult
  callGetResult --> jobReq
  jobReq --> getResultReq
  getResultReq --> fetchResult
  fetchResult --> resultStatus
  resultStatus --> returnInProgress
  resultStatus --> returnCompleted
  resultStatus --> returnFailed
  returnInProgress --> aiRes
  returnCompleted --> aiRes
  returnFailed --> aiRes
  aiRes --> aiResp
  aiResp --> isCompleted
  isCompleted --> processResult
  processResult --> end

  pushToQueue -.- H(Queue)
  H --> pickJob
  pickJob --> processAI
  processAI --> storeResult
  storeResult -.- K(Result Storage)
  K --> fetchResult
```

## KNOWLEDGE GAPS

-   **Category: Ambiguous**
    -   Description: The document states "Result storage (Redis / DB / in-memory with lifecycle management)". It's unclear if there's a preferred or recommended option, or criteria for choosing one over the others. "In-memory with lifecycle management" is particularly vague regarding implementation details and guarantees.
    -   Affected Pages: "Internal Processing (Python Side)"
    -   Severity: Medium
-   **Category: Missing Clarity**
    -   Description: "Clean up old jobs periodically (TTL / retention policy)". Specific TTL/retention policies are not defined. Who is responsible for implementing and enforcing these policies (e.g., agent itself, a separate service, infrastructure)?
    -   Affected Pages: "Performance & Reliability"
    -   Severity: Medium
-   **Category: Missing Clarity**
    -   Description: "Validate Authorization metadata (Bearer token)". The source/issuer of this token and the specific validation mechanism (e.g., JWT validation, internal identity service call, static token check) are not specified.
    -   Affected Pages: "Security Requirements"
    -   Severity: High
-   **Category: Missing Clarity**
    -   Description: "Input processing" is listed as a focus area for agents, but no specific types of processing (e.g., schema validation beyond `.proto`, sanitization, transformation) are detailed.
    -   Affected Pages: "Core Principles"
    -   Severity: Low
-   **Category: Missing Clarity**
    -   Description: "AI execution" is a core task, but there's no mention of typical performance characteristics, expected latency, or resource requirements for these AI models. This could impact infrastructure planning.
    -   Affected Pages: "Core Principles", "Performance & Reliability"
    -   Severity: Medium
-   **Category: Missing Clarity**
    -   Description: "Background processing system (Celery / worker threads / async queue)". While options are given, there's no guidance on when to choose one over the other, or if there's a default/preferred technology stack.
    -   Affected Pages: "Internal Processing (Python Side)"
    -   Severity: Medium

## PERSONA INSIGHTS

### New Joiner
-   **Focus On:**
    -   The "Core Principles" to understand the fundamental philosophy.
    -   The "Execution Model (ASYNC)" to grasp the job-based, non-blocking nature.
    -   The basic flow: `StartExecution` gives `jobId`, then `GetExecutionResult` fetches status/output.
    -   The "Do NOT" and "You MUST" lists for quick compliance checks.
-   **Safe to Ignore:**
    -   Deep dives into gRPC `.proto` syntax details (focus on the concepts).
    -   Specific error codes beyond the general idea of "proper error handling."
    -   Detailed performance tuning strategies initially.
-   **Watch Out For:**
    -   The strictness of the contract and the asynchronous nature – don't try to make `StartExecution` block!
    -   Security requirements like mTLS and authorization are mandatory from day one.

### Business Stakeholder
-   **Focus On:**
    -   The "Summary" and "Executive Overview" for the high-level purpose and benefits (high-scale, async AI processing).
    -   The "Core Principles" to understand what the agents *do* and *don't* do (e.g., no business logic).
    -   The "Execution Model" to understand the job-based interaction and why results aren't immediate.
    -   "Output Expectations" to know what structured data to expect.
-   **Safe to Ignore:**
    -   Internal implementation details of background workers or result storage.
    -   Specific gRPC message structures or error codes.
    -   Detailed security implementation (focus on the fact that it *is* secure).
-   **Watch Out For:**
    -   Any deviation from the "no business logic" rule, as this impacts architectural boundaries.
    -   The importance of contract adherence for system stability and integration.

### QA / Testing
-   **Focus On:**
    -   The "Execution Model (ASYNC)" and "Internal Processing Flow" to understand the full lifecycle of a job.
    -   "gRPC Contract (Example)" to verify request/response structures.
    -   "Error Handling" for expected gRPC status codes and meaningful messages.
    -   "Security Requirements" for mTLS, authorization token validation, and input validation.
    -   "Observability" to ensure logs are present for tracing.
    -   "Performance & Reliability" for timeout handling and job persistence.
-   **Safe to Ignore:**
    -   The specific choice of background worker technology (Celery vs. threads) unless testing worker-specific behaviors.
    -   Deep internal architectural decisions not exposed via gRPC.
-   **Watch Out For:**
    -   Edge cases: invalid input, missing authorization, long-running jobs, jobs failing mid-process, concurrent requests.
    -   Consistency of `jobId` and `DeepSpeciResponse` status/output.
    -   Ensuring non-blocking behavior of `StartExecution`.
    -   Correct cleanup of old jobs.

### Developer / Architect
-   **Focus On:**
    -   **Everything.** This document is a blueprint.
    -   "Core Principles" and "Implementation Rules" for foundational design decisions.
    -   "Execution Model (ASYNC)" and "Internal Processing" for the full technical implementation details (background worker, result storage, non-blocking handlers).
    -   "gRPC Contract (Example)" for strict `.proto` adherence.
    -   "Security Requirements" (mTLS, auth validation, network placement) for secure architecture.
    -   "Error Handling" for robust fault tolerance.
    -   "Performance & Reliability" for scalable and stable design.
    -   "Observability" for effective monitoring and debugging.
-   **Safe

---

## 📊 Mermaid Diagrams

### Process: Asynchronous AI Job Execution

```mermaid
mindmap
  root((Python AI Agent System))
    Core Principles
      Strict .proto adherence
      Contract-first development
      No request/response changes without versioning
      No business logic (tenant validation, auth, pipelines)
      Focus on: Input processing, AI execution, Structured output
    ⚙️ Execution Model (ASYNC - MANDATORY)
      Job-based asynchronous gRPC pattern
      Do NOT: Blocking Execute RPC
      MUST Implement:
        StartExecution RPC
          Accept request
          Validate input
          Push job to background worker
          Return immediately with jobId
        GetExecutionResult RPC
          Accept jobId
          Return: status (IN_PROGRESS|COMPLETED|FAILED), output (if COMPLETED), message (optional)
    Internal Processing (Python Side)
      Background processing system (Celery/worker threads/async queue)
      Result storage (Redis/DB/in-memory with lifecycle)
      Flow: StartExecution --> Queue --> Worker --> Process AI --> Store Result
      Flow: GetExecutionResult --> Fetch stored result
    gRPC Contract (Example)
      Service: DeepSpeciService
      RPCs: StartExecution, GetExecutionResult
      Messages: DeepSpeciRequest, JobResponse, JobRequest, DeepSpeciResponse
    Security Requirements (STRICT)
      Enable mTLS (Mutual TLS)
      Validate Authorization metadata (Bearer token)
      Never trust incoming input (validate payload)
      Run services only in: Private network / VPC / Kubernetes internal
      Do NOT expose gRPC service publicly
    Implementation Rules
      One gRPC service per agent
      Responses strictly match .proto
      Do NOT return dynamic/unstructured JSON
      Ensure: Non-blocking gRPC handlers, Background processing for long tasks
    Error Handling
      Use proper gRPC status codes: INVALID_ARGUMENT, INTERNAL, UNAVAILABLE
      Return meaningful message in response
      Do NOT expose sensitive internal errors
    ⚡ Performance & Reliability
      Avoid blocking operations in gRPC handlers
      Background workers handle heavy processing
      Implement timeout handling internally
      Ensure job result persistence until fetched
      Clean up old jobs periodically (TTL/retention)
    Observability (MANDATORY)
      Log for every request: executionId, tenantId, jobId, requestId
      Logs must help trace: Node --> gRPC --> Worker --> Result
    Constraints
      Do NOT expose internal implementation details
      Disable gRPC reflection in production
      Do NOT include unnecessary/verbose data in response
      Output must be clean, structured, predictable
    Output Expectations
      Always return structured data (as per proto)
      Ensure consistent format across all responses
      No randomness in keys/structure
```

### Flow Diagram: Asynchronous AI Job Execution Flow

```mermaid
graph TD
    subgraph Node.js Orchestrator
        A[Call StartExecution RPC] --> B{DeepSpeciRequest}
    end

    subgraph Python AI Agent
        subgraph gRPC Handler
            C[StartExecution Handler] --> D{Validate Input}
            D -- Invalid --> E[Return INVALID_ARGUMENT]
            D -- Valid --> F[Push Job to Background Queue]
            F --> G[Return JobResponse (jobId)]
        end

        subgraph Asynchronous Processing
            H[Background Worker Queue]
            F --> H
            H --> I[Worker Picks Up Job]
            I --> J[Process AI Logic]
            J --> K[Store Result (Status, Output) in Storage]
        end

        subgraph gRPC Handler
            L[GetExecutionResult Handler] --> M{Fetch Result from Storage}
            M --> N{Job Status?}
            N -- IN_PROGRESS --> O[Return DeepSpeciResponse (IN_PROGRESS)]
            N -- COMPLETED --> P[Return DeepSpeciResponse (COMPLETED, Output)]
            N -- FAILED --> Q[Return DeepSpeciResponse (FAILED, Message)]
        end
    end

    G --> R[Orchestrator Receives jobId]
    R --> S[Orchestrator Polls GetExecutionResult RPC]
    S --> L
    O --> S
    P --> T[Orchestrator Receives Final Result]
    Q --> T
```

### BPMN Diagram: Node.js Orchestrator & Python Agent Interaction

```mermaid
bpmn-flowchart
  participant "Node.js Orchestrator" as Orchestrator
  participant "Python AI Agent" as Agent

  pool Orchestrator
    startEvent(start, "Start AI Job")
    task(callStart, "Call StartExecution RPC")
    send(req, "DeepSpeciRequest", Agent)
    receive(jobIdResp, "JobResponse (jobId)", Agent)
    task(storeJobId, "Store Job ID")
    exclusiveGateway(checkStatus, "Check Job Status")
    task(callGetResult, "Call GetExecutionResult RPC")
    send(jobReq, "JobRequest (jobId)", Agent)
    receive(aiResp, "DeepSpeciResponse", Agent)
    exclusiveGateway(isCompleted, "Is Job Completed?")
    isCompleted -- No --> checkStatus
    isCompleted -- Yes --> task(processResult, "Process AI Result")
    endEvent(end, "End AI Job")

  pool Agent
    lane "gRPC Handler" as GRPCHandler
      receive(startReq, "DeepSpeciRequest", Orchestrator)
      task(validateInput, "Validate Input")
      exclusiveGateway(inputValid, "Input Valid?")
      inputValid -- No --> task(returnInvalid, "Return INVALID_ARGUMENT")
      inputValid -- Yes --> task(pushToQueue, "Push Job to Background Queue")
      send(jobIdRes, "JobResponse (jobId)", Orchestrator)
      receive(getResultReq, "JobRequest (jobId)", Orchestrator)
      task(fetchResult, "Fetch Result from Storage")
      exclusiveGateway(resultStatus, "Result Status?")
      resultStatus -- IN_PROGRESS --> task(returnInProgress, "Return IN_PROGRESS")
      resultStatus -- COMPLETED --> task(returnCompleted, "Return COMPLETED with Output")
      resultStatus -- FAILED --> task(returnFailed, "Return FAILED with Message")
      send(aiRes, "DeepSpeciResponse", Orchestrator)
    lane "Background Worker" as Worker
      task(pickJob, "Pick Job from Queue")
      task(processAI, "Process AI Logic")
      task(storeResult, "Store Result in Storage")

  start -- callStart
  callStart --> req
  req --> startReq
  startReq --> validateInput
  validateInput --> inputValid
  inputValid --> returnInvalid
  inputValid --> pushToQueue
  pushToQueue --> jobIdRes
  jobIdRes --> jobIdResp
  jobIdResp --> storeJobId
  storeJobId --> checkStatus
  checkStatus --> callGetResult
  callGetResult --> jobReq
  jobReq --> getResultReq
  getResultReq --> fetchResult
  fetchResult --> resultStatus
  resultStatus --> returnInProgress
  resultStatus --> returnCompleted
  resultStatus --> returnFailed
  returnInProgress --> aiRes
  returnCompleted --> aiRes
  returnFailed --> aiRes
  aiRes --> aiResp
  aiResp --> isCompleted
  isCompleted --> processResult
  processResult --> end

  pushToQueue -.- H(Queue)
  H --> pickJob
  pickJob --> processAI
  processAI --> storeResult
  storeResult -.- K(Result Storage)
  K --> fetchResult
```


---


## 💡 Key Recommendations

1. Review identified knowledge gaps with domain stakeholders.

---

> *"Transform documentation into consumable, navigable knowledge — think like a Knowledge Architect, not a note-taker."*

**Quality Assurance:** All knowledge artifacts derived from source documentation with explicit gap identification.