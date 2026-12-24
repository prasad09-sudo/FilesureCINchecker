/**
 * ============================================================================
 * FileSure – CIN & LLPIN Intelligence Checker
 * File: js/validator.js
 * ============================================================================
 * Pure, dependency-free validation and decoding engine for Indian:
 *   1. Corporate Identification Numbers (CIN)  — 21-character alphanumeric
 *   2. LLP Identification Numbers (LLPIN)      — 8-character (AAA-0001)
 *
 * IMPORTANT DESIGN GUARANTEES:
 *   - Zero DOM / browser globals (safe to run in browsers or Node.js).
 *   - Never invents data that cannot be derived from the identifier string.
 *   - Never equates syntax validity with live MCA registration verification.
 *   - Never claims a general government abbreviation table conclusively proves
 *     that a state code is issued inside MCA CINs.
 *   - Unrecognized 2-letter state codes and 3-letter classification codes
 *     receive VALID_SYNTAX_WITH_WARNINGS (reference-data warnings), NOT
 *     INVALID_SYNTAX — actual structural defects remain INVALID_SYNTAX.
 *   - Preserves leading zeros in NIC codes, years, ROC registration numbers,
 *     and LLPIN sequential numbers (never casts them to Number for display).
 *
 * Exports:
 *   - VALIDATOR_VERSION
 *   - VERIFICATION_STATUS
 *   - SYNTAX_STATUS
 *   - REFERENCE_SOURCES
 *   - STATE_CODES
 *   - CLASSIFICATION_CODES
 *   - UNICODE_HYPHENS
 *   - normalizeIdentifier(raw)
 *   - validateCIN(normalized, raw, options)
 *   - validateLLPIN(normalized, raw, options)
 *   - validateIdentifier(raw, options)
 *   - validateBatch(inputTextOrLines, options)
 *   - summarizeResults(results, meta)
 * ============================================================================
 */

export const VALIDATOR_VERSION = '1.0.0';

/**
 * Possible offline verification states.
 * Because this app runs strictly in the browser with no backend/MCA API,
 * every result carries NOT_VERIFIED_AGAINST_MCA.
 */
export const VERIFICATION_STATUS = Object.freeze({
  NOT_VERIFIED: 'NOT_VERIFIED_AGAINST_MCA',
});

/**
 * Three-state syntax outcome model:
 *   - VALID_SYNTAX:               Matches format strictly; all coded segments
 *                                 recognized in reference data without warnings.
 *   - VALID_SYNTAX_WITH_WARNINGS: Structurally valid format, but carries one or
 *                                 more reference-data warnings or anomaly notes
 *                                 (e.g., unknown 2-letter state code, unknown
 *                                 3-letter classification, legacy/variant code,
 *                                 questionable year, etc.).
 *   - INVALID_SYNTAX:             Actual structural defect (wrong length, wrong
 *                                 character class, non-L/U listing flag, missing
 *                                 hyphen, Unicode dash, internal whitespace).
 */
export const SYNTAX_STATUS = Object.freeze({
  VALID: 'VALID_SYNTAX',
  VALID_WITH_WARNINGS: 'VALID_SYNTAX_WITH_WARNINGS',
  INVALID: 'INVALID_SYNTAX',
});

/**
 * Verified source registry used across reference tables and UI documentation.
 * Note on scope: general government abbreviation tables are explicitly marked
 * as NOT conclusive proof of MCA CIN usage on their own.
 */
export const REFERENCE_SOURCES = Object.freeze({
  MCA_PORTAL: Object.freeze({
    id: 'MCA_PORTAL',
    label: 'Ministry of Corporate Affairs (MCA) Portal',
    url: 'https://www.mca.gov.in/',
    establishes:
      'Official regulator portal for Company/LLP Master Data verification and live registration status.',
  }),
  ORG_ID_IN_MCA: Object.freeze({
    id: 'ORG_ID_IN_MCA',
    label: 'org-id.guide — IN-MCA',
    url: 'https://org-id.guide/list/IN-MCA',
    establishes:
      'Documents the IN-MCA scheme, 21-character CIN overview, and example MCA identifier format.',
  }),
  WIKIPEDIA_CIN: Object.freeze({
    id: 'WIKIPEDIA_CIN',
    label: 'Wikipedia — Corporate Identification Number',
    url: 'https://en.wikipedia.org/wiki/Corporate_Identification_Number',
    establishes:
      'Secondary summary of the 6-segment 21-character CIN structure (listing flag, NIC, state, year, class, ROC number).',
  }),
  DA_GOV_IN: Object.freeze({
    id: 'DA_GOV_IN',
    label: 'Dept. of Agriculture & Farmers Welfare (da.gov.in)',
    url: 'https://www.da.gov.in/',
    establishes:
      'General Indian government state/UT abbreviation reference (includes CG, UK, DH). Does NOT conclusively prove MCA CIN usage.',
  }),
  DDVAT_GOV_IN: Object.freeze({
    id: 'DDVAT_GOV_IN',
    label: 'DDVAT / Tax State-Code Table (ddvat.gov.in)',
    url: 'https://www.ddvat.gov.in/',
    establishes:
      'General Indian tax/VAT state/UT abbreviation table (includes CT, UT, DN, DD, BH, UA). Does NOT conclusively prove MCA CIN usage.',
  }),
  ZAUBACORP_MCA_MIRROR: Object.freeze({
    id: 'ZAUBACORP_MCA_MIRROR',
    label: 'Public MCA-Derived Records (zaubacorp.com)',
    url: 'https://www.zaubacorp.com/',
    establishes:
      'Secondary aggregator mirroring MCA records; shows observed state codes such as CT, UR, UT, OR, OD, TG, TS, and LLPIN prefix sequences. Not an official MCA source.',
  }),
  MOSPI_NIC: Object.freeze({
    id: 'MOSPI_NIC',
    label: 'MoSPI — National Industrial Classification',
    url: 'https://www.mospi.gov.in/',
    establishes:
      'Official statistical publisher of NIC-2004, NIC-2008 (5-digit sub-class), and NIC-2025 (6-digit structure).',
  }),
});

/**
 * Evidence category labels for state/UT codes and classification codes.
 * Keeps provenance honest and beginner-friendly.
 */
const EVIDENCE_TYPE = Object.freeze({
  OBSERVED_IN_MCA_RECORDS: 'Observed in MCA-derived records & documented tables',
  GOVT_ABBREV_AND_USER_MCA_REF:
    'Documented in govt. abbreviation table (and noted in user-cited MCA table)',
  MERGED_UT_HISTORICAL: 'Historical UT code retained across records (merged in 2020)',
  SECONDARY_UNCERTAIN: 'Secondary/uncertain source — verify on mca.gov.in',
});

/**
 * Helper to create a clean, frozen state-code record.
 */
function stateEntry(name, regionType, evidenceType, status, confidence, sources, note = '') {
  return Object.freeze({
    name,
    regionType, // 'State' | 'Union Territory'
    evidenceType,
    status,
    confidence, // 'High' | 'Medium' | 'Low'
    sources: Object.freeze(sources),
    note,
  });
}

/**
 * Documented Indian State & Union Territory two-letter reference table.
 *
 * IMPORTANT:
 *   - No historical transition dates are invented.
 *   - General government tables (da.gov.in / ddvat.gov.in) do NOT by
 *     themselves prove a code is actively issued inside MCA CINs.
 *   - CG, UK, and DH are intentionally INCLUDED and accepted (with a clear
 *     cross-table provenance note) rather than rejected.
 */
export const STATE_CODES = Object.freeze({
  AN: stateEntry('Andaman and Nicobar Islands', 'Union Territory', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN']),
  AP: stateEntry('Andhra Pradesh', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Current / also seen on pre-2014 records', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  AR: stateEntry('Arunachal Pradesh', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN']),
  AS: stateEntry('Assam', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  BH: stateEntry('Bihar', 'State', EVIDENCE_TYPE.SECONDARY_UNCERTAIN, 'Alternate/historical listing in secondary tables', 'Low', ['DDVAT_GOV_IN'], 'BR is more commonly listed for Bihar; verify BH against MCA Master Data.'),
  BR: stateEntry('Bihar', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'WIKIPEDIA_CIN']),
  CG: stateEntry('Chhattisgarh', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation (general govt. / user-cited MCA table)', 'Medium', ['DA_GOV_IN'], 'General government tables list CG, while public MCA-derived CIN records also show CT. Verify against mca.gov.in.'),
  CH: stateEntry('Chandigarh', 'Union Territory', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  CT: stateEntry('Chhattisgarh', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records', 'High', ['DDVAT_GOV_IN', 'ZAUBACORP_MCA_MIRROR'], 'Observed in MCA-derived records. General govt. abbreviation tables also list CG.'),
  DD: stateEntry('Daman and Diu', 'Union Territory', EVIDENCE_TYPE.MERGED_UT_HISTORICAL, 'Historical UT (merged with Dadra & Nagar Haveli in 2020)', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN'], 'Dadra & Nagar Haveli and Daman & Diu were merged in 2020; legacy records may retain DD.'),
  DH: stateEntry('Dadra and Nagar Haveli', 'Union Territory', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation (general govt. / user-cited MCA table)', 'Medium', ['DA_GOV_IN'], 'General government tables list DH, while DN also appears in tax/CIN references. Verify against mca.gov.in.'),
  DL: stateEntry('Delhi (NCT)', 'Union Territory', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'ZAUBACORP_MCA_MIRROR']),
  DN: stateEntry('Dadra and Nagar Haveli (and Daman & Diu)', 'Union Territory', EVIDENCE_TYPE.MERGED_UT_HISTORICAL, 'Documented UT abbreviation (DD/DH also referenced)', 'High', ['DDVAT_GOV_IN'], 'DD and DH also appear across government/reference tables for this region.'),
  GA: stateEntry('Goa', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  GJ: stateEntry('Gujarat', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  HP: stateEntry('Himachal Pradesh', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  HR: stateEntry('Haryana', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  JH: stateEntry('Jharkhand', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  JK: stateEntry('Jammu and Kashmir', 'Union Territory', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation (reorganized as UT in 2019)', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN']),
  KA: stateEntry('Karnataka', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'ZAUBACORP_MCA_MIRROR']),
  KL: stateEntry('Kerala', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  LA: stateEntry('Ladakh', 'Union Territory', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented UT abbreviation (UT created in 2019)', 'High', ['DA_GOV_IN'], 'Confirm CIN usage directly on mca.gov.in if verifying a Ladakh entity.'),
  LD: stateEntry('Lakshadweep', 'Union Territory', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN']),
  MH: stateEntry('Maharashtra', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'ZAUBACORP_MCA_MIRROR']),
  ML: stateEntry('Meghalaya', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'WIKIPEDIA_CIN']),
  MN: stateEntry('Manipur', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  MP: stateEntry('Madhya Pradesh', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  MZ: stateEntry('Mizoram', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN']),
  NL: stateEntry('Nagaland', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  OD: stateEntry('Odisha', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records', 'High', ['ZAUBACORP_MCA_MIRROR', 'WIKIPEDIA_CIN'], 'Both OR and OD appear in MCA-derived records for Odisha.'),
  OR: stateEntry('Odisha (formerly Orissa)', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records (historical/legacy spelling)', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'ZAUBACORP_MCA_MIRROR'], 'Both OR and OD appear in MCA-derived records for Odisha.'),
  PB: stateEntry('Punjab', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  PY: stateEntry('Puducherry', 'Union Territory', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  RJ: stateEntry('Rajasthan', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'ZAUBACORP_MCA_MIRROR']),
  SI: stateEntry('Sikkim', 'State', EVIDENCE_TYPE.SECONDARY_UNCERTAIN, 'Uncertain secondary-source listing', 'Low', ['WIKIPEDIA_CIN'], 'SK is more consistently documented for Sikkim; verify SI against MCA records.'),
  SK: stateEntry('Sikkim', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  TG: stateEntry('Telangana', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records', 'High', ['ZAUBACORP_MCA_MIRROR', 'WIKIPEDIA_CIN'], 'Both TG and TS appear in MCA-derived records for Telangana.'),
  TN: stateEntry('Tamil Nadu', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  TR: stateEntry('Tripura', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  TS: stateEntry('Telangana', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records', 'High', ['ZAUBACORP_MCA_MIRROR', 'WIKIPEDIA_CIN'], 'Both TG and TS appear in MCA-derived records for Telangana.'),
  UA: stateEntry('Uttarakhand', 'State', EVIDENCE_TYPE.SECONDARY_UNCERTAIN, 'Uncertain / historical alias in secondary tables', 'Low', ['DDVAT_GOV_IN'], 'UR, UT, and UK appear across reference tables; verify UA against MCA records.'),
  UK: stateEntry('Uttarakhand', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation (general govt. / user-cited MCA table)', 'Medium', ['DA_GOV_IN'], 'General government tables list UK, while MCA-derived CIN records show UR and UT. Verify against mca.gov.in.'),
  UP: stateEntry('Uttar Pradesh', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
  UR: stateEntry('Uttarakhand', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records & org-id.guide example', 'High', ['ORG_ID_IN_MCA', 'ZAUBACORP_MCA_MIRROR', 'WIKIPEDIA_CIN'], 'UR and UT both appear in MCA-derived records; general govt. tables also list UK.'),
  UT: stateEntry('Uttarakhand', 'State', EVIDENCE_TYPE.OBSERVED_IN_MCA_RECORDS, 'Observed in MCA-derived CIN records', 'High', ['DDVAT_GOV_IN', 'ZAUBACORP_MCA_MIRROR', 'WIKIPEDIA_CIN'], 'UT and UR both appear in MCA-derived records; general govt. tables also list UK.'),
  WB: stateEntry('West Bengal', 'State', EVIDENCE_TYPE.GOVT_ABBREV_AND_USER_MCA_REF, 'Documented abbreviation', 'High', ['DA_GOV_IN', 'DDVAT_GOV_IN', 'WIKIPEDIA_CIN']),
});

/**
 * Helper to create a clean, frozen classification-code record.
 */
function classEntry(label, tier, tierLabel, description, sources, note = '') {
  return Object.freeze({
    label,
    tier, // 1 | 2 | 3
    tierLabel,
    description,
    sources: Object.freeze(sources),
    note,
  });
}

/**
 * Three-tier Company Classification Code reference table (positions 13–15).
 *   Tier 1: Authoritatively documented / core classifications.
 *   Tier 2: Secondary-source-supported / credible MCA-derived records.
 *   Tier 3: Uncertain, variant, or legacy codes (emits warning).
 */
export const CLASSIFICATION_CODES = Object.freeze({
  // --- Tier 1: Documented / Core ---
  PTC: classEntry('Private Limited Company', 1, 'Documented (Tier 1)', 'Private company limited by shares.', ['ORG_ID_IN_MCA', 'WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),
  PLC: classEntry('Public Limited Company', 1, 'Documented (Tier 1)', 'Public company limited by shares.', ['ORG_ID_IN_MCA', 'WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),
  OPC: classEntry('One Person Company', 1, 'Documented (Tier 1)', 'One Person Company introduced under the Companies Act, 2013.', ['WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR'], 'Introduced via Companies (Incorporation) Rules, 2014 (effective April 1, 2014).'),
  NPL: classEntry('Not-for-Profit Licensed Company', 1, 'Documented (Tier 1)', 'Section 8 company (formerly Section 25 under the Companies Act, 1956).', ['WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),
  GOI: classEntry('Government of India Company', 1, 'Documented (Tier 1)', 'Central Government owned/controlled company.', ['WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),
  SGC: classEntry('State Government Company', 1, 'Documented (Tier 1)', 'State Government owned/controlled company.', ['WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),
  FTC: classEntry('Subsidiary of a Foreign Company', 1, 'Documented (Tier 1)', 'Private company incorporated in India as a subsidiary of a foreign body corporate.', ['WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),

  // --- Tier 2: Secondary-Source-Supported / Credible MCA-Derived Records ---
  FLC: classEntry('Financial Lease Company (Public)', 2, 'Secondary-source supported (Tier 2)', 'Public company classified as a financial lease company in compliance references.', ['WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),
  GAP: classEntry('General Association (Public)', 2, 'Secondary-source supported (Tier 2)', 'Public guarantee / association company.', ['WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),
  GAT: classEntry('General Association (Private)', 2, 'Secondary-source supported (Tier 2)', 'Private guarantee / association company.', ['WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),
  ULL: classEntry('Public Company (Unlimited Liability)', 2, 'Secondary-source supported (Tier 2)', 'Public company whose members have unlimited liability.', ['WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),
  ULT: classEntry('Private Company (Unlimited Liability)', 2, 'Secondary-source supported (Tier 2)', 'Private company whose members have unlimited liability.', ['WIKIPEDIA_CIN', 'ZAUBACORP_MCA_MIRROR']),

  // --- Tier 3: Uncertain / Variant / Legacy ---
  ULC: classEntry(
    'Unlimited Liability Company (Legacy / Variant)',
    3,
    'Uncertain / legacy (Tier 3)',
    'Appears in some secondary or legacy guides alongside ULL and ULT.',
    ['WIKIPEDIA_CIN'],
    'Standard compliance references more commonly cite ULL (public) and ULT (private). Verify against MCA Master Data.'
  ),
});

/**
 * Helpful contextual hints for frequently confused unfamiliar 3-letter codes.
 * These are advisories only — they do NOT automatically reject the string.
 */
const CLASSIFICATION_HINTS = Object.freeze({
  NGO: 'Section 8 / not-for-profit companies are commonly encoded as NPL rather than NGO.',
  NPO: 'Section 8 / not-for-profit companies are commonly encoded as NPL rather than NPO.',
  LLP: 'Limited Liability Partnerships are typically issued an 8-character LLPIN (e.g., AAA-0001), not a CIN.',
  PVT: 'Private Limited Companies are commonly encoded as PTC rather than PVT.',
  LTD: 'MCA CIN classifications typically use PTC (private) or PLC (public) rather than LTD.',
});

/**
 * Common non-ASCII dash/hyphen characters users accidentally paste from PDFs,
 * Word documents, Excel sheets, or messaging apps.
 */
export const UNICODE_HYPHENS = Object.freeze({
  '\u2010': 'hyphen (U+2010)',
  '\u2011': 'non-breaking hyphen (U+2011)',
  '\u2012': 'figure dash (U+2012)',
  '\u2013': 'en-dash (U+2013)',
  '\u2014': 'em-dash (U+2014)',
  '\u2015': 'horizontal bar (U+2015)',
  '\u2212': 'minus sign (U+2212)',
  '\uFF0D': 'fullwidth hyphen-minus (U+FF0D)',
});

/**
 * Invisible / zero-width characters often introduced during copy-paste.
 */
const ZERO_WIDTH_REGEX = /[\u200B-\u200D\u2060\uFEFF]/;

/**
 * Normalize outer whitespace and letter case without removing internal spaces
 * or silently rewriting separators (so structural defects remain visible).
 *
 * @param {string} raw
 * @returns {{ raw: string, trimmed: string, normalized: string, wasNormalized: boolean, hadOuterWhitespace: boolean, hadLowercase: boolean, hasZeroWidth: boolean }}
 */
export function normalizeIdentifier(raw) {
  const safeRaw = typeof raw === 'string' ? raw : String(raw ?? '');
  const hasZeroWidth = ZERO_WIDTH_REGEX.test(safeRaw);
  const trimmed = safeRaw.trim();
  const normalized = trimmed.toUpperCase();
  const hadOuterWhitespace = safeRaw !== trimmed;
  const hadLowercase = trimmed !== normalized;

  return {
    raw: safeRaw,
    trimmed,
    normalized,
    wasNormalized: hadOuterWhitespace || hadLowercase,
    hadOuterWhitespace,
    hadLowercase,
    hasZeroWidth,
  };
}

/**
 * Build a readable list of Unicode dash matches found inside a string.
 */
function findUnicodeHyphens(str) {
  const found = [];
  for (const ch of str) {
    if (Object.prototype.hasOwnProperty.call(UNICODE_HYPHENS, ch)) {
      found.push(`"${ch}" (${UNICODE_HYPHENS[ch]})`);
    }
  }
  return found;
}

/**
 * Helper: determine whether a string looks closer to an LLPIN or a CIN
 * when it does not match either strict shape cleanly.
 */
function guessCandidateType(normalized) {
  const withoutInvisible = normalized.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '');
  const withoutSpaces = withoutInvisible.replace(/\s+/g, '');

  if (/^[A-Z]{3}[^A-Z0-9]?[0-9]{4}$/.test(withoutSpaces)) {
    return 'LLPIN';
  }
  if (withoutSpaces.length >= 6 && withoutSpaces.length <= 10 && withoutSpaces.includes('-')) {
    return 'LLPIN';
  }
  // Check for Unicode-hyphen LLPIN shapes
  const replaced = withoutSpaces.replace(/[\u2010-\u2015\u2212\uFF0D]/g, '-');
  if (replaced !== withoutSpaces && /^[A-Z]{3}-[0-9]{4}$/.test(replaced)) {
    return 'LLPIN';
  }
  if (withoutSpaces.length === 21 && /^[A-Z0-9]+$/.test(withoutSpaces)) {
    return 'CIN';
  }
  if (withoutSpaces.length >= 18 && withoutSpaces.length <= 24 && /^[LU0-9A-Z]+$/.test(withoutSpaces)) {
    return 'CIN';
  }
  return 'UNKNOWN';
}

/**
 * Determine the final syntaxStatus from collected errors and warnings.
 */
function deriveSyntaxStatus(errors, warnings) {
  if (errors.length > 0) {
    return SYNTAX_STATUS.INVALID;
  }
  if (warnings.length > 0) {
    return SYNTAX_STATUS.VALID_WITH_WARNINGS;
  }
  return SYNTAX_STATUS.VALID;
}

/**
 * Validate a 21-character Indian CIN string (pure function).
 *
 * Segments (1-based positions):
 *   1     : Listing status encoded in CIN ('L' or 'U')
 *   2–6   : 5-digit industry / NIC code (raw digits preserved; no lookup guessed)
 *   7–8   : 2-letter state/UT code (unknown A-Z pair => warning, NOT syntax error)
 *   9–12  : 4-digit incorporation year (no arbitrary min year; anomalies warned)
 *   13–15 : 3-letter classification code (unknown A-Z triplet => warning)
 *   16–21 : 6-digit ROC registration number (leading zeros preserved; 000000 allowed)
 */
export function validateCIN(normalized, raw, options = {}) {
  const currentYear = options.currentYear ?? new Date().getFullYear();
  const normMeta = normalizeIdentifier(raw ?? normalized);
  const value = normalized;

  const errors = [];
  const warnings = [];
  const info = [];

  if (normMeta.hasZeroWidth) {
    errors.push({
      field: 'Encoding',
      positions: 'Various',
      value,
      reason: 'Contains invisible zero-width Unicode character(s).',
      hint: 'Re-type the identifier or remove hidden characters copied from PDFs/web pages.',
    });
  }

  if (/\s/.test(value)) {
    errors.push({
      field: 'Whitespace',
      positions: 'Internal',
      value,
      reason: 'Contains internal spaces or whitespace characters.',
      hint: 'Remove spaces inside the 21-character CIN string.',
    });
  }

  if (value.length !== 21) {
    errors.push({
      field: 'Length',
      positions: `1–${value.length || 1}`,
      value: `${value.length} characters`,
      reason: `Expected exactly 21 characters for a CIN, but found ${value.length}.`,
      hint: 'Verify no characters were truncated or duplicated during copy-paste.',
    });
  }

  // If length != 21 or contains internal spaces/zero-width chars, stop segment slicing
  if (value.length !== 21 || /\s/.test(value) || normMeta.hasZeroWidth) {
    return {
      rawInput: normMeta.raw,
      normalized: value,
      wasNormalized: normMeta.wasNormalized,
      type: 'CIN',
      syntaxStatus: SYNTAX_STATUS.INVALID,
      verificationStatus: VERIFICATION_STATUS.NOT_VERIFIED,
      decoded: null,
      errors,
      warnings,
      info: [
        'Format check runs locally only. Always verify against MCA Master Data (mca.gov.in).',
      ],
    };
  }

  // Slice all 6 CIN segments (kept strictly as strings to preserve leading zeros)
  const listingFlag = value.slice(0, 1);
  const industryCode = value.slice(1, 6);
  const stateCode = value.slice(6, 8);
  const yearStr = value.slice(8, 12);
  const classCode = value.slice(12, 15);
  const rocNumber = value.slice(15, 21);

  // 1. Listing Status (Position 1) — documented structural rule
  let listingDecoded = null;
  if (listingFlag === 'L') {
    listingDecoded = {
      code: 'L',
      encodedLabel: 'Encoded as Listed (in CIN)',
      currentStatusNote: 'Current stock exchange listing status is NOT verified offline.',
    };
  } else if (listingFlag === 'U') {
    listingDecoded = {
      code: 'U',
      encodedLabel: 'Encoded as Unlisted (in CIN)',
      currentStatusNote: 'Current stock exchange listing status is NOT verified offline.',
    };
  } else {
    errors.push({
      field: 'Listing Status',
      positions: '1',
      value: listingFlag,
      reason: `Position 1 must be "L" (listed) or "U" (unlisted), but found "${listingFlag}".`,
      hint: 'Check the first character of the CIN.',
    });
  }

  // 2. Industry / NIC Code (Positions 2–6) — documented 5-digit numeric structure
  if (!/^[0-9]{5}$/.test(industryCode)) {
    errors.push({
      field: 'Industry / NIC Code',
      positions: '2–6',
      value: industryCode,
      reason: `Positions 2–6 must contain exactly 5 ASCII digits (0–9), but found "${industryCode}".`,
      hint: 'Replace any letters or symbols in the industry code segment.',
    });
  } else {
    info.push(
      `NIC code "${industryCode}" is shown as raw digits only. Exact activity descriptions depend on the NIC revision active at incorporation (e.g., NIC-2004 vs. NIC-2008) and are not guessed offline.`
    );
  }

  // 3. State / UT Code (Positions 7–8)
  //    - Non-letter chars (digits/symbols) => INVALID_SYNTAX
  //    - Two uppercase letters NOT in reference table => VALID_SYNTAX_WITH_WARNINGS
  let stateDecoded = null;
  if (!/^[A-Z]{2}$/.test(stateCode)) {
    errors.push({
      field: 'State / UT Code',
      positions: '7–8',
      value: stateCode,
      reason: `Positions 7–8 must contain exactly 2 ASCII letters (A–Z), but found "${stateCode}".`,
      hint: 'Check for digits or special characters in the state code segment.',
    });
  } else if (Object.prototype.hasOwnProperty.call(STATE_CODES, stateCode)) {
    const entry = STATE_CODES[stateCode];
    stateDecoded = {
      code: stateCode,
      recognized: true,
      name: entry.name,
      regionType: entry.regionType,
      evidenceType: entry.evidenceType,
      status: entry.status,
      confidence: entry.confidence,
      sources: entry.sources,
      note: entry.note,
    };

    if (entry.confidence === 'Low') {
      warnings.push({
        field: 'State / UT Code',
        code: stateCode,
        confidence: entry.confidence,
        message: `State/UT code "${stateCode}" (${entry.name}) comes from secondary or uncertain reference sources. ${entry.note || 'Verify on mca.gov.in.'}`,
      });
    } else if (entry.confidence === 'Medium' && entry.note) {
      info.push(`State/UT "${stateCode}" (${entry.name}): ${entry.note}`);
    } else if (entry.note) {
      info.push(`State/UT "${stateCode}" (${entry.name}): ${entry.note}`);
    }
  } else {
    stateDecoded = {
      code: stateCode,
      recognized: false,
      name: 'Not recognized in documented reference data',
      regionType: null,
      evidenceType: 'Not present in documented table',
      status: 'Unrecognized (verify on MCA)',
      confidence: 'Unknown',
      sources: [],
      note: 'This two-letter code is not recognized in our documented state/UT reference data. This does not conclusively establish that the CIN is invalid. Please verify against MCA records.',
    };
    warnings.push({
      field: 'State / UT Code',
      code: stateCode,
      confidence: 'Unknown',
      message:
        'This two-letter code is not recognized in our documented state/UT reference data. This does not conclusively establish that the CIN is invalid. Please verify against MCA records.',
    });
  }

  // 4. Incorporation Year (Positions 9–12)
  //    - Structural rule: exactly 4 ASCII digits (NO arbitrary min-year cutoff).
  //    - Questionable years are flagged as inferred verification warnings.
  let yearDecoded = null;
  if (!/^[0-9]{4}$/.test(yearStr)) {
    errors.push({
      field: 'Incorporation Year',
      positions: '9–12',
      value: yearStr,
      reason: `Positions 9–12 must contain exactly 4 ASCII digits (0–9), but found "${yearStr}".`,
      hint: 'Check the incorporation year segment for typos or letters.',
    });
  } else {
    const yearNum = Number(yearStr);
    yearDecoded = {
      raw: yearStr,
      numeric: yearNum,
    };

    if (yearStr === '0000' || yearStr === '9999') {
      warnings.push({
        field: 'Incorporation Year',
        code: yearStr,
        confidence: 'Inferred warning',
        message: `Year "${yearStr}" appears anomalous or placeholder-like (note: some legacy MCA-derived mirrors contain placeholder years such as 9999). Please verify on mca.gov.in.`,
      });
    } else if (yearNum > currentYear) {
      warnings.push({
        field: 'Incorporation Year',
        code: yearStr,
        confidence: 'Inferred warning',
        message: `Year "${yearStr}" is later than the current year (${currentYear}). Check for a typo or verify against MCA records.`,
      });
    } else if (yearNum < 1850) {
      warnings.push({
        field: 'Incorporation Year',
        code: yearStr,
        confidence: 'Inferred warning',
        message: `Year "${yearStr}" is unusually early. This tool does not enforce an arbitrary minimum year, but please verify legacy registration records on mca.gov.in.`,
      });
    }
  }

  // 5. Company Classification Code (Positions 13–15)
  //    - Structural rule: 3 ASCII letters [A-Z]{3}.
  //    - Tier 1/2 recognized; Tier 3 & unfamiliar codes => reference warning.
  let classDecoded = null;
  if (!/^[A-Z]{3}$/.test(classCode)) {
    errors.push({
      field: 'Company Classification',
      positions: '13–15',
      value: classCode,
      reason: `Positions 13–15 must contain exactly 3 ASCII letters (A–Z), but found "${classCode}".`,
      hint: 'Check the classification code segment for digits or special characters.',
    });
  } else if (Object.prototype.hasOwnProperty.call(CLASSIFICATION_CODES, classCode)) {
    const entry = CLASSIFICATION_CODES[classCode];
    classDecoded = {
      code: classCode,
      recognized: true,
      label: entry.label,
      tier: entry.tier,
      tierLabel: entry.tierLabel,
      description: entry.description,
      sources: entry.sources,
      note: entry.note,
    };

    if (entry.tier === 3) {
      warnings.push({
        field: 'Company Classification',
        code: classCode,
        confidence: entry.tierLabel,
        message: `Classification "${classCode}" (${entry.label}) is uncertain or secondary/legacy-sourced. ${entry.note}`,
      });
    }

    // Inferred cross-field advisory: OPC was introduced under Companies Act, 2013
    if (classCode === 'OPC' && yearDecoded && yearDecoded.numeric > 0 && yearDecoded.numeric < 2014) {
      warnings.push({
        field: 'Company Classification / Year',
        code: `${classCode}-${yearStr}`,
        confidence: 'Inferred warning',
        message: `Classification "OPC" paired with year "${yearStr}": One Person Companies were introduced under the Companies Act, 2013 (effective April 1, 2014). Verify this record on mca.gov.in.`,
      });
    }
  } else {
    const hintText = CLASSIFICATION_HINTS[classCode]
      ? ` ${CLASSIFICATION_HINTS[classCode]}`
      : '';
    classDecoded = {
      code: classCode,
      recognized: false,
      label: 'Not recognized in documented reference data',
      tier: 0,
      tierLabel: 'Unrecognized',
      description: 'Not present in our Tier 1–3 classification reference data.',
      sources: [],
      note: `Classification code "${classCode}" is not recognized in our documented reference data. This does not conclusively prove it is invalid — please verify against MCA records.${hintText}`,
    };
    warnings.push({
      field: 'Company Classification',
      code: classCode,
      confidence: 'Unrecognized',
      message: classDecoded.note,
    });
  }

  // 6. ROC Registration Number (Positions 16–21)
  //    - Structural rule: exactly 6 ASCII digits.
  //    - Leading zeros preserved; '000000' is NOT rejected.
  if (!/^[0-9]{6}$/.test(rocNumber)) {
    errors.push({
      field: 'ROC Registration Number',
      positions: '16–21',
      value: rocNumber,
      reason: `Positions 16–21 must contain exactly 6 ASCII digits (0–9), but found "${rocNumber}".`,
      hint: 'Check the trailing 6-digit registration number segment.',
    });
  } else if (rocNumber === '000000') {
    info.push(
      'ROC registration number "000000" passes 6-digit structural validation (no authoritative rule forbids it here), though it is unusual — verify on mca.gov.in if unexpected.'
    );
  }

  const syntaxStatus = deriveSyntaxStatus(errors, warnings);

  // Always remind users that multi-ROC states cannot resolve exact ROC branch offline
  if (syntaxStatus !== SYNTAX_STATUS.INVALID && stateDecoded && stateDecoded.recognized) {
    info.push(
      'Specific ROC branch/city (e.g., in states with multiple ROC offices) cannot be derived from the 2-letter state code alone.'
    );
  }

  return {
    rawInput: normMeta.raw,
    normalized: value,
    wasNormalized: normMeta.wasNormalized,
    type: 'CIN',
    syntaxStatus,
    verificationStatus: VERIFICATION_STATUS.NOT_VERIFIED,
    decoded: {
      identifierType: 'CIN',
      listingStatus: listingDecoded,
      industryCode: /^[0-9]{5}$/.test(industryCode) ? industryCode : null,
      state: stateDecoded,
      incorporationYear: yearDecoded ? yearDecoded.raw : null,
      classification: classDecoded,
      rocRegistrationNumber: /^[0-9]{6}$/.test(rocNumber) ? rocNumber : null,
      segments: [
        { key: 'listing', label: 'Listing Flag', positions: '1', value: listingFlag, ok: listingFlag === 'L' || listingFlag === 'U' },
        { key: 'industry', label: 'NIC Code', positions: '2–6', value: industryCode, ok: /^[0-9]{5}$/.test(industryCode) },
        { key: 'state', label: 'State / UT', positions: '7–8', value: stateCode, ok: /^[A-Z]{2}$/.test(stateCode), warned: Boolean(stateDecoded && (!stateDecoded.recognized || stateDecoded.confidence === 'Low')) },
        { key: 'year', label: 'Year', positions: '9–12', value: yearStr, ok: /^[0-9]{4}$/.test(yearStr), warned: warnings.some((w) => w.field.includes('Year')) },
        { key: 'class', label: 'Class', positions: '13–15', value: classCode, ok: /^[A-Z]{3}$/.test(classCode), warned: Boolean(classDecoded && (!classDecoded.recognized || classDecoded.tier === 3)) },
        { key: 'roc', label: 'ROC No.', positions: '16–21', value: rocNumber, ok: /^[0-9]{6}$/.test(rocNumber) },
      ],
    },
    errors,
    warnings,
    info,
  };
}

/**
 * Validate an Indian LLPIN string (strict format: AAA-0001).
 *
 * Rules:
 *   - Exactly 8 characters total (3 uppercase ASCII letters + ASCII hyphen '-' + 4 ASCII digits).
 *   - Leading zeros in the 4-digit suffix are preserved; '0000' is NOT rejected.
 *   - Does NOT encode state, year, industry, or listing status.
 *   - Cannot distinguish domestic LLPIN from Foreign LLPIN (FLLPIN) offline.
 */
export function validateLLPIN(normalized, raw) {
  const normMeta = normalizeIdentifier(raw ?? normalized);
  const value = normalized;

  const errors = [];
  const warnings = [];
  const info = [];

  if (normMeta.hasZeroWidth) {
    errors.push({
      field: 'Encoding',
      positions: 'Various',
      value,
      reason: 'Contains invisible zero-width Unicode character(s).',
      hint: 'Re-type the LLPIN or strip hidden characters copied from PDFs/web pages.',
    });
  }

  // Detect Unicode hyphens/dashes specifically (common copy-paste pitfall)
  const unicodeDashes = findUnicodeHyphens(value);
  if (unicodeDashes.length > 0) {
    errors.push({
      field: 'Separator',
      positions: '4',
      value,
      reason: `Contains Unicode dash character ${unicodeDashes.join(', ')} instead of a standard ASCII hyphen "-".`,
      hint: `Replace with a standard keyboard hyphen (e.g., "${value.replace(/[\u2010-\u2015\u2212\uFF0D]/g, '-')}").`,
    });
  }

  if (/\s/.test(value)) {
    errors.push({
      field: 'Whitespace',
      positions: 'Internal',
      value,
      reason: 'Contains internal spaces or whitespace characters.',
      hint: 'Use the format AAA-0001 with no spaces.',
    });
  }

  // Strict missing-hyphen case (7 alphanumeric chars: AAA0001)
  if (/^[A-Z]{3}[0-9]{4}$/.test(value)) {
    errors.push({
      field: 'Separator',
      positions: '4',
      value: '(missing)',
      reason: `Missing mandatory ASCII hyphen "-" separator between the 3-letter prefix and 4-digit number.`,
      hint: `Expected strict 8-character format: "${value.slice(0, 3)}-${value.slice(3)}".`,
    });
  } else if (value.length !== 8 && unicodeDashes.length === 0) {
    errors.push({
      field: 'Length',
      positions: `1–${value.length || 1}`,
      value: `${value.length} characters`,
      reason: `Expected exactly 8 characters for an LLPIN (3 letters, hyphen "-", 4 digits), but found ${value.length}.`,
      hint: 'Format example (synthetic): AAA-0001.',
    });
  } else if (value.length === 8 && unicodeDashes.length === 0) {
    const prefix = value.slice(0, 3);
    const sep = value.slice(3, 4);
    const digits = value.slice(4, 8);

    if (!/^[A-Z]{3}$/.test(prefix)) {
      errors.push({
        field: 'Alphabetic Prefix',
        positions: '1–3',
        value: prefix,
        reason: `Positions 1–3 must be 3 ASCII letters (A–Z), but found "${prefix}".`,
        hint: 'Check the first 3 characters of the LLPIN.',
      });
    }
    if (sep !== '-') {
      errors.push({
        field: 'Separator',
        positions: '4',
        value: sep,
        reason: `Position 4 must be a standard ASCII hyphen "-", but found "${sep}".`,
        hint: 'Replace the separator at position 4 with "-".',
      });
    }
    if (!/^[0-9]{4}$/.test(digits)) {
      errors.push({
        field: 'Sequential Number',
        positions: '5–8',
        value: digits,
        reason: `Positions 5–8 must be exactly 4 ASCII digits (0–9), but found "${digits}".`,
        hint: 'Check the trailing 4 digits of the LLPIN.',
      });
    }
  }

  const isStrictMatch = /^[A-Z]{3}-[0-9]{4}$/.test(value) && !normMeta.hasZeroWidth;
  let prefixVal = null;
  let numberVal = null;

  if (isStrictMatch) {
    prefixVal = value.slice(0, 3);
    numberVal = value.slice(4, 8);

    if (numberVal === '0000') {
      info.push(
        'Sequential number "0000" passes 4-digit structural validation (no authoritative rule forbids it here), though it is unusual — verify on mca.gov.in if unexpected.'
      );
    }

    info.push(
      'LLPIN does not encode state, incorporation year, listing status, or industry code.'
    );
    info.push(
      'Syntax validation cannot distinguish a domestic LLPIN from a Foreign LLPIN (FLLPIN) or confirm active registration. Verify against MCA LLP Master Data (mca.gov.in).'
    );
  }

  const syntaxStatus = deriveSyntaxStatus(errors, warnings);

  return {
    rawInput: normMeta.raw,
    normalized: value,
    wasNormalized: normMeta.wasNormalized,
    type: 'LLPIN',
    syntaxStatus,
    verificationStatus: VERIFICATION_STATUS.NOT_VERIFIED,
    decoded: isStrictMatch
      ? {
          identifierType: 'LLPIN',
          prefix: prefixVal,
          separator: '-',
          sequenceNumber: numberVal,
          state: null, // Explicitly not encoded
          incorporationYear: null, // Explicitly not encoded
          listingStatus: null, // Explicitly not encoded
          industryCode: null, // Explicitly not encoded
          segments: [
            { key: 'prefix', label: 'Alpha Prefix', positions: '1–3', value: prefixVal, ok: true },
            { key: 'sep', label: 'Hyphen', positions: '4', value: '-', ok: true },
            { key: 'seq', label: 'Sequence No.', positions: '5–8', value: numberVal, ok: true },
          ],
        }
      : null,
    errors,
    warnings,
    info,
  };
}

/**
 * Identify and validate a single CIN or LLPIN string.
 *
 * @param {string} raw
 * @param {object} [options]
 * @returns {object} structured validation result
 */
export function validateIdentifier(raw, options = {}) {
  const normMeta = normalizeIdentifier(raw);
  const { normalized } = normMeta;

  if (!normalized) {
    return {
      rawInput: normMeta.raw,
      normalized: '',
      wasNormalized: false,
      type: 'UNKNOWN',
      syntaxStatus: SYNTAX_STATUS.INVALID,
      verificationStatus: VERIFICATION_STATUS.NOT_VERIFIED,
      decoded: null,
      errors: [
        {
          field: 'Input',
          positions: '—',
          value: '',
          reason: 'Entry is empty or contains only whitespace.',
          hint: 'Paste a 21-character CIN or an 8-character LLPIN (e.g., AAA-0001).',
        },
      ],
      warnings: [],
      info: [],
    };
  }

  // Exact shape routes first
  if (normalized.length === 21) {
    return validateCIN(normalized, raw, options);
  }
  if (/^[A-Z]{3}-[0-9]{4}$/.test(normalized) && !normMeta.hasZeroWidth) {
    return validateLLPIN(normalized, raw);
  }

  // Heuristic routing to provide targeted, helpful diagnostics
  const candidate = guessCandidateType(normalized);
  if (candidate === 'LLPIN') {
    return validateLLPIN(normalized, raw);
  }
  if (candidate === 'CIN') {
    return validateCIN(normalized, raw, options);
  }

  const errors = [];
  if (normMeta.hasZeroWidth) {
    errors.push({
      field: 'Encoding',
      positions: 'Various',
      value: normalized,
      reason: 'Contains invisible zero-width Unicode character(s).',
      hint: 'Remove hidden characters copied from PDFs or web pages.',
    });
  }

  const unicodeDashes = findUnicodeHyphens(normalized);
  if (unicodeDashes.length > 0) {
    errors.push({
      field: 'Separator',
      positions: 'Various',
      value: normalized,
      reason: `Contains Unicode dash character ${unicodeDashes.join(', ')}.`,
      hint: 'Use a standard ASCII hyphen "-" for LLPINs.',
    });
  }

  errors.push({
    field: 'Identifier Shape',
    positions: `1–${normalized.length}`,
    value: `${normalized.length} characters`,
    reason: `Does not match either a 21-character CIN or an 8-character LLPIN (AAA-0001). Received ${normalized.length} character(s).`,
    hint: 'Check for missing characters, extra punctuation, or multiple identifiers pasted on one line.',
  });

  return {
    rawInput: normMeta.raw,
    normalized,
    wasNormalized: normMeta.wasNormalized,
    type: 'UNKNOWN',
    syntaxStatus: SYNTAX_STATUS.INVALID,
    verificationStatus: VERIFICATION_STATUS.NOT_VERIFIED,
    decoded: null,
    errors,
    warnings: [],
    info: [],
  };
}

/**
 * Validate a multi-line batch of CINs/LLPINs synchronously.
 * For very large UI lists, app.js slices lines into chunks using
 * validateIdentifier() across requestAnimationFrame ticks.
 *
 * @param {string|string[]} input - Raw textarea text or array of line strings.
 * @param {object} [options]
 * @returns {{ results: object[], summary: object, blankLineCount: number, totalLines: number }}
 */
export function validateBatch(input, options = {}) {
  const lines = Array.isArray(input)
    ? input
    : String(input ?? '').split(/\r?\n/);

  const seen = new Map(); // normalized -> first 1-based lineNumber
  const results = [];
  let blankLineCount = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const lineNumber = i + 1;

    if (String(rawLine ?? '').trim().length === 0) {
      blankLineCount += 1;
      continue;
    }

    const result = validateIdentifier(rawLine, options);
    result.lineNumber = lineNumber;

    // Duplicate detection is performed on the normalized identifier string
    if (seen.has(result.normalized)) {
      result.isDuplicate = true;
      result.duplicateOfLine = seen.get(result.normalized);
    } else {
      result.isDuplicate = false;
      result.duplicateOfLine = null;
      seen.set(result.normalized, lineNumber);
    }

    results.push(result);
  }

  const summary = summarizeResults(results, {
    blankLineCount,
    totalLines: lines.length,
  });

  return {
    results,
    summary,
    blankLineCount,
    totalLines: lines.length,
  };
}

/**
 * Compute aggregate KPI metrics for a validated results array.
 */
export function summarizeResults(results, meta = {}) {
  let validStrict = 0;
  let validWithWarnings = 0;
  let invalid = 0;
  let cinCount = 0;
  let llpinCount = 0;
  let unknownCount = 0;
  let duplicateCount = 0;
  let warningEntryCount = 0;

  for (let i = 0; i < results.length; i += 1) {
    const r = results[i];
    if (r.syntaxStatus === SYNTAX_STATUS.VALID) validStrict += 1;
    else if (r.syntaxStatus === SYNTAX_STATUS.VALID_WITH_WARNINGS) validWithWarnings += 1;
    else invalid += 1;

    if (r.type === 'CIN') cinCount += 1;
    else if (r.type === 'LLPIN') llpinCount += 1;
    else unknownCount += 1;

    if (r.isDuplicate) duplicateCount += 1;
    if (r.warnings && r.warnings.length > 0) warningEntryCount += 1;
  }

  return {
    totalLines: meta.totalLines ?? results.length,
    blankLineCount: meta.blankLineCount ?? 0,
    totalProcessed: results.length,
    uniqueCount: results.length - duplicateCount,
    validStrict,
    validWithWarnings,
    validTotal: validStrict + validWithWarnings,
    invalid,
    cinCount,
    llpinCount,
    unknownCount,
    duplicateCount,
    warningEntryCount,
  };
}
