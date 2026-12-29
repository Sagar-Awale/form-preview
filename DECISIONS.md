# Decisions

This file records the small, practical choices made while building the first working framework for Form preview, staying as close as possible to `README.md`.

## 1. Chrome Side Panel over popup
- **Choice:** Use Chrome's Manifest V3 `sidePanel` API. The extension opens the panel itself when the icon is clicked (`openPanelOnActionClick: false`), which needs Chrome 116 or later.
- **Why:** Long forms have many questions and documents. A side panel stays open alongside the form without closing when the user clicks away, and supports printing (`window.print()`) cleanly. If Chrome opens the panel by itself, the click never reaches the extension, so `activeTab` is not granted and the panel cannot read any page.

## 2. Minimal permissions and on-demand reading
- **Choice:** Request only `"sidePanel"`, `"activeTab"`, and `"scripting"` in `manifest.json` — no `<all_urls>` or persistent host permissions, and no always-on content scripts.
- **Why:** The extension only reads the current page when the user explicitly opens the panel (or clicks Refresh). It never fills, clicks, submits, or sends page data anywhere.

## 3. Zero build step with dual browser/Node core modules
- **Choice:** Write the core modules (`src/core/adapters.js`, `src/core/reader.js`, `src/core/checklist.js`) in plain JavaScript that attaches to `globalThis.FormPreview` in browser contexts and exports via `module.exports` in Node.js.
- **Why:** Avoids bundlers, transpilers, and runtime dependencies. The exact same files load directly in Chrome via `chrome.scripting.executeScript` / `<script>` and in Node.js via `node --test`.

## 4. Adapter shape for step-by-step forms
- **Choice:** Define a small adapter registry (`registerAdapter`, `findAdapter`) where each adapter provides `{ id, name, matches(doc, url), read(doc, url, core) }`. When no adapter matches, the core DOM reader runs and inspects pagination/stepper cues (e.g., "Step 1 of 3", progress bars, or a "Next" button with no hidden steps) to mark the preview as `partial` instead of pretending it is complete.
- **Why:** Keeps service-specific logic out of the core while making incomplete previews immediately obvious to the user.

## 5. Testing with Node's built-in test runner and JSDOM
- **Choice:** Use `node --test` (built into Node.js) with `jsdom` as the single dev dependency to load and test the real HTML files in `samples/`.
- **Why:** Simple, well-known tooling that tests the exact same sample forms a user can open in Chrome.

## 6. What counts as a question
- **Choice:** Read native controls and controls built from plain elements with roles (`radiogroup`, `checkbox`, `listbox` and similar, as in Google Forms). Leave out the search box of the website. If a form has steps, questions outside them are listed in a group of their own instead of being dropped.
- **Why:** A preview that misses a question without saying so is worse than none. Upload buttons that have neither a file input nor a `data-upload` mark are still not recognised.
