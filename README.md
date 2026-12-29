# Form preview

**Problem:** Long online forms don't show how many steps are left or which documents you'll need, so people get halfway and have to stop. This affects anyone applying for a visa, a loan, a benefit or a job.

**Solution:** A browser extension lists every question and required document before you start, so you can gather everything first.

## How to run it

### 1. Run the tests
```bash
npm install
npm test
```

### 2. Try the Chrome extension on the local sample forms
1. Start the local sample forms server:
   ```bash
   npm run serve-samples
   ```
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (top right) and click **Load unpacked**.
4. Select this repository folder (`form-preview`).
5. Open `http://127.0.0.1:4173/` in Chrome and choose a sample form (for example, **Visa Application (multi-step with hidden steps)**).
6. Click the **Form preview** extension icon in the toolbar to open the side panel and see every question and required document before filling in anything.

### Adding an adapter for a step-by-step form service
Register an adapter with `registerAdapter({ id, name, matches(doc, url), read(doc, url, core) })` from `src/core/adapters.js`. Core code in `src/core/reader.js` does not need to change.
