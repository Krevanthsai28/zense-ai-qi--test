# Story Type Selection Feature

## Overview

Added the ability for users to select which types of user stories to generate as samples when creating a Demo Pack. This gives users control over the focus areas of the auto-generated draft stories.

## Feature Description

When creating a Demo Pack, users can now select from 6 story type categories:

1. **UI / Functional** - Core user interface workflows
2. **API / Integration** - Backend and API scenarios
3. **Security** - Security and authentication testing
4. **Accessibility** - WCAG and a11y compliance
5. **Performance** - Load, stress, and speed tests
6. **Visual Testing** - UI regression and screenshots

By default, all types are selected. Users can deselect any categories they don't need for their demo.

## Implementation

### Frontend Changes

**1. DemoBuilderStudio.tsx** (`frontend/src/modules/project/components/`)
- Added state: `selectedStoryTypes` (default: all 6 types selected)
- Added new UI section (Section 5) with checkbox grid for story type selection
- Each checkbox shows:
  - Type name and icon-style checkbox
  - Description of what that type covers
  - Visual feedback (border color, background) when selected
- Summary text shows count of selected types
- Passes selected types to `generateKBSampleStories()` API call

**2. kbClient.ts** (`frontend/src/lib/`)
- Updated `generateKBSampleStories()` function signature
- Added optional `storyTypes?: string[]` parameter
- Forwards to backend API

### Backend Changes

**3. kb.controller.ts** (`backend/src/modules/kb/`)
- Updated `GenerateSampleStoriesBody` interface
- Added optional `storyTypes?: string[]` field
- Passes to service layer

**4. kb.service.ts** (`backend/src/modules/kb/`)
- Updated `generateSampleStories()` input type
- Added story type label mappings (internal IDs → human-readable descriptions)
- Modified LLM prompt to include focus area guidance when types are selected
- Prompt instructs LLM to:
  - Cover the selected types across the 3 stories
  - Ensure diversity (one type per story)
  - Use the type-specific context (security, performance, etc.)

## User Experience

### Before
- User creates Demo Pack → 3 generic user stories auto-generated
- No control over story focus areas

### After
- User creates Demo Pack → selects desired story types from 6 categories
- 3 user stories generated covering the selected types
- Stories are more targeted to the demo scenario (e.g., security-focused demo gets security stories)

## Example Use Cases

**Security-Focused Demo:**
- User selects only: Security, API, Performance
- Generated stories cover: OAuth flow, API rate limiting, load testing

**Accessibility Audit Demo:**
- User selects: Accessibility, UI, Visual Testing
- Generated stories cover: screen reader navigation, keyboard shortcuts, color contrast

**Full-Stack Demo:**
- User keeps all 6 types selected (default)
- Generated stories cover diverse areas: UI workflow, API integration, security check

## Technical Notes

- All 6 types are selected by default to maintain backward compatibility
- If no types are selected, the backend generates generic stories (same as before)
- The LLM prompt includes type descriptions to guide generation:
  - `ui` → "core user interface workflows"
  - `api` → "backend and API scenarios"
  - `security` → "authentication, authorization, data protection"
  - `accessibility` → "WCAG compliance, screen readers, keyboard navigation"
  - `performance` → "load time, scalability, stress testing"
  - `visual-testing` → "UI regression, screenshot comparisons"

## Files Modified

1. `frontend/src/modules/project/components/DemoBuilderStudio.tsx`
2. `frontend/src/lib/kbClient.ts`
3. `backend/src/modules/kb/kb.controller.ts`
4. `backend/src/modules/kb/kb.service.ts`

## Testing

To test this feature:

1. Navigate to Projects → Create Demo Pack
2. Fill in project details (name, URL, description)
3. Select a workflow template
4. Select a Jira project
5. In the new "Sample Story Types" section, toggle different story types
6. Observe the summary text updating
7. Create the Demo Pack
8. Check the generated Jira stories match the selected types

## Future Enhancements

- Allow users to specify number of stories per type (e.g., 2 security + 1 accessibility)
- Add more story types (e.g., mobile, integration, data migration)
- Save user's preferred story type selections as defaults
- Show preview of what stories will be generated before creating Demo Pack
