# Test Data Files

Place your `.xlsx` test data files in this directory.

## LoginTestData.xlsx

| Column            | Description                                    |
|-------------------|------------------------------------------------|
| `username`        | Login username or email address                |
| `password`        | Login password                                 |
| `expected_result` | `pass` = login should succeed, `fail` = should fail |

### Sample data (Sheet name: **LoginData**)

| username             | password       | expected_result |
|----------------------|----------------|-----------------|
| valid@example.com    | ValidPass123   | pass            |
| admin@example.com    | Admin@2024     | pass            |
| invalid@user.com     | WrongPass      | fail            |
| notexist@example.com | AnyPassword    | fail            |

## Naming convention

`<Feature>TestData.xlsx` — e.g. `LoginTestData.xlsx`, `SearchTestData.xlsx`

## Referencing in tests

```java
ExcelDataReader reader = new ExcelDataReader(ConfigReader.getTestDataPath() + "LoginTestData.xlsx");
List<Map<String, String>> rows = reader.getSheetDataAsMaps("LoginData");
reader.closeWorkbook();
```

Or use the built-in DataProvider helper:

```java
@DataProvider(name = "loginData")
public Object[][] loginData() {
    ExcelDataReader reader = new ExcelDataReader(ConfigReader.getTestDataPath() + "LoginTestData.xlsx");
    Object[][] data = reader.getDataForProvider("LoginData");
    reader.closeWorkbook();
    return data;
}
```
