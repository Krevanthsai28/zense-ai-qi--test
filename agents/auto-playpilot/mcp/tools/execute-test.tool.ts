import { exec } from "child_process";

export interface ExecuteTestPayload {
  /** "playwright" (default) or "maven-cucumber" */
  runner?: "playwright" | "maven-cucumber";

  // ---- Playwright options ----
  testFile?: string;
  configPath?: string;
  /** Run browser in headed (visible) mode */
  headed?: boolean;

  // ---- Maven / Cucumber options ----
  /** Cucumber tag expression passed as -Dcucumber.filter.tags="..." */
  tags?: string;
  /** Extra Maven -D system properties, e.g. { BROWSER: "chrome", HEADLESS: "true" } */
  mavenProps?: Record<string, string>;

  /** Working directory for the command (absolute path) */
  cwd?: string;
}

export function executeTest(payload: ExecuteTestPayload = {}): Promise<any> {
  const {
    runner = "playwright",
    testFile = "",
    configPath = "",
    headed = false,
    tags = "",
    mavenProps = {},
    cwd = process.cwd(),
  } = payload;

  let cmd: string;

  if (runner === "maven-cucumber") {
    // Build: mvn test [-Dcucumber.filter.tags="..."] [-DPROP=value ...]
    const tagFlag = tags ? `-Dcucumber.filter.tags="${tags}"` : "";
    const propFlags = Object.entries(mavenProps)
      .map(([k, v]) => `-D${k}="${v}"`)
      .join(" ");
    cmd = `mvn test ${tagFlag} ${propFlags}`.trim().replace(/\s+/g, " ");
  } else {
    // Default: npx playwright test
    const configFlag = configPath ? `--config="${configPath}"` : "";
    const testArg = testFile ? `"${testFile}"` : "";
    const headedFlag = headed ? "--headed" : "";
    cmd = `npx playwright test ${configFlag} ${testArg} ${headedFlag} --reporter=json`.trim().replace(/\s+/g, " ");
  }

  return new Promise((resolve) => {
    exec(cmd, { cwd, maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        resolve({ success: false, command: cmd, error: stderr, output: stdout });
      } else {
        resolve({ success: true, command: cmd, output: stdout });
      }
    });
  });
}