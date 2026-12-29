/**
 * Core read-only DOM form reader.
 * Finds every question already present in the page (including hidden steps),
 * groups them by step in document order, identifies required fields and
 * document uploads with their upload rules, and flags partial step-by-step forms.
 *
 * Strictly read-only: never fills, clicks, submits, or mutates the page.
 */
(function (root) {
  'use strict';

  const adaptersApi =
    typeof module !== 'undefined' && module.exports
      ? require('./adapters.js')
      : root.FormPreview || {};

  const IGNORED_INPUT_TYPES = new Set([
    'hidden',
    'submit',
    'button',
    'reset',
    'image'
  ]);

  const HIDDEN_CLASS_NAMES = new Set([
    'hidden',
    'is-hidden',
    'd-none',
    'step-hidden',
    'u-hidden'
  ]);

  const STEP_CONTAINER_SELECTOR = [
    '[data-step]',
    '[data-step-title]',
    '[data-step-name]',
    '[role="tabpanel"]',
    '[aria-roledescription*="step" i]',
    '.form-step',
    '.wizard-step',
    '.step-panel'
  ].join(', ');

  // Questions built from plain elements instead of native controls, as in Google
  // Forms and many design systems, with the field type to show for each role.
  const CUSTOM_FIELD_TYPES = {
    radiogroup: 'radio',
    checkbox: 'checkbox',
    switch: 'checkbox',
    listbox: 'select',
    combobox: 'select',
    textbox: 'text'
  };
  const CUSTOM_SELECTOR = Object.keys(CUSTOM_FIELD_TYPES)
    .map((role) => `[role="${role}"]`)
    .join(', ');

  const NATIVE_SELECTOR = 'input, textarea, select';

  const CONTROL_SELECTOR = [
    NATIVE_SELECTOR,
    '[data-upload]',
    '[data-file-upload]',
    '[data-field-type="file"]',
    CUSTOM_SELECTOR
  ].join(', ');

  const MIME_LABELS = {
    'application/pdf': 'PDF',
    'image/jpeg': 'JPEG',
    'image/jpg': 'JPEG',
    'image/png': 'PNG',
    'image/webp': 'WEBP',
    'image/gif': 'GIF',
    'image/*': 'Images',
    'application/msword': 'DOC',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
    'text/plain': 'TXT',
    'text/csv': 'CSV'
  };

  function cleanText(text) {
    return (text || '').replace(/\s+/g, ' ').trim();
  }

  function humanizeName(raw) {
    if (!raw) return '';
    const cleaned = raw
      .replace(/\[\]$/, '')
      .replace(/[_-]+/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return '';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  function isElementHidden(el, doc) {
    let current = el;
    while (current && current.nodeType === 1) {
      if (current.hasAttribute('hidden') || current.hasAttribute('inert')) {
        return true;
      }
      if (current.getAttribute('aria-hidden') === 'true') {
        return true;
      }
      if (current.style) {
        if (current.style.display === 'none' || current.style.visibility === 'hidden') {
          return true;
        }
      }
      if (current.classList) {
        for (const cls of current.classList) {
          if (HIDDEN_CLASS_NAMES.has(cls.toLowerCase())) {
            return true;
          }
        }
      }
      if (doc && doc.defaultView && typeof doc.defaultView.getComputedStyle === 'function') {
        try {
          const style = doc.defaultView.getComputedStyle(current);
          if (style && (style.display === 'none' || style.visibility === 'hidden')) {
            return true;
          }
        } catch (_err) {
          // Ignore computed style errors in minimal DOM environments.
        }
      }
      if (current === doc.body) break;
      current = current.parentElement;
    }
    return false;
  }

  function getReferencedText(el, attrName, doc) {
    const ids = cleanText(el.getAttribute(attrName));
    if (!ids) return '';
    const parts = [];
    for (const id of ids.split(/\s+/)) {
      const target = doc.getElementById(id);
      if (target) {
        const text = cleanText(target.textContent);
        if (text) parts.push(text);
      }
    }
    return parts.join(' ');
  }

  function extractLabelTextExcludingControls(labelEl) {
    if (!labelEl) return '';
    const clone = labelEl.cloneNode(true);
    const removeSelectors = 'input, select, textarea, .hint, .help-text, .field-hint, .error';
    for (const child of clone.querySelectorAll(removeSelectors)) {
      child.remove();
    }
    return cleanText(clone.textContent);
  }

  function findLabelElement(el, doc) {
    const id = el.getAttribute('id');
    if (id) {
      const labels = doc.querySelectorAll('label[for]');
      for (const label of labels) {
        if (label.getAttribute('for') === id) {
          return label;
        }
      }
    }
    return el.closest('label');
  }

  function stripLabelDecorations(rawLabel) {
    return cleanText(
      rawLabel
        .replace(/\(\s*required\s*\)/gi, '')
        .replace(/\(\s*optional\s*\)/gi, '')
        .replace(/\s*\*\s*$/, '')
        .replace(/:\s*$/, '')
    );
  }

  function getRawLabelForControl(el, doc) {
    const labelledBy = getReferencedText(el, 'aria-labelledby', doc);
    if (labelledBy) return { raw: labelledBy, labelEl: null };

    const ariaLabel = cleanText(el.getAttribute('aria-label'));
    if (ariaLabel) return { raw: ariaLabel, labelEl: null };

    const labelEl = findLabelElement(el, doc);
    if (labelEl) {
      const text = extractLabelTextExcludingControls(labelEl);
      if (text) return { raw: text, labelEl };
    }

    const placeholder = cleanText(el.getAttribute('placeholder'));
    if (placeholder) return { raw: placeholder, labelEl: null };

    const title = cleanText(el.getAttribute('title'));
    if (title) return { raw: title, labelEl: null };

    // A custom checkbox or option usually holds its own text.
    if (/^(checkbox|switch|radio|option)$/.test(el.getAttribute('role') || '')) {
      const ownText = cleanText(el.textContent);
      if (ownText) return { raw: ownText, labelEl: null };
    }

    const name = el.getAttribute('name') || el.getAttribute('id') || '';
    return { raw: humanizeName(name) || 'Untitled question', labelEl: null };
  }

  function isControlRequired(el, rawLabel, labelEl) {
    if (el.hasAttribute('required')) return true;
    if (el.getAttribute('aria-required') === 'true') return true;
    if (el.getAttribute('data-required') === 'true') return true;

    if (/\(\s*optional\s*\)/i.test(rawLabel || '')) return false;
    if (/\(\s*required\s*\)/i.test(rawLabel || '')) return true;
    if (/\*\s*$/.test(cleanText(rawLabel || ''))) return true;

    if (labelEl && labelEl.querySelector('.required, [data-required-marker]')) {
      return true;
    }

    return false;
  }

  function getFieldHint(el, doc) {
    const describedBy = getReferencedText(el, 'aria-describedby', doc);
    if (describedBy) return describedBy;

    const dataHint = cleanText(el.getAttribute('data-hint'));
    if (dataHint) return dataHint;

    return null;
  }

  function parseAcceptAttribute(rawAccept) {
    if (!rawAccept) return [];
    const tokens = rawAccept
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);

    const formatted = [];
    for (const token of tokens) {
      let label;
      if (MIME_LABELS[token]) {
        label = MIME_LABELS[token];
      } else if (token.startsWith('.')) {
        label = token.slice(1).toUpperCase();
      } else if (token.includes('/')) {
        const sub = token.split('/')[1];
        label = sub === '*' ? token.split('/')[0].toUpperCase() : sub.toUpperCase();
      } else {
        label = token.toUpperCase();
      }
      if (label && !formatted.includes(label)) {
        formatted.push(label);
      }
    }
    return formatted;
  }

  function extractMaxSize(el, hint) {
    const attr = cleanText(el.getAttribute('data-max-size'));
    if (attr) return attr;
    if (!hint) return null;

    const patterns = [
      /\b(?:max(?:imum)?|up to)\s*(\d+(?:\.\d+)?\s*(?:KB|MB|GB))\b/i,
      /\b(\d+(?:\.\d+)?\s*(?:KB|MB|GB))\s*(?:max(?:imum)?|limit)\b/i
    ];
    for (const pattern of patterns) {
      const match = hint.match(pattern);
      if (match) return match[1].toUpperCase().replace(/\s+/, ' ');
    }
    return null;
  }

  function getFieldType(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea') return 'textarea';
    if (tag === 'select') return el.hasAttribute('multiple') ? 'multi-select' : 'select';
    if (tag === 'input') {
      return (el.getAttribute('type') || 'text').toLowerCase();
    }
    if (
      el.hasAttribute('data-upload') ||
      el.hasAttribute('data-file-upload') ||
      el.getAttribute('data-field-type') === 'file'
    ) {
      return 'file';
    }
    return CUSTOM_FIELD_TYPES[el.getAttribute('role')] || 'text';
  }

  /** The search box of a website is not a question of the form. */
  function isSiteSearch(el) {
    if (el.closest('[role="search"], search')) return true;
    const form = el.closest('form');
    if (!form) return false;
    const fields = Array.from(form.querySelectorAll(NATIVE_SELECTOR)).filter(
      (field) => !IGNORED_INPUT_TYPES.has((field.getAttribute('type') || 'text').toLowerCase())
    );
    return (
      fields.length === 1 &&
      (el.getAttribute('type') === 'search' ||
        /^(q|s|query|search|keywords?)$/i.test(el.getAttribute('name') || ''))
    );
  }

  /** A hidden native control next to a custom one only mirrors its value. */
  function isMirrorOfCustomControl(el) {
    return (
      el.getAttribute('aria-hidden') === 'true' &&
      Array.from(el.parentElement.children).some(
        (sibling) => sibling !== el && sibling.matches(`${CUSTOM_SELECTOR}, [role="radio"]`)
      )
    );
  }

  function isCustomControl(el) {
    if (!el.matches(CUSTOM_SELECTOR)) return false;
    // A role around native controls adds nothing: those are read themselves.
    if (Array.from(el.querySelectorAll(NATIVE_SELECTOR)).some(isRealControl)) return false;
    // A list that belongs to another field holds its suggestions.
    if (el.parentElement && el.parentElement.closest('[role="combobox"], [role="listbox"]')) {
      return false;
    }
    const owners = el.id ? el.ownerDocument.querySelectorAll('[aria-controls], [aria-owns]') : [];
    return !Array.from(owners).some((owner) =>
      `${owner.getAttribute('aria-controls') || ''} ${owner.getAttribute('aria-owns') || ''}`
        .split(/\s+/)
        .includes(el.id)
    );
  }

  function isRealControl(el) {
    if (isSiteSearch(el)) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === 'input') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      return !IGNORED_INPUT_TYPES.has(type) && !isMirrorOfCustomControl(el);
    }
    if (tag === 'textarea' || tag === 'select') return !isMirrorOfCustomControl(el);
    // Custom upload dropzone: only count it if it does not wrap a native file input
    if (
      el.hasAttribute('data-upload') ||
      el.hasAttribute('data-file-upload') ||
      el.getAttribute('data-field-type') === 'file'
    ) {
      return !el.querySelector('input[type="file"]');
    }
    return isCustomControl(el);
  }

  function buildUploadRules(el, hint) {
    const rawAccept =
      cleanText(el.getAttribute('accept')) || cleanText(el.getAttribute('data-accept')) || null;
    const accept = parseAcceptAttribute(rawAccept);
    const multiple = el.hasAttribute('multiple') || el.getAttribute('data-multiple') === 'true';
    const maxSize = extractMaxSize(el, hint);
    return {
      accept,
      rawAccept,
      multiple,
      maxSize,
      hint: hint || null
    };
  }

  function getGroupContainer(el, stepEl) {
    const fieldset = el.closest('fieldset');
    if (fieldset && stepEl.contains(fieldset)) {
      const legend = fieldset.querySelector(':scope > legend');
      if (legend && cleanText(legend.textContent)) {
        return { container: fieldset, rawLabel: cleanText(legend.textContent), labelEl: legend };
      }
    }
    const roleGroup = el.closest('[role="radiogroup"], [role="group"], [role="list"]');
    if (roleGroup && stepEl.contains(roleGroup)) {
      const rawLabel =
        cleanText(roleGroup.getAttribute('aria-label')) ||
        getReferencedText(roleGroup, 'aria-labelledby', el.ownerDocument);
      if (rawLabel) {
        return { container: roleGroup, rawLabel, labelEl: null };
      }
    }
    return null;
  }

  function extractQuestionsFromContainer(containerEl, doc, stepIndex, skipInside = []) {
    const rawControls = Array.from(containerEl.querySelectorAll(CONTROL_SELECTOR)).filter(
      (el) => isRealControl(el) && !skipInside.some((other) => other.contains(el))
    );
    const visited = new Set();
    const questions = [];

    for (const el of rawControls) {
      if (visited.has(el)) continue;

      const fieldType = getFieldType(el);

      // Group radio buttons sharing the same name within this container
      if (fieldType === 'radio') {
        const name = el.getAttribute('name');
        const groupInputs = el.matches('[role="radiogroup"]')
          ? Array.from(el.querySelectorAll('[role="radio"]'))
          : name
          ? rawControls.filter(
              (c) => getFieldType(c) === 'radio' && c.getAttribute('name') === name
            )
          : [el];

        for (const item of groupInputs) visited.add(item);

        const groupInfo = getGroupContainer(el, containerEl);
        const rawLabel = groupInfo
          ? groupInfo.rawLabel
          : humanizeName(name) || getRawLabelForControl(el, doc).raw;
        const required =
          groupInputs.some((item) => item.hasAttribute('required') || item.getAttribute('aria-required') === 'true') ||
          isControlRequired(el, rawLabel, groupInfo ? groupInfo.labelEl : null);

        const options = groupInputs
          .map((item) => stripLabelDecorations(getRawLabelForControl(item, doc).raw))
          .filter(Boolean);

        const hint = groupInfo
          ? getFieldHint(groupInfo.container, doc) || getFieldHint(el, doc)
          : getFieldHint(el, doc);

        questions.push({
          id: `s${stepIndex}-q${questions.length + 1}`,
          label: stripLabelDecorations(rawLabel) || 'Untitled question',
          fieldType: 'radio',
          required,
          isDocument: false,
          uploadRules: null,
          options: options.length ? options : null,
          hint
        });
        continue;
      }

      // Group multiple checkboxes inside a labelled fieldset / role="group"
      if (fieldType === 'checkbox') {
        const groupInfo = getGroupContainer(el, containerEl);
        if (groupInfo) {
          const groupCheckboxes = rawControls.filter(
            (c) =>
              getFieldType(c) === 'checkbox' &&
              groupInfo.container.contains(c)
          );
          if (groupCheckboxes.length > 1) {
            for (const item of groupCheckboxes) visited.add(item);

            const required =
              groupCheckboxes.some(
                (item) =>
                  item.hasAttribute('required') || item.getAttribute('aria-required') === 'true'
              ) || isControlRequired(groupInfo.container, groupInfo.rawLabel, groupInfo.labelEl);

            const options = groupCheckboxes
              .map((item) => stripLabelDecorations(getRawLabelForControl(item, doc).raw))
              .filter(Boolean);

            questions.push({
              id: `s${stepIndex}-q${questions.length + 1}`,
              label: stripLabelDecorations(groupInfo.rawLabel) || 'Untitled question',
              fieldType: 'checkbox-group',
              required,
              isDocument: false,
              uploadRules: null,
              options: options.length ? options : null,
              hint: getFieldHint(groupInfo.container, doc)
            });
            continue;
          }
        }
      }

      visited.add(el);

      const { raw: rawLabel, labelEl } = getRawLabelForControl(el, doc);
      const label = stripLabelDecorations(rawLabel) || 'Untitled question';
      const required = isControlRequired(el, rawLabel, labelEl);
      const hint = getFieldHint(el, doc);
      const isDocument = fieldType === 'file';
      const uploadRules = isDocument ? buildUploadRules(el, hint) : null;

      let options = null;
      if (el.tagName.toLowerCase() === 'select' || fieldType === 'select') {
        const opts = Array.from(el.querySelectorAll('option, [role="option"]'))
          .filter((o) => o.value !== '' || !o.disabled)
          .map((o) => cleanText(o.textContent))
          .filter((text) => text && !/^(--|select\b|choose\b)/i.test(text));
        if (opts.length) options = opts;
      }

      questions.push({
        id: `s${stepIndex}-q${questions.length + 1}`,
        label,
        fieldType,
        required,
        isDocument,
        uploadRules,
        options,
        hint
      });
    }

    return questions;
  }

  function getStepTitle(containerEl, index, doc) {
    const attrTitle =
      cleanText(containerEl.getAttribute('data-step-title')) ||
      cleanText(containerEl.getAttribute('data-step-name')) ||
      cleanText(containerEl.getAttribute('aria-label')) ||
      getReferencedText(containerEl, 'aria-labelledby', doc);
    if (attrTitle) return attrTitle;

    const heading = containerEl.querySelector(':scope > legend, :scope > h1, :scope > h2, :scope > h3, :scope > h4, h2, h3, legend');
    if (heading) {
      const text = cleanText(heading.textContent);
      if (text) return text;
    }

    return `Step ${index}`;
  }

  function countControls(el) {
    return Array.from(el.querySelectorAll(CONTROL_SELECTOR)).filter(isRealControl).length;
  }

  function hasAnyControl(el) {
    return countControls(el) > 0;
  }

  /**
   * The part of the page that holds the form: its only <form> element, unless
   * most questions are elsewhere (many pages use a <form> just for a newsletter).
   */
  function findFormScope(doc) {
    const page = doc.body || doc.documentElement;
    const main = doc.querySelector('main');
    const forms = Array.from(doc.querySelectorAll('form')).filter(hasAnyControl);
    if (forms.length === 1 && countControls(forms[0]) * 2 >= countControls(page)) {
      return forms[0];
    }
    return main && hasAnyControl(main) ? main : page;
  }

  /** True if "step" is a word of its own in the id: "step-2" or "formStep2", not "next-steps". */
  function hasStepId(el) {
    const words = el.id.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
    return /(^|[^a-z])step([^a-z]|$)/.test(words);
  }

  function findStepContainers(scopeEl) {
    // 1. Look for explicit step containers that hold at least one control
    const explicit = Array.from(
      scopeEl.querySelectorAll(`${STEP_CONTAINER_SELECTOR}, section[id], div[id]`)
    ).filter((el) => (el.matches(STEP_CONTAINER_SELECTOR) || hasStepId(el)) && hasAnyControl(el));

    if (explicit.length > 0) {
      // Keep outermost explicit step containers (avoid double-counting nested matches)
      return explicit.filter((el) => !explicit.some((other) => other !== el && other.contains(el)));
    }

    // 2. Fall back to top-level sections when there are 2+ sections with headings and controls
    const sections = Array.from(scopeEl.querySelectorAll('section')).filter(hasAnyControl);
    const outerSections = sections.filter(
      (el) => !sections.some((other) => other !== el && other.contains(el))
    );
    if (outerSections.length >= 2) {
      return outerSections;
    }

    return [];
  }

  function detectPageTitle(doc, scopeEl) {
    if (scopeEl && scopeEl.tagName && scopeEl.tagName.toLowerCase() === 'form') {
      const aria =
        cleanText(scopeEl.getAttribute('aria-label')) ||
        getReferencedText(scopeEl, 'aria-labelledby', doc);
      if (aria) return aria;
    }
    const h1 = doc.querySelector('h1, [role="heading"][aria-level="1"]');
    if (h1 && cleanText(h1.textContent)) return cleanText(h1.textContent);
    if (doc.title && cleanText(doc.title)) return cleanText(doc.title);
    return 'Form';
  }

  function detectTotalStepsFromPage(doc, scopeEl) {
    // 1. Check text patterns like "Step 1 of 4" or "Page 1 of 3"
    const indicatorCandidates = doc.querySelectorAll(
      '[data-step-progress], [data-progress], .step-indicator, .step-counter, .progress-label, header, h1, h2, p, [role="status"]'
    );
    for (const el of indicatorCandidates) {
      if (isElementHidden(el, doc)) continue;
      const text = cleanText(el.textContent);
      const match = text.match(/\b(?:step|page|part|section)\s+(\d+)\s+of\s+(\d+)\b/i);
      if (match) {
        const total = parseInt(match[2], 10);
        if (total >= 2 && total <= 50) return total;
      }
    }

    // 2. Check stepper navigation lists (e.g. <ol class="stepper"><li>Step 1</li>...</ol>)
    const stepperSelectors = [
      '[data-step-nav] li',
      '[data-stepper] li',
      '.stepper li',
      '.steps-nav li',
      'ol.steps li',
      '[role="tablist"] [role="tab"]'
    ];
    for (const selector of stepperSelectors) {
      const items = doc.querySelectorAll(selector);
      if (items.length >= 2) return items.length;
    }

    // Check aria-current="step" sibling count
    const currentStepMarker = doc.querySelector('[aria-current="step"]');
    if (currentStepMarker && currentStepMarker.parentElement) {
      const siblings = currentStepMarker.parentElement.children;
      if (siblings.length >= 2) return siblings.length;
    }

    // 3. Check <progress> or [role="progressbar"] with small discrete max
    const progressEl = (scopeEl || doc).querySelector('progress[max], [role="progressbar"][aria-valuemax]');
    if (progressEl) {
      const rawMax = progressEl.getAttribute('max') || progressEl.getAttribute('aria-valuemax');
      const maxVal = parseInt(rawMax, 10);
      if (maxVal >= 2 && maxVal <= 20) return maxVal;
    }

    return null;
  }

  function hasNextStepButton(scopeEl, doc) {
    const buttons = (scopeEl || doc).querySelectorAll(
      'button, input[type="submit"], input[type="button"], [role="button"]'
    );
    for (const btn of buttons) {
      if (isElementHidden(btn, doc)) continue;
      const text = cleanText(btn.textContent || btn.getAttribute('value') || btn.getAttribute('aria-label'));
      if (/^(next|next step|continue|save and continue|proceed|step \d+)$/i.test(text)) {
        return true;
      }
      if (btn.hasAttribute('data-next-step')) {
        return true;
      }
    }
    return false;
  }

  function detectCompleteness(doc, scopeEl, steps) {
    const totalStepsEstimate = detectTotalStepsFromPage(doc, scopeEl);

    if (totalStepsEstimate && totalStepsEstimate > steps.length) {
      return {
        completeness: 'partial',
        totalStepsEstimate,
        completenessReason: `Only ${steps.length} of ${totalStepsEstimate} steps ${
          steps.length === 1 ? 'is' : 'are'
        } loaded in this page. Later steps load one at a time and cannot be previewed yet.`
      };
    }

    const hasHiddenSteps = steps.some((step) => step.hidden);
    if (!hasHiddenSteps && steps.length <= 1 && hasNextStepButton(scopeEl, doc)) {
      return {
        completeness: 'partial',
        totalStepsEstimate,
        completenessReason:
          'This form appears to load one step at a time (a Next/Continue button is present, and no later steps are in the page). Questions and documents on later steps cannot be seen yet.'
      };
    }

    return {
      completeness: 'complete',
      totalStepsEstimate: totalStepsEstimate || steps.length,
      completenessReason: null
    };
  }

  function buildResult({
    title,
    url,
    steps,
    completeness,
    completenessReason,
    totalStepsEstimate,
    adapterId,
    adapterName
  }) {
    const documents = [];
    let questionCount = 0;
    let requiredCount = 0;
    let hiddenStepCount = 0;
    const stepCount = steps.filter((step) => !step.outsideSteps).length;

    for (const step of steps) {
      if (step.hidden) hiddenStepCount += 1;
      for (const q of step.questions) {
        questionCount += 1;
        if (q.required) requiredCount += 1;
        if (q.isDocument) {
          documents.push({
            stepIndex: step.index,
            stepTitle: step.title,
            stepHidden: step.hidden,
            label: q.label,
            required: q.required,
            uploadRules: q.uploadRules || {
              accept: [],
              rawAccept: null,
              multiple: false,
              maxSize: null,
              hint: q.hint || null
            }
          });
        }
      }
    }

    return {
      title,
      url: url || '',
      adapterId: adapterId || null,
      adapterName: adapterName || null,
      completeness: completeness || 'complete',
      completenessReason: completenessReason || null,
      totalStepsEstimate: totalStepsEstimate != null ? totalStepsEstimate : stepCount,
      steps,
      documents,
      summary: {
        stepCount,
        hiddenStepCount,
        questionCount,
        requiredCount,
        documentCount: documents.length,
        requiredDocumentCount: documents.filter((d) => d.required).length
      }
    };
  }

  function readDomForm(doc, options) {
    const opts = options || {};
    const url = opts.url || (doc.location && doc.location.href) || '';
    const scopeEl = findFormScope(doc);
    const title = detectPageTitle(doc, scopeEl);
    const stepContainers = findStepContainers(scopeEl);

    const steps = [];
    if (stepContainers.length > 0) {
      stepContainers.forEach((container, idx) => {
        const stepIndex = idx + 1;
        const questions = extractQuestionsFromContainer(container, doc, stepIndex);
        if (questions.length > 0) {
          steps.push({
            index: steps.length + 1,
            title: getStepTitle(container, steps.length + 1, doc),
            hidden: isElementHidden(container, doc),
            questions
          });
        }
      });
    } else {
      const questions = extractQuestionsFromContainer(scopeEl, doc, 1);
      if (questions.length > 0) {
        steps.push({
          index: 1,
          title,
          hidden: false,
          questions
        });
      }
    }

    const completenessInfo = detectCompleteness(doc, scopeEl, steps);

    // Never drop a question just because it sits before, after or between the steps.
    if (stepContainers.length > 0) {
      const outside = extractQuestionsFromContainer(
        scopeEl,
        doc,
        steps.length + 1,
        stepContainers
      );
      if (outside.length > 0) {
        steps.push({
          index: steps.length + 1,
          title: 'Questions outside the steps',
          hidden: false,
          outsideSteps: true,
          questions: outside
        });
      }
    }

    return buildResult({
      title,
      url,
      steps,
      completeness: completenessInfo.completeness,
      completenessReason: completenessInfo.completenessReason,
      totalStepsEstimate: completenessInfo.totalStepsEstimate,
      adapterId: null,
      adapterName: null
    });
  }

  const coreHelpers = {
    readDomForm,
    buildResult,
    detectCompleteness,
    extractQuestionsFromContainer,
    isElementHidden,
    parseAcceptAttribute
  };

  function readForm(doc, options) {
    const opts = options || {};
    const url = opts.url || (doc.location && doc.location.href) || '';
    const registry = opts.registry || null;
    const adapter = registry
      ? registry.find(doc, url)
      : typeof adaptersApi.findAdapter === 'function'
      ? adaptersApi.findAdapter(doc, url)
      : null;

    if (adapter) {
      const raw = adapter.read(doc, url, coreHelpers);
      return buildResult(
        Object.assign({}, raw, {
          title: raw.title || detectPageTitle(doc, doc.body),
          url: raw.url || url,
          adapterId: adapter.id,
          adapterName: adapter.name
        })
      );
    }

    return readDomForm(doc, opts);
  }

  const api = {
    readForm,
    readDomForm,
    buildResult,
    detectCompleteness,
    parseAcceptAttribute,
    isElementHidden
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.FormPreview = Object.assign(root.FormPreview || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
