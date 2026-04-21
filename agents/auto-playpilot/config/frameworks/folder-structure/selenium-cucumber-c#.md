# Folder structure for cucumber automation framework
"cucumber-ui-automation/
│
├── cucumber-ui-automation.csproj
├── packages.config
├── app.config (optional)
├── .gitignore
│
├── Features/
│   ├── login.feature
│   ├── checkout.feature
│   ├── StepDefinitions/
│   │   ├── LoginSteps.cs
│   │   └── CheckoutSteps.cs
│   └── Hooks/
│       └── Hooks.cs
│
├── Pages/
│   ├── LoginPage.cs
│   └── CheckoutPage.cs
│
├── Utilities/
│   ├── ConfigReader.cs
│   ├── Logger.cs
│   └── Helper.cs
│
├── Specs/
│   ├── LoginTests.cs
│   └── CheckoutTests.cs
│
├── Reports/
└── Screenshots/"

# Files to include
- packages.config
- Features
- Pages
- Utilities
- Specs