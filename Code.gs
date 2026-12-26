/**
 * Chekriyanmoochi Super League (CSL) Season 9 — Read-only Scoreboard API
 *
 * PRIVACY:
 * - Reads ONLY the "Fixtures & Results" tab (cells B3, D3, and A5:H24).
 * - Never iterates over or exposes any other tab in the spreadsheet.
 * - Never accepts tab names, cell ranges, or sheet IDs from query parameters.
 */

const SHEET_ID = '1FIuwDeusU_EQGqdm82WpnwBA2uoaNOHBv-1Z6xqAcQ0';
const TAB_NAME = 'Fixtures & Results';
const CACHE_KEY = 'csl_s9_fixtures_v1';
const CACHE_SECONDS = 10; // Short cache to absorb concurrent spectators on match day (set to 0 to disable)

/**
 * Web app GET endpoint.
 * Returns JSON: { date, ground, matches: [{ no, round, team1, goals1, goals2, team2, winner, status }] }
 */
function doGet() {
  try {
    if (CACHE_SECONDS > 0) {
      const cached = readCache_();
      if (cached) {
        return jsonResponse_(cached);
      }
    }

    const payload = buildFixturesPayload_();
    const json = JSON.stringify(payload);

    if (CACHE_SECONDS > 0) {
      writeCache_(json, CACHE_SECONDS);
    }

    return jsonResponse_(json);
  } catch (err) {
    // Log internally for the script owner only; never leak details to callers.
    console.error('CSL scoreboard error:', err && err.message ? err.message : err);
    return jsonResponse_(JSON.stringify({
      error: 'Scoreboard data is temporarily unavailable. Please try again.'
    }));
  }
}

/**
 * Optional manual check helper — run once in the Apps Script editor
 * to grant spreadsheet access and verify the JSON output.
 */
function testReadFixtures() {
  const payload = buildFixturesPayload_();
  console.log(JSON.stringify(payload, null, 2));
}

/**
 * Reads only B3, D3, and A5:H24 from the "Fixtures & Results" tab.
 */
function buildFixturesPayload_() {
  const spreadsheet = SpreadsheetApp.openById(SHEET_ID);
  const sheet = spreadsheet.getSheetByName(TAB_NAME);

  if (!sheet) {
    throw new Error('Target tab not found.');
  }

  // Use display values for B3/D3 so formatted dates do not shift across time zones.
  const date = cleanText_(sheet.getRange('B3').getDisplayValue());
  const ground = cleanText_(sheet.getRange('D3').getDisplayValue());

  // Row 4 is headers; rows 5-24 hold the 20 matches across columns A-H.
  const rows = sheet.getRange('A5:H24').getValues();
  const matches = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const no = parseMatchNo_(row[0]);
    const round = cleanText_(row[1]);
    const team1 = cleanText_(row[2]);
    const goals1 = parseGoal_(row[3]);
    const goals2 = parseGoal_(row[4]);
    const team2 = cleanText_(row[5]);
    const winner = cleanText_(row[6]);
    const status = cleanText_(row[7]) || 'Pending';

    // Skip completely empty fixture rows.
    if (no === null && !team1 && !team2) {
      continue;
    }

    matches.push({
      no: no,
      round: round,
      team1: team1,
      goals1: goals1,
      goals2: goals2,
      team2: team2,
      winner: winner,
      status: status
    });
  }

  return {
    date: date,
    ground: ground,
    matches: matches
  };
}

/**
 * Converts a goal cell to a number or null.
 * Empty cells strictly return null (never 0). Valid numeric 0 stays 0.
 */
function parseGoal_(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return null;
  }
  if (typeof value === 'number') {
    return isFinite(value) ? value : null;
  }
  const trimmed = String(value).trim();
  if (trimmed === '') {
    return null;
  }
  const num = Number(trimmed);
  return isFinite(num) ? num : null;
}

/**
 * Parses the Match number column while keeping non-numeric labels intact if used.
 */
function parseMatchNo_(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
    return null;
  }
  if (typeof value === 'number') {
    return isFinite(value) ? value : null;
  }
  const trimmed = String(value).trim();
  if (trimmed === '') {
    return null;
  }
  const num = Number(trimmed);
  return isFinite(num) ? num : trimmed;
}

/**
 * Safely trims string values without altering capitalisation.
 */
function cleanText_(value) {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value).trim();
}

function readCache_() {
  try {
    return CacheService.getScriptCache().get(CACHE_KEY);
  } catch (err) {
    return null;
  }
}

function writeCache_(json, seconds) {
  try {
    CacheService.getScriptCache().put(CACHE_KEY, json, seconds);
  } catch (err) {
    // Ignore cache write errors so fresh data is still returned.
  }
}

function jsonResponse_(jsonString) {
  return ContentService
    .createTextOutput(jsonString)
    .setMimeType(ContentService.MimeType.JSON);
}

