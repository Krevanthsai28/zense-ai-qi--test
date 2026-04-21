/**
 * Test data for login scenarios.
 *
 * Can be used with Playwright's built-in parameterisation:
 * ```ts
 * for (const data of loginTestData) {
 *   test(`Login: ${data.description}`, async ({ loginPage }) => {
 *     await loginPage.login(data.username, data.password);
 *   });
 * }
 * ```
 */
export const loginTestData = [
  {
    description: "valid admin credentials",
    username: "admin@example.com",
    password: "Admin@2024",
    expectedResult: "pass",
  },
  {
    description: "valid standard user",
    username: "user@example.com",
    password: "User@2024",
    expectedResult: "pass",
  },
  {
    description: "invalid email format",
    username: "invalid-email",
    password: "SomePass123",
    expectedResult: "fail",
  },
  {
    description: "wrong password",
    username: "admin@example.com",
    password: "WrongPassword",
    expectedResult: "fail",
  },
  {
    description: "blank username",
    username: "",
    password: "SomePass123",
    expectedResult: "fail",
  },
  {
    description: "blank password",
    username: "admin@example.com",
    password: "",
    expectedResult: "fail",
  },
];
