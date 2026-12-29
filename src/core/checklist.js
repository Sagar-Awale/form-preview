/**
 * Formats the "Gather these first" document checklist for copying or printing.
 */
(function (root) {
  'use strict';

  function formatUploadRuleSummary(rules) {
    if (!rules) return '';
    const parts = [];
    if (Array.isArray(rules.accept) && rules.accept.length > 0) {
      parts.push(`Accepted: ${rules.accept.join(', ')}`);
    }
    if (rules.maxSize) {
      parts.push(`Max size: ${rules.maxSize}`);
    }
    if (rules.multiple) {
      parts.push('Multiple files allowed');
    }
    return parts.join(' | ');
  }

  function formatDocumentChecklistText(preview) {
    if (!preview) return '';
    const lines = [];
    lines.push(`Gather these first — ${preview.title || 'Form'}`);

    if (preview.completeness === 'partial') {
      lines.push('');
      lines.push(
        `Note: ${
          preview.completenessReason ||
          'Later steps are not loaded in this page yet.'
        } Later steps may ask for additional documents.`
      );
    }

    const docs = Array.isArray(preview.documents) ? preview.documents : [];
    lines.push('');

    if (docs.length === 0) {
      lines.push('No document uploads were found in the steps visible on this page.');
      return lines.join('\n');
    }

    for (const doc of docs) {
      const reqLabel = doc.required ? 'Required' : 'Optional';
      lines.push(`[ ] ${doc.label} (${reqLabel}) — ${doc.stepTitle}`);
      const ruleText = formatUploadRuleSummary(doc.uploadRules);
      if (ruleText) {
        lines.push(`    ${ruleText}`);
      }
      if (doc.uploadRules && doc.uploadRules.hint) {
        lines.push(`    Note: ${doc.uploadRules.hint}`);
      }
    }

    return lines.join('\n');
  }

  const api = {
    formatUploadRuleSummary,
    formatDocumentChecklistText
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.FormPreview = Object.assign(root.FormPreview || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
