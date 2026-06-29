import "dotenv/config";
import { setGlobalDispatcher, Agent } from "undici";
import { app } from "./app.js";
import { appConfig } from "./config/index.js";
import { logger } from "./core/logger/index.js";

// undici's default bodyTimeout is 300 s, which kills slow KB uploads that
// run LLM normalisation. Setting it to 0 (no timeout) globally is safe
// because every sensitive call already uses an AbortController signal.
setGlobalDispatcher(new Agent({ bodyTimeout: 0, headersTimeout: 0 }));

function startExpressServer() {
  app.listen(appConfig.port, () => {
    logger.info(`Server running on http://localhost:${appConfig.port}`);
    logger.info(`Environment: ${appConfig.nodeEnv}`);
  });
}

startExpressServer();
