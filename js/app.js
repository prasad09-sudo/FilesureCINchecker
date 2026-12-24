/**
 * ============================================================================
 * FileSure – CIN & LLPIN Intelligence Checker
 * File: js/app.js
 * ============================================================================
 * Browser UI controller. Keeps all validation logic inside js/validator.js.
 *
 * Key responsibilities:
 *   - Read pasted text or imported .txt/.csv files
 *   - Process very large lists smoothly in chunks via requestAnimationFrame
 *   - Render KPI cards, filterable/searchable paginated results table
 *     (desktop) and stacked cards (mobile)
 *   - Render expandable anatomy & provenance diagnostic drawers
 *   - Populate the Format & Methodology Reference modal directly from
 *     validator.js reference tables (single source of truth)
 *   - Provide safe CSV (formula-injection protected), JSON, and Copy Valid
 *     exports
 *   - Render ALL user-supplied strings via textContent (XSS-safe)
 * ============================================================================
 */

import {
  SYNTAX_STATUS,
  REFERENCE_SOURCES,
  STATE_CODES,
  CLASSIFICATION_CODES,
  validateIdentifier,
  summarizeResults,
} from './validator.js';

/* --------------------------------------------------------------------------
 * Synthetic sample list (format testing only — NOT claimed as real entities)
 * -------------------------------------------------------------------------- */
const SYNTHETIC_SAMPLE_LINES = [
  'L12345MH2020PTC012345',
  'u54321dl2015plc000123',
  '  U67890KA2018OPC004567  ',
  'U11111TN2019NPL000099',
  'U12345CG2024PTC000001',
  'U12345CT2024PTC000002',
  'U12345UK2024PTC000003',
  'U12345UT2024PTC000004',
  'U12345UR2022PTC000005',
  'U12345DH2020PTC000006',
  'U12345OD2023PTC000007',
  'U12345OR2020PTC000008',
  'U12345TS2024PTC000009',
  'U12345TG2022PTC000010',
  'U12345ZZ2024PTC000011',
  'U12345MH2020ULC000012',
  'U12345MH2020NGO000013',
  'U12345MH2012OPC000014',
  'U12345MH2020PTC000000',
  'U12345MH2099PTC000015',
  'U12345M12020PTC000016',
  'X12A45M120B0P1C00000Z',
  'U12345 MH 2020 PTC 000017',
  '',
  'L12345MH2020PTC012345',
  'AAA-0001',
  'aab-0559',
  'AAA-0000',
  'AAA1234',
  'AAA\u20131234',
  '12A-34B5',
];

const CHUNK_THRESHOLD = 2000;
const CHUNK_SIZE = 1500;

/* --------------------------------------------------------------------------
 * Application State
 * -------------------------------------------------------------------------- */
const state = {
  allResults: [],
  summary: null,
  activeFilter: 'all',
  searchQuery: '',
  hideDuplicates: false,
  pageSize: 50,
  currentPage: 1,
  expandedLineNumbers: new Set(),
  isProcessing: false,
  activeModalTab: 'structure',
  lastFocusedBeforeModal: null,
  runId: 0,
};

/* --------------------------------------------------------------------------
 * DOM Element References
 * -------------------------------------------------------------------------- */
const el = {
  input: document.getElementById('identifiers-input'),
  inputStats: document.getElementById('input-stats'),
  validateBtn: document.getElementById('validate-btn'),
  sampleBtn: document.getElementById('sample-btn'),
  fileImport: document.getElementById('file-import-input'),
  clearBtn: document.getElementById('clear-btn'),
  hideDupesToggle: document.getElementById('hide-duplicates-toggle'),
  progressRegion: document.getElementById('progress-region'),
  progressText: document.getElementById('progress-text'),
  progressPercent: document.getElementById('progress-percent'),
  progressFill: document.getElementById('progress-fill'),
  emptyState: document.getElementById('empty-state'),
  resultsSection: document.getElementById('results-section'),
  kpiTotal: document.getElementById('kpi-total'),
  kpiBlanks: document.getElementById('kpi-blanks'),
  kpiValid: document.getElementById('kpi-valid'),
  kpiValidPct: document.getElementById('kpi-valid-pct'),
  kpiWarnings: document.getElementById('kpi-warnings'),
  kpiInvalid: document.getElementById('kpi-invalid'),
  kpiSplit: document.getElementById('kpi-split'),
  kpiDupes: document.getElementById('kpi-dupes'),
  filterPills: document.getElementById('filter-pills'),
  searchInput: document.getElementById('results-search'),
  copyValidBtn: document.getElementById('copy-valid-btn'),
  exportCsvBtn: document.getElementById('export-csv-btn'),
  exportJsonBtn: document.getElementById('export-json-btn'),
  resultsMetaBar: document.getElementById('results-meta-bar'),
  tbody: document.getElementById('results-tbody'),
  mobileCards: document.getElementById('mobile-cards'),
  noMatches: document.getElementById('no-matches'),
  paginationBar: document.getElementById('pagination-bar'),
  pageSizeSelect: document.getElementById('page-size-select'),
  pageIndicator: document.getElementById('page-indicator'),
  prevPageBtn: document.getElementById('prev-page-btn'),
  nextPageBtn: document.getElementById('next-page-btn'),
  openRefBtn: document.getElementById('open-reference-btn'),
  footerRefBtn: document.getElementById('footer-ref-btn'),
  closeRefBtn: document.getElementById('close-reference-btn'),
  modal: document.getElementById('reference-modal'),
  modalBody: document.getElementById('reference-modal-body'),
  toast: document.getElementById('toast'),
};

/* --------------------------------------------------------------------------
 * Small Safe DOM Helpers
 * -------------------------------------------------------------------------- */
function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'className') node.className = value;
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

let toastTimer = null;
function showToast(message) {
  if (!el.toast) return;
  el.toast.textContent = message;
  el.toast.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.hidden = true;
  }, 2800);
}

async function copyText(text, label = 'Copied to clipboard') {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      showToast(label);
      return;
    }
  } catch {
    // Fall through to execCommand fallback below (e.g. restricted permissions)
  }

  try {
    const temp = document.createElement('textarea');
    temp.value = text;
    temp.setAttribute('readonly', '');
    temp.style.position = 'fixed';
    temp.style.opacity = '0';
    document.body.appendChild(temp);
    temp.select();
    const ok = document.execCommand('copy');
    temp.remove();
    if (ok) {
      showToast(label);
    } else {
      showToast('Copy failed — please copy manually.');
    }
  } catch {
    showToast('Copy failed — please copy manually.');
  }
}

/* --------------------------------------------------------------------------
 * Input Stats & Chunked Validation Pipeline
 * -------------------------------------------------------------------------- */
function updateInputStats() {
  const raw = el.input.value;
  if (!raw) {
    el.inputStats.textContent = '0 entries • 0 blanks';
    return;
  }
  const lines = raw.split(/\r?\n/);
  let entries = 0;
  let blanks = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim().length === 0) blanks += 1;
    else entries += 1;
  }
  el.inputStats.textContent = `${entries.toLocaleString()} ${entries === 1 ? 'entry' : 'entries'} • ${blanks.toLocaleString()} ${blanks === 1 ? 'blank' : 'blanks'}`;
}

function setProcessingUI(active, progressPct = 0, labelText = 'Processing identifiers…') {
  state.isProcessing = active;
  el.validateBtn.disabled = active;
  el.progressRegion.hidden = !active;
  el.progressText.textContent = labelText;
  el.progressPercent.textContent = `${progressPct}%`;
  el.progressFill.style.width = `${progressPct}%`;
}

function finishValidation(results, summary) {
  state.allResults = results;
  state.summary = summary;
  state.currentPage = 1;
  state.expandedLineNumbers.clear();
  setProcessingUI(false);

  if (results.length === 0) {
    el.resultsSection.hidden = true;
    el.emptyState.hidden = false;
    showToast('No non-blank identifiers found to validate.');
    return;
  }

  el.emptyState.hidden = true;
  el.resultsSection.hidden = false;
  renderKPIs();
  renderResults();
}

function runValidation() {
  const raw = el.input.value;
  const lines = raw.split(/\r?\n/);
  const myRunId = state.runId + 1;
  state.runId = myRunId;

  const seen = new Map();
  const results = [];
  let blankLineCount = 0;

  // Fast path for small/medium lists
  if (lines.length <= CHUNK_THRESHOLD) {
    for (let i = 0; i < lines.length; i += 1) {
      const rawLine = lines[i];
      if (rawLine.trim().length === 0) {
        blankLineCount += 1;
        continue;
      }
      const res = validateIdentifier(rawLine);
      res.lineNumber = i + 1;
      if (seen.has(res.normalized)) {
        res.isDuplicate = true;
        res.duplicateOfLine = seen.get(res.normalized);
      } else {
        res.isDuplicate = false;
        res.duplicateOfLine = null;
        seen.set(res.normalized, i + 1);
      }
      results.push(res);
    }
    const summary = summarizeResults(results, { blankLineCount, totalLines: lines.length });
    finishValidation(results, summary);
    return;
  }

  // Chunked path for very large lists (keeps UI responsive)
  let index = 0;
  setProcessingUI(true, 0, `Validating ${lines.length.toLocaleString()} lines…`);

  function processChunk() {
    if (state.runId !== myRunId) return; // cancelled by newer run
    const end = Math.min(index + CHUNK_SIZE, lines.length);
    for (; index < end; index += 1) {
      const rawLine = lines[index];
      if (rawLine.trim().length === 0) {
        blankLineCount += 1;
        continue;
      }
      const res = validateIdentifier(rawLine);
      res.lineNumber = index + 1;
      if (seen.has(res.normalized)) {
        res.isDuplicate = true;
        res.duplicateOfLine = seen.get(res.normalized);
      } else {
        res.isDuplicate = false;
        res.duplicateOfLine = null;
        seen.set(res.normalized, index + 1);
      }
      results.push(res);
    }

    const pct = Math.round((index / lines.length) * 100);
    setProcessingUI(
      true,
      pct,
      `Validated ${index.toLocaleString()} of ${lines.length.toLocaleString()} lines…`
    );

    if (index < lines.length) {
      requestAnimationFrame(processChunk);
    } else {
      const summary = summarizeResults(results, { blankLineCount, totalLines: lines.length });
      finishValidation(results, summary);
    }
  }

  requestAnimationFrame(processChunk);
}

/* --------------------------------------------------------------------------
 * Filtering & Searching
 * -------------------------------------------------------------------------- */
function getFilteredResults() {
  const q = state.searchQuery.trim().toLowerCase();
  const filter = state.activeFilter;
  const hideDupes = state.hideDuplicates;

  return state.allResults.filter((r) => {
    if (hideDupes && r.isDuplicate) return false;

    if (filter === 'valid' && r.syntaxStatus !== SYNTAX_STATUS.VALID) return false;
    if (filter === 'warnings' && r.syntaxStatus !== SYNTAX_STATUS.VALID_WITH_WARNINGS) return false;
    if (filter === 'invalid' && r.syntaxStatus !== SYNTAX_STATUS.INVALID) return false;
    if (filter === 'cin' && r.type !== 'CIN') return false;
    if (filter === 'llpin' && r.type !== 'LLPIN') return false;
    if (filter === 'duplicates' && !r.isDuplicate) return false;

    if (!q) return true;

    const hayParts = [
      r.normalized,
      r.rawInput,
      r.type,
      r.syntaxStatus,
      r.decoded?.state?.code || '',
      r.decoded?.state?.name || '',
      r.decoded?.classification?.code || '',
      r.decoded?.classification?.label || '',
      r.decoded?.incorporationYear || '',
      r.decoded?.rocRegistrationNumber || '',
      r.decoded?.industryCode || '',
      ...r.errors.map((e) => `${e.field} ${e.reason}`),
      ...r.warnings.map((w) => `${w.field} ${w.message}`),
    ];
    return hayParts.join(' ').toLowerCase().includes(q);
  });
}

/* --------------------------------------------------------------------------
 * Rendering: KPIs, Badges, Table, Mobile Cards, Detail Drawer
 * -------------------------------------------------------------------------- */
function renderKPIs() {
  const s = state.summary;
  if (!s) return;

  el.kpiTotal.textContent = s.totalProcessed.toLocaleString();
  el.kpiBlanks.textContent = `${s.blankLineCount.toLocaleString()} blank ${s.blankLineCount === 1 ? 'line' : 'lines'} skipped`;

  el.kpiValid.textContent = s.validStrict.toLocaleString();
  const cleanPct = s.totalProcessed > 0 ? Math.round((s.validStrict / s.totalProcessed) * 100) : 0;
  el.kpiValidPct.textContent = `${cleanPct}% clean format`;

  el.kpiWarnings.textContent = s.validWithWarnings.toLocaleString();
  el.kpiInvalid.textContent = s.invalid.toLocaleString();

  el.kpiSplit.textContent = `${s.cinCount.toLocaleString()} / ${s.llpinCount.toLocaleString()}`;
  const dupeWord = s.duplicateCount === 1 ? 'dupe' : 'dupes';
  el.kpiDupes.textContent = `CIN / LLPIN • ${s.duplicateCount.toLocaleString()} ${dupeWord}`;
}

function makeStatusBadge(syntaxStatus) {
  if (syntaxStatus === SYNTAX_STATUS.VALID) {
    return h('span', { className: 'badge badge-valid' }, 'Valid Syntax');
  }
  if (syntaxStatus === SYNTAX_STATUS.VALID_WITH_WARNINGS) {
    return h('span', { className: 'badge badge-warning' }, 'Valid w/ Warnings');
  }
  return h('span', { className: 'badge badge-invalid' }, 'Invalid Syntax');
}

function makeTypeBadge(type) {
  if (type === 'CIN') return h('span', { className: 'badge badge-type-cin' }, 'CIN');
  if (type === 'LLPIN') return h('span', { className: 'badge badge-type-llpin' }, 'LLPIN');
  return h('span', { className: 'badge badge-type-unknown' }, 'Unknown');
}

function makeDecodedSummary(r) {
  if (!r.decoded) {
    return h('span', { className: 'diag-text' }, '—');
  }
  const wrap = h('div', { className: 'decoded-summary' });

  if (r.type === 'CIN') {
    const d = r.decoded;
    if (d.listingStatus) {
      wrap.appendChild(
        h(
          'span',
          {
            className: 'summary-chip',
            title: 'CIN-encoded listing flag only; current exchange status not verified offline.',
          },
          d.listingStatus.code === 'L' ? 'CIN: Listed' : 'CIN: Unlisted'
        )
      );
    }
    if (d.state) {
      wrap.appendChild(
        h(
          'span',
          { className: 'summary-chip' },
          d.state.recognized ? `${d.state.code}` : `${d.state.code} (?)`
        )
      );
    }
    if (d.incorporationYear) {
      wrap.appendChild(h('span', { className: 'summary-chip' }, d.incorporationYear));
    }
    if (d.classification) {
      wrap.appendChild(
        h(
          'span',
          { className: 'summary-chip' },
          d.classification.recognized ? d.classification.code : `${d.classification.code} (?)`
        )
      );
    }
    return wrap;
  }

  // LLPIN: explicitly show only prefix & sequence (never fabricate state/year)
  wrap.appendChild(h('span', { className: 'summary-chip' }, `Prefix: ${r.decoded.prefix}`));
  wrap.appendChild(h('span', { className: 'summary-chip' }, `Seq: ${r.decoded.sequenceNumber}`));
  return wrap;
}

function makeDiagnosticPreview(r) {
  if (r.errors.length > 0) {
    const first = r.errors[0];
    const extra = r.errors.length > 1 ? ` (+${r.errors.length - 1} more)` : '';
    return h('div', { className: 'diag-text is-error' }, `${first.field}: ${first.reason}${extra}`);
  }
  if (r.warnings.length > 0) {
    const first = r.warnings[0];
    const extra = r.warnings.length > 1 ? ` (+${r.warnings.length - 1} more)` : '';
    return h('div', { className: 'diag-text is-warning' }, `${first.field}: ${first.message}${extra}`);
  }
  if (r.info.length > 0) {
    return h(
      'div',
      { className: 'diag-text' },
      `${r.info.length} verification ${r.info.length === 1 ? 'note' : 'notes'} • Not MCA-verified`
    );
  }
  return h('div', { className: 'diag-text' }, 'Not verified against MCA records');
}

function renderSourceLinks(sourceIds) {
  if (!sourceIds || sourceIds.length === 0) return null;
  const wrap = h('div', { className: 'detail-field-sub' }, 'Sources: ');
  sourceIds.forEach((id, idx) => {
    const src = REFERENCE_SOURCES[id];
    if (!src) return;
    if (idx > 0) wrap.appendChild(document.createTextNode(', '));
    wrap.appendChild(
      h(
        'a',
        { href: src.url, target: '_blank', rel: 'noopener noreferrer' },
        src.label.split(' (')[0]
      )
    );
  });
  return wrap;
}

function makeDetailPanel(r) {
  const panel = h('div', { className: 'detail-panel' });

  // Visual anatomy breakdown strip
  if (r.decoded && r.decoded.segments) {
    const strip = h('div', { className: 'anatomy-strip', 'aria-label': 'Identifier segment anatomy' });
    for (const seg of r.decoded.segments) {
      const cls = !seg.ok ? 'is-err' : seg.warned ? 'is-warn' : '';
      strip.appendChild(
        h(
          'div',
          { className: `anatomy-block ${cls}` },
          h('span', { className: 'anatomy-pos' }, `Pos ${seg.positions}`),
          h('span', { className: 'anatomy-val' }, seg.value),
          h('span', { className: 'anatomy-lbl' }, seg.label)
        )
      );
    }
    panel.appendChild(strip);
  }

  // Decoded attribute cards
  if (r.type === 'CIN' && r.decoded) {
    const d = r.decoded;
    const grid = h('div', { className: 'detail-grid' });

    grid.appendChild(
      h(
        'div',
        { className: 'detail-field' },
        h('div', { className: 'detail-field-label' }, 'Listing Status (Encoded in CIN)'),
        h('div', { className: 'detail-field-value' }, d.listingStatus ? `${d.listingStatus.code} — ${d.listingStatus.encodedLabel}` : 'Invalid'),
        h('div', { className: 'detail-field-sub' }, 'Current stock exchange listing status: Not verified offline.')
      )
    );

    grid.appendChild(
      h(
        'div',
        { className: 'detail-field' },
        h('div', { className: 'detail-field-label' }, 'Industry / NIC Code (Raw)'),
        h('div', { className: 'detail-field-value' }, d.industryCode ?? 'Invalid'),
        h(
          'div',
          { className: 'detail-field-sub' },
          'Raw 5-digit code preserved. Activity descriptions depend on the NIC revision used at incorporation and are not guessed offline.'
        )
      )
    );

    grid.appendChild(
      h(
        'div',
        { className: 'detail-field' },
        h('div', { className: 'detail-field-label' }, 'State / UT Code'),
        h(
          'div',
          { className: 'detail-field-value' },
          d.state ? `${d.state.code} — ${d.state.name}` : 'Invalid'
        ),
        d.state
          ? h(
              'div',
              { className: 'detail-field-sub' },
              `${d.state.status} • Confidence: ${d.state.confidence}`,
              renderSourceLinks(d.state.sources)
            )
          : null
      )
    );

    grid.appendChild(
      h(
        'div',
        { className: 'detail-field' },
        h('div', { className: 'detail-field-label' }, 'Incorporation Year'),
        h('div', { className: 'detail-field-value' }, d.incorporationYear ?? 'Invalid'),
        h('div', { className: 'detail-field-sub' }, 'Exact incorporation date & month are not encoded in a CIN.')
      )
    );

    grid.appendChild(
      h(
        'div',
        { className: 'detail-field' },
        h('div', { className: 'detail-field-label' }, 'Company Classification'),
        h(
          'div',
          { className: 'detail-field-value' },
          d.classification ? `${d.classification.code} — ${d.classification.label}` : 'Invalid'
        ),
        d.classification
          ? h(
              'div',
              { className: 'detail-field-sub' },
              `${d.classification.tierLabel}. ${d.classification.description}`,
              renderSourceLinks(d.classification.sources)
            )
          : null
      )
    );

    grid.appendChild(
      h(
        'div',
        { className: 'detail-field' },
        h('div', { className: 'detail-field-label' }, 'ROC Registration Number'),
        h('div', { className: 'detail-field-value' }, d.rocRegistrationNumber ?? 'Invalid'),
        h(
          'div',
          { className: 'detail-field-sub' },
          'Leading zeros preserved as text. Does not identify a specific ROC branch in multi-ROC states.'
        )
      )
    );

    panel.appendChild(grid);
  } else if (r.type === 'LLPIN' && r.decoded) {
    const d = r.decoded;
    panel.appendChild(
      h(
        'div',
        { className: 'detail-grid' },
        h(
          'div',
          { className: 'detail-field' },
          h('div', { className: 'detail-field-label' }, 'Alphabetic Prefix (Pos 1–3)'),
          h('div', { className: 'detail-field-value' }, d.prefix),
          h('div', { className: 'detail-field-sub' }, 'Sequential prefix allocated by MCA.')
        ),
        h(
          'div',
          { className: 'detail-field' },
          h('div', { className: 'detail-field-label' }, 'Sequential Number (Pos 5–8)'),
          h('div', { className: 'detail-field-value' }, d.sequenceNumber),
          h('div', { className: 'detail-field-sub' }, 'Leading zeros preserved as text.')
        ),
        h(
          'div',
          { className: 'detail-field' },
          h('div', { className: 'detail-field-label' }, 'State / Year / Listing / Industry'),
          h('div', { className: 'detail-field-value' }, 'Not encoded in LLPIN'),
          h('div', { className: 'detail-field-sub' }, 'Syntax alone cannot distinguish domestic LLPIN from FLLPIN.')
        )
      )
    );
  }

  // Errors box
  if (r.errors.length > 0) {
    panel.appendChild(
      h(
        'div',
        { className: 'diag-box diag-box-error' },
        h('h4', {}, `Syntax Errors (${r.errors.length})`),
        h(
          'ul',
          {},
          r.errors.map((e) =>
            h(
              'li',
              {},
              h('strong', {}, `${e.field} (pos ${e.positions}): `),
              e.reason,
              e.hint ? ` Hint: ${e.hint}` : ''
            )
          )
        )
      )
    );
  }

  // Warnings box
  if (r.warnings.length > 0) {
    panel.appendChild(
      h(
        'div',
        { className: 'diag-box diag-box-warning' },
        h('h4', {}, `Reference / Anomaly Warnings (${r.warnings.length})`),
        h(
          'ul',
          {},
          r.warnings.map((w) =>
            h(
              'li',
              {},
              h('strong', {}, `${w.field} [${w.confidence}]: `),
              w.message
            )
          )
        )
      )
    );
  }

  // Info / Caveats box
  if (r.info.length > 0) {
    panel.appendChild(
      h(
        'div',
        { className: 'diag-box diag-box-info' },
        h('h4', {}, 'Verification & Scope Notes'),
        h('ul', {}, r.info.map((msg) => h('li', {}, msg)))
      )
    );
  }

  // Footer row with raw input & MCA link
  const rawDisplay = r.wasNormalized ? `Original input: "${r.rawInput}" (normalized)` : `Original line #${r.lineNumber}`;
  const dupeNote = r.isDuplicate ? ` • Duplicate of line #${r.duplicateOfLine}` : '';
  panel.appendChild(
    h(
      'div',
      { className: 'detail-footer-bar' },
      h('span', {}, `${rawDisplay}${dupeNote} • Status: Not verified against MCA records`),
      h(
        'a',
        { href: REFERENCE_SOURCES.MCA_PORTAL.url, target: '_blank', rel: 'noopener noreferrer' },
        'Verify on MCA Portal (mca.gov.in) ↗'
      )
    )
  );

  return panel;
}

function toggleExpanded(lineNumber) {
  if (state.expandedLineNumbers.has(lineNumber)) {
    state.expandedLineNumbers.delete(lineNumber);
  } else {
    state.expandedLineNumbers.add(lineNumber);
  }
  renderResults();
}

function renderResults() {
  const filtered = getFilteredResults();
  const totalFiltered = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / state.pageSize));
  if (state.currentPage > totalPages) state.currentPage = totalPages;

  const startIdx = (state.currentPage - 1) * state.pageSize;
  const pageItems = filtered.slice(startIdx, startIdx + state.pageSize);

  el.resultsMetaBar.textContent =
    totalFiltered === 0
      ? 'Showing 0 matching results'
      : `Showing ${(startIdx + 1).toLocaleString()}–${Math.min(startIdx + pageItems.length, totalFiltered).toLocaleString()} of ${totalFiltered.toLocaleString()} matching ${totalFiltered === 1 ? 'entry' : 'entries'}`;

  el.tbody.replaceChildren();
  el.mobileCards.replaceChildren();

  if (totalFiltered === 0) {
    el.noMatches.hidden = false;
    el.paginationBar.hidden = true;
    return;
  }

  el.noMatches.hidden = true;
  el.paginationBar.hidden = false;

  const tbodyFrag = document.createDocumentFragment();
  const mobileFrag = document.createDocumentFragment();

  for (const r of pageItems) {
    const isExpanded = state.expandedLineNumbers.has(r.lineNumber);

    // Desktop table row
    const tr = h('tr', { className: `result-row${isExpanded ? ' is-expanded' : ''}` });

    tr.appendChild(h('td', { className: 'col-line' }, r.lineNumber));

    tr.appendChild(
      h(
        'td',
        { className: 'col-id' },
        h(
          'div',
          { className: 'id-cell' },
          h('span', { className: 'id-mono' }, r.normalized),
          h(
            'button',
            {
              type: 'button',
              className: 'copy-mini-btn',
              title: 'Copy normalized identifier',
              onClick: () => copyText(r.normalized, `Copied ${r.normalized}`),
            },
            'Copy'
          )
        )
      )
    );

    tr.appendChild(h('td', { className: 'col-type' }, makeTypeBadge(r.type)));

    const statusStack = h('div', { className: 'status-stack' }, makeStatusBadge(r.syntaxStatus));
    if (r.isDuplicate) {
      statusStack.appendChild(
        h('span', { className: 'badge badge-dupe' }, `Duplicate of #${r.duplicateOfLine}`)
      );
    }
    if (r.wasNormalized) {
      statusStack.appendChild(h('span', { className: 'badge badge-neutral' }, 'Normalized'));
    }
    tr.appendChild(h('td', { className: 'col-status' }, statusStack));

    tr.appendChild(h('td', { className: 'col-decoded' }, makeDecodedSummary(r)));
    tr.appendChild(h('td', { className: 'col-notes' }, makeDiagnosticPreview(r)));

    tr.appendChild(
      h(
        'td',
        { className: 'col-action' },
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm btn-secondary',
            'aria-expanded': String(isExpanded),
            onClick: () => toggleExpanded(r.lineNumber),
          },
          isExpanded ? 'Hide' : 'Inspect'
        )
      )
    );

    tbodyFrag.appendChild(tr);

    if (isExpanded) {
      const detailTr = h(
        'tr',
        { className: 'detail-row' },
        h('td', { colspan: '7' }, makeDetailPanel(r))
      );
      tbodyFrag.appendChild(detailTr);
    }

    // Mobile stacked card
    const mCard = h(
      'article',
      { className: 'mobile-card' },
      h(
        'div',
        { className: 'mobile-card-top' },
        h(
          'div',
          {},
          h('div', { className: 'anatomy-pos' }, `Line #${r.lineNumber}`),
          h('div', { className: 'id-mono' }, r.normalized)
        ),
        makeTypeBadge(r.type)
      ),
      h(
        'div',
        { className: 'mobile-card-meta' },
        makeStatusBadge(r.syntaxStatus),
        r.isDuplicate ? h('span', { className: 'badge badge-dupe' }, `Dup #${r.duplicateOfLine}`) : null,
        r.wasNormalized ? h('span', { className: 'badge badge-neutral' }, 'Normalized') : null
      ),
      makeDecodedSummary(r),
      makeDiagnosticPreview(r),
      h(
        'div',
        { className: 'button-group' },
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm btn-secondary',
            'aria-expanded': String(isExpanded),
            onClick: () => toggleExpanded(r.lineNumber),
          },
          isExpanded ? 'Hide Details' : 'Inspect Details'
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'btn btn-sm btn-ghost',
            onClick: () => copyText(r.normalized, `Copied ${r.normalized}`),
          },
          'Copy ID'
        )
      ),
      isExpanded ? makeDetailPanel(r) : null
    );
    mobileFrag.appendChild(mCard);
  }

  el.tbody.appendChild(tbodyFrag);
  el.mobileCards.appendChild(mobileFrag);

  el.pageIndicator.textContent = `Page ${state.currentPage} of ${totalPages}`;
  el.prevPageBtn.disabled = state.currentPage <= 1;
  el.nextPageBtn.disabled = state.currentPage >= totalPages;
}

/* --------------------------------------------------------------------------
 * Exports (CSV with formula-injection protection, JSON, Copy Valid)
 * -------------------------------------------------------------------------- */
function csvEscape(val) {
  let str = String(val ?? '');
  // Neutralize spreadsheet formula injection when opening CSV in Excel/Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function downloadFile(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCSV() {
  const rows = getFilteredResults();
  if (rows.length === 0) {
    showToast('No results to export.');
    return;
  }

  const headers = [
    'Line',
    'Normalized Identifier',
    'Raw Input',
    'Type',
    'Syntax Status',
    'MCA Verification Status',
    'Duplicate',
    'Duplicate Of Line',
    'CIN Listing Flag (Encoded Only)',
    'NIC Code (Raw)',
    'State / UT Code',
    'State / UT Name',
    'State Confidence',
    'Incorporation Year',
    'Classification Code',
    'Classification Tier',
    'ROC Registration No.',
    'LLPIN Prefix',
    'LLPIN Sequence No.',
    'Errors',
    'Warnings',
  ];

  const lines = [headers.map(csvEscape).join(',')];
  for (const r of rows) {
    const d = r.decoded;
    lines.push(
      [
        r.lineNumber,
        r.normalized,
        r.rawInput,
        r.type,
        r.syntaxStatus,
        r.verificationStatus,
        r.isDuplicate ? 'Yes' : 'No',
        r.duplicateOfLine ?? '',
        d?.listingStatus?.encodedLabel ?? '',
        d?.industryCode ?? '',
        d?.state?.code ?? '',
        d?.state?.name ?? '',
        d?.state?.confidence ?? '',
        d?.incorporationYear ?? '',
        d?.classification?.code ?? '',
        d?.classification?.tierLabel ?? '',
        d?.rocRegistrationNumber ? `'${d.rocRegistrationNumber}` : '',
        d?.prefix ?? '',
        d?.sequenceNumber ? `'${d.sequenceNumber}` : '',
        r.errors.map((e) => `${e.field}: ${e.reason}`).join(' | '),
        r.warnings.map((w) => `${w.field}: ${w.message}`).join(' | '),
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  downloadFile(lines.join('\r\n'), 'filesure-cin-llpin-results.csv', 'text/csv;charset=utf-8');
  showToast(`Exported ${rows.length.toLocaleString()} row(s) to CSV.`);
}

function exportJSON() {
  const rows = getFilteredResults();
  if (rows.length === 0) {
    showToast('No results to export.');
    return;
  }
  const payload = {
    generatedBy: 'FileSure – CIN & LLPIN Intelligence Checker',
    verificationDisclaimer:
      'Syntax validation and reference-data lookup only. Not verified against MCA Master Data.',
    exportedAt: new Date().toISOString(),
    summary: state.summary,
    results: rows,
  };
  downloadFile(JSON.stringify(payload, null, 2), 'filesure-cin-llpin-results.json', 'application/json;charset=utf-8');
  showToast(`Exported ${rows.length.toLocaleString()} row(s) to JSON.`);
}

function copyValidList() {
  const valid = getFilteredResults().filter(
    (r) => r.syntaxStatus !== SYNTAX_STATUS.INVALID && !r.isDuplicate
  );
  if (valid.length === 0) {
    showToast('No unique valid-syntax identifiers in current view.');
    return;
  }
  copyText(
    valid.map((r) => r.normalized).join('\n'),
    `Copied ${valid.length.toLocaleString()} unique valid-syntax identifier(s).`
  );
}

/* --------------------------------------------------------------------------
 * Reference Modal Rendering (Single Source of Truth from validator.js)
 * -------------------------------------------------------------------------- */
function renderModalTab(tabName) {
  state.activeModalTab = tabName;
  document.querySelectorAll('.modal-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  el.modalBody.replaceChildren();

  if (tabName === 'structure') {
    el.modalBody.appendChild(
      h(
        'div',
        { className: 'ref-note' },
        'All examples below are synthetic format-pattern illustrations — not claimed as real registered entities.'
      )
    );
    el.modalBody.appendChild(h('h3', { className: 'ref-section-title' }, 'CIN Structure (21 Characters)'));
    const cinTable = h(
      'table',
      { className: 'ref-table' },
      h(
        'thead',
        {},
        h('tr', {}, h('th', {}, 'Pos'), h('th', {}, 'Segment'), h('th', {}, 'Rule'), h('th', {}, 'Notes'))
      ),
      h(
        'tbody',
        {},
        h('tr', {}, h('td', {}, '1'), h('td', {}, 'Listing Flag'), h('td', {}, 'L or U'), h('td', {}, 'Encoded in CIN only. Current exchange listing status is not verified offline.')),
        h('tr', {}, h('td', {}, '2–6'), h('td', {}, 'NIC / Industry Code'), h('td', {}, '5 ASCII digits'), h('td', {}, 'Preserved as raw digits. Activity meanings depend on the NIC revision used at incorporation.')),
        h('tr', {}, h('td', {}, '7–8'), h('td', {}, 'State / UT Code'), h('td', {}, '2 ASCII letters'), h('td', {}, 'Non-letters fail syntax. Unrecognized A–Z pairs trigger a reference-data warning (not INVALID_SYNTAX).')),
        h('tr', {}, h('td', {}, '9–12'), h('td', {}, 'Incorporation Year'), h('td', {}, '4 ASCII digits'), h('td', {}, 'No arbitrary min year. Future, 0000, 9999, or <1850 years warn for verification.')),
        h('tr', {}, h('td', {}, '13–15'), h('td', {}, 'Classification'), h('td', {}, '3 ASCII letters'), h('td', {}, 'Tier 1/2 accepted; Tier 3 & unfamiliar A–Z triplets trigger a reference-data warning.')),
        h('tr', {}, h('td', {}, '16–21'), h('td', {}, 'ROC Registration No.'), h('td', {}, '6 ASCII digits'), h('td', {}, 'Leading zeros preserved; 000000 is allowed structurally with a neutral info note.'))
      )
    );
    el.modalBody.appendChild(h('div', { className: 'ref-table-wrap' }, cinTable));

    el.modalBody.appendChild(h('h3', { className: 'ref-section-title' }, 'LLPIN Structure (8 Characters, AAA-0001)'));
    const llpTable = h(
      'table',
      { className: 'ref-table' },
      h(
        'thead',
        {},
        h('tr', {}, h('th', {}, 'Pos'), h('th', {}, 'Segment'), h('th', {}, 'Rule'), h('th', {}, 'Notes'))
      ),
      h(
        'tbody',
        {},
        h('tr', {}, h('td', {}, '1–3'), h('td', {}, 'Alphabetic Prefix'), h('td', {}, '3 ASCII letters'), h('td', {}, 'No upper prefix ceiling hardcoded.')),
        h('tr', {}, h('td', {}, '4'), h('td', {}, 'Separator'), h('td', {}, 'ASCII hyphen "-"'), h('td', {}, 'Missing hyphens & Unicode dashes (–, —, ‑) fail syntax with exact remediation hints.')),
        h('tr', {}, h('td', {}, '5–8'), h('td', {}, 'Sequence No.'), h('td', {}, '4 ASCII digits'), h('td', {}, 'Leading zeros preserved; 0000 is allowed with a neutral note. Does not encode state or year.'))
      )
    );
    el.modalBody.appendChild(h('div', { className: 'ref-table-wrap' }, llpTable));
    return;
  }

  if (tabName === 'states') {
    el.modalBody.appendChild(
      h(
        'div',
        { className: 'ref-note' },
        'General government abbreviation tables (such as da.gov.in and ddvat.gov.in) do NOT conclusively prove that a code is issued inside MCA CINs. Codes such as CG, UK, and DH are accepted with transparent provenance notes. Unrecognized 2-letter codes receive VALID_SYNTAX_WITH_WARNINGS.'
      )
    );
    const tbody = h('tbody');
    Object.keys(STATE_CODES)
      .sort()
      .forEach((code) => {
        const entry = STATE_CODES[code];
        tbody.appendChild(
          h(
            'tr',
            {},
            h('td', {}, h('code', {}, code)),
            h('td', {}, `${entry.name} (${entry.regionType})`),
            h('td', {}, entry.confidence),
            h('td', {}, entry.status, entry.note ? h('div', { className: 'detail-field-sub' }, entry.note) : null),
            h('td', {}, renderSourceLinks(entry.sources))
          )
        );
      });
    el.modalBody.appendChild(
      h(
        'div',
        { className: 'ref-table-wrap' },
        h(
          'table',
          { className: 'ref-table' },
          h(
            'thead',
            {},
            h('tr', {}, h('th', {}, 'Code'), h('th', {}, 'State / UT'), h('th', {}, 'Confidence'), h('th', {}, 'Evidence / Status'), h('th', {}, 'Sources'))
          ),
          tbody
        )
      )
    );
    return;
  }

  if (tabName === 'classes') {
    el.modalBody.appendChild(
      h(
        'div',
        { className: 'ref-note' },
        'Unfamiliar 3-letter codes are NOT automatically declared invalid. They receive a reference-data warning asking you to verify against MCA records.'
      )
    );
    const tbody = h('tbody');
    Object.entries(CLASSIFICATION_CODES).forEach(([code, entry]) => {
      tbody.appendChild(
        h(
          'tr',
          {},
          h('td', {}, h('code', {}, code)),
          h('td', {}, entry.label),
          h('td', {}, entry.tierLabel),
          h('td', {}, entry.description, entry.note ? h('div', { className: 'detail-field-sub' }, entry.note) : null),
          h('td', {}, renderSourceLinks(entry.sources))
        )
      );
    });
    el.modalBody.appendChild(
      h(
        'div',
        { className: 'ref-table-wrap' },
        h(
          'table',
          { className: 'ref-table' },
          h(
            'thead',
            {},
            h('tr', {}, h('th', {}, 'Code'), h('th', {}, 'Label'), h('th', {}, 'Tier'), h('th', {}, 'Description / Caveat'), h('th', {}, 'Sources'))
          ),
          tbody
        )
      )
    );
    return;
  }

  // Sources tab
  const list = h('ul', { className: 'source-list' });
  Object.values(REFERENCE_SOURCES).forEach((src) => {
    list.appendChild(
      h(
        'li',
        { className: 'source-item' },
        h('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer' }, src.label),
        h('p', {}, src.establishes)
      )
    );
  });
  el.modalBody.appendChild(
    h(
      'div',
      { className: 'ref-note' },
      'No historical transition dates or unverified legal cutoffs are invented. Check inferred warnings (e.g., future/early year or pre-2014 OPC) directly against official MCA records.'
    )
  );
  el.modalBody.appendChild(list);
}

function openModal(initialTab = 'structure') {
  state.lastFocusedBeforeModal = document.activeElement;
  renderModalTab(initialTab);
  el.modal.hidden = false;
  el.closeRefBtn.focus();
}

function closeModal() {
  el.modal.hidden = true;
  if (state.lastFocusedBeforeModal && typeof state.lastFocusedBeforeModal.focus === 'function') {
    state.lastFocusedBeforeModal.focus();
  }
}

/* --------------------------------------------------------------------------
 * Event Listeners Initialization
 * -------------------------------------------------------------------------- */
function bindEvents() {
  el.input.addEventListener('input', updateInputStats);
  el.input.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runValidation();
    }
  });

  el.validateBtn.addEventListener('click', runValidation);

  el.sampleBtn.addEventListener('click', () => {
    el.input.value = SYNTHETIC_SAMPLE_LINES.join('\n');
    updateInputStats();
    runValidation();
    showToast('Loaded synthetic format-test sample.');
  });

  el.clearBtn.addEventListener('click', () => {
    state.runId += 1;
    el.input.value = '';
    state.allResults = [];
    state.summary = null;
    state.expandedLineNumbers.clear();
    state.searchQuery = '';
    el.searchInput.value = '';
    el.resultsSection.hidden = true;
    el.emptyState.hidden = false;
    setProcessingUI(false);
    updateInputStats();
    el.input.focus();
  });

  el.fileImport.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      el.input.value = text;
      updateInputStats();
      showToast(`Imported ${file.name}. Click Validate Identifiers to process.`);
    };
    reader.onerror = () => showToast('Failed to read selected file.');
    reader.readAsText(file);
    e.target.value = '';
  });

  el.hideDupesToggle.addEventListener('change', (e) => {
    state.hideDuplicates = e.target.checked;
    state.currentPage = 1;
    if (state.allResults.length > 0) renderResults();
  });

  el.filterPills.addEventListener('click', (e) => {
    const btn = e.target.closest('.pill');
    if (!btn) return;
    state.activeFilter = btn.dataset.filter;
    state.currentPage = 1;
    el.filterPills.querySelectorAll('.pill').forEach((p) => {
      const active = p === btn;
      p.classList.toggle('is-active', active);
      p.setAttribute('aria-selected', String(active));
    });
    renderResults();
  });

  let searchDebounce = null;
  el.searchInput.addEventListener('input', (e) => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(() => {
      state.searchQuery = e.target.value;
      state.currentPage = 1;
      renderResults();
    }, 120);
  });

  el.pageSizeSelect.addEventListener('change', (e) => {
    state.pageSize = Number(e.target.value) || 50;
    state.currentPage = 1;
    renderResults();
  });

  el.prevPageBtn.addEventListener('click', () => {
    if (state.currentPage > 1) {
      state.currentPage -= 1;
      renderResults();
    }
  });

  el.nextPageBtn.addEventListener('click', () => {
    const totalPages = Math.max(1, Math.ceil(getFilteredResults().length / state.pageSize));
    if (state.currentPage < totalPages) {
      state.currentPage += 1;
      renderResults();
    }
  });

  el.copyValidBtn.addEventListener('click', copyValidList);
  el.exportCsvBtn.addEventListener('click', exportCSV);
  el.exportJsonBtn.addEventListener('click', exportJSON);

  el.openRefBtn.addEventListener('click', () => openModal('structure'));
  el.footerRefBtn.addEventListener('click', () => openModal('sources'));
  el.closeRefBtn.addEventListener('click', closeModal);

  el.modal.addEventListener('click', (e) => {
    if (e.target === el.modal) closeModal();
  });

  el.modal.querySelectorAll('.modal-tab').forEach((btn) => {
    btn.addEventListener('click', () => renderModalTab(btn.dataset.tab));
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.modal.hidden) {
      closeModal();
    }
  });
}

bindEvents();
updateInputStats();
