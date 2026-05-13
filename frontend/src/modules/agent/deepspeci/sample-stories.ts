import type { ProductDomainId } from "../components/DomainSamplePicker";

export const DEEPSPECI_DOMAIN_SAMPLES: Record<ProductDomainId, string> = {
  ecommerce: `User Story 1
User should be able to login with username and password.
As a user I want to login to the ecommerce site using my username and password so I can access my account and orders.
User enters username and password and clicks login and it should let them in.

Acceptance:
- User enters username and password
- Click login button
- User gets into their account
- Wrong password should show error
- Should go to homepage after login
- Remember me option maybe

Notes:
- Password should be hidden
- Too many wrong attempts should block user maybe
- Forgot password link should be there
- Session should not expire too fast
- Guest users cant see orders
- Social login also good to have`,

  banking: `User Story 1
Customer need to transfer money to other people from their account.
As a customer I want send money to my friends and family using the bank app.
User picks account, enters amount and beneficiary details and clicks send and money goes.

Acceptance:
- Select source account
- Enter receiver name and account number
- Enter amount
- Confirm and send
- Money should be deducted
- Receiver should get it

Notes:
- Only valid accounts
- Daily limit should be checked
- OTP or password confirmation
- SMS notification should go
- Transaction history should update
- Failed transactions should refund`,

  healthcare: `User Story 1
Patient should book appointment with doctor through app.
As a patient i want to book appointment online so i dont have to call hospital or wait in line.
User chooses doctor and slot and books.

Acceptance:
- Show list of available doctors
- Show their available slots
- Patient picks one slot
- Booking gets confirmed
- Get confirmation SMS

Notes:
- Cant book slots already taken
- Should allow cancel
- Payment needed for some doctors
- Doctor should see new booking
- Reschedule option good to have`,

  travel: `User Story 1
User should search and book flight tickets.
As a traveller I want to book flight online so i dont go to travel agent.
User enters from and to cities and date and picks a flight and pays.

Acceptance:
- Enter source and destination
- Select travel date
- Show flight list with price
- User picks one
- Make payment
- Ticket is issued

Notes:
- One way and round trip
- Show price clearly
- Seat selection maybe
- Email ticket should come
- Baggage info somewhere
- Cancel and refund policy`,

  edtech: `User Story 1
Student can enroll in courses on the platform.
As a learner I want to join any course I like so that I can learn new skills.
User browses courses, picks one and enrolls.

Acceptance:
- Show list of courses
- Student clicks enroll
- Pay if paid course
- Access is granted
- Student can start learning

Notes:
- Free courses dont need payment
- Some courses have prerequisites maybe
- Progress should be tracked
- Certificate at end
- Refund if not satisfied`,

  telecom: `User Story
As a user,
I want to create and share quotes,
So that processes move faster and all stakeholders have visibility.

Acceptance Criteria
AC1: User should be able to create quotes without issues
AC2: Quotes should reflect accurate pricing
AC3: Sharing functionality should work seamlessly
AC4: System performance should be responsive
AC5: Errors should be minimal and infrequent`,

  mcs: `User Story
As a website visitor, I want to navigate the SITA website, search for solutions, and view service details, so that I can discover relevant products, understand their value, and contact SITA if needed.

Acceptance Criteria
AC1: The homepage loads successfully.
AC2: The main navigation is visible and usable.
AC3: Users can browse solution categories.
AC4: Users can search for a solution or topic.
AC5: Solution pages display clear descriptions, benefits, and related resources.
AC6: Users can access contact or inquiry options from solution pages.
AC7: The website is responsive across desktop and mobile devices.`,

  wms: `US‑01: ASN‑based Receiving
User Story
As a Warehouse Receiver, I want to receive goods against an Advance Shipment Notice (ASN) so that I can validate quantities, reduce manual entry, and speed up dock operations.
Acceptance Criteria
ASN is pre‑loaded from ERP
Receiver can scan SSCC / LPN
System validates item, quantity, lot/serial
Variance captured and reported
Oracle WMS Mapping
ASN Receiving
Inbound Logistics
Mobile RF Receiving
Receipt Tolerance Rules

US‑02: Blind Receiving
User Story
As a Warehouse Associate, I want blind receiving enabled so that I do not see expected quantities while receiving, reducing bias and errors.
Acceptance Criteria
Expected quantity hidden
Variance captured post‑receipt
Supervisor approval required for exceptions
Oracle WMS Mapping
Blind Receipt Configuration
Exception Management
Supervisor Workbench`,

  "food-delivery": `User Story 1
User orders food from the app.
As a hungry user I want to order food online so that i dont need to cook or go out.
User picks restaurant, selects items and places order.

Acceptance:
- Show nearby restaurants
- Add items to cart
- Enter delivery address
- Pay and place order
- Order is confirmed

Notes:
- Delivery time estimate
- Track the order
- Cancel within few minutes
- Rate food after delivery
- Apply coupons
- Contact delivery person`,
};
