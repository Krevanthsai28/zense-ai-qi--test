package com.automation.pages;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.openqa.selenium.Alert;
import org.openqa.selenium.By;
import org.openqa.selenium.JavascriptExecutor;
import org.openqa.selenium.Keys;
import org.openqa.selenium.NoAlertPresentException;
import org.openqa.selenium.OutputType;
import org.openqa.selenium.TakesScreenshot;
import org.openqa.selenium.WebDriver;
import org.openqa.selenium.WebElement;
import org.openqa.selenium.interactions.Actions;
import org.openqa.selenium.support.PageFactory;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.openqa.selenium.support.ui.Select;
import org.openqa.selenium.support.ui.WebDriverWait;

import com.automation.config.ConfigReader;
import com.automation.drivers.DriverManager;

/**
 * BasePage - Contains all reusable browser action methods.
 * All Page Object classes should extend this class.
 */
public class BasePage {

    protected WebDriver driver;
    protected WebDriverWait wait;
    protected Actions actions;
    protected JavascriptExecutor jsExecutor;
    protected final Logger logger = LogManager.getLogger(this.getClass());

    public BasePage() {
        this.driver = DriverManager.getDriver();
        this.wait = new WebDriverWait(driver, Duration.ofSeconds(ConfigReader.getExplicitWait()));
        this.actions = new Actions(driver);
        this.jsExecutor = (JavascriptExecutor) driver;
        PageFactory.initElements(driver, this);
    }

    // ========================
    // NAVIGATION ACTIONS
    // ========================

    public void navigateTo(String url) {
        logger.info("Navigating to URL: {}", url);
        driver.get(url);
    }

    public void navigateBack() {
        logger.info("Navigating back");
        driver.navigate().back();
    }

    public void navigateForward() {
        logger.info("Navigating forward");
        driver.navigate().forward();
    }

    public void refreshPage() {
        logger.info("Refreshing page");
        driver.navigate().refresh();
    }

    public String getCurrentUrl() {
        return driver.getCurrentUrl();
    }

    public String getPageTitle() {
        return driver.getTitle();
    }

    // ========================
    // WAIT ACTIONS
    // ========================

    public WebElement waitForElementVisible(By locator) {
        logger.debug("Waiting for element visible: {}", locator);
        return wait.until(ExpectedConditions.visibilityOfElementLocated(locator));
    }

    public WebElement waitForElementClickable(By locator) {
        logger.debug("Waiting for element clickable: {}", locator);
        return wait.until(ExpectedConditions.elementToBeClickable(locator));
    }

    public WebElement waitForElementClickable(WebElement element) {
        logger.debug("Waiting for element clickable: {}", element);
        return wait.until(ExpectedConditions.elementToBeClickable(element));
    }

    public WebElement waitForElementPresent(By locator) {
        logger.debug("Waiting for element present: {}", locator);
        return wait.until(ExpectedConditions.presenceOfElementLocated(locator));
    }

    public boolean waitForElementInvisible(By locator) {
        logger.debug("Waiting for element invisible: {}", locator);
        return wait.until(ExpectedConditions.invisibilityOfElementLocated(locator));
    }

    public void waitForTextPresent(By locator, String text) {
        logger.debug("Waiting for text '{}' in element: {}", text, locator);
        wait.until(ExpectedConditions.textToBePresentInElementLocated(locator, text));
    }

    public void waitForPageLoad() {
        wait.until(d -> jsExecutor.executeScript("return document.readyState").equals("complete"));
    }

    public void waitForSeconds(int seconds) {
        try {
            Thread.sleep(seconds * 1000L);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    // ========================
    // CLICK ACTIONS
    // ========================

    public void click(WebElement element) {
        logger.info("Clicking element: {}", element);
        waitForElementClickable(element).click();
    }

    public void click(By locator) {
        logger.info("Clicking element: {}", locator);
        waitForElementClickable(locator).click();
    }

    public void doubleClick(WebElement element) {
        logger.info("Double-clicking element: {}", element);
        waitForElementClickable(element);
        actions.doubleClick(element).perform();
    }

    public void doubleClick(By locator) {
        WebElement element = waitForElementClickable(locator);
        doubleClick(element);
    }

    public void rightClick(WebElement element) {
        logger.info("Right-clicking element: {}", element);
        waitForElementClickable(element);
        actions.contextClick(element).perform();
    }

    public void rightClick(By locator) {
        WebElement element = waitForElementClickable(locator);
        rightClick(element);
    }

    public void jsClick(WebElement element) {
        logger.info("JavaScript clicking element: {}", element);
        jsExecutor.executeScript("arguments[0].click();", element);
    }

    public void jsClick(By locator) {
        WebElement element = waitForElementPresent(locator);
        jsClick(element);
    }

    // ========================
    // INPUT / TYPE ACTIONS
    // ========================

    public void type(WebElement element, String text) {
        logger.info("Typing '{}' into element: {}", text, element);
        waitForElementVisible(element);
        element.clear();
        element.sendKeys(text);
    }

    public void type(By locator, String text) {
        WebElement element = waitForElementVisible(locator);
        type(element, text);
    }

    public void typeWithoutClear(WebElement element, String text) {
        logger.info("Typing '{}' (no clear) into element: {}", text, element);
        waitForElementVisible(element);
        element.sendKeys(text);
    }

    public void clearField(WebElement element) {
        logger.info("Clearing field: {}", element);
        waitForElementVisible(element);
        element.clear();
    }

    public void clearField(By locator) {
        WebElement element = waitForElementVisible(locator);
        clearField(element);
    }

    public void clearAndType(WebElement element, String text) {
        logger.info("Clear and type '{}' into element: {}", text, element);
        waitForElementClickable(element);
        element.sendKeys(Keys.CONTROL + "a");
        element.sendKeys(Keys.DELETE);
        element.sendKeys(text);
    }

    public void pressEnter(WebElement element) {
        element.sendKeys(Keys.ENTER);
    }

    public void pressTab(WebElement element) {
        element.sendKeys(Keys.TAB);
    }

    public void pressEscape() {
        actions.sendKeys(Keys.ESCAPE).perform();
    }

    public void sendKeys(WebElement element, Keys key) {
        element.sendKeys(key);
    }

    private WebElement waitForElementVisible(WebElement element) {
        return wait.until(ExpectedConditions.visibilityOf(element));
    }

    // ========================
    // DROPDOWN / SELECT ACTIONS
    // ========================

    public void selectByVisibleText(WebElement element, String text) {
        logger.info("Selecting '{}' by visible text from dropdown", text);
        Select select = new Select(element);
        select.selectByVisibleText(text);
    }

    public void selectByVisibleText(By locator, String text) {
        WebElement element = waitForElementVisible(locator);
        selectByVisibleText(element, text);
    }

    public void selectByValue(WebElement element, String value) {
        logger.info("Selecting '{}' by value from dropdown", value);
        Select select = new Select(element);
        select.selectByValue(value);
    }

    public void selectByValue(By locator, String value) {
        WebElement element = waitForElementVisible(locator);
        selectByValue(element, value);
    }

    public void selectByIndex(WebElement element, int index) {
        logger.info("Selecting index {} from dropdown", index);
        Select select = new Select(element);
        select.selectByIndex(index);
    }

    public void selectByIndex(By locator, int index) {
        WebElement element = waitForElementVisible(locator);
        selectByIndex(element, index);
    }

    public String getSelectedOption(WebElement element) {
        Select select = new Select(element);
        return select.getFirstSelectedOption().getText();
    }

    public List<String> getAllDropdownOptions(WebElement element) {
        Select select = new Select(element);
        List<String> options = new ArrayList<>();
        for (WebElement option : select.getOptions()) {
            options.add(option.getText());
        }
        return options;
    }

    public void deselectAll(WebElement element) {
        Select select = new Select(element);
        select.deselectAll();
    }

    // ========================
    // CHECKBOX & RADIO ACTIONS
    // ========================

    public void checkCheckbox(WebElement element) {
        if (!element.isSelected()) {
            logger.info("Checking checkbox");
            click(element);
        }
    }

    public void uncheckCheckbox(WebElement element) {
        if (element.isSelected()) {
            logger.info("Unchecking checkbox");
            click(element);
        }
    }

    public boolean isChecked(WebElement element) {
        return element.isSelected();
    }

    public void selectRadioButton(WebElement element) {
        if (!element.isSelected()) {
            logger.info("Selecting radio button");
            click(element);
        }
    }

    // ========================
    // ELEMENT STATE ACTIONS
    // ========================

    public boolean isElementDisplayed(WebElement element) {
        try {
            return element.isDisplayed();
        } catch (Exception e) {
            return false;
        }
    }

    public boolean isElementDisplayed(By locator) {
        try {
            return driver.findElement(locator).isDisplayed();
        } catch (Exception e) {
            return false;
        }
    }

    public boolean isElementEnabled(WebElement element) {
        return element.isEnabled();
    }

    public boolean isElementPresent(By locator) {
        try {
            driver.findElement(locator);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    public String getText(WebElement element) {
        logger.debug("Getting text from element");
        return waitForElementVisible(element).getText();
    }

    public String getText(By locator) {
        return waitForElementVisible(locator).getText();
    }

    public String getAttribute(WebElement element, String attribute) {
        return element.getAttribute(attribute);
    }

    public String getAttribute(By locator, String attribute) {
        return waitForElementPresent(locator).getAttribute(attribute);
    }

    public String getCssValue(WebElement element, String property) {
        return element.getCssValue(property);
    }

    public int getElementCount(By locator) {
        return driver.findElements(locator).size();
    }

    public List<WebElement> getElements(By locator) {
        return driver.findElements(locator);
    }

    public List<String> getElementsText(By locator) {
        List<WebElement> elements = driver.findElements(locator);
        List<String> texts = new ArrayList<>();
        for (WebElement element : elements) {
            texts.add(element.getText().trim());
        }
        return texts;
    }

    // ========================
    // MOUSE / HOVER ACTIONS
    // ========================

    public void hoverOver(WebElement element) {
        logger.info("Hovering over element");
        actions.moveToElement(element).perform();
    }

    public void hoverOver(By locator) {
        WebElement element = waitForElementVisible(locator);
        hoverOver(element);
    }

    public void hoverAndClick(WebElement hoverElement, WebElement clickElement) {
        actions.moveToElement(hoverElement).click(clickElement).perform();
    }

    public void dragAndDrop(WebElement source, WebElement target) {
        logger.info("Drag and drop action");
        actions.dragAndDrop(source, target).perform();
    }

    public void dragAndDrop(By sourceLocator, By targetLocator) {
        WebElement source = waitForElementVisible(sourceLocator);
        WebElement target = waitForElementVisible(targetLocator);
        dragAndDrop(source, target);
    }

    // ========================
    // SCROLL ACTIONS
    // ========================

    public void scrollToElement(WebElement element) {
        logger.info("Scrolling to element");
        jsExecutor.executeScript("arguments[0].scrollIntoView({behavior: 'smooth', block: 'center'});", element);
    }

    public void scrollToElement(By locator) {
        WebElement element = waitForElementPresent(locator);
        scrollToElement(element);
    }

    public void scrollToTop() {
        jsExecutor.executeScript("window.scrollTo(0, 0);");
    }

    public void scrollToBottom() {
        jsExecutor.executeScript("window.scrollTo(0, document.body.scrollHeight);");
    }

    public void scrollByPixels(int x, int y) {
        jsExecutor.executeScript("window.scrollBy(arguments[0], arguments[1]);", x, y);
    }

    // ========================
    // ALERT ACTIONS
    // ========================

    public void acceptAlert() {
        logger.info("Accepting alert");
        wait.until(ExpectedConditions.alertIsPresent());
        driver.switchTo().alert().accept();
    }

    public void dismissAlert() {
        logger.info("Dismissing alert");
        wait.until(ExpectedConditions.alertIsPresent());
        driver.switchTo().alert().dismiss();
    }

    public String getAlertText() {
        wait.until(ExpectedConditions.alertIsPresent());
        return driver.switchTo().alert().getText();
    }

    public void typeInAlert(String text) {
        logger.info("Typing '{}' in alert", text);
        wait.until(ExpectedConditions.alertIsPresent());
        Alert alert = driver.switchTo().alert();
        alert.sendKeys(text);
        alert.accept();
    }

    public boolean isAlertPresent() {
        try {
            driver.switchTo().alert();
            return true;
        } catch (NoAlertPresentException e) {
            return false;
        }
    }

    // ========================
    // FRAME / IFRAME ACTIONS
    // ========================

    public void switchToFrame(int index) {
        logger.info("Switching to frame by index: {}", index);
        driver.switchTo().frame(index);
    }

    public void switchToFrame(String nameOrId) {
        logger.info("Switching to frame: {}", nameOrId);
        driver.switchTo().frame(nameOrId);
    }

    public void switchToFrame(WebElement frameElement) {
        logger.info("Switching to frame element");
        driver.switchTo().frame(frameElement);
    }

    public void switchToFrame(By locator) {
        WebElement frame = waitForElementPresent(locator);
        switchToFrame(frame);
    }

    public void switchToDefaultContent() {
        driver.switchTo().defaultContent();
    }

    public void switchToParentFrame() {
        driver.switchTo().parentFrame();
    }

    // ========================
    // WINDOW / TAB ACTIONS
    // ========================

    public String getWindowHandle() {
        return driver.getWindowHandle();
    }

    public Set<String> getWindowHandles() {
        return driver.getWindowHandles();
    }

    public void switchToWindow(String handle) {
        logger.info("Switching to window: {}", handle);
        driver.switchTo().window(handle);
    }

    public void switchToNewWindow() {
        String originalWindow = driver.getWindowHandle();
        for (String handle : driver.getWindowHandles()) {
            if (!handle.equals(originalWindow)) {
                driver.switchTo().window(handle);
                logger.info("Switched to new window");
                break;
            }
        }
    }

    public void switchToWindowByIndex(int index) {
        ArrayList<String> windows = new ArrayList<>(driver.getWindowHandles());
        if (index < windows.size()) {
            driver.switchTo().window(windows.get(index));
        }
    }

    public void switchToWindowByTitle(String title) {
        for (String handle : driver.getWindowHandles()) {
            driver.switchTo().window(handle);
            if (driver.getTitle().equals(title)) {
                logger.info("Switched to window with title: {}", title);
                return;
            }
        }
    }

    public void closeCurrentWindow() {
        driver.close();
    }

    public void openNewTab() {
        jsExecutor.executeScript("window.open();");
        switchToNewWindow();
    }

    public int getWindowCount() {
        return driver.getWindowHandles().size();
    }

    // ========================
    // JAVASCRIPT ACTIONS
    // ========================

    public Object executeJavaScript(String script, Object... args) {
        return jsExecutor.executeScript(script, args);
    }

    public void highlightElement(WebElement element) {
        String originalStyle = element.getAttribute("style");
        jsExecutor.executeScript(
                "arguments[0].setAttribute('style', 'border: 3px solid red; background: yellow;');", element);
        waitForSeconds(1);
        jsExecutor.executeScript("arguments[0].setAttribute('style', arguments[1]);", element, originalStyle);
    }

    public void jsType(WebElement element, String text) {
        jsExecutor.executeScript("arguments[0].value=arguments[1];", element, text);
    }

    public void jsScrollToElement(WebElement element) {
        jsExecutor.executeScript("arguments[0].scrollIntoView(true);", element);
    }

    // ========================
    // SCREENSHOT ACTIONS
    // ========================

    public byte[] takeScreenshot() {
        return ((TakesScreenshot) driver).getScreenshotAs(OutputType.BYTES);
    }

    public String takeScreenshotAsBase64() {
        return ((TakesScreenshot) driver).getScreenshotAs(OutputType.BASE64);
    }

    // ========================
    // TABLE ACTIONS
    // ========================

    public int getTableRowCount(By tableLocator) {
        WebElement table = waitForElementVisible(tableLocator);
        List<WebElement> rows = table.findElements(By.tagName("tr"));
        return rows.size();
    }

    public int getTableColumnCount(By tableLocator) {
        WebElement table = waitForElementVisible(tableLocator);
        List<WebElement> columns = table.findElements(By.xpath(".//tr[1]/th | .//tr[1]/td"));
        return columns.size();
    }

    public String getTableCellData(By tableLocator, int row, int col) {
        WebElement table = waitForElementVisible(tableLocator);
        WebElement cell = table.findElement(By.xpath(".//tr[" + row + "]/td[" + col + "]"));
        return cell.getText();
    }

    public List<String> getTableColumnData(By tableLocator, int colIndex) {
        WebElement table = waitForElementVisible(tableLocator);
        List<WebElement> cells = table.findElements(By.xpath(".//tr/td[" + colIndex + "]"));
        List<String> data = new ArrayList<>();
        for (WebElement cell : cells) {
            data.add(cell.getText());
        }
        return data;
    }

    // ========================
    // FILE UPLOAD
    // ========================

    public void uploadFile(WebElement fileInput, String filePath) {
        logger.info("Uploading file: {}", filePath);
        fileInput.sendKeys(filePath);
    }

    public void uploadFile(By locator, String filePath) {
        WebElement fileInput = waitForElementPresent(locator);
        uploadFile(fileInput, filePath);
    }

    // ========================
    // COOKIE ACTIONS
    // ========================

    public void deleteAllCookies() {
        logger.info("Deleting all cookies");
        driver.manage().deleteAllCookies();
    }

    public void deleteCookie(String name) {
        driver.manage().deleteCookieNamed(name);
    }

    public String getCookieValue(String name) {
        return driver.manage().getCookieNamed(name).getValue();
    }
}
