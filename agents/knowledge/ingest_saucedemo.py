#!/usr/bin/env python3
"""
Ingest SauceDemo application data into the Knowledge Base.

This script adds comprehensive RAG data for the SauceDemo e-commerce application
including requirements, user stories, test cases, and documentation.
"""

import httpx
import asyncio

KB_URL = "http://localhost:8009"

# ── Requirements ────────────────────────────────────────────────────────────

REQUIREMENTS = [
    {
        "title": "REQ-001: User Authentication",
        "content": """The application shall provide a login page where users can authenticate using a username and password.

**Valid Test Credentials:**
- standard_user / secret_sauce - Normal user with full access
- locked_out_user / secret_sauce - User account that is locked
- problem_user / secret_sauce - User that experiences UI glitches
- performance_glitch_user / secret_sauce - User with slow response times
- error_user / secret_sauce - User that triggers error states
- visual_user / secret_sauce - User for visual regression testing

**Acceptance Criteria:**
1. Login page displays username and password fields
2. Login button submits credentials for validation
3. Successful login redirects to inventory page
4. Invalid credentials show error message: "Username and password do not match"
5. Locked out users see: "Sorry, this user has been locked out"
6. Empty fields show appropriate validation messages""",
        "content_type": "requirement",
        "agent_source": "manual",
        "external_id": "REQ-001",
        "external_url": "https://www.saucedemo.com",
        "metadata": {"priority": "high", "module": "authentication", "application": "saucedemo", "page": "login"}
    },
    {
        "title": "REQ-002: Product Catalog Display",
        "content": """The application shall display a product inventory page after successful login showing all available products.

**Product Catalog:**
1. Sauce Labs Backpack - $29.99
   - "carry.allTheThings() with the sleek, streamlined Sly Pack"
2. Sauce Labs Bike Light - $9.99
   - "A red light isn't the 12th level of hell"
3. Sauce Labs Bolt T-Shirt - $15.99
   - "Get your testing superhero on with the Sauce Labs bolt T-shirt"
4. Sauce Labs Fleece Jacket - $49.99
   - "It's not every day that you come across a midweight quarter-zip fleece jacket"
5. Sauce Labs Onesie - $7.99
   - "Rib snap infant onesie for the junior automation engineer"
6. Test.allTheThings() T-Shirt (Red) - $15.99
   - "This classic Sauce Labs t-shirt is perfect to wear when cozying up to your keyboard"

**Display Requirements:**
- Each product shows image, name, description, and price
- Add to Cart button for each product
- Products sortable by: Name (A-Z), Name (Z-A), Price (low to high), Price (high to low)
- Clicking product image/name navigates to product detail page""",
        "content_type": "requirement",
        "agent_source": "manual",
        "external_id": "REQ-002",
        "external_url": "https://www.saucedemo.com/inventory.html",
        "metadata": {"priority": "high", "module": "inventory", "application": "saucedemo", "page": "inventory"}
    },
    {
        "title": "REQ-003: Shopping Cart Functionality",
        "content": """Users shall be able to manage items in their shopping cart throughout the shopping experience.

**Cart Features:**
1. Add to Cart - Button changes to "Remove" after adding
2. Cart badge - Shows number of items in cart (top right)
3. View Cart - Click cart icon to view cart contents
4. Remove items - Remove button available for each item
5. Continue Shopping - Return to inventory from cart
6. Checkout - Proceed to checkout process

**Cart Persistence:**
- Cart items persist across page navigation
- Cart clears on logout or Reset App State
- Cart badge updates immediately on add/remove

**Cart Page Elements:**
- Item name and description
- Item price
- Remove button
- Quantity indicator
- Continue Shopping button
- Checkout button""",
        "content_type": "requirement",
        "agent_source": "manual",
        "external_id": "REQ-003",
        "external_url": "https://www.saucedemo.com/cart.html",
        "metadata": {"priority": "high", "module": "cart", "application": "saucedemo", "page": "cart"}
    },
    {
        "title": "REQ-004: Checkout Process",
        "content": """The checkout process shall guide users through a multi-step purchase flow.

**Step 1: Your Information (checkout-step-one.html)**
- First Name field (required)
- Last Name field (required)
- Zip/Postal Code field (required)
- Cancel button - returns to cart
- Continue button - proceeds to step 2
- Validation: "Error: First Name is required", etc.

**Step 2: Overview (checkout-step-two.html)**
- Order summary with all cart items
- Payment Information section
- Shipping Information section
- Price Total:
  - Item total (subtotal)
  - Tax (8% of subtotal)
  - Total (subtotal + tax)
- Cancel button
- Finish button

**Step 3: Complete (checkout-complete.html)**
- "Thank you for your order!" message
- "Your order has been dispatched" confirmation
- Pony Express delivery image
- Back Home button - returns to inventory
- Cart is cleared after completion""",
        "content_type": "requirement",
        "agent_source": "manual",
        "external_id": "REQ-004",
        "external_url": "https://www.saucedemo.com/checkout-step-one.html",
        "metadata": {"priority": "high", "module": "checkout", "application": "saucedemo", "page": "checkout"}
    },
    {
        "title": "REQ-005: Navigation and Menu",
        "content": """The application shall provide consistent navigation throughout all pages.

**Hamburger Menu (☰):**
- All Items - Navigate to inventory page
- About - Navigate to saucelabs.com (external)
- Logout - End session, return to login
- Reset App State - Clear cart and session data

**Header Elements:**
- Swag Labs logo/title
- Hamburger menu (left)
- Shopping cart icon with badge (right)

**Footer:**
- Social media links (Twitter, Facebook, LinkedIn)
- Copyright notice

**Product Sorting Dropdown:**
- Name (A to Z) - default
- Name (Z to A)
- Price (low to high)
- Price (high to low)""",
        "content_type": "requirement",
        "agent_source": "manual",
        "external_id": "REQ-005",
        "external_url": "https://www.saucedemo.com",
        "metadata": {"priority": "medium", "module": "navigation", "application": "saucedemo"}
    },
]

# ── User Stories ────────────────────────────────────────────────────────────

USER_STORIES = [
    {
        "title": "US-001: Login to Application",
        "content": """**As a** registered user
**I want to** log into the Swag Labs application
**So that** I can browse and purchase products

**Acceptance Criteria:**
- Given I am on the login page
- When I enter valid credentials (standard_user / secret_sauce)
- Then I should be redirected to the inventory page
- And I should see the product catalog

**Test Data:**
| Username | Password | Expected Result |
|----------|----------|-----------------|
| standard_user | secret_sauce | Success - Inventory page |
| locked_out_user | secret_sauce | Error - User locked out |
| invalid_user | secret_sauce | Error - Invalid credentials |
| standard_user | wrong_pass | Error - Invalid credentials |
| (empty) | secret_sauce | Error - Username required |""",
        "content_type": "user_story",
        "agent_source": "manual",
        "external_id": "US-001",
        "external_url": "https://www.saucedemo.com",
        "metadata": {"priority": "high", "module": "authentication", "application": "saucedemo", "sprint": "1"}
    },
    {
        "title": "US-002: Add Product to Cart",
        "content": """**As a** logged-in user
**I want to** add products to my shopping cart
**So that** I can purchase them later

**Acceptance Criteria:**
- Given I am on the inventory page
- When I click "Add to cart" on a product
- Then the button should change to "Remove"
- And the cart badge should show the updated count
- And the product should appear in my cart

**Scenarios:**
1. Add single product - Cart badge shows "1"
2. Add multiple products - Cart badge shows total count
3. Add same product twice - Not allowed (button shows Remove)
4. Remove product - Button reverts to "Add to cart", badge decrements""",
        "content_type": "user_story",
        "agent_source": "manual",
        "external_id": "US-002",
        "external_url": "https://www.saucedemo.com/inventory.html",
        "metadata": {"priority": "high", "module": "cart", "application": "saucedemo", "sprint": "1"}
    },
    {
        "title": "US-003: Complete Checkout",
        "content": """**As a** user with items in my cart
**I want to** complete the checkout process
**So that** I can purchase my selected products

**Acceptance Criteria:**
- Given I have items in my cart
- When I click Checkout and fill in my information
- And I review my order and click Finish
- Then I should see an order confirmation
- And my cart should be empty

**Checkout Flow:**
1. Cart → Click "Checkout"
2. Enter: First Name, Last Name, Postal Code
3. Click "Continue"
4. Review order details and pricing
5. Click "Finish"
6. See "Thank you for your order!"
7. Click "Back Home" → Inventory page with empty cart""",
        "content_type": "user_story",
        "agent_source": "manual",
        "external_id": "US-003",
        "external_url": "https://www.saucedemo.com/checkout-step-one.html",
        "metadata": {"priority": "high", "module": "checkout", "application": "saucedemo", "sprint": "2"}
    },
    {
        "title": "US-004: Sort Products",
        "content": """**As a** user browsing products
**I want to** sort the product catalog
**So that** I can find products by name or price

**Acceptance Criteria:**
- Given I am on the inventory page
- When I select a sort option from the dropdown
- Then products should reorder according to selection

**Sort Options:**
1. Name (A to Z) - Alphabetical ascending (default)
2. Name (Z to A) - Alphabetical descending
3. Price (low to high) - Cheapest first
4. Price (high to low) - Most expensive first

**Expected Order (Price low to high):**
1. Sauce Labs Onesie - $7.99
2. Sauce Labs Bike Light - $9.99
3. Sauce Labs Bolt T-Shirt - $15.99
4. Test.allTheThings() T-Shirt - $15.99
5. Sauce Labs Backpack - $29.99
6. Sauce Labs Fleece Jacket - $49.99""",
        "content_type": "user_story",
        "agent_source": "manual",
        "external_id": "US-004",
        "external_url": "https://www.saucedemo.com/inventory.html",
        "metadata": {"priority": "medium", "module": "inventory", "application": "saucedemo", "sprint": "1"}
    },
]

# ── Test Cases ────────────────────────────────────────────────────────────

TEST_CASES = [
    {
        "title": "TC-001: Valid Login Test",
        "content": """**Test Case ID:** TC-001
**Title:** Verify successful login with valid credentials
**Priority:** High
**Module:** Authentication

**Preconditions:**
- Browser is open
- Navigate to https://www.saucedemo.com

**Test Steps:**
1. Enter "standard_user" in the username field
2. Enter "secret_sauce" in the password field
3. Click the "Login" button

**Expected Results:**
- User is redirected to inventory page (URL: /inventory.html)
- Page title shows "Swag Labs"
- Product catalog is displayed with 6 products
- Cart icon is visible in header

**Test Data:**
- Username: standard_user
- Password: secret_sauce

**Locators:**
- Username field: #user-name
- Password field: #password
- Login button: #login-button
- Inventory container: .inventory_list""",
        "content_type": "test_case",
        "agent_source": "manual",
        "external_id": "TC-001",
        "external_url": "https://www.saucedemo.com",
        "metadata": {"priority": "high", "module": "authentication", "application": "saucedemo", "automated": False}
    },
    {
        "title": "TC-002: Invalid Login Test",
        "content": """**Test Case ID:** TC-002
**Title:** Verify error message for invalid credentials
**Priority:** High
**Module:** Authentication

**Preconditions:**
- Browser is open
- Navigate to https://www.saucedemo.com

**Test Steps:**
1. Enter "invalid_user" in the username field
2. Enter "invalid_pass" in the password field
3. Click the "Login" button

**Expected Results:**
- User remains on login page
- Error message displayed: "Epic sadface: Username and password do not match any user in this service"
- Error icon (X) appears on username and password fields

**Locators:**
- Error message: [data-test="error"]
- Error button (close): .error-button""",
        "content_type": "test_case",
        "agent_source": "manual",
        "external_id": "TC-002",
        "external_url": "https://www.saucedemo.com",
        "metadata": {"priority": "high", "module": "authentication", "application": "saucedemo", "automated": False}
    },
    {
        "title": "TC-003: Locked Out User Test",
        "content": """**Test Case ID:** TC-003
**Title:** Verify locked out user cannot login
**Priority:** High
**Module:** Authentication

**Preconditions:**
- Browser is open
- Navigate to https://www.saucedemo.com

**Test Steps:**
1. Enter "locked_out_user" in the username field
2. Enter "secret_sauce" in the password field
3. Click the "Login" button

**Expected Results:**
- User remains on login page
- Error message displayed: "Epic sadface: Sorry, this user has been locked out."

**Test Data:**
- Username: locked_out_user
- Password: secret_sauce""",
        "content_type": "test_case",
        "agent_source": "manual",
        "external_id": "TC-003",
        "external_url": "https://www.saucedemo.com",
        "metadata": {"priority": "high", "module": "authentication", "application": "saucedemo", "automated": False}
    },
    {
        "title": "TC-004: Add Single Item to Cart",
        "content": """**Test Case ID:** TC-004
**Title:** Verify adding a single product to cart
**Priority:** High
**Module:** Shopping Cart

**Preconditions:**
- User is logged in as standard_user
- User is on inventory page

**Test Steps:**
1. Locate "Sauce Labs Backpack" product
2. Click "Add to cart" button for the backpack
3. Observe the cart badge

**Expected Results:**
- "Add to cart" button changes to "Remove"
- Cart badge shows "1"
- Product is added to cart

**Locators:**
- Add to cart button: #add-to-cart-sauce-labs-backpack
- Remove button: #remove-sauce-labs-backpack
- Cart badge: .shopping_cart_badge""",
        "content_type": "test_case",
        "agent_source": "manual",
        "external_id": "TC-004",
        "external_url": "https://www.saucedemo.com/inventory.html",
        "metadata": {"priority": "high", "module": "cart", "application": "saucedemo", "automated": False}
    },
    {
        "title": "TC-005: Add Multiple Items to Cart",
        "content": """**Test Case ID:** TC-005
**Title:** Verify adding multiple products to cart
**Priority:** High
**Module:** Shopping Cart

**Preconditions:**
- User is logged in as standard_user
- User is on inventory page
- Cart is empty

**Test Steps:**
1. Click "Add to cart" for "Sauce Labs Backpack"
2. Click "Add to cart" for "Sauce Labs Bike Light"
3. Click "Add to cart" for "Sauce Labs Bolt T-Shirt"
4. Observe the cart badge

**Expected Results:**
- All three buttons change to "Remove"
- Cart badge shows "3"
- All products are in cart

**Verification:**
- Click cart icon
- Verify all 3 products are listed
- Verify prices: $29.99 + $9.99 + $15.99 = $55.97 subtotal""",
        "content_type": "test_case",
        "agent_source": "manual",
        "external_id": "TC-005",
        "external_url": "https://www.saucedemo.com/inventory.html",
        "metadata": {"priority": "high", "module": "cart", "application": "saucedemo", "automated": False}
    },
    {
        "title": "TC-006: Remove Item from Cart",
        "content": """**Test Case ID:** TC-006
**Title:** Verify removing a product from cart
**Priority:** High
**Module:** Shopping Cart

**Preconditions:**
- User is logged in as standard_user
- User has at least one item in cart

**Test Steps:**
1. Add "Sauce Labs Backpack" to cart
2. Click the cart icon to view cart
3. Click "Remove" button for the backpack
4. Observe cart contents

**Expected Results:**
- Product is removed from cart
- Cart badge disappears (or shows updated count)
- Cart page shows empty or remaining items

**Locators:**
- Remove button in cart: #remove-sauce-labs-backpack
- Cart list: .cart_list
- Cart item: .cart_item""",
        "content_type": "test_case",
        "agent_source": "manual",
        "external_id": "TC-006",
        "external_url": "https://www.saucedemo.com/cart.html",
        "metadata": {"priority": "high", "module": "cart", "application": "saucedemo", "automated": False}
    },
    {
        "title": "TC-007: Complete Checkout Flow",
        "content": """**Test Case ID:** TC-007
**Title:** Verify complete checkout end-to-end flow
**Priority:** Critical
**Module:** Checkout

**Preconditions:**
- User is logged in as standard_user
- User has items in cart

**Test Steps:**
1. Add "Sauce Labs Backpack" ($29.99) to cart
2. Click cart icon
3. Click "Checkout" button
4. Enter First Name: "John"
5. Enter Last Name: "Doe"
6. Enter Postal Code: "12345"
7. Click "Continue"
8. Verify order summary
9. Click "Finish"
10. Verify confirmation page

**Expected Results:**
- Step 4-6: Information form accepts input
- Step 7: Redirects to checkout overview
- Step 8: Shows:
  - Item: Sauce Labs Backpack
  - Item total: $29.99
  - Tax: $2.40 (8%)
  - Total: $32.39
- Step 9: Redirects to complete page
- Step 10: Shows "Thank you for your order!"

**Locators:**
- Checkout button: #checkout
- First name: #first-name
- Last name: #last-name
- Postal code: #postal-code
- Continue button: #continue
- Finish button: #finish
- Complete header: .complete-header""",
        "content_type": "test_case",
        "agent_source": "manual",
        "external_id": "TC-007",
        "external_url": "https://www.saucedemo.com/checkout-step-one.html",
        "metadata": {"priority": "critical", "module": "checkout", "application": "saucedemo", "automated": False}
    },
    {
        "title": "TC-008: Checkout Validation - Empty Fields",
        "content": """**Test Case ID:** TC-008
**Title:** Verify checkout form validation for empty fields
**Priority:** High
**Module:** Checkout

**Preconditions:**
- User is logged in as standard_user
- User has items in cart
- User is on checkout step one page

**Test Scenarios:**

**Scenario 1: Empty First Name**
1. Leave First Name empty
2. Enter Last Name: "Doe"
3. Enter Postal Code: "12345"
4. Click Continue
- Expected: "Error: First Name is required"

**Scenario 2: Empty Last Name**
1. Enter First Name: "John"
2. Leave Last Name empty
3. Enter Postal Code: "12345"
4. Click Continue
- Expected: "Error: Last Name is required"

**Scenario 3: Empty Postal Code**
1. Enter First Name: "John"
2. Enter Last Name: "Doe"
3. Leave Postal Code empty
4. Click Continue
- Expected: "Error: Postal Code is required"

**Locators:**
- Error message: [data-test="error"]""",
        "content_type": "test_case",
        "agent_source": "manual",
        "external_id": "TC-008",
        "external_url": "https://www.saucedemo.com/checkout-step-one.html",
        "metadata": {"priority": "high", "module": "checkout", "application": "saucedemo", "automated": False}
    },
    {
        "title": "TC-009: Product Sorting - Price Low to High",
        "content": """**Test Case ID:** TC-009
**Title:** Verify product sorting by price (low to high)
**Priority:** Medium
**Module:** Inventory

**Preconditions:**
- User is logged in as standard_user
- User is on inventory page

**Test Steps:**
1. Click the sort dropdown (currently shows "Name (A to Z)")
2. Select "Price (low to high)"
3. Observe product order

**Expected Results:**
Products should be displayed in this order:
1. Sauce Labs Onesie - $7.99
2. Sauce Labs Bike Light - $9.99
3. Sauce Labs Bolt T-Shirt - $15.99
4. Test.allTheThings() T-Shirt (Red) - $15.99
5. Sauce Labs Backpack - $29.99
6. Sauce Labs Fleece Jacket - $49.99

**Locators:**
- Sort dropdown: .product_sort_container
- Product prices: .inventory_item_price""",
        "content_type": "test_case",
        "agent_source": "manual",
        "external_id": "TC-009",
        "external_url": "https://www.saucedemo.com/inventory.html",
        "metadata": {"priority": "medium", "module": "inventory", "application": "saucedemo", "automated": False}
    },
    {
        "title": "TC-010: Logout Functionality",
        "content": """**Test Case ID:** TC-010
**Title:** Verify logout functionality
**Priority:** High
**Module:** Navigation

**Preconditions:**
- User is logged in as standard_user
- User is on any page of the application

**Test Steps:**
1. Click the hamburger menu (☰) icon
2. Wait for menu to slide in
3. Click "Logout" option
4. Observe the result

**Expected Results:**
- User is redirected to login page
- URL shows https://www.saucedemo.com/
- Cart is cleared (no badge)
- Cannot access inventory without re-login

**Locators:**
- Hamburger menu: #react-burger-menu-btn
- Menu container: .bm-menu-wrap
- Logout link: #logout_sidebar_link""",
        "content_type": "test_case",
        "agent_source": "manual",
        "external_id": "TC-010",
        "external_url": "https://www.saucedemo.com",
        "metadata": {"priority": "high", "module": "navigation", "application": "saucedemo", "automated": False}
    },
]

# ── Documentation ───────────────────────────────────────────────────────────

DOCUMENTATION = [
    {
        "title": "SauceDemo Application Overview",
        "content": """# SauceDemo - Swag Labs Application

## Overview
SauceDemo (Swag Labs) is a sample e-commerce web application created by Sauce Labs for testing and training purposes. It provides a realistic shopping experience with intentional bugs and edge cases for quality assurance testing.

**URL:** https://www.saucedemo.com

## Application Architecture
- **Frontend:** React-based single-page application
- **Authentication:** Client-side credential validation
- **State Management:** Session-based cart persistence
- **Responsive:** Designed for desktop browsers

## Pages
1. **Login Page** (/) - User authentication
2. **Inventory Page** (/inventory.html) - Product catalog
3. **Product Detail** (/inventory-item.html) - Individual product view
4. **Cart Page** (/cart.html) - Shopping cart
5. **Checkout Step 1** (/checkout-step-one.html) - Customer information
6. **Checkout Step 2** (/checkout-step-two.html) - Order review
7. **Checkout Complete** (/checkout-complete.html) - Order confirmation

## Test Users
| Username | Purpose |
|----------|---------|
| standard_user | Normal flow testing |
| locked_out_user | Access denial testing |
| problem_user | UI bug testing |
| performance_glitch_user | Performance testing |
| error_user | Error handling testing |
| visual_user | Visual regression testing |

**Password for all users:** secret_sauce""",
        "content_type": "documentation",
        "agent_source": "manual",
        "external_id": "DOC-001",
        "external_url": "https://www.saucedemo.com",
        "metadata": {"category": "overview", "application": "saucedemo"}
    },
    {
        "title": "SauceDemo Element Locators Reference",
        "content": """# SauceDemo - Element Locators for Test Automation

## Login Page
| Element | Locator | Type |
|---------|---------|------|
| Username field | #user-name | ID |
| Password field | #password | ID |
| Login button | #login-button | ID |
| Error message | [data-test="error"] | Attribute |
| Error button (X) | .error-button | Class |

## Inventory Page
| Element | Locator | Type |
|---------|---------|------|
| Inventory list | .inventory_list | Class |
| Inventory item | .inventory_item | Class |
| Product name | .inventory_item_name | Class |
| Product price | .inventory_item_price | Class |
| Product image | .inventory_item_img | Class |
| Sort dropdown | .product_sort_container | Class |
| Add to cart (Backpack) | #add-to-cart-sauce-labs-backpack | ID |
| Add to cart (Bike Light) | #add-to-cart-sauce-labs-bike-light | ID |
| Add to cart (T-Shirt) | #add-to-cart-sauce-labs-bolt-t-shirt | ID |
| Add to cart (Jacket) | #add-to-cart-sauce-labs-fleece-jacket | ID |
| Add to cart (Onesie) | #add-to-cart-sauce-labs-onesie | ID |

## Cart Page
| Element | Locator | Type |
|---------|---------|------|
| Cart badge | .shopping_cart_badge | Class |
| Cart link | .shopping_cart_link | Class |
| Cart list | .cart_list | Class |
| Cart item | .cart_item | Class |
| Checkout button | #checkout | ID |
| Continue shopping | #continue-shopping | ID |
| Remove button | .cart_button | Class |

## Checkout Pages
| Element | Locator | Type |
|---------|---------|------|
| First name | #first-name | ID |
| Last name | #last-name | ID |
| Postal code | #postal-code | ID |
| Continue button | #continue | ID |
| Cancel button | #cancel | ID |
| Finish button | #finish | ID |
| Summary subtotal | .summary_subtotal_label | Class |
| Summary tax | .summary_tax_label | Class |
| Summary total | .summary_total_label | Class |
| Complete header | .complete-header | Class |

## Navigation Menu
| Element | Locator | Type |
|---------|---------|------|
| Hamburger menu | #react-burger-menu-btn | ID |
| Close menu | #react-burger-cross-btn | ID |
| All Items link | #inventory_sidebar_link | ID |
| About link | #about_sidebar_link | ID |
| Logout link | #logout_sidebar_link | ID |
| Reset App State | #reset_sidebar_link | ID |""",
        "content_type": "documentation",
        "agent_source": "manual",
        "external_id": "DOC-002",
        "external_url": "https://www.saucedemo.com",
        "metadata": {"category": "locators", "application": "saucedemo", "framework": "selenium"}
    },
    {
        "title": "SauceDemo Known Issues and Edge Cases",
        "content": """# SauceDemo - Known Issues and Edge Cases

## Problem User (problem_user) Issues
When logged in as problem_user, the following issues occur:

1. **Wrong Product Images**
   - All products display the same image (dog image)
   - Expected: Each product should show unique image

2. **Add to Cart Not Working**
   - Some products cannot be added to cart
   - Button click does not register

3. **Sorting Broken**
   - Product sorting does not work correctly
   - Products remain in original order

4. **Form Field Issues**
   - Last Name field may not accept input
   - Checkout validation may behave unexpectedly

## Performance Glitch User (performance_glitch_user) Issues
1. **Slow Response Times**
   - Login takes 3-5 seconds to respond
   - Page loads are intentionally delayed
   - Good for testing timeout handling

## Error User (error_user) Issues
1. **Intermittent Errors**
   - Random errors occur during checkout
   - Cart operations may fail sporadically
   - Good for error handling testing

## Visual User (visual_user) Issues
1. **Visual Misalignments**
   - Elements may be slightly misaligned
   - Used for visual regression testing
   - Compare screenshots with standard_user

## Edge Cases to Test
1. **Empty Cart Checkout** - Cannot proceed without items
2. **Special Characters** - Names with apostrophes, hyphens
3. **Long Input** - Very long names or postal codes
4. **Cart Limit** - Adding all 6 products
5. **Price Calculation** - Verify tax is exactly 8%
6. **Session Timeout** - Behavior after long inactivity
7. **Back Button** - Navigation history handling
8. **Direct URL Access** - Accessing pages without login""",
        "content_type": "documentation",
        "agent_source": "manual",
        "external_id": "DOC-003",
        "external_url": "https://www.saucedemo.com",
        "metadata": {"category": "known-issues", "application": "saucedemo"}
    },
]


async def ingest_data():
    """Ingest all SauceDemo data into the Knowledge Base."""
    
    # Combine all items
    all_items = REQUIREMENTS + USER_STORIES + TEST_CASES + DOCUMENTATION
    
    payload = {
        "project_id": "saucedemo",
        "agent_source": "manual",  # Required at top level
        "create_project_if_missing": True,
        "items": all_items
    }
    
    async with httpx.AsyncClient(timeout=120.0) as client:
        print(f"Ingesting {len(all_items)} items into SauceDemo project...")
        
        response = await client.post(
            f"{KB_URL}/api/ingest",
            json=payload
        )
        
        if response.status_code == 200:
            result = response.json()
            print(f"[OK] Successfully ingested data!")
            print(f"  - Items ingested: {result.get('items_ingested', 0)}")
            print(f"  - Items updated: {result.get('items_updated', 0)}")
            print(f"  - Items skipped: {result.get('items_skipped', 0)}")
            print(f"  - Project ID: {result.get('project_id')}")
        else:
            print(f"[FAIL] Failed to ingest: {response.status_code}")
            print(response.text)


if __name__ == "__main__":
    asyncio.run(ingest_data())
