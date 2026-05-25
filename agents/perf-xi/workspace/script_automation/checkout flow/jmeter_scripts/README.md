# JMeter Performance Test: Login, Dashboard Navigation and Employee Profile Management

This document provides instructions for setting up, running, and understanding the JMeter performance test for the "Login, Dashboard Navigation and Employee Profile Management" scenario.

## 1. Overview

This JMeter test script simulates a user journey involving:
*   Logging into the OrangeHRM application.
*   Navigating to the Dashboard.
*   Retrieving Dashboard widget data.
*   Navigating to the PIM (Personnel Information Management) Employee List.
*   Searching for employees.
*   Opening an employee's profile.

The script is designed for HTTP/HTML protocol, focusing on server-side response times and data flow, rather than browser rendering.

**Tool:** Apache JMeter 5.6.3
**Script Type:** Web (HTTP/HTML)
**Application URL:** `https://opensource-demo.orangehrmlive.com` (default, configurable)

## 2. Prerequisites

*   **Java Development Kit (JDK):** Version 8 or higher.
*   **Apache JMeter:** Version 5.6.3 (download from [JMeter Website](https://jmeter.apache.org/download_jmeter.cgi)).
*   **JMeter Plugins Manager:** Recommended for easy installation of additional plugins if needed (though this script primarily uses core JMeter features).

## 3. Project Structure

The project is organized into a modular structure for maintainability:

```
/<ProjectName>
  /test-plans
    └── Login_Dashboard_Employee_Profile_Management.jmx
  /data
    └── credentials.csv
  /config
    └── env.properties
  README.md
```

*   `test-plans/Login_Dashboard_Employee_Profile_Management.jmx`: The main JMeter test plan file.
*   `data/credentials.csv`: CSV file containing test user credentials.
*   `config/env.properties`: Configuration file for environment-specific settings and load parameters.
*   `README.md`: This instruction file.

## 4. Setup Instructions

1.  **Download JMeter:** If you haven't already, download and extract Apache JMeter 5.6.3.
2.  **Place Project Files:** Copy the `test-plans`, `data`, and `config` folders, along with this `README.md`, into your desired project directory.
3.  **Update `env.properties`:**
    *   Open `config/env.properties`.
    *   Verify or update the `base_url` to match your target OrangeHRM instance (default is `opensource-demo.orangehrmlive.com`).
    *   Adjust `no.of.threads`, `rampup.seconds`, `test.duration.seconds`, and `loop.count` as per your test requirements.
    *   `think.time.ms` controls the user pause between transactions.
4.  **Update `credentials.csv`:**
    *   Open `data/credentials.csv`.
    *   Ensure it contains the `username` and `password` columns.
    *   Populate with valid test user credentials for your OrangeHRM instance. Example:
        ```csv
        username,password
        admin,admin123
        testuser1,password123
        ```
5.  **InfluxDB Backend Listener (Optional):**
    *   If you plan to integrate with InfluxDB and Grafana for real-time monitoring, ensure your InfluxDB instance is running.
    *   Open the `.jmx` file in JMeter GUI.
    *   Locate the `Backend Listener` element.
    *   Update the `influxdbUrl`, `application`, `testTitle`, and `influxdbToken` parameters with your specific InfluxDB configuration.

## 5. Test Data

The `data/credentials.csv` file is used for data-driven testing. It provides `username` and `password` for each virtual user. The CSV Data Set Config in the JMeter script is configured to read this file.

## 6. Parameterization

The script is highly parameterized to allow flexible execution without modifying the `.jmx` file:

*   **Environment Variables (`config/env.properties`):**
    *   `protocol`: `https` (default)
    *   `base_url`: `opensource-demo.orangehrmlive.com` (target hostname)
    *   `no.of.threads`: Number of virtual users (VUs).
    *   `rampup.seconds`: Time (in seconds) for all VUs to start.
    *   `test.duration.seconds`: Total duration of the test (in seconds).
    *   `loop.count`: Number of iterations per thread (if `test.duration.seconds` is not used).
    *   `think.time.ms`: Default think time in milliseconds between transactions.

*   **JMeter User Defined Variables:**
    *   `Protocol`: `${protocol}`
    *   `Base_URL`: `${base_url}`

These variables are referenced throughout the script (e.g., `${base_url}`) to ensure easy environment switching.

## 7. Running the Test

It is recommended to run JMeter tests from the command line for performance and stability.

1.  **Navigate to JMeter `bin` directory:**
    ```bash
    cd <path_to_jmeter_home>/bin
    ```
2.  **Execute the test:**
    ```bash
    ./jmeter -n -t <path_to_project>/test-plans/Login_Dashboard_Employee_Profile_Management.jmx -q <path_to_project>/config/env.properties -l <path_to_results>/results.jtl -e -o <path_to_dashboard_output>
    ```
    *   `-n`: Non-GUI mode.
    *   `-t`: Path to the `.jmx` test plan file.
    *   `-q`: Path to the properties file (`env.properties`) for overriding variables.
    *   `-l`: Path to the `.jtl` results file (e.g., `results/results.jtl`).
    *   `-e -o`: Generate HTML dashboard report after the test (specify an empty directory for `<path_to_dashboard_output>`).

**Example:**
```bash
./jmeter -n -t /Users/youruser/JMeterProjects/OrangeHRM/test-plans/Login_Dashboard_Employee_Profile_Management.jmx -q /Users/youruser/JMeterProjects/OrangeHRM/config/env.properties -l /Users/youruser/JMeterProjects/OrangeHRM/results/results.jtl -e -o /Users/youruser/JMeterProjects/OrangeHRM/dashboard_report
```

## 8. Monitoring & Reporting

*   **JMeter HTML Dashboard:** The `-e -o` flags in the run command will generate a comprehensive HTML report at the specified output directory after the test completes.
*   **View Results Tree:** Included in the `.jmx` for debugging purposes (disabled by default for non-GUI runs).
*   **InfluxDB + Grafana (Recommended):** The script includes a `Backend Listener` configured for InfluxDB. This allows for real-time monitoring of test metrics in Grafana. Ensure your InfluxDB and Grafana instances are correctly configured and the `Backend Listener` parameters in the `.jmx` are updated.

## 9. Script Details

### Core Components

*   **HTTP Cookie Manager:** Handles session cookies automatically.
*   **HTTP Cache Manager:** Simulates browser caching behavior.
*   **HTTP Header Manager:** Sets common HTTP headers (e.g., `User-Agent`, `Accept`, `Content-Type`).
*   **User Defined Variables:** For global parameters like `Protocol` and `Base_URL`.
*   **CSV Data Set Config:** Reads `username` and `password` from `data/credentials.csv`.

### Transactions (Transaction Controllers with "Generate Parent Sampler = true")

Each logical user action is grouped into a transaction for clear reporting.

*   **T01_Open_Application_Homepage:** Navigates to the base URL.
*   **T02_Navigate_to_Login_Page:** Accesses the login page.
*   **T03_Enter_Username:** (Placeholder for data input, actual HTTP request is in T05)
*   **T04_Enter_Password:** (Placeholder for data input, actual HTTP request is in T05)
*   **T05_Submit_Login_Request:** Submits credentials via POST request.
    *   **Assertions:** Checks for successful login response.
*   **T06_Capture_Authentication_Token_Session_ID:** Extracts dynamic authentication tokens or session IDs.
    *   **Correlation:** Uses Regular Expression Extractor to capture `auth_token` and `session_id` from the login response. These are then reused in subsequent requests.
*   **T07_Validate_Login_Success_and_Redirect_to_Dashboard:** Validates the login outcome.
*   **T08_Think_Time:** User pause.
*   **T09_Load_Dashboard_Page:** Loads the main dashboard UI.
*   **T10_Retrieve_Dashboard_Widgets_Data:** Simulates API calls for various dashboard widgets.
*   **T11_Think_Time:** User pause.
*   **T12_Navigate_to_PIM_Employee_List_Page:** Navigates to the PIM module.
*   **T13_Think_Time:** User pause.
*   **T14_Enter_Search_Parameters_and_Apply_Filters:** (Placeholder for data input, actual HTTP request is in T15)
*   **T15_Execute_Employee_Search_Query:** Submits search criteria to filter employee list.
*   **T16_Capture_Search_Results_and_Extract_Employee_ID:** Extracts `employee_id_from_search` and `total_search_results` from the search response.
    *   **Correlation:** `employee_id_from_search` is used in the next step.
*   **T17_Think_Time:** User pause.
*   **T18_Open_Employee_Profile_Page:** Opens a specific employee's profile using the extracted ID.

### Assertions

*   **HTTP Status Code Assertions:** Verifies expected HTTP response codes (e.g., 200 OK).
*   **Response Assertion:** Checks for specific text content in the response body to confirm successful page loads or data presence (e.g., "login success", "module keyword").

### Correlations

*   **Authentication Token/Session ID:** Extracted after login and passed in subsequent request headers or parameters to maintain the user session.
*   **Employee ID:** Extracted from search results and used to navigate to a specific employee's profile.

### Think Time

`Constant Timer` elements are used to simulate realistic user pauses between transactions, improving the realism of the load test. The duration is parameterized via `think.time.ms` in `env.properties`.