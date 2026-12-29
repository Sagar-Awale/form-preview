'use strict';

(function () {
  const appEl = document.getElementById('app');
  const refreshBtn = document.getElementById('refresh-btn');
  const { formatDocumentChecklistText, formatUploadRuleSummary } = globalThis.FormPreview || {};

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function renderStatus(message, isError) {
    appEl.innerHTML = '';
    const p = el('p', isError ? 'status-message status-error' : 'status-message', message);
    appEl.appendChild(p);
  }

  function renderChecklistCard(preview) {
    const card = el('section', 'card');
    card.setAttribute('aria-label', 'Gather these first');

    const header = el('div', 'card-header');
    header.appendChild(el('h2', null, 'Gather these first'));

    const actions = el('div', 'actions');

    const copyBtn = el('button', 'btn btn-primary', 'Copy checklist');
    copyBtn.type = 'button';
    copyBtn.addEventListener('click', async () => {
      const text = formatDocumentChecklistText(preview);
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = 'Copied';
        setTimeout(() => {
          copyBtn.textContent = 'Copy checklist';
        }, 1600);
      } catch (_err) {
        copyBtn.textContent = 'Copy failed';
        setTimeout(() => {
          copyBtn.textContent = 'Copy checklist';
        }, 1600);
      }
    });

    const printBtn = el('button', 'btn btn-secondary', 'Print');
    printBtn.type = 'button';
    printBtn.addEventListener('click', () => {
      window.print();
    });

    actions.appendChild(copyBtn);
    actions.appendChild(printBtn);
    header.appendChild(actions);
    card.appendChild(header);

    if (preview.completeness === 'partial') {
      card.appendChild(
        el(
          'p',
          'checklist-note',
          'Based only on the steps loaded so far. Later steps may ask for more documents.'
        )
      );
    }

    if (!preview.documents.length) {
      card.appendChild(
        el(
          'p',
          'empty-note',
          preview.completeness === 'partial'
            ? 'No document uploads found in the step visible so far.'
            : 'No document uploads found in this form.'
        )
      );
      return card;
    }

    const list = el('ul', 'doc-list');
    for (const doc of preview.documents) {
      const item = el('li', 'doc-item');

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'doc-checkbox';
      checkbox.setAttribute('aria-label', `Gathered ${doc.label}`);
      item.appendChild(checkbox);

      const body = el('div', 'doc-body');
      const titleRow = el('div', 'doc-title-row');
      titleRow.appendChild(el('span', 'doc-name', doc.label));
      titleRow.appendChild(
        el(
          'span',
          doc.required ? 'badge badge-required' : 'badge badge-optional',
          doc.required ? 'Required' : 'Optional'
        )
      );
      body.appendChild(titleRow);

      const stepMeta = doc.stepHidden
        ? `${doc.stepTitle} (hidden step)`
        : doc.stepTitle;
      body.appendChild(el('div', 'doc-meta', stepMeta));

      const ruleText = formatUploadRuleSummary(doc.uploadRules);
      if (ruleText) {
        body.appendChild(el('div', 'doc-meta', ruleText));
      }
      if (doc.uploadRules && doc.uploadRules.hint) {
        body.appendChild(el('div', 'doc-meta', doc.uploadRules.hint));
      }

      item.appendChild(body);
      list.appendChild(item);
    }

    card.appendChild(list);
    return card;
  }

  function renderStepsSection(preview) {
    const section = el('section', 'steps-section');
    section.appendChild(el('h2', null, 'Questions by step'));

    if (!preview.steps.length) {
      section.appendChild(el('p', 'empty-note', 'No form questions were found on this page.'));
      return section;
    }

    for (const step of preview.steps) {
      const stepCard = el('article', 'step-card');

      const header = el('div', 'step-header');
      const heading = step.outsideSteps ? step.title : `${step.index}. ${step.title}`;
      header.appendChild(el('h3', 'step-title', heading));

      const headerBadges = el('div', 'actions');
      if (step.hidden) {
        headerBadges.appendChild(el('span', 'badge badge-hidden', 'Hidden in page'));
      }
      headerBadges.appendChild(
        el(
          'span',
          'badge badge-optional',
          `${step.questions.length} ${step.questions.length === 1 ? 'question' : 'questions'}`
        )
      );
      header.appendChild(headerBadges);
      stepCard.appendChild(header);

      const qList = el('ol', 'question-list');
      step.questions.forEach((q, idx) => {
        const li = el('li', 'question-item');

        const top = el('div', 'question-top');
        top.appendChild(el('span', 'question-num', `${idx + 1}.`));
        top.appendChild(el('span', 'question-label', q.label));
        li.appendChild(top);

        const badges = el('div', 'badges');
        if (q.required) {
          badges.appendChild(el('span', 'badge badge-required', 'Required'));
        } else {
          badges.appendChild(el('span', 'badge badge-optional', 'Optional'));
        }
        if (q.isDocument) {
          badges.appendChild(el('span', 'badge badge-document', 'Document'));
        }
        badges.appendChild(el('span', 'badge badge-type', q.fieldType));
        li.appendChild(badges);

        if (q.isDocument && q.uploadRules) {
          const ruleText = formatUploadRuleSummary(q.uploadRules);
          if (ruleText) {
            li.appendChild(el('div', 'question-hint', ruleText));
          }
        }
        if (q.hint) {
          li.appendChild(el('div', 'question-hint', q.hint));
        }

        qList.appendChild(li);
      });

      stepCard.appendChild(qList);
      section.appendChild(stepCard);
    }

    return section;
  }

  function renderPreview(preview) {
    appEl.innerHTML = '';

    const formHeader = el('div', 'form-header');
    formHeader.appendChild(el('h2', 'form-title', preview.title || 'Form'));

    const summary = preview.summary;
    const summaryRow = el('div', 'summary-row');

    const stepText =
      preview.completeness === 'partial' && preview.totalStepsEstimate > summary.stepCount
        ? `${summary.stepCount} of ${preview.totalStepsEstimate} steps visible`
        : `${summary.stepCount} ${summary.stepCount === 1 ? 'step' : 'steps'}${
            summary.hiddenStepCount ? ` (${summary.hiddenStepCount} hidden)` : ''
          }`;
    summaryRow.appendChild(el('span', 'summary-chip', stepText));
    summaryRow.appendChild(
      el(
        'span',
        'summary-chip',
        `${summary.questionCount} ${summary.questionCount === 1 ? 'question' : 'questions'} (${summary.requiredCount} required)`
      )
    );
    summaryRow.appendChild(
      el(
        'span',
        'summary-chip',
        `${summary.documentCount} ${summary.documentCount === 1 ? 'document' : 'documents'}`
      )
    );
    formHeader.appendChild(summaryRow);
    appEl.appendChild(formHeader);

    if (preview.completeness === 'partial') {
      const warn = el('div', 'warning-banner');
      warn.setAttribute('role', 'alert');
      warn.appendChild(el('strong', null, 'Incomplete preview — later steps are not loaded yet'));
      warn.appendChild(
        document.createTextNode(
          preview.completenessReason ||
            'This form loads later steps one at a time, so questions on later steps cannot be seen yet.'
        )
      );
      appEl.appendChild(warn);
    }

    appEl.appendChild(renderChecklistCard(preview));
    appEl.appendChild(renderStepsSection(preview));
  }

  async function scanCurrentTab() {
    renderStatus('Reading the current page…', false);

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) {
        renderStatus('No active tab found.', true);
        return;
      }

      if (tab.url && /^(chrome|chrome-extension|edge|about):/i.test(tab.url)) {
        renderStatus(
          'Browser internal pages cannot be read. Open a form page and click Refresh.',
          false
        );
        return;
      }

      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['src/core/adapters.js', 'src/core/reader.js']
      });

      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => globalThis.FormPreview.readForm(document, { url: location.href })
      });

      const preview = results && results[0] ? results[0].result : null;
      if (!preview) {
        renderStatus('Could not read a form from this page.', true);
        return;
      }

      renderPreview(preview);
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      if (/Cannot access|Missing host permission/i.test(msg)) {
        renderStatus(
          'Click the Form preview icon in the toolbar to let it read this page.',
          true
        );
      } else {
        renderStatus(`Could not read this page: ${msg}`, true);
      }
    }
  }

  refreshBtn.addEventListener('click', scanCurrentTab);
  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.type === 'read-page') scanCurrentTab();
  });
  scanCurrentTab();
})();
