import { Page } from "@playwright/test";
import { GenericPage } from "./GenericPage";

// Re-export shared types so existing imports from this path keep working
export type {
  ElementSnapshot,
  FigmaTextTarget,
  ValidationTextTarget,
  VisibleTextElementSnapshot,
} from "./GenericPage";

export class ProductPage extends GenericPage {
  constructor(page: Page) {
    super(page);
  }
}
