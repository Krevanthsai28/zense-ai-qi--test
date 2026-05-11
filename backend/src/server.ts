import "dotenv/config";
import { app } from "./app.js";
import { appConfig } from "./config/index.js";
import { logger } from "./core/logger/index.js";

function startExpressServer() {
  app.listen(appConfig.port, () => {
    logger.info(`Server running on http://localhost:${appConfig.port}`);
    logger.info(`Environment: ${appConfig.nodeEnv}`);
  });
}

startExpressServer();
