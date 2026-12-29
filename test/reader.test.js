'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const { readForm } = require('../src/core/reader.js');
const { createAdapterRegistry, validateAdapter } = require('../src/core/adapters.js');
const { formatDocumentChecklistText, formatUploadRuleSummary } = require('../src/core/checklist.js');

const ROOT = path.resolve(__dirname, '..');

function readHtml(html) {
  return readForm(new JSDOM(html, { url: 'http://127.0.0.1:4173/' }).window.document);
}

function labelsByStep(result) {
  return result.steps.map((s) => [s.title, s.questions.map((q) => q.label)]);
}

function loadSample(filename) {
  const filePath = path.join(ROOT, 'samples', filename);
  const html = fs.readFileSync(filePath, 'utf8');
  const dom = new JSDOM(html, { url: `http://127.0.0.1:4173/${filename}` });
  return dom.window.document;
}

test('single-page sample form: reads all questions in order and marks required fields', () => {
  const doc = loadSample('single-page.html');
  const result = readForm(doc);

  assert.equal(result.title, 'Job Application');
  assert.equal(result.completeness, 'complete');
  assert.equal(result.steps.length, 1);
  assert.equal(result.summary.documentCount, 0);

  const questions = result.steps[0].questions;
  assert.deepEqual(
    questions.map((q) => q.label),
    [
      'Full name',
      'Email address',
      'Role applying for',
      'Preferred work arrangement',
      'Cover note',
      'I confirm the details above are accurate'
    ]
  );

  assert.deepEqual(
    questions.map((q) => q.required),
    [true, true, true, true, false, true]
  );

  assert.deepEqual(
    questions.map((q) => q.fieldType),
    ['text', 'email', 'select', 'radio', 'textarea', 'checkbox']
  );

  assert.deepEqual(questions[3].options, ['Remote', 'Hybrid', 'On-site']);
  assert.equal(questions[4].hint, 'A short summary of why you are interested in this role.');
});

test('multi-step hidden sample form: finds all steps including hidden ones and all documents before starting', () => {
  const doc = loadSample('multi-step-hidden.html');
  const beforeHtml = doc.body.innerHTML;

  const result = readForm(doc);

  // Strictly read-only: page DOM must not be modified
  assert.equal(doc.body.innerHTML, beforeHtml);

  assert.equal(result.title, 'Visitor Visa Application');
  assert.equal(result.completeness, 'complete');
  assert.equal(result.steps.length, 3);
  assert.equal(result.summary.hiddenStepCount, 2);
  assert.equal(result.summary.questionCount, 9);
  assert.equal(result.summary.documentCount, 3);
  assert.equal(result.summary.requiredDocumentCount, 2);

  assert.deepEqual(
    result.steps.map((s) => ({ title: s.title, hidden: s.hidden })),
    [
      { title: 'Personal details', hidden: false },
      { title: 'Travel and stay', hidden: true },
      { title: 'Supporting documents', hidden: true }
    ]
  );

  assert.deepEqual(
    result.documents.map((d) => ({
      label: d.label,
      required: d.required,
      stepTitle: d.stepTitle,
      stepHidden: d.stepHidden
    })),
    [
      {
        label: 'Passport photo page',
        required: true,
        stepTitle: 'Supporting documents',
        stepHidden: true
      },
      {
        label: 'Recent bank statements',
        required: true,
        stepTitle: 'Supporting documents',
        stepHidden: true
      },
      {
        label: 'Invitation letter',
        required: false,
        stepTitle: 'Supporting documents',
        stepHidden: true
      }
    ]
  );

  assert.deepEqual(result.documents[0].uploadRules.accept, ['PDF', 'JPEG', 'PNG']);
  assert.equal(result.documents[0].uploadRules.maxSize, '5 MB');
  assert.equal(result.documents[1].uploadRules.multiple, true);
  assert.equal(result.documents[1].uploadRules.maxSize, '10 MB');
});

test('documents sample form: detects native file inputs, custom dropzones, and upload rules', () => {
  const doc = loadSample('documents-form.html');
  const result = readForm(doc);

  assert.equal(result.completeness, 'complete');
  assert.equal(result.summary.questionCount, 5);
  assert.equal(result.summary.documentCount, 4);
  assert.equal(result.summary.requiredDocumentCount, 3);

  const phoneQuestion = result.steps[0].questions[0];
  assert.equal(phoneQuestion.label, 'Contact phone number');
  assert.equal(phoneQuestion.isDocument, false);

  const [photoId, payslips, addressProof, extraIncome] = result.documents;

  assert.equal(photoId.label, 'Government-issued photo ID');
  assert.equal(photoId.required, true);
  assert.deepEqual(photoId.uploadRules.accept, ['PDF', 'JPG', 'PNG']);
  assert.equal(photoId.uploadRules.maxSize, '4 MB');

  assert.equal(payslips.label, 'Last 3 months of pay slips');
  assert.equal(payslips.required, true);
  assert.equal(payslips.uploadRules.multiple, true);
  assert.equal(payslips.uploadRules.maxSize, '10 MB');

  assert.equal(addressProof.label, 'Proof of current address');
  assert.equal(addressProof.required, true);
  assert.deepEqual(addressProof.uploadRules.accept, ['PDF', 'PNG']);
  assert.equal(addressProof.uploadRules.maxSize, '5 MB');
  assert.equal(addressProof.uploadRules.hint, 'Dated within the last 90 days.');

  assert.equal(extraIncome.label, 'Additional income evidence');
  assert.equal(extraIncome.required, false);
  assert.deepEqual(extraIncome.uploadRules.accept, ['PDF', 'DOCX']);
});

test('step-by-step dynamic sample form: flags partial preview clearly and never pretends it is complete', () => {
  const doc = loadSample('step-by-step-dynamic.html');
  const result = readForm(doc);

  assert.equal(result.title, 'Housing Benefit Claim');
  assert.equal(result.completeness, 'partial');
  assert.equal(result.totalStepsEstimate, 3);
  assert.equal(result.steps.length, 1);
  assert.match(result.completenessReason, /1 of 3 steps/i);
  assert.match(result.completenessReason, /cannot be previewed/i);

  assert.deepEqual(
    result.steps[0].questions.map((q) => q.label),
    ['Full name', 'National insurance / ID number']
  );
});

test('adapter shape: allows adding a form-service adapter without modifying the core', () => {
  const doc = loadSample('step-by-step-dynamic.html');
  const registry = createAdapterRegistry();

  registry.register({
    id: 'demo-benefit-portal',
    name: 'Demo Benefit Portal',
    matches(_doc, url) {
      return url.includes('step-by-step-dynamic.html');
    },
    read(d, url, core) {
      const base = core.readDomForm(d, { url });
      return Object.assign({}, base, {
        completeness: 'partial',
        completenessReason: 'Demo Benefit Portal loads each step from the server after submission.'
      });
    }
  });

  const result = readForm(doc, { registry });
  assert.equal(result.adapterId, 'demo-benefit-portal');
  assert.equal(result.adapterName, 'Demo Benefit Portal');
  assert.equal(result.completeness, 'partial');
  assert.match(result.completenessReason, /Demo Benefit Portal/);

  assert.throws(() => validateAdapter({ id: 'bad' }), TypeError);
});

test('document checklist formatter: formats copyable checklist and includes partial warning when incomplete', () => {
  const fullPreview = readForm(loadSample('multi-step-hidden.html'));
  const fullText = formatDocumentChecklistText(fullPreview);

  assert.match(fullText, /Gather these first — Visitor Visa Application/);
  assert.match(fullText, /\[ \] Passport photo page \(Required\) — Supporting documents/);
  assert.match(fullText, /Accepted: PDF, JPEG, PNG \| Max size: 5 MB/);
  assert.match(fullText, /\[ \] Recent bank statements \(Required\) — Supporting documents/);
  assert.match(fullText, /Multiple files allowed/);
  assert.match(fullText, /\[ \] Invitation letter \(Optional\) — Supporting documents/);

  const partialPreview = readForm(loadSample('step-by-step-dynamic.html'));
  const partialText = formatDocumentChecklistText(partialPreview);
  assert.match(partialText, /Note: Only 1 of 3 steps is loaded/);
  assert.match(partialText, /Later steps may ask for additional documents/);

  assert.equal(
    formatUploadRuleSummary({ accept: ['PDF'], maxSize: '2 MB', multiple: false }),
    'Accepted: PDF | Max size: 2 MB'
  );
});

test('questions outside the steps are listed too, without counting as a step', () => {
  const result = readHtml(`<title>Grant</title><h1>Grant application</h1><form>
    <label for="r">Reference number *</label><input id="r">
    <section data-step="1" data-step-title="About you"><label for="n">Name</label><input id="n"></section>
    <section data-step="2" data-step-title="Project" hidden><label for="t">Title</label><input id="t"></section>
    <label for="sig">Signed declaration *</label><input id="sig" type="file"></form>`);

  assert.deepEqual(labelsByStep(result), [
    ['About you', ['Name']],
    ['Project', ['Title']],
    ['Questions outside the steps', ['Reference number', 'Signed declaration']]
  ]);
  assert.equal(result.summary.stepCount, 2);
  assert.equal(result.summary.questionCount, 4);
  assert.deepEqual(result.documents.map((d) => d.label), ['Signed declaration']);
});

test('only an id with "step" as its own word marks a step', () => {
  const form = (id) => `<h1>School place</h1><form>
    <label for="n">Child's name</label><input id="n">
    <section id="${id}"><h2>More</h2><label for="e">Email</label><input id="e"></section></form>`;

  for (const id of ['next-steps', 'stepper', 'footstep']) {
    assert.deepEqual(labelsByStep(readHtml(form(id))), [['School place', ["Child's name", 'Email']]], id);
  }
  for (const id of ['step-2', 'step2', 'form_step_2', 'formStep2', 'stepTwo']) {
    assert.equal(readHtml(form(id)).steps[0].title, 'More', id);
  }
});

test('a search box or a newsletter form does not hide the real questions', () => {
  const questions = `<main><h1>Permit</h1><label for="n">Full name</label><input id="n">
    <label for="p">Proof of address</label><input id="p" type="file"></main>`;
  const searches = [
    '<form role="search"><input name="term"></form>',
    '<form action="/search"><input type="search" aria-label="Search"></form>',
    '<form><input name="q"><button>Go</button></form>'
  ];
  for (const search of searches) {
    const result = readHtml(`<header>${search}</header>${questions}`);
    assert.deepEqual(labelsByStep(result), [['Permit', ['Full name', 'Proof of address']]]);
  }

  const newsletter = '<footer><form><input type="email" aria-label="Newsletter"></form></footer>';
  assert.deepEqual(labelsByStep(readHtml(questions + newsletter)), [
    ['Permit', ['Full name', 'Proof of address']]
  ]);

  // A control outside the form, such as a language menu, is not part of it.
  const inForm = `<select aria-label="Language"><option>English</option></select><form>${questions}</form>`;
  assert.deepEqual(labelsByStep(readHtml(inForm)), [['Permit', ['Full name', 'Proof of address']]]);
});

test('reads questions built from plain elements with roles, once each', () => {
  const result = readHtml(`<form><div role="heading" aria-level="1">Event sign-up</div>
    <div id="q1">Your name *</div><input type="text" aria-labelledby="q1">
    <div id="q2">Which day? *</div><div role="radiogroup" aria-labelledby="q2" aria-required="true">
      <div role="radio" aria-label="Friday"></div><div role="radio" aria-label="Saturday"></div></div>
    <div id="q3">Dietary needs</div><div role="list" aria-labelledby="q3">
      <div role="checkbox">Vegetarian</div><div role="checkbox">Vegan</div></div>
    <div id="q4">T-shirt size *</div><div role="listbox" aria-labelledby="q4">
      <div role="option">Choose</div><div role="option">S</div><div role="option">M</div></div>
    <div role="radiogroup" aria-label="Meal"><label><input type="radio" name="meal">Lunch</label>
      <label><input type="radio" name="meal">Dinner</label></div>
    <label for="terms">I agree</label><button type="button" role="checkbox" id="terms"></button>
      <input type="checkbox" aria-hidden="true" tabindex="-1">
    <label for="city">City</label><input id="city" role="combobox" aria-controls="cities">
      <ul role="listbox" id="cities"><li role="option">Oslo</li></ul></form>`);

  assert.equal(result.title, 'Event sign-up');
  assert.deepEqual(
    result.steps[0].questions.map((q) => [q.label, q.fieldType, q.required, q.options]),
    [
      ['Your name', 'text', true, null],
      ['Which day?', 'radio', true, ['Friday', 'Saturday']],
      ['Dietary needs', 'checkbox-group', false, ['Vegetarian', 'Vegan']],
      ['T-shirt size', 'select', true, ['S', 'M']],
      ['Meal', 'radio', false, ['Lunch', 'Dinner']],
      ['I agree', 'checkbox', false, null],
      ['City', 'text', false, null]
    ]
  );
});

test('a custom Next button also marks the preview as partial', () => {
  const result = readHtml(`<h1>Survey</h1><form><input aria-label="Name">
    <div role="button"><span>Next</span></div></form>`);
  assert.equal(result.completeness, 'partial');
});

test('clicking the icon reaches the extension, which opens the panel and has it read the page', () => {
  const calls = [];
  const resolved = (name) => (arg) => {
    calls.push([name, arg]);
    return Promise.resolve();
  };
  let click;
  const chrome = {
    sidePanel: { setPanelBehavior: resolved('behavior'), open: resolved('open') },
    action: { onClicked: { addListener: (listener) => (click = listener) } },
    runtime: { sendMessage: resolved('message') }
  };
  const source = fs.readFileSync(path.join(ROOT, 'src/extension/background.js'), 'utf8');
  new Function('chrome', source)(chrome);

  // With openPanelOnActionClick, Chrome opens the panel without access to the page.
  assert.deepEqual(calls, [['behavior', { openPanelOnActionClick: false }]]);
  click({ id: 7 });
  assert.deepEqual(calls.slice(1), [
    ['open', { tabId: 7 }],
    ['message', { type: 'read-page' }]
  ]);
});

test('manifest requests only minimal MV3 permissions and no broad host access', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions.slice().sort(), ['activeTab', 'scripting', 'sidePanel']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
});
