import axios from 'axios';
import { LLMClient, LLMConfig, LLMMessage } from './LLMClient';

/**
 * Multi-provider LLM adapter. Mirrors the routing approach used by
 * deepspeci's `model_adapter.py` but kept lightweight (chat-completions
 * style endpoints only). The exact provider is chosen by config.
 */
export class MultiProviderLLMClient implements LLMClient {
  constructor(public readonly config: LLMConfig) {}

  async complete(messages: LLMMessage[]): Promise<string> {
    switch (this.config.provider) {
      case 'azure-openai':
        return this.callAzureOpenAI(messages);
      case 'openai':
        return this.callOpenAI(messages);
      case 'anthropic':
        return this.callAnthropic(messages);
      case 'google':
        return this.callGoogle(messages);
      case 'ollama':
        return this.callOllama(messages);
      case 'foundry':
        return this.callFoundry(messages);
      default:
        throw new Error(`Unsupported LLM provider: ${this.config.provider}`);
    }
  }

  async completeJson<T = unknown>(messages: LLMMessage[]): Promise<T> {
    // Append a strict JSON instruction to the last user message
    const enhanced = [...messages];
    enhanced.push({
      role: 'system',
      content:
        'Respond with ONLY valid JSON, no markdown fences, no commentary. If you cannot answer, return {"error": "..."}',
    });
    const raw = await this.complete(enhanced);
    return this.parseJson<T>(raw);
  }

  private parseJson<T>(raw: string): T {
    // Strip ```json ... ``` fences if the model added them anyway.
    const cleaned = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '')
      .trim();
    try {
      return JSON.parse(cleaned) as T;
    } catch (e) {
      throw new Error(`LLM returned non-JSON response: ${cleaned.slice(0, 200)}`);
    }
  }

  private getKey(): string {
    const envVar = this.config.apiKeyEnvVar;
    if (!envVar) return '';
    const key = process.env[envVar] || '';
    if (!key && this.config.provider !== 'ollama') {
      throw new Error(`LLM API key not found in env var "${envVar}"`);
    }
    return key;
  }

  // ── Providers ────────────────────────────────────────────────────────────

  private async callOpenAI(messages: LLMMessage[]): Promise<string> {
    const res = await axios.post(
      'https://api.openai.com/v1/chat/completions',
      {
        model: this.config.model,
        messages,
        temperature: this.config.temperature ?? 0.2,
        max_tokens: this.config.maxTokens ?? 2048,
      },
      { headers: { Authorization: `Bearer ${this.getKey()}` } },
    );
    return res.data.choices[0].message.content;
  }

  private async callAzureOpenAI(messages: LLMMessage[]): Promise<string> {
    if (!this.config.endpoint) throw new Error('Azure OpenAI requires endpoint');
    const deployment = this.config.deployment || this.config.model;
    const version = this.config.apiVersion || '2024-08-01-preview';
    const url = `${this.config.endpoint.replace(/\/$/, '')}/openai/deployments/${deployment}/chat/completions?api-version=${version}`;
    const res = await axios.post(
      url,
      {
        messages,
        temperature: this.config.temperature ?? 0.2,
        max_tokens: this.config.maxTokens ?? 2048,
      },
      { headers: { 'api-key': this.getKey() } },
    );
    return res.data.choices[0].message.content;
  }

  private async callAnthropic(messages: LLMMessage[]): Promise<string> {
    const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
    const rest = messages.filter((m) => m.role !== 'system');
    const res = await axios.post(
      'https://api.anthropic.com/v1/messages',
      {
        model: this.config.model,
        system,
        messages: rest,
        max_tokens: this.config.maxTokens ?? 2048,
        temperature: this.config.temperature ?? 0.2,
      },
      {
        headers: {
          'x-api-key': this.getKey(),
          'anthropic-version': '2023-06-01',
        },
      },
    );
    return res.data.content[0].text;
  }

  private async callGoogle(messages: LLMMessage[]): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.config.model}:generateContent?key=${this.getKey()}`;
    const contents = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const systemInstruction = messages.find((m) => m.role === 'system');
    const res = await axios.post(url, {
      contents,
      systemInstruction: systemInstruction ? { parts: [{ text: systemInstruction.content }] } : undefined,
      generationConfig: {
        temperature: this.config.temperature ?? 0.2,
        maxOutputTokens: this.config.maxTokens ?? 2048,
      },
    });
    return res.data.candidates[0].content.parts[0].text;
  }

  private async callOllama(messages: LLMMessage[]): Promise<string> {
    const endpoint = this.config.endpoint || 'http://localhost:11434';
    const res = await axios.post(`${endpoint}/api/chat`, {
      model: this.config.model,
      messages,
      stream: false,
      options: { temperature: this.config.temperature ?? 0.2 },
    });
    return res.data.message.content;
  }

  private async callFoundry(messages: LLMMessage[]): Promise<string> {
    if (!this.config.endpoint) throw new Error('Foundry requires endpoint');
    const version = this.config.apiVersion || '2024-05-01-preview';
    const url = `${this.config.endpoint.replace(/\/$/, '')}/chat/completions?api-version=${version}`;
    const res = await axios.post(
      url,
      {
        model: this.config.model,
        messages,
        temperature: this.config.temperature ?? 0.2,
        max_tokens: this.config.maxTokens ?? 2048,
      },
      { headers: { 'api-key': this.getKey() } },
    );
    return res.data.choices[0].message.content;
  }
}
