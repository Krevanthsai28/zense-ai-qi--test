import { chromium, Browser, Page } from "playwright";

interface LocatorInfo {
  tag: string;
  text?: string;
  id?: string;
  name?: string;
  className?: string;
  type?: string;
  placeholder?: string;
  ariaLabel?: string;
  dataTestId?: string;
  role?: string;
  href?: string;
  suggestedLocator: string;
  purpose: string;
}

interface ExtractedPage {
  url: string;
  title: string;
  forms: FormInfo[];
  buttons: LocatorInfo[];
  links: LocatorInfo[];
  inputs: LocatorInfo[];
  headings: LocatorInfo[];
  interactiveElements: LocatorInfo[];
}

interface FormInfo {
  id?: string;
  name?: string;
  action?: string;
  fields: LocatorInfo[];
  submitButton?: LocatorInfo;
}

interface LoginResult {
  success: boolean;
  afterLoginUrl?: string;
  afterLoginTitle?: string;
  error?: string;
}

/**
 * Extract all interactive elements and their best locators from a page
 */
export async function extractLocators(
  url: string,
  credentials?: { username: string; password: string }
): Promise<{ success: boolean; data?: ExtractedPage; error?: string }> {
  let browser: Browser | null = null;
  
  try {
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage();
    
    await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
    
    // If credentials provided, try to find and fill login form
    if (credentials?.username && credentials?.password) {
      await attemptLogin(page, credentials);
    }
    
    const pageData = await extractPageElements(page);
    
    return { success: true, data: pageData };
  } catch (err: any) {
    return { success: false, error: err.message };
  } finally {
    if (browser) await browser.close();
  }
}

/**
 * Attempt to login using provided credentials
 */
async function attemptLogin(
  page: Page,
  credentials: { username: string; password: string }
): Promise<LoginResult> {
  try {
    // Common selectors for username/email fields
    const usernameSelectors = [
      'input[type="email"]',
      'input[name="email"]',
      'input[name="username"]',
      'input[name="user"]',
      'input[id*="email"]',
      'input[id*="user"]',
      'input[placeholder*="email" i]',
      'input[placeholder*="user" i]',
    ];
    
    // Common selectors for password fields
    const passwordSelectors = [
      'input[type="password"]',
      'input[name="password"]',
      'input[id*="password"]',
    ];
    
    // Common selectors for login button
    const loginButtonSelectors = [
      'button[type="submit"]',
      'input[type="submit"]',
      'button:has-text("Login")',
      'button:has-text("Sign in")',
      'button:has-text("Log in")',
      '[data-testid*="login"]',
    ];
    
    // Find and fill username
    let usernameField = null;
    for (const selector of usernameSelectors) {
      const el = await page.$(selector);
      if (el && await el.isVisible()) {
        usernameField = el;
        break;
      }
    }
    
    // Find and fill password
    let passwordField = null;
    for (const selector of passwordSelectors) {
      const el = await page.$(selector);
      if (el && await el.isVisible()) {
        passwordField = el;
        break;
      }
    }
    
    if (usernameField && passwordField) {
      await usernameField.fill(credentials.username);
      await passwordField.fill(credentials.password);
      
      // Find and click login button
      for (const selector of loginButtonSelectors) {
        try {
          const btn = await page.$(selector);
          if (btn && await btn.isVisible()) {
            await btn.click();
            await page.waitForLoadState("networkidle", { timeout: 10000 });
            break;
          }
        } catch {
          // Continue trying other selectors
        }
      }
      
      return {
        success: true,
        afterLoginUrl: page.url(),
        afterLoginTitle: await page.title(),
      };
    }
    
    return { success: false, error: "Could not find login form" };
  } catch (err: any) {
    return { success: false, error: err.message };
  }
}

/**
 * Extract all interactive elements from the page
 */
async function extractPageElements(page: Page): Promise<ExtractedPage> {
  const url = page.url();
  const title = await page.title();
  
  // Extract buttons
  const buttons = await page.$$eval("button, input[type='submit'], input[type='button'], [role='button']", (elements: Element[]) =>
    elements.map((el: Element) => ({
      tag: el.tagName.toLowerCase(),
      text: el.textContent?.trim() || (el as HTMLInputElement).value || "",
      id: el.id || undefined,
      name: (el as HTMLInputElement).name || undefined,
      className: el.className || undefined,
      type: (el as HTMLInputElement).type || undefined,
      ariaLabel: el.getAttribute("aria-label") || undefined,
      dataTestId: el.getAttribute("data-testid") || el.getAttribute("data-test-id") || undefined,
      role: el.getAttribute("role") || undefined,
    }))
  );
  
  // Extract links
  const links = await page.$$eval("a[href]", (elements: Element[]) =>
    elements.map((el: Element) => ({
      tag: "a",
      text: el.textContent?.trim() || "",
      id: el.id || undefined,
      href: el.getAttribute("href") || undefined,
      ariaLabel: el.getAttribute("aria-label") || undefined,
      dataTestId: el.getAttribute("data-testid") || el.getAttribute("data-test-id") || undefined,
    }))
  );
  
  // Extract input fields
  const inputs = await page.$$eval("input, textarea, select", (elements: Element[]) =>
    elements.map((el: Element) => ({
      tag: el.tagName.toLowerCase(),
      id: el.id || undefined,
      name: (el as HTMLInputElement).name || undefined,
      type: (el as HTMLInputElement).type || undefined,
      placeholder: (el as HTMLInputElement).placeholder || undefined,
      ariaLabel: el.getAttribute("aria-label") || undefined,
      dataTestId: el.getAttribute("data-testid") || el.getAttribute("data-test-id") || undefined,
    }))
  );
  
  // Extract headings
  const headings = await page.$$eval("h1, h2, h3, h4, h5, h6", (elements: Element[]) =>
    elements.map((el: Element) => ({
      tag: el.tagName.toLowerCase(),
      text: el.textContent?.trim() || "",
      id: el.id || undefined,
    }))
  );
  
  // Extract forms
  const forms = await page.$$eval("form", (formElements: HTMLFormElement[]) =>
    formElements.map((form: HTMLFormElement) => ({
      id: form.id || undefined,
      name: form.name || undefined,
      action: form.action || undefined,
    }))
  );
  
  // Generate suggested locators
  const processedButtons = buttons.map((b: Record<string, unknown>) => ({
    ...b,
    suggestedLocator: generateLocator(b),
    purpose: inferPurpose(b),
  }));
  
  const processedLinks = links.map((l: Record<string, unknown>) => ({
    ...l,
    suggestedLocator: generateLocator(l),
    purpose: inferPurpose(l),
  }));
  
  const processedInputs = inputs.map((i: Record<string, unknown>) => ({
    ...i,
    suggestedLocator: generateLocator(i),
    purpose: inferPurpose(i),
  }));
  
  const processedHeadings = headings.map((h: Record<string, unknown>) => ({
    ...h,
    suggestedLocator: generateLocator(h),
    purpose: "heading",
  }));
  
  return {
    url,
    title,
    forms: forms.map((f: Record<string, unknown>) => ({ ...f, fields: [], submitButton: undefined })) as FormInfo[],
    buttons: processedButtons as LocatorInfo[],
    links: processedLinks as LocatorInfo[],
    inputs: processedInputs as LocatorInfo[],
    headings: processedHeadings as LocatorInfo[],
    interactiveElements: [
      ...processedButtons,
      ...processedInputs,
      ...processedLinks,
    ] as LocatorInfo[],
  };
}

/**
 * Generate the best Playwright locator for an element
 */
function generateLocator(el: Record<string, unknown>): string {
  // Priority: data-testid > id > role+name > placeholder > text
  if (el.dataTestId) {
    return `page.getByTestId('${el.dataTestId}')`;
  }
  
  if (el.id) {
    return `page.locator('#${el.id}')`;
  }
  
  if (el.role && el.text) {
    return `page.getByRole('${el.role}', { name: '${el.text}' })`;
  }
  
  if (el.ariaLabel) {
    return `page.getByLabel('${el.ariaLabel}')`;
  }
  
  if (el.placeholder) {
    return `page.getByPlaceholder('${el.placeholder}')`;
  }
  
  if (el.text) {
    if (el.tag === "button" || el.role === "button") {
      return `page.getByRole('button', { name: '${el.text}' })`;
    }
    if (el.tag === "a") {
      return `page.getByRole('link', { name: '${el.text}' })`;
    }
    return `page.getByText('${el.text}')`;
  }
  
  if (el.name) {
    return `page.locator('[name="${el.name}"]')`;
  }
  
  if (el.type) {
    return `page.locator('${el.tag}[type="${el.type}"]')`;
  }
  
  return `page.locator('${el.tag}')`;
}

/**
 * Infer the purpose of an element from its attributes
 */
function inferPurpose(el: Record<string, unknown>): string {
  const text = (String(el.text || "")).toLowerCase();
  const name = (String(el.name || "")).toLowerCase();
  const id = (String(el.id || "")).toLowerCase();
  const placeholder = (String(el.placeholder || "")).toLowerCase();
  const type = (String(el.type || "")).toLowerCase();
  const tag = String(el.tag || "");
  const role = String(el.role || "");
  
  // Login related
  if (text.includes("login") || text.includes("sign in") || id.includes("login")) {
    return "login-button";
  }
  if (type === "email" || name.includes("email") || placeholder.includes("email")) {
    return "email-input";
  }
  if (type === "password" || name.includes("password")) {
    return "password-input";
  }
  if (name.includes("user") || placeholder.includes("user")) {
    return "username-input";
  }
  
  // Submit
  if (type === "submit" || text.includes("submit")) {
    return "submit-button";
  }
  
  // Navigation
  if (tag === "a") {
    return "navigation-link";
  }
  
  // Form fields
  if (["input", "textarea", "select"].includes(tag)) {
    return "form-field";
  }
  
  // Button
  if (tag === "button" || role === "button") {
    return "action-button";
  }
  
  return "interactive-element";
}
