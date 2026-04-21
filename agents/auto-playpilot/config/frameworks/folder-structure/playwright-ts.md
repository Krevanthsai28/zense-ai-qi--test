# Folder structure for playwright automation framework
playwright-ui-automation/
├── package.json
├── playwright.config.ts
├── tsconfig.json
├── tests/
├── pages/
├── fixtures/
├── utils/
├── test-data/
├── hooks/
├── reports/

# Files to include
- package.json () - To Manage all the dependencies
- playwright.config.ts - To handle the browser capabilities
- tsconfig.json - To handle the typescript module configuration
- .env - File to manage the env properties
- .gitignore - to handle the files that need to be ignored 
- hooks / global-setup.ts - to handle browser tear down operations, Reports
- fixtures - to reuse the function declaration 