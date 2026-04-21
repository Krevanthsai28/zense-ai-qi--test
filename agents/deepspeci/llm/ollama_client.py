import requests
import json
import time
from config.model_config import OLLAMA_MODEL

OLLAMA_BASE_URL = "http://localhost:11434"

# Timeout tiers (seconds) — longer first attempt, shorter retries
_TIMEOUT_DEFAULT = 120
_TIMEOUT_RETRY = 90
_MAX_RETRIES = 1

# Default generation limits — overridden per-task via model_config
# Increased defaults to avoid truncation on complex generation tasks
_DEFAULT_NUM_PREDICT = 4096
_DEFAULT_NUM_CTX = 8192


def generate_response(
    prompt: str,
    model: str = None,
    temperature: float = 0.1,
    num_predict: int = None,
    num_ctx: int = None,
) -> str:
    """
    Call the local Ollama REST API to generate a response.
    Retries on timeout with a truncated prompt.
    """
    if model is None:
        model = OLLAMA_MODEL
        
    url = f"{OLLAMA_BASE_URL}/api/generate"
    effective_num_predict = num_predict or _DEFAULT_NUM_PREDICT
    effective_num_ctx = num_ctx or _DEFAULT_NUM_CTX

    print(f"   [ollama] Calling model={model}, prompt_len={len(prompt)}, num_predict={effective_num_predict}, num_ctx={effective_num_ctx}")

    for attempt in range(_MAX_RETRIES + 1):
        timeout = _TIMEOUT_DEFAULT if attempt == 0 else _TIMEOUT_RETRY
        payload = {
            "model": model,
            "prompt": prompt,
            "stream": False,
            "options": {
                "temperature": temperature,
                "top_p": 0.9,
                "num_predict": effective_num_predict,
                "num_ctx": effective_num_ctx,
            }
        }

        try:
            t0 = time.time()
            response = requests.post(url, json=payload, timeout=timeout)
            response.raise_for_status()
            elapsed = time.time() - t0
            data = response.json()
            resp_text = data.get("response", "")
            
            # Check for truncation via done_reason (Ollama's equivalent of finish_reason)
            done_reason = data.get("done_reason", "")
            if done_reason == "length":
                print(f"   [ollama] ⚠️ OUTPUT TRUNCATED (done_reason='length') - increase num_predict!")
            elif done_reason and done_reason != "stop":
                print(f"   [ollama] ⚠️ Unusual done_reason: {done_reason}")
            
            if not resp_text.strip():
                print(f"   [ollama] WARNING: Empty response from {model}")
                return f"Error: Ollama returned empty response"
            print(f"   [ollama] {model} responded in {elapsed:.1f}s — prompt_len={len(prompt)}, response_len={len(resp_text)}, done_reason={done_reason or 'ok'}")
            return resp_text
        except requests.exceptions.Timeout:
            if attempt < _MAX_RETRIES:
                print(f"   [ollama] Timeout on attempt {attempt+1}, retrying (same prompt, timeout={_TIMEOUT_RETRY}s)...")
            else:
                print(f"   [ollama] All {_MAX_RETRIES + 1} attempts timed out for model {model}")
                return f"Error: Ollama request timed out after {_MAX_RETRIES + 1} attempts"
        except requests.exceptions.RequestException as e:
            print(f"   [ollama] API Error: {e}")
            return f"Error communicating with Ollama: {str(e)}"
    return "Error: Ollama request failed"


def list_available_models() -> list:
    """List model names currently installed in Ollama."""
    try:
        response = requests.get(f"{OLLAMA_BASE_URL}/api/tags", timeout=10)
        response.raise_for_status()
        models = response.json().get("models", [])
        return [m.get("name", "") for m in models]
    except Exception as e:
        print(f"Could not list Ollama models: {e}")
        return []


def pull_model(model_name: str) -> bool:
    """Pull a model from Ollama registry. Blocks until complete."""
    print(f"[DeepSpeci] Pulling model '{model_name}' via ollama pull ...")
    try:
        response = requests.post(
            f"{OLLAMA_BASE_URL}/api/pull",
            json={"name": model_name, "stream": False},
            timeout=600,
        )
        response.raise_for_status()
        print(f"[DeepSpeci] Model '{model_name}' pulled successfully.")
        return True
    except Exception as e:
        print(f"[DeepSpeci] Failed to pull model '{model_name}': {e}")
        return False
