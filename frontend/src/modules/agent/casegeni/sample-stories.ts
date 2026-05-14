import type { ProductDomainId } from "../components/DomainSamplePicker";

export const CASEGENI_DOMAIN_SAMPLES: Record<ProductDomainId, string> = {
  ecommerce: `Login with Username and Password

As a registered customer, I want to log in to the ecommerce platform using my username and password, So that I can access my account, view orders, and shop with my saved preferences.

ACCEPTANCE CRITERIA

AC1: Given a registered customer on the login page, When they enter a valid username and correct password and click 'Login', Then they are authenticated and redirected to the homepage within 2 seconds with their name displayed in the header.

AC2: Given a customer enters a valid username but an incorrect password, When they click 'Login', Then the error 'Invalid username or password. Please try again.' is displayed, the password field is cleared, and no account details are revealed.

AC3: Given a customer enters an incorrect password 5 consecutive times for the same account, When the fifth failed attempt is submitted, Then the account is temporarily locked for 15 minutes, the message 'Your account has been locked due to multiple failed login attempts. Try again after 15 minutes.' is shown, and an alert email is sent to the registered email address.

AC4: Given a customer on the login page, When they click 'Forgot Password?', Then they are taken to the password reset page where they can enter their registered email to receive a reset link valid for 30 minutes.

AC5: Given a successfully authenticated customer, When they close the browser and return within the session duration of 30 minutes, Then they remain logged in without being prompted to re-enter credentials, unless they explicitly logged out.`,

  banking: `Fund Transfer Between Own Accounts

As an online banking customer with more than one account, I want to transfer funds between my own accounts, So that I can manage my balances without visiting a branch.

ACCEPTANCE CRITERIA

AC1: Given a customer with two or more accounts logged into online banking, When they open the 'Transfer Between My Accounts' page, Then a list of their eligible source and destination accounts with masked account numbers and current balances is displayed.

AC2: Given the customer has selected valid source and destination accounts and entered an amount less than or equal to the source balance, When they click 'Transfer', Then a confirmation screen shows the transfer amount, both account numbers, and the expected new balances before finalising.

AC3: Given the customer confirms the transfer on the confirmation screen, When the request is processed, Then the funds are debited from the source, credited to the destination, a transaction reference number is generated, and both accounts are updated within 5 seconds.

AC4: Given the customer enters a transfer amount greater than the available balance in the source account, When they click 'Transfer', Then the error 'Insufficient funds. Please enter an amount up to the available balance.' is shown and the transfer is not submitted.

AC5: Given a transfer has been successfully completed, When the transaction is recorded, Then it appears in the transaction history of both accounts with the correct amount, timestamp, and reference number, and the customer receives an email and push notification.`,

  healthcare: `Book a Doctor Appointment Online

As a registered patient, I want to book an appointment with an available doctor online, So that I can secure a consultation slot without calling the clinic.

ACCEPTANCE CRITERIA

AC1: Given a logged-in patient on the 'Book Appointment' page, When they select a specialty and preferred date range, Then a list of doctors available within that range is displayed with doctor name, specialty, consultation fee, and earliest available slot.

AC2: Given the patient has selected a doctor, When they open the doctor's slot view, Then all available 15-minute slots for the next 14 days are displayed with already-booked slots disabled.

AC3: Given the patient selects an available slot and clicks 'Confirm Booking', When the request is processed, Then the slot is reserved, a booking ID is generated, and the patient sees a confirmation screen with doctor name, date, time, clinic address, and booking ID.

AC4: Given two patients attempt to book the same slot simultaneously, When the first booking is confirmed, Then the slot is locked and the second patient receives the error 'This slot has just been booked. Please select another.'

AC5: Given a successful booking, When the appointment is confirmed, Then an SMS and email with the booking details and a cancel/reschedule link are sent to the patient within 2 minutes, and the appointment appears in the patient's 'Upcoming Appointments' list.`,

  travel: `Search and Book a One-Way Flight

As a traveller, I want to search for available one-way flights between two cities on a specific date, So that I can compare options and book the most suitable flight.

ACCEPTANCE CRITERIA

AC1: Given a traveller on the flight search page, When they enter a valid origin city, destination city, and travel date and click 'Search', Then a list of available flights with airline, departure and arrival times, duration, number of stops, and total fare per passenger is displayed within 5 seconds.

AC2: Given the search results are displayed, When the traveller applies filters for non-stop flights or a maximum fare, Then the list refreshes to show only flights matching the selected filters while preserving the original search parameters.

AC3: Given the traveller selects a flight and clicks 'Book', When they proceed, Then they are taken to a passenger details page where they must enter full name, date of birth, and contact email matching the airline format.

AC4: Given valid passenger details and a successful payment, When the booking is confirmed, Then a PNR is generated, the e-ticket is displayed on screen, and an email with the PNR and itinerary is sent to the traveller's contact email within 2 minutes.

AC5: Given the traveller enters a departure date earlier than today's date, When they click 'Search', Then the error 'Departure date cannot be in the past.' is shown and the search is not executed.`,

  edtech: `Enroll in a Paid Online Course

As a registered learner, I want to enroll in a paid online course, So that I can access all course materials and track my progress.

ACCEPTANCE CRITERIA

AC1: Given a logged-in learner viewing a paid course's detail page, When they click 'Enroll Now', Then the checkout page is shown with the course title, instructor, price, applicable taxes, and total amount.

AC2: Given the learner completes a successful payment on the checkout page, When the payment gateway confirms the transaction, Then the learner is redirected to the course landing page, the course appears in their 'My Courses' list, and a receipt is emailed within 5 minutes.

AC3: Given the learner attempts to enroll in a course they are already enrolled in, When they click 'Enroll Now', Then the message 'You are already enrolled in this course.' is displayed and no payment is requested.

AC4: Given a payment failure during enrollment, When the gateway returns a failure response, Then the error 'Payment failed. Please try another method.' is shown, the learner is not enrolled, and no charge is made to their card.

AC5: Given a successful enrollment, When the learner opens any course lesson, Then their progress percentage is updated in real time and the next incomplete lesson is marked as 'Up Next' on the course dashboard.`,

  wms: `US‑01: ASN‑based Receiving

As a Warehouse Receiver, I want to receive goods against an Advance Shipment Notice (ASN) so that I can validate quantities, reduce manual entry, and speed up dock operations.

ACCEPTANCE CRITERIA

AC1: Given an ASN is pre-loaded from ERP, When the receiver opens the receiving screen, Then all expected line items with item codes, quantities, lot/serial numbers, and LPN/SSCC barcodes are displayed for validation.

AC2: Given the receiver scans an SSCC or LPN barcode, When the scanned barcode matches an expected ASN line, Then the system auto-populates item details and quantity, and the line status updates to "Received".

AC3: Given the receiver completes scanning all items, When the received quantity differs from the ASN expected quantity, Then the system captures the variance, flags the discrepancy, and generates a variance report for supervisor review.

AC4: Given a variance is detected, When the variance exceeds the configured receipt tolerance rules, Then the system blocks the receipt and requires supervisor override before proceeding.

US‑02: Blind Receiving

As a Warehouse Associate, I want blind receiving enabled so that I do not see expected quantities while receiving, reducing bias and errors.

ACCEPTANCE CRITERIA

AC1: Given the blind receiving mode is enabled in configuration, When the associate opens the receiving screen, Then expected quantities are hidden and only item descriptions and lot/serial fields are shown.

AC2: Given the associate completes a blind receipt, When the received quantities are submitted, Then the system compares actual vs expected quantities and captures any variance in the exception log.

AC3: Given a variance is found during blind receiving, When the variance exceeds the allowed threshold, Then the system routes the exception to the supervisor workbench for approval before the receipt is finalized.`,

  "food-delivery": `Place a Food Delivery Order

As a customer using the food delivery app, I want to place an order from a nearby restaurant, So that I can have meals delivered to my address.

ACCEPTANCE CRITERIA

AC1: Given a logged-in customer with a saved delivery address, When they open the app home screen, Then a list of restaurants currently accepting orders and delivering to that address is displayed with each restaurant's rating, estimated delivery time, and minimum order value.

AC2: Given the customer selects a restaurant and adds items to the cart, When the cart subtotal is below the restaurant's minimum order value, Then the 'Place Order' button is disabled and a message shows how much more needs to be added to meet the minimum.

AC3: Given a cart that meets the minimum order value, When the customer clicks 'Place Order' and completes payment, Then the order is confirmed, an order ID is generated, and the estimated delivery time and order status are shown on the tracking screen within 3 seconds.

AC4: Given an order has been placed successfully, When the restaurant accepts the order, Then the customer receives a push notification and the order status updates to 'Preparing' on the tracking screen.

AC5: Given an order is in 'Placed' status and no more than 60 seconds have elapsed since placement, When the customer clicks 'Cancel Order', Then the order is cancelled, a full refund is initiated to the original payment method, and the refund status is shown to the customer.`,

  telecom: `Recharge a Prepaid Mobile Plan

As a prepaid mobile customer, I want to recharge my plan online, So that I can restore my talk time, data, and validity without visiting a store.

ACCEPTANCE CRITERIA

AC1: Given a logged-in prepaid customer on the recharge page, When they enter their mobile number, Then the current plan details including remaining balance, data usage, and validity date are displayed.

AC2: Given the customer selects a recharge plan and proceeds to payment, When the payment is successful, Then the plan benefits are activated within 30 seconds, the new validity and balance are reflected on the dashboard, and a confirmation SMS is sent.

AC3: Given the customer enters an invalid or non-prepaid mobile number, When they click 'Proceed', Then the error 'Please enter a valid prepaid mobile number.' is shown and the recharge flow is not initiated.

AC4: Given a payment failure during recharge, When the gateway returns a failure response, Then the error 'Payment failed. No amount has been deducted.' is displayed, the existing plan remains unchanged, and the customer can retry.

AC5: Given a successful recharge, When the customer views their transaction history, Then the recharge appears with the plan name, amount, date, and transaction reference number.`,

  mcs: `Track a Cargo Shipment

As a logistics coordinator, I want to track the real-time status of a cargo shipment, So that I can provide accurate delivery estimates to customers and handle exceptions proactively.

ACCEPTANCE CRITERIA

AC1: Given a logged-in coordinator on the shipment tracking page, When they enter a valid tracking number or bill of lading, Then the shipment details including origin, destination, current location, carrier, and estimated arrival are displayed.

AC2: Given the shipment is in transit, When a checkpoint update is received from the carrier, Then the tracking timeline updates with the new location, timestamp, and status within 5 minutes of the carrier scan.

AC3: Given the shipment has a customs hold or exception, When the status changes to 'Exception', Then the coordinator receives an email alert with the exception reason, and the shipment is flagged in the dashboard with a red indicator.

AC4: Given the coordinator searches for a tracking number that does not exist, When they click 'Track', Then the error 'No shipment found for the provided tracking number.' is displayed.

AC5: Given a shipment has been delivered, When the proof of delivery is uploaded by the driver, Then the delivery confirmation with recipient name, signature image, and timestamp is visible on the tracking page.`,
};
