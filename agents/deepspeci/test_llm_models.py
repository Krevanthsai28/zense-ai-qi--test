#!/usr/bin/env python3
"""Test script to validate all LLM models deployed in Azure AI Foundry.

Usage:
    cd agents/deepspeci
    source .venv/bin/activate
    python test_llm_models.py
"""

import os
import sys
from pathlib import Path

# Load environment
from dotenv import load_dotenv
load_dotenv(Path(__file__).parent.parent / ".env")

from llm.foundry_client import generate_response

# Test configuration
ENDPOINT = os.getenv("AZURE_OPENAI_ENDPOINT", "https://qi-labs-eastus2-resource.services.ai.azure.com")
API_KEY = os.getenv("AZURE_OPENAI_API_KEY", "")

TEST_PROMPT = "What is 2+2? Reply with just the number."

# Models to test (grouped by family)
MODELS_TO_TEST = {
    "Claude (Anthropic)": [
        "claude-sonnet-4-6",
        "claude-sonnet-4-5", 
        "claude-opus-4-6",
        "claude-haiku-4-5",
    ],
    "GPT (OpenAI)": [
        "gpt-5.4-mini",
        "gpt-5.4-nano",
        "gpt-4o",
    ],
    "Llama (Meta)": [
        "Llama-3.3-70B-Instruct",
        "Llama-3.1-70B-Instruct",
        "Llama-3.1-8B-Instruct",
    ],
    "Mistral": [
        "Mistral-Large-2",
        "Mistral-Small-3.1",
    ],
}


def test_model(model: str, endpoint: str, api_key: str) -> tuple[bool, str]:
    """Test a single model and return (success, message)."""
    try:
        response = generate_response(
            prompt=TEST_PROMPT,
            model=model,
            endpoint=endpoint,
            api_key=api_key,
            temperature=0.1,
            num_predict=50,
        )
        
        if response and not response.startswith("Error:"):
            return True, response.strip()[:100]
        else:
            return False, response[:100] if response else "(empty)"
    except Exception as e:
        return False, str(e)[:100]


def main():
    print("=" * 60)
    print("  Azure AI Foundry - LLM Model Validation")
    print("=" * 60)
    print(f"\n  Endpoint: {ENDPOINT}")
    print(f"  API Key:  {API_KEY[:8]}...{API_KEY[-4:]}" if len(API_KEY) > 12 else "  API Key: (not set)")
    print(f"  Prompt:   '{TEST_PROMPT}'")
    print()
    
    if not API_KEY:
        print("ERROR: AZURE_OPENAI_API_KEY not set in .env")
        sys.exit(1)
    
    results = {"passed": 0, "failed": 0, "errors": []}
    
    for family, models in MODELS_TO_TEST.items():
        print(f"\n┌─ {family} " + "─" * (55 - len(family)))
        
        for model in models:
            print(f"│  Testing: {model:<35}", end="", flush=True)
            
            success, message = test_model(model, ENDPOINT, API_KEY)
            
            if success:
                print(f"✅ OK")
                print(f"│           Response: {message}")
                results["passed"] += 1
            else:
                print(f"❌ FAIL")
                print(f"│           Error: {message}")
                results["failed"] += 1
                results["errors"].append((model, message))
        
        print("└" + "─" * 58)
    
    # Summary
    print("\n" + "=" * 60)
    print("  SUMMARY")
    print("=" * 60)
    print(f"  ✅ Passed: {results['passed']}")
    print(f"  ❌ Failed: {results['failed']}")
    
    if results["errors"]:
        print("\n  Failed models:")
        for model, error in results["errors"]:
            print(f"    - {model}: {error[:50]}...")
    
    print()
    return 0 if results["failed"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
