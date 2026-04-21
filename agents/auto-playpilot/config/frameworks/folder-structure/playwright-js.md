# Folder structure for playwright automation framework
playwright-ui-automation/
│
├── package.json
├── playwright.config.js
├── .env
├── .gitignore
├── tests/
├── pages/
├── fixtures/
├── utils/
├── test-data/
├── hooks/
├── reports/

# Files to include
- package.json () - To Manage all the dependencies
- playwright.config.js - To handle the browser capabilities
- .env - File to manage the env properties
- .gitignore - to handle the files that need to be ignored 
- hooks / global-setup - to handle browser tear down operations, Reports
- fixtures - to resue the function declaration 