/**
 * Adapter registry for forms that load one step at a time or belong to a
 * specific form service. New adapters can be registered without modifying
 * the core reader.
 *
 * Adapter shape:
 * {
 *   id: string,                               // Unique identifier
 *   name: string,                             // Human-readable service name
 *   matches(doc, url): boolean,               // True when this adapter applies
 *   read(doc, url, core): FormPreviewResult   // Read-only inspection
 * }
 */
(function (root) {
  'use strict';

  function validateAdapter(adapter) {
    if (!adapter || typeof adapter !== 'object') {
      throw new TypeError('Adapter must be an object.');
    }
    if (typeof adapter.id !== 'string' || !adapter.id.trim()) {
      throw new TypeError('Adapter must have a non-empty string "id".');
    }
    if (typeof adapter.name !== 'string' || !adapter.name.trim()) {
      throw new TypeError('Adapter must have a non-empty string "name".');
    }
    if (typeof adapter.matches !== 'function') {
      throw new TypeError('Adapter must implement a "matches(doc, url)" function.');
    }
    if (typeof adapter.read !== 'function') {
      throw new TypeError('Adapter must implement a "read(doc, url, core)" function.');
    }
  }

  function createAdapterRegistry() {
    const adapters = [];

    return {
      register(adapter) {
        validateAdapter(adapter);
        const existingIndex = adapters.findIndex((item) => item.id === adapter.id);
        if (existingIndex >= 0) {
          adapters[existingIndex] = adapter;
        } else {
          adapters.push(adapter);
        }
        return adapter;
      },

      unregister(id) {
        const index = adapters.findIndex((item) => item.id === id);
        if (index >= 0) {
          adapters.splice(index, 1);
          return true;
        }
        return false;
      },

      find(doc, url) {
        for (const adapter of adapters) {
          try {
            if (adapter.matches(doc, url || '')) {
              return adapter;
            }
          } catch (_err) {
            // Ignore a failing matcher so other adapters and core reader still work.
          }
        }
        return null;
      },

      list() {
        return adapters.slice();
      },

      clear() {
        adapters.length = 0;
      }
    };
  }

  const defaultRegistry = createAdapterRegistry();

  const api = {
    createAdapterRegistry,
    validateAdapter,
    registerAdapter: defaultRegistry.register,
    unregisterAdapter: defaultRegistry.unregister,
    findAdapter: defaultRegistry.find,
    listAdapters: defaultRegistry.list,
    clearAdapters: defaultRegistry.clear
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.FormPreview = Object.assign(root.FormPreview || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
