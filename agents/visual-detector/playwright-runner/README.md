# Playwright Visual Automation Framework

Production-ready Playwright automation framework for visual regression testing and UI validation against Figma designs using image comparison and element attribute verification.

## 📋 Overview

This framework provides:
- **Visual Regression Testing**: Compare UI screenshots against Figma design baselines
- **Figma Integration**: Automatic baseline image fetching from Figma API with intelligent caching
- **Element Validation**: Validate element properties, attributes, and text content
- **Deterministic Testing**: Fixed viewport, disabled animations, and masked dynamic content
- **Comprehensive Reporting**: HTML reports, Allure reports, and JSON results
- **Type-Safe**: Full TypeScript support with strict typing

## 🚀 Quick Start

### Prerequisites
- Node.js 18+ 
- npm or yarn
- Figma account (for design integration)

### Installation

```bash
# Install dependencies
npm install

# Copy environment template
cp .env.example .env

# Configure your environment
# Edit .env with:
# - BASE_URL: Your application URL
# - FIGMA_TOKEN: Your Figma API token
# - FIGMA_FILE_KEY: Your Figma file key
# - FIGMA_NODE_ID_*: Node IDs for your design pages
```

### Run Tests

```bash
# Run all tests
npm test

# Run with UI mode
npm run test:ui

# Run in headed mode (see browser)
npm run test:headed

# Update baselines
npm run test:update-snapshots

# Generate Allure report
npm run test:allure
```

## 📁 Project Structure

```
playwright-visual-automation/
├── src/
│   ├── config/
│   │   ├── envConfig.ts          # Environment configuration loader
│   │   └── logger.ts              # Logging utilities
│   ├── services/
│   │   └── figmaService.ts        # Figma API integration
│   ├── pages/
│   │   ├── BasePage.ts            # Base page object
│   │   └── ProductPage.ts         # Product page implementation
│   └── utils/
│       └── visualValidator.ts     # Visual testing utilities
├── tests/
│   └── visual-validation.spec.ts  # Test specifications
├── baseline/                       # Figma baseline images
├── test-results/                   # Test execution results
├── playwright-report/              # HTML test reports
├── playwright.config.ts            # Playwright configuration
├── tsconfig.json                   # TypeScript configuration
├── package.json                    # Dependencies
└── .env                            # Environment variables
```

## ⚙️ Configuration

### Environment Variables (.env)

**Required:**
```env
BASE_URL=https://example.com
FIGMA_TOKEN=your_figma_token
FIGMA_FILE_KEY=your_file_key
FIGMA_NODE_ID_PRODUCT_PAGE=your_node_id
```

**Optional:**
```env
# Visual comparison thresholds
MAX_DIFF_PIXELS=100
MAX_DIFF_PIXEL_RATIO=0.01  # 1% difference allowed

# Screenshot settings
VIEWPORT_WIDTH=1440
VIEWPORT_HEIGHT=900
DEVICE_SCALE_FACTOR=1
COLOR_SCHEME=light

# Retry strategy
MAX_RETRIES_LOCAL=1
MAX_RETRIES_CI=2

# Logging
LOG_LEVEL=info

# Caching
ENABLE_FIGMA_CACHE=true
```

### Figma Integration

1. Get your Figma token: https://www.figma.com/developers/apps
2. Get your file key from the URL: `https://www.figma.com/file/{FILE_KEY}/...`
3. Get node IDs from Figma:
   - Right-click element → Copy link
   - Extract the node ID from the URL
   - Normalize: Replace `-` and `%3A` with `:`

## 🎯 Key Features

### 1. Visual Regression Testing

```typescript
// Capture and validate screenshots
await productPage.captureProductPageScreenshot();

// With custom diff ratio
await VisualValidator.captureAndValidate(page, 'test-name', [], 0.05);
```

### 2. Figma Baseline Fetching

```typescript
// Automatically fetches from Figma and caches locally
const figmaService = getFigmaService();
await figmaService.fetchFigmaImage(nodeId, 'baseline', 2, 'png');
```

### 3. Element Validation

```typescript
// Wait for element
await page.waitForElement('[data-testid="product"]');

// Get element properties
const text = await page.getElementText(selector);
const attr = await page.getElementAttribute(selector, 'href');
const isVisible = await page.isElementVisible(selector);
```

### 4. Deterministic Testing

```typescript
// Disable animations
await VisualValidator.disableAnimations(page);

// Mask dynamic elements
await VisualValidator.maskElements(page, ['.timestamp', '.discount']);

// Wait for page stability
await VisualValidator.waitForPageReady(page);
```

## 🧪 Test Examples

### Basic Visual Test

```typescript
test('product page visual validation', async ({ page }) => {
  const productPage = new ProductPage(page);
  
  await productPage.navigateToProduct();
  await productPage.captureProductPageScreenshot();
});
```

### With Figma Validation

```typescript
test('validate against Figma design', async ({ page }) => {
  const productPage = new ProductPage(page);
  
  await productPage.navigateToProduct();
  await productPage.validateAgainstFigma();
});
```

### With Element Interaction

```typescript
test('product interaction and capture', async ({ page }) => {
  const productPage = new ProductPage(page);
  
  await productPage.navigateToProduct();
  
  // Get color options
  const colors = await productPage.getAvailableColors();
  
  // Select a color
  await productPage.selectColor(colors[0]);
  await productPage.wait(500);
  
  // Capture after interaction
  await productPage.captureProductPageScreenshot();
});
```

## 📊 Reports

### HTML Report
```bash
npm test
npm run report
```

### Allure Report
```bash
npm run test:allure
# Opens allure-report/index.html
```

### JSON Results
See `test-results/test-results.json` for programmatic access.

## 🔍 Troubleshooting

### "Missing required environment variable"
- Ensure `.env` file exists and is properly configured
- Check all required variables are set

### Visual test failures
- Run with `--update-snapshots` to regenerate baseline if expected
- Check `playwright-report/` for diff images
- Verify `MAX_DIFF_PIXEL_RATIO` threshold is appropriate
- Check for flaky selectors with `page.waitForElement()`

### Figma fetch errors
- Verify `FIGMA_TOKEN` is valid
- Check `FIGMA_FILE_KEY` and `FIGMA_NODE_ID_*` are correct
- Node IDs should use `:` not `-` or `%3A`
- Test token permissions at https://api.figma.com/v1/me

### Selector issues
- Inspect real HTML with DevTools
- Prefer `data-testid` attributes
- Fall back to semantic HTML or css classes
- Use playwright codegen: `npx playwright codegen <url>`

## 📝 Best Practices

1. **Selectors**: Use `data-testid` for reliability
2. **Viewport**: Keep fixed 1440x900 for consistency
3. **Animations**: Always disable before visual tests
4. **Masking**: Mask timestamps, dynamic content, ads
5. **Retries**: Visual tests fail on first try due to caching
6. **Baseline**: Commit `.png` files to version control
7. **CI/CD**: Use the Playwright fixture with proper retries

## 🔧 Development

### Add New Page Object

```typescript
// src/pages/NewPage.ts
import { BasePage } from './BasePage';

export class NewPage extends BasePage {
  async doSomething(): Promise<void> {
    // Implementation
  }
}
```

### Add Custom Validator

```typescript
// src/utils/customValidator.ts
export function customValidation(page: Page): Promise<void> {
  // Your logic
}
```

## 📚 Resources

- [Playwright Documentation](https://playwright.dev)
- [Figma API Reference](https://www.figma.com/developers/api)
- [Visual Regression Testing Guide](https://playwright.dev/docs/test-snapshots)
- [Allure Report Documentation](https://docs.qameta.io/allure/)

## 📄 License

MIT

## 👥 Contributing

1. Create feature branch
2. Add tests for new functionality
3. Ensure all tests pass
4. Submit pull request

## 📞 Support

For issues or questions:
1. Check troubleshooting section
2. Review test failures in `playwright-report/`
3. Check logs with `LOG_LEVEL=debug`
