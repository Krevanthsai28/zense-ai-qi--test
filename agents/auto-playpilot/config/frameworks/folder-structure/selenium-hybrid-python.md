# Folder structure for hybrid automation framework
"HybridFramework/
│
├── requirements.txt
├── pytest.ini
├── README.md
│
├── config/
│   ├── config.yaml
│   └── logging.conf
│
├── testdata/
│   ├── testdata.xlsx
│   ├── testdata.csv
│   └── testdata.json
│
├── src/
│   ├── base/
│   │   ├── base_test.py
│   │   ├── driver_factory.py
│   │   └── base_page.py
│   │
│   ├── pages/                     # Page Object Model Layer
│   │   ├── login_page.py
│   │   ├── home_page.py
│   │   └── dashboard_page.py
│   │
│   ├── keywords/                  # Keyword Driven Layer
│   │   ├── keyword_engine.py
│   │   ├── keywords.py
│   │   └── locator_repository.py
│   │
│   ├── utilities/
│   │   ├── excel_utils.py
│   │   ├── config_reader.py
│   │   ├── logger.py
│   │   ├── wait_utils.py
│   │   ├── screenshot_utils.py
│   │   └── common_utils.py
│   │
│   └── constants/
│       └── framework_constants.py
│
├── tests/
│   ├── test_login.py
│   ├── test_dashboard.py
│   └── conftest.py
│
├── reports/
│   ├── html_reports/
│   ├── allure_results/
│   └── screenshots/
│
└── logs/"

# Files to include
- base
- pages
- keywords
- utilities
- config.properties
- tests
- runners
- dataproviders
- logs