from __future__ import annotations

import unittest

from security_framework.agent_schemas import (
    load_agent_input_schema,
    load_agent_output_contract,
    load_agent_output_schema,
    load_agent_prompt_output_schema,
)
from security_framework.constants import AGENT_ORDER


class AgentSchemaLoaderTests(unittest.TestCase):
    def test_all_agents_have_input_and_output_schema_files(self) -> None:
        for agent_id in AGENT_ORDER:
            input_schema = load_agent_input_schema(agent_id)
            output_schema = load_agent_output_schema(agent_id)
            self.assertEqual(input_schema.get("agent_id"), agent_id)
            self.assertEqual(output_schema.get("agent_id"), agent_id)

    def test_output_contract_and_prompt_schema_are_available(self) -> None:
        for agent_id in AGENT_ORDER:
            output_contract = load_agent_output_contract(agent_id)
            prompt_schema = load_agent_prompt_output_schema(agent_id)
            self.assertIsInstance(output_contract, dict)
            self.assertIsInstance(prompt_schema, dict)
            self.assertIn("findings", prompt_schema)

    def test_security_strategy_schema_includes_validation_rules(self) -> None:
        strategy_schema = load_agent_output_schema("security_strategy")
        validation = strategy_schema.get("validation", {})
        self.assertIsInstance(validation, dict)
        self.assertGreaterEqual(len(validation.get("strategy_required_keys", [])), 10)
        self.assertGreaterEqual(len(validation.get("test_plan_required_keys", [])), 10)


if __name__ == "__main__":
    unittest.main()
