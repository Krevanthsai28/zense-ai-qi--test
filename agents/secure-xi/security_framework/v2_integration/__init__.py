"""
security_framework/v2_integration
----------------------------------
Ports of the Security_V2.0 concrete agents (FuzzingAgent, CVEAgent,
RemediationAgent) into the SecureXi package namespace.

These modules are intentional copies of the V2.0 codebase with only
import paths adjusted. No logic has been changed.  The adapter agents
in ``security_framework/agents/v2_*.py`` wrap these into the standard
SecurityAgent interface used by the SecureXi orchestrator.
"""
