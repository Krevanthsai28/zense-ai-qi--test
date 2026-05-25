# TestScriptGen JMeter API Bundle

Tool Version: Apache JMeter 5.6.3

This bundle contains a JMeter API test plan for the TestScriptGen journey based on the provided Agent 2 script logic. The test plan is designed to run against a parameterized base URL and supports correlation, assertions, and environment-specific execution.

## Contents

- `TestScriptGen_API.jmx`
- `credentials.csv`
- `env.properties` or `env_<name>.properties` if multiple environments are provided

## Prerequisites

- Apache JMeter 5.6.3 installed
- Java 11 or later
- Network access to the target API
- Optional: InfluxDB and Grafana for metrics visualization

## Project Structure

- `test-plans/TestScriptGen_API.jmx`
- `data/credentials.csv`
- `env.properties`

If multiple environments are provided, use one properties file per environment, for example:

- `env_qa1.properties`
- `env_qa2.properties`

## Parameterization

The test plan uses parameterized properties and does not hardcode the hostname.

Required runtime properties:

- `protocol`
- `base_url`
- `no.of.threads`
- `rampup.seconds`
- `test.duration.seconds`

Example `env.properties`:

protocol=https
base_url=api.example.com
no.of.threads=1
rampup.seconds=1
test.duration.seconds=30

If multiple environments are used, each environment file must contain its own `base_url` value and the test plan must reference `${base_url}` only.

## Authentication

The source logic specifies OAuth2 authentication. The JMeter test plan should include the authentication flow defined in the JMX and reuse the extracted token for downstream requests when applicable.

Authentication handling should follow these rules:

- Extract token using a built-in JMeter Regex Extractor
- Reuse the token with `${token}` in subsequent requests
- Do not hardcode credentials or tokens in the test plan

If the API flow does not require the token for a specific request, the request should still remain valid and use only the headers defined in the source logic.

## Correlation

The following dynamic values are correlated in the test plan:

- `petId`
- `id`
- `orderId`
- `username`
- `token`

Correlation usage:

- `petId` is extracted from `GET /pet/{petId}` and reused in:
  - `POST /pet/{petId}/uploadImage`
  - `POST /pet/{petId}`
  - `DELETE /pet/{petId}`
- `id` is extracted from `POST /pet` and reused in `PUT /pet`
- `orderId` is extracted from `POST /store/order` and reused in:
  - `GET /store/order/{orderId}`
  - `DELETE /store/order/{orderId}`
- `username` is extracted from `GET /user/{username}` and reused in:
  - `PUT /user/{username}`
  - `DELETE /user/{username}`
- `token` is extracted from `GET /user/login` and can be reused for downstream authenticated calls if needed

## Assertions

Each transaction includes HTTP status validation based on the source logic. The expected status codes are enforced per step, including multi-status assertions where applicable.

Expected validations include:

- `200`
- `201`
- `204`
- `400`
- `404`
- `405`

Where the source logic specifies multiple acceptable outcomes, the JMeter assertions should validate the allowed status code set exactly as defined.

## Data Parameterization

The bundle includes `credentials.csv` for data-driven execution.

Typical columns:

- `username`
- `password`

If the test plan uses additional data fields for request payloads, those values should be supplied through JMeter variables, CSV data, or properties files rather than hardcoded values.

## Execution

Run the test plan with a properties file:

jmeter -n -t test-plans/TestScriptGen_API.jmx -q env.properties -l results.jtl

For a specific environment:

jmeter -n -t test-plans/TestScriptGen_API.jmx -q env_qa1.properties -l results_qa1.jtl

## Notes on the API Flow

- Each step in the logic is implemented as exactly one transaction/sampler/request.
- The base URL is always referenced through `${base_url}` and must not be hardcoded in the JMX.
- Request headers are taken only from the provided logic.
- Request bodies use the payload structure from the source logic.
- Placeholder values such as `<value>` and `<field>` must be replaced through parameterization before execution if the API requires concrete data.

## Monitoring and Reporting

For performance analysis, it is recommended to enable JMeter backend metrics collection and visualize results in Grafana via InfluxDB.

Recommended metrics:

- Average response time
- p90, p95, p99 latency
- Throughput
- Error rate
- Active threads over time

## Troubleshooting

If the test does not run as expected:

- Verify `base_url` is set correctly in the properties file
- Confirm the API is reachable from the test machine
- Ensure the JMeter version is 5.6.3
- Check that extracted variables such as `petId`, `id`, `orderId`, `username`, and `token` are being populated correctly
- Review response assertions for status code mismatches
- Validate that any required CSV data file is present and formatted correctly

## Setup Checklist

- Install JMeter 5.6.3
- Place `TestScriptGen_API.jmx` in `test-plans/`
- Place `credentials.csv` in `data/`
- Create `env.properties` or environment-specific properties files
- Confirm `${base_url}` is used in the JMX
- Run the test in non-GUI mode for load execution

## Execution Guidance

Recommended workflow:

1. Validate the test plan in JMeter GUI with a single thread
2. Confirm all correlations are working
3. Confirm all assertions pass
4. Run a short non-GUI smoke test
5. Execute the full load test with the desired thread and duration settings

## Support

This bundle is intended for the TestScriptGen API journey and follows the provided Agent 2 logic exactly. If the upstream API contract changes, update the source logic and regenerate the JMeter test plan accordingly.