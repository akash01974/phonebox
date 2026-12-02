# PhoneBox Neo-Brutalist UI Redesign

## Intent

Give both PhoneBox surfaces—the Android phone panel and the browser-based desktop
settings editor—a shared neo-brutalist visual identity that feels like a tactile
control board rather than a glass dashboard.

## Goals

- Apply a consistent cream, black, red, yellow, and violet design system to both UIs.
- Make hierarchy, active states, warnings, and primary actions immediately visible.
- Preserve all existing behavior: widget rendering, page navigation, settings flows,
  API calls, localization, accessibility semantics, and test selectors.
- Make controls feel mechanical with fast color changes, hard offset shadows, and
  press-down states.
- Keep the phone UI readable at supported phone sizes and the web UI usable on
  desktop and narrow windows.

## Non-goals

- No new widgets, settings, integrations, or product features.
- No backend, Android-native, agent, or data-model changes.
- No dependency additions.
- No broad rewrite of existing JavaScript behavior.
- No removal of the user’s current uncommitted functional work.

## Anti-goals

- No blur, glassmorphism, soft shadows, neon glow, hue gradients, or mid-range gray
  surfaces in the redesigned UI.
- No rounded cards or pills except genuinely circular indicators and compact status
  badges.
- No redesign that changes widget geometry, persisted layout data, or DOM hooks used
  by tests and runtime code.

## Design direction

- **Character:** loud, practical, playful.
- **World:** a printed electronics control board / desk instrument.
- **Palette:** cream `#FFFDF5`, black `#000000`, hot red `#FF6B6B`, vivid yellow
  `#FFD93D`, soft violet `#C4B5FD`, and white for contrast panels.
- **Typography:** retain the shipped Inter font for compatibility and localization;
  use heavy weights and uppercase only where it improves control labeling.
- **Signature:** every interactive control has a black offset shadow and a visible
  mechanical press state.
- **Texture:** restrained grid/halftone treatment on page backgrounds, never behind
  text where it harms contrast.

## Approaches considered

1. **Phone panel only:** lowest risk, but leaves the primary desktop editor visually
   disconnected. Rejected because both surfaces are requested.
2. **Shared CSS-first redesign of phone and web UIs:** update the two existing style
   layers and only add classes/markup where needed, preserving runtime contracts.
   Recommended and selected because it delivers the requested identity with the
   smallest behavior risk.
3. **Full structural rewrite:** would permit a cleaner component system, but risks
   breaking widget selectors, localization, persisted layouts, and the large UI test
   suite. Rejected.

## Surface plan

### Android phone panel

- Replace glass card treatment with opaque bordered cards and hard shadows.
- Use color blocks selectively: red for primary/action surfaces, yellow for system
  status and navigation emphasis, violet for secondary information panels.
- Keep the existing page/grid geometry and widget-specific content styles readable.
- Restyle page dots, overview, approval prompts, offline/wake notices, navigation
  prompts, media controls, and buttons without changing their IDs or events.
- Add reduced-motion rules and strong `:focus-visible` states.

### Desktop web settings editor

- Establish the same tokens at the settings root and apply them to navigation,
  editor canvas, widget palette, form controls, dialogs, notices, and action bars.
- Keep the editor’s dense workflow and drag/resize affordances intact.
- Use black separators and colored section headers to make the editor’s hierarchy
  legible without changing its information architecture.
- Preserve all existing inline hooks, IDs, generated markup, and localization.

## Verification

- Run the existing JavaScript UI test suite relevant to panel and settings flows.
- Run a static check for preserved key IDs and imports.
- Build or serve the demo locally and inspect both `/panel/` and `/settings/` at
  desktop and phone-sized viewports.
- Check keyboard focus, reduced-motion behavior, contrast, and overflow.

## Builder decisions

- Use the existing CSS architecture rather than introducing Tailwind or a new UI
  library.
- Prefer shared custom properties where the two surfaces can safely share values;
  keep selectors surface-specific when their DOM structures differ.
- Treat current uncommitted changes as user work and modify only the requested UI
  layers unless verification proves a runtime adjustment is necessary.
