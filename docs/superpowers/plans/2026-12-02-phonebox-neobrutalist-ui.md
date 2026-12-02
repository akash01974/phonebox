# PhoneBox Neo-Brutalist UI Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply the approved neo-brutalist visual system to both the Android phone panel and desktop settings UI without changing behavior.

**Architecture:** Make a CSS-first change in the existing two surfaces. The phone panel keeps its existing DOM, widget geometry, themes, and runtime selectors; the settings editor keeps its inline HTML and JavaScript hooks while replacing the visual tokens and component treatments in its embedded stylesheet.

**Tech Stack:** Plain HTML, CSS, JavaScript, Android WebView, .NET-served settings page, Playwright UI tests.

**Spec:** `docs/superpowers/specs/2026-12-02-phonebox-neobrutalist-ui-design.md`

## Global Constraints

- Preserve widget rendering, page navigation, settings flows, API calls, localization, accessibility semantics, and test selectors.
- No new widgets, settings, integrations, product features, backend changes, or dependency additions.
- No blur, glassmorphism, soft shadows, neon glow, hue gradients, or mid-range gray surfaces in the redesigned UI.
- Use cream `#FFFDF5`, black `#000000`, hot red `#FF6B6B`, vivid yellow `#FFD93D`, soft violet `#C4B5FD`, and white.
- Preserve the user’s existing uncommitted functional changes.

## Review Focus

- Existing settings-driven phone themes must remain functional while the base palette changes; test panel boot and page navigation.
- Large widget grids must remain readable and unclipped on narrow phone viewports; test mobile panel rendering.
- Settings controls must retain keyboard focus and visible selected/pressed states; test settings navigation and save flow.
- RTL layout and physical-coordinate widgets must remain unchanged; run the existing RTL/settings tests.
- Approval, offline, wake, modal, and toast overlays must remain above the new surfaces; run relevant panel interaction tests.

---

### Task 1: Redesign the Android phone panel surface

**Files:**
- Modify: `android/app/src/main/assets/www/style.css`
- Modify: `android/app/src/main/assets/www/index.html` only if a visual hook is required; preserve all IDs and inline boot logic
- Test: `tools/ui-tests/*.spec.js` existing panel/navigation/overlay coverage

**Interfaces:**
- Consumes: existing CSS custom properties, `data-theme` states, widget classes, DOM IDs, and runtime-generated markup
- Produces: neo-brutalist phone panel styling with the same DOM and behavior contract

- [ ] **Step 1: Add the phone palette and motion/accessibility foundation**

Replace the glass-oriented root tokens and ambient background treatment with opaque
neo-brutalist values. Keep wallpaper support, safe-area variables, RTL direction
rules, and `prefers-reduced-motion` behavior. Add shared hard-shadow and focus
variables only where they simplify selectors.

- [ ] **Step 2: Restyle generated widget cards and controls**

Change `.card`, widget titles, buttons, inputs, media controls, progress bars, and
status indicators to sharp black-bordered surfaces with zero-blur offset shadows.
Use red/yellow/violet sparingly for meaning and preserve widget-specific accent
variables so configured colors still render.

- [ ] **Step 3: Restyle navigation and overlays**

Update page dots/page bars, overview tiles, page title, pause overlay, navigation
card/chip, toast, offline/wake notices, approval card, and sheets. Preserve z-index,
visibility classes, IDs, and existing tap/keyboard targets. Use mechanical active
states rather than scale/glow effects.

- [ ] **Step 4: Add responsive and reduced-motion safeguards**

Ensure hard borders and shadows do not clip content on small screens. Keep touch
targets at least 44px where they already are, add clear `:focus-visible` treatment,
and disable decorative transitions/animations under `prefers-reduced-motion`.

- [ ] **Step 5: Run targeted panel checks**

Run:

```bash
cd tools/ui-tests
npm test -- --grep "navigation|page|approval|offline|wake|panel"
```

Expected: all matched existing tests pass; no selector or runtime boot failures.

---

### Task 2: Redesign the desktop settings web UI

**Files:**
- Modify: `agent/PhoneBox.Agent/settings.html` embedded `<style>` block only
- Test: `tools/ui-tests/settings-*.spec.js`, `navigation.spec.js`, `appearance.spec.js`

**Interfaces:**
- Consumes: existing settings DOM, IDs, classes, inline styles, localization attributes, drag/resize hooks, and form controls
- Produces: neo-brutalist desktop settings editor with unchanged settings behavior

- [ ] **Step 1: Replace the settings design tokens**

Set the light and dark root variables to the approved palette, use the existing
Inter/system font stack, remove color-mix translucency/backdrop blur, and define
sharp border, hard-shadow, focus, and fast-transition values. Keep `color-scheme`
and responsive breakpoints.

- [ ] **Step 2: Restyle shell, navigation, cards, forms, and actions**

Apply black borders, square corners, colored section headers/active navigation, hard
shadows, tactile buttons, inputs, selects, textareas, checkboxes, switches, tabs,
and status pills. Preserve disabled states, validation states, and all selectors.

- [ ] **Step 3: Restyle the page editor and preview**

Give page tabs, stage controls, phone preview frame, canvas cells, widget blocks,
palette rows, templates, shortcut keys, and inspector rows the same physical-board
visual language. Keep drag cursors, resize handles, selected states, grid geometry,
and RTL coordinate handling intact.

- [ ] **Step 4: Restyle dialogs, tables, rules, and responsive layouts**

Update modals, QR panels, rule rows, tables, notices, and narrow-screen layout
without changing their generated content or event handlers. Add reduced-motion and
keyboard focus treatment where missing.

- [ ] **Step 5: Run targeted settings checks**

Run:

```bash
cd tools/ui-tests
npm test -- --grep "settings|navigation|appearance|page"
```

Expected: all matched existing tests pass with no missing controls or broken saved
state.

---

### Task 3: Cross-surface verification and cleanup

**Files:**
- Modify: only `android/app/src/main/assets/www/style.css` and `agent/PhoneBox.Agent/settings.html` if verification identifies a scoped visual defect

- [ ] **Step 1: Run the complete UI suite**

```bash
cd tools/ui-tests
npm test
```

Expected: existing suite passes.

- [ ] **Step 2: Serve and inspect both surfaces**

Run `python tools/demo-server.py`, inspect `/panel/` and `/settings/` at desktop and
phone-sized viewports, and verify borders, shadows, contrast, overflow, overlays,
and button press states.

- [ ] **Step 3: Check the final diff**

Run `git diff --check` and `git status --short`. Confirm no unrelated agent/backend
files, generated artifacts, or user changes were overwritten.

- [ ] **Step 4: Report evidence**

Report the actual test command output and any checks that could not run. Do not claim
the redesign is complete without observed verification output.
