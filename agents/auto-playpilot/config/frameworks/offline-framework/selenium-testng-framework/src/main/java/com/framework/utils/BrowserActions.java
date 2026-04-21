package com.framework.utils;

import org.apache.logging.log4j.LogManager;
import org.apache.logging.log4j.Logger;
import org.openqa.selenium.*;
import org.openqa.selenium.interactions.Actions;
import org.openqa.selenium.support.ui.Select;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Comprehensive browser action helper.
 *
 * <p>Covers all common Selenium interactions:
 * <ul>
 *   <li>Click, type, clear</li>
 *   <li>Keyboard actions (Keys)</li>
 *   <li>Dropdowns (Select)</li>
 *   <li>File upload</li>
 *   <li>Checkboxes / radio buttons</li>
 *   <li>Navigation</li>
 *   <li>Alerts</li>
 *   <li>Frames</li>
 *   <li>Windows / tabs</li>
 *   <li>Scrolling</li>
 *   <li>Mouse actions (hover, drag-and-drop)</li>
 *   <li>JavaScript execution</li>
 * </ul>
 */
public class BrowserActions {

    private static final Logger log = LogManager.getLogger(BrowserActions.class);

    private final WebDriver driver;
    private final WaitUtils waits;

    public BrowserActions(WebDriver driver) {
        this.driver = driver;
        this.waits  = new WaitUtils(driver);
    }

    // ================================================================== //
    //  CLICK ACTIONS                                                      //
    // ================================================================== //

    /** Clicks an element after waiting for it to be clickable. */
    public void click(By locator) {
        log.debug("Click: {}", locator);
        waits.waitForClickable(locator).click();
    }

    /** Clicks via JavaScript — bypasses overlay/intercept issues. */
    public void clickWithJS(By locator) {
        log.debug("JS click: {}", locator);
        executeScript("arguments[0].click();", waits.waitForPresent(locator));
    }

    /** Double-clicks an element. */
    public void doubleClick(By locator) {
        log.debug("Double-click: {}", locator);
        new Actions(driver).doubleClick(waits.waitForClickable(locator)).perform();
    }

    /** Right-clicks (context menu) an element. */
    public void rightClick(By locator) {
        log.debug("Right-click: {}", locator);
        new Actions(driver).contextClick(waits.waitForClickable(locator)).perform();
    }

    /** Click and hold (useful for drag start). */
    public void clickAndHold(By locator) {
        new Actions(driver).clickAndHold(waits.waitForClickable(locator)).perform();
    }

    /** Releases a held click. */
    public void releaseClick() {
        new Actions(driver).release().perform();
    }

    // ================================================================== //
    //  TYPE / INPUT ACTIONS                                               //
    // ================================================================== //

    /** Sends keys to an element (appends to existing value). */
    public void type(By locator, String text) {
        log.debug("Type '{}' -> {}", text, locator);
        waits.waitForVisible(locator).sendKeys(text);
    }

    /** Clears an element's value. */
    public void clear(By locator) {
        log.debug("Clear: {}", locator);
        waits.waitForVisible(locator).clear();
    }

    /** Clears then types into a field. */
    public void clearAndType(By locator, String text) {
        log.debug("ClearAndType '{}' -> {}", text, locator);
        WebElement el = waits.waitForVisible(locator);
        el.clear();
        el.sendKeys(text);
    }

    /** Selects all text (Ctrl+A) then types — handles some inputs that resist .clear(). */
    public void selectAllAndType(By locator, String text) {
        WebElement el = waits.waitForVisible(locator);
        el.sendKeys(Keys.chord(Keys.CONTROL, "a"), text);
    }

    /** Sends a single keyboard key to an element. */
    public void pressKey(By locator, Keys key) {
        log.debug("PressKey {} -> {}", key.name(), locator);
        waits.waitForVisible(locator).sendKeys(key);
    }

    public void pressEnter(By locator)  { pressKey(locator, Keys.ENTER); }
    public void pressTab(By locator)    { pressKey(locator, Keys.TAB); }
    public void pressEscape(By locator) { pressKey(locator, Keys.ESCAPE); }
    public void pressSpace(By locator)  { pressKey(locator, Keys.SPACE); }

    /** Triggers a file input by sending the absolute path of the file. */
    public void uploadFile(By locator, String absoluteFilePath) {
        log.info("Upload file '{}' -> {}", absoluteFilePath, locator);
        waits.waitForPresent(locator).sendKeys(absoluteFilePath);
    }

    // ================================================================== //
    //  ELEMENT PROPERTY READING                                           //
    // ================================================================== //

    public String getText(By locator) {
        String text = waits.waitForVisible(locator).getText();
        log.debug("getText('{}') = '{}'", locator, text);
        return text;
    }

    public String getAttribute(By locator, String attribute) {
        String value = waits.waitForPresent(locator).getAttribute(attribute);
        log.debug("getAttribute('{}', '{}') = '{}'", locator, attribute, value);
        return value;
    }

    public String getCssValue(By locator, String property) {
        return waits.waitForPresent(locator).getCssValue(property);
    }

    public boolean isDisplayed(By locator) {
        return waits.isElementVisible(locator);
    }

    public boolean isEnabled(By locator) {
        try { return driver.findElement(locator).isEnabled(); }
        catch (NoSuchElementException e) { return false; }
    }

    public boolean isSelected(By locator) {
        try { return driver.findElement(locator).isSelected(); }
        catch (NoSuchElementException e) { return false; }
    }

    public int getElementCount(By locator) {
        return driver.findElements(locator).size();
    }

    public List<WebElement> getElements(By locator) {
        return driver.findElements(locator);
    }

    public List<String> getAllTexts(By locator) {
        List<String> texts = new ArrayList<>();
        for (WebElement el : driver.findElements(locator)) {
            texts.add(el.getText());
        }
        return texts;
    }

    // ================================================================== //
    //  CHECKBOX / RADIO                                                   //
    // ================================================================== //

    /** Ensures a checkbox is checked. */
    public void checkCheckbox(By locator) {
        WebElement cb = waits.waitForClickable(locator);
        if (!cb.isSelected()) {
            cb.click();
            log.debug("Checkbox checked: {}", locator);
        }
    }

    /** Ensures a checkbox is unchecked. */
    public void uncheckCheckbox(By locator) {
        WebElement cb = waits.waitForClickable(locator);
        if (cb.isSelected()) {
            cb.click();
            log.debug("Checkbox unchecked: {}", locator);
        }
    }

    // ================================================================== //
    //  DROPDOWNS (SELECT element)                                         //
    // ================================================================== //

    public void selectByVisibleText(By locator, String text) {
        log.debug("Select by text '{}' from: {}", text, locator);
        new Select(waits.waitForVisible(locator)).selectByVisibleText(text);
    }

    public void selectByValue(By locator, String value) {
        log.debug("Select by value '{}' from: {}", value, locator);
        new Select(waits.waitForVisible(locator)).selectByValue(value);
    }

    public void selectByIndex(By locator, int index) {
        log.debug("Select by index {} from: {}", index, locator);
        new Select(waits.waitForVisible(locator)).selectByIndex(index);
    }

    public List<String> getDropdownOptions(By locator) {
        List<String> options = new ArrayList<>();
        for (WebElement opt : new Select(waits.waitForVisible(locator)).getOptions()) {
            options.add(opt.getText());
        }
        return options;
    }

    public String getSelectedOption(By locator) {
        return new Select(waits.waitForVisible(locator)).getFirstSelectedOption().getText();
    }

    // ================================================================== //
    //  NAVIGATION                                                         //
    // ================================================================== //

    public void navigateTo(String url) {
        log.info("Navigate to: {}", url);
        driver.navigate().to(url);
        waits.waitForPageLoad();
    }

    public void navigateBack() {
        log.debug("Navigate back");
        driver.navigate().back();
        waits.waitForPageLoad();
    }

    public void navigateForward() {
        log.debug("Navigate forward");
        driver.navigate().forward();
        waits.waitForPageLoad();
    }

    public void refresh() {
        log.debug("Page refresh");
        driver.navigate().refresh();
        waits.waitForPageLoad();
    }

    public String getCurrentUrl()   { return driver.getCurrentUrl(); }
    public String getTitle()        { return driver.getTitle(); }
    public String getPageSource()   { return driver.getPageSource(); }

    // ================================================================== //
    //  ALERTS                                                             //
    // ================================================================== //

    public void acceptAlert() {
        log.debug("Accept alert");
        waits.waitForAlert().accept();
    }

    public void dismissAlert() {
        log.debug("Dismiss alert");
        waits.waitForAlert().dismiss();
    }

    public String getAlertText() {
        String text = waits.waitForAlert().getText();
        log.debug("Alert text: '{}'", text);
        return text;
    }

    public void typeInAlert(String text) {
        log.debug("Type in alert: '{}'", text);
        waits.waitForAlert().sendKeys(text);
    }

    // ================================================================== //
    //  FRAMES                                                             //
    // ================================================================== //

    public void switchToFrame(By locator) {
        log.debug("Switch to frame: {}", locator);
        driver.switchTo().frame(waits.waitForPresent(locator));
    }

    public void switchToFrame(int index) {
        log.debug("Switch to frame index: {}", index);
        driver.switchTo().frame(index);
    }

    public void switchToFrame(String nameOrId) {
        log.debug("Switch to frame: '{}'", nameOrId);
        driver.switchTo().frame(nameOrId);
    }

    public void switchToDefaultContent() {
        log.debug("Switch to default content");
        driver.switchTo().defaultContent();
    }

    public void switchToParentFrame() {
        log.debug("Switch to parent frame");
        driver.switchTo().parentFrame();
    }

    // ================================================================== //
    //  WINDOWS / TABS                                                     //
    // ================================================================== //

    public String getCurrentWindowHandle() {
        return driver.getWindowHandle();
    }

    public Set<String> getAllWindowHandles() {
        return driver.getWindowHandles();
    }

    /** Switches to the first window handle that is not the given one. */
    public void switchToNewWindow(String originalHandle) {
        log.debug("Switch to new window (away from {})", originalHandle);
        for (String handle : driver.getWindowHandles()) {
            if (!handle.equals(originalHandle)) {
                driver.switchTo().window(handle);
                break;
            }
        }
    }

    public void switchToWindow(String handle) {
        driver.switchTo().window(handle);
    }

    public void closeCurrentWindow() {
        log.debug("Close current window");
        driver.close();
    }

    /** Opens a new blank tab and switches to it. */
    public void openNewTab() {
        executeScript("window.open('about:blank','_blank');");
        List<String> handles = new ArrayList<>(driver.getWindowHandles());
        driver.switchTo().window(handles.get(handles.size() - 1));
        log.debug("Opened and switched to new tab");
    }

    // ================================================================== //
    //  SCROLLING                                                          //
    // ================================================================== //

    public void scrollToElement(By locator) {
        log.debug("Scroll to element: {}", locator);
        executeScript("arguments[0].scrollIntoView({block:'center',inline:'center'});",
                      waits.waitForPresent(locator));
    }

    public void scrollToTop() {
        executeScript("window.scrollTo(0, 0);");
    }

    public void scrollToBottom() {
        executeScript("window.scrollTo(0, document.body.scrollHeight);");
    }

    /** Scrolls the viewport by the given pixel offsets. */
    public void scrollBy(int x, int y) {
        executeScript("window.scrollBy(arguments[0], arguments[1]);", x, y);
    }

    // ================================================================== //
    //  MOUSE ACTIONS                                                      //
    // ================================================================== //

    public void hover(By locator) {
        log.debug("Hover over: {}", locator);
        new Actions(driver).moveToElement(waits.waitForVisible(locator)).perform();
    }

    public void dragAndDrop(By sourceLocator, By targetLocator) {
        log.debug("Drag from {} to {}", sourceLocator, targetLocator);
        WebElement source = waits.waitForVisible(sourceLocator);
        WebElement target = waits.waitForVisible(targetLocator);
        new Actions(driver).dragAndDrop(source, target).perform();
    }

    public void dragAndDropByOffset(By sourceLocator, int xOffset, int yOffset) {
        WebElement source = waits.waitForVisible(sourceLocator);
        new Actions(driver).dragAndDropBy(source, xOffset, yOffset).perform();
    }

    // ================================================================== //
    //  JAVASCRIPT                                                         //
    // ================================================================== //

    public Object executeScript(String script, Object... args) {
        return ((JavascriptExecutor) driver).executeScript(script, args);
    }

    public Object executeAsyncScript(String script, Object... args) {
        return ((JavascriptExecutor) driver).executeAsyncScript(script, args);
    }

    /** Sets an input value directly via JavaScript (for read-only / stubborn inputs). */
    public void setValueWithJS(By locator, String value) {
        executeScript("arguments[0].value=arguments[1];", waits.waitForPresent(locator), value);
    }

    /** Briefly highlights an element with a red border for debugging / demo. */
    public void highlightElement(By locator) {
        WebElement el = driver.findElement(locator);
        String original = (String) executeScript("return arguments[0].style.border;", el);
        executeScript("arguments[0].style.border='3px solid red';", el);
        waits.hardWait(300);
        executeScript("arguments[0].style.border='" + (original == null ? "" : original) + "';", el);
    }

    // ================================================================== //
    //  WAIT DELEGATE (convenience)                                        //
    // ================================================================== //

    public WebElement waitForVisible(By locator)   { return waits.waitForVisible(locator); }
    public WebElement waitForClickable(By locator) { return waits.waitForClickable(locator); }
    public boolean waitForInvisible(By locator)    { return waits.waitForInvisible(locator); }
    public boolean waitForTextPresent(By locator, String text) { return waits.waitForTextPresent(locator, text); }
}
