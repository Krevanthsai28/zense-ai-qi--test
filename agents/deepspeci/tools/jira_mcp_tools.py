"""
Jira integration tools.

Supports two modes:
1. Direct Jira REST API (requires JIRA_EMAIL + JIRA_API_TOKEN in .env)
2. Atlassian Rovo MCP server (requires MCP_SERVER_URL in .env)

Direct REST API is used by default when credentials are available,
as it is the most reliable approach. MCP is attempted as a fallback.
"""

import httpx
import json
from config.settings import MCP_SERVER_URL, JIRA_SERVER, JIRA_EMAIL, JIRA_API_TOKEN


# ── Direct Jira REST API ────────────────────────────────────────

def _jira_rest_call(jira_server: str, path: str, method: str = "GET",
                    body: dict = None) -> dict:
    """Call the Jira REST API directly with Basic Auth (email + API token)."""
    email = JIRA_EMAIL
    token = JIRA_API_TOKEN

    if not jira_server:
        print("[Jira REST] Error: JIRA_SERVER not configured")
        return {"error": "Jira server URL is not configured. Set JIRA_SERVER in .env or enter it in the UI."}
    if not email or not token:
        print("[Jira REST] Error: JIRA_EMAIL or JIRA_API_TOKEN not configured")
        return {"error": "Jira credentials not configured. Set JIRA_EMAIL and JIRA_API_TOKEN in .env."}

    url = f"{jira_server.rstrip('/')}/rest/api/3/{path.lstrip('/')}"
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    auth = (email, token)
    print(f"[Jira REST] {method} {path}")

    try:
        with httpx.Client(timeout=30.0) as client:
            if method == "GET":
                resp = client.get(url, headers=headers, auth=auth)
            elif method == "POST":
                resp = client.post(url, headers=headers, auth=auth, json=body or {})
            elif method == "PUT":
                resp = client.put(url, headers=headers, auth=auth, json=body or {})
            else:
                return {"error": f"Unsupported HTTP method: {method}"}

            print(f"[Jira REST] Response status={resp.status_code}")
            if resp.status_code in (200, 201, 204):
                if resp.status_code == 204:
                    return {"status": "success"}
                return resp.json()
            error_msg = f"Jira API returned {resp.status_code}: {resp.text[:500]}"
            print(f"[Jira REST] Error: {error_msg}")
            return {"error": error_msg}
    except httpx.ConnectError:
        error_msg = f"Could not connect to Jira at {jira_server}. Check your JIRA_SERVER URL."
        print(f"[Jira REST] {error_msg}")
        return {"error": error_msg}
    except Exception as e:
        error_msg = f"Jira API call failed: {str(e)}"
        print(f"[Jira REST] {error_msg}")
        return {"error": error_msg}


# ── MCP fallback ────────────────────────────────────────────────

def _mcp_call(action: str, params: dict, mcp_url: str = None) -> dict:
    """Send an action to the Atlassian Rovo MCP server via JSON-RPC."""
    url = mcp_url or MCP_SERVER_URL
    if not url:
        return {"error": "MCP_SERVER_URL is not configured."}

    payload = {
        "jsonrpc": "2.0",
        "method": "tools/call",
        "params": {
            "name": action,
            "arguments": params,
        },
        "id": 1,
    }
    try:
        with httpx.Client(timeout=30.0) as client:
            resp = client.post(url, json=payload, headers={"Content-Type": "application/json"})
            if resp.status_code == 200:
                data = resp.json()
                if "result" in data:
                    return data["result"]
                if "error" in data:
                    return {"error": f"MCP error: {data['error']}"}
                return data
            return {"error": f"MCP server returned {resp.status_code}: {resp.text[:500]}"}
    except httpx.ConnectError:
        return {"error": f"Could not connect to MCP server at {url}. Check your MCP_SERVER_URL."}
    except Exception as e:
        return {"error": f"MCP call failed: {str(e)}"}


# ── Public API (used by backend routes) ─────────────────────────

def fetch_issue(issue_key: str) -> dict:
    """Fetch a Jira issue. Tries REST API first, then MCP fallback."""
    server = JIRA_SERVER
    print(f"[Jira] fetch_issue({issue_key}) — server={server or '(not set)'}")

    # Try direct REST API when credentials are available
    if JIRA_EMAIL and JIRA_API_TOKEN and server:
        result = _jira_rest_call(server, f"issue/{issue_key}")
        if "error" not in result:
            # Flatten to useful fields
            fields = result.get("fields", {})
            summary = fields.get("summary", "")
            description = _extract_adf_text(fields.get("description"))
            print(f"[Jira] Fetched {issue_key}: summary={summary[:80]}, desc_len={len(description)}")
            return {
                "issue_id": result.get("key", issue_key),
                "key": result.get("key", issue_key),
                "summary": summary,
                "description": description,
                "status": (fields.get("status") or {}).get("name", ""),
                "issue_type": (fields.get("issuetype") or {}).get("name", ""),
                "source": "jira_rest_api",
            }
        # If REST fails, fall through to MCP
        rest_error = result["error"]
        print(f"[Jira] REST failed for {issue_key}, trying MCP fallback: {rest_error}")
    else:
        rest_error = None

    # MCP fallback
    mcp_result = _mcp_call("jira.get_issue", {"issue_key": issue_key, "server": server})
    if "error" not in mcp_result:
        mcp_result["source"] = "mcp"
        mcp_result["issue_id"] = mcp_result.get("key", issue_key)
        print(f"[Jira] Fetched {issue_key} via MCP: summary={mcp_result.get('summary', '')[:80]}")
        return mcp_result

    # Both failed — return the most informative error
    if rest_error:
        print(f"[Jira] Both REST and MCP failed for {issue_key}")
        return {"error": f"REST API: {rest_error} | MCP: {mcp_result['error']}"}
    return mcp_result


def create_issue(project_key: str, summary: str, description: str,
                 issue_type: str = "Story") -> dict:
    """Create a Jira issue. Tries REST API first, then MCP fallback."""
    server = JIRA_SERVER

    if JIRA_EMAIL and JIRA_API_TOKEN and server:
        adf_blocks = _build_adf_blocks(description)
        print(f"[Jira] Creating issue: desc_len={len(description)}, adf_blocks={len(adf_blocks)}")
        body = {
            "fields": {
                "project": {"key": project_key},
                "summary": summary,
                "description": {
                    "type": "doc",
                    "version": 1,
                    "content": adf_blocks
                },
                "issuetype": {"name": issue_type},
            }
        }
        result = _jira_rest_call(server, "issue", method="POST", body=body)
        if "error" not in result:
            return {"key": result.get("key", ""), "status": "created", "source": "jira_rest_api"}

    return _mcp_call("jira.create_issue", {
        "project_key": project_key, "summary": summary,
        "description": description, "issue_type": issue_type, "server": server,
    })


def update_issue(issue_key: str, summary: str = None, description: str = None) -> dict:
    """Update an existing Jira issue. Tries REST API first, then MCP fallback.

    Only updates fields that are provided (non-None).
    """
    server = JIRA_SERVER
    print(f"[Jira] update_issue({issue_key}) — server={server or '(not set)'}")

    if not issue_key:
        return {"error": "issue_key is required for update"}

    if JIRA_EMAIL and JIRA_API_TOKEN and server:
        fields = {}
        if summary is not None:
            fields["summary"] = summary
        if description is not None:
            adf_blocks = _build_adf_blocks(description)
            fields["description"] = {
                "type": "doc",
                "version": 1,
                "content": adf_blocks,
            }

        if not fields:
            return {"error": "No fields to update"}

        body = {"fields": fields}
        print(f"[Jira] Updating {issue_key}: fields={list(fields.keys())}")
        result = _jira_rest_call(server, f"issue/{issue_key}", method="PUT", body=body)
        if "error" not in result:
            return {"key": issue_key, "status": "updated", "source": "jira_rest_api"}
        rest_error = result["error"]
        print(f"[Jira] REST update failed for {issue_key}: {rest_error}")
    else:
        rest_error = None

    # MCP fallback
    mcp_params = {"issue_key": issue_key, "server": server}
    if summary is not None:
        mcp_params["summary"] = summary
    if description is not None:
        mcp_params["description"] = description
    mcp_result = _mcp_call("jira.update_issue", mcp_params)
    if "error" not in mcp_result:
        return {"key": issue_key, "status": "updated", "source": "mcp"}

    if rest_error:
        return {"error": f"REST API: {rest_error} | MCP: {mcp_result['error']}"}
    return mcp_result


def push_to_jira(data: dict, issue_id: str = None, mode: str = None) -> dict:
    """Unified push function: UPDATE existing issue or CREATE new one.

    Args:
        data: Dict with 'project_key', 'summary', 'description', 'issue_type'.
        issue_id: Existing issue key (e.g. 'ZQ-23') for updates.
        mode: 'UPDATE' or 'CREATE'. If None, inferred from issue_id.

    Returns:
        Dict with 'key', 'status', 'source' on success, or 'error' on failure.
    """
    # Infer mode if not provided
    if mode is None:
        mode = "UPDATE" if issue_id else "CREATE"

    summary = data.get("summary", "")
    description = data.get("description", "")

    if mode == "UPDATE":
        if not issue_id:
            return {"error": "Cannot UPDATE without issue_id"}
        print(f"[Jira] push_to_jira: UPDATE {issue_id}")
        result = update_issue(issue_key=issue_id, summary=summary or None,
                              description=description or None)
        # Do NOT fallback to CREATE on update failure
        return result
    elif mode == "CREATE":
        project_key = data.get("project_key", "")
        issue_type = data.get("issue_type", "Story")
        if not project_key:
            return {"error": "project_key is required for CREATE"}
        if not summary:
            return {"error": "summary is required for CREATE"}
        print(f"[Jira] push_to_jira: CREATE in {project_key}")
        return create_issue(project_key=project_key, summary=summary,
                           description=description, issue_type=issue_type)
    else:
        return {"error": f"Invalid mode: {mode}. Use 'UPDATE' or 'CREATE'."}


def _build_adf_blocks(description: str) -> list:
    """Build ADF content blocks from a plain text description."""
    adf_blocks = []
    for line in description.split("\n"):
        adf_blocks.append({
            "type": "paragraph",
            "content": [{"type": "text", "text": line}] if line.strip() else []
        })
    if not adf_blocks:
        adf_blocks = [{"type": "paragraph", "content": [{"type": "text", "text": description}]}]
    return adf_blocks


def test_connection() -> dict:
    """Test connectivity to Jira."""
    server = JIRA_SERVER

    if JIRA_EMAIL and JIRA_API_TOKEN and server:
        result = _jira_rest_call(server, "myself")
        if "error" not in result:
            return {
                "connected": True,
                "user": result.get("displayName", result.get("emailAddress", "unknown")),
                "server": server,
                "method": "rest_api",
            }
        return {"connected": False, "error": result["error"], "method": "rest_api"}

    # No credentials — try MCP
    mcp_result = _mcp_call("ping", {})
    if "error" not in mcp_result:
        return {"connected": True, "server": MCP_SERVER_URL, "method": "mcp"}
    return {"connected": False, "error": mcp_result["error"], "method": "mcp"}


def _extract_adf_text(adf) -> str:
    """Extract plain text from Atlassian Document Format (ADF).

    Recursively walks the full ADF tree so nested content (bullet lists,
    ordered lists, headings, tables, panels, etc.) is captured.
    """
    if not adf or not isinstance(adf, dict):
        return str(adf or "")

    def _walk(node: dict) -> str:
        """Recursively extract text from an ADF node."""
        node_type = node.get("type", "")

        # Leaf: text node
        if node_type == "text":
            return node.get("text", "")

        # Leaf: hard break
        if node_type == "hardBreak":
            return "\n"

        children = node.get("content", [])
        if not children:
            return ""

        # Container nodes — join children, then add structure
        child_texts = [_walk(c) for c in children]

        if node_type == "paragraph":
            return "".join(child_texts)
        if node_type == "heading":
            return "".join(child_texts)
        if node_type == "listItem":
            return "- " + "".join(child_texts)
        if node_type in ("bulletList", "orderedList"):
            return "\n".join(child_texts)
        if node_type == "blockquote":
            return "> " + "\n> ".join(child_texts)
        if node_type == "codeBlock":
            return "".join(child_texts)
        if node_type == "tableCell" or node_type == "tableHeader":
            return "".join(child_texts)
        if node_type == "tableRow":
            return " | ".join(child_texts)
        if node_type == "table":
            return "\n".join(child_texts)
        # panel, expand, mediaSingle, etc. — just recurse
        return "".join(child_texts)

    blocks = adf.get("content", [])
    parts = [_walk(block) for block in blocks]
    # Filter empty, join with newlines
    return "\n".join(p for p in parts if p.strip())
