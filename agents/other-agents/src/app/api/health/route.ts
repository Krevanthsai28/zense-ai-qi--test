import { NextResponse } from 'next/server';
import { generateWithGemini, GOOGLE_CONFIG } from '@/infrastructure/llm/gemini';
import { generateWithOpenAI, OPENAI_CONFIG } from '@/infrastructure/llm/openai';

export async function GET() {
  const provider = process.env.LLM_PROVIDER || 'google';
  
  // Check based on configured provider
  if (provider === 'openai') {
    const hasApiKey = !!process.env.OPENAI_API_KEY;
    
    if (!hasApiKey) {
      return NextResponse.json(
        { 
          status: 'error', 
          message: 'OpenAI API key not configured',
          api: 'none'
        },
        { status: 500 }
      );
    }

    try {
      const testResponse = await generateWithOpenAI(
        "Respond with exactly: 'OpenAI API is working'",
        { enhancePrompt: false }
      );

      return NextResponse.json({
        status: 'ok',
        message: 'Multi-Agent Orchestration System is ready',
        api: 'OpenAI API',
        model: OPENAI_CONFIG.model,
        testResponse: testResponse.trim(),
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      return NextResponse.json(
        { 
          status: 'error', 
          message: 'OpenAI API connection failed',
          api: 'OpenAI API (Failed)',
          error: error instanceof Error ? error.message : 'Unknown error',
          timestamp: new Date().toISOString()
        },
        { status: 500 }
      );
    }
  }
  
  // Default: Google/Gemini
  const hasApiKey = !!process.env.GOOGLE_API_KEY;

  if (!hasApiKey) {
    return NextResponse.json(
      { 
        status: 'error', 
        message: 'Google API key not configured',
        api: 'none'
      },
      { status: 500 }
    );
  }

  try {
    const testResponse = await generateWithGemini(
      "You are a helpful assistant.",
      "Respond with exactly: 'Real Gemini API is working'"
    );

    return NextResponse.json({
      status: 'ok',
      message: 'Multi-Agent Orchestration System is ready',
      api: 'Real Gemini API',
      model: GOOGLE_CONFIG.model,
      testResponse: testResponse.trim(),
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    return NextResponse.json(
      { 
        status: 'error', 
        message: 'Real Gemini API connection failed',
        api: 'Gemini API (Failed)',
        error: error instanceof Error ? error.message : 'Unknown error',
        timestamp: new Date().toISOString()
      },
      { status: 500 }
    );
  }
}