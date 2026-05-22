import { Locator, Page } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import { BasePage } from "./BasePage";

export interface ElementSnapshot {
  tag: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  className?: string | null;
  ariaLabel?: string | null;
}

export interface FigmaTextTarget {
  name: string;
  text: string;
  figmaX: number;
  figmaY: number;
  figmaWidth: number;
  figmaHeight: number;
  locator: string;
}

export interface ValidationTextTarget extends FigmaTextTarget {
  expectedTag: string;
}

export interface VisibleTextElementSnapshot extends ElementSnapshot {
  name: string;
}

function collectFigmaTextNodes(node: any, acc: any[] = []): any[] {
  if (node.text && typeof node.text === "string" && node.text.trim().length > 1) {
    acc.push(node);
  }
  if (Array.isArray(node.children)) {
    node.children.forEach((child: any) => collectFigmaTextNodes(child, acc));
  }
  return acc;
}

// Name-based locator inference only — no hardcoded page-specific text literals
function buildLocatorForFigmaText(text: string, name: string): string {
  const nameLower = name.toLowerCase();
  if (nameLower.includes("button") || nameLower.includes("cta")) {
    return `getByRole('button', { name: '${text}', exact: true })`;
  }
  if (nameLower.includes("title") || nameLower.includes("heading")) {
    return `getByRole('heading', { name: '${text}' })`;
  }
  return `getByText('${text}', { exact: true })`;
}

/**
 * Generic page base for Figma-driven text validation.
 * No page-type assumptions — works for product, contact, landing, checkout, or any other layout.
 * FigmaGeneratedPage extends this class and overrides getExpectedTagForTextTarget()
 * and loadValidationTextTargets() with LLM-inferred, design-specific logic.
 */
export class GenericPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  static loadFigmaTextTargets(): FigmaTextTarget[] {
    const baselinePath = path.resolve("./baseline/figma-element-properties.json");
    if (!fs.existsSync(baselinePath)) {
      throw new Error(`Figma baseline not found: ${baselinePath}`);
    }
    const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf-8"));
    const textNodes = collectFigmaTextNodes(baseline.root);
    return textNodes.map((node: any) => ({
      name: node.name || "unknown",
      text: node.text.trim(),
      figmaX: node.x ?? 0,
      figmaY: node.y ?? 0,
      figmaWidth: node.width ?? 0,
      figmaHeight: node.height ?? 0,
      locator: buildLocatorForFigmaText(node.text.trim(), node.name || ""),
    }));
  }

  // Base fallback: name-based inference only. FigmaGeneratedPage overrides this
  // with LLM-inferred buttonTexts, headingTexts, and pricePattern.
  static getExpectedTagForTextTarget(
    target: Pick<FigmaTextTarget, "name" | "text">,
  ): string {
    const nameLower = target.name.toLowerCase();
    if (nameLower.includes("button") || nameLower.includes("cta")) {
      return "button";
    }
    if (nameLower.includes("title") || nameLower.includes("heading")) {
      return "h1";
    }
    return "div";
  }

  // Base fallback: returns all non-empty, non-duplicate text nodes with no
  // spatial filter. FigmaGeneratedPage overrides this with LLM-inferred bounds.
  static loadValidationTextTargets(): ValidationTextTarget[] {
    const seen = new Set<string>();
    return this.loadFigmaTextTargets()
      .filter(
        (target) => target.text.length > 2 && target.text.length < 120,
      )
      .filter((target) => {
        if (seen.has(target.text)) return false;
        seen.add(target.text);
        return true;
      })
      .map((target) => ({
        ...target,
        expectedTag: this.getExpectedTagForTextTarget(target),
      }));
  }

  resolveFigmaTextLocator(
    target: Pick<FigmaTextTarget, "name" | "text">,
  ): Locator {
    const expectedTag = (this.constructor as typeof GenericPage).getExpectedTagForTextTarget(target);
    if (expectedTag === "button") {
      return this.page.getByRole("button", { name: target.text, exact: true });
    }
    if (expectedTag === "h1") {
      return this.page.getByRole("heading", { name: target.text, exact: true });
    }
    return this.page.getByText(target.text, { exact: true });
  }

  async captureSnapshotForLocator(
    locator: Locator,
  ): Promise<ElementSnapshot | null> {
    const count = await locator.count().catch(() => 0);
    for (let index = 0; index < count; index += 1) {
      const candidate = locator.nth(index);
      if (!(await candidate.isVisible().catch(() => false))) {
        continue;
      }
      const boundingBox = await candidate.boundingBox().catch(() => null);
      if (!boundingBox) {
        continue;
      }
      const rawText =
        (await candidate
          .innerText()
          .catch(async () => await candidate.textContent())) || "";
      return {
        tag: await candidate.evaluate((el) => el.tagName.toLowerCase()),
        text: rawText,
        x: Number(boundingBox.x.toFixed(2)),
        y: Number(
          (boundingBox.y + (await this.page.evaluate(() => window.scrollY))).toFixed(2),
        ),
        width: Number(boundingBox.width.toFixed(2)),
        height: Number(boundingBox.height.toFixed(2)),
        className: await candidate.getAttribute("class"),
        ariaLabel: await candidate.getAttribute("aria-label"),
      };
    }
    return null;
  }
}
