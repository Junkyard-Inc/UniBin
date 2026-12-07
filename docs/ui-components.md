# UI components

The UI components used in this project are mostly built on the [ArkUI library](https://ark-ui.com/docs/overview/about), a headless library of ui components which works with different JS frameworks.
This components selection was made to have a coherent user interface across the whole project and simplify the creation of new forms, dialogs, pages by having all the components ready to use without having to put too much effort on the styling.

The components can be divided into their main purpose:

- **Navigation**
- **Actions & Filtering**
- **Overlays & Feedback**
- **Media & Informatives**
- **Form controls**

---

## Navigation

### `NavBar`

- **Purpose:** Primary bottom navigation bar for switching between core application views (e.g., Map, Favourites/Trophies, Profile) while adapting to user authentication state.
- **Key Features:**
  - Integrated with React Router for active route detection.
  - Fixed at the bottom of the viewport within `AppLayout` (`100dvh` Flexbox shell) so remaining screen space is cleanly allocated to the main canvas.
- **When to use:** Persistently across primary top-level pages of the mobile application.

---

## Actions & Filtering

### `Button`

- **Purpose:** Standard interactive trigger for primary actions, secondary operations, icon-only controls, and navigation items.
- **Key Features:**
  - Multiple visual variants (`primary`, `accent`, `neutral`, `icon`, `nav`).
  - Built-in active, disabled, and focus-visible states.
- **When to use:** Form submissions, modal confirmations, floating map controls, and call-to-action triggers.

### `ChipGroup`

- **Purpose:** Compact group of interactive pill selectors for quick filtering or multi-tag selection without opening a virtual keyboard.
- **Key Features:**
  - Supports both single-selection (exclusive filters) and multi-selection modes.
  - Touch-friendly pill layout optimized for mobile viewports.
- **When to use:** Waste category filters on the map (e.g., Paper, Plastic, Batteries) and predefined feedback tags in bin reviews (e.g., _Clean_, _Full_, _Damaged_).

### `Toggle`

- **Purpose:** Accessible two-state button (`on` / `off`) built on Ark UI `Toggle`.
- **Key Features:**
  - Fully customizable `icon` prop, plus an optional `activeIcon` prop to swap icons between pressed and unpressed states.
  - Exposes `data-state="on" | "off"` and `aria-pressed` for styling and screen readers.
- **When to use:** Bookmarking/favouriting bins, toggling map layers, or enabling binary preferences.

---

## Overlays & Feedback

### `Dialog`

- **Purpose:** Centered modal overlay built on Ark UI `Dialog` that interrupts the current workflow to capture critical user input or display focused media.
- **Key Features:**
  - Focus trapping, backdrop dimming, Escape key dismissal, and portal rendering.
  - Supports full-size image inspection (lightbox mode) as well as confirmation prompts.
- **When to use:** Destructive action confirmations, authentication prompts, or zooming into bin photos.

### `Drawer`

- **Purpose:** Slide-over sheet panel (`top` or `bottom`) designed for mobile-first contextual workflows without completely losing sight of the underlying map.
- **Key Features:**
  - Supports swipe-to-dismiss gestures, a visual drag grabber handle, and desktop close controls.
  - Scrollable internal body while keeping headers and actions accessible.
- **When to use:** Bin detail sheets (`bottom`), new bin reporting forms (`bottom`), or search/filter panels (`top`).

### `Popup`

- **Purpose:** Lightweight floating container anchored to a trigger element or map coordinate.
- **Key Features:**
  - Dynamic positioning with viewport collision awareness and portal rendering.
- **When to use:** Quick bin previews on map marker tap, contextual action menus, or inline helper popovers.

### `Tooltip`

- **Purpose:** Brief, non-interactive text hint displayed on hover or focus.
- **Key Features:**
  - Built on Ark UI `Tooltip` with configurable open/close delays and accessible ARIA descriptions.
- **When to use:** Clarifying icon-only buttons or explaining rank/badge criteria on desktop and tablet viewports.

---

## Media & Informatives

### `Badge`

- **Purpose:** Compact status indicator and metadata pill.
- **Key Features:**
  - Supports status dots (e.g., _Available_, _Full_, _Maintenance_) as well as plain tag pills for review attributes.
- **When to use:** Displaying real-time bin condition in detail drawers or listing review tags.

### `RankBadge`

- **Purpose:** Specialized gamification badge representing a user's contribution tier within the UniBin community.
- **Key Features:**
  - Pre-configured visual styles and iconography for all 5 user progression ranks.
- **When to use:** User profile headers, leaderboards, and review author attributions.

### `Image`

- **Purpose:** Resilient image renderer with built-in loading, fallback, and preview capabilities.
- **Key Features:**
  - Enforces consistent aspect ratios, displays a graceful fallback when an image fails to load, and optionally integrates with `Dialog` for full-screen zoom.
- **When to use:** Bin photos inside detail drawers, review attachments, and user avatars.

---

## Form controls

### `Field` (Wrapper)

- **Purpose:** Semantic form field container built on Ark UI `Field` that coordinates labels, helper text, error messages, and validation states.
- **Key Features:**
  - Automatically propagates `invalid`, `disabled`, and `required` states via React context to any child form control (`Input`, `Select`, `Checkbox`, `NumberInput`, `FileUpload`).
- **When to use:** Wrapping every form control to ensure consistent spacing, accessible label association, and unified error display.

### `Input`

- **Purpose:** Versatile text entry control supporting multiple input modes.
- **Key Features:**
  - Handles `text`, `email`, `password` (with built-in visibility toggle), `search` (with clear button), and multi-line `textarea`.
  - Supports leading/trailing icons inside a unified focus ring.
- **When to use:** Login/registration fields, map location search bars, and free-text review comments.

### `Select`

- **Purpose:** Custom dropdown selector built on Ark UI `Select` for choosing one option from a structured list.
- **Key Features:**
  - Renders dropdown options inside a `Portal` with high `z-index` so menus are never clipped inside scrollable `Drawer` containers.
  - Full keyboard navigation and `Field` validation integration.
- **When to use:** Selecting waste categories or bin status conditions when reporting or updating a bin.

### `Checkbox`

- **Purpose:** Binary or indeterminate selection control built on Ark UI `Checkbox`.
- **Key Features:**
  - Supports `checked`, `unchecked`, and `indeterminate` states with accessible hidden native input synchronization.
- **When to use:** Terms of service acceptance, multi-option filter panels, and boolean form settings.

### `NumberInput`

- **Purpose:** Numeric stepper control built on Ark UI `NumberInput` for constrained numeric values.
- **Key Features:**
  - Integrated increment (`+`) and decrement (`-`) triggers, `min`/`max`/`step` constraints, keyboard arrow support, and optional unit suffixes (e.g., `m` for meters).
- **When to use:** Distance radius filters or numeric thresholds.

### `FileUpload`

- **Purpose:** Media attachment control built on Ark UI `FileUpload` tailored for mobile photo capture.
- **Key Features:**
  - Supports both direct device camera capture and gallery file selection, complete with image previews and removal triggers.
- **When to use:** Uploading photos when reporting a new bin or submitting condition evidence in a review.
