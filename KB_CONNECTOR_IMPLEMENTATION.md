# KB Connector Implementation Guide

## Overview

This implementation adds JIRA connector functionality to the Knowledge Base module, allowing users to:

1. Select an existing JIRA integration from the Integration settings
2. Fetch available JIRA projects from that integration
3. Create a connector that links the KB to a specific JIRA project
4. Manage multiple connectors for different projects

## Architecture

### Database Changes

**Added Model: `KBConnector`** (`backend/prisma/schema.prisma`)
- Tracks KB connectors linked to source integrations
- Fields:
  - `id`: Unique identifier
  - `tenantId`: Tenant ownership
  - `sourceConfigId`: FK to `TenantSourceConfig` (the Integration)
  - `name`: User-friendly name (e.g., "QA Team Jira")
  - `connectorType`: Type of connector ("jira", "confluence", etc.)
  - `isEnabled`: Enable/disable connector
  - `connectorConfig`: JSON config specific to connector type
  - `lastSyncAt`, `lastSyncStatus`, `lastSyncErrorMsg`: Sync metadata
  - `createdBy`: User who created connector

**Relations Added:**
- `Tenant.kbConnectors`: List of connectors for a tenant
- `User.createdKBConnectors`: Connectors created by a user
- `TenantSourceConfig.kbConnectors`: Connectors using this integration

### Backend Implementation

#### Prisma & Database (`backend/src/modules/kb/`)

**Files Created:**
1. **kb-connector.types.ts** - Type definitions
   - `ConnectorTypeCode` enum
   - `CreateKBConnectorInput`, `UpdateKBConnectorInput`
   - `KBConnectorDTO`, `ConnectorWithIntegrationDTO`
   - `JiraProjectRef` (JIRA project metadata)

2. **kb-connector.repository.ts** - Data access layer
   - CRUD operations for connectors
   - Queries by tenant, source config, type
   - Duplicate detection

3. **jira-integration.service.ts** - JIRA API integration
   - Fetches projects from JIRA using stored credentials
   - Decrypts API tokens from `TenantSourceConfig`
   - Handles Basic Auth for JIRA Cloud/Server
   - Tests connection validity

4. **kb-connector.service.ts** - Business logic
   - Create, read, update, delete connectors
   - Fetch JIRA projects for dropdowns
   - Validates source config belongs to tenant
   - Prevents duplicate connectors

5. **kb-connector.controller.ts** - HTTP handlers
   - REST endpoints for CRUD operations
   - JIRA project fetching endpoint
   - Error handling and validation

6. **kb-connector.routes.ts** - Route definitions
   - POST `/api/kb/connectors` - Create connector
   - GET `/api/kb/connectors` - List connectors
   - GET `/api/kb/connectors/:id` - Get single connector
   - PATCH `/api/kb/connectors/:id` - Update connector
   - DELETE `/api/kb/connectors/:id` - Delete connector
   - GET `/api/kb/connectors/jira/projects` - Fetch JIRA projects (with `sourceConfigId` query param)
   - GET `/api/kb/connectors/:id/jira/projects` - Fetch projects for existing connector

**Integration with KB Module:**
- Routes registered under `/api/kb/connectors` prefix in `kb.routes.ts`

### Frontend Implementation

#### Client Service (`frontend/src/modules/kb/services/kb-connector.client.ts`)

```typescript
kbConnectorService = {
  create(input): Promise<KBConnectorDTO>
  list(): Promise<KBConnectorDTO[]>
  getById(id): Promise<ConnectorWithIntegrationDTO>
  update(id, input): Promise<KBConnectorDTO>
  delete(id): Promise<void>
  fetchJiraProjects(sourceConfigId): Promise<JiraProjectRef[]>
  fetchJiraProjectsForConnector(connectorId): Promise<JiraProjectRef[]>
}
```

#### Components (`frontend/src/modules/kb/components/`)

1. **AddConnectorDialog.tsx** - Multi-step dialog
   - Step 1: Select JIRA integration from available sources
   - Step 2: Fetch available projects
   - Step 3: Name connector and select project
   - Handles loading states, errors, and validation

2. **KBConnectorsPage.tsx** - Management interface
   - Lists all connectors in a table
   - Shows connector name, type, status, last sync date
   - Delete functionality with confirmation
   - Loading and error states

#### Hooks (`frontend/src/modules/kb/hooks/`)

**useConnectors.ts**
- Fetches and caches connectors
- Provides refetch, delete operations
- Error handling and loading states

## User Flow

1. **User navigates to KB > Connectors**
   - Sees list of existing connectors (initially empty)

2. **Clicks "Add Connector" button**
   - AddConnectorDialog opens
   - Shows available JIRA integrations from Integration module

3. **Selects a JIRA integration**
   - Clicks "Next"
   - Backend fetches available JIRA projects using stored credentials
   - Dropdown populated with projects

4. **Names connector and selects project**
   - Enters connector name (e.g., "QA Team Jira")
   - Selects project from dropdown
   - Clicks "Create Connector"

5. **Connector created successfully**
   - Connector appears in the list
   - Can be managed, edited, or deleted

## Data Flow

```
Frontend                    Backend                     External
(React)                    (Express)                   (JIRA API)
  |                           |                           |
  | 1. Click Add Connector    |                           |
  |------------------------->|                           |
  |                        Fetch integrations              |
  |<----------------------|                                |
  | 2. Select Integration |                               |
  |------------------------->| 3. Fetch Projects         |
  |                        Decrypt credentials            |
  |                        Make auth request              |
  |--------------------------------------------redirect--->|
  |<---------return projects list---------return JSON------|
  | 4. Display Projects in Dropdown                       |
  |                                                        |
  | 5. Select Project & Create Connector                 |
  |------------------------->|                           |
  |                      Save to DB                       |
  |<----------------------|                                |
  | 6. Show Success & Refresh List                        |
```

## Security Considerations

1. **Credentials Management**
   - API tokens are encrypted at rest (AES-256-GCM)
   - Decryption happens server-side only
   - Frontend never sees raw credentials
   - Uses stored credentials from Integration module

2. **Tenant Isolation**
   - All queries filtered by `tenantId`
   - Connectors can only be accessed by their tenant

3. **Authentication**
   - All endpoints require valid JWT token
   - Basic Auth used for JIRA API calls

## API Response Examples

### Create Connector
```json
POST /api/kb/connectors
{
  "sourceConfigId": "uuid-123",
  "name": "QA Team Jira",
  "connectorType": "jira",
  "connectorConfig": { "projectKey": "QA" }
}

Response (201):
{
  "success": true,
  "data": {
    "id": "connector-uuid",
    "tenantId": "tenant-uuid",
    "sourceConfigId": "uuid-123",
    "name": "QA Team Jira",
    "connectorType": "jira",
    "isEnabled": true,
    "connectorConfig": { "projectKey": "QA" },
    "createdAt": "2024-01-15T10:30:00Z",
    "updatedAt": "2024-01-15T10:30:00Z"
  }
}
```

### Fetch JIRA Projects
```json
GET /api/kb/connectors/jira/projects?sourceConfigId=uuid-123

Response (200):
{
  "success": true,
  "data": [
    {
      "key": "QA",
      "id": "10000",
      "name": "QA Team",
      "projectTypeKey": "software"
    },
    {
      "key": "DEV",
      "id": "10001",
      "name": "Development",
      "projectTypeKey": "software"
    }
  ]
}
```

## Next Steps for Full Implementation

1. **Database Migration**
   - Run `npx prisma migrate dev --name add_kb_connectors`
   - This creates the `kb_connectors` table

2. **TypeScript Types**
   - Prisma will auto-generate types in `src/generated/prisma/`

3. **Integration with Knowledge Base Agent**
   - Update `agents/knowledge/` to use connectors
   - Implement connector-based ingestion
   - Add sync scheduling

4. **Frontend Route**
   - Add route `/kb/connectors` in Next.js routing

5. **Testing**
   - Add unit tests for services
   - Add integration tests for API endpoints
   - Test JIRA authentication flows

## Error Handling

### Backend Validation
- Missing required fields → 400 Bad Request
- Duplicate connectors → 400 Bad Request
- Source config not found → 404 Not Found
- Authorization failures → 401/403 Unauthorized
- JIRA API errors → 502 Bad Gateway

### Frontend Handling
- Network errors → User-friendly error messages
- Loading states → Spinners during API calls
- Validation → Form validation before submit
- Confirmations → Delete confirmation dialogs

## Environment Variables Required

Backend:
- `KNOWLEDGE_BASE_URL` - URL to Knowledge Base agent
- `ENCRYPTION_KEY` - For encrypting/decrypting credentials

Frontend:
- `NEXT_PUBLIC_API_BASE_URL` - Backend API URL (default: http://localhost:3001/api)
