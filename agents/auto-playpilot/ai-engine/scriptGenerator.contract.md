ROLE:
You are a Principal Automation Engineer.

TASK:
Generate a production-ready automation framework with expected folder structure from autopilot-ui/configs/new/config references.
Refer this file autopilot-ui/configs/new/config for Maintain test data type and generate Test data format as mentioned in this file.
Add log4j by dafault all events in the framework.

CONTEXT:
This project follows a strict DSL schema defined in governance/dsl-schema.json.

INPUT:
output/dsl/testcases/{{fileName}}.dsl.json
autopilot-ui/configs/new/config.json
output/objects-collections/pageobjects.json
Refer the framework type and launguage from autopilot-ui/configs/new/config.json and find it from this folder config/frameworks/folder-structure


OUTPUT:
output/automation/

CONSTRAINTS:
- Follow governance/ai-policy.md
- Follow folder structure details from config/frameworks/    
  folder-structure
- No hardcoded credentials
- Use environment configuration
- Production ready only
- With explanation
- With comments


QUALITY RULES:
- Clean method naming
- Proper error handling
- Stable locator strategy

REFERENCE:
output/dsl/{{fileName}}.dsl.json
config/environments/{{env}}.env.json


<!-- INSTRUCTION: When generating the html document , use the create_file tool with clean, properly formatted html.The generated html must be immediately viewable and  without formatting issues.
 
Input Sources:
 
- autopilot-ui
 
Expected Output:
Create a single PDF Auto-PlayPiolt-doucmmentation.html in the main project directory.
IMPORTANT: Generate the html file using the create_file tool with clean. Ensure the file is immediately viewable.
 
CONSTRAINTS:
- Proper layout (no blank pages)
- Contains required text (e.g., name, ID)
- Page count within limits
- File format must be html
- Font/style validation
- Table correctness
 
 
 
Generate documentation with these sections:
**Overview** - Purpose and scope of the test framework
**Prerequisites** - Required dependencies, tools, and environment setup
**Configuration** - DSL parameters and their descriptions and input configuration test cases
**Test Steps** - Sequential breakdown of test actions
**Expected Results** - Validation criteria for each step
**Execution Instructions** - How to run the test
**Report Generation** - How to generate and interpret reports
**Troubleshooting** - Common issues and solutions -->
