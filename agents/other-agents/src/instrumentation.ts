/**
 * Next.js Instrumentation — runs once before any route modules are loaded.
 * This is the correct place to load environment variables for App Router.
 * https://nextjs.org/docs/app/building-your-application/optimizing/instrumentation
 */

export async function register() {
  // Only run on the server (Node.js runtime), not in the Edge runtime
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const path = await import('path');
    const { config: dotenvConfig } = await import('dotenv');

    // Load shared agents/.env — two levels up from src/
    const envPath = path.resolve(process.cwd(), '..', '.env');
    const result = dotenvConfig({ path: envPath });

    if (result.error) {
      console.warn('[instrumentation] Could not load agents/.env:', result.error.message);
    } else {
      console.log('[instrumentation] Loaded shared agents/.env from:', envPath);
    }
  }
}
