'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  parseEnigooTicketText,
  parseKinoArtTicketText,
  KINO_ART_KNOWN_VENUES,
  resolveKinoArtKnownVenue,
  parseTicketmasterCzTicketText,
  parseEntradioTicketText,
  resolveTicketingPortal,
  resolveTicketingCalendarId,
  addMinutesToWallClockComponents,
  formatWallClockComponentsIso,
  buildTicketAttachmentFilename,
  isTicketPdfAttachment,
  findTicketPdfAttachments,
  findKinoArtTicketPdfAttachment,
  findTicketmasterCzTicketPdfAttachment,
  resolveTicketProcessingJobs,
  TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL,
  TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL,
  TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL,
  TICKETING_PORTALS_ACTION,
  processTicketFromMessageBody,
  // ROUND 2 (debug/entradio-portal-not-supported): the ticket-file + QR-code
  // Calendar-attachment pipeline.
  extractEntradioTicketCodes,
  findEntradioTicketDownloadUrl,
  buildEntradioQrCodeUrl,
  isEntradioTicketFileResponseAcceptable,
  isEntradioQrCodeResponseAcceptable,
  entradioFileExtensionForMimeType,
  buildEntradioTicketAttachmentFilename,
  buildEntradioQrCodeFilename,
  fetchEntradioAttachments,
  TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL,
  buildTicketCalendarEventResource,
  // debug/ticketmaster-cz-order-confirm: the body-content admission gate.
  ticketmasterCzTextHasOrderDetails,
  TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL,
  // quick-260921-gj0: the FIFTH portal, Fever (hello@feverup.com).
  parseFeverTicketText,
  feverTextHasPurchaseDetails,
  findFeverTicketPdfAttachment,
  feverResolveEventYear,
  // quick-261005-orv: the SIXTH portal, Ticketportal.cz, ICS-SOURCED.
  findTicketportalCzTicketPdfAttachment,
  stripTicketportalCzSummaryDateSuffix,
  extractTicketportalCzOrderNumber,
  ticketInstantToWallClockComponents,
  buildTicketportalCzParsedTicket,
  findTicketIcsAttachments,
  processTicketFromIcsAttachment,
  TICKET_ICS_MODE_SENDERS,
  DEFAULT_EVENT_DURATION_MINUTES,
  // quick-261026-ma6: the SEVENTH portal, smsticket.cz, BODY-SOURCED with an
  // EMPTY text/plain part.
  parseSmsticketTicketText,
  smsticketTextHasPurchaseDetails,
  extractSmsticketTicketCodes,
  ticketingHtmlToPlainText,
  ticketingMessageBodyText,
  findSmsticketTicketPdfAttachment,
  // quick-261028-h1n: the EIGHTH portal, WebTicket.cz, the SECOND
  // ICS-SOURCED one (after Ticketportal.cz).
  buildWebticketParsedTicket,
  extractWebticketOrderNumberFromPdfName,
  findWebticketTicketPdfAttachment,
  TICKET_ICS_PARSED_TICKET_BUILDERS_BY_IDENTIFYING_EMAIL,
  parseWebticketOrderText,
  // quick-261029-pmx: the NINTH portal, GoOut, BODY-SOURCED from
  // schema.org EventReservation microdata in its RAW HTML.
  parseGooutTicketHtml,
  gooutHtmlHasConfirmedReservation,
  ticketingReadMicrodataItems,
  ticketingDecodeHtmlEntities,
  ticketingStripHtmlScriptStyleAndComments,
  TICKET_BODY_RAW_HTML_SENDERS,
  ticketingBodyInputForSender,
  ticketingMessageRawHtml,
  findGooutTicketPdfAttachment,
  // quick-261120-ue1: the TENTH portal, Golden Tours.
  parseGoldenToursTicketText,
  // quick-261210-w1v: the ELEVENTH portal, Colosseum/NPÚ.
  parseColosseumNpuTicketText,
  findColosseumNpuTicketPdfAttachments,
  findTicketPdfModeAttachments,
  TICKET_PDF_MODE_ATTACHMENT_FINDERS_BY_IDENTIFYING_EMAIL,
  // debug/enigoo-open-validity-no-time: the PDF/OCR PARSER CONTRACT's opt-in
  // third (raw HTML body) argument.
  TICKET_PDF_MODE_BODY_HTML_SENDERS,
  ticketingInvokePdfTextParser,
  // quick-261225-jck: the TWELFTH portal, Cinema City
  // (noreply@cinemacity.cz), BODY-SOURCED from an HTML header/value table
  // read out of its raw HTML.
  parseCinemaCityTicketHtml,
  cinemaCityHtmlHasOrderTable,
  cinemaCityFindOrderTable,
  findCinemaCityTicketPdfAttachment,
  ticketingReadLeafTables,
} = require('../src/07-action-ticketing-portals.js');

// Separately required so tests derive the real event objects from the real
// .ics fixture via the SAME parser processTicketFromIcsAttachment itself
// uses (D-01) -- never a second, test-local ICS parser.
const { parseIcs } = require('../src/05-action-ics-import.js');

// --- parseEnigooTicketText ---------------------------------------------------
//
// v0.6.0 new action (quick-260731-tix): enigoo.cz confirmation emails carry
// NO usable event data in the body — everything (event name, date/time,
// venue) is inside an attached PDF ticket, extracted via Drive's PDF-to-
// Google-Docs OCR conversion pipeline.
//
// ROUND 5 (live-test-driven, the ACTUAL root-cause rewrite): the owner's
// round-3 full-extracted-text diagnostic finally paid off with a REAL live
// failure carrying the ACTUAL raw text `Body.getText()` returns for this
// ticket — reproduced VERBATIM below (REAL_ENIGOO_LIVE_FAILURE_TEXT_SINGLE /
// _DOUBLE). It conclusively disproved the original "one field per line"
// assumption this parser was built on (the event name and date/time are
// packed onto the SAME real paragraph; the location/price/discount onto a
// DIFFERENT single real paragraph) — see src/07-action-ticketing-portals.js's
// parseEnigooTicketText JSDoc for the full incident history and the new
// pattern-anchored extraction model (date/time regex + "Cena/price" label
// as anchors, not line position).
//
// The OLDER REAL_ENIGOO_TICKET_TEXT fixture below (one field per line) is
// now known to NOT reflect the real Body.getText() output shape — it was
// originally derived from reading the source PDF via a different
// extraction mechanism, not Google's own OCR. It is kept here (not deleted)
// specifically because the new anchor-based parser is verified to ALSO
// still handle this shape correctly (the anchors don't care how many real
// lines/paragraphs the fields are spread across, as long as whitespace
// separates them) — this is a valuable "works either way" regression proof,
// not evidence this was ever the true OCR shape.

const REAL_ENIGOO_TICKET_TEXT = [
  'Letní hudební festival',
  '15.08.2026 19:00',
  'Nádvoří kulturního domu',
  'Cena/price: 290 Kč',
  'Sleva/discount:',
  'Kulturní spolek z. s., Hlavní 123, 100 00 Praha, vedená u Krajského soudu v Praze (X99999), DUZP 2.8.2026',
  'Vstupenka je osvobozena od DPH dle ustanovení § 61 písm. e) zákona o dani z přidané hodnoty',
  '24601',
].join('\n');

test('parseEnigooTicketText: a one-field-per-line fixture (the ORIGINAL, now-disproven shape assumption) still parses the event name/location/date/time correctly under the new anchor-based extraction', () => {
  // Asserts individual fields (not a full deepEqual against a literal
  // object) because this fixture's field ORDER (legal/VAT text BEFORE the
  // trailing ticket number) differs from the REAL live-failure text's
  // order (ticket number immediately after "Sleva/discount:", legal text
  // after that) -- ticketIdentifier extraction is documented to depend on
  // that real ordering (see parseEnigooTicketText's own JSDoc, Anchor 4),
  // so it is deliberately not asserted against this non-representative
  // fixture's field order.
  const parsed = parseEnigooTicketText(REAL_ENIGOO_TICKET_TEXT);
  assert.equal(parsed.eventName, 'Letní hudební festival');
  assert.equal(parsed.location, 'Nádvoří kulturního domu');
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.month, 7);
  assert.equal(parsed.day, 15);
  assert.equal(parsed.hour, 19);
  assert.equal(parsed.minute, 0);
});

test('parseEnigooTicketText: a second ticket page (same event, different trailing ticket number) parses to the SAME event name/location/date/time — proves one-event-per-purchase falls out naturally from anchoring on the FIRST date/time match (ticketIdentifier itself legitimately differs per physical page, since each page carries its own real ticket number)', () => {
  const page2Text = REAL_ENIGOO_TICKET_TEXT.replace('24601', '24600');
  const parsed1 = parseEnigooTicketText(REAL_ENIGOO_TICKET_TEXT);
  const parsed2 = parseEnigooTicketText(page2Text);
  assert.equal(parsed2.eventName, parsed1.eventName);
  assert.equal(parsed2.location, parsed1.location);
  assert.equal(parsed2.year, parsed1.year);
  assert.equal(parsed2.month, parsed1.month);
  assert.equal(parsed2.day, parsed1.day);
  assert.equal(parsed2.hour, parsed1.hour);
  assert.equal(parsed2.minute, parsed1.minute);
});

// --- OCR text modeled on a real live-failure shape (quick-260731-tix
// round 5) --------------------------------------------------------------------
//
// This models the shape `DocumentApp.getBody().getText()` actually returned
// during the round-5 investigation (identifying event/venue/purchase details
// replaced with fictional equivalents): event name + date/time packed onto
// ONE line/paragraph; location + price + discount packed onto a DIFFERENT
// single line/paragraph; the per-ticket number and the legal/VAT text each
// get their own line. This whole block repeats (except the trailing ticket
// number) for the second ticket page of the SAME purchase — proving these
// tests against both the single-occurrence text AND the full repeated text
// is what actually confirms the "one event per purchase, anchored on the
// FIRST date/time match" guarantee, not an assumption.

const REAL_ENIGOO_LIVE_FAILURE_TEXT_SINGLE = [
  'Letní hudební festival 15.08.2026 19:00 ',
  'Nádvoří kulturního domu Cena/price: 290 Kč Sleva/discount: ',
  '24601',
  'Kulturní spolek z. s., Hlavní 123, 100 00 Praha, vedená u Krajského soudu v Praze (X99999), DUZP 2.8.2026 Vstupenka je osvobozena od DPH dle ustanovení § 61 písm. e) zákona o dani z přidané hodnoty ',
].join('\n');

const REAL_ENIGOO_LIVE_FAILURE_TEXT_DOUBLE = [
  'Letní hudební festival 15.08.2026 19:00 ',
  'Nádvoří kulturního domu Cena/price: 290 Kč Sleva/discount: ',
  '24601',
  'Kulturní spolek z. s., Hlavní 123, 100 00 Praha, vedená u Krajského soudu v Praze (X99999), DUZP 2.8.2026 Vstupenka je osvobozena od DPH dle ustanovení § 61 písm. e) zákona o dani z přidané hodnoty ',
  'Letní hudební festival 15.08.2026 19:00 ',
  'Nádvoří kulturního domu Cena/price: 290 Kč Sleva/discount: ',
  '24600',
  'Kulturní spolek z. s., Hlavní 123, 100 00 Praha, vedená u Krajského soudu v Praze (X99999), DUZP 2.8.2026 Vstupenka je osvobozena od DPH dle ustanovení § 61 písm. e) zákona o dani z přidané hodnoty',
].join('\n');

test('parseEnigooTicketText: the REAL raw live-failure text (single ticket occurrence) parses correctly — event name and date/time packed on the same real line, location packed with price/discount on a different real line', () => {
  assert.deepEqual(parseEnigooTicketText(REAL_ENIGOO_LIVE_FAILURE_TEXT_SINGLE), {
    eventName: 'Letní hudební festival',
    location: 'Nádvoří kulturního domu',
    year: 2026,
    month: 7,
    day: 15,
    hour: 19,
    minute: 0,
    ticketIdentifier: '24601',
  });
});

test('parseEnigooTicketText: the REAL raw live-failure text with BOTH ticket occurrences repeated parses to the SAME event data (INCLUDING the same ticketIdentifier, "24601" not "24600") — proves the parser anchors on the FIRST date/time match and does not get confused by the text repeating', () => {
  assert.deepEqual(parseEnigooTicketText(REAL_ENIGOO_LIVE_FAILURE_TEXT_DOUBLE), parseEnigooTicketText(REAL_ENIGOO_LIVE_FAILURE_TEXT_SINGLE));
});

// --- ticketIdentifier extraction (live-test-driven, quick-260731-tix round
// 8: the DEDUP SAFETY NET's stable key) -----------------------------------
//
// The owner hit a real duplicate-event bug: processing the enigoo.cz email
// ONE time created TWO calendar events for the same purchase, and manually
// re-running against the same email added a THIRD -- there was no
// idempotency protection at all (unlike the ICS action's iCalUID-based
// Events.import, or the booking.com action's confirmationNumber tag +
// findOrTagMatchingEvent safety-net). ticketIdentifier is the first
// per-ticket number found strictly after the "Sleva/discount:" label (the
// literal anchor immediately preceding it on real tickets), giving a
// stable, already-available key for the whole purchase -- confirming it
// resolves to "24601" (the FIRST ticket page's own number), not "24600"
// (the second page's), from the real repeated-ticket-text fixture.

test('parseEnigooTicketText: ticketIdentifier resolves to "24601" (the FIRST ticket page), not "24600", from the real repeated-ticket-text fixture', () => {
  const parsed = parseEnigooTicketText(REAL_ENIGOO_LIVE_FAILURE_TEXT_DOUBLE);
  assert.equal(parsed.ticketIdentifier, '24601');
  assert.notEqual(parsed.ticketIdentifier, '24600');
});

test('parseEnigooTicketText: ticketIdentifier is null (never throws) when "Sleva/discount:" is present but no digit run follows it', () => {
  const noTicketNumberText = ['Letní hudební festival', '15.08.2026 19:00', 'Nádvoří kulturního domu Cena/price: 290 Kč Sleva/discount:'].join('\n');
  assert.equal(parseEnigooTicketText(noTicketNumberText).ticketIdentifier, null);
});

test('parseEnigooTicketText: ticketIdentifier is null (never throws) when "Sleva/discount:" is not present at all', () => {
  const noDiscountLabelText = ['Letní hudební festival', '15.08.2026 19:00', 'Nádvoří kulturního domu Cena/price: 290 Kč'].join('\n');
  assert.equal(parseEnigooTicketText(noDiscountLabelText).ticketIdentifier, null);
});

// --- separator-agnosticism (live-test-driven, quick-260731-tix round 4,
// preserved/adapted for round 5): Google Apps Script's Document Service is
// long-documented to join paragraphs with a CARRIAGE RETURN ('\r'), not a
// bare LINE FEED ('\n') — a well-known, stable Apps Script quirk. Round 4's
// specific line-array-splitting FIX has been entirely removed by the round-5
// rewrite (there is no line array left to split), but the underlying
// insight (don't assume one specific separator character) remains valid and
// is now expressed differently: every anchor regex uses `\s`/`[\s\S]`, which
// transparently absorbs `\r`, `\n`, or `\r\n` identically. These tests prove
// that separator-agnosticism survives the round-5 rewrite.

test('parseEnigooTicketText: a fixture joined with CARRIAGE RETURN (\\r), not \\n, still parses correctly (separator-agnostic anchoring)', () => {
  const crText = ['Letní hudební festival', '15.08.2026 19:00', 'Nádvoří kulturního domu Cena/price: 290 Kč Sleva/discount:'].join('\r');
  assert.deepEqual(parseEnigooTicketText(crText), {
    eventName: 'Letní hudební festival',
    location: 'Nádvoří kulturního domu',
    year: 2026,
    month: 7,
    day: 15,
    hour: 19,
    minute: 0,
    ticketIdentifier: null,
  });
});

test('parseEnigooTicketText: a fixture joined with Windows-style CRLF (\\r\\n) also parses correctly (separator-agnostic anchoring)', () => {
  const crlfText = ['Letní hudební festival', '15.08.2026 19:00', 'Nádvoří kulturního domu Cena/price: 290 Kč Sleva/discount:'].join('\r\n');
  assert.deepEqual(parseEnigooTicketText(crlfText), {
    eventName: 'Letní hudební festival',
    location: 'Nádvoří kulturního domu',
    year: 2026,
    month: 7,
    day: 15,
    hour: 19,
    minute: 0,
    ticketIdentifier: null,
  });
});

test('parseEnigooTicketText: stray blank lines around the fields do not disrupt anchor-based extraction', () => {
  const withBlankLines = ['', 'Letní hudební festival', '', '15.08.2026 19:00', '', 'Nádvoří kulturního domu Cena/price: 290 Kč Sleva/discount:', ''].join(
    '\n'
  );
  assert.deepEqual(parseEnigooTicketText(withBlankLines), {
    eventName: 'Letní hudební festival',
    location: 'Nádvoří kulturního domu',
    year: 2026,
    month: 7,
    day: 15,
    hour: 19,
    minute: 0,
    ticketIdentifier: null,
  });
});

test('parseEnigooTicketText: text with no location/"Cena/price" marker at all throws a controlled error', () => {
  assert.throws(() => parseEnigooTicketText('Letní hudební festival 15.08.2026 19:00'));
});

test('parseEnigooTicketText: text with no recognizable date/time pattern anywhere throws a controlled error', () => {
  assert.throws(() => parseEnigooTicketText('Event\nnot a date\nVenue Cena/price: 100 Kč'));
});

// --- diagnostic-on-failure: full extracted OCR text included in every thrown
// error (live-test-driven, quick-260731-tix round 3, still in effect after the
// round-5 rewrite) --------------------------------------------------------------
//
// It was THIS exact mechanism that supplied the real raw text motivating the
// round-5 rewrite above. Since this codebase's existing failure-notification
// path already emails the owner the full thrown error message on any action
// failure, including the COMPLETE extracted text in the error itself turns
// the next failure notification into the diagnostic artifact — no extra
// manual step needed. These tests prove the full raw text (not a
// truncated/excerpted snippet) is present in every throw site's message,
// regardless of which specific anchor failed to match.

test('parseEnigooTicketText: no-location-marker error includes the FULL raw extracted text (diagnostic-on-failure)', () => {
  const rawText = 'Letní hudební festival 15.08.2026 19:00';
  assert.throws(() => parseEnigooTicketText(rawText), (err) => {
    assert.ok(err.message.includes(rawText), 'error message should include the full raw extracted text');
    return true;
  });
});

test('parseEnigooTicketText: no-date/time-pattern error includes the FULL raw extracted text, not just an excerpt (diagnostic-on-failure)', () => {
  const rawText = 'Event\nnot a date\nVenue Cena/price: 100 Kč\nsome trailing OCR noise';
  assert.throws(() => parseEnigooTicketText(rawText), (err) => {
    assert.ok(err.message.includes(rawText), 'error message should include the full raw extracted text');
    return true;
  });
});

test('parseEnigooTicketText: hour-out-of-range error includes the FULL raw extracted text (diagnostic-on-failure)', () => {
  const rawText = 'Event 15.08.2026 25:00 Venue Cena/price: 100 Kč';
  assert.throws(() => parseEnigooTicketText(rawText), (err) => {
    assert.ok(err.message.includes(rawText), 'error message should include the full raw extracted text');
    assert.ok(err.message.includes('Hour out of range'), 'error message should still name the specific problem');
    return true;
  });
});

test('parseEnigooTicketText: minute-out-of-range error includes the FULL raw extracted text (diagnostic-on-failure)', () => {
  const rawText = 'Event 15.08.2026 19:75 Venue Cena/price: 100 Kč';
  assert.throws(() => parseEnigooTicketText(rawText), (err) => {
    assert.ok(err.message.includes(rawText), 'error message should include the full raw extracted text');
    assert.ok(err.message.includes('Minute out of range'), 'error message should still name the specific problem');
    return true;
  });
});

// --- resolveTicketingPortal --------------------------------------------------
//
// Mirrors resolveIcsCalendarId's per-sender lookup convention (src/05-action-
// ics-import.js) — case-insensitive match against each configured portal's
// identifyingEmail, first match in list order wins, no match returns null.

test('resolveTicketingPortal: matching sender (bare address) returns that portal entry', () => {
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: true }];
  assert.deepEqual(resolveTicketingPortal('no-reply@enigoo.cz', portals), portals[0]);
});

test('resolveTicketingPortal: matching sender with a display name ("Name <email>") still resolves', () => {
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: true }];
  assert.deepEqual(resolveTicketingPortal('Enigoo <no-reply@enigoo.cz>', portals), portals[0]);
});

test('resolveTicketingPortal: case-insensitive match', () => {
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: true }];
  assert.deepEqual(resolveTicketingPortal('NO-REPLY@ENIGOO.CZ', portals), portals[0]);
});

test('resolveTicketingPortal: no matching sender returns null', () => {
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: true }];
  assert.equal(resolveTicketingPortal('someone-else@example.com', portals), null);
});

test('resolveTicketingPortal: empty/null portals list returns null, never throws', () => {
  assert.doesNotThrow(() => {
    assert.equal(resolveTicketingPortal('no-reply@enigoo.cz', []), null);
    assert.equal(resolveTicketingPortal('no-reply@enigoo.cz', null), null);
  });
});

test('resolveTicketingPortal: multiple entries, first match in list order wins', () => {
  const portals = [
    { identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_FIRST', insertPdfIntoEvent: true },
    { identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_SECOND', insertPdfIntoEvent: false },
  ];
  assert.equal(resolveTicketingPortal('no-reply@enigoo.cz', portals).calendarId, 'CAL_FIRST');
});

// --- resolveTicketingCalendarId (live-test-driven, quick-260731-tix round 6:
// a genuine MISSING-FALLBACK bug, a distinct category from the prior three
// parsing-related rounds) --------------------------------------------------
//
// The owner hit `TypeError: Cannot read properties of null (reading
// 'getTimeZone')` live: the shipped enigoo.cz portal entry's default
// `calendarId` is `null` (the safe, unconfigured default, same as the other
// two actions' optional overrides), but this action originally read
// `portal.calendarId` DIRECTLY at every Calendar API call site, with no
// null-safety at all -- `CalendarApp.getCalendarById(null)` returns `null`,
// so `.getTimeZone()` threw. Both the ICS action (resolveIcsCalendarId) and
// the booking.com action (resolveBookingCalendarId) already fall back to
// CONFIG.calendarId (the global default) when their own action/portal-level
// override is null -- this is the same established two-tier resolution
// pattern, applied here for the first time. Mirrors
// test/calendar-routing.test.js's own resolveBookingCalendarId test suite
// shape exactly.

test('resolveTicketingCalendarId: portal override set -> used', () => {
  assert.equal(resolveTicketingCalendarId({ calendarId: 'PORTAL_CAL' }, 'DEFAULT_CAL'), 'PORTAL_CAL');
});

test('resolveTicketingCalendarId: portal override unset (null) -> global default used (the real live bug this fixes)', () => {
  assert.equal(resolveTicketingCalendarId({ calendarId: null }, 'DEFAULT_CAL'), 'DEFAULT_CAL');
});

test('resolveTicketingCalendarId: portal override key missing entirely -> global default used', () => {
  assert.equal(resolveTicketingCalendarId({}, 'DEFAULT_CAL'), 'DEFAULT_CAL');
});

test('resolveTicketingCalendarId: shipped default enigoo.cz portal entry (calendarId: null) resolves to the global default, reproducing the real live bug scenario', () => {
  const { TICKETING_PORTALS_ACTION_CONFIG } = require('../src/07-action-cfg-ticketing-portals.js');
  const shippedPortal = TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals[0];
  assert.equal(shippedPortal.calendarId, null);
  assert.equal(resolveTicketingCalendarId(shippedPortal, 'DEFAULT_CAL'), 'DEFAULT_CAL');
});

// --- addMinutesToWallClockComponents (default-duration-when-no-end-time) ---
//
// The enigoo.cz ticket has no explicit end time, only a start
// (15.08.2026 19:00) — a sensible fixed default duration (2 hours) is added
// to compute the event's end. Documented as a per-portal-parser concern: a
// future portal whose PDF DOES include an end time should use it instead of
// this default.

test('addMinutesToWallClockComponents: 19:00 + 120 minutes (2-hour default) -> 21:00, same day', () => {
  assert.deepEqual(
    addMinutesToWallClockComponents({ year: 2026, month: 7, day: 15, hour: 19, minute: 0 }, 120),
    { year: 2026, month: 7, day: 15, hour: 21, minute: 0 }
  );
});

test('addMinutesToWallClockComponents: day rollover (23:30 + 120 minutes -> next day 01:30)', () => {
  assert.deepEqual(
    addMinutesToWallClockComponents({ year: 2026, month: 7, day: 15, hour: 23, minute: 30 }, 120),
    { year: 2026, month: 7, day: 16, hour: 1, minute: 30 }
  );
});

test('addMinutesToWallClockComponents: month rollover (31 Jan + a day-plus of minutes -> 1 Feb)', () => {
  assert.deepEqual(
    addMinutesToWallClockComponents({ year: 2026, month: 0, day: 31, hour: 23, minute: 0 }, 120),
    { year: 2026, month: 1, day: 1, hour: 1, minute: 0 }
  );
});

// --- formatWallClockComponentsIso -------------------------------------------

test('formatWallClockComponentsIso: formats zero-padded, no trailing Z or timezone offset', () => {
  assert.equal(
    formatWallClockComponentsIso({ year: 2026, month: 7, day: 15, hour: 19, minute: 0 }),
    '2026-08-15T19:00:00'
  );
});

test('formatWallClockComponentsIso: single-digit month/day/hour/minute are zero-padded', () => {
  assert.equal(
    formatWallClockComponentsIso({ year: 2026, month: 0, day: 1, hour: 1, minute: 5 }),
    '2026-01-01T01:05:00'
  );
});

// --- resolveTicketProcessingJobs (live-test-driven, quick-260731-tix round
// 8, CORRECTED in round 9) --------------------------------------------------
//
// The owner hit a real live bug: processing the enigoo.cz email ONE time
// created TWO calendar events for the same purchase. Round 8 claimed the
// real enigoo.cz email attaches its 2-ticket purchase as TWO SEPARATE PDF
// FILES and "fixed" this by processing only the FIRST qualifying PDF
// attachment per message. That claim was WRONG -- round 9 independently
// re-parsed the REAL raw .eml's actual MIME structure and confirmed exactly
// ONE application/pdf part (one PDF, 2 internal pages, not two file
// attachments). The "select only the first attachment" restriction has been
// REMOVED: it never addressed the real bug (there was only ever one
// attachment for this email) and would have silently dropped every
// attachment after the first for a legitimate FUTURE portal that emails
// multiple DIFFERENT purchases as separate PDFs in one message. These tests
// now prove resolveTicketProcessingJobs produces ONE JOB PER QUALIFYING PDF
// ATTACHMENT (its original, correct behavior) -- the actual duplicate-event
// protection for the SAME purchase comes entirely from the DEDUP SAFETY NET
// (ticketIdentifier tag + findTicketEventByIdentifier, kept unchanged from
// round 8, tested separately above), not from restricting which attachments
// get processed here.

function fakeAttachment(name, contentType) {
  return {
    getName: function () {
      return name;
    },
    getContentType: function () {
      return contentType || '';
    },
  };
}

// `plainBody` was added by debug/ticketmaster-cz-order-confirm: before that
// fix this fake could not express body content AT ALL, which is precisely why
// the envelope-only admission gate went unnoticed (see that session's "why no
// gate caught it"). It defaults to '' rather than being required, so a portal
// with no registered body-content detector is unaffected.
//
// `receivedDate` (quick-260921-gj0) is an OPTIONAL fourth parameter exposed
// as `getDate()`, added because processTicketFromMessageBody now passes the
// message's own received date through to the registered body parser (D-07,
// Fever's year-inference source). Defaults to `undefined` -- a caller that
// never invokes processTicketFromMessageBody through this fake is unaffected.
//
// `subject` (quick-260921-gj0 round 2, D-27) is an OPTIONAL fifth parameter
// exposed as `getSubject()`, added because processTicketFromMessageBody now
// ALSO passes the message's own subject through to the registered body
// parser (D-25, Fever's primary event-name source). Same reasoning as
// `receivedDate` above: defaults to `undefined`, inert for any caller that
// never invokes processTicketFromMessageBody through this fake.
function fakeMessage(fromHeader, attachments, plainBody, receivedDate, subject) {
  return {
    getFrom: function () {
      return fromHeader;
    },
    getAttachments: function () {
      return attachments || [];
    },
    getPlainBody: function () {
      return plainBody || '';
    },
    getDate: function () {
      return receivedDate;
    },
    getSubject: function () {
      return subject;
    },
  };
}

test('isTicketPdfAttachment: matches by .pdf name extension (case-insensitive)', () => {
  assert.equal(isTicketPdfAttachment(fakeAttachment('tickets-3676-.PDF', 'application/octet-stream')), true);
});

test('isTicketPdfAttachment: matches by application/pdf content-type even without a .pdf name', () => {
  assert.equal(isTicketPdfAttachment(fakeAttachment('attachment.bin', 'application/pdf')), true);
});

test('isTicketPdfAttachment: a non-PDF attachment (neither name nor content-type) does not match', () => {
  assert.equal(isTicketPdfAttachment(fakeAttachment('image.png', 'image/png')), false);
});

test('findTicketPdfAttachments: returns every qualifying PDF attachment on a message, in source order', () => {
  const pdf1 = fakeAttachment('tickets-3676-a.pdf', 'application/pdf');
  const pdf2 = fakeAttachment('tickets-3676-b.pdf', 'application/pdf');
  const image = fakeAttachment('logo.png', 'image/png');
  const message = fakeMessage('no-reply@enigoo.cz', [image, pdf1, pdf2]);
  assert.deepEqual(findTicketPdfAttachments(message), [pdf1, pdf2]);
});

test('resolveTicketProcessingJobs: the REAL enigoo.cz scenario (a message with exactly ONE qualifying PDF attachment) produces exactly one job', () => {
  const pdf = fakeAttachment('tickets-3676-.pdf', 'application/pdf');
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: true }];
  const message = fakeMessage('no-reply@enigoo.cz', [pdf]);

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].attachment, pdf);
  assert.equal(jobs[0].portal, portals[0]);
});

test('resolveTicketProcessingJobs: a message with TWO qualifying PDF attachments (a hypothetical legitimate multi-purchase email) produces TWO jobs, not one -- corrected in round 9, this is no longer silently collapsed to the first attachment only', () => {
  const pdf1 = fakeAttachment('tickets-concert-a.pdf', 'application/pdf');
  const pdf2 = fakeAttachment('tickets-concert-b.pdf', 'application/pdf');
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: true }];
  const message = fakeMessage('no-reply@enigoo.cz', [pdf1, pdf2]);

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].attachment, pdf1);
  assert.equal(jobs[0].portal, portals[0]);
  assert.equal(jobs[1].attachment, pdf2);
  assert.equal(jobs[1].portal, portals[0]);
});

test('resolveTicketProcessingJobs: multiple messages on a thread each contribute jobs for their own qualifying attachments', () => {
  const pdf1a = fakeAttachment('tickets-a-1.pdf', 'application/pdf');
  const pdf1b = fakeAttachment('tickets-a-2.pdf', 'application/pdf');
  const pdf2 = fakeAttachment('tickets-b.pdf', 'application/pdf');
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false }];
  const message1 = fakeMessage('no-reply@enigoo.cz', [pdf1a, pdf1b]);
  const message2 = fakeMessage('no-reply@enigoo.cz', [pdf2]);

  const jobs = resolveTicketProcessingJobs([message1, message2], portals);

  assert.equal(jobs.length, 3);
  assert.equal(jobs[0].attachment, pdf1a);
  assert.equal(jobs[1].attachment, pdf1b);
  assert.equal(jobs[2].attachment, pdf2);
});

test('resolveTicketProcessingJobs: a message whose sender does not resolve to any configured portal contributes no job', () => {
  const pdf = fakeAttachment('tickets.pdf', 'application/pdf');
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false }];
  const message = fakeMessage('someone-else@example.com', [pdf]);

  assert.deepEqual(resolveTicketProcessingJobs([message], portals), []);
});

test('resolveTicketProcessingJobs: a message that resolves to a portal but carries no qualifying PDF attachment contributes no job', () => {
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false }];
  const message = fakeMessage('no-reply@enigoo.cz', [fakeAttachment('image.png', 'image/png')]);

  assert.deepEqual(resolveTicketProcessingJobs([message], portals), []);
});

test('resolveTicketProcessingJobs: empty/null messages list returns an empty jobs array, never throws', () => {
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false }];
  assert.deepEqual(resolveTicketProcessingJobs([], portals), []);
  assert.deepEqual(resolveTicketProcessingJobs(null, portals), []);
});

// --- parseKinoArtTicketText (quick-260731-kar: the SECOND, BODY-SOURCED
// processing mode) ------------------------------------------------------------
//
// Kino Art (kinoart.cz, a Czech cinema) is a genuinely different processing
// mode than enigoo.cz: its event data (movie, venue, date/time) comes
// entirely from the email BODY (message.getPlainBody()), never a PDF.
// Fixture below (HTML stripped to plain text, modeled on the real shape
// with the customer name/movie title/order number replaced by fictional
// equivalents) is a 2-seat, 1-purchase confirmation -- same "one event per
// purchase" rule as every other portal. The date format (`7. 8. 2026
// 17:45` -- no leading zeros, dot-space separated) is DIFFERENT from
// enigoo.cz's zero-padded no-space `15.08.2026`, hence its own distinct
// regex.

const REAL_KINO_ART_BODY_TEXT =
  'Potvrzení objednávky Potvrzení objednávky č. 900142 Informace Zákazník: Jan Novák Úhrada: Comgate Doručení: Elektronicky Prodejní místa Kino Art Položky Název Místo Datum a čas Umístění Cena Tajný ostrov Cihlářská - Malý sál 7. 8. 2026 17:45 pátek 4 / 2 150 Kč (1x Plná cena) Tajný ostrov Cihlářská - Malý sál 7. 8. 2026 17:45 pátek 4 / 1 150 Kč (1x Plná cena) Cena celkem 300 Kč Tento email není vstupenka.';

test('parseKinoArtTicketText: extracts the correct movie name/venue/date-time/ticketIdentifier from the real body text', () => {
  assert.deepEqual(parseKinoArtTicketText(REAL_KINO_ART_BODY_TEXT), {
    eventName: 'Tajný ostrov',
    location: 'Cihlářská - Malý sál',
    year: 2026,
    month: 7,
    day: 7,
    hour: 17,
    minute: 45,
    ticketIdentifier: '900142',
  });
});

test('parseKinoArtTicketText: the date-format regex correctly handles "7. 8. 2026 17:45" -- day 7, month 7 zero-indexed (August), year 2026, hour 17, minute 45', () => {
  const parsed = parseKinoArtTicketText(REAL_KINO_ART_BODY_TEXT);
  assert.equal(parsed.day, 7);
  assert.equal(parsed.month, 7);
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.hour, 17);
  assert.equal(parsed.minute, 45);
});

test('parseKinoArtTicketText: text with no date/time pattern anywhere throws a controlled error', () => {
  assert.throws(() => parseKinoArtTicketText('Potvrzení objednávky č. 900142 no date here Cena Movie Cihlářská - Malý sál'));
});

test('parseKinoArtTicketText: text with no recognizable venue string throws a controlled error', () => {
  assert.throws(() => parseKinoArtTicketText('Potvrzení objednávky č. 900142 Cena Movie A Different Venue 7. 8. 2026 17:45'));
});

test('parseKinoArtTicketText: ticketIdentifier is null (never throws) when the order confirmation number is not present', () => {
  const noOrderNumberText = 'Cena Tajný ostrov Cihlářská - Malý sál 7. 8. 2026 17:45 pátek';
  const parsed = parseKinoArtTicketText(noOrderNumberText);
  assert.equal(parsed.ticketIdentifier, null);
  assert.equal(parsed.eventName, 'Tajný ostrov');
});

test('parseKinoArtTicketText: no-date/time-pattern error includes the FULL raw extracted text (diagnostic-on-failure, same convention as parseEnigooTicketText)', () => {
  const rawText = 'Potvrzení objednávky č. 900142 no date here Cena Movie Cihlářská - Malý sál';
  assert.throws(
    () => parseKinoArtTicketText(rawText),
    (err) => {
      assert.ok(err.message.includes(rawText), 'error message should include the full raw extracted text');
      return true;
    }
  );
});

// REAL_KINO_ART_BODY_TEXT_WITH_BULLET_MARKERS (live-test-driven,
// quick-260731-kar round 3): the REAL message.getPlainBody() output Gmail
// actually produced for this email, observed live -- prefixes each data
// ROW with a literal "* " bullet-list marker (Gmail's real HTML-list-item
// plain-text rendering), which the hand-decoded REAL_KINO_ART_BODY_TEXT
// fixture above (a naive tag-strip approximation, not Gmail's actual
// conversion) did NOT reproduce -- same category of surprise as the
// enigoo.cz Body.getText() paragraph-separator lesson. Only the ROW START
// (immediately after the "Cena" column header, and again before the
// second repeated row) carries the marker -- the venue string
// ("Cihlářská - Malý sál", mid-row) does NOT, confirmed against the real
// observed value the owner/coordinator reported.
const REAL_KINO_ART_BODY_TEXT_WITH_BULLET_MARKERS =
  'Potvrzení objednávky Potvrzení objednávky č. 900142 Informace Zákazník: Jan Novák Úhrada: Comgate Doručení: Elektronicky Prodejní místa Kino Art Položky Název Místo Datum a čas Umístění Cena * Tajný ostrov Cihlářská - Malý sál 7. 8. 2026 17:45 pátek 4 / 2 150 Kč (1x Plná cena) * Tajný ostrov Cihlářská - Malý sál 7. 8. 2026 17:45 pátek 4 / 1 150 Kč (1x Plná cena) Cena celkem 300 Kč Tento email není vstupenka.';

test('parseKinoArtTicketText: strips a leading "* " bullet-list marker Gmail\'s real getPlainBody() rendering adds to the event name row', () => {
  const parsed = parseKinoArtTicketText(REAL_KINO_ART_BODY_TEXT_WITH_BULLET_MARKERS);
  assert.equal(parsed.eventName, 'Tajný ostrov');
});

test('parseKinoArtTicketText: the bullet-marker strip does not affect the venue/date-time/ticketIdentifier fields', () => {
  const parsed = parseKinoArtTicketText(REAL_KINO_ART_BODY_TEXT_WITH_BULLET_MARKERS);
  assert.equal(parsed.location, 'Cihlářská - Malý sál');
  assert.equal(parsed.day, 7);
  assert.equal(parsed.month, 7);
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.hour, 17);
  assert.equal(parsed.minute, 45);
  assert.equal(parsed.ticketIdentifier, '900142');
});

// TICKET IDENTIFIER ROW-BOUNDARY MARKER (live-test-driven, quick-260731-kar
// round 4): a real live Kino Art attachment rename with insertPdfIntoEvent
// on came out as "Tajný ostrov - 2026-08-07 - null.pdf" -- the real
// order number (900142) failed to extract. Traced precisely: (1) the
// filename-builder call sites in BOTH processTicketPdfAttachment and
// processTicketFromMessageBody already pass parsedTicket.ticketIdentifier
// directly -- no threading/scoping bug (confirmed by direct code
// inspection, ruling out the coordinator's initial "variable scoping"
// hypothesis). (2) Independently re-decoded the real raw .eml's HTML
// (D:\download\KinoArtBrno.eml) around the order-number text and found the
// headline ("Potvrzení objednávky") and the order number ("č. 900142") sit
// in TWO SEPARATE <tr> table rows, not one contiguous block -- the exact
// same row-boundary structure round 3 already proved Gmail's real
// getPlainBody() renders with an inserted "* " marker (see the event-name
// bullet-marker fix above). The original ticketIdentifierMatch regex
// required "Potvrzení objednávky č." to be one CONTIGUOUS phrase separated
// only by whitespace -- an inserted "* " marker at this row boundary would
// have broken that literal match entirely, silently falling back to
// ticketIdentifier: null (this anchor is deliberately optional/never-
// throwing, so the parse otherwise succeeded with everything else intact,
// exactly matching the observed symptom). Fixed by tolerating the SAME
// noise (whitespace and/or a literal asterisk) between "objednávky" and
// "č." that round 3 already proved is real, observed Gmail rendering
// behavior -- not a new, unverified guess.
test('parseKinoArtTicketText: extracts the ticketIdentifier even when Gmail\'s real getPlainBody() rendering inserts a "* " row-boundary marker between "Potvrzení objednávky" and "č."', () => {
  const textWithMarkerBeforeOrderNumber =
    'Potvrzení objednávky Potvrzení objednávky * č. 900142 Informace Zákazník: Jan Novák Úhrada: Comgate Doručení: Elektronicky Prodejní místa Kino Art Položky Název Místo Datum a čas Umístění Cena * Tajný ostrov Cihlářská - Malý sál 7. 8. 2026 17:45 pátek 4 / 2 150 Kč (1x Plná cena) Cena celkem 150 Kč Tento email není vstupenka.';
  const parsed = parseKinoArtTicketText(textWithMarkerBeforeOrderNumber);
  assert.equal(parsed.ticketIdentifier, '900142');
  assert.equal(parsed.eventName, 'Tajný ostrov');
});

test('parseKinoArtTicketText: ticketIdentifier extraction is still correct with no marker present at all (regression guard for the original, unmarked fixture)', () => {
  const parsed = parseKinoArtTicketText(REAL_KINO_ART_BODY_TEXT);
  assert.equal(parsed.ticketIdentifier, '900142');
});

// --- MULTIPLE HALLS (debug/kino-art-venue-not-recognized) --------------------
//
// Live failure, 2026-09-21: order č. 673908 threw "Unrecognized Kino Art
// ticket text: known venue string not found" and was labeled failed with no
// retry. Kino Art is ONE cinema at ONE address with MULTIPLE halls ("více
// sálů"); every order until now happened to be in Malý sál, so
// KINO_ART_KNOWN_VENUE was written as a SINGLE string. The first order in
// Velký sál therefore failed the recognition gate outright -- an unhandled
// class, not a regression. The constant's own comment had already flagged
// this exact scope limitation ("if Kino Art ever uses a different hall, this
// needs generalizing THEN, with real data, not guessed now"); this is that
// day, with that real data.
//
// FIXTURE PROVENANCE: taken from the real failing email, TWO independent
// ways, which agree -- (a) the verbatim getPlainBody() text Gmail produced,
// quoted back in the owner's own failure-notification email, which is what
// fixes the line breaks and the "*bold*" markers below; and (b) a code-point
// dump of the venue cell in the raw base64 HTML part of
// D:\download\Potvrzení objednávky.eml, which proves the separator is a plain
// ASCII hyphen-minus (U+002D) between ordinary U+0020 spaces -- NOT an en-dash
// and NOT a non-breaking space. That is why a literal allowlist entry is
// sufficient here and no Unicode/whitespace normalization is warranted.
// Only the customer name is fictionalized (as in REAL_KINO_ART_BODY_TEXT
// above); it is load-bearing for no anchor. The event name, hall, date,
// order number and row layout are the real ones.
const REAL_KINO_ART_VELKY_SAL_BODY_TEXT = [
  'Potvrzení objednávky',
  '',
  'Potvrzení objednávky',
  '*č. 673908*',
  'Informace',
  'Zákazník: *Jan Novák*',
  'Úhrada: *Comgate*',
  'Doručení: *Elektronicky*',
  'Položky',
  '*Název* *Místo* *Datum a čas* *Umístění* *Cena*',
  'V srdci divočiny Cihlářská - Velký sál 25. 9. 2026 20:30',
  'pátek 10 / 11 170 Kč',
  '(1x Plná cena)',
  'V srdci divočiny Cihlářská - Velký sál 25. 9. 2026 20:30',
  'pátek 10 / 12 170 Kč',
  '(1x Plná cena)',
  '*Cena celkem* 340 Kč',
  '*Tento email není vstupenka.*',
].join('\n');

// THE LOAD-BEARING TEST: the exact email that failed in production must now
// parse completely and correctly. Asserted as a whole-object deepEqual rather
// than field-by-field, so a fix that recognizes the hall but mis-bounds the
// event name (the real risk, since the venue string doubles as the event
// name's right-hand anchor) cannot pass.
test('parseKinoArtTicketText: parses the real "Cihlářská - Velký sál" order (č. 673908) that failed in production -- a DIFFERENT hall at the same cinema', () => {
  assert.deepEqual(parseKinoArtTicketText(REAL_KINO_ART_VELKY_SAL_BODY_TEXT), {
    eventName: 'V srdci divočiny',
    location: 'Cihlářská - Velký sál',
    year: 2026,
    month: 8,
    day: 25,
    hour: 20,
    minute: 30,
    ticketIdentifier: '673908',
  });
});

// The anti-swap guard. The one-character "fix" for this bug is to change the
// constant from Malý to Velký, which would parse č. 673908 and break every
// order that came before it. Pinning BOTH halls in the same run is what makes
// that shortcut impossible.
test('parseKinoArtTicketText: BOTH halls are recognized -- adding Velký sál did not displace Malý sál', () => {
  assert.equal(parseKinoArtTicketText(REAL_KINO_ART_BODY_TEXT).location, 'Cihlářská - Malý sál');
  assert.equal(parseKinoArtTicketText(REAL_KINO_ART_VELKY_SAL_BODY_TEXT).location, 'Cihlářská - Velký sál');
});

// location must be the hall that ACTUALLY matched, never a hardcoded constant.
// Pre-fix, `location` was assigned the single known-venue constant directly,
// so this distinction did not exist and could be silently reintroduced.
test('parseKinoArtTicketText: location is the hall that actually matched the text, not a fixed constant', () => {
  const parsed = parseKinoArtTicketText(REAL_KINO_ART_VELKY_SAL_BODY_TEXT);
  assert.equal(parsed.location, 'Cihlářská - Velký sál');
  assert.notEqual(parsed.location, 'Cihlářská - Malý sál');
  assert.ok(REAL_KINO_ART_VELKY_SAL_BODY_TEXT.includes(parsed.location), 'the returned location must be a literal substring of the input text');
});

// EARLIEST-OCCURRENCE, not array-order. These two tests are a matched pair and
// only mean something together: the same two halls appear in both, in opposite
// textual orders. A resolver written as `KNOWN_VENUES.find(v => text.includes(v))`
// returns the array's first entry in BOTH cases and so passes one and fails the
// other. This is what keeps the event-name boundary correct when a purchase
// spans halls.
test('parseKinoArtTicketText: with two known halls present, the EARLIEST one in the text bounds the event name (Malý first)', () => {
  const twoHalls =
    'Potvrzení objednávky č. 111111 Položky Název Místo Datum a čas Umístění Cena * Film A Cihlářská - Malý sál 7. 8. 2026 17:45 pátek 4 / 2 150 Kč * Film B Cihlářská - Velký sál 8. 8. 2026 19:00 sobota 10 / 1 170 Kč Cena celkem 320 Kč';
  const parsed = parseKinoArtTicketText(twoHalls);
  assert.equal(parsed.location, 'Cihlářská - Malý sál');
  assert.equal(parsed.eventName, 'Film A');
});

test('parseKinoArtTicketText: with two known halls present, the EARLIEST one in the text bounds the event name (Velký first -- proves it is not array order)', () => {
  const twoHalls =
    'Potvrzení objednávky č. 222222 Položky Název Místo Datum a čas Umístění Cena * Film B Cihlářská - Velký sál 8. 8. 2026 19:00 sobota 10 / 1 170 Kč * Film A Cihlářská - Malý sál 7. 8. 2026 17:45 pátek 4 / 2 150 Kč Cena celkem 320 Kč';
  const parsed = parseKinoArtTicketText(twoHalls);
  assert.equal(parsed.location, 'Cihlářská - Velký sál');
  assert.equal(parsed.eventName, 'Film B');
});

// THE GATE MUST STILL FAIL CLOSED. Widening an allowlist invites deleting it.
// Unlike the teamio case -- where a throw was being misused to mean "not
// applicable" -- this throw is a genuine failure: with no locatable hall there
// is no right-hand boundary for the event name, so there is nothing safe to
// return. An unknown hall must keep surfacing loudly rather than guessing.
test('parseKinoArtTicketText: an UNRECOGNIZED hall still throws -- widening the allowlist did not remove the gate', () => {
  assert.throws(
    () =>
      parseKinoArtTicketText(
        'Potvrzení objednávky č. 333333 Cena * Film C Cihlářská - Neznámý sál 7. 8. 2026 17:45 pátek'
      ),
    /known venue string not found/
  );
});

test('parseKinoArtTicketText: a completely foreign venue still throws (the original negative case, unchanged)', () => {
  assert.throws(() => parseKinoArtTicketText('Potvrzení objednávky č. 900142 Cena Movie A Different Venue 7. 8. 2026 17:45'));
});

// Case sensitivity is DELIBERATE and pinned. The parser matches halls with a
// literal indexOf; Gmail does not case-fold body text, so a lowercase variant
// means the text did not come from where we think it did. Pinning this stops a
// future "just make it case-insensitive" from being mistaken for a free
// robustness win -- it would widen the event-name anchor's match surface.
test('parseKinoArtTicketText: hall matching is case-SENSITIVE (a lowercased hall is not recognized)', () => {
  assert.throws(
    () => parseKinoArtTicketText('Potvrzení objednávky č. 444444 Cena * Film D cihlářská - velký sál 7. 8. 2026 17:45 pátek'),
    /known venue string not found/
  );
});

// Diacritics are load-bearing. "Velky sal" is how the hall appears once a
// transport layer has stripped Czech accents -- which is exactly how the
// failure arrived in the owner's notification. If a stripped form ever parses,
// the fixture above is not testing the real byte sequence.
test('parseKinoArtTicketText: a diacritic-stripped hall ("Cihlarska - Velky sal") is NOT recognized -- the allowlist entries are the real accented strings', () => {
  assert.throws(
    () => parseKinoArtTicketText('Potvrzení objednávky č. 555555 Cena * Film E Cihlarska - Velky sal 7. 8. 2026 17:45 pátek'),
    /known venue string not found/
  );
});

// Gmail's real rendering inserts "* " row markers (rounds 3 and 4 proved this
// for Malý sál). The new hall must inherit that tolerance rather than
// re-discover it in production.
test('parseKinoArtTicketText: the "* " bullet-marker strip works for Velký sál too, not just the hall it was originally written against', () => {
  const withMarkers =
    'Potvrzení objednávky Potvrzení objednávky * č. 673908 Informace Zákazník: Jan Novák Úhrada: Comgate Doručení: Elektronicky Položky Název Místo Datum a čas Umístění Cena * V srdci divočiny Cihlářská - Velký sál 25. 9. 2026 20:30 pátek 10 / 11 170 Kč (1x Plná cena) Cena celkem 170 Kč Tento email není vstupenka.';
  assert.deepEqual(parseKinoArtTicketText(withMarkers), {
    eventName: 'V srdci divočiny',
    location: 'Cihlářská - Velký sál',
    year: 2026,
    month: 8,
    day: 25,
    hour: 20,
    minute: 30,
    ticketIdentifier: '673908',
  });
});

// --- KINO_ART_KNOWN_VENUES: structural guards --------------------------------

test('KINO_ART_KNOWN_VENUES: is a non-empty array of strings containing both observed halls', () => {
  assert.ok(Array.isArray(KINO_ART_KNOWN_VENUES), 'must be an array, not a scalar string (that shape WAS the bug)');
  assert.ok(KINO_ART_KNOWN_VENUES.length >= 2);
  KINO_ART_KNOWN_VENUES.forEach(function (venue) {
    assert.equal(typeof venue, 'string');
    assert.notEqual(venue.trim(), '');
  });
  assert.ok(KINO_ART_KNOWN_VENUES.includes('Cihlářská - Malý sál'));
  assert.ok(KINO_ART_KNOWN_VENUES.includes('Cihlářská - Velký sál'));
});

// An empty string in the list would match at index 0 of ANY text, recognizing
// every email and slicing the event name to nothing. A whitespace-padded entry
// would silently never match. Both are the plausible ways a future hall gets
// added wrong, so the list's own shape is asserted rather than trusted.
test('KINO_ART_KNOWN_VENUES: no entry is empty or whitespace-padded (an empty entry would match every text at index 0)', () => {
  KINO_ART_KNOWN_VENUES.forEach(function (venue) {
    assert.notEqual(venue, '');
    assert.equal(venue, venue.trim());
  });
});

test('KINO_ART_KNOWN_VENUES: entries are unique', () => {
  assert.equal(new Set(KINO_ART_KNOWN_VENUES).size, KINO_ART_KNOWN_VENUES.length);
});

// Every listed hall must actually be usable by the parser -- a list entry that
// the parser cannot resolve is decoration. Driven through the public parser,
// not the internal resolver, so this stays true however the lookup is written.
test('KINO_ART_KNOWN_VENUES: EVERY listed hall is genuinely recognized by the parser and returned verbatim as the location', () => {
  KINO_ART_KNOWN_VENUES.forEach(function (venue) {
    const text = 'Potvrzení objednávky č. 999999 Položky Cena * Nějaký film ' + venue + ' 1. 2. 2027 10:15 pondělí 1 / 1 100 Kč';
    const parsed = parseKinoArtTicketText(text);
    assert.equal(parsed.location, venue, 'hall "' + venue + '" is in the list but the parser does not resolve it');
    assert.equal(parsed.eventName, 'Nějaký film', 'hall "' + venue + '" resolves but mis-bounds the event name');
  });
});

// Self-diagnosing failure. When hall #3 appears, the owner's notification
// email should say which halls ARE known, so the next incident is triaged from
// the notification alone instead of a source dive.
test('parseKinoArtTicketText: the unknown-hall error names the halls that ARE known (so the next new hall is diagnosable from the notification alone)', () => {
  assert.throws(
    () => parseKinoArtTicketText('Potvrzení objednávky č. 666666 Cena * Film F Cihlářská - Neznámý sál 7. 8. 2026 17:45 pátek'),
    (err) => {
      KINO_ART_KNOWN_VENUES.forEach(function (venue) {
        assert.ok(err.message.includes(venue), 'error message should name the known hall "' + venue + '"');
      });
      return true;
    }
  );
});

// --- resolveKinoArtKnownVenue: the lookup itself -----------------------------

test('resolveKinoArtKnownVenue: returns {venue, index} for the hall present in the text, and null when none is', () => {
  const text = 'Cena * Film Cihlářská - Velký sál 1. 2. 2027 10:15';
  const found = resolveKinoArtKnownVenue(text);
  assert.equal(found.venue, 'Cihlářská - Velký sál');
  assert.equal(found.index, text.indexOf('Cihlářská - Velký sál'));
  assert.equal(resolveKinoArtKnownVenue('Cena * Film Somewhere Else 1. 2. 2027 10:15'), null);
});

test('resolveKinoArtKnownVenue: defaults to KINO_ART_KNOWN_VENUES when no list is injected (production calls it with one argument)', () => {
  KINO_ART_KNOWN_VENUES.forEach(function (venue) {
    assert.equal(resolveKinoArtKnownVenue('... ' + venue + ' ...').venue, venue);
  });
});

// The longest-wins tie-break cannot be reached with the real hall list
// (neither entry is a prefix of the other), so it is exercised through the
// injection seam with a deliberately OVERLAPPING list -- the shape the next
// hall plausibly takes. Without this, that branch is unverifiable speculation.
test('resolveKinoArtKnownVenue: at the SAME index the LONGEST hall wins (overlapping-name tie-break, via the injected list)', () => {
  const overlapping = ['Cihlářská - Velký sál', 'Cihlářská - Velký sál balkon'];
  const text = 'Cena * Film Cihlářská - Velký sál balkon 1. 2. 2027 10:15';
  assert.equal(resolveKinoArtKnownVenue(text, overlapping).venue, 'Cihlářská - Velký sál balkon');
  // Order in the list must not change the answer.
  assert.equal(resolveKinoArtKnownVenue(text, overlapping.slice().reverse()).venue, 'Cihlářská - Velký sál balkon');
});

test('resolveKinoArtKnownVenue: an empty-string entry is skipped, never matched at index 0 against every text', () => {
  assert.equal(resolveKinoArtKnownVenue('Cena * Film Somewhere Else 1. 2. 2027 10:15', ['']), null);
  const text = 'Cena * Film Cihlářská - Malý sál 1. 2. 2027 10:15';
  assert.equal(resolveKinoArtKnownVenue(text, ['', 'Cihlářská - Malý sál']).venue, 'Cihlářská - Malý sál');
});

test('resolveKinoArtKnownVenue: an empty injected list yields null (no hall can be resolved)', () => {
  assert.equal(resolveKinoArtKnownVenue('Cena * Film Cihlářská - Malý sál 1. 2. 2027 10:15', []), null);
});

test('parseKinoArtTicketText: the unknown-hall error still includes the FULL raw extracted text (diagnostic-on-failure convention preserved)', () => {
  const rawText = 'Potvrzení objednávky č. 777777 Cena * Film G Cihlářská - Neznámý sál 7. 8. 2026 17:45 pátek';
  assert.throws(
    () => parseKinoArtTicketText(rawText),
    (err) => {
      assert.ok(err.message.includes(rawText), 'error message should include the full raw extracted text');
      return true;
    }
  );
});

// --- findKinoArtTicketPdfAttachment -------------------------------------------
//
// Kino Art sends TWO PDF attachments per confirmation email: Vstupenky.pdf
// (the real ticket, one page per seat) and Doklad.pdf (a separate receipt/
// invoice, NOT ticket data -- the email body itself says "Tento email není
// vstupenka" confirming Vstupenky.pdf is the authoritative ticket).

test('findKinoArtTicketPdfAttachment: selects Vstupenky.pdf and excludes Doklad.pdf from the real filenames', () => {
  const vstupenky = fakeAttachment('Vstupenky.pdf', 'application/pdf');
  const doklad = fakeAttachment('Doklad.pdf', 'application/pdf');
  const message = fakeMessage('rezervace@kinoart.cz', [doklad, vstupenky]);

  assert.equal(findKinoArtTicketPdfAttachment(message), vstupenky);
});

test('findKinoArtTicketPdfAttachment: returns null when no attachment matches (e.g. only Doklad.pdf present)', () => {
  const doklad = fakeAttachment('Doklad.pdf', 'application/pdf');
  const message = fakeMessage('rezervace@kinoart.cz', [doklad]);

  assert.equal(findKinoArtTicketPdfAttachment(message), null);
});

test('findKinoArtTicketPdfAttachment: returns null when the message carries no PDF attachments at all', () => {
  const message = fakeMessage('rezervace@kinoart.cz', []);
  assert.equal(findKinoArtTicketPdfAttachment(message), null);
});

// --- buildTicketAttachmentFilename (quick-260731-kar: the cross-portal
// ATTACHMENT-RENAMING CONVENTION, retrofitted onto enigoo.cz too) -------------
//
// "{event name} - {YYYY-MM-DD} - {ticket identifier}.pdf", ISO-style date
// for consistent Drive-folder sorting. Since a Calendar event attachment's
// displayed title is derived from the file's name at attach time, this
// rename also directly determines what shows up on the calendar event.

test('buildTicketAttachmentFilename: produces the correct filename for the real enigoo.cz fixture', () => {
  assert.equal(
    buildTicketAttachmentFilename('Letní hudební festival', { year: 2026, month: 7, day: 15 }, '24601'),
    'Letní hudební festival - 2026-08-15 - 24601.pdf'
  );
});

test('buildTicketAttachmentFilename: produces the correct filename for the real Kino Art fixture', () => {
  assert.equal(
    buildTicketAttachmentFilename('Tajný ostrov', { year: 2026, month: 7, day: 7 }, '900142'),
    'Tajný ostrov - 2026-08-07 - 900142.pdf'
  );
});

test('buildTicketAttachmentFilename: zero-pads single-digit month/day in the ISO date', () => {
  assert.equal(buildTicketAttachmentFilename('Event', { year: 2026, month: 0, day: 1 }, '1'), 'Event - 2026-01-01 - 1.pdf');
});

test('buildTicketAttachmentFilename: accepts a full parsed-ticket object (with extra hour/minute/ticketIdentifier fields) unchanged', () => {
  const parsedTicket = { eventName: 'Letní hudební festival', location: 'Somewhere', year: 2026, month: 7, day: 15, hour: 19, minute: 0, ticketIdentifier: '24601' };
  assert.equal(buildTicketAttachmentFilename(parsedTicket.eventName, parsedTicket, parsedTicket.ticketIdentifier), 'Letní hudební festival - 2026-08-15 - 24601.pdf');
});

test('buildTicketAttachmentFilename: sanitizes filesystem-unsafe characters in the event name', () => {
  assert.equal(buildTicketAttachmentFilename('Movie: Part 2/3', { year: 2026, month: 0, day: 1 }, '1'), 'Movie- Part 2-3 - 2026-01-01 - 1.pdf');
});

// DEFENSIVE NULL-HANDLING (live-test-driven, quick-260731-kar round 4): a
// real live Kino Art attachment rename came out as
// "Tajný ostrov - 2026-08-07 - null.pdf" -- the literal 4-character
// string "null", from naive string concatenation coercing a JS `null`
// ticketIdentifier argument. This is a defensive secondary measure (the
// PRIMARY fix is making sure a portal's REAL ticketIdentifier is correctly
// extracted/threaded -- see parseKinoArtTicketText's own round-4 fix
// below) so that ANY portal whose parser genuinely cannot extract a
// ticketIdentifier (a documented, never-throwing possibility per every
// portal parser's own class-level doc) never embeds the literal word
// "null" in a filename -- the segment is omitted entirely instead.
test('buildTicketAttachmentFilename: omits the ticketIdentifier segment entirely (not the literal string "null") when ticketIdentifier is null', () => {
  assert.equal(buildTicketAttachmentFilename('Tajný ostrov', { year: 2026, month: 7, day: 7 }, null), 'Tajný ostrov - 2026-08-07.pdf');
});

test('buildTicketAttachmentFilename: omits the ticketIdentifier segment when ticketIdentifier is undefined too', () => {
  assert.equal(buildTicketAttachmentFilename('Event', { year: 2026, month: 0, day: 1 }, undefined), 'Event - 2026-01-01.pdf');
});

test('buildTicketAttachmentFilename: still includes the ticketIdentifier segment for a real, truthy value (regression guard)', () => {
  assert.equal(buildTicketAttachmentFilename('Tajný ostrov', { year: 2026, month: 7, day: 7 }, '900142'), 'Tajný ostrov - 2026-08-07 - 900142.pdf');
});

// --- resolveTicketProcessingJobs: BODY-SOURCED mode (Kino Art) ---------------
//
// A body-sourced portal produces EXACTLY ONE job per matching message,
// tagged `mode: 'body'`, with NO attachment/PDF requirement at all (unlike
// the PDF-sourced mode's `mode: 'pdf'` jobs, one per qualifying attachment).

test('resolveTicketProcessingJobs: a Kino Art message (body-sourced portal) produces exactly one "body"-mode job, with no PDF attachment requirement', () => {
  const portals = [{ identifyingEmail: 'rezervace@kinoart.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false }];
  const message = fakeMessage('rezervace@kinoart.cz', []);

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
  assert.equal(jobs[0].message, message);
  assert.equal(jobs[0].portal, portals[0]);
});

test('resolveTicketProcessingJobs: a Kino Art message still produces exactly one "body"-mode job even when it also carries PDF attachments (Vstupenky.pdf/Doklad.pdf) -- never one job per attachment for a body-sourced portal', () => {
  const portals = [{ identifyingEmail: 'rezervace@kinoart.cz', calendarId: 'CAL_A', insertPdfIntoEvent: true }];
  const message = fakeMessage('rezervace@kinoart.cz', [
    fakeAttachment('Vstupenky.pdf', 'application/pdf'),
    fakeAttachment('Doklad.pdf', 'application/pdf'),
  ]);

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
});

test('resolveTicketProcessingJobs: an enigoo.cz message still produces "pdf"-mode jobs, unaffected by the new body-sourced mode', () => {
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false }];
  const pdf = fakeAttachment('tickets.pdf', 'application/pdf');
  const message = fakeMessage('no-reply@enigoo.cz', [pdf]);

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'pdf');
  assert.equal(jobs[0].attachment, pdf);
});

test('resolveTicketProcessingJobs: both an enigoo.cz message and a Kino Art message on the same thread each contribute their own correctly-moded job', () => {
  const portals = [
    { identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false },
    { identifyingEmail: 'rezervace@kinoart.cz', calendarId: 'CAL_B', insertPdfIntoEvent: false },
  ];
  const enigooMessage = fakeMessage('no-reply@enigoo.cz', [fakeAttachment('tickets.pdf', 'application/pdf')]);
  const kinoArtMessage = fakeMessage('rezervace@kinoart.cz', []);

  const jobs = resolveTicketProcessingJobs([enigooMessage, kinoArtMessage], portals);

  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].mode, 'pdf');
  assert.equal(jobs[1].mode, 'body');
});

// --- parseTicketmasterCzTicketText (quick-260816-ocw: the THIRD supported
// portal, BODY-SOURCED like Kino Art) -----------------------------------------
//
// Ticketmaster CZ (noreply@ticketmaster.cz) confirmation emails carry their
// event data entirely in the plain-text body's "YOUR ORDER DETAILS" section
// (message.getPlainBody() — the SAME body-sourced processing mode Kino Art
// already proved), never a PDF, even though the real email DOES carry an
// eTicket.pdf attachment (D-01: deliberately never touched, no PDF-finder,
// no Drive/OCR pipeline of any kind for this portal). The date format
// ("Sunday 15 November 2026 at 20:00" -- full weekday, no-leading-zero day,
// full English month NAME, 4-digit year, the literal word "at", 24h HH:MM)
// is genuinely different from both enigoo.cz's zero-padded no-space
// "15.08.2026" and Kino Art's dot-space "7. 8. 2026", hence its own regex
// plus a local month-name-to-number lookup table (D-04) -- confirmed by grep
// that no such helper exists anywhere else in this codebase. No stable
// per-ticket or per-order confirmation number exists anywhere in the real
// body (checked directly against the real sample), so `ticketIdentifier` is
// `null` by design, a documented v1 limitation, never a substitute/invented
// value (D-05) -- the DEDUP SAFETY NET therefore cannot protect this portal
// against reprocessing duplicates, an accepted trade-off same as this file's
// other two parsers' own optional-anchor treatment.
//
// Fixture below reproduces the real sample's exact paragraph layout (one
// field per paragraph, separated by non-breaking-space-ONLY lines, per the
// PLAN's <real_sample_shape>) with a FICTIONAL event name/venue substituted
// for the real purchase (this file's established fixture convention) while
// preserving the real character classes that matter to the regex --
// non-ASCII Czech letters and an en-dash in the event name. The real date
// string ("Sunday 15 November 2026 at 20:00") and the real
// "Ticket Quantity: 2" line are kept verbatim.

const REAL_TICKETMASTER_CZ_BODY_TEXT = [
  'YOUR ORDER DETAILS',
  '\u00A0',
  'Léto v podzámčí – Koncertní večer',
  '\u00A0',
  'Sál Radost',
  '\u00A0',
  'Sunday 15 November 2026 at 20:00',
  '\u00A0',
  'Ticket Quantity: 2',
].join('\n');

test('parseTicketmasterCzTicketText: parses the real fixture into the full expected shape in one assertion, November proving the zero-indexed month', () => {
  assert.deepEqual(parseTicketmasterCzTicketText(REAL_TICKETMASTER_CZ_BODY_TEXT), {
    eventName: 'Léto v podzámčí – Koncertní večer',
    location: 'Sál Radost',
    year: 2026,
    month: 10,
    day: 15,
    hour: 20,
    minute: 0,
    ticketIdentifier: null,
    ticketQuantity: 2,
    description: 'Léto v podzámčí – Koncertní večer\n\nSál Radost\n\nSunday 15 November 2026 at 20:00\n\nTicket Quantity: 2',
  });
});

test('parseTicketmasterCzTicketText: description reproduces the order-details block as eventName/location/date-time-line/quantity paragraphs, weekday name included (round 2)', () => {
  const parsed = parseTicketmasterCzTicketText(REAL_TICKETMASTER_CZ_BODY_TEXT);
  assert.equal(
    parsed.description,
    'Léto v podzámčí – Koncertní večer\n\nSál Radost\n\nSunday 15 November 2026 at 20:00\n\nTicket Quantity: 2'
  );
});

test('parseTicketmasterCzTicketText: a non-numeric Ticket Quantity value does not throw -- ticketQuantity stays null and its line is omitted from description (round 2)', () => {
  const rawText = REAL_TICKETMASTER_CZ_BODY_TEXT.replace('Ticket Quantity: 2', 'Ticket Quantity: many');
  const parsed = parseTicketmasterCzTicketText(rawText);

  assert.equal(parsed.ticketQuantity, null);
  assert.equal(parsed.description, 'Léto v podzámčí – Koncertní večer\n\nSál Radost\n\nSunday 15 November 2026 at 20:00');
});

// TICKETMASTER_CZ_MONTH_TEST_NAMES -- all twelve full English month names in
// calendar order, used below to prove TICKETMASTER_CZ_MONTH_NAMES resolves
// every entry to the correct zero-indexed month number (D-04), not just
// November.
const TICKETMASTER_CZ_MONTH_TEST_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function buildMinimalTicketmasterCzBody(monthName) {
  return ['YOUR ORDER DETAILS', 'Some Event', 'Some Venue', 'Sunday 1 ' + monthName + ' 2026 at 12:00', 'Ticket Quantity: 1'].join('\n');
}

test('parseTicketmasterCzTicketText: every one of the twelve English month names resolves to the correct zero-indexed month number (D-04)', () => {
  TICKETMASTER_CZ_MONTH_TEST_NAMES.forEach(function (monthName, index) {
    const parsed = parseTicketmasterCzTicketText(buildMinimalTicketmasterCzBody(monthName));
    assert.equal(parsed.month, index, monthName + ' should resolve to zero-indexed month ' + index);
  });
});

test('parseTicketmasterCzTicketText: the non-breaking-space-only separator lines in the real fixture do not disrupt eventName/location extraction', () => {
  const parsed = parseTicketmasterCzTicketText(REAL_TICKETMASTER_CZ_BODY_TEXT);
  assert.equal(parsed.eventName, 'Léto v podzámčí – Koncertní večer');
  assert.equal(parsed.location, 'Sál Radost');
});

test('parseTicketmasterCzTicketText: a CRLF-joined variant of the same fixture parses identically -- separator-agnostic, same convention as the other two parsers', () => {
  const crlfText = REAL_TICKETMASTER_CZ_BODY_TEXT.replace(/\n/g, '\r\n');
  assert.deepEqual(parseTicketmasterCzTicketText(crlfText), parseTicketmasterCzTicketText(REAL_TICKETMASTER_CZ_BODY_TEXT));
});

test('parseTicketmasterCzTicketText: ticketIdentifier is null and the parse still succeeds -- proves "documented limitation", not "parse failed" (D-05)', () => {
  const parsed = parseTicketmasterCzTicketText(REAL_TICKETMASTER_CZ_BODY_TEXT);
  assert.equal(parsed.ticketIdentifier, null);
  assert.ok(parsed.eventName);
});

test('parseTicketmasterCzTicketText: Ticket Quantity 1, 2 and 5 all yield the SAME event identity (eventName/location/date-time/ticketIdentifier) -- quantity is never an event multiplier (D-06, amended round 2)', () => {
  const quantity2Result = parseTicketmasterCzTicketText(REAL_TICKETMASTER_CZ_BODY_TEXT);
  const quantity1Text = REAL_TICKETMASTER_CZ_BODY_TEXT.replace('Ticket Quantity: 2', 'Ticket Quantity: 1');
  const quantity5Text = REAL_TICKETMASTER_CZ_BODY_TEXT.replace('Ticket Quantity: 2', 'Ticket Quantity: 5');
  const quantity1Result = parseTicketmasterCzTicketText(quantity1Text);
  const quantity5Result = parseTicketmasterCzTicketText(quantity5Text);

  // The event ITSELF (what determines whether this is one calendar event or
  // several) is identical across all three quantities -- D-06's core
  // guarantee, unchanged: one purchase always yields one event, regardless
  // of how many tickets it contains.
  ['eventName', 'location', 'year', 'month', 'day', 'hour', 'minute', 'ticketIdentifier'].forEach(function (field) {
    assert.equal(quantity1Result[field], quantity2Result[field], field + ' must not vary with quantity');
    assert.equal(quantity5Result[field], quantity2Result[field], field + ' must not vary with quantity');
  });

  // ROUND 2 AMENDMENT: unlike round 1, ticketQuantity and description NOW
  // deliberately vary with the input quantity, since description surfaces
  // the real "Ticket Quantity: N" line back to the owner -- this is new,
  // intentional data flow, not a regression of D-06's one-event guarantee.
  assert.equal(quantity1Result.ticketQuantity, 1);
  assert.equal(quantity2Result.ticketQuantity, 2);
  assert.equal(quantity5Result.ticketQuantity, 5);
  assert.ok(quantity1Result.description.includes('Ticket Quantity: 1'));
  assert.ok(quantity5Result.description.includes('Ticket Quantity: 5'));
});

test('parseTicketmasterCzTicketText: a body missing the "YOUR ORDER DETAILS" marker throws a controlled error carrying the FULL raw text', () => {
  const rawText = ['Léto v podzámčí – Koncertní večer', 'Sál Radost', 'Sunday 15 November 2026 at 20:00', 'Ticket Quantity: 2'].join('\n');
  assert.throws(
    () => parseTicketmasterCzTicketText(rawText),
    (err) => {
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseTicketmasterCzTicketText: a body missing the "Ticket Quantity:" marker throws a controlled error carrying the FULL raw text', () => {
  const rawText = ['YOUR ORDER DETAILS', 'Léto v podzámčí – Koncertní večer', 'Sál Radost', 'Sunday 15 November 2026 at 20:00'].join('\n');
  assert.throws(
    () => parseTicketmasterCzTicketText(rawText),
    (err) => {
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseTicketmasterCzTicketText: an order-details region with no recognizable date/time throws a controlled error carrying the FULL raw text', () => {
  const rawText = ['YOUR ORDER DETAILS', 'Léto v podzámčí – Koncertní večer', 'Sál Radost', 'no date here', 'Ticket Quantity: 2'].join('\n');
  assert.throws(
    () => parseTicketmasterCzTicketText(rawText),
    (err) => {
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseTicketmasterCzTicketText: an unrecognized month name throws a controlled error carrying the FULL raw text', () => {
  const rawText = ['YOUR ORDER DETAILS', 'Léto v podzámčí – Koncertní večer', 'Sál Radost', 'Sunday 15 Smarch 2026 at 20:00', 'Ticket Quantity: 2'].join(
    '\n'
  );
  assert.throws(
    () => parseTicketmasterCzTicketText(rawText),
    (err) => {
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseTicketmasterCzTicketText: hour out of range throws with "Hour out of range" and the FULL raw text', () => {
  const rawText = ['YOUR ORDER DETAILS', 'Léto v podzámčí – Koncertní večer', 'Sál Radost', 'Sunday 15 November 2026 at 25:00', 'Ticket Quantity: 2'].join(
    '\n'
  );
  assert.throws(
    () => parseTicketmasterCzTicketText(rawText),
    (err) => {
      assert.ok(err.message.includes('Hour out of range'), 'error message should mention "Hour out of range"');
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseTicketmasterCzTicketText: minute out of range throws with "Minute out of range" and the FULL raw text', () => {
  const rawText = ['YOUR ORDER DETAILS', 'Léto v podzámčí – Koncertní večer', 'Sál Radost', 'Sunday 15 November 2026 at 20:75', 'Ticket Quantity: 2'].join(
    '\n'
  );
  assert.throws(
    () => parseTicketmasterCzTicketText(rawText),
    (err) => {
      assert.ok(err.message.includes('Minute out of range'), 'error message should mention "Minute out of range"');
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseTicketmasterCzTicketText: an order-details region carrying only ONE non-empty paragraph before the date/time throws a controlled error carrying the FULL raw text (event name and venue not separable)', () => {
  const rawText = ['YOUR ORDER DETAILS', 'Léto v podzámčí – Koncertní večer', 'Sunday 15 November 2026 at 20:00', 'Ticket Quantity: 2'].join('\n');
  assert.throws(
    () => parseTicketmasterCzTicketText(rawText),
    (err) => {
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseTicketmasterCzTicketText: TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL is wired to the exported parser (D-01)', () => {
  assert.strictEqual(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL['noreply@ticketmaster.cz'], parseTicketmasterCzTicketText);
});

test('Ticketmaster CZ has NO OCR/PDF-TEXT-parsing pipeline: TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL has no noreply@ticketmaster.cz key (D-01, still true after round 2)', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL, 'noreply@ticketmaster.cz'), false);
});

// ROUND 2 AMENDMENT to D-01: the owner asked the real eTicket.pdf to be
// attached to the created calendar event, the same OPTIONAL
// insertPdfIntoEvent attachment path Kino Art already proved -- this is
// NOT the OCR/PDF-TEXT pipeline (that stays untouched, see the test above),
// it is the separate find-the-PDF-and-attach-it-as-is mechanism the
// body-sourced mode already supports via
// TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL.
test('Ticketmaster CZ IS registered in TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL, wired to findTicketmasterCzTicketPdfAttachment (round 2)', () => {
  assert.strictEqual(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL['noreply@ticketmaster.cz'], findTicketmasterCzTicketPdfAttachment);
});

// --- findTicketmasterCzTicketPdfAttachment (round 2) --------------------------
//
// The real Ticketmaster CZ email carries exactly one PDF attachment,
// filename "eTicket.pdf" (Content-Disposition: attachment, application/pdf).

test('findTicketmasterCzTicketPdfAttachment: selects the real eTicket.pdf attachment', () => {
  const eTicket = fakeAttachment('eTicket.pdf', 'application/pdf');
  const message = fakeMessage('noreply@ticketmaster.cz', [eTicket]);

  assert.equal(findTicketmasterCzTicketPdfAttachment(message), eTicket);
});

test('findTicketmasterCzTicketPdfAttachment: returns null when no attachment name matches "eTicket"', () => {
  const other = fakeAttachment('Invoice.pdf', 'application/pdf');
  const message = fakeMessage('noreply@ticketmaster.cz', [other]);

  assert.equal(findTicketmasterCzTicketPdfAttachment(message), null);
});

test('findTicketmasterCzTicketPdfAttachment: returns null when the message carries no PDF attachments at all', () => {
  const message = fakeMessage('noreply@ticketmaster.cz', []);
  assert.equal(findTicketmasterCzTicketPdfAttachment(message), null);
});

// AMENDED by debug/ticketmaster-cz-order-confirm: both tests below now pass the
// real order-details body. They previously passed NO body at all and still
// asserted a job, which is exactly the envelope-only contract that produced the
// bug. The assertions are unchanged -- a Ticketmaster CZ message carrying real
// order details must still yield exactly one body-mode job.

test('resolveTicketProcessingJobs: a noreply@ticketmaster.cz message with no attachments yields exactly one "body"-mode job (D-01)', () => {
  const portals = [{ identifyingEmail: 'noreply@ticketmaster.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false }];
  const message = fakeMessage('noreply@ticketmaster.cz', [], REAL_TICKETMASTER_CZ_BODY_TEXT);

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
  assert.equal(jobs[0].message, message);
  assert.equal(jobs[0].portal, portals[0]);
});

test('resolveTicketProcessingJobs: the SAME Ticketmaster CZ message carrying the real eTicket.pdf attachment STILL yields exactly one "body"-mode job -- never one job per attachment, never a "pdf"-mode job (D-01)', () => {
  const portals = [{ identifyingEmail: 'noreply@ticketmaster.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false }];
  const message = fakeMessage(
    'noreply@ticketmaster.cz',
    [fakeAttachment('eTicket.pdf', 'application/pdf')],
    REAL_TICKETMASTER_CZ_BODY_TEXT
  );

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
});

test('TICKETING_PORTALS_ACTION_CONFIG: the shipped default seeds a THIRD entry for noreply@ticketmaster.cz, and resolveTicketingCalendarId falls back to the passed global default for it (D-02)', () => {
  const { TICKETING_PORTALS_ACTION_CONFIG } = require('../src/07-action-cfg-ticketing-portals.js');
  const thirdPortal = TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals[2];

  assert.deepEqual(thirdPortal, { identifyingEmail: 'noreply@ticketmaster.cz', calendarId: null, insertPdfIntoEvent: false });
  assert.equal(resolveTicketingCalendarId(thirdPortal, 'DEFAULT_CAL'), 'DEFAULT_CAL');
});

test('TICKETING_PORTALS_ACTION_CONFIG: regression guard -- entries 0 and 1 are still the unchanged enigoo.cz and Kino Art entries, array length is 12 (updated quick-261120-ue1, quick-261210-w1v, quick-261225-jck)', () => {
  const { TICKETING_PORTALS_ACTION_CONFIG } = require('../src/07-action-cfg-ticketing-portals.js');
  const portals = TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals;

  assert.equal(portals.length, 12);
  assert.deepEqual(portals[0], { identifyingEmail: 'no-reply@enigoo.cz', calendarId: null, insertPdfIntoEvent: false });
  assert.deepEqual(portals[1], { identifyingEmail: 'rezervace@kinoart.cz', calendarId: null, insertPdfIntoEvent: false });
});

// --- THE BODY-CONTENT ADMISSION GATE (debug/ticketmaster-cz-order-confirm) ---
//
// THE BUG: a real, legitimate Ticketmaster CZ PURCHASE CONFIRMATION (the email
// sent BEFORE the tickets themselves, which arrive in a separate follow-up)
// was admitted into the body-mode processing path on SENDER ALONE and then
// threw "Unrecognized Ticketmaster CZ ticket text: \"YOUR ORDER DETAILS\"
// marker not found", surfacing to the owner as an action-failure notification.
//
// Ticketmaster CZ sends at least TWO distinct templates from the one address
// noreply@ticketmaster.cz -- this confirmation, and the ticket-delivery email
// that already works. Config matches ADDRESSES, not templates, so no config
// change can separate them; only body content can. resolveTicketProcessingJobs
// and appliesTo both decided "this is a ticket" from the envelope and never
// called getPlainBody(), leaving the parser's marker THROW as the only way the
// system could say "this is not an order-details block".
//
// THE FIDELITY PROPERTY (established by debug/teamio-non-invite-error):
// ticketmasterCzTextHasOrderDetails is built on the SAME marker constant and
// the SAME NBSP normalization parseTicketmasterCzTicketText itself uses, so the
// detector returns false for EXACTLY the bodies the parser would have thrown
// the marker error on. It is not an independent heuristic and cannot drift.
//
// WHY NOT A POSITIVE "tickets follow separately" MARKER: the obvious candidate
// sentence is HARD-WRAPPED mid-phrase in the real body ("...with your\ntickets
// attached."), so a literal substring match finds NOTHING -- it would have
// looked like a fix while changing nothing. Matching it would need a
// whitespace-tolerant regex over MARKETING COPY, the exact drift-prone second
// marker the fidelity property exists to forbid.
//
// The fixture below is the REAL owner-supplied .eml's text/plain part
// (quoted-printable -> UTF-8), reproduced line for line INCLUDING its
// NBSP-only separator lines, its trailing-space lines and its mid-sentence
// wrap -- those are exactly the details a hand-approximated fixture would
// smooth away. Only the buyer's NAME and PHONE are redacted (PII, per
// push-public.bat's scrub convention); there is no buyer address in the body,
// and the only address present is Ticketmaster's own public registered office.
// Full fidelity matters here specifically because the whole claim under test is
// "the marker appears NOWHERE in the body" -- a truncated fixture could not
// support it.

const REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT = [
  '',
  '',
  '',
  'YOU GOT THE TICKETS!',
  '\u00A0',
  'ORDER NUMBER: 2387845',
  '',
  '',
  'ČESKÝ MEJDAN S IMPULSEM 2026',
  '\u00A0',
  '\u00A0',
  'O2 arena',
  '\u00A0',
  'Saturday 17 October 2026 at 18:00',
  '\u00A0',
  '2 x tickets',
  '\u00A0',
  'Promoter: Bestsport, a.s., IČ: 24214795',
  '\u00A0',
  '',
  '',
  '',
  '',
  'View Tickets [https://www.ticketmaster.cz/user/orders]',
  '',
  '',
  ' This email cannot be used for event entry.',
  ' ',
  '',
  'TICKET DELIVERY',
  '\u00A0',
  'eTicket',
  '\u00A0',
  'Delivery fee: 0 Kč',
  '',
  'Delivery information: You will receive a separate email with your',
  'tickets attached. You can also download your tickets at any time',
  'via your account, save them to your mobile wallet, or view them in',
  'the Ticketmaster mobile app for Android or iOS.',
  '',
  '',
  'ORDER SUMMARY',
  ' 2 ticket(s)',
  ' ',
  'Level',
  ' Section',
  ' Row',
  ' Seat',
  ' ',
  '4. POSCHODÍ',
  ' 421',
  ' 14',
  ' 13',
  ' ',
  '      ',
  '',
  '',
  '',
  '',
  '',
  'Level',
  ' Section',
  ' Row',
  ' Seat',
  ' ',
  '4. POSCHODÍ',
  ' 421',
  ' 14',
  ' 12',
  ' ',
  '      ',
  '',
  '',
  '',
  '',
  '',
  '',
  '      ',
  '',
  '',
  'PAYMENT SUMMARY',
  '',
  'Total',
  ' 2\u00A0010,00 Kč',
  ' ',
  'Payment Method',
  ' Mastercard',
  '',
  '',
  ' ',
  '      ',
  '',
  'YOUR CONTACT DETAILS',
  '\u00A0',
  'Jan Novák\u00A0\u00A0\u00A0',
  '\u00A0',
  'Phone: 420700000000',
  '',
  '',
  ' YOUR PHONE IS YOUR TICKET',
  '',
  ' Download the Ticketmaster App',
  ' ',
  ' Sign in to view your ticket(s)',
  ' ',
  ' For entry to the event, scan your ticket directly from your phone',
  ' ',
  '  ',
  '',
  ' ',
  '',
  'LET\'S CONNECT',
  '',
  '     ',
  'Need Help? Contact our Fan Support Team [https://help.ticketmaster.cz/hc/en-us]',
  '',
  '',
  'Ticketmaster [https://www.ticketmaster.cz/]\u00A0\u00A0\u00A0\u00A0\u00A0 Privacy Policy [https://privacy.ticketmaster.cz/en/privacy-policy]\u00A0\u00A0\u00A0\u00A0\u00A0 My Account [https://my.ticketmaster.cz/settings]',
  '',
  '© 2026 Ticketmaster Česká republika, a.s.',
  'Jungmannova 26/15, 110 00 Praha 1, Česká republika',
  'All rights reserved.',
].join('\n');

// FIXTURE INTEGRITY -- pins the three properties every test below depends on.
// If a future edit smooths the fixture, these fail FIRST and name the reason,
// rather than letting the regression tests pass for the wrong reason.

test('fixture integrity: the real order-confirmation body contains NO "YOUR ORDER DETAILS" and NO "Ticket Quantity:" marker anywhere, but DOES carry "ORDER SUMMARY"', () => {
  assert.equal(REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT.indexOf('YOUR ORDER DETAILS'), -1);
  assert.equal(REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT.indexOf('Ticket Quantity:'), -1);
  assert.notEqual(REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT.indexOf('ORDER SUMMARY'), -1);
});

test('fixture integrity: the "tickets follow separately" sentence is hard-wrapped mid-phrase, so NO literal one-line marker can match it -- this is why the detector shares the parser marker instead', () => {
  assert.equal(
    REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT.indexOf('You will receive a separate email with your tickets attached'),
    -1
  );
  assert.notEqual(REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT.indexOf('with your\ntickets attached'), -1);
});

test('fixture integrity: the confirmation carries a WELL-FORMED date/time the parser pattern matches -- so a date-shaped detector would wrongly admit it, and only the region marker separates the two templates', () => {
  const dateTimePattern = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})\s+at\s+(\d{1,2}):(\d{2})/;
  const match = dateTimePattern.exec(REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT.replace(/\u00A0/g, ' '));

  assert.notEqual(match, null);
  assert.equal(match[0], '17 October 2026 at 18:00');
});

test('fixture integrity: the buyer name and phone number are redacted -- no real PII reaches the public repo', () => {
  assert.equal(REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT.indexOf('Radek'), -1);
  assert.equal(REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT.indexOf('420704145475'), -1);
});

// THE REGRESSION -- the two gates, against the SHIPPED default config rather
// than a hand-built portal list. Before the fix each admitted the message and
// the run then threw; both must now refuse it outright. These assert the
// action DOES NOT APPLY, not merely that it "does not throw": a run that still
// claimed and labelled the thread would satisfy a crash-freedom oracle while
// leaving the real defect in place.

test('THE REGRESSION -- resolveTicketProcessingJobs: the real Ticketmaster CZ ORDER CONFIRMATION (tickets follow separately) yields ZERO jobs against the shipped defaults', () => {
  const { TICKETING_PORTALS_ACTION_CONFIG } = require('../src/07-action-cfg-ticketing-portals.js');
  const message = fakeMessage(
    'Ticketmaster <noreply@ticketmaster.cz>',
    [],
    REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT
  );

  assert.deepEqual(resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals), []);
});

test('THE REGRESSION -- TICKETING_PORTALS_ACTION.appliesTo: returns false for the real order-confirmation thread, so the action never claims or labels it', () => {
  const message = fakeMessage(
    'Ticketmaster <noreply@ticketmaster.cz>',
    [],
    REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT
  );
  const thread = {
    getMessages: function () {
      return [message];
    },
  };

  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), false);
});

test('THE REGRESSION: the order confirmation is refused even when it carries an eTicket.pdf attachment -- the attachment never re-opens the gate', () => {
  const portals = [{ identifyingEmail: 'noreply@ticketmaster.cz', calendarId: 'CAL_A', insertPdfIntoEvent: true }];
  const message = fakeMessage(
    'noreply@ticketmaster.cz',
    [fakeAttachment('eTicket.pdf', 'application/pdf')],
    REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT
  );

  assert.deepEqual(resolveTicketProcessingJobs([message], portals), []);
});

// THE HAPPY PATH -- the working ticket-details email must be entirely
// unaffected. This is the load-bearing counterweight: the fix adds a gate that
// could in principle refuse a genuine ticket email.

test('THE HAPPY PATH: the working Ticketmaster CZ ticket-details body still yields exactly one "body"-mode job against the shipped defaults', () => {
  const { TICKETING_PORTALS_ACTION_CONFIG } = require('../src/07-action-cfg-ticketing-portals.js');
  const message = fakeMessage('Ticketmaster <noreply@ticketmaster.cz>', [], REAL_TICKETMASTER_CZ_BODY_TEXT);

  const jobs = resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
  assert.equal(jobs[0].message, message);
  assert.equal(jobs[0].portal.identifyingEmail, 'noreply@ticketmaster.cz');
});

test('THE HAPPY PATH: appliesTo still claims a thread carrying the working ticket-details body', () => {
  const thread = {
    getMessages: function () {
      return [fakeMessage('noreply@ticketmaster.cz', [], REAL_TICKETMASTER_CZ_BODY_TEXT)];
    },
  };

  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true);
});

test('THE HAPPY PATH: a thread mixing the confirmation AND the ticket-details email yields exactly ONE job -- for the ticket-details message only', () => {
  const portals = [{ identifyingEmail: 'noreply@ticketmaster.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false }];
  const confirmation = fakeMessage('noreply@ticketmaster.cz', [], REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT);
  const ticketDetails = fakeMessage('noreply@ticketmaster.cz', [], REAL_TICKETMASTER_CZ_BODY_TEXT);

  const jobs = resolveTicketProcessingJobs([confirmation, ticketDetails], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].message, ticketDetails);
});

// STRUCTURE PRESENT BUT UNPARSEABLE MUST STILL THROW. The gate only converts
// "no order-details region at all" into a silent skip; a genuinely malformed
// region is still admitted as a job so the parser can report it loudly.

test('a MALFORMED Ticketmaster CZ body (has "YOUR ORDER DETAILS" but no "Ticket Quantity:") is still ADMITTED as a job -- the gate never suppresses a real parse failure', () => {
  const portals = [{ identifyingEmail: 'noreply@ticketmaster.cz', calendarId: 'CAL_A', insertPdfIntoEvent: false }];
  const malformed = REAL_TICKETMASTER_CZ_BODY_TEXT.replace('Ticket Quantity: 2', 'Tickets: 2');
  const message = fakeMessage('noreply@ticketmaster.cz', [], malformed);

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
});

test('a MALFORMED Ticketmaster CZ body still THROWS from the parser, unchanged -- structure-present-but-unparseable stays a loud error', () => {
  const malformed = REAL_TICKETMASTER_CZ_BODY_TEXT.replace('Ticket Quantity: 2', 'Tickets: 2');

  assert.throws(() => parseTicketmasterCzTicketText(malformed), /"Ticket Quantity:" marker not found/);
});

test('the parser STILL throws the marker error when called directly on the order confirmation -- the throw is a defensive invariant, now unreachable from the production path', () => {
  assert.throws(
    () => parseTicketmasterCzTicketText(REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT),
    /"YOUR ORDER DETAILS" marker not found/
  );
});

// THE FIDELITY PROPERTY -- the detector must return false for EXACTLY the
// bodies the parser throws the marker error on. Proved by construction over
// both real fixtures plus the boundary cases, so detector and parser cannot
// drift apart in a future edit.

test('FIDELITY PROPERTY: for every probe body, ticketmasterCzTextHasOrderDetails() === false IFF the parser throws the "YOUR ORDER DETAILS" marker error', () => {
  const probes = [
    REAL_TICKETMASTER_CZ_ORDER_CONFIRMATION_BODY_TEXT,
    REAL_TICKETMASTER_CZ_BODY_TEXT,
    REAL_TICKETMASTER_CZ_BODY_TEXT.replace('Ticket Quantity: 2', 'Tickets: 2'),
    REAL_TICKETMASTER_CZ_BODY_TEXT.replace('YOUR ORDER DETAILS', 'YOUR\u00A0ORDER DETAILS'),
    '',
    'nothing resembling a ticket',
    'YOUR ORDER DETAILS',
  ];

  probes.forEach(function (probe) {
    let threwMarkerError = false;
    try {
      parseTicketmasterCzTicketText(probe);
    } catch (error) {
      threwMarkerError = /"YOUR ORDER DETAILS" marker not found/.test(error.message);
    }

    assert.equal(ticketmasterCzTextHasOrderDetails(probe), !threwMarkerError, 'fidelity broken for probe: ' + JSON.stringify(probe.slice(0, 60)));
  });
});

test('ticketmasterCzTextHasOrderDetails: shares the parser NBSP normalization -- a marker split by non-breaking spaces is still detected', () => {
  assert.equal(ticketmasterCzTextHasOrderDetails('YOUR\u00A0ORDER\u00A0DETAILS\n\u00A0\nX\n\u00A0\nTicket Quantity: 1'), true);
});

test('ticketmasterCzTextHasOrderDetails: never throws on empty/null/undefined/non-string input, always returns a literal boolean', () => {
  [undefined, null, '', 0, 42, {}, []].forEach(function (input) {
    const result = ticketmasterCzTextHasOrderDetails(input);
    assert.equal(typeof result, 'boolean');
  });

  assert.equal(ticketmasterCzTextHasOrderDetails(undefined), false);
  assert.equal(ticketmasterCzTextHasOrderDetails(null), false);
  assert.equal(ticketmasterCzTextHasOrderDetails(''), false);
});

test('ticketmasterCzTextHasOrderDetails: the marker is matched case-SENSITIVELY and as a whole -- a lowercased or partial heading is not an order-details block', () => {
  assert.equal(ticketmasterCzTextHasOrderDetails('your order details'), false);
  assert.equal(ticketmasterCzTextHasOrderDetails('YOUR ORDER'), false);
  assert.equal(ticketmasterCzTextHasOrderDetails('ORDER DETAILS'), false);
  assert.equal(ticketmasterCzTextHasOrderDetails('preamble YOUR ORDER DETAILS trailing'), true);
});

// THE REGISTRY, and its deliberately FAIL-OPEN default. This gate diverges
// from debug/teamio-non-invite-error's FAIL-CLOSED one on purpose: the owner
// scoped this fix to Ticketmaster CZ only, and Kino Art / Entradio variants are
// unverified. Fail-closed would have silently disabled both. The two tests
// below pin that as a DECISION rather than leaving it an untested default.

test('TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL: noreply@ticketmaster.cz is wired to the exported detector', () => {
  assert.strictEqual(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL['noreply@ticketmaster.cz'], ticketmasterCzTextHasOrderDetails);
});

test('TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL: has NO entry for Kino Art or Entradio -- the fix is scoped to Ticketmaster CZ (and, since quick-260921-gj0, Fever) only, the Kino Art/Entradio variants are unverified, and, since quick-261026-ma6, smsticket.cz, since quick-261029-pmx, GoOut, and, since quick-261225-jck, Cinema City', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL, 'rezervace@kinoart.cz'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL, 'no-reply@app.entradio.cz'), false);
  assert.deepEqual(Object.keys(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL), [
    'noreply@ticketmaster.cz',
    'hello@feverup.com',
    'info@smsticket.cz',
    'info@mg.goout.net',
    'noreply@cinemacity.cz',
  ]);
});

test('FAIL-OPEN on a missing detector: a Kino Art message with an EMPTY body still yields exactly one "body"-mode job -- unchanged from before the fix', () => {
  const { TICKETING_PORTALS_ACTION_CONFIG } = require('../src/07-action-cfg-ticketing-portals.js');
  const message = fakeMessage('rezervace@kinoart.cz', [], '');

  const jobs = resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
  assert.equal(jobs[0].portal.identifyingEmail, 'rezervace@kinoart.cz');
});

test('FAIL-OPEN on a missing detector: an Entradio message with an EMPTY body still yields exactly one "body"-mode job -- unchanged from before the fix', () => {
  const { TICKETING_PORTALS_ACTION_CONFIG } = require('../src/07-action-cfg-ticketing-portals.js');
  const message = fakeMessage('Kino Metropol <no-reply@app.entradio.cz>', [], '');

  const jobs = resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
  assert.equal(jobs[0].portal.identifyingEmail, 'no-reply@app.entradio.cz');
});

test('FAIL-OPEN on a missing detector: appliesTo still claims Kino Art and Entradio threads with empty bodies', () => {
  ['rezervace@kinoart.cz', 'no-reply@app.entradio.cz'].forEach(function (sender) {
    const thread = {
      getMessages: function () {
        return [fakeMessage(sender, [], '')];
      },
    };

    assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true, 'fail-open broken for ' + sender);
  });
});

test('the gate never consults the body for a PDF/OCR-sourced portal: an enigoo.cz message with an empty body still yields its "pdf"-mode job', () => {
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'CAL_A', insertPdfIntoEvent: true }];
  const message = fakeMessage('no-reply@enigoo.cz', [fakeAttachment('tickets.pdf', 'application/pdf')], '');

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'pdf');
});

// --- parseEntradioTicketText (debug/entradio-portal-not-supported: the ------
// --- FOURTH supported portal, the THIRD body-sourced one) -------------------
//
// THE BUG THIS PORTAL EXISTS TO FIX: an Entradio confirmation
// (no-reply@app.entradio.cz) produced NO calendar event AND NO error. The
// sender matched no TICKETING_PORTALS entry, so resolveTicketingPortal
// returned null, resolveTicketProcessingJobs `continue`d past it without
// emitting a job, and appliesTo returned false -- a silent skip, which is the
// correct behaviour for an unknown sender. The defect was that this sender
// was unknown, not that any matching or parsing logic was broken. The
// resolveTicketProcessingJobs test at the bottom of this block is the direct
// reproduction: before the fix it yielded 0 jobs, after it yields exactly 1.
//
// Entradio is a white-label PLATFORM, not a venue -- the real sample came
// from Kino Metropol Olomouc, but the sender address is shared by every venue
// using the system, so one portal entry covers all of them and every anchor
// is on Entradio's own template structure rather than any venue's name.
//
// The fixture below is the REAL decoded .eml's text/plain part (owner-
// supplied sample, quoted-printable -> UTF-8), reproduced line for line
// INCLUDING its whitespace-only separator lines and the trailing spaces after
// the empty "Poschodí"/"Sleva" labels -- those are exactly the details a
// hand-approximated fixture would smooth away, and the Kino Art round-3
// incident is this codebase's standing proof that such smoothing hides real
// bugs. Two redactions only, neither touching a parse anchor: the buyer's own
// name/e-mail/phone are fictionalized (mandatory -- push-public.bat hard-
// aborts if the real address ever reaches src/ or test/), and the four
// per-recipient SendGrid tracking URLs are collapsed to one placeholder.
// Verified directly: the redacted fixture and the untouched real body parse
// to byte-identical results.

const REAL_ENTRADIO_BODY_TEXT = [
  ' Děkujeme za Vaši objednávku. Vaše platba byla úspěšně zaplacena.',
  '',
  'Zobrazit objednávku ve webovém prohlížeči ( https://u00000000.ct.sendgrid.net/ls/click?upn=u001.EXAMPLE-TRACKING-TOKEN )',
  '',
  '*Děkujeme za Vaši objednávku*',
  '',
  'Vaše platba byla úspěšně zaplacena.',
  '',
  'Číslo objednávky',
  '*2354152*',
  '',
  'Při vstupu na událost se prokážete vstupenkami, které jsou součástí tohoto e-mailu. Vstupenky není třeba tisknout, pokud je předložíte v mobilním telefonu.',
  'Pokud jste při nákupu využili slevu, prosíme, prokažte nárok na slevu při vstupu na událost. V případě, že nárok na slevu prokázat nedokážete, žádáme, vzniklý rozdíl uhraďte v pokladně.',
  '',
  'Událost',
  '---------------------------------------------------------------',
  '',
  '',
  '*ČERNO, VÍR*',
  '',
  '27. 9. 2026, 17:30',
  '',
  ' ',
  '',
  'Brána na událost se otevírá v 27. 9. 2026, od 17:00 hodin.',
  '',
  '',
  '',
  'Místo konání',
  '------------',
  '',
  '*Kino Metropol, Kino Metropol*',
  '',
  ' Sokolská 572/25, 77900 Olomouc, Česká republika',
  '',
  'Vstupenky',
  '---------',
  '',
  '',
  'TM5X59GM • 230 Kč',
  '',
  ' ',
  '',
  '',
  '',
  'Poschodí ',
  '',
  ' ',
  '',
  'Sekce vlevo',
  '',
  ' ',
  '',
  'Řada 3',
  '',
  ' ',
  '',
  'Místo 19',
  '',
  '',
  '',
  'Sleva ',
  '',
  '',
  '2ZKN9JXVT • 230 Kč',
  '',
  ' ',
  '',
  '',
  '',
  'Poschodí ',
  '',
  ' ',
  '',
  'Sekce vlevo',
  '',
  ' ',
  '',
  'Řada 3',
  '',
  ' ',
  '',
  'Místo 18',
  '',
  '',
  '',
  'Sleva ',
  '',
  '',
  'Platba',
  '------',
  '',
  'Číslo platby',
  '',
  '*2134174*',
  '',
  'Celkem',
  '',
  '460 Kč',
  '',
  'Uhrazeno',
  '',
  '14. 9. 2026, 12:28',
  '',
  'STÁHNOUT VSTUPENKY ( https://u00000000.ct.sendgrid.net/ls/click?upn=u001.EXAMPLE-TRACKING-TOKEN )',
  '',
  'STÁHNOUT JAKO DÁREK ( https://u00000000.ct.sendgrid.net/ls/click?upn=u001.EXAMPLE-TRACKING-TOKEN )',
  '',
  ' ',
  '',
  'Jméno *Jan Novák*',
  '',
  ' ',
  '',
  'E-mail *jan.novak@example.com*',
  '',
  ' ',
  '',
  'Telefon *+420 000 000 000*',
  '',
  'Společnost',
  '',
  '',
  'Fakturační adresa',
  '',
  '',
  '',
  'Adresa doručení',
  '',
  '',
  '',
  '',
  '',
  '',
  'Odesílatel e-mailu',
  '',
  'DCI KINO Olomouc s.r.o., Sokolská 572/25, 779 00 Olomouc, Česká republika, IČ: 29391709, DIČ: CZ29391709, DIČ: CZ29391709.',
  'Provozovna: Kino Metropol +420 722 955 466 info@kinometropol.cz',
  '',
  ' Zásady ochrany osobních údajů ( https://u00000000.ct.sendgrid.net/ls/click?upn=u001.EXAMPLE-TRACKING-TOKEN ) ',
  '',
  ' ',
  '',
  'Organizator události: DCI KINO Olomouc s.r.o.',
  '',
  'Tento e-mail byl vygenerovaný automaticky. Žádáme, neodpovídejte na něj.',
  '',
  '♥ VYUŽÍVÁME SYSTÉM ENTRADIO',
].join('\r\n');

const EXPECTED_ENTRADIO_DESCRIPTION = [
  'ČERNO, VÍR',
  '',
  'Kino Metropol, Sokolská 572/25, 77900 Olomouc, Česká republika',
  '',
  '27. 9. 2026, 17:30',
  '',
  'Číslo objednávky: 2354152',
  '',
  'Vstupenky (2):',
  'TM5X59GM • Sekce vlevo, Řada 3, Místo 19',
  '2ZKN9JXVT • Sekce vlevo, Řada 3, Místo 18',
].join('\n');

test('parseEntradioTicketText: parses the real fixture into the full expected shape in one assertion, September proving the zero-indexed month', () => {
  assert.deepEqual(parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT), {
    eventName: 'ČERNO, VÍR',
    location: 'Kino Metropol, Sokolská 572/25, 77900 Olomouc, Česká republika',
    year: 2026,
    month: 8,
    day: 27,
    hour: 17,
    minute: 30,
    ticketIdentifier: '2354152',
    ticketQuantity: 2,
    // ROUND 2 (debug/entradio-portal-not-supported): the RAW per-seat codes,
    // added so fetchEntradioAttachments can build one QR-code URL per seat.
    // A TIGHTENING of this assertion, not a loosening -- the expected shape
    // now pins one more field than it did before round 2.
    ticketCodes: ['TM5X59GM', '2ZKN9JXVT'],
    description: EXPECTED_ENTRADIO_DESCRIPTION,
  });
});

// THE decisive near-miss test. The "Událost" section carries TWO date/time-
// shaped strings for the same day: the real 17:30 start, and a gate-opening
// line at 17:00 ("Brána na událost se otevírá v 27. 9. 2026, od 17:00
// hodin."). Picking the right one must not depend on which happens to come
// first in the text, because "correct by ordering luck" and "correct by
// construction" are indistinguishable until the template shifts. The pattern
// requires digits where the gate line has the literal "od ", so it cannot
// match that line at any start offset -- proven twice below: once with the
// real line present, and once with the real line REMOVED, where a
// merely-first-wins parser would silently produce an event starting at 17:00.

test('parseEntradioTicketText: picks the real 17:30 start, never the 17:00 gate-opening time in the same section', () => {
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);

  assert.equal(parsed.hour, 17);
  assert.equal(parsed.minute, 30);
});

test('parseEntradioTicketText: with the real start-time line REMOVED, the gate-opening line is still not matched -- a controlled throw, never a silent 17:00 event', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace('27. 9. 2026, 17:30', '');

  assert.throws(
    () => parseEntradioTicketText(rawText),
    (err) => {
      assert.match(err.message, /no date\/time pattern found after the event name/);
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseEntradioTicketText: the ticketIdentifier is the ORDER number, never the payment number sitting under a near-identical label in the same body', () => {
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);

  assert.equal(parsed.ticketIdentifier, '2354152');
  assert.notEqual(parsed.ticketIdentifier, '2134174');
});

test('parseEntradioTicketText: a body with no "Číslo objednávky" label still parses -- ticketIdentifier is null and its description line is omitted, never a throw', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace('Číslo objednávky\r\n*2354152*', '');
  const parsed = parseEntradioTicketText(rawText);

  assert.equal(parsed.ticketIdentifier, null);
  assert.equal(parsed.eventName, 'ČERNO, VÍR');
  assert.equal(parsed.description.includes('Číslo objednávky:'), false);
});

// ONE EVENT PER ORDER (owner-confirmed, and the same one-event-per-purchase
// design every other portal in this file follows): a 2-seat order yields ONE
// parsed ticket carrying ONE ticketIdentifier. ticketQuantity reports the
// seat count for the description and is NEVER an event multiplier -- proven
// by parsing a 1-seat variant and asserting the event IDENTITY is unchanged.

test('parseEntradioTicketText: a 2-seat order yields ONE parsed ticket with ONE order-scoped identifier, not one per seat', () => {
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);

  assert.equal(parsed.ticketQuantity, 2);
  assert.equal(parsed.ticketIdentifier, '2354152');
});

test('parseEntradioTicketText: a 1-seat variant yields the SAME event identity as the 2-seat order -- only ticketQuantity and description differ', () => {
  // Drops the second seat block entirely, from its ticket code up to the
  // "Platba" section heading that bounds the tickets region.
  const oneSeatText = REAL_ENTRADIO_BODY_TEXT.replace(/2ZKN9JXVT[\s\S]*?(?=Platba\r\n-{3,})/, '');
  const oneSeat = parseEntradioTicketText(oneSeatText);
  const twoSeats = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);

  assert.equal(oneSeat.eventName, twoSeats.eventName);
  assert.equal(oneSeat.location, twoSeats.location);
  assert.equal(oneSeat.year, twoSeats.year);
  assert.equal(oneSeat.month, twoSeats.month);
  assert.equal(oneSeat.day, twoSeats.day);
  assert.equal(oneSeat.hour, twoSeats.hour);
  assert.equal(oneSeat.minute, twoSeats.minute);
  assert.equal(oneSeat.ticketIdentifier, twoSeats.ticketIdentifier);

  assert.equal(oneSeat.ticketQuantity, 1);
  assert.equal(oneSeat.description.includes('Vstupenky (1):'), true);
  assert.equal(oneSeat.description.includes('2ZKN9JXVT'), false);

  // ROUND 2: ticketCodes tracks the seat count the same way ticketQuantity
  // does -- one QR-code attachment per seat, never one per order.
  assert.deepEqual(oneSeat.ticketCodes, ['TM5X59GM']);
  assert.deepEqual(twoSeats.ticketCodes, ['TM5X59GM', '2ZKN9JXVT']);
});

// Section headings are anchored together with their dashes underline, not by
// a bare indexOf. This matters: the SAME body contains the prose sentence
// "Vstupenky není třeba tisknout..." well before the real "Vstupenky"
// section, and "Vaše platba byla úspěšně zaplacena" before the real "Platba"
// section. A bare indexOf on either word would scope the tickets region to
// the wrong span entirely.

test('parseEntradioTicketText: the earlier prose sentence containing the bare word "Vstupenky" is not mistaken for the tickets section heading', () => {
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);

  // Had the prose sentence won, the region would have started ~20 lines too
  // early and swept in no ticket-code lines at all.
  assert.equal(parsed.ticketQuantity, 2);
  assert.equal(parsed.description.includes('TM5X59GM'), true);
});

test('parseEntradioTicketText: with the whole tickets section removed, the parse still succeeds -- ticketQuantity is null and the seat block is omitted from the description', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace(/Vstupenky\r\n-{3,}[\s\S]*?(?=Platba\r\n-{3,})/, '');
  const parsed = parseEntradioTicketText(rawText);

  assert.equal(parsed.ticketQuantity, null);
  assert.equal(parsed.description.includes('Vstupenky ('), false);
  assert.equal(parsed.eventName, 'ČERNO, VÍR');
  assert.equal(parsed.location, 'Kino Metropol, Sokolská 572/25, 77900 Olomouc, Česká republika');

  // ROUND 2: no seat block means no codes to build QR URLs from -- an EMPTY
  // ARRAY, never null/undefined, so fetchEntradioAttachments can iterate it
  // unconditionally without a shape check.
  assert.deepEqual(parsed.ticketCodes, []);
});

// Seat fields are matched on their OWN line. The real sample leaves
// "Poschodí" and "Sleva" with an empty value, and a `\s+`-based pattern would
// jump the blank lines and capture the NEXT label's value -- silently
// rendering "Poschodí vlevo".

test('parseEntradioTicketText: the empty "Poschodí" label is omitted from the seat line, never filled in with the following field value', () => {
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);

  assert.equal(parsed.description.includes('Poschodí'), false);
  assert.equal(parsed.description.includes('TM5X59GM • Sekce vlevo, Řada 3, Místo 19'), true);
});

test('parseEntradioTicketText: a populated "Poschodí" value IS rendered, in the email\'s own field order', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace('Poschodí \r\n\r\n \r\n\r\nSekce vlevo\r\n\r\n \r\n\r\nŘada 3\r\n\r\n \r\n\r\nMísto 19', 'Poschodí 1\r\n\r\n \r\n\r\nSekce vlevo\r\n\r\n \r\n\r\nŘada 3\r\n\r\n \r\n\r\nMísto 19');
  const parsed = parseEntradioTicketText(rawText);

  assert.equal(parsed.description.includes('TM5X59GM • Poschodí 1, Sekce vlevo, Řada 3, Místo 19'), true);
});

// The venue arrives as "<venue>, <hall>" and this tenant named its only hall
// after the venue, so the real value stutters: "Kino Metropol, Kino
// Metropol". De-stuttering is safe rather than speculative -- it can only
// change a value whose segments genuinely repeat.

test('parseEntradioTicketText: the stuttered venue name is collapsed once, then joined to the street address', () => {
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);

  assert.equal(parsed.location, 'Kino Metropol, Sokolská 572/25, 77900 Olomouc, Česká republika');
});

test('parseEntradioTicketText: a normal non-repeating "<venue>, <hall>" pair passes through completely untouched', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace('*Kino Metropol, Kino Metropol*', '*Kino Metropol, Velký sál*');
  const parsed = parseEntradioTicketText(rawText);

  assert.equal(parsed.location, 'Kino Metropol, Velký sál, Sokolská 572/25, 77900 Olomouc, Česká republika');
});

test('parseEntradioTicketText: a venue with no address line still yields a usable location rather than a throw', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace(' Sokolská 572/25, 77900 Olomouc, Česká republika', '');
  const parsed = parseEntradioTicketText(rawText);

  assert.equal(parsed.location, 'Kino Metropol');
});

test('parseEntradioTicketText: LF-only and CR-only variants of the same fixture parse identically -- separator-agnostic, same convention as the other three parsers', () => {
  const lfOnly = REAL_ENTRADIO_BODY_TEXT.replace(/\r\n/g, '\n');
  const crOnly = REAL_ENTRADIO_BODY_TEXT.replace(/\r\n/g, '\r');

  assert.deepEqual(parseEntradioTicketText(lfOnly), parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT));
  assert.deepEqual(parseEntradioTicketText(crOnly), parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT));
});

// Controlled throws. Every one must carry the FULL raw text untruncated, per
// this file's diagnostic-on-failure convention -- the owner's failure
// notification email is the next diagnostic artifact.

test('parseEntradioTicketText: a body with no dash-underlined "Událost" section throws a controlled error carrying the FULL raw text', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace('Událost\r\n', 'Udalost\r\n');

  assert.throws(
    () => parseEntradioTicketText(rawText),
    (err) => {
      assert.match(err.message, /no dash-underlined "Událost" section heading found/);
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseEntradioTicketText: a body with no dash-underlined "Místo konání" section throws a controlled error carrying the FULL raw text', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace('Místo konání\r\n', 'Misto konani\r\n');

  assert.throws(
    () => parseEntradioTicketText(rawText),
    (err) => {
      assert.match(err.message, /no dash-underlined "Místo konání" section heading found/);
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseEntradioTicketText: a body with no bold event name throws a controlled error carrying the FULL raw text', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace('*ČERNO, VÍR*', 'ČERNO, VÍR');

  assert.throws(
    () => parseEntradioTicketText(rawText),
    (err) => {
      assert.match(err.message, /no bold event name/);
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseEntradioTicketText: a body with no bold venue name throws a controlled error carrying the FULL raw text', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace('*Kino Metropol, Kino Metropol*', 'Kino Metropol');

  assert.throws(
    () => parseEntradioTicketText(rawText),
    (err) => {
      assert.match(err.message, /no bold venue name/);
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseEntradioTicketText: hour out of range throws with "Hour out of range" and the FULL raw text', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace('27. 9. 2026, 17:30', '27. 9. 2026, 25:30');

  assert.throws(
    () => parseEntradioTicketText(rawText),
    (err) => {
      assert.match(err.message, /Hour out of range \(0-23\)/);
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseEntradioTicketText: minute out of range throws with "Minute out of range" and the FULL raw text', () => {
  const rawText = REAL_ENTRADIO_BODY_TEXT.replace('27. 9. 2026, 17:30', '27. 9. 2026, 17:75');

  assert.throws(
    () => parseEntradioTicketText(rawText),
    (err) => {
      assert.match(err.message, /Minute out of range \(0-59\)/);
      assert.ok(err.message.includes(rawText), 'error message should include the full raw text');
      return true;
    }
  );
});

// --- Entradio wiring ---------------------------------------------------------

test('parseEntradioTicketText: TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL is wired to the exported parser', () => {
  assert.strictEqual(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL['no-reply@app.entradio.cz'], parseEntradioTicketText);
});

test('Entradio has NO OCR/PDF-TEXT-parsing pipeline: TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL has no no-reply@app.entradio.cz key', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL, 'no-reply@app.entradio.cz'), false);
});

// A DELIBERATE absence, not an omission: an Entradio confirmation carries no
// ticket PDF at all -- its only attachment is the venue's terms and
// conditions (VOP_Metropol.pdf), so a finder registered here could only ever
// attach the wrong document to the owner's calendar.
test('Entradio is deliberately NOT registered in TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL -- its only PDF is the venue terms, never a ticket', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL, 'no-reply@app.entradio.cz'), false);
});

// THE DIRECT REPRODUCTION of the reported bug, against the SHIPPED default
// config rather than a hand-built portal list: before this fix the sender
// resolved to no portal and the message produced ZERO jobs -- silently, with
// no error anywhere. It must now produce exactly one body-mode job, and the
// terms-and-conditions PDF must not turn it into a pdf-mode job or a second
// job.

test('resolveTicketProcessingJobs: an Entradio message resolves against the SHIPPED default portals and yields exactly one "body"-mode job (was ZERO before this fix)', () => {
  const { TICKETING_PORTALS_ACTION_CONFIG } = require('../src/07-action-cfg-ticketing-portals.js');
  const portals = TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals;
  const message = fakeMessage('Kino Metropol <no-reply@app.entradio.cz>', [fakeAttachment('VOP_Metropol.pdf', 'application/pdf')]);

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
  assert.equal(jobs[0].message, message);
  assert.equal(jobs[0].portal.identifyingEmail, 'no-reply@app.entradio.cz');
});

test('resolveTicketingPortal: the real "Kino Metropol <no-reply@app.entradio.cz>" From header now resolves against the shipped defaults (it returned null before this fix)', () => {
  const { TICKETING_PORTALS_ACTION_CONFIG } = require('../src/07-action-cfg-ticketing-portals.js');
  const portal = resolveTicketingPortal('Kino Metropol <no-reply@app.entradio.cz>', TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals);

  assert.notEqual(portal, null);
  assert.equal(portal.identifyingEmail, 'no-reply@app.entradio.cz');
});

// appliesTo is a SECOND, independent gate -- dispatchActions consults it
// before run, and it repeats the portal+registry lookup rather than reusing
// resolveTicketProcessingJobs. A registration that satisfied only one of the
// two would still leave the email silently unprocessed, so both are pinned.
test('TICKETING_PORTALS_ACTION.appliesTo: claims an Entradio thread whose only attachment is the venue terms PDF (returned false before this fix)', () => {
  const message = fakeMessage('Kino Metropol <no-reply@app.entradio.cz>', [fakeAttachment('VOP_Metropol.pdf', 'application/pdf')]);
  const thread = {
    getMessages: function () {
      return [message];
    },
  };

  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true);
});

test('TICKETING_PORTALS_ACTION.appliesTo: still returns false for an unrelated sender -- the new entry widened nothing else', () => {
  const thread = {
    getMessages: function () {
      return [fakeMessage('someone@unrelated-sender.example', [])];
    },
  };

  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), false);
});

test('TICKETING_PORTALS_ACTION_CONFIG: the shipped default seeds a FOURTH entry for no-reply@app.entradio.cz, and resolveTicketingCalendarId falls back to the passed global default for it', () => {
  const { TICKETING_PORTALS_ACTION_CONFIG } = require('../src/07-action-cfg-ticketing-portals.js');
  const fourthPortal = TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals[3];

  assert.deepEqual(fourthPortal, { identifyingEmail: 'no-reply@app.entradio.cz', calendarId: null, insertPdfIntoEvent: false });
  assert.equal(resolveTicketingCalendarId(fourthPortal, 'DEFAULT_CAL'), 'DEFAULT_CAL');
});

// ============================================================================
// ROUND 2 (debug/entradio-portal-not-supported): REAL TICKET-FILE AND QR-CODE
// CALENDAR ATTACHMENTS FOR ENTRADIO
// ============================================================================
//
// WHAT CHANGED AND WHY: round 1 shipped the portal registration + body parser,
// which fixed the reported "no event, no error" silent skip. Before live
// verification the owner expanded the scope: an Entradio confirmation carries
// no ticket file in the message at all, so the created event was going to be a
// bare event with nothing to show at the door. Round 2 fetches the real
// artifacts over HTTP -- the ticket file behind the "STÁHNOUT VSTUPENKY" link,
// and one QR-code image PER SEAT from Entradio's own qrcode endpoint -- and
// attaches them to the Calendar event.
//
// OWNER-SETTLED DECISIONS these tests encode (asked and answered, not
// re-derived here):
//   - Every seat's QR code is its OWN Calendar attachment, and it is ALWAYS
//     attempted -- never gated by insertPdfIntoEvent.
//   - The ticket-file download IS gated by insertPdfIntoEvent, the same toggle
//     the other three portals already use.
//   - Both land in the EXISTING shared CONFIG.ticketAttachmentDriveFolderName
//     folder. No new folder.
//   - A total attachment failure NEVER blocks event creation; it only sends a
//     separate notification email.
//
// THIS IS THIS CODEBASE'S FIRST-EVER OUTBOUND HTTP CALL, which is why the
// appsscript.json scope test below exists and why every fetch path is proven
// NON-THROWING rather than merely proven correct on the happy path.

// --- appsscript.json: the new OAuth scope -----------------------------------
//
// UrlFetchApp is unusable without script.external_request, and an Apps Script
// project that calls it without the scope declared fails at RUNTIME, inside the
// trigger, where the owner sees it only as a failed execution. Pinning it in
// the manifest is the only pre-deployment guard available.

function readAppsScriptManifest() {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'appsscript.json'), 'utf8'));
}

test('appsscript.json: declares script.external_request -- without it UrlFetchApp fails at runtime inside the trigger (ROUND 2, this codebase\'s first outbound HTTP)', () => {
  const manifest = readAppsScriptManifest();

  assert.equal(manifest.oauthScopes.includes('https://www.googleapis.com/auth/script.external_request'), true);
});

test('appsscript.json: every pre-round-2 scope is STILL declared -- the new scope is additive, it replaces nothing (a dropped scope would silently break another action)', () => {
  const manifest = readAppsScriptManifest();

  [
    'https://www.googleapis.com/auth/gmail.modify',
    'https://www.googleapis.com/auth/script.scriptapp',
    'https://www.googleapis.com/auth/calendar',
    'https://www.googleapis.com/auth/script.send_mail',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/drive',
    'https://www.googleapis.com/auth/documents',
  ].forEach(function (scope) {
    assert.equal(manifest.oauthScopes.includes(scope), true, 'missing pre-existing scope: ' + scope);
  });
});

// --- extractEntradioTicketCodes ---------------------------------------------
//
// The RAW codes, as a SIBLING of extractEntradioTicketLines rather than a
// change to it: that function returns pre-formatted description LINES and is
// already covered by its own tests, so repurposing its return shape would have
// meant rewriting working assertions to serve a new caller.

test('extractEntradioTicketCodes: returns the raw per-seat codes from the tickets region, in the email\'s own order', () => {
  const region = [
    'TM5X59GM • 230 Kč',
    'Sekce vlevo',
    'Řada 3',
    'Místo 19',
    '',
    '2ZKN9JXVT • 230 Kč',
    'Sekce vlevo',
    'Řada 3',
    'Místo 18',
  ].join('\r\n');

  assert.deepEqual(extractEntradioTicketCodes(region), ['TM5X59GM', '2ZKN9JXVT']);
});

test('extractEntradioTicketCodes: a region with no ticket-code lines yields [] rather than null -- callers iterate it unconditionally', () => {
  assert.deepEqual(extractEntradioTicketCodes('Platba\r\n------\r\nCelkem 460 Kč'), []);
});

test('extractEntradioTicketCodes: agrees seat-for-seat with extractEntradioTicketLines on the real fixture -- the two extractors can never drift apart silently', () => {
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);

  // Every code must head its own description line. If one extractor's scan
  // changed and the other's did not, the QR attachments would silently stop
  // matching the seats listed in the event description.
  assert.equal(parsed.ticketCodes.length, parsed.ticketQuantity);
  parsed.ticketCodes.forEach(function (code) {
    const headedLines = parsed.description.split('\n').filter(function (line) {
      return line.indexOf(code) === 0;
    });
    assert.equal(headedLines.length, 1, 'code ' + code + ' must head exactly one description line');
  });
});

// --- findEntradioTicketDownloadUrl ------------------------------------------
//
// REAL HTML SHAPE, taken verbatim from the owner's sample .eml (text/html part,
// decoded quoted-printable -> UTF-8, lines 517 and 528). Only the
// per-recipient SendGrid tracking tokens are replaced with placeholders -- the
// tag structure, attribute order, styling and inner text are the real thing,
// because that structure IS what the pattern anchors on.
//
// THE NEAR-MISS THIS FIXTURE EXISTS TO PROVE: the very next button in the same
// email is "STÁHNOUT JAKO DÁREK" (download as a gift) -- an identically shaped
// anchor with a DIFFERENT URL. A pattern anchored on "STÁHNOUT" alone would
// fetch the gift artifact, and neither response validator could catch it: the
// gift link also answers 200 with a non-HTML body. Same class of trap as the
// gate-opening time round 1 found in the plain body.

const REAL_ENTRADIO_TICKETS_ANCHOR =
  '                  <a href="https://u00000000.ct.sendgrid.net/ls/click?upn=u001.EXAMPLE-TICKETS-TOKEN" ' +
  'style="background-color:#6A1B9A; border:1px solid #6A1B9A; border-color:#6A1B9A; border-radius:4px; border-width:1px; ' +
  'color:#FFFFFF; display:inline-block; font-size:14px; font-weight:bold; letter-spacing:0px; line-height:normal; ' +
  'padding:10px 16px 10px 16px; text-align:center; text-decoration:none; border-style:solid; ' +
  'font-family:verdana,geneva,sans-serif;" target="_blank">STÁHNOUT VSTUPENKY</a>';

const REAL_ENTRADIO_GIFT_ANCHOR =
  '                  <a href="https://u00000000.ct.sendgrid.net/ls/click?upn=u001.EXAMPLE-GIFT-TOKEN" ' +
  'style="background-color:#FFFFFF; border:1px solid #6A1B9A; border-color:#6A1B9A; border-radius:4px; border-width:1px; ' +
  'color:#6A1B9A; display:inline-block; font-size:14px; font-weight:bold; letter-spacing:0px; line-height:normal; ' +
  'padding:10px 16px 10px 16px; text-align:center; text-decoration:none; border-style:solid; ' +
  'font-family:verdana,geneva,sans-serif;" target="_blank">STÁHNOUT JAKO DÁREK</a>';

const REAL_ENTRADIO_HTML_BODY = [
  '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd">',
  '<html><body>',
  '  <table><tr><td>',
  '    <img src="https://app.entradio.cz/qrcode?code=TM5X59GM&size=200" alt="QR" width="200" height="200" />',
  '    <img src="https://app.entradio.cz/qrcode?code=2ZKN9JXVT&size=200" alt="QR" width="200" height="200" />',
  '  </td></tr></table>',
  '  <table><tr><td align="center" style="padding:0;">',
  REAL_ENTRADIO_TICKETS_ANCHOR,
  '  </td></tr>',
  '  <tr><td align="center" style="padding:0;">',
  REAL_ENTRADIO_GIFT_ANCHOR,
  '  </td></tr></table>',
  '</body></html>',
].join('\r\n');

const EXPECTED_ENTRADIO_DOWNLOAD_URL = 'https://u00000000.ct.sendgrid.net/ls/click?upn=u001.EXAMPLE-TICKETS-TOKEN';

test('findEntradioTicketDownloadUrl: extracts the STÁHNOUT VSTUPENKY href from the real HTML body', () => {
  assert.equal(findEntradioTicketDownloadUrl(REAL_ENTRADIO_HTML_BODY), EXPECTED_ENTRADIO_DOWNLOAD_URL);
});

test('findEntradioTicketDownloadUrl: never returns the "STÁHNOUT JAKO DÁREK" gift link that sits 11 lines below it in the same email', () => {
  const url = findEntradioTicketDownloadUrl(REAL_ENTRADIO_HTML_BODY);

  assert.equal(url.includes('GIFT'), false);
  assert.equal(url, EXPECTED_ENTRADIO_DOWNLOAD_URL);
});

test('findEntradioTicketDownloadUrl: the tickets link is selected STRUCTURALLY, not by position -- it still wins when the gift anchor comes FIRST', () => {
  const reordered = [
    '<html><body><table>',
    '  <tr><td>' + REAL_ENTRADIO_GIFT_ANCHOR + '</td></tr>',
    '  <tr><td>' + REAL_ENTRADIO_TICKETS_ANCHOR + '</td></tr>',
    '</table></body></html>',
  ].join('\r\n');

  assert.equal(findEntradioTicketDownloadUrl(reordered), EXPECTED_ENTRADIO_DOWNLOAD_URL);
});

test('findEntradioTicketDownloadUrl: an HTML body with ONLY the gift anchor returns null -- a controlled miss, never the wrong URL', () => {
  const giftOnly = '<html><body><table><tr><td>' + REAL_ENTRADIO_GIFT_ANCHOR + '</td></tr></table></body></html>';

  assert.equal(findEntradioTicketDownloadUrl(giftOnly), null);
});

test('findEntradioTicketDownloadUrl: null, undefined and empty input all return null rather than throwing', () => {
  assert.equal(findEntradioTicketDownloadUrl(null), null);
  assert.equal(findEntradioTicketDownloadUrl(undefined), null);
  assert.equal(findEntradioTicketDownloadUrl(''), null);
});

test('findEntradioTicketDownloadUrl: tolerates arbitrary attributes on EITHER side of href, including none at all', () => {
  const attributesBefore = '<a class="btn" data-x="1" href="https://example.test/t" target="_blank">STÁHNOUT VSTUPENKY</a>';
  const noOtherAttributes = '<a href="https://example.test/t">STÁHNOUT VSTUPENKY</a>';

  assert.equal(findEntradioTicketDownloadUrl(attributesBefore), 'https://example.test/t');
  assert.equal(findEntradioTicketDownloadUrl(noOtherAttributes), 'https://example.test/t');
});

test('findEntradioTicketDownloadUrl: tolerates whitespace/newlines between the tag and its inner text', () => {
  const spaced = '<a href="https://example.test/t" target="_blank">\r\n  STÁHNOUT VSTUPENKY\r\n</a>';

  assert.equal(findEntradioTicketDownloadUrl(spaced), 'https://example.test/t');
});

test('findEntradioTicketDownloadUrl: an HTML-escaped &amp; in the href is decoded -- an un-decoded one would produce a URL that fetches nothing', () => {
  const escaped = '<a href="https://example.test/t?a=1&amp;b=2" target="_blank">STÁHNOUT VSTUPENKY</a>';

  assert.equal(findEntradioTicketDownloadUrl(escaped), 'https://example.test/t?a=1&b=2');
});

// --- buildEntradioQrCodeUrl -------------------------------------------------
//
// THE URL TEMPLATE IS NOT INVENTED: the real email's HTML renders each seat's
// QR inline as <img src="https://app.entradio.cz/qrcode?code=TM5X59GM&size=200">
// for exactly the two codes the body parser extracts. This function reproduces
// Entradio's own endpoint.

test('buildEntradioQrCodeUrl: reproduces the real per-seat QR endpoint observed in the sample email\'s own <img> tags', () => {
  assert.equal(buildEntradioQrCodeUrl('TM5X59GM'), 'https://app.entradio.cz/qrcode?code=TM5X59GM&size=200');
  assert.equal(buildEntradioQrCodeUrl('2ZKN9JXVT'), 'https://app.entradio.cz/qrcode?code=2ZKN9JXVT&size=200');
});

test('buildEntradioQrCodeUrl: percent-encodes the code -- an unencoded separator would silently truncate the query string', () => {
  assert.equal(buildEntradioQrCodeUrl('A&B=C D'), 'https://app.entradio.cz/qrcode?code=A%26B%3DC%20D&size=200');
});

// --- response validators ----------------------------------------------------
//
// muteHttpExceptions is required precisely so a non-200 arrives as a VALUE
// rather than a throw; these two functions are what turn that value into a
// decision. The text/html rejection is the important one: an expired SendGrid
// click wrapper, or a login wall, answers 200 with an HTML page -- saving that
// to Drive and attaching it to the calendar would look like a success and be
// worthless at the door.

test('isEntradioTicketFileResponseAcceptable: a 200 with a real file content-type is accepted', () => {
  assert.equal(isEntradioTicketFileResponseAcceptable(200, 'application/pdf'), true);
  assert.equal(isEntradioTicketFileResponseAcceptable(200, 'application/octet-stream'), true);
  assert.equal(isEntradioTicketFileResponseAcceptable(200, 'image/png'), true);
});

test('isEntradioTicketFileResponseAcceptable: a 200 that returns text/html is REJECTED -- that is a login/error page, not a ticket', () => {
  assert.equal(isEntradioTicketFileResponseAcceptable(200, 'text/html'), false);
  assert.equal(isEntradioTicketFileResponseAcceptable(200, 'text/html; charset=utf-8'), false);
  assert.equal(isEntradioTicketFileResponseAcceptable(200, 'TEXT/HTML; charset=UTF-8'), false);
});

test('isEntradioTicketFileResponseAcceptable: any non-200 is rejected, including a redirect followRedirects failed to resolve', () => {
  assert.equal(isEntradioTicketFileResponseAcceptable(302, 'application/pdf'), false);
  assert.equal(isEntradioTicketFileResponseAcceptable(403, 'application/pdf'), false);
  assert.equal(isEntradioTicketFileResponseAcceptable(404, 'application/pdf'), false);
  assert.equal(isEntradioTicketFileResponseAcceptable(500, 'application/pdf'), false);
});

test('isEntradioQrCodeResponseAcceptable: a 200 with an image/* content-type is accepted, case-insensitively', () => {
  assert.equal(isEntradioQrCodeResponseAcceptable(200, 'image/png'), true);
  assert.equal(isEntradioQrCodeResponseAcceptable(200, 'IMAGE/PNG'), true);
  assert.equal(isEntradioQrCodeResponseAcceptable(200, 'image/jpeg'), true);
});

test('isEntradioQrCodeResponseAcceptable: a QR endpoint is held to a STRICTER rule than the ticket file -- anything not image/* is rejected even at 200', () => {
  assert.equal(isEntradioQrCodeResponseAcceptable(200, 'text/html'), false);
  assert.equal(isEntradioQrCodeResponseAcceptable(200, 'application/pdf'), false);
  assert.equal(isEntradioQrCodeResponseAcceptable(200, 'application/octet-stream'), false);
  assert.equal(isEntradioQrCodeResponseAcceptable(200, ''), false);
  assert.equal(isEntradioQrCodeResponseAcceptable(500, 'image/png'), false);
});

// --- filenames --------------------------------------------------------------
//
// buildTicketAttachmentFilename hardcodes ".pdf", which is exactly why it is
// not reused here: the real format behind the Entradio download link is
// UNVERIFIED until live-tested, so the extension has to come from the fetched
// blob's own content-type rather than from an assumption.

test('entradioFileExtensionForMimeType: maps the formats a ticket download plausibly returns', () => {
  assert.equal(entradioFileExtensionForMimeType('application/pdf'), '.pdf');
  assert.equal(entradioFileExtensionForMimeType('image/png'), '.png');
  assert.equal(entradioFileExtensionForMimeType('image/jpeg'), '.jpg');
  assert.equal(entradioFileExtensionForMimeType('application/zip'), '.zip');
});

test('entradioFileExtensionForMimeType: strips content-type parameters and lowercases before matching', () => {
  assert.equal(entradioFileExtensionForMimeType('Application/PDF; charset=binary'), '.pdf');
  assert.equal(entradioFileExtensionForMimeType('  image/png  '), '.png');
});

test('entradioFileExtensionForMimeType: an unknown or missing content-type yields NO extension -- an honest missing suffix beats a confidently wrong one', () => {
  assert.equal(entradioFileExtensionForMimeType('application/octet-stream'), '');
  assert.equal(entradioFileExtensionForMimeType('application/x-unheard-of'), '');
  assert.equal(entradioFileExtensionForMimeType(''), '');
  assert.equal(entradioFileExtensionForMimeType(null), '');
  assert.equal(entradioFileExtensionForMimeType(undefined), '');
});

test('buildEntradioTicketAttachmentFilename: follows the shared "{event} - {YYYY-MM-DD} - {identifier}" convention, with the extension derived from the blob', () => {
  const components = { year: 2026, month: 8, day: 27, hour: 17, minute: 30 };

  assert.equal(
    buildEntradioTicketAttachmentFilename('ČERNO, VÍR', components, '2354152', 'application/pdf'),
    'ČERNO, VÍR - 2026-09-27 - 2354152.pdf'
  );
  assert.equal(
    buildEntradioTicketAttachmentFilename('ČERNO, VÍR', components, '2354152', 'application/zip'),
    'ČERNO, VÍR - 2026-09-27 - 2354152.zip'
  );
});

// THE DRIFT GUARD for the deliberate duplication: this function reimplements
// buildTicketAttachmentFilename's stem rather than delegating to it, so that
// the three already-live portals' naming path is not touched at all. That
// choice is only safe while the two agree -- so pin it.
test('buildEntradioTicketAttachmentFilename: produces the EXACT same name as buildTicketAttachmentFilename when the blob is a PDF -- the two must never drift apart', () => {
  const components = { year: 2026, month: 8, day: 27 };

  assert.equal(
    buildEntradioTicketAttachmentFilename('ČERNO, VÍR', components, '2354152', 'application/pdf'),
    buildTicketAttachmentFilename('ČERNO, VÍR', components, '2354152')
  );
  assert.equal(
    buildEntradioTicketAttachmentFilename('Tajný ostrov', { year: 2026, month: 7, day: 7 }, null, 'application/pdf'),
    buildTicketAttachmentFilename('Tajný ostrov', { year: 2026, month: 7, day: 7 }, null)
  );
});

test('buildEntradioTicketAttachmentFilename: a null ticketIdentifier omits the segment entirely, never the literal word "null" (the round-4 Kino Art incident)', () => {
  const name = buildEntradioTicketAttachmentFilename('ČERNO, VÍR', { year: 2026, month: 8, day: 27 }, null, 'application/pdf');

  assert.equal(name, 'ČERNO, VÍR - 2026-09-27.pdf');
  assert.equal(name.includes('null'), false);
});

test('buildEntradioTicketAttachmentFilename: filesystem-unsafe characters in the event name are sanitized', () => {
  assert.equal(
    buildEntradioTicketAttachmentFilename('AC/DC: Live?', { year: 2026, month: 0, day: 5 }, '9', 'application/pdf'),
    'AC-DC- Live- - 2026-01-05 - 9.pdf'
  );
});

test('buildEntradioQrCodeFilename: one file per seat, named "{event} - QR - {code}.png"', () => {
  assert.equal(buildEntradioQrCodeFilename('ČERNO, VÍR', 'TM5X59GM'), 'ČERNO, VÍR - QR - TM5X59GM.png');
  assert.equal(buildEntradioQrCodeFilename('ČERNO, VÍR', '2ZKN9JXVT'), 'ČERNO, VÍR - QR - 2ZKN9JXVT.png');
});

test('buildEntradioQrCodeFilename: the two seats of one order produce DISTINCT filenames -- the code is what disambiguates them', () => {
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);
  const names = parsed.ticketCodes.map(function (code) {
    return buildEntradioQrCodeFilename(parsed.eventName, code);
  });

  assert.equal(names.length, 2);
  assert.notEqual(names[0], names[1]);
});

test('buildEntradioQrCodeFilename: sanitizes both the event name and the code', () => {
  assert.equal(buildEntradioQrCodeFilename('AC/DC', 'A/B'), 'AC-DC - QR - A-B.png');
});

// --- buildTicketCalendarEventResource ---------------------------------------
//
// EXTRACTED FROM createTicketCalendarEvent so that round 2's third-parameter
// change (a single attachmentInfo object -> an ARRAY of attachments, each
// carrying its OWN mimeType) is PROVABLE rather than merely reviewed.
// createTicketCalendarEvent keeps only the two GAS calls it cannot shed
// (CalendarApp.getCalendarById().getTimeZone(), Calendar.Events.insert).
//
// THE BLAST-RADIUS TEST is the first one below: enigoo.cz, Kino Art and
// Ticketmaster CZ all now pass a ONE-ELEMENT array with mimeType
// 'application/pdf' where they used to pass a bare object, and the resource
// that reaches Calendar.Events.insert must be byte-for-byte what it was
// before round 2.

const ENIGOO_SHAPED_PARSED_TICKET = {
  eventName: 'Letní hudební festival',
  location: 'Nádvoří kulturního domu',
  year: 2026,
  month: 7,
  day: 15,
  hour: 19,
  minute: 0,
  ticketIdentifier: '24601',
};

test('buildTicketCalendarEventResource: a one-element PDF array produces EXACTLY the pre-round-2 resource -- the three live portals are provably unaffected by the signature change', () => {
  const built = buildTicketCalendarEventResource(ENIGOO_SHAPED_PARSED_TICKET, 'Europe/Prague', [
    {
      fileId: 'FILE_ID',
      fileUrl: 'https://drive.example/FILE_ID',
      title: 'Letní hudební festival - 2026-08-15 - 24601.pdf',
      mimeType: 'application/pdf',
    },
  ]);

  assert.deepEqual(built.resource, {
    summary: 'Letní hudební festival',
    location: 'Nádvoří kulturního domu',
    start: { dateTime: '2026-08-15T19:00:00', timeZone: 'Europe/Prague' },
    end: { dateTime: '2026-08-15T21:00:00', timeZone: 'Europe/Prague' },
    extendedProperties: { private: { ticketIdentifier: '24601' } },
    attachments: [
      {
        fileId: 'FILE_ID',
        fileUrl: 'https://drive.example/FILE_ID',
        title: 'Letní hudební festival - 2026-08-15 - 24601.pdf',
        mimeType: 'application/pdf',
      },
    ],
  });
  assert.deepEqual(built.optionalArgs, { supportsAttachments: true });
});

test('buildTicketCalendarEventResource: with NO attachments the resource has no attachments key and supportsAttachments is never set -- unchanged no-attachment behavior', () => {
  const forEmptyArray = buildTicketCalendarEventResource(ENIGOO_SHAPED_PARSED_TICKET, 'Europe/Prague', []);
  const forNull = buildTicketCalendarEventResource(ENIGOO_SHAPED_PARSED_TICKET, 'Europe/Prague', null);
  const forUndefined = buildTicketCalendarEventResource(ENIGOO_SHAPED_PARSED_TICKET, 'Europe/Prague', undefined);

  [forEmptyArray, forNull, forUndefined].forEach(function (built) {
    assert.equal(Object.prototype.hasOwnProperty.call(built.resource, 'attachments'), false);
    assert.deepEqual(built.optionalArgs, {});
  });
});

test('buildTicketCalendarEventResource: EVERY attachment keeps its OWN mimeType -- mimeType is no longer hardcoded to application/pdf', () => {
  const built = buildTicketCalendarEventResource(ENIGOO_SHAPED_PARSED_TICKET, 'Europe/Prague', [
    { fileId: 'F1', fileUrl: 'u1', title: 'ticket.pdf', mimeType: 'application/pdf' },
    { fileId: 'F2', fileUrl: 'u2', title: 'qr-a.png', mimeType: 'image/png' },
    { fileId: 'F3', fileUrl: 'u3', title: 'qr-b.png', mimeType: 'image/png' },
  ]);

  assert.equal(built.resource.attachments.length, 3);
  assert.deepEqual(
    built.resource.attachments.map(function (a) {
      return a.mimeType;
    }),
    ['application/pdf', 'image/png', 'image/png']
  );
  // Order is preserved: the ticket file first, then one QR per seat in seat
  // order, which is how they render on the calendar event.
  assert.deepEqual(
    built.resource.attachments.map(function (a) {
      return a.title;
    }),
    ['ticket.pdf', 'qr-a.png', 'qr-b.png']
  );
  assert.deepEqual(built.optionalArgs, { supportsAttachments: true });
});

test('buildTicketCalendarEventResource: description is set only when the parsed ticket carries one (enigoo.cz and Kino Art never do)', () => {
  const withoutDescription = buildTicketCalendarEventResource(ENIGOO_SHAPED_PARSED_TICKET, 'Europe/Prague', []);
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);
  const withDescription = buildTicketCalendarEventResource(parsed, 'Europe/Prague', []);

  assert.equal(Object.prototype.hasOwnProperty.call(withoutDescription.resource, 'description'), false);
  assert.equal(withDescription.resource.description, parsed.description);
});

test('buildTicketCalendarEventResource: a parser that could not extract a ticketIdentifier produces no extendedProperties tag at all', () => {
  const untagged = Object.assign({}, ENIGOO_SHAPED_PARSED_TICKET, { ticketIdentifier: null });
  const built = buildTicketCalendarEventResource(untagged, 'Europe/Prague', []);

  assert.equal(Object.prototype.hasOwnProperty.call(built.resource, 'extendedProperties'), false);
});

test('buildTicketCalendarEventResource: the real Entradio order becomes ONE 17:30-19:30 event tagged with the order number', () => {
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);
  const built = buildTicketCalendarEventResource(parsed, 'Europe/Prague', []);

  assert.equal(built.resource.summary, 'ČERNO, VÍR');
  assert.equal(built.resource.location, 'Kino Metropol, Sokolská 572/25, 77900 Olomouc, Česká republika');
  assert.equal(built.resource.start.dateTime, '2026-09-27T17:30:00');
  assert.equal(built.resource.end.dateTime, '2026-09-27T19:30:00');
  assert.deepEqual(built.resource.extendedProperties, { private: { ticketIdentifier: '2354152' } });
});

// --- the attachment-fetcher registry ----------------------------------------

test('TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL: Entradio is wired to fetchEntradioAttachments', () => {
  assert.strictEqual(
    TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL['no-reply@app.entradio.cz'],
    fetchEntradioAttachments
  );
});

// THE "EXISTING PORTALS UNCHANGED" GUARD at the registry level: the new
// fetcher path must be reachable ONLY from Entradio. A key appearing here for
// any other portal would start making outbound HTTP calls on their behalf.
test('TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL: has NO key for any other portal -- Entradio is the only sender that triggers an outbound fetch', () => {
  assert.deepEqual(Object.keys(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL), ['no-reply@app.entradio.cz']);
});

test('the three pre-existing portals are still routed EXACTLY as before: same body parsers, same PDF finders, no attachment fetcher', () => {
  assert.strictEqual(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL['no-reply@enigoo.cz'], parseEnigooTicketText);
  assert.strictEqual(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL['rezervace@kinoart.cz'], parseKinoArtTicketText);
  assert.strictEqual(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL['noreply@ticketmaster.cz'], parseTicketmasterCzTicketText);
  assert.strictEqual(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL['rezervace@kinoart.cz'], findKinoArtTicketPdfAttachment);
  assert.strictEqual(
    TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL['noreply@ticketmaster.cz'],
    findTicketmasterCzTicketPdfAttachment
  );

  ['no-reply@enigoo.cz', 'rezervace@kinoart.cz', 'noreply@ticketmaster.cz'].forEach(function (sender) {
    assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL, sender), false);
  });
});

// --- fetchEntradioAttachments -----------------------------------------------
//
// The orchestrator IS unit-tested despite touching UrlFetchApp/DriveApp/CONFIG,
// using the same global-injection harness this repo already established for the
// transport-tickets and ICS actions (GAS concatenates every file into one
// shared global scope, so a bare `UrlFetchApp` reference resolves through
// globalThis under Node too). It is tested because its contract is a NEGATIVE
// one -- "never throws, always returns an array" -- and a negative contract
// cannot be verified by reading the happy path.

function entradioFakeBlob(contentType) {
  return {
    getContentType: function () {
      return contentType;
    },
  };
}

function withEntradioFetchGlobals(options, fn) {
  const previous = {
    CONFIG: global.CONFIG,
    UrlFetchApp: global.UrlFetchApp,
    DriveApp: global.DriveApp,
  };
  const realConsoleLog = console.log;
  const calls = { fetched: [], created: [], folders: [] };

  global.CONFIG = { ticketAttachmentDriveFolderName: 'GAS Email Manager - Tickets' };

  global.UrlFetchApp = {
    fetch: function (url, params) {
      calls.fetched.push({ url: url, params: params });
      const responder = options.respond(url);
      if (responder instanceof Error) {
        throw responder;
      }
      return {
        getResponseCode: function () {
          return responder.code;
        },
        getBlob: function () {
          return entradioFakeBlob(responder.contentType);
        },
      };
    },
  };

  let createdCount = 0;
  global.DriveApp = {
    getFoldersByName: function (name) {
      calls.folders.push(name);
      if (options.driveThrows) {
        throw new Error('Drive is unavailable');
      }
      return {
        hasNext: function () {
          return true;
        },
        next: function () {
          return {
            createFile: function (blob) {
              createdCount += 1;
              const record = { id: 'FILE_' + createdCount, name: null, contentType: blob.getContentType() };
              calls.created.push(record);
              return {
                getId: function () {
                  return record.id;
                },
                getUrl: function () {
                  return 'https://drive.example/' + record.id;
                },
                getName: function () {
                  return record.name;
                },
                setName: function (newName) {
                  record.name = newName;
                },
              };
            },
          };
        },
      };
    },
  };

  console.log = function () {};

  try {
    return fn(calls);
  } finally {
    console.log = realConsoleLog;
    Object.keys(previous).forEach(function (key) {
      if (previous[key] === undefined) {
        delete global[key];
      } else {
        global[key] = previous[key];
      }
    });
  }
}

function entradioFakeMessage(htmlBody) {
  return {
    getBody: function () {
      if (htmlBody instanceof Error) {
        throw htmlBody;
      }
      return htmlBody;
    },
  };
}

const ENTRADIO_PARSED_FOR_FETCH = {
  eventName: 'ČERNO, VÍR',
  year: 2026,
  month: 8,
  day: 27,
  ticketIdentifier: '2354152',
  ticketCodes: ['TM5X59GM', '2ZKN9JXVT'],
};

function entradioRespondOk(url) {
  if (url.indexOf('app.entradio.cz/qrcode') !== -1) {
    return { code: 200, contentType: 'image/png' };
  }
  return { code: 200, contentType: 'application/pdf' };
}

test('fetchEntradioAttachments: with insertPdfIntoEvent ON, returns the ticket file FIRST then one QR attachment per seat, all in the shared permanent folder', () => {
  withEntradioFetchGlobals({ respond: entradioRespondOk }, function (calls) {
    const attachments = fetchEntradioAttachments(entradioFakeMessage(REAL_ENTRADIO_HTML_BODY), ENTRADIO_PARSED_FOR_FETCH, {
      identifyingEmail: 'no-reply@app.entradio.cz',
      insertPdfIntoEvent: true,
    });

    assert.deepEqual(
      attachments.map(function (a) {
        return a.title;
      }),
      ['ČERNO, VÍR - 2026-09-27 - 2354152.pdf', 'ČERNO, VÍR - QR - TM5X59GM.png', 'ČERNO, VÍR - QR - 2ZKN9JXVT.png']
    );
    assert.deepEqual(
      attachments.map(function (a) {
        return a.mimeType;
      }),
      ['application/pdf', 'image/png', 'image/png']
    );
    attachments.forEach(function (a) {
      assert.equal(typeof a.fileId, 'string');
      assert.equal(a.fileUrl, 'https://drive.example/' + a.fileId);
    });

    // The EXISTING shared folder, never a new Entradio-specific one.
    assert.deepEqual(
      calls.folders.filter(function (name, i, all) {
        return all.indexOf(name) === i;
      }),
      ['GAS Email Manager - Tickets']
    );
  });
});

test('fetchEntradioAttachments: every fetch uses followRedirects AND muteHttpExceptions -- a SendGrid click wrapper IS a redirect, and a non-200 must arrive as a value not a throw', () => {
  withEntradioFetchGlobals({ respond: entradioRespondOk }, function (calls) {
    fetchEntradioAttachments(entradioFakeMessage(REAL_ENTRADIO_HTML_BODY), ENTRADIO_PARSED_FOR_FETCH, {
      identifyingEmail: 'no-reply@app.entradio.cz',
      insertPdfIntoEvent: true,
    });

    assert.equal(calls.fetched.length, 3);
    calls.fetched.forEach(function (call) {
      assert.equal(call.params.followRedirects, true);
      assert.equal(call.params.muteHttpExceptions, true);
    });
    assert.equal(calls.fetched[0].url, EXPECTED_ENTRADIO_DOWNLOAD_URL);
    assert.equal(calls.fetched[1].url, 'https://app.entradio.cz/qrcode?code=TM5X59GM&size=200');
    assert.equal(calls.fetched[2].url, 'https://app.entradio.cz/qrcode?code=2ZKN9JXVT&size=200');
  });
});

// THE OWNER'S EXPLICIT DECISION, pinned: a QR code is not a PDF, so the PDF
// toggle has no business gating it. A regression here would silently strip the
// one artifact that actually gets the owner through the door.
test('fetchEntradioAttachments: with insertPdfIntoEvent OFF, the QR codes are STILL fetched -- only the ticket-file download is gated by that toggle', () => {
  withEntradioFetchGlobals({ respond: entradioRespondOk }, function (calls) {
    const attachments = fetchEntradioAttachments(entradioFakeMessage(REAL_ENTRADIO_HTML_BODY), ENTRADIO_PARSED_FOR_FETCH, {
      identifyingEmail: 'no-reply@app.entradio.cz',
      insertPdfIntoEvent: false,
    });

    assert.deepEqual(
      attachments.map(function (a) {
        return a.title;
      }),
      ['ČERNO, VÍR - QR - TM5X59GM.png', 'ČERNO, VÍR - QR - 2ZKN9JXVT.png']
    );
    // The download link is never even fetched when the toggle is off.
    assert.equal(
      calls.fetched.some(function (call) {
        return call.url === EXPECTED_ENTRADIO_DOWNLOAD_URL;
      }),
      false
    );
  });
});

test('fetchEntradioAttachments: a ticket download answering 200 with text/html is rejected, but the QR codes still come through', () => {
  withEntradioFetchGlobals(
    {
      respond: function (url) {
        if (url.indexOf('app.entradio.cz/qrcode') !== -1) {
          return { code: 200, contentType: 'image/png' };
        }
        return { code: 200, contentType: 'text/html; charset=utf-8' };
      },
    },
    function () {
      const attachments = fetchEntradioAttachments(entradioFakeMessage(REAL_ENTRADIO_HTML_BODY), ENTRADIO_PARSED_FOR_FETCH, {
        identifyingEmail: 'no-reply@app.entradio.cz',
        insertPdfIntoEvent: true,
      });

      assert.equal(attachments.length, 2);
      assert.deepEqual(
        attachments.map(function (a) {
          return a.mimeType;
        }),
        ['image/png', 'image/png']
      );
    }
  );
});

test('fetchEntradioAttachments: ONE failing QR fetch does not take the other seat down with it', () => {
  withEntradioFetchGlobals(
    {
      respond: function (url) {
        if (url.indexOf('code=TM5X59GM') !== -1) {
          return { code: 500, contentType: 'text/plain' };
        }
        return entradioRespondOk(url);
      },
    },
    function () {
      const attachments = fetchEntradioAttachments(entradioFakeMessage(REAL_ENTRADIO_HTML_BODY), ENTRADIO_PARSED_FOR_FETCH, {
        identifyingEmail: 'no-reply@app.entradio.cz',
        insertPdfIntoEvent: true,
      });

      assert.deepEqual(
        attachments.map(function (a) {
          return a.title;
        }),
        ['ČERNO, VÍR - 2026-09-27 - 2354152.pdf', 'ČERNO, VÍR - QR - 2ZKN9JXVT.png']
      );
    }
  );
});

test('fetchEntradioAttachments: an HTML body with no STÁHNOUT VSTUPENKY link yields the QR codes only, never a throw', () => {
  withEntradioFetchGlobals({ respond: entradioRespondOk }, function () {
    const attachments = fetchEntradioAttachments(
      entradioFakeMessage('<html><body>no button here</body></html>'),
      ENTRADIO_PARSED_FOR_FETCH,
      { identifyingEmail: 'no-reply@app.entradio.cz', insertPdfIntoEvent: true }
    );

    assert.equal(attachments.length, 2);
  });
});

// THE NEGATIVE CONTRACT. processTicketFromMessageBody calls this BEFORE
// creating the calendar event, so anything escaping here would abort the event
// -- exactly the outcome the owner ruled out ("vytvořit událost i tak").
test('fetchEntradioAttachments: UrlFetchApp itself throwing returns [] -- it NEVER propagates, so the calendar event is never blocked by a network failure', () => {
  withEntradioFetchGlobals(
    {
      respond: function () {
        return new Error('DNS lookup failed');
      },
    },
    function () {
      const attachments = fetchEntradioAttachments(entradioFakeMessage(REAL_ENTRADIO_HTML_BODY), ENTRADIO_PARSED_FOR_FETCH, {
        identifyingEmail: 'no-reply@app.entradio.cz',
        insertPdfIntoEvent: true,
      });

      assert.deepEqual(attachments, []);
    }
  );
});

test('fetchEntradioAttachments: Drive throwing on every write returns [] rather than propagating', () => {
  withEntradioFetchGlobals({ respond: entradioRespondOk, driveThrows: true }, function () {
    const attachments = fetchEntradioAttachments(entradioFakeMessage(REAL_ENTRADIO_HTML_BODY), ENTRADIO_PARSED_FOR_FETCH, {
      identifyingEmail: 'no-reply@app.entradio.cz',
      insertPdfIntoEvent: true,
    });

    assert.deepEqual(attachments, []);
  });
});

test('fetchEntradioAttachments: message.getBody() throwing returns [] rather than propagating', () => {
  withEntradioFetchGlobals({ respond: entradioRespondOk }, function () {
    const attachments = fetchEntradioAttachments(
      entradioFakeMessage(new Error('body unavailable')),
      { eventName: 'ČERNO, VÍR', year: 2026, month: 8, day: 27, ticketIdentifier: '2354152', ticketCodes: [] },
      { identifyingEmail: 'no-reply@app.entradio.cz', insertPdfIntoEvent: true }
    );

    assert.deepEqual(attachments, []);
  });
});

test('fetchEntradioAttachments: a parsed ticket with no ticketCodes and the toggle off returns [] without any fetch at all', () => {
  withEntradioFetchGlobals({ respond: entradioRespondOk }, function (calls) {
    const attachments = fetchEntradioAttachments(
      entradioFakeMessage(REAL_ENTRADIO_HTML_BODY),
      { eventName: 'ČERNO, VÍR', year: 2026, month: 8, day: 27, ticketIdentifier: '2354152', ticketCodes: [] },
      { identifyingEmail: 'no-reply@app.entradio.cz', insertPdfIntoEvent: false }
    );

    assert.deepEqual(attachments, []);
    assert.equal(calls.fetched.length, 0);
  });
});

test('fetchEntradioAttachments: a parsed ticket missing ticketCodes entirely (an older shape) degrades to the ticket file only, never a throw', () => {
  withEntradioFetchGlobals({ respond: entradioRespondOk }, function () {
    const attachments = fetchEntradioAttachments(
      entradioFakeMessage(REAL_ENTRADIO_HTML_BODY),
      { eventName: 'ČERNO, VÍR', year: 2026, month: 8, day: 27, ticketIdentifier: '2354152' },
      { identifyingEmail: 'no-reply@app.entradio.cz', insertPdfIntoEvent: true }
    );

    assert.equal(attachments.length, 1);
    assert.equal(attachments[0].mimeType, 'application/pdf');
  });
});

test('fetchEntradioAttachments: END-TO-END from the REAL fixture -- parse the real body, then attach one ticket file plus exactly one QR per real seat code', () => {
  const parsed = parseEntradioTicketText(REAL_ENTRADIO_BODY_TEXT);

  withEntradioFetchGlobals({ respond: entradioRespondOk }, function () {
    const attachments = fetchEntradioAttachments(entradioFakeMessage(REAL_ENTRADIO_HTML_BODY), parsed, {
      identifyingEmail: 'no-reply@app.entradio.cz',
      insertPdfIntoEvent: true,
    });

    assert.equal(attachments.length, 1 + parsed.ticketCodes.length);
    parsed.ticketCodes.forEach(function (code) {
      assert.equal(
        attachments.some(function (a) {
          return a.title === 'ČERNO, VÍR - QR - ' + code + '.png';
        }),
        true
      );
    });
  });
});

// --- processTicketFromMessageBody: the ROUND 2 WIRING ------------------------
//
// WHY THESE EXIST, and why they were written AFTER the first two round-2
// commits: the mutation pass over round 2's new code killed 12 of 15 mutants,
// and the three survivors were all in this function -- "never concatenate the
// fetched attachments onto the event", "never send the zero-attachment
// notification", and a redundant inner catch. The first two are not obscure
// edge cases, they are ROUND 2'S ENTIRE POINT: with either one applied, every
// pure function below still behaved perfectly and the whole feature silently
// did nothing. A signal that cannot see that is not a signal.
//
// This function is GAS-only (GmailMessage/DriveApp/CalendarApp/Calendar/
// UrlFetchApp), which is why it had never been unit-tested. It is tested here
// through the same global-injection harness the transport-tickets and ICS
// actions already use for their own GAS-only pipelines: Apps Script
// concatenates every project file into ONE shared global scope, so a bare
// `CONFIG` / `UrlFetchApp` / `notifyOwnerOfTicketAttachmentFailure` reference
// resolves through globalThis under Node too.
//
// The THIRD test is this round's "existing portals provably unchanged" signal
// in its strongest available form: a Kino Art message driven end-to-end
// through the SAME changed function, asserting the event it produces still
// carries exactly one application/pdf attachment and that ZERO outbound HTTP
// calls were made on its behalf.

function withTicketBodyRunGlobals(options, fn) {
  const previous = {
    CONFIG: global.CONFIG,
    Calendar: global.Calendar,
    CalendarApp: global.CalendarApp,
    DriveApp: global.DriveApp,
    UrlFetchApp: global.UrlFetchApp,
    notifyOwnerOfTicketAttachmentFailure: global.notifyOwnerOfTicketAttachmentFailure,
  };
  const realConsoleLog = console.log;
  const calls = { inserted: [], fetched: [], notified: [], created: [] };

  global.CONFIG = {
    calendarId: 'DEFAULT_CAL',
    ticketAttachmentDriveFolderName: 'GAS Email Manager - Tickets',
  };

  global.CalendarApp = {
    getCalendarById: function () {
      return {
        getTimeZone: function () {
          return 'Europe/Prague';
        },
      };
    },
  };

  global.Calendar = {
    Events: {
      // No pre-existing tagged event: the dedup safety net never short-circuits
      // in these tests, so the creation path is always the one exercised.
      list: function () {
        return { items: [] };
      },
      insert: function (resource, calendarId, optionalArgs) {
        calls.inserted.push({ resource: resource, calendarId: calendarId, optionalArgs: optionalArgs });
      },
    },
  };

  global.UrlFetchApp = {
    fetch: function (url, params) {
      calls.fetched.push({ url: url, params: params });
      const responder = options.respond ? options.respond(url) : { code: 404, contentType: 'text/plain' };
      if (responder instanceof Error) {
        throw responder;
      }
      return {
        getResponseCode: function () {
          return responder.code;
        },
        getBlob: function () {
          return entradioFakeBlob(responder.contentType);
        },
      };
    },
  };

  let createdCount = 0;
  global.DriveApp = {
    getFoldersByName: function () {
      return {
        hasNext: function () {
          return true;
        },
        next: function () {
          return {
            createFile: function () {
              createdCount += 1;
              const record = { id: 'FILE_' + createdCount, name: null };
              calls.created.push(record);
              return {
                getId: function () {
                  return record.id;
                },
                getUrl: function () {
                  return 'https://drive.example/' + record.id;
                },
                getName: function () {
                  return record.name;
                },
                setName: function (newName) {
                  record.name = newName;
                },
              };
            },
          };
        },
      };
    },
  };

  // Lives in src/02-main.js. Under GAS both files share one global scope; under
  // Node it has to be wired the way the runtime would, same as the transport
  // action's own harness does for importIcsEventWithSequenceRetry.
  global.notifyOwnerOfTicketAttachmentFailure = function (eventName, calendarId, ticketIdentifier) {
    calls.notified.push({ eventName: eventName, calendarId: calendarId, ticketIdentifier: ticketIdentifier });
  };

  console.log = function () {};

  try {
    return fn(calls);
  } finally {
    console.log = realConsoleLog;
    Object.keys(previous).forEach(function (key) {
      if (previous[key] === undefined) {
        delete global[key];
      } else {
        global[key] = previous[key];
      }
    });
  }
}

function entradioBodyModeMessage() {
  return {
    getFrom: function () {
      return 'Kino Metropol <no-reply@app.entradio.cz>';
    },
    getPlainBody: function () {
      return REAL_ENTRADIO_BODY_TEXT;
    },
    getBody: function () {
      return REAL_ENTRADIO_HTML_BODY;
    },
    getAttachments: function () {
      return [fakeAttachment('VOP_Metropol.pdf', 'application/pdf')];
    },
    // quick-260921-gj0: processTicketFromMessageBody now calls
    // message.getDate() unconditionally (D-07) -- parseEntradioTicketText
    // takes a single parameter and ignores the extra argument, so the exact
    // date value here is inert; it only needs to exist so the call doesn't
    // throw.
    getDate: function () {
      return new Date(2026, 8, 20);
    },
    // quick-260921-gj0 round 2: processTicketFromMessageBody now ALSO calls
    // message.getSubject() unconditionally (D-25/D-27) -- same reasoning as
    // getDate() above, inert for parseEntradioTicketText.
    getSubject: function () {
      return 'Potvrzení objednávky Entradio';
    },
  };
}

const ENTRADIO_PORTAL_PDF_ON = {
  identifyingEmail: 'no-reply@app.entradio.cz',
  calendarId: 'KINO_CAL',
  insertPdfIntoEvent: true,
};

// KILLS THE "never concatenate the fetched attachments" MUTANT. Everything
// upstream of this line can be perfect and the owner still gets a bare event.
test('processTicketFromMessageBody: an Entradio message creates ONE event carrying the downloaded ticket file AND both seats\' QR codes as real Calendar attachments', () => {
  withTicketBodyRunGlobals({ respond: entradioRespondOk }, function (calls) {
    processTicketFromMessageBody(entradioBodyModeMessage(), ENTRADIO_PORTAL_PDF_ON);

    assert.equal(calls.inserted.length, 1);
    const insert = calls.inserted[0];

    assert.equal(insert.calendarId, 'KINO_CAL');
    assert.equal(insert.resource.summary, 'ČERNO, VÍR');
    assert.equal(insert.resource.start.dateTime, '2026-09-27T17:30:00');
    assert.equal(insert.resource.end.dateTime, '2026-09-27T19:30:00');
    assert.deepEqual(insert.resource.extendedProperties, { private: { ticketIdentifier: '2354152' } });

    assert.deepEqual(
      insert.resource.attachments.map(function (a) {
        return a.title;
      }),
      ['ČERNO, VÍR - 2026-09-27 - 2354152.pdf', 'ČERNO, VÍR - QR - TM5X59GM.png', 'ČERNO, VÍR - QR - 2ZKN9JXVT.png']
    );
    assert.deepEqual(
      insert.resource.attachments.map(function (a) {
        return a.mimeType;
      }),
      ['application/pdf', 'image/png', 'image/png']
    );
    // Without this the Calendar API silently drops the whole attachments array.
    assert.deepEqual(insert.optionalArgs, { supportsAttachments: true });

    // No attachment failure, so no notification.
    assert.equal(calls.notified.length, 0);
  });
});

test('processTicketFromMessageBody: with insertPdfIntoEvent OFF, the Entradio event still carries both QR codes and no ticket file', () => {
  withTicketBodyRunGlobals({ respond: entradioRespondOk }, function (calls) {
    processTicketFromMessageBody(entradioBodyModeMessage(), {
      identifyingEmail: 'no-reply@app.entradio.cz',
      calendarId: 'KINO_CAL',
      insertPdfIntoEvent: false,
    });

    assert.deepEqual(
      calls.inserted[0].resource.attachments.map(function (a) {
        return a.title;
      }),
      ['ČERNO, VÍR - QR - TM5X59GM.png', 'ČERNO, VÍR - QR - 2ZKN9JXVT.png']
    );
    assert.equal(calls.notified.length, 0);
  });
});

// KILLS THE "never send the zero-attachment notification" MUTANT, and pins the
// owner's explicit rule in the same assertion: "Vytvořit událost i tak, jen
// upozornit e-mailem" -- create the event regardless, just send a warning.
test('processTicketFromMessageBody: when NOTHING can be fetched, the event is STILL created and the owner is notified exactly once', () => {
  withTicketBodyRunGlobals(
    {
      respond: function () {
        return new Error('the network is down');
      },
    },
    function (calls) {
      processTicketFromMessageBody(entradioBodyModeMessage(), ENTRADIO_PORTAL_PDF_ON);

      // The event is not sacrificed for the attachments.
      assert.equal(calls.inserted.length, 1);
      assert.equal(calls.inserted[0].resource.summary, 'ČERNO, VÍR');
      assert.equal(Object.prototype.hasOwnProperty.call(calls.inserted[0].resource, 'attachments'), false);
      assert.deepEqual(calls.inserted[0].optionalArgs, {});

      assert.deepEqual(calls.notified, [{ eventName: 'ČERNO, VÍR', calendarId: 'KINO_CAL', ticketIdentifier: '2354152' }]);
    }
  );
});

test('processTicketFromMessageBody: a PARTIAL attachment result is not a failure -- some QR codes and no ticket file sends NO notification', () => {
  withTicketBodyRunGlobals(
    {
      respond: function (url) {
        if (url.indexOf('app.entradio.cz/qrcode') !== -1) {
          return { code: 200, contentType: 'image/png' };
        }
        return { code: 404, contentType: 'text/plain' };
      },
    },
    function (calls) {
      processTicketFromMessageBody(entradioBodyModeMessage(), ENTRADIO_PORTAL_PDF_ON);

      assert.equal(calls.inserted[0].resource.attachments.length, 2);
      assert.equal(calls.notified.length, 0);
    }
  );
});

// THIS ROUND'S "EXISTING PORTALS PROVABLY UNCHANGED" SIGNAL, at the highest
// level available: the same changed function, driven end-to-end for Kino Art.
// The event must still carry exactly ONE application/pdf attachment named by
// the unchanged buildTicketAttachmentFilename convention, and NOT ONE outbound
// HTTP call may be made on its behalf.

// Deliberately the SAME REAL_KINO_ART_BODY_TEXT fixture the Kino Art parser
// tests already use, rather than a fresh approximation: the whole point of
// this test is that nothing about Kino Art changed, so it must be driven by
// the very data that proved Kino Art worked in the first place.

function kinoArtBodyModeMessage() {
  return {
    getFrom: function () {
      return 'Kino Art <rezervace@kinoart.cz>';
    },
    getPlainBody: function () {
      return REAL_KINO_ART_BODY_TEXT;
    },
    getBody: function () {
      return '<html><body>irrelevant</body></html>';
    },
    getAttachments: function () {
      return [
        Object.assign(fakeAttachment('Vstupenky.pdf', 'application/pdf'), {
          copyBlob: function () {
            return entradioFakeBlob('application/pdf');
          },
        }),
        Object.assign(fakeAttachment('Doklad.pdf', 'application/pdf'), {
          copyBlob: function () {
            return entradioFakeBlob('application/pdf');
          },
        }),
      ];
    },
    // quick-260921-gj0: same reasoning as entradioBodyModeMessage's own
    // getDate() above -- parseKinoArtTicketText ignores the extra argument.
    getDate: function () {
      return new Date(2026, 8, 20);
    },
    // quick-260921-gj0 round 2: same reasoning as entradioBodyModeMessage's
    // own getSubject() above -- parseKinoArtTicketText ignores it too.
    getSubject: function () {
      return 'Potvrzení rezervace Kino Art';
    },
  };
}

test('processTicketFromMessageBody: KINO ART IS UNTOUCHED BY ROUND 2 -- still exactly one application/pdf attachment, still named by the unchanged convention, and ZERO outbound HTTP calls', () => {
  withTicketBodyRunGlobals({ respond: entradioRespondOk }, function (calls) {
    const parsed = parseKinoArtTicketText(REAL_KINO_ART_BODY_TEXT);

    processTicketFromMessageBody(kinoArtBodyModeMessage(), {
      identifyingEmail: 'rezervace@kinoart.cz',
      calendarId: 'ART_CAL',
      insertPdfIntoEvent: true,
    });

    assert.equal(calls.inserted.length, 1);
    const insert = calls.inserted[0];

    assert.equal(insert.resource.attachments.length, 1);
    assert.equal(insert.resource.attachments[0].mimeType, 'application/pdf');
    assert.equal(
      insert.resource.attachments[0].title,
      buildTicketAttachmentFilename(parsed.eventName, parsed, parsed.ticketIdentifier)
    );
    assert.deepEqual(insert.optionalArgs, { supportsAttachments: true });

    // THE POINT: Kino Art has no registered attachment fetcher, so round 2's
    // network path is unreachable for it.
    assert.deepEqual(calls.fetched, []);
    assert.equal(calls.notified.length, 0);
  });
});

test('processTicketFromMessageBody: a Kino Art message with insertPdfIntoEvent OFF still creates an event with no attachments and makes no outbound call', () => {
  withTicketBodyRunGlobals({ respond: entradioRespondOk }, function (calls) {
    processTicketFromMessageBody(kinoArtBodyModeMessage(), {
      identifyingEmail: 'rezervace@kinoart.cz',
      calendarId: 'ART_CAL',
      insertPdfIntoEvent: false,
    });

    assert.equal(Object.prototype.hasOwnProperty.call(calls.inserted[0].resource, 'attachments'), false);
    assert.deepEqual(calls.inserted[0].optionalArgs, {});
    assert.deepEqual(calls.fetched, []);
    assert.equal(calls.notified.length, 0);
  });
});

// --- parseFeverTicketText (quick-260921-gj0: the FIFTH supported portal, ---
// --- the FOURTH body-sourced one) --------------------------------------------
//
// Fever (hello@feverup.com) confirmation emails carry ALL calendar-event data
// in the BODY -- event name, venue/address, the Czech-abbreviated date/time,
// and the per-seat ticket codes. Real sample inspected directly (269 KB
// .eml, "Potvrzení nákupu na Fever_ Candlelight..."): the message is
// multipart/mixed with exactly TWO parts, one text/html and one
// application/pdf ticket attachment -- there is NO text/plain part at all,
// unlike every other portal in this file. message.getPlainBody() therefore
// returns GMAIL'S OWN rendering of that HTML, whose exact line breaking
// cannot be observed from the .eml and must not be assumed. Every anchor
// below is therefore a LITERAL MARKER (never a line position), each verified
// to occur exactly once in the rendered text.
//
// The date format is Czech-ABBREVIATED ("so 19 pro - 08:00 odp.") with a
// 12-hour day-period marker (odp./dop.) and carries NO YEAR anywhere in the
// body -- the only four-digit year in the whole message is the footer
// copyright line. The event year is therefore INFERRED from an injected
// reference date (the message's own received date), never from a live
// clock read inside the parser.
//
// hello@feverup.com also sends ordinary marketing mail, so a content
// detector (feverTextHasPurchaseDetails) is registered -- the same
// debug/ticketmaster-cz-order-confirm pattern already established for
// Ticketmaster CZ, applied here from day one rather than discovered live.
//
// FIXTURE PROVENANCE: reproduces the real sample's rendered text sequence,
// with a FICTIONAL event name, venue, ticket ID and seat codes (the real
// values are live entry credentials and must never reach the repo -- see
// push-public.bat's leak guard). The real character classes that matter are
// preserved: non-ASCII Czech letters and a colon in the event name, and a
// hyphen plus non-ASCII Czech letters in the venue string. The real
// invisible preheader characters (U+034F, U+200C, U+00AD) and at least one
// U+00A0 (non-breaking space) are reproduced explicitly so the fixture
// exercises feverNormalizeBodyText, not just the visible text.

const FEVER_FIXTURE_CODES = [
  'QWERT12345ZXCVB67890',
  'ASDFG23456HJKLM78901',
  'POIUY34567LKJHG89012',
  'MNBVC45678TYUIO90123',
  'ZXCVB56789QWERT01234',
];

const FEVER_FIXTURE_EVENT_NAME = 'Vánoční trhy: Staroměstské náměstí';
const FEVER_FIXTURE_LOCATION = 'Obecní dům - Náměstí Republiky 5, Praha-Vinohrady';
const FEVER_FIXTURE_DATE_LINE = 'so 19 pro - 08:00 odp.';
const FEVER_FIXTURE_TICKET_ID = '512345678';

// The real sample's preheader padding, reproduced with the SAME invisible
// characters actually present (U+034F, U+200C, U+00AD -- all removed by
// feverNormalizeBodyText) plus a non-breaking space (U+00A0, folded to a
// plain space).
const FEVER_PREHEADER_PADDING = '͏͏‌‌­­ ';

const FEVER_BODY_LINES = [
  FEVER_PREHEADER_PADDING,
  'Zobrazit v prohlížeči',
  'Děkujeme! Tady jsou podrobnosti o tvém nákupu',
  FEVER_FIXTURE_EVENT_NAME,
  'Koupit znova',
  FEVER_FIXTURE_LOCATION,
  'Zobrazit na mapě',
  FEVER_FIXTURE_DATE_LINE,
  'Změnit datum nebo čas',
  '',
  '5 x Balkon',
  'ID vstupenky: ' + FEVER_FIXTURE_TICKET_ID,
].concat(FEVER_FIXTURE_CODES, ['', 'Shrnutí objednávky']);

// REAL_FEVER_BODY_TEXT -- LF-joined (a separate test below proves a
// CRLF-joined variant of this same fixture parses identically).
const REAL_FEVER_BODY_TEXT = FEVER_BODY_LINES.join('\n');

// FEVER_REFERENCE_DATE -- stands in for the message's own received date
// (message.getDate()). Chosen so the fixture's event month/day (19
// December) falls LATER in the SAME year as this reference date (15
// November), so year inference resolves to the reference year with no
// rollover (D-07).
const FEVER_REFERENCE_DATE = new Date(2026, 10, 15);

const EXPECTED_FEVER_DESCRIPTION = [
  FEVER_FIXTURE_EVENT_NAME,
  FEVER_FIXTURE_LOCATION,
  '19 pro - 08:00 odp.',
  'ID vstupenky: ' + FEVER_FIXTURE_TICKET_ID,
  '5 x Balkon',
  FEVER_FIXTURE_CODES.join('\n'),
].join('\n\n');

// buildFeverFixture -- a parametrized variant of REAL_FEVER_BODY_TEXT for the
// tests below that only need to vary ONE field (the date line, the quantity
// line, the ticket-ID line, or the seat codes) while keeping every other
// anchor at its real-shape default.
function buildFeverFixture(overrides) {
  const opts = overrides || {};
  const eventName = opts.eventName === undefined ? FEVER_FIXTURE_EVENT_NAME : opts.eventName;
  const location = opts.location === undefined ? FEVER_FIXTURE_LOCATION : opts.location;
  const dateLine = opts.dateLine === undefined ? FEVER_FIXTURE_DATE_LINE : opts.dateLine;
  const quantityLine = opts.quantityLine === undefined ? '5 x Balkon' : opts.quantityLine;
  const ticketIdLine = opts.ticketIdLine === undefined ? 'ID vstupenky: ' + FEVER_FIXTURE_TICKET_ID : opts.ticketIdLine;
  const codes = opts.codes === undefined ? FEVER_FIXTURE_CODES : opts.codes;

  const lines = [
    'Zobrazit v prohlížeči',
    'Děkujeme! Tady jsou podrobnosti o tvém nákupu',
    eventName,
    'Koupit znova',
    location,
    'Zobrazit na mapě',
    dateLine,
    'Změnit datum nebo čas',
    '',
  ];
  if (quantityLine) {
    lines.push(quantityLine);
  }
  if (ticketIdLine) {
    lines.push(ticketIdLine);
  }
  codes.forEach(function (code) {
    lines.push(code);
  });
  lines.push('');
  lines.push('Shrnutí objednávky');

  return lines.join('\n');
}

test('parseFeverTicketText: parses the real fixture into the full expected shape in one assertion -- December proving the zero-indexed month, and the afternoon marker proving the 12-hour conversion', () => {
  assert.deepEqual(parseFeverTicketText(REAL_FEVER_BODY_TEXT, FEVER_REFERENCE_DATE), {
    eventName: FEVER_FIXTURE_EVENT_NAME,
    location: FEVER_FIXTURE_LOCATION,
    year: 2026,
    month: 11,
    day: 19,
    hour: 20,
    minute: 0,
    ticketIdentifier: FEVER_FIXTURE_TICKET_ID,
    ticketQuantity: 5,
    description: EXPECTED_FEVER_DESCRIPTION,
  });
});

const FEVER_MONTH_TABLE_ORDER = [
  ['led', 0],
  ['úno', 1],
  ['bře', 2],
  ['dub', 3],
  ['kvě', 4],
  ['čvn', 5],
  ['čvc', 6],
  ['srp', 7],
  ['zář', 8],
  ['říj', 9],
  ['lis', 10],
  ['pro', 11],
];

test('parseFeverTicketText: all twelve Czech abbreviated month names resolve to the correct zero-indexed month number (D-04)', () => {
  FEVER_MONTH_TABLE_ORDER.forEach(function (entry) {
    const token = entry[0];
    const expectedMonth = entry[1];
    const parsed = parseFeverTicketText(buildFeverFixture({ dateLine: 'so 19 ' + token + ' - 08:00 odp.' }), FEVER_REFERENCE_DATE);
    assert.equal(parsed.month, expectedMonth, 'month abbreviation "' + token + '" should resolve to ' + expectedMonth);
  });
});

const FEVER_DIACRITIC_MONTH_PAIRS = [
  ['úno', 'uno', 1],
  ['bře', 'bre', 2],
  ['kvě', 'kve', 4],
  ['čvn', 'cvn', 5],
  ['čvc', 'cvc', 6],
  ['zář', 'zar', 8],
  ['říj', 'rij', 9],
];

test('parseFeverTicketText: each of the seven diacritic-bearing month abbreviations also resolves in its diacritic-stripped form, to the SAME month number (D-04)', () => {
  FEVER_DIACRITIC_MONTH_PAIRS.forEach(function (pair) {
    const withDiacritics = parseFeverTicketText(buildFeverFixture({ dateLine: 'so 19 ' + pair[0] + ' - 08:00 odp.' }), FEVER_REFERENCE_DATE);
    const withoutDiacritics = parseFeverTicketText(buildFeverFixture({ dateLine: 'so 19 ' + pair[1] + ' - 08:00 odp.' }), FEVER_REFERENCE_DATE);
    assert.equal(withDiacritics.month, pair[2]);
    assert.equal(withoutDiacritics.month, pair[2]);
  });
});

test('parseFeverTicketText: invisible preheader characters and non-breaking spaces used as literal separators do not disrupt extraction (D-03)', () => {
  const separator = '͏‌­ ';
  const body = [
    'Zobrazit v prohlížeči',
    'Tady jsou podrobnosti o tvém nákupu' + separator + FEVER_FIXTURE_EVENT_NAME,
    'Koupit znova',
    FEVER_FIXTURE_LOCATION + separator + 'Zobrazit na mapě',
    FEVER_FIXTURE_DATE_LINE,
    '5 x Balkon',
    'ID vstupenky: ' + FEVER_FIXTURE_TICKET_ID,
  ].join('\n');

  const parsed = parseFeverTicketText(body, FEVER_REFERENCE_DATE);
  assert.equal(parsed.eventName, FEVER_FIXTURE_EVENT_NAME);
  assert.equal(parsed.location, FEVER_FIXTURE_LOCATION);
});

test('parseFeverTicketText: a CRLF-joined variant of the real fixture parses identically to the default LF-joined fixture -- separator-agnostic', () => {
  const crlfBody = FEVER_BODY_LINES.join('\r\n');
  assert.deepEqual(
    parseFeverTicketText(crlfBody, FEVER_REFERENCE_DATE),
    parseFeverTicketText(REAL_FEVER_BODY_TEXT, FEVER_REFERENCE_DATE)
  );
});

test('parseFeverTicketText: THE LINE-LAYOUT PROOF -- the purchase-details marker sharing a line with the event name, and the venue sharing a line with the map-link marker, still parses to the SAME eventName and location (D-02/D-03)', () => {
  const sharedLineBody = [
    'Zobrazit v prohlížeči',
    'Děkujeme! Tady jsou podrobnosti o tvém nákupu ' + FEVER_FIXTURE_EVENT_NAME,
    'Koupit znova',
    FEVER_FIXTURE_LOCATION + ' Zobrazit na mapě',
    FEVER_FIXTURE_DATE_LINE,
    '5 x Balkon',
    'ID vstupenky: ' + FEVER_FIXTURE_TICKET_ID,
  ].join('\n');

  const parsed = parseFeverTicketText(sharedLineBody, FEVER_REFERENCE_DATE);
  assert.equal(parsed.eventName, FEVER_FIXTURE_EVENT_NAME);
  assert.equal(parsed.location, FEVER_FIXTURE_LOCATION);
});

test('parseFeverTicketText: the "Koupit znova" buy-again label is never mistaken for the event name or the venue, whether present between them or absent entirely', () => {
  const withLabel = parseFeverTicketText(buildFeverFixture({}), FEVER_REFERENCE_DATE);
  assert.equal(withLabel.eventName, FEVER_FIXTURE_EVENT_NAME);
  assert.equal(withLabel.location, FEVER_FIXTURE_LOCATION);

  const withoutLabelBody = [
    'Zobrazit v prohlížeči',
    'Tady jsou podrobnosti o tvém nákupu',
    FEVER_FIXTURE_EVENT_NAME,
    FEVER_FIXTURE_LOCATION,
    'Zobrazit na mapě',
    FEVER_FIXTURE_DATE_LINE,
    '5 x Balkon',
    'ID vstupenky: ' + FEVER_FIXTURE_TICKET_ID,
  ].join('\n');
  const withoutLabel = parseFeverTicketText(withoutLabelBody, FEVER_REFERENCE_DATE);
  assert.equal(withoutLabel.eventName, FEVER_FIXTURE_EVENT_NAME);
  assert.equal(withoutLabel.location, FEVER_FIXTURE_LOCATION);
});

test('parseFeverTicketText: "odp." adds 12 to a 1-11 hour and leaves 12 as 12; "dop." leaves a 1-11 hour and turns 12 into 0; no marker at all is read as 24-hour (D-05)', () => {
  assert.equal(parseFeverTicketText(buildFeverFixture({ dateLine: 'so 19 pro - 08:00 odp.' }), FEVER_REFERENCE_DATE).hour, 20);
  assert.equal(parseFeverTicketText(buildFeverFixture({ dateLine: 'so 19 pro - 12:00 odp.' }), FEVER_REFERENCE_DATE).hour, 12);
  assert.equal(parseFeverTicketText(buildFeverFixture({ dateLine: 'so 19 pro - 08:00 dop.' }), FEVER_REFERENCE_DATE).hour, 8);
  assert.equal(parseFeverTicketText(buildFeverFixture({ dateLine: 'so 19 pro - 12:00 dop.' }), FEVER_REFERENCE_DATE).hour, 0);
  assert.equal(parseFeverTicketText(buildFeverFixture({ dateLine: 'so 19 pro - 20:00' }), FEVER_REFERENCE_DATE).hour, 20);
});

test('parseFeverTicketText: year inference -- an earlier reference month/day keeps the reference year, a later one rolls forward, an equal month/day keeps the reference year (D-07)', () => {
  const body = buildFeverFixture({ dateLine: 'so 19 pro - 08:00 odp.' }); // 19 December

  // Reference EARLIER in the year (15 November) -- event still ahead, same year.
  assert.equal(parseFeverTicketText(body, new Date(2026, 10, 15)).year, 2026);

  // Reference LATER in the year (31 December) -- event already passed, rolls forward.
  assert.equal(parseFeverTicketText(body, new Date(2026, 11, 31)).year, 2027);

  // Reference on the SAME month/day (19 December) -- bought on the day of the event.
  assert.equal(parseFeverTicketText(body, new Date(2026, 11, 19)).year, 2026);
});

test('parseFeverTicketText: a missing reference date, or a non-Date second argument, throws with the full raw text -- never a silent fallback to the current clock (D-07)', () => {
  const body = buildFeverFixture({});

  assert.throws(
    () => parseFeverTicketText(body),
    (err) => {
      assert.match(err.message, /reference date|received date/i);
      assert.ok(err.message.includes(body), 'error message should include the full raw text');
      return true;
    }
  );

  assert.throws(
    () => parseFeverTicketText(body, '2026-12-19'),
    (err) => {
      assert.match(err.message, /reference date|received date/i);
      assert.ok(err.message.includes(body), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseFeverTicketText: ticketIdentifier is the "ID vstupenky:" number; a body with no such label parses successfully with ticketIdentifier null and a truthy eventName (D-09)', () => {
  const parsed = parseFeverTicketText(REAL_FEVER_BODY_TEXT, FEVER_REFERENCE_DATE);
  assert.equal(parsed.ticketIdentifier, FEVER_FIXTURE_TICKET_ID);

  const noIdBody = buildFeverFixture({ ticketIdLine: '', codes: [] });
  const noIdParsed = parseFeverTicketText(noIdBody, FEVER_REFERENCE_DATE);
  assert.equal(noIdParsed.ticketIdentifier, null);
  assert.ok(noIdParsed.eventName);
});

test('parseFeverTicketText: ONE-EVENT-PER-PURCHASE -- quantities of 1, 2 and 5 all produce identical eventName/location/date fields, differing only in ticketQuantity and description (D-10)', () => {
  const q1 = parseFeverTicketText(buildFeverFixture({ quantityLine: '1 x Balkon' }), FEVER_REFERENCE_DATE);
  const q2 = parseFeverTicketText(buildFeverFixture({ quantityLine: '2 x Balkon' }), FEVER_REFERENCE_DATE);
  const q5 = parseFeverTicketText(buildFeverFixture({ quantityLine: '5 x Balkon' }), FEVER_REFERENCE_DATE);

  [q1, q2, q5].forEach(function (parsed) {
    assert.equal(parsed.eventName, FEVER_FIXTURE_EVENT_NAME);
    assert.equal(parsed.location, FEVER_FIXTURE_LOCATION);
    assert.equal(parsed.year, 2026);
    assert.equal(parsed.month, 11);
    assert.equal(parsed.day, 19);
    assert.equal(parsed.hour, 20);
    assert.equal(parsed.minute, 0);
  });

  assert.equal(q1.ticketQuantity, 1);
  assert.equal(q2.ticketQuantity, 2);
  assert.equal(q5.ticketQuantity, 5);
  assert.notEqual(q1.description, q5.description);
});

test('parseFeverTicketText: description contains the event name, location, raw date line, ticket ID and every per-seat code; no ticketCodes property is returned at all (D-11)', () => {
  const parsed = parseFeverTicketText(REAL_FEVER_BODY_TEXT, FEVER_REFERENCE_DATE);

  assert.ok(parsed.description.includes(FEVER_FIXTURE_EVENT_NAME));
  assert.ok(parsed.description.includes(FEVER_FIXTURE_LOCATION));
  assert.ok(parsed.description.includes('19 pro - 08:00 odp.'));
  assert.ok(parsed.description.includes(FEVER_FIXTURE_TICKET_ID));
  FEVER_FIXTURE_CODES.forEach(function (code) {
    assert.ok(parsed.description.includes(code));
  });

  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'ticketCodes'), false);
});

test('parseFeverTicketText: a body missing the purchase-details marker throws with the full raw text', () => {
  const body = REAL_FEVER_BODY_TEXT.replace('Tady jsou podrobnosti o tvém nákupu', '');
  assert.throws(
    () => parseFeverTicketText(body, FEVER_REFERENCE_DATE),
    (err) => {
      assert.ok(err.message.includes(body));
      return true;
    }
  );
});

test('parseFeverTicketText: a body missing the map-link marker throws with the full raw text', () => {
  const body = REAL_FEVER_BODY_TEXT.replace('Zobrazit na mapě', '');
  assert.throws(
    () => parseFeverTicketText(body, FEVER_REFERENCE_DATE),
    (err) => {
      assert.ok(err.message.includes(body));
      return true;
    }
  );
});

test('parseFeverTicketText: a body with no recognizable date/time throws with the full raw text', () => {
  const body = REAL_FEVER_BODY_TEXT.replace(FEVER_FIXTURE_DATE_LINE, 'termín bude upřesněn');
  assert.throws(
    () => parseFeverTicketText(body, FEVER_REFERENCE_DATE),
    (err) => {
      assert.ok(err.message.includes(body));
      return true;
    }
  );
});

test('parseFeverTicketText: an unrecognized month abbreviation throws, naming the bad token, with the full raw text (D-04)', () => {
  const body = buildFeverFixture({ dateLine: 'so 19 xxx - 08:00 odp.' });
  assert.throws(
    () => parseFeverTicketText(body, FEVER_REFERENCE_DATE),
    (err) => {
      assert.ok(err.message.includes('xxx'));
      assert.ok(err.message.includes(body));
      return true;
    }
  );
});

test('parseFeverTicketText: hour and minute out-of-range each throw with the full raw text, including an hour above 12 written WITH a day-period marker (D-05)', () => {
  const noMeridiemHourBody = buildFeverFixture({ dateLine: 'so 19 pro - 25:00' });
  assert.throws(
    () => parseFeverTicketText(noMeridiemHourBody, FEVER_REFERENCE_DATE),
    (err) => {
      assert.match(err.message, /Hour out of range \(0-23\)/);
      assert.ok(err.message.includes(noMeridiemHourBody));
      return true;
    }
  );

  const minuteBody = buildFeverFixture({ dateLine: 'so 19 pro - 08:75 odp.' });
  assert.throws(
    () => parseFeverTicketText(minuteBody, FEVER_REFERENCE_DATE),
    (err) => {
      assert.match(err.message, /Minute out of range \(0-59\)/);
      assert.ok(err.message.includes(minuteBody));
      return true;
    }
  );

  const meridiemHourBody = buildFeverFixture({ dateLine: 'so 19 pro - 15:00 odp.' });
  assert.throws(
    () => parseFeverTicketText(meridiemHourBody, FEVER_REFERENCE_DATE),
    (err) => {
      assert.match(err.message, /Hour out of range \(1-12\)/);
      assert.ok(err.message.includes(meridiemHourBody));
      return true;
    }
  );
});

test('parseFeverTicketText: a region yielding no usable event name throws with the full raw text; a region yielding no usable location throws with the full raw text', () => {
  const noEventNameBody = [
    'Zobrazit v prohlížeči',
    'Tady jsou podrobnosti o tvém nákupu',
    '',
    'Koupit znova',
    '',
    'Zobrazit na mapě',
    FEVER_FIXTURE_DATE_LINE,
  ].join('\n');
  assert.throws(
    () => parseFeverTicketText(noEventNameBody, FEVER_REFERENCE_DATE),
    (err) => {
      assert.ok(err.message.includes(noEventNameBody));
      return true;
    }
  );

  const noLocationBody = [
    'Zobrazit v prohlížeči',
    'Tady jsou podrobnosti o tvém nákupu',
    FEVER_FIXTURE_EVENT_NAME,
    'Zobrazit na mapě',
    FEVER_FIXTURE_DATE_LINE,
  ].join('\n');
  assert.throws(
    () => parseFeverTicketText(noLocationBody, FEVER_REFERENCE_DATE),
    (err) => {
      assert.ok(err.message.includes(noLocationBody));
      return true;
    }
  );
});

test('parseFeverTicketText: TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL["hello@feverup.com"] is strictly equal to the exported parseFeverTicketText (D-01)', () => {
  // Guarded with the typeof check so this assertion genuinely fails before
  // Task 2 (both sides would otherwise be `undefined` and trivially equal).
  assert.equal(typeof parseFeverTicketText, 'function');
  assert.equal(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL['hello@feverup.com'], parseFeverTicketText);
});

test('Fever ABSENCE PROOF -- no key in TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL, and no key in TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL (D-01/D-11)', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL, 'hello@feverup.com'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL, 'hello@feverup.com'), false);
});

const FEVER_MARKETING_BODY = 'Podívej se na nové akce ve tvém městě! Nenech si ujít nadcházející koncerty a festivaly.';

test('feverTextHasPurchaseDetails: registered strictly, returns true on the real fixture, false on Fever marketing mail, and false (never throwing) on null/empty (D-08)', () => {
  assert.equal(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL['hello@feverup.com'], feverTextHasPurchaseDetails);

  assert.equal(feverTextHasPurchaseDetails(REAL_FEVER_BODY_TEXT), true);
  assert.equal(feverTextHasPurchaseDetails(FEVER_MARKETING_BODY), false);
  assert.equal(feverTextHasPurchaseDetails(null), false);
  assert.equal(feverTextHasPurchaseDetails(''), false);
});

test('resolveTicketProcessingJobs / appliesTo: a Fever purchase confirmation yields exactly one mode:"body" job and applies; a Fever marketing email yields ZERO jobs and does not apply (D-08)', () => {
  const portals = [{ identifyingEmail: 'hello@feverup.com', calendarId: 'FEVER_CAL', insertPdfIntoEvent: false }];

  const purchaseMessage = fakeMessage('Fever <hello@feverup.com>', [], REAL_FEVER_BODY_TEXT);
  const jobs = resolveTicketProcessingJobs([purchaseMessage], portals);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
  assert.equal(jobs[0].message, purchaseMessage);
  assert.equal(jobs[0].portal, portals[0]);

  const marketingMessage = fakeMessage('Fever <hello@feverup.com>', [], FEVER_MARKETING_BODY);
  assert.equal(resolveTicketProcessingJobs([marketingMessage], portals).length, 0);

  // appliesTo consults the REAL shipped TICKETING_PORTALS_ACTION_CONFIG
  // default (D-15 seeds the Fever entry there), not the local `portals`
  // array above.
  const purchaseThread = {
    getMessages: function () {
      return [purchaseMessage];
    },
  };
  const marketingThread = {
    getMessages: function () {
      return [marketingMessage];
    },
  };
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(purchaseThread), true);
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(marketingThread), false);
});

test('resolveTicketProcessingJobs: a Fever message carrying the real PDF attachment still yields exactly one mode:"body" job -- never one job per attachment, never a pdf-mode job (D-01)', () => {
  const portals = [{ identifyingEmail: 'hello@feverup.com', calendarId: 'FEVER_CAL', insertPdfIntoEvent: true }];
  const pdfAttachment = fakeAttachment('order_998877665.pdf', 'application/pdf');
  const message = fakeMessage('Fever <hello@feverup.com>', [pdfAttachment], REAL_FEVER_BODY_TEXT);

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
});

test('findFeverTicketPdfAttachment: returns the order PDF, null on an unrelated PDF name, null on a matching name that is not a PDF content type, and is registered strictly (D-12)', () => {
  const orderPdf = fakeAttachment('order_998877665.pdf', 'application/pdf');
  const message = fakeMessage('Fever <hello@feverup.com>', [orderPdf], REAL_FEVER_BODY_TEXT);
  assert.equal(findFeverTicketPdfAttachment(message), orderPdf);

  const unrelatedPdf = fakeAttachment('terms.pdf', 'application/pdf');
  const messageUnrelated = fakeMessage('Fever <hello@feverup.com>', [unrelatedPdf], REAL_FEVER_BODY_TEXT);
  assert.equal(findFeverTicketPdfAttachment(messageUnrelated), null);

  const nonPdfNamedOrder = fakeAttachment('order_998877665.txt', 'text/plain');
  const messageNonPdf = fakeMessage('Fever <hello@feverup.com>', [nonPdfNamedOrder], REAL_FEVER_BODY_TEXT);
  assert.equal(findFeverTicketPdfAttachment(messageNonPdf), null);

  assert.equal(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL['hello@feverup.com'], findFeverTicketPdfAttachment);
});

// `subject` (quick-260921-gj0 round 2) is an OPTIONAL second parameter
// exposed as `getSubject()`, defaulting to `undefined` -- unchanged
// round-1 callers that invoke this factory with only `receivedDate` get a
// message whose subject is missing, which is exactly the D-24 fallback
// condition and keeps every round-1 assertion against this factory valid.
function feverBodyModeMessage(receivedDate, subject) {
  return {
    getFrom: function () {
      return 'Fever <hello@feverup.com>';
    },
    getPlainBody: function () {
      return REAL_FEVER_BODY_TEXT;
    },
    getBody: function () {
      return '<html><body>irrelevant</body></html>';
    },
    getAttachments: function () {
      return [];
    },
    getDate: function () {
      return receivedDate;
    },
    getSubject: function () {
      return subject;
    },
  };
}

test('processTicketFromMessageBody: passes message.getDate() through to the registered body parser as the year-inference reference date (D-07); the existing Kino Art and Entradio harness paths still produce their unchanged resources, proving the extra argument is inert for them', () => {
  withTicketBodyRunGlobals({ respond: entradioRespondOk }, function (calls) {
    processTicketFromMessageBody(feverBodyModeMessage(FEVER_REFERENCE_DATE), {
      identifyingEmail: 'hello@feverup.com',
      calendarId: 'FEVER_CAL',
      insertPdfIntoEvent: false,
    });

    assert.equal(calls.inserted.length, 1);
    assert.equal(calls.inserted[0].resource.start.dateTime.slice(0, 4), '2026');
    assert.equal(calls.inserted[0].resource.summary, FEVER_FIXTURE_EVENT_NAME);
  });

  // Companion assertion: the existing Kino Art and Entradio harness paths are
  // untouched by this change -- same assertions their own dedicated tests
  // above already make, re-run here to prove the extra getDate() argument is
  // inert for parsers that do not read it.
  withTicketBodyRunGlobals({ respond: entradioRespondOk }, function (calls) {
    processTicketFromMessageBody(kinoArtBodyModeMessage(), {
      identifyingEmail: 'rezervace@kinoart.cz',
      calendarId: 'ART_CAL',
      insertPdfIntoEvent: true,
    });
    assert.equal(calls.inserted[0].resource.attachments.length, 1);
    assert.equal(calls.inserted[0].resource.attachments[0].mimeType, 'application/pdf');
  });

  withTicketBodyRunGlobals({ respond: entradioRespondOk }, function (calls) {
    processTicketFromMessageBody(entradioBodyModeMessage(), ENTRADIO_PORTAL_PDF_ON);
    assert.equal(calls.inserted[0].resource.summary, 'ČERNO, VÍR');
    assert.equal(calls.inserted[0].resource.attachments.length, 3);
  });
});

test('TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals: the shipped default fifth entry deepEquals the Fever entry, and resolveTicketingCalendarId on it returns the passed global default (D-15)', () => {
  const portals = TICKETING_PORTALS_ACTION.config.ticketingPortals;
  assert.deepEqual(portals[4], { identifyingEmail: 'hello@feverup.com', calendarId: null, insertPdfIntoEvent: false });
  assert.equal(resolveTicketingCalendarId(portals[4], 'GLOBAL_DEFAULT_CAL'), 'GLOBAL_DEFAULT_CAL');
});

test('TICKETING_PORTALS_ACTION_CONFIG.ticketingPortals: regression guard -- entries 0-3 (enigoo.cz, Kino Art, Ticketmaster CZ, Entradio) are unchanged and the array length is 12 (updated quick-261120-ue1, quick-261210-w1v, quick-261225-jck)', () => {
  const portals = TICKETING_PORTALS_ACTION.config.ticketingPortals;
  assert.equal(portals.length, 12);
  assert.deepEqual(portals[0], { identifyingEmail: 'no-reply@enigoo.cz', calendarId: null, insertPdfIntoEvent: false });
  assert.deepEqual(portals[1], { identifyingEmail: 'rezervace@kinoart.cz', calendarId: null, insertPdfIntoEvent: false });
  assert.deepEqual(portals[2], { identifyingEmail: 'noreply@ticketmaster.cz', calendarId: null, insertPdfIntoEvent: false });
  assert.deepEqual(portals[3], { identifyingEmail: 'no-reply@app.entradio.cz', calendarId: null, insertPdfIntoEvent: false });
});

// --- ROUND 2 (live-test-driven): subject-sourced event name, plus a Gmail --
// --- image-placeholder skip in the body fallback -----------------------------
//
// These come from the owner's FIRST live run against a real Fever email
// (Task 3), plus the message's own Subject header decoded from that same
// real sample.
//
// Gmail rendered an <img> in the plain-text view as a bracketed placeholder
// line ("[image: <alt text>]") sitting BETWEEN the purchase-details marker
// and the real event-name line -- the first direct observation of what
// message.getPlainBody() actually returns for a Fever email, and it became
// the created event's summary verbatim (D-18). feverFirstNonEmptyLine and
// feverLastNonEmptyLine now also skip such a line (D-19), narrowly -- a line
// merely CONTAINING bracketed text stays eligible (D-20).
//
// Separately, the real Subject header decodes to a fixed template prefix
// followed by the event name VERBATIM, including the event name's own
// internal colon -- so the subject is now the PRIMARY event-name source
// (matched as a literal prefix, never split on a colon) and the
// placeholder-hardened body read above becomes the FALLBACK (D-24). The
// location stays body-sourced always (D-26).
//
// Neither the owner's real event name, venue, subject, ticket ID nor seat
// codes appear here -- fictional values only, per this suite's existing
// FIXTURE PROVENANCE note above.

// The real prefix, decoded from the real sample's own RFC 2047 subject
// header (D-24). Reused everywhere below, exactly like FEVER_SUBJECT_PREFIX
// inside the source file.
const FEVER_FIXTURE_SUBJECT_PREFIX = 'Potvrzení nákupu na Fever: ';
const FEVER_FIXTURE_SUBJECT = FEVER_FIXTURE_SUBJECT_PREFIX + FEVER_FIXTURE_EVENT_NAME;

// A fictional Gmail image-placeholder line, in the exact bracketed shape
// directly observed on the owner's live run (D-18).
const FEVER_FIXTURE_IMAGE_PLACEHOLDER = '[image: Event cover photo]';

test('parseFeverTicketText: THE LIVE REGRESSION -- a Gmail image-placeholder line rendered ABOVE the real event-name line is skipped, never returned as the event name (D-18)', () => {
  const body = buildFeverFixture({ eventName: FEVER_FIXTURE_IMAGE_PLACEHOLDER + '\n' + FEVER_FIXTURE_EVENT_NAME });
  const parsed = parseFeverTicketText(body, FEVER_REFERENCE_DATE);

  assert.equal(parsed.eventName, FEVER_FIXTURE_EVENT_NAME);
  assert.equal(parsed.location, FEVER_FIXTURE_LOCATION);
  assert.equal(parsed.description.split('\n\n')[0], FEVER_FIXTURE_EVENT_NAME);
});

test('parseFeverTicketText: the LOCATION half of the same defect -- a placeholder line rendered between the venue and the map-link marker is skipped, never returned as the location (D-19)', () => {
  const body = buildFeverFixture({ location: FEVER_FIXTURE_LOCATION + '\n' + FEVER_FIXTURE_IMAGE_PLACEHOLDER });
  const parsed = parseFeverTicketText(body, FEVER_REFERENCE_DATE);

  assert.equal(parsed.location, FEVER_FIXTURE_LOCATION);
  assert.equal(parsed.eventName, FEVER_FIXTURE_EVENT_NAME);
});

test('parseFeverTicketText: the placeholder skip tolerates spacing/casing variance and two placeholders on one line, but a line that merely BEGINS with unrelated bracketed text is still returned intact -- narrow skip, not a blanket bracket filter (D-19/D-20)', () => {
  const noSpace = parseFeverTicketText(
    buildFeverFixture({ eventName: '[image:Event cover photo]\n' + FEVER_FIXTURE_EVENT_NAME }),
    FEVER_REFERENCE_DATE
  );
  assert.equal(noSpace.eventName, FEVER_FIXTURE_EVENT_NAME);

  const differentCase = parseFeverTicketText(
    buildFeverFixture({ eventName: '[IMAGE: Event cover photo]\n' + FEVER_FIXTURE_EVENT_NAME }),
    FEVER_REFERENCE_DATE
  );
  assert.equal(differentCase.eventName, FEVER_FIXTURE_EVENT_NAME);

  const twoOnOneLine = parseFeverTicketText(
    buildFeverFixture({ eventName: '[image: icon one][image: icon two]\n' + FEVER_FIXTURE_EVENT_NAME }),
    FEVER_REFERENCE_DATE
  );
  assert.equal(twoOnOneLine.eventName, FEVER_FIXTURE_EVENT_NAME);

  // NEGATIVE (D-20): a line that merely BEGINS with bracketed text, but is
  // not an image-placeholder shape, is still fully eligible as the event
  // name -- proving the skip is narrow rather than a blanket bracket filter.
  const bracketedButReal = '[VIP] ' + FEVER_FIXTURE_EVENT_NAME;
  const notAPlaceholder = parseFeverTicketText(buildFeverFixture({ eventName: bracketedButReal }), FEVER_REFERENCE_DATE);
  assert.equal(notAPlaceholder.eventName, bracketedButReal);
});

test('parseFeverTicketText: a region containing NOTHING but placeholder lines still raises the EXISTING event-name throw carrying the full raw text -- degrades to a diagnostic email, never to a silently-wrong summary (D-20)', () => {
  const body = buildFeverFixture({
    eventName: FEVER_FIXTURE_IMAGE_PLACEHOLDER,
    location: FEVER_FIXTURE_IMAGE_PLACEHOLDER,
  });

  assert.throws(
    () => parseFeverTicketText(body, FEVER_REFERENCE_DATE),
    (err) => {
      assert.ok(
        err.message.includes('could not extract the event name between the purchase-details marker and the map-link marker'),
        'error message should be the EXISTING event-name-throw wording, unreworded'
      );
      assert.ok(err.message.includes(body), 'error message should include the full raw text');
      return true;
    }
  );
});

test('parseFeverTicketText: SUBJECT WINS, AND WINS ON PURPOSE -- a real Fever subject overrides the body-derived event name even when the body would produce a different, equally plausible name, and the internal colon survives in full (D-24)', () => {
  const differentCleanEventName = 'Novoroční ohňostroj: Staroměstské náměstí';
  const subject = FEVER_FIXTURE_SUBJECT_PREFIX + differentCleanEventName;
  const body = buildFeverFixture({}); // body's own event name is FEVER_FIXTURE_EVENT_NAME -- deliberately different from `subject`'s

  const parsed = parseFeverTicketText(body, FEVER_REFERENCE_DATE, subject);

  assert.equal(parsed.eventName, differentCleanEventName);
  assert.notEqual(parsed.eventName, FEVER_FIXTURE_EVENT_NAME);
  assert.ok(parsed.eventName.includes(':'), 'the event name\'s own internal colon must survive -- proves prefix-strip, not colon-split');
  assert.equal(parsed.description.split('\n\n')[0], differentCleanEventName);
});

test('parseFeverTicketText: FALLBACK CONDITIONS -- a subject that is missing entirely, undefined, null, a non-string, empty, prefix-less (a plausible marketing subject), or the prefix alone with nothing after it all fall back to the BODY event name WITHOUT throwing (D-24/D-25)', () => {
  const body = buildFeverFixture({});

  // No third argument at all -- this IS today's only call shape and must
  // keep working unchanged (D-25's round-1 compatibility guarantee).
  assert.equal(parseFeverTicketText(body, FEVER_REFERENCE_DATE).eventName, FEVER_FIXTURE_EVENT_NAME);

  [
    undefined,
    null,
    12345,
    '',
    'Podívej se na nové akce ve tvém městě!', // plausible Fever MARKETING subject, no prefix match
    FEVER_FIXTURE_SUBJECT_PREFIX, // the prefix alone, nothing after it
  ].forEach(function (subject) {
    const parsed = parseFeverTicketText(body, FEVER_REFERENCE_DATE, subject);
    assert.equal(parsed.eventName, FEVER_FIXTURE_EVENT_NAME);
  });
});

test('parseFeverTicketText: THE REAL PRODUCTION SHAPE -- a body carrying the placeholder-above-the-event-name defect AND a real subject together resolve to the SUBJECT-derived name, proving the two halves of this round compose rather than fight (D-19/D-24)', () => {
  const bodyOnlyEventName = 'Zimní trhy na náměstí';
  const body = buildFeverFixture({ eventName: FEVER_FIXTURE_IMAGE_PLACEHOLDER + '\n' + bodyOnlyEventName });

  const parsed = parseFeverTicketText(body, FEVER_REFERENCE_DATE, FEVER_FIXTURE_SUBJECT);

  assert.equal(parsed.eventName, FEVER_FIXTURE_EVENT_NAME);
  assert.notEqual(parsed.eventName, bodyOnlyEventName);
  assert.equal(parsed.location, FEVER_FIXTURE_LOCATION);
});

test('processTicketFromMessageBody: passes message.getSubject() through to the registered body parser as the THIRD argument (D-25/D-27) -- the inserted Calendar resource\'s summary is the SUBJECT-derived event name, not the body\'s, and the start still carries the year round 1\'s D-07 threading implies; the Kino Art and Entradio harness paths stay unchanged, proving the third argument is inert for them too', () => {
  const differentSubjectEventName = 'Vítání jara: Karlův most';
  const subject = FEVER_FIXTURE_SUBJECT_PREFIX + differentSubjectEventName;

  withTicketBodyRunGlobals({ respond: entradioRespondOk }, function (calls) {
    processTicketFromMessageBody(feverBodyModeMessage(FEVER_REFERENCE_DATE, subject), {
      identifyingEmail: 'hello@feverup.com',
      calendarId: 'FEVER_CAL',
      insertPdfIntoEvent: false,
    });

    assert.equal(calls.inserted.length, 1);
    assert.equal(calls.inserted[0].resource.summary, differentSubjectEventName);
    assert.notEqual(calls.inserted[0].resource.summary, FEVER_FIXTURE_EVENT_NAME);
    assert.equal(calls.inserted[0].resource.start.dateTime.slice(0, 4), '2026');
  });

  // Companion assertion: the existing Kino Art and Entradio harness paths are
  // untouched by this change -- same assertions their own dedicated tests
  // above already make, re-run here to prove the third argument is inert for
  // parsers that do not read it, exactly as round 1 already proved for the
  // second one.
  withTicketBodyRunGlobals({ respond: entradioRespondOk }, function (calls) {
    processTicketFromMessageBody(kinoArtBodyModeMessage(), {
      identifyingEmail: 'rezervace@kinoart.cz',
      calendarId: 'ART_CAL',
      insertPdfIntoEvent: true,
    });
    assert.equal(calls.inserted[0].resource.attachments.length, 1);
    assert.equal(calls.inserted[0].resource.attachments[0].mimeType, 'application/pdf');
  });

  withTicketBodyRunGlobals({ respond: entradioRespondOk }, function (calls) {
    processTicketFromMessageBody(entradioBodyModeMessage(), ENTRADIO_PORTAL_PDF_ON);
    assert.equal(calls.inserted[0].resource.summary, 'ČERNO, VÍR');
    assert.equal(calls.inserted[0].resource.attachments.length, 3);
  });
});

// --- quick-261005-orv: Ticketportal.cz, the SIXTH portal, ICS-SOURCED ---
//
// Unlike every portal above, Ticketportal.cz's event data comes from the
// order confirmation's OWN .ics attachment (parsed by the EXISTING
// parseIcs/isIcsAttachment exports of src/05-action-ics-import.js, never a
// second parser), not from the body or an OCR'd PDF. Its eTicket PDF
// contributes only the Calendar attachment and, via its filename, the
// per-ORDER dedup ticketIdentifier -- never the .ics UID, which names the
// per-PERFORMANCE occurrence, not the order (D-04d).
//
// The .ics text, the three PDF filenames, the From header and the real
// SUMMARY string below are copied VERBATIM from the owner's real
// "Potvrzení objednávky vstupenek.eml" sample -- the double space in
// SUMMARY and the literal double colon in UID:: are real quirks, not typos.

const REAL_TICKETPORTAL_CZ_ICS_LINES = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//TICKETPORTAL//Vstupenky na dosah//CZ',
  'METHOD:PUBLISH',
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Prague',
  'LAST-MODIFIED:20231222T233358Z',
  'TZURL:https://www.tzurl.org/zoneinfo-outlook/Europe/Prague',
  'X-LIC-LOCATION:Europe/Prague',
  'BEGIN:DAYLIGHT',
  'TZNAME:CEST',
  'TZOFFSETFROM:+0100',
  'TZOFFSETTO:+0200',
  'DTSTART:19700329T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZNAME:CET',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'DTSTART:19701025T030000',
  'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
  'BEGIN:VEVENT',
  'ORGANIZER;CN=TICKETPORTAL:MAILTO:help@ticketportal.cz',
  'UID::ticketportal.performance.120009907',
  'DTSTAMP:20261005T162614Z',
  'DTSTART;TZID=Europe/Prague:20261019T190000',
  'DTEND;TZID=Europe/Prague:20261019T213000',
  'SUMMARY:HELENA Forever  19.10.2026 19:00',
  'LOCATION:BOBYHALL, Sportovní 559/2A, Brno',
  'GEO:49.212292;16.608061',
  'DESCRIPTION:Přidejte si do Vašeho kalendáře.',
  'URL:https://www.ticketportal.sk/event/12005754',
  'CATEGORIES:Koncerty - Pop',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'DESCRIPTION:Přidejte si připomínku do kalendáře.',
  'END:VALARM',
  'END:VEVENT',
  'END:VCALENDAR',
];
const REAL_TICKETPORTAL_CZ_ICS_TEXT = REAL_TICKETPORTAL_CZ_ICS_LINES.join('\r\n');

// Derived fixtures (label: "derived", never claimed as real sample data).
const TICKETPORTAL_CZ_DERIVED_ICS_NO_DTEND_TEXT = REAL_TICKETPORTAL_CZ_ICS_LINES
  .filter(function (line) {
    return line !== 'DTEND;TZID=Europe/Prague:20261019T213000';
  })
  .join('\r\n');

const TICKETPORTAL_CZ_DERIVED_ICS_NO_VEVENT_TEXT = (function () {
  const veventStart = REAL_TICKETPORTAL_CZ_ICS_LINES.indexOf('BEGIN:VEVENT');
  const veventEnd = REAL_TICKETPORTAL_CZ_ICS_LINES.indexOf('END:VEVENT');
  return REAL_TICKETPORTAL_CZ_ICS_LINES.slice(0, veventStart)
    .concat(REAL_TICKETPORTAL_CZ_ICS_LINES.slice(veventEnd + 1))
    .join('\r\n');
})();

const TICKETPORTAL_CZ_DERIVED_ICS_EMPTY_SUMMARY_TEXT = REAL_TICKETPORTAL_CZ_ICS_LINES
  .map(function (line) {
    return line === 'SUMMARY:HELENA Forever  19.10.2026 19:00' ? 'SUMMARY:' : line;
  })
  .join('\r\n');

const REAL_TICKETPORTAL_CZ_FROM_HEADER = '"Vstupenky Ticketportal" <vstupenky@ticketportal.cz>';
const REAL_TICKETPORTAL_CZ_SUBJECT = 'Potvrzení objednávky vstupenek';
const TICKETPORTAL_CZ_ETICKET_PDF_NAME = 'eTicket_13634244.pdf';
const TICKETPORTAL_CZ_FEE_RECEIPT_PDF_NAME = 'Doklad_poplatek_13634244.pdf';
// The T&Cs filename's MIME-encoded-word header decodes to this real string.
const TICKETPORTAL_CZ_TERMS_PDF_NAME = 'VŠEOBECNÉ A OBCHODNÍ PODMÍNKY A REKLAMAČNÍ ŘÁD (120202026).pdf';

// intlFormatDateForTests -- stands in for GAS Utilities.formatDate under
// Node. Throws on any pattern other than the one production actually uses,
// so a drift in the production pattern string fails loudly here too.
function intlFormatDateForTests(date, timeZone, pattern) {
  if (pattern !== 'yyyy-MM-dd HH:mm') {
    throw new Error('intlFormatDateForTests: unsupported pattern "' + pattern + '"');
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const byType = {};
  parts.forEach(function (part) {
    byType[part.type] = part.value;
  });

  return byType.year + '-' + byType.month + '-' + byType.day + ' ' + byType.hour + ':' + byType.minute;
}

// ticketportalCzFakeAttachment -- like fakeAttachment above, plus
// getDataAsString() (the .ics text) and copyBlob() (PDFs), both needed by
// processTicketFromIcsAttachment's GAS-shaped calls.
function ticketportalCzFakeAttachment(name, contentType, dataString) {
  return {
    getName: function () {
      return name;
    },
    getContentType: function () {
      return contentType || '';
    },
    getDataAsString: function () {
      return dataString;
    },
    copyBlob: function () {
      return { __fakeBlobFor: name };
    },
  };
}

function ticketportalCzRealShapedMessage() {
  const icsAttachment = ticketportalCzFakeAttachment('event.ics', 'text/calendar', REAL_TICKETPORTAL_CZ_ICS_TEXT);
  const eTicketPdf = ticketportalCzFakeAttachment(TICKETPORTAL_CZ_ETICKET_PDF_NAME, 'application/octet-stream');
  const feeReceiptPdf = ticketportalCzFakeAttachment(TICKETPORTAL_CZ_FEE_RECEIPT_PDF_NAME, 'application/octet-stream');
  const termsPdf = ticketportalCzFakeAttachment(TICKETPORTAL_CZ_TERMS_PDF_NAME, 'application/octet-stream');

  return fakeMessage(REAL_TICKETPORTAL_CZ_FROM_HEADER, [icsAttachment, eTicketPdf, feeReceiptPdf, termsPdf], '', undefined, REAL_TICKETPORTAL_CZ_SUBJECT);
}

function ticketportalCzOneMessageThread(message) {
  return {
    getMessages: function () {
      return [message];
    },
  };
}

// withTicketportalCzIcsRunGlobals -- wraps withTicketBodyRunGlobals (reused
// as-is) and additionally injects/restores global.Utilities, which that
// harness deliberately does NOT inject.
function withTicketportalCzIcsRunGlobals(fn) {
  const hadUtilities = Object.prototype.hasOwnProperty.call(global, 'Utilities');
  const previousUtilities = global.Utilities;
  global.Utilities = { formatDate: intlFormatDateForTests };

  try {
    return withTicketBodyRunGlobals({}, fn);
  } finally {
    if (hadUtilities) {
      global.Utilities = previousUtilities;
    } else {
      delete global.Utilities;
    }
  }
}

test('quick-261005-orv: pin -- parseIcs(REAL_TICKETPORTAL_CZ_ICS_TEXT) returns exactly 1 event with the real quirks this whole suite depends on (D-01)', () => {
  const events = parseIcs(REAL_TICKETPORTAL_CZ_ICS_TEXT);
  assert.equal(events.length, 1);
  assert.strictEqual(events[0].uid, ':ticketportal.performance.120009907');
  assert.strictEqual(events[0].summary, 'HELENA Forever  19.10.2026 19:00');
});

test('quick-261005-orv: TICKET_ICS_MODE_SENDERS deepEquals [vstupenky@ticketportal.cz, automat@webticket.cz], and that sender is absent from both the text and body parser registries (D-02) (updated quick-261028-h1n)', () => {
  assert.deepEqual(TICKET_ICS_MODE_SENDERS, ['vstupenky@ticketportal.cz', 'automat@webticket.cz']);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL, 'vstupenky@ticketportal.cz'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL, 'vstupenky@ticketportal.cz'), false);
});

test('quick-261005-orv: resolveTicketProcessingJobs -- the real-shaped Ticketportal.cz message yields exactly ONE job, mode "ics" (D-02)', () => {
  const message = ticketportalCzRealShapedMessage();
  const jobs = resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION.config.ticketingPortals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'ics');
  assert.strictEqual(jobs[0].message, message);
  assert.equal(jobs[0].portal.identifyingEmail, 'vstupenky@ticketportal.cz');
});

test('quick-261005-orv: a Ticketportal.cz message with the 3 PDFs but NO .ics yields zero jobs and appliesTo is false; with the .ics present appliesTo is true (D-02)', () => {
  const eTicketPdf = ticketportalCzFakeAttachment(TICKETPORTAL_CZ_ETICKET_PDF_NAME, 'application/octet-stream');
  const feeReceiptPdf = ticketportalCzFakeAttachment(TICKETPORTAL_CZ_FEE_RECEIPT_PDF_NAME, 'application/octet-stream');
  const termsPdf = ticketportalCzFakeAttachment(TICKETPORTAL_CZ_TERMS_PDF_NAME, 'application/octet-stream');
  const noIcsMessage = fakeMessage(REAL_TICKETPORTAL_CZ_FROM_HEADER, [eTicketPdf, feeReceiptPdf, termsPdf], '', undefined, REAL_TICKETPORTAL_CZ_SUBJECT);

  const jobs = resolveTicketProcessingJobs([noIcsMessage], TICKETING_PORTALS_ACTION.config.ticketingPortals);
  assert.equal(jobs.length, 0);
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(ticketportalCzOneMessageThread(noIcsMessage)), false);

  const withIcsMessage = ticketportalCzRealShapedMessage();
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(ticketportalCzOneMessageThread(withIcsMessage)), true);
});

test('quick-261005-orv: a text/calendar attachment on any of the OTHER five portal senders never produces a mode "ics" job (D-02)', () => {
  const otherFivePortalSenders = [
    '"Enigoo" <no-reply@enigoo.cz>',
    '"Kino Art" <rezervace@kinoart.cz>',
    '"Ticketmaster" <noreply@ticketmaster.cz>',
    '"Entradio" <no-reply@app.entradio.cz>',
    '"Fever" <hello@feverup.com>',
  ];

  otherFivePortalSenders.forEach(function (fromHeader) {
    const icsAttachment = ticketportalCzFakeAttachment('event.ics', 'text/calendar', REAL_TICKETPORTAL_CZ_ICS_TEXT);
    const message = fakeMessage(fromHeader, [icsAttachment], '', undefined, '');
    const jobs = resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION.config.ticketingPortals);

    jobs.forEach(function (job) {
      assert.notEqual(job.mode, 'ics');
    });
  });
});

test('quick-261005-orv: findTicketIcsAttachments returns exactly the one text/calendar fake (identity) from the real-shaped message, and [] from a PDF-only message (D-02)', () => {
  const message = ticketportalCzRealShapedMessage();
  const icsAttachments = findTicketIcsAttachments(message);
  assert.equal(icsAttachments.length, 1);
  assert.strictEqual(icsAttachments[0], message.getAttachments()[0]);

  const eTicketPdf = ticketportalCzFakeAttachment(TICKETPORTAL_CZ_ETICKET_PDF_NAME, 'application/octet-stream');
  const pdfOnlyMessage = fakeMessage(REAL_TICKETPORTAL_CZ_FROM_HEADER, [eTicketPdf], '', undefined, '');
  assert.deepEqual(findTicketIcsAttachments(pdfOnlyMessage), []);
});

test('quick-261005-orv: findTicketportalCzTicketPdfAttachment finds the eTicket PDF (identity) and rejects the fee receipt + T&Cs PDF, proving the rejection is the discriminator, not the PDF filter (D-03)', () => {
  const message = ticketportalCzRealShapedMessage();
  const found = findTicketportalCzTicketPdfAttachment(message);
  assert.strictEqual(found, message.getAttachments()[1]);

  const feeReceiptPdf = ticketportalCzFakeAttachment(TICKETPORTAL_CZ_FEE_RECEIPT_PDF_NAME, 'application/octet-stream');
  const termsPdf = ticketportalCzFakeAttachment(TICKETPORTAL_CZ_TERMS_PDF_NAME, 'application/octet-stream');
  const noEticketMessage = fakeMessage(REAL_TICKETPORTAL_CZ_FROM_HEADER, [feeReceiptPdf, termsPdf], '', undefined, '');
  assert.equal(findTicketportalCzTicketPdfAttachment(noEticketMessage), null);

  // findTicketPdfAttachments DOES include the diacritic T&Cs filename (it is
  // a .pdf) -- proves the null above comes from the "eTicket" discriminator.
  assert.equal(findTicketPdfAttachments(noEticketMessage).length, 2);

  assert.strictEqual(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL['vstupenky@ticketportal.cz'], findTicketportalCzTicketPdfAttachment);
});

test('quick-261005-orv: stripTicketportalCzSummaryDateSuffix strips the baked-in date tail, trims a plain summary unchanged, and never throws on null/undefined/empty (D-04b)', () => {
  assert.equal(stripTicketportalCzSummaryDateSuffix('HELENA Forever  19.10.2026 19:00'), 'HELENA Forever');
  assert.equal(stripTicketportalCzSummaryDateSuffix('  Some Other Event  '), 'Some Other Event');
  assert.equal(stripTicketportalCzSummaryDateSuffix(null), '');
  assert.equal(stripTicketportalCzSummaryDateSuffix(undefined), '');
  assert.equal(stripTicketportalCzSummaryDateSuffix(''), '');
});

test('quick-261005-orv: ticketInstantToWallClockComponents converts via the injected formatter, honors the passed timezone, records the exact call the spy sees, and fails closed on a malformed formatter output (D-04c)', () => {
  const realEvent = parseIcs(REAL_TICKETPORTAL_CZ_ICS_TEXT)[0];

  assert.deepEqual(ticketInstantToWallClockComponents(realEvent.start, 'Europe/Prague', intlFormatDateForTests), {
    year: 2026,
    month: 9,
    day: 19,
    hour: 19,
    minute: 0,
  });
  assert.deepEqual(ticketInstantToWallClockComponents(realEvent.end, 'Europe/Prague', intlFormatDateForTests), {
    year: 2026,
    month: 9,
    day: 19,
    hour: 21,
    minute: 30,
  });

  assert.deepEqual(ticketInstantToWallClockComponents(realEvent.start, 'Etc/UTC', intlFormatDateForTests), {
    year: 2026,
    month: 9,
    day: 19,
    hour: 17,
    minute: 0,
  });
  assert.deepEqual(ticketInstantToWallClockComponents(realEvent.end, 'Etc/UTC', intlFormatDateForTests), {
    year: 2026,
    month: 9,
    day: 19,
    hour: 19,
    minute: 30,
  });

  const spyCalls = [];
  const spyFormatter = function (date, timeZone, pattern) {
    spyCalls.push({ date: date, timeZone: timeZone, pattern: pattern });
    return intlFormatDateForTests(date, timeZone, pattern);
  };
  ticketInstantToWallClockComponents(realEvent.start, 'Europe/Prague', spyFormatter);
  assert.equal(spyCalls.length, 1);
  assert.strictEqual(spyCalls[0].date, realEvent.start);
  assert.equal(spyCalls[0].timeZone, 'Europe/Prague');
  assert.equal(spyCalls[0].pattern, 'yyyy-MM-dd HH:mm');

  assert.throws(function () {
    ticketInstantToWallClockComponents(realEvent.start, 'Europe/Prague', function () {
      return '19.10.2026';
    });
  });
});

test('quick-261005-orv: buildTicketCalendarEventResource honors an explicit parsedTicket.end, and every pre-existing portal (no end field) still gets the DEFAULT_EVENT_DURATION_MINUTES default (D-05)', () => {
  const withExplicitEnd = Object.assign({}, ENIGOO_SHAPED_PARSED_TICKET, {
    year: 2026,
    month: 9,
    day: 19,
    hour: 19,
    minute: 0,
    end: { year: 2026, month: 9, day: 19, hour: 21, minute: 30 },
  });
  const built = buildTicketCalendarEventResource(withExplicitEnd, 'Europe/Prague', []);
  assert.equal(built.resource.start.dateTime, '2026-10-19T19:00:00');
  assert.equal(built.resource.end.dateTime, '2026-10-19T21:30:00');

  // REGRESSION: Kino Art's own parsed ticket has no `end` property at all.
  const kinoArtParsed = parseKinoArtTicketText(REAL_KINO_ART_VELKY_SAL_BODY_TEXT);
  assert.equal(Object.prototype.hasOwnProperty.call(kinoArtParsed, 'end'), false);
  const kinoArtBuilt = buildTicketCalendarEventResource(kinoArtParsed, 'Europe/Prague', []);
  const kinoArtStartComponents = {
    year: kinoArtParsed.year,
    month: kinoArtParsed.month,
    day: kinoArtParsed.day,
    hour: kinoArtParsed.hour,
    minute: kinoArtParsed.minute,
  };
  assert.equal(
    kinoArtBuilt.resource.end.dateTime,
    formatWallClockComponentsIso(addMinutesToWallClockComponents(kinoArtStartComponents, DEFAULT_EVENT_DURATION_MINUTES))
  );

  // REGRESSION: the Enigoo-shaped parsed ticket, same proof.
  const enigooBuilt = buildTicketCalendarEventResource(ENIGOO_SHAPED_PARSED_TICKET, 'Europe/Prague', []);
  const enigooStartComponents = {
    year: ENIGOO_SHAPED_PARSED_TICKET.year,
    month: ENIGOO_SHAPED_PARSED_TICKET.month,
    day: ENIGOO_SHAPED_PARSED_TICKET.day,
    hour: ENIGOO_SHAPED_PARSED_TICKET.hour,
    minute: ENIGOO_SHAPED_PARSED_TICKET.minute,
  };
  assert.equal(
    enigooBuilt.resource.end.dateTime,
    formatWallClockComponentsIso(addMinutesToWallClockComponents(enigooStartComponents, DEFAULT_EVENT_DURATION_MINUTES))
  );

  assert.equal(DEFAULT_EVENT_DURATION_MINUTES, 120);
});

test('quick-261005-orv: buildTicketportalCzParsedTicket carries the real DTEND as parsedTicket.end; a DERIVED fixture with DTEND removed has no own end, falling back to start+120 (D-05)', () => {
  const realEvent = parseIcs(REAL_TICKETPORTAL_CZ_ICS_TEXT)[0];
  const parsed = buildTicketportalCzParsedTicket(realEvent, TICKETPORTAL_CZ_ETICKET_PDF_NAME, 'Europe/Prague', intlFormatDateForTests);
  assert.deepEqual(parsed.end, { year: 2026, month: 9, day: 19, hour: 21, minute: 30 });

  const derivedEvent = parseIcs(TICKETPORTAL_CZ_DERIVED_ICS_NO_DTEND_TEXT)[0];
  const derivedParsed = buildTicketportalCzParsedTicket(derivedEvent, TICKETPORTAL_CZ_ETICKET_PDF_NAME, 'Europe/Prague', intlFormatDateForTests);
  assert.equal(Object.prototype.hasOwnProperty.call(derivedParsed, 'end'), false);
  const derivedBuilt = buildTicketCalendarEventResource(derivedParsed, 'Europe/Prague', []);
  assert.equal(derivedBuilt.resource.end.dateTime, '2026-10-19T21:00:00');
});

test('quick-261005-orv: extractTicketportalCzOrderNumber reads the order number from the eTicket filename; buildTicketportalCzParsedTicket never uses the .ics UID as ticketIdentifier, and throws on an empty stripped summary (D-04d)', () => {
  assert.equal(extractTicketportalCzOrderNumber('eTicket_13634244.pdf'), '13634244');
  assert.equal(extractTicketportalCzOrderNumber('eTicket.pdf'), null);
  assert.equal(extractTicketportalCzOrderNumber(null), null);
  assert.equal(extractTicketportalCzOrderNumber(''), null);

  const realEvent = parseIcs(REAL_TICKETPORTAL_CZ_ICS_TEXT)[0];
  const parsed = buildTicketportalCzParsedTicket(realEvent, 'eTicket_13634244.pdf', 'Europe/Prague', intlFormatDateForTests);
  assert.deepEqual(parsed, {
    eventName: 'HELENA Forever',
    location: 'BOBYHALL, Sportovní 559/2A, Brno',
    year: 2026,
    month: 9,
    day: 19,
    hour: 19,
    minute: 0,
    end: { year: 2026, month: 9, day: 19, hour: 21, minute: 30 },
    ticketIdentifier: '13634244',
  });
  assert.notStrictEqual(parsed.ticketIdentifier, realEvent.uid);

  const parsedWithNullPdfName = buildTicketportalCzParsedTicket(realEvent, null, 'Europe/Prague', intlFormatDateForTests);
  assert.equal(parsedWithNullPdfName.ticketIdentifier, null);
  assert.notStrictEqual(parsedWithNullPdfName.ticketIdentifier, realEvent.uid);

  const emptySummaryEvent = parseIcs(TICKETPORTAL_CZ_DERIVED_ICS_EMPTY_SUMMARY_TEXT)[0];
  assert.throws(function () {
    buildTicketportalCzParsedTicket(emptySummaryEvent, 'eTicket_13634244.pdf', 'Europe/Prague', intlFormatDateForTests);
  });
});

test('quick-261005-orv: processTicketFromIcsAttachment end-to-end -- exactly 1 insert with the real event shape, PDF-filename dedup key, the UID nowhere in the resource, and the dedup lookup keyed on it (D-04e/D-08)', () => {
  withTicketportalCzIcsRunGlobals(function (calls) {
    const listCalls = [];
    const previousList = global.Calendar.Events.list;
    global.Calendar.Events.list = function (calendarId, params) {
      listCalls.push({ calendarId: calendarId, params: params });
      return previousList(calendarId, params);
    };

    const message = ticketportalCzRealShapedMessage();
    processTicketFromIcsAttachment(message, { identifyingEmail: 'vstupenky@ticketportal.cz', calendarId: null, insertPdfIntoEvent: true });

    assert.equal(calls.inserted.length, 1);
    const insertCall = calls.inserted[0];
    assert.equal(insertCall.calendarId, 'DEFAULT_CAL');
    assert.equal(insertCall.resource.summary, 'HELENA Forever');
    assert.equal(insertCall.resource.location, 'BOBYHALL, Sportovní 559/2A, Brno');
    assert.equal(insertCall.resource.start.dateTime, '2026-10-19T19:00:00');
    assert.equal(insertCall.resource.start.timeZone, 'Europe/Prague');
    assert.equal(insertCall.resource.end.dateTime, '2026-10-19T21:30:00');
    assert.equal(insertCall.resource.end.timeZone, 'Europe/Prague');
    assert.equal(insertCall.resource.extendedProperties.private.ticketIdentifier, '13634244');
    assert.equal(JSON.stringify(insertCall.resource).indexOf('ticketportal.performance'), -1);
    assert.equal(insertCall.resource.attachments.length, 1);
    assert.equal(insertCall.resource.attachments[0].mimeType, 'application/pdf');
    assert.equal(insertCall.resource.attachments[0].title, 'HELENA Forever - 2026-10-19 - 13634244.pdf');
    assert.equal(insertCall.optionalArgs.supportsAttachments, true);
    assert.equal(calls.created.length, 1);
    assert.equal(calls.fetched.length, 0);

    assert.equal(listCalls.length, 1);
    assert.equal(listCalls[0].params.privateExtendedProperty, 'ticketIdentifier=13634244');
  });
});

test('quick-261005-orv: processTicketFromIcsAttachment with insertPdfIntoEvent false still tags ticketIdentifier, but creates no attachment and no Drive copy (D-04e)', () => {
  withTicketportalCzIcsRunGlobals(function (calls) {
    const message = ticketportalCzRealShapedMessage();
    processTicketFromIcsAttachment(message, { identifyingEmail: 'vstupenky@ticketportal.cz', calendarId: null, insertPdfIntoEvent: false });

    assert.equal(calls.inserted.length, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(calls.inserted[0].resource, 'attachments'), false);
    assert.equal(calls.created.length, 0);
    assert.equal(calls.inserted[0].resource.extendedProperties.private.ticketIdentifier, '13634244');
  });
});

test('quick-261005-orv: processTicketFromIcsAttachment -- when the spy list returns an existing tagged event, there are 0 inserts and 0 Drive copies (D-04e)', () => {
  withTicketportalCzIcsRunGlobals(function (calls) {
    global.Calendar.Events.list = function () {
      return { items: [{ id: 'existing-event' }] };
    };

    const message = ticketportalCzRealShapedMessage();
    processTicketFromIcsAttachment(message, { identifyingEmail: 'vstupenky@ticketportal.cz', calendarId: null, insertPdfIntoEvent: true });

    assert.equal(calls.inserted.length, 0);
    assert.equal(calls.created.length, 0);
  });
});

test('quick-261005-orv: processTicketFromIcsAttachment throws on a derived .ics with no VEVENT at all, with zero inserts -- no silent no-op (D-04a)', () => {
  withTicketportalCzIcsRunGlobals(function (calls) {
    const icsAttachment = ticketportalCzFakeAttachment('event.ics', 'text/calendar', TICKETPORTAL_CZ_DERIVED_ICS_NO_VEVENT_TEXT);
    const message = fakeMessage(REAL_TICKETPORTAL_CZ_FROM_HEADER, [icsAttachment], '', undefined, REAL_TICKETPORTAL_CZ_SUBJECT);

    assert.throws(function () {
      processTicketFromIcsAttachment(message, { identifyingEmail: 'vstupenky@ticketportal.cz', calendarId: null, insertPdfIntoEvent: true });
    });
    assert.equal(calls.inserted.length, 0);
  });
});

test('quick-261005-orv: TICKETING_PORTALS_ACTION.run on a one-message real-shaped Ticketportal.cz thread gives exactly 1 insert with the 19:00/21:30 times, 1 attachment under the shipped insertPdfIntoEvent true (dispatch)', () => {
  withTicketportalCzIcsRunGlobals(function (calls) {
    const message = ticketportalCzRealShapedMessage();
    const thread = ticketportalCzOneMessageThread(message);
    TICKETING_PORTALS_ACTION.run(thread);

    assert.equal(calls.inserted.length, 1);
    assert.equal(calls.inserted[0].resource.start.dateTime, '2026-10-19T19:00:00');
    assert.equal(calls.inserted[0].resource.end.dateTime, '2026-10-19T21:30:00');
    assert.equal(calls.inserted[0].resource.attachments.length, 1);
  });
});

test('quick-261005-orv: TICKETING_PORTALS_ACTION.config.ticketingPortals[5] is the shipped Ticketportal.cz entry, and resolveTicketingCalendarId on it returns the passed default (D-06)', () => {
  const portals = TICKETING_PORTALS_ACTION.config.ticketingPortals;
  assert.deepEqual(portals[5], { identifyingEmail: 'vstupenky@ticketportal.cz', calendarId: null, insertPdfIntoEvent: true });
  assert.equal(resolveTicketingCalendarId(portals[5], 'GLOBAL_DEFAULT_CAL'), 'GLOBAL_DEFAULT_CAL');
});

// =============================================================================
// quick-261026-ma6: smsticket.cz, the SEVENTH portal, BODY-SOURCED with an
// EMPTY text/plain part
// =============================================================================
//
// MIME FACTS (decoded by the planner from the real sample .eml):
//   multipart/mixed
//     multipart/alternative
//       text/plain; charset=utf-8, base64, 0 BYTES (EMPTY)
//       text/html; charset=utf-8, base64, 26803 bytes
//     multipart/mixed
//       application/pdf -- name arrives ONLY via the RFC 2047-encoded
//       Content-Type `name=` parameter (bare `attachment` Content-Disposition,
//       no filename there). Decodes to
//       "smsticket - Rybova mše vánoční a Vánoce Karla Svobody .pdf" (note
//       the space before .pdf). ONE PDF holds BOTH tickets of the purchase.
//   No .ics attachment anywhere -- this portal is BODY-SOURCED.
//   From: "smsticket" <info@smsticket.cz>. DKIM/SPF/DMARC pass, p=QUARANTINE.
//   Subject (decoded): "smsticket: Tickets purchase Rybova mše vánoční a
//   Vánoce Karla Svobody" (no trailing space).
//
// Because the real text/plain part is EMPTY, message.getPlainBody() hands
// the parser nothing -- this is what forces the generic D-02 HTML fallback
// (ticketingMessageBodyText/ticketingHtmlToPlainText) rather than a
// smsticket-specific workaround.
//
// FIXTURE PROVENANCE (D-13): SMSTICKET_FIXTURE_HTML below is a real-structure
// excerpt of the decoded HTML body -- markup, inline-style quirks, entities
// and whitespace (including trailing spaces before <br />/</p>) are real.
// Spacer rows are trimmed to one representative &nbsp; row. The two real
// entry codes, the two real Apple Wallet pass GUIDs, the real email-preview
// URL's GUID and the two real QR-code digit strings are LIVE BEARER
// CREDENTIALS for an event on 6.12.2026 (whoever first shows a valid code
// gets in) -- push-public.bat copies test/*.test.js into the PUBLIC repo, so
// per this suite's existing FIXTURE PROVENANCE rule (see this file's
// Ticketportal.cz section) those values are substituted with shape-identical
// FICTIONAL values: entry codes 123-456-7 and 765-432-1; GUIDs
// 00000000-0000-0000-0000-000000000000/...0001/...0002; QR digits
// 1234567/7654321. Every other value (event name, venue, seat labels,
// prices) is real.

const SMSTICKET_FIXTURE_HTML = `<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" style="width:100%;">
<head>
    <meta http-equiv="Content-type" content="text/html;charset=UTF-8" />
    <title>smsticket: Tickets purchase Rybova mše v&#225;nočn&#237; a V&#225;noce Karla Svobody </title>
    <style type="text/css">
        p a {
            color: #009deb;
            text-decoration: none;
        }
    </style>
</head>
<body yahoo="fix" leftmargin="0" topmargin="0" marginwidth="0" marginheight="0">
    <table width="100%" align="center" border="0" cellpadding="0" cellspacing="0">
        <tr>
            <td align="center" style="padding-left: 39px; padding-right: 39px;">
                <p style="line-height: 14px; color: #b2b2b2; font-size:10px">
                    Email does not display correctly? Click <a href="https://www.smsticket.cz/email/nahled/00000000-0000-0000-0000-000000000000">HERE</a>
                </p>
            </td>
        </tr>
        <tr>
            <td height="8" width="600" style="font-size:8px; line-height:8px;">&nbsp;</td>
        </tr>
        <tr>
            <td height="24" bgcolor="000000" width="600" align="left">
                <a href="https://www.smsticket.cz/">
                    <img src="http://www.smsticket.cz/Static/Images/emails/logo.gif" alt="smsticket" style="display:block;" />
                </a>
            </td>
        </tr>
        <tr>
            <td align="center" width="600" bgcolor="330F00" valign="top" style="line-height: 22px;">
                <img src="http://www.smsticket.cz/cdn/events/2026/69688/710-174b82090a944632901106440904334a.png" alt="Rybova mše v&#225;nočn&#237; a V&#225;noce Karla Svobody " />
            </td>
        </tr>
        <tr>
            <td align="left" width="600" bgcolor="330F00" style="padding-left: 39px; padding-right: 39px;">
                <p style="line-height: 36px; color: #ffffff; font-size:24px; font-weight: bold;">
                    Rybova mše v&#225;nočn&#237; a V&#225;noce Karla Svobody
                </p>
                <p style="line-height: 30px; color: #ffffff; font-size:18px;">
Sunday 6.12.2026 at 17:00                                                <br />
                    KD Rub&#237;n, Brno
                </p>
                <p style="line-height: 24px; color: #ffffff; font-size:15px;">
                    <a href="https://www.smsticket.cz/vstupenky/69688-rybova-mse-vanocni-a-vanoce-karla-svobody-kd-rubin-brno-moravske-klavirni-trio" style="color: #724E3F; text-decoration: underline;">Event detail</a>
                </p>
            </td>
        </tr>
        <tr>
            <td align="left" width="600" bgcolor="ffffff" style="font-size: 15px; padding-left: 39px; padding-right: 39px">
                <p style="line-height: 24px; color: #666666;">
                    Hello,<br><br>
Thank you for your purchase. <br>We're sending you a code to show when entering the event. If you want to print your tickets we have included them as a PDF attachment. <br>Have a great time!
                </p>
            </td>
        </tr>
        <tr>
            <td align="center" bgcolor="ffffff">
                <p style="line-height: 24px; font-size: 21px; color: #010101;">
                    <strong>Sezen&#237;, řada 19, m&#237;sto 8 / Z&#225;kladn&#237; cena</strong>
                </p>
            </td>
        </tr>
        <tr>
            <td align="center" width="600" bgcolor="ffffff">
                <p style="line-height: 24px; font-size: 18px; color: #666666;">
590 Kč                                                </p>
            </td>
        </tr>
        <tr>
            <td align="center" width="600" bgcolor="ffffff">
                <table border="0" width="88" bgcolor="ebebeb" align="center" cellpadding="0" cellspacing="0">
                    <tbody>
                        <tr>
                            <td align="center" width="88" bgcolor="ebebeb">
                                <p style="color: #010101; font-size: 15px;">
                                    <b>123-456-7</b>
                                </p>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </td>
        </tr>
        <tr>
            <td align="center" class="left" bgcolor="ffffff">
                <p style="line-height: 24px; font-size: 13px;">
                    <a href="https://www.smsticket.cz/nakupy/vstupenky/00000000-0000-0000-0000-000000000001/apple-pass">Add to Apple Wallet</a>
                </p>
            </td>
        </tr>
        <tr>
            <td align="center" bgcolor="ffffff">
                <img src="http://www.smsticket.cz/api/widgets/qr/180/180/1234567" alt="123-456-7" />
            </td>
        </tr>
        <tr>
            <td align="center" bgcolor="ffffff">
                <p style="line-height: 24px; font-size: 21px; color: #010101;">
                    <strong>Sezen&#237;, řada 19, m&#237;sto 7 / Z&#225;kladn&#237; cena</strong>
                </p>
            </td>
        </tr>
        <tr>
            <td align="center" width="600" bgcolor="ffffff">
                <p style="line-height: 24px; font-size: 18px; color: #666666;">
590 Kč                                                </p>
            </td>
        </tr>
        <tr>
            <td align="center" width="600" bgcolor="ffffff">
                <table border="0" width="88" bgcolor="ebebeb" align="center" cellpadding="0" cellspacing="0">
                    <tbody>
                        <tr>
                            <td align="center" width="88" bgcolor="ebebeb">
                                <p style="color: #010101; font-size: 15px;">
                                    <b>765-432-1</b>
                                </p>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </td>
        </tr>
        <tr>
            <td align="center" class="left" bgcolor="ffffff">
                <p style="line-height: 24px; font-size: 13px;">
                    <a href="https://www.smsticket.cz/nakupy/vstupenky/00000000-0000-0000-0000-000000000002/apple-pass">Add to Apple Wallet</a>
                </p>
            </td>
        </tr>
        <tr>
            <td align="center" bgcolor="ffffff">
                <img src="http://www.smsticket.cz/api/widgets/qr/180/180/7654321" alt="765-432-1" />
            </td>
        </tr>
        <tr>
            <td bgcolor="ffffff" width="600" style="padding-left: 39px; padding-right: 39px;">
                <p style="line-height: 24px; color: #666666;">
                    Your tickets are stored <a href="https://www.smsticket.cz/muj">on your account.</a>
                </p>
            </td>
        </tr>
        <tr>
            <td align="center" width="600" bgcolor="ffffff" style="font-size: 15px; padding-left: 39px; padding-right: 39px">
                <p style="line-height: 24px; color: #666666;">Follow us and get info on interesting events or play the Wheel of Fortune for free tickets every week! </p>
            </td>
        </tr>
        <tr>
            <td align="center" width="600" bgcolor="ffffff" style="padding-left: 39px; padding-right: 39px; font-size: 10px">
                <p style="line-height: 15px; color: #b2b2b2;">
                    You have received this email because you purchased a ticket(s) with smsticket.cz
                </p>
                <p style="line-height: 15px; color: #b2b2b2;">
                    email: <a href="mailto:info@smsticket.cz" style="color: #009deb;">info@smsticket.cz</a>
                </p>
            </td>
        </tr>
    </table>
</body>
</html>`;

// SMSTICKET_EXPECTED_HELPER_LINES -- EXACTLY
// ticketingHtmlToPlainText(SMSTICKET_FIXTURE_HTML).split('\n'), verified by
// the planner against a Node prototype of the exact algorithm Task 1
// implements. The full real 26 KB body produces the same lines, with the
// real codes, plus four extra footer lines.
const SMSTICKET_EXPECTED_HELPER_LINES = [
  'Email does not display correctly? Click HERE',
  'Rybova mše vánoční a Vánoce Karla Svobody',
  'Sunday 6.12.2026 at 17:00',
  'KD Rubín, Brno',
  'Event detail',
  'Hello,',
  'Thank you for your purchase.',
  "We're sending you a code to show when entering the event. If you want to print your tickets we have included them as a PDF attachment.",
  'Have a great time!',
  'Sezení, řada 19, místo 8 / Základní cena',
  '590 Kč',
  '123-456-7',
  'Add to Apple Wallet',
  'Sezení, řada 19, místo 7 / Základní cena',
  '590 Kč',
  '765-432-1',
  'Add to Apple Wallet',
  'Your tickets are stored on your account.',
  'Follow us and get info on interesting events or play the Wheel of Fortune for free tickets every week!',
  'You have received this email because you purchased a ticket(s) with smsticket.cz',
  'email: info@smsticket.cz',
];

const SMSTICKET_FIXTURE_FROM = '"smsticket" <info@smsticket.cz>';
const SMSTICKET_FIXTURE_SUBJECT = 'smsticket: Tickets purchase Rybova mše vánoční a Vánoce Karla Svobody';
// The real filename arrives only via the RFC 2047-encoded Content-Type
// `name=` parameter; note the real space before ".pdf".
const SMSTICKET_FIXTURE_PDF_NAME = 'smsticket - Rybova mše vánoční a Vánoce Karla Svobody .pdf';
const SMSTICKET_FIXTURE_RECEIVED_DATE = new Date(2026, 9, 26, 15, 9, 57);

// EXPECTED_SMSTICKET_DESCRIPTION -- the four paragraphs
// (eventName, location, dateTimeText, ticketLines) joined by '\n\n'; the
// ticket-lines paragraph itself joins its two per-seat lines with a single
// '\n' (D-08).
const EXPECTED_SMSTICKET_DESCRIPTION = [
  'Rybova mše vánoční a Vánoce Karla Svobody',
  'KD Rubín, Brno',
  '6.12.2026 at 17:00',
  'Sezení, řada 19, místo 8 / Základní cena | 590 Kč | 123-456-7\nSezení, řada 19, místo 7 / Základní cena | 590 Kč | 765-432-1',
].join('\n\n');

// smsticketRealShapedMessage -- the real-shaped smsticket.cz confirmation:
// EMPTY text/plain (the real structural fact that forces the D-02 HTML
// fallback), real-structure HTML body, real subject/from, and one real-named
// PDF attachment exposing copyBlob (needed by processTicketFromMessageBody's
// insertPdfIntoEvent path). `overrides` may replace plainBody, htmlBody,
// subject or attachments, for the hardening tests in the sibling Task 2
// section below.
function smsticketRealShapedMessage(overrides) {
  const opts = overrides || {};
  const attachments = Object.prototype.hasOwnProperty.call(opts, 'attachments')
    ? opts.attachments
    : [
        Object.assign(fakeAttachment(SMSTICKET_FIXTURE_PDF_NAME, 'application/pdf'), {
          copyBlob: function () {
            return entradioFakeBlob('application/pdf');
          },
        }),
      ];

  return {
    getFrom: function () {
      return SMSTICKET_FIXTURE_FROM;
    },
    getPlainBody: function () {
      return Object.prototype.hasOwnProperty.call(opts, 'plainBody') ? opts.plainBody : '';
    },
    getBody: function () {
      return Object.prototype.hasOwnProperty.call(opts, 'htmlBody') ? opts.htmlBody : SMSTICKET_FIXTURE_HTML;
    },
    getSubject: function () {
      return Object.prototype.hasOwnProperty.call(opts, 'subject') ? opts.subject : SMSTICKET_FIXTURE_SUBJECT;
    },
    getDate: function () {
      return SMSTICKET_FIXTURE_RECEIVED_DATE;
    },
    getAttachments: function () {
      return attachments;
    },
  };
}

function smsticketOneMessageThread(message) {
  return {
    getMessages: function () {
      return [message];
    },
  };
}

// --- THE TRACER: appliesTo + run, end to end --------------------------------

test('quick-261026-ma6: TICKETING_PORTALS_ACTION.appliesTo is true for a real-shaped smsticket.cz confirmation with an EMPTY text/plain part (D-01, D-02, D-09)', () => {
  const thread = smsticketOneMessageThread(smsticketRealShapedMessage());
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true);
});

test('quick-261026-ma6: TICKETING_PORTALS_ACTION.run on the real-shaped smsticket.cz thread gives exactly ONE insert with the full expected resource, tagged by the first entry code, with NO attachments key and ZERO outbound fetches (D-01, D-02, D-04, D-05, D-06, D-07, D-08, D-11)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    const listCalls = [];
    const originalList = global.Calendar.Events.list;
    global.Calendar.Events.list = function (calendarId, options) {
      listCalls.push({ calendarId: calendarId, options: options });
      return originalList(calendarId, options);
    };

    const thread = smsticketOneMessageThread(smsticketRealShapedMessage());
    TICKETING_PORTALS_ACTION.run(thread);

    assert.equal(calls.inserted.length, 1);
    const insertCall = calls.inserted[0];
    assert.equal(insertCall.calendarId, 'DEFAULT_CAL');
    assert.deepEqual(insertCall.resource, {
      summary: 'Rybova mše vánoční a Vánoce Karla Svobody',
      location: 'KD Rubín, Brno',
      start: { dateTime: '2026-12-06T17:00:00', timeZone: 'Europe/Prague' },
      end: { dateTime: '2026-12-06T19:00:00', timeZone: 'Europe/Prague' },
      description: EXPECTED_SMSTICKET_DESCRIPTION,
      extendedProperties: { private: { ticketIdentifier: '123-456-7' } },
    });
    assert.equal(Object.prototype.hasOwnProperty.call(insertCall.resource, 'attachments'), false);
    assert.equal(calls.fetched.length, 0);

    assert.equal(listCalls.length, 1);
    assert.equal(listCalls[0].options.privateExtendedProperty, 'ticketIdentifier=123-456-7');
  });
});

// --- ticketingHtmlToPlainText / parseSmsticketTicketText --------------------

test('quick-261026-ma6: ticketingHtmlToPlainText renders the real-structure smsticket.cz HTML into the exact expected plain-text lines, and never throws on null/undefined/empty input (D-02)', () => {
  assert.deepEqual(ticketingHtmlToPlainText(SMSTICKET_FIXTURE_HTML).split('\n'), SMSTICKET_EXPECTED_HELPER_LINES);
  assert.equal(ticketingHtmlToPlainText(null), '');
  assert.equal(ticketingHtmlToPlainText(undefined), '');
  assert.equal(ticketingHtmlToPlainText(''), '');
});

test('quick-261026-ma6: parseSmsticketTicketText on the HTML-derived text yields the exact expected shape, in one assertion (D-03 through D-08)', () => {
  const text = ticketingHtmlToPlainText(SMSTICKET_FIXTURE_HTML);
  const parsed = parseSmsticketTicketText(text, SMSTICKET_FIXTURE_RECEIVED_DATE, SMSTICKET_FIXTURE_SUBJECT);

  assert.deepEqual(parsed, {
    eventName: 'Rybova mše vánoční a Vánoce Karla Svobody',
    location: 'KD Rubín, Brno',
    year: 2026,
    month: 11,
    day: 6,
    hour: 17,
    minute: 0,
    ticketIdentifier: '123-456-7',
    description: EXPECTED_SMSTICKET_DESCRIPTION,
  });
});

// --- ticketingMessageBodyText -------------------------------------------------

test('quick-261026-ma6: ticketingMessageBodyText returns a non-blank plain body verbatim, and getBody is NEVER called (D-02)', () => {
  const message = {
    getPlainBody: function () {
      return 'real plain text';
    },
    getBody: function () {
      throw new Error('getBody must not be called when the plain body is non-blank');
    },
  };
  assert.equal(ticketingMessageBodyText(message), 'real plain text');
});

test('quick-261026-ma6: ticketingMessageBodyText falls back to the HTML rendering when the plain body is blank -- empty string, whitespace/CRLF-only, and null all qualify (D-02)', () => {
  ['', '   \r\n\r\n   ', null].forEach(function (blankPlainBody) {
    const message = {
      getPlainBody: function () {
        return blankPlainBody;
      },
      getBody: function () {
        return '<p>Rendered</p>';
      },
    };
    assert.equal(ticketingMessageBodyText(message), 'Rendered');
  });
});

test('quick-261026-ma6: ticketingMessageBodyText returns an empty string for a blank plain body on a message with no getBody at all (D-02)', () => {
  const message = {
    getPlainBody: function () {
      return '';
    },
  };
  assert.equal(ticketingMessageBodyText(message), '');
});

// --- Registry wiring / absence proofs ---------------------------------------

test('quick-261026-ma6: info@smsticket.cz is wired to the exported body parser and content detector (D-01, D-09)', () => {
  assert.equal(typeof parseSmsticketTicketText, 'function');
  assert.equal(typeof smsticketTextHasPurchaseDetails, 'function');
  assert.strictEqual(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL['info@smsticket.cz'], parseSmsticketTicketText);
  assert.strictEqual(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL['info@smsticket.cz'], smsticketTextHasPurchaseDetails);
});

test('quick-261026-ma6: ABSENCE PROOF -- info@smsticket.cz is registered in NEITHER the OCR text-parser registry NOR the attachment-fetcher registry, and is NOT an ICS-mode sender (D-01)', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL, 'info@smsticket.cz'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL, 'info@smsticket.cz'), false);
  assert.equal(TICKET_ICS_MODE_SENDERS.indexOf('info@smsticket.cz'), -1);
});

// --- Config -------------------------------------------------------------------

test('quick-261026-ma6: TICKETING_PORTALS_ACTION.config.ticketingPortals[6] is the shipped smsticket.cz entry, and resolveTicketingCalendarId on it returns the passed default (D-11, D-12)', () => {
  const portals = TICKETING_PORTALS_ACTION.config.ticketingPortals;
  assert.deepEqual(portals[6], { identifyingEmail: 'info@smsticket.cz', calendarId: null, insertPdfIntoEvent: false });
  assert.equal(resolveTicketingCalendarId(portals[6], 'GLOBAL_DEFAULT_CAL'), 'GLOBAL_DEFAULT_CAL');
});

// =============================================================================
// quick-261026-ma6, Task 2 (expansion): the ticket-PDF finder, and hardening
// against Gmail's own plain-text rendering, missing fields, graceful
// degradation and marketing mail
// =============================================================================

// SMSTICKET_FIXTURE_GMAIL_RENDERING_LINES -- a SIMULATION, not an
// observation: Gmail's own getPlainBody() rendering of this HTML cannot be
// observed from the .eml (the same lesson quick-260921-gj0/Fever learned).
// This simulation applies two conventions already evidenced elsewhere in
// this codebase: `[image: alt]` placeholder lines (observed live for Fever,
// D-18 of quick-260921-gj0) and `*bold*` wrapping (Entradio's own plain-text
// bold convention, ENTRADIO_BOLD_VALUE_PATTERN). Joined with '\r\n' by the
// test below.
const SMSTICKET_FIXTURE_GMAIL_RENDERING_LINES = [
  'Email does not display correctly? Click HERE <https://www.smsticket.cz/email/nahled/00000000-0000-0000-0000-000000000000>',
  '[image: smsticket] <https://www.smsticket.cz/>',
  '[image: Rybova mše vánoční a Vánoce Karla Svobody ]',
  'Rybova mše vánoční a Vánoce Karla Svobody',
  'Sunday 6.12.2026 at 17:00',
  'KD Rubín, Brno',
  'Event detail <https://www.smsticket.cz/vstupenky/69688-rybova-mse-vanocni-a-vanoce-karla-svobody-kd-rubin-brno-moravske-klavirni-trio>',
  '',
  'Hello,',
  '',
  'Thank you for your purchase.',
  "We're sending you a code to show when entering the event. If you want to print your tickets we have included them as a PDF attachment.",
  'Have a great time!',
  '*Sezení, řada 19, místo 8 / Základní cena*',
  '590 Kč',
  '*123-456-7*',
  'Add to Apple Wallet <https://www.smsticket.cz/nakupy/vstupenky/00000000-0000-0000-0000-000000000001/apple-pass>',
  '[image: 123-456-7]',
  '*Sezení, řada 19, místo 7 / Základní cena*',
  '590 Kč',
  '*765-432-1*',
  'Add to Apple Wallet <https://www.smsticket.cz/nakupy/vstupenky/00000000-0000-0000-0000-000000000002/apple-pass>',
  '[image: 765-432-1]',
  'Your tickets are stored on your account. <https://www.smsticket.cz/muj>',
];

// SMSTICKET_FIXTURE_MARKETING_HTML -- a fictional newsletter carrying an
// event date in the portal's own format but NO entry code, used to prove
// the content detector rejects routine marketing mail (D-09).
const SMSTICKET_FIXTURE_MARKETING_HTML =
  '<html><body><p>Nenechte si ujít: Vánoční koncert</p><p>Neděle 13.12.2026 v 19:00<br />KD Rubín, Brno</p><p>Vstupenky od 390 Kč na www.smsticket.cz</p></body></html>';

const SMSTICKET_PORTAL_PDF_ON = {
  identifyingEmail: 'info@smsticket.cz',
  calendarId: 'SMS_CAL',
  insertPdfIntoEvent: true,
};

// --- findSmsticketTicketPdfAttachment ---------------------------------------

test('quick-261026-ma6: findSmsticketTicketPdfAttachment returns the named PDF by identity, null for an unrelated PDF, and null for a non-PDF attachment that happens to share the name substring (D-10)', () => {
  const smsticketPdf = fakeAttachment(SMSTICKET_FIXTURE_PDF_NAME, 'application/pdf');
  const termsPdf = fakeAttachment('terms.pdf', 'application/pdf');
  const message = fakeMessage(SMSTICKET_FIXTURE_FROM, [termsPdf, smsticketPdf]);
  assert.equal(findSmsticketTicketPdfAttachment(message), smsticketPdf);

  const noMatchMessage = fakeMessage(SMSTICKET_FIXTURE_FROM, [termsPdf]);
  assert.equal(findSmsticketTicketPdfAttachment(noMatchMessage), null);

  // 'smsticket - x.txt' is text/plain and does not end in .pdf, so it is not
  // even a qualifying PDF attachment (findTicketPdfAttachments excludes it
  // before this finder's own name check ever runs).
  const nonPdfMessage = fakeMessage(SMSTICKET_FIXTURE_FROM, [fakeAttachment('smsticket - x.txt', 'text/plain')]);
  assert.equal(findSmsticketTicketPdfAttachment(nonPdfMessage), null);
});

test('quick-261026-ma6: findSmsticketTicketPdfAttachment is registered strictly in TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL (D-10)', () => {
  assert.strictEqual(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL['info@smsticket.cz'], findSmsticketTicketPdfAttachment);
});

// --- processTicketFromMessageBody with insertPdfIntoEvent true --------------

test('quick-261026-ma6: processTicketFromMessageBody with insertPdfIntoEvent true attaches the real smsticket ticket PDF, renamed by the shared convention, with zero fetches and zero notifications (D-10)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    processTicketFromMessageBody(smsticketRealShapedMessage(), SMSTICKET_PORTAL_PDF_ON);

    assert.equal(calls.inserted.length, 1);
    const insertCall = calls.inserted[0];
    assert.equal(insertCall.calendarId, 'SMS_CAL');
    assert.equal(insertCall.resource.attachments.length, 1);
    assert.equal(insertCall.resource.attachments[0].mimeType, 'application/pdf');
    assert.equal(insertCall.resource.attachments[0].title, 'Rybova mše vánoční a Vánoce Karla Svobody - 2026-12-06 - 123-456-7.pdf');
    assert.equal(insertCall.optionalArgs.supportsAttachments, true);
    assert.equal(calls.fetched.length, 0);
    assert.equal(calls.notified.length, 0);
  });
});

// --- DEDUP -------------------------------------------------------------------

test('quick-261026-ma6: TICKETING_PORTALS_ACTION.run -- when the spy list returns an existing tagged event, there are 0 inserts (D-07 dedup)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    global.Calendar.Events.list = function () {
      return { items: [{ id: 'existing-event' }] };
    };

    const thread = smsticketOneMessageThread(smsticketRealShapedMessage());
    TICKETING_PORTALS_ACTION.run(thread);

    assert.equal(calls.inserted.length, 0);
  });
});

// --- THE LINE-LAYOUT PROOF ---------------------------------------------------

test('quick-261026-ma6: parseSmsticketTicketText on the Gmail-rendering SIMULATION yields the SAME fields as the HTML-derived text, and a venue sharing the date line still resolves the correct location (D-03, D-06)', () => {
  const gmailText = SMSTICKET_FIXTURE_GMAIL_RENDERING_LINES.join('\r\n');
  const parsedGmail = parseSmsticketTicketText(gmailText, SMSTICKET_FIXTURE_RECEIVED_DATE, undefined);

  assert.deepEqual(parsedGmail, {
    eventName: 'Rybova mše vánoční a Vánoce Karla Svobody',
    location: 'KD Rubín, Brno',
    year: 2026,
    month: 11,
    day: 6,
    hour: 17,
    minute: 0,
    ticketIdentifier: '123-456-7',
    description: EXPECTED_SMSTICKET_DESCRIPTION,
  });

  const text = ticketingHtmlToPlainText(SMSTICKET_FIXTURE_HTML);
  const variantText = text.replace('Sunday 6.12.2026 at 17:00\nKD Rubín, Brno', 'Sunday 6.12.2026 at 17:00 KD Rubín, Brno');
  const parsedVariant = parseSmsticketTicketText(variantText, SMSTICKET_FIXTURE_RECEIVED_DATE, SMSTICKET_FIXTURE_SUBJECT);
  assert.equal(parsedVariant.location, 'KD Rubín, Brno');
});

// --- Subject handling ---------------------------------------------------------

test('quick-261026-ma6: a subject with a different event name containing an internal colon wins verbatim, colon included (D-04)', () => {
  const text = ticketingHtmlToPlainText(SMSTICKET_FIXTURE_HTML);
  const parsed = parseSmsticketTicketText(text, SMSTICKET_FIXTURE_RECEIVED_DATE, 'smsticket: Tickets purchase Event: With Colon');
  assert.equal(parsed.eventName, 'Event: With Colon');
});

test('quick-261026-ma6: event-name fallback to the body holds for subject undefined, null, a non-string (42), empty, a prefix-less marketing subject, and the bare prefix (D-04)', () => {
  const text = ticketingHtmlToPlainText(SMSTICKET_FIXTURE_HTML);

  [undefined, null, 42, '', 'marketing subject with no prefix at all', 'smsticket: Tickets purchase '].forEach(function (subject) {
    const parsed = parseSmsticketTicketText(text, SMSTICKET_FIXTURE_RECEIVED_DATE, subject);
    assert.equal(parsed.eventName, 'Rybova mše vánoční a Vánoce Karla Svobody');
  });
});

// --- Throws, each with its specific phrase AND the full raw text -----------

test('quick-261026-ma6: parseSmsticketTicketText throws a specific, diagnosable message for each malformed input, always ending with the full raw text (D-05)', () => {
  function assertThrowsExactMessage(rawText, expectedMessage) {
    assert.throws(
      function () {
        parseSmsticketTicketText(rawText, null, undefined);
      },
      function (err) {
        assert.equal(err.message, expectedMessage);
        return true;
      }
    );
  }

  assertThrowsExactMessage(
    'nothing recognizable here',
    'Unrecognized smsticket.cz ticket text: no date/time found. Full extracted text:\nnothing recognizable here'
  );
  assertThrowsExactMessage(
    '6.12.2026 at 17:00\nVenue',
    'Unrecognized smsticket.cz ticket text: no event name found. Full extracted text:\n6.12.2026 at 17:00\nVenue'
  );
  assertThrowsExactMessage(
    'Event\n6.12.2026 at 17:00',
    'Unrecognized smsticket.cz ticket text: no location found. Full extracted text:\nEvent\n6.12.2026 at 17:00'
  );
  assertThrowsExactMessage(
    'Event\n6.13.2026 at 17:00\nVenue',
    'Month out of range (13) in smsticket.cz ticket date/time match. Full extracted text:\nEvent\n6.13.2026 at 17:00\nVenue'
  );
  assertThrowsExactMessage(
    'Event\n32.12.2026 at 17:00\nVenue',
    'Day out of range (32) in smsticket.cz ticket date/time match. Full extracted text:\nEvent\n32.12.2026 at 17:00\nVenue'
  );
  assertThrowsExactMessage(
    'Event\n6.12.2026 at 24:00\nVenue',
    'Hour out of range (24) in smsticket.cz ticket date/time match. Full extracted text:\nEvent\n6.12.2026 at 24:00\nVenue'
  );
  assertThrowsExactMessage(
    'Event\n6.12.2026 at 17:60\nVenue',
    'Minute out of range (60) in smsticket.cz ticket date/time match. Full extracted text:\nEvent\n6.12.2026 at 17:60\nVenue'
  );
});

// --- Graceful degradation ------------------------------------------------------

test('quick-261026-ma6: graceful degradation -- no codes at all still parses with ticketIdentifier null and a 3-paragraph description; a code sharing its line with its price still becomes the ticketIdentifier, enriched as the bare code (D-07, D-08)', () => {
  const text = ticketingHtmlToPlainText(SMSTICKET_FIXTURE_HTML);

  const noCodesText = text
    .split('\n')
    .filter(function (line) {
      return !/^\d{3}-\d{3}-\d$/.test(line);
    })
    .join('\n');
  const parsedNoCodes = parseSmsticketTicketText(noCodesText, SMSTICKET_FIXTURE_RECEIVED_DATE, SMSTICKET_FIXTURE_SUBJECT);
  assert.equal(parsedNoCodes.ticketIdentifier, null);
  assert.equal(parsedNoCodes.description.split('\n\n').length, 3);

  const sharedLineText = text.replace('590 Kč\n123-456-7', '590 Kč 123-456-7');
  const parsedShared = parseSmsticketTicketText(sharedLineText, SMSTICKET_FIXTURE_RECEIVED_DATE, SMSTICKET_FIXTURE_SUBJECT);
  assert.equal(parsedShared.ticketIdentifier, '123-456-7');
  assert.equal(parsedShared.description.split('\n\n')[3].split('\n')[0], '123-456-7');
});

test('quick-261026-ma6: a code repeated (a bold line plus a Gmail image-placeholder alt) counts once (D-07)', () => {
  const gmailText = SMSTICKET_FIXTURE_GMAIL_RENDERING_LINES.join('\r\n');
  const codes = extractSmsticketTicketCodes(gmailText);
  assert.equal(
    codes.filter(function (code) {
      return code === '123-456-7';
    }).length,
    1
  );
});

// --- Detector ------------------------------------------------------------------

test('quick-261026-ma6: smsticketTextHasPurchaseDetails is true on the HTML-derived text and the Gmail simulation, false on marketing/event-date-only/code-only text, and never throws on null/undefined/empty (D-09)', () => {
  const text = ticketingHtmlToPlainText(SMSTICKET_FIXTURE_HTML);
  const gmailText = SMSTICKET_FIXTURE_GMAIL_RENDERING_LINES.join('\r\n');

  assert.equal(smsticketTextHasPurchaseDetails(text), true);
  assert.equal(smsticketTextHasPurchaseDetails(gmailText), true);
  assert.equal(smsticketTextHasPurchaseDetails(ticketingHtmlToPlainText(SMSTICKET_FIXTURE_MARKETING_HTML)), false);
  assert.equal(smsticketTextHasPurchaseDetails('Váš kód 123-456-7'), false);
  assert.equal(smsticketTextHasPurchaseDetails(null), false);
  assert.equal(smsticketTextHasPurchaseDetails(undefined), false);
  assert.equal(smsticketTextHasPurchaseDetails(''), false);
});

// --- Jobs ------------------------------------------------------------------------

test('quick-261026-ma6: resolveTicketProcessingJobs admits exactly ONE body-mode job for a real-shaped smsticket.cz message even with a PDF attached, and ZERO jobs/appliesTo false for a marketing message with a blank plain body (D-01, D-09)', () => {
  const portals = [{ identifyingEmail: 'info@smsticket.cz', calendarId: 'SMS_CAL', insertPdfIntoEvent: true }];

  const jobs = resolveTicketProcessingJobs([smsticketRealShapedMessage()], portals);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');

  const marketingMessage = smsticketRealShapedMessage({ htmlBody: SMSTICKET_FIXTURE_MARKETING_HTML });
  const marketingJobs = resolveTicketProcessingJobs([marketingMessage], portals);
  assert.equal(marketingJobs.length, 0);

  const thread = smsticketOneMessageThread(marketingMessage);
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), false);
});

// --- ticketingHtmlToPlainText entity/structure checks -------------------------

test('quick-261026-ma6: ticketingHtmlToPlainText entity decoding (amp decoded LAST, no double-decode; hex numeric refs decode) and structural stripping (an nbsp-only cell produces no line; head/style/script/img content never appears) (D-02)', () => {
  assert.equal(ticketingHtmlToPlainText('&amp;lt;'), '&lt;');
  assert.equal(ticketingHtmlToPlainText('&#x159;'), 'ř');
  assert.equal(ticketingHtmlToPlainText('<td>&nbsp;</td><td>Real</td>'), 'Real');
  assert.equal(ticketingHtmlToPlainText('<head><title>Hidden</title></head><body>Visible</body>').indexOf('Hidden'), -1);
  assert.equal(ticketingHtmlToPlainText('<style>.x{color:red}</style><p>Visible</p>').indexOf('color'), -1);
  assert.equal(ticketingHtmlToPlainText('<script>var x=1;</script><p>Visible</p>').indexOf('var x'), -1);
  assert.equal(ticketingHtmlToPlainText('<img src="x.png" alt="Hidden Alt" /><p>Visible</p>').indexOf('Hidden Alt'), -1);
});

// =============================================================================
// quick-261028-h1n: WebTicket.cz, the EIGHTH portal, the SECOND ICS-SOURCED
// one
// =============================================================================
//
// MIME FACTS (decoded by the planner from the real sample
// "WebTicket prodej #3064785 / kal:00795453 [emoji].eml"):
//   multipart/mixed
//     multipart/alternative
//       text/plain; charset=UTF-8, quoted-printable, 1516 bytes. NON-EMPTY,
//       but the event name/date line is rendered in ALL CAPS
//       ("PO 28. 12. 2026 19:00 - BIOGRAF LÁSKA 2: NOVÝ PŘÍBĚH"). Correct
//       Czech casing cannot be reconstructed from all-caps.
//       text/html; charset=UTF-8, quoted-printable, 3391 bytes. Proper case.
//     application/pdf; name=webticket_3064785.pdf, plain ASCII filename, ONE
//     PDF.
//     text/calendar; name=wt0.ics -- a GENUINE .ics attachment, carrying the
//     proper-case SUMMARY, the venue LOCATION and an exact UTC DTSTART.
//   From: "WebTicket.cz" <automat@webticket.cz>, X-Mailer "WebTicket Mailer".
//   DKIM/SPF pass, DMARC p=NONE sp=QUARANTINE.
//   Subject (decoded): "WebTicket prodej #3064785 / kal:00795453 [emoji]".
//
// WHY ICS-SOURCED, NOT BODY-SOURCED (D-01): the all-caps plain-text name
// cannot supply the proper-case event name, and that name shares a line with
// the date. The .ics carries BOTH the proper-case SUMMARY and the exact UTC
// DTSTART, which ticketInstantToWallClockComponents already converts
// correctly -- exactly the situation Ticketportal.cz's ICS mode was built
// for. A new body-text parser (parseWebticketOrderText, Task 2) still
// supplies the description/dedup-fallback enrichment, but never the core
// event fields.
//
// THE UID IS MINTED PER SENT EMAIL (D-05): the real .ics UID
// "6ae1ca363e827" is a PHP uniqid() whose 8-hex-digit seconds prefix
// (6ae1ca36 = 1793182262) equals the DKIM signature's own `t=1793182262`
// timestamp. A re-sent confirmation would carry a fresh UID, so dedup is
// keyed on the WebTicket ORDER NUMBER (from the ticket PDF's filename, see
// extractWebticketOrderNumberFromPdfName below) instead -- NEVER the UID,
// and NEVER the venue-scoped "kal:" number printed alongside it.
//
// FIXTURE PROVENANCE (D-11): every value below is the real, decoded value.
// The ONLY substitution is the order-status/wallet URL's 8-character access
// key, replaced by the shape-identical FICTIONAL "A1B2C3D4" (3 occurrences)
// -- push-public.bat copies test/*.test.js into the PUBLIC repo, and that
// URL opens the order page and its Google/Apple Wallet passes. The ticket
// PDF is represented ONLY by a ticketportalCzFakeAttachment name and
// content-type; neither its bytes nor its entry barcode ever enter the
// repo.

// REAL_WEBTICKET_PLAIN_BODY_LINES -- generated mechanically from the
// decoded text/plain part. Every leading tab, leading space and trailing
// space is real. The ONLY change is the access-key substitution above.
// Joining with '\n' reproduces the decoded part byte-for-byte (with that
// substitution).
const REAL_WEBTICKET_PLAIN_BODY_LINES = [
  ' ',
  '',
  '\t\t [WEBTICKET] ',
  '\t\t ZAKÁZKA #3064785',
  'kal:00795453 ',
  '',
  ' Děkujeme za Váš nákup, zakázka byla uhrazena.',
  '',
  'Upozorňujeme, že dle obchodních podmínek není možné zakoupené vstupenky vrátit ani',
  'vyměnit.',
  '',
  'Vstupenku ve formátu PDF si můžete uložit nebo vytisknout, je v příloze tohoto emailu.',
  '',
  'Aktuální stav této zakázky naleznete na serveru WebTicket, stačí kliknout na následující',
  'odkaz:',
  '',
  'Zobraz zakázku [https://www.webticket.cz/wt4/zakazka/3064785/A1B2C3D4/305024]',
  '',
  'Na stránce zakázky si také můžete přidat vstupenku do Peněženky Google / Apple.',
  '',
  'Přidat do Peněženky Google [https://www.webticket.cz/wt4/zakazka/3064785/A1B2C3D4/305024#walletg]',
  'Přidat do Peněženky Apple [https://www.webticket.cz/wt4/zakazka/3064785/A1B2C3D4/305024#walleta]',
  '',
  'ZAKÁZKA #3064785 / KAL:00795453',
  '',
  'PO 28. 12. 2026 19:00 - BIOGRAF LÁSKA 2: NOVÝ PŘÍBĚH',
  ' Divadlo Kalich, Jungmannova 9, Praha 1 | www.divadlokalich.cz | tel: 722 922 070',
  'Balkón, řada 2, sedadlo 19 (5. kategorie) ... 849 Kč',
  '_1 ks, 849 Kč_ ',
  '',
  '\t\t Vytvořeno: 28.10.2026',
  'Stav: prodáno',
  'Cena: 849 Kč',
  '',
  '_V případě nesrovnalostí neprodleně kontaktujte administrátora nebo technickou podporu serveru',
  'WebTicket._ ',
  '',
  '\t\t PROVOZOVATEL:',
  '',
  'WebTicket provozuje firma',
  'ComNet, s.r.o.',
  'U Uranie 44/3, 170 00 Praha 7',
  'Copyright © 2005–2025 ',
  '\t\t KONTAKTY:',
  '',
  'Ing. Jiří Duchek',
  'administrátor serveru',
  'e-mail: info@webticket.cz',
  'tel: +420 777 578 326 ',
  '',
  'Jiří Frišauf',
  'vývoj, technická podpora',
  'e-mail: info@webticket.cz',
  'tel: +420 776 197 915 ',
  '',
  ' ',
];
const REAL_WEBTICKET_PLAIN_BODY_TEXT = REAL_WEBTICKET_PLAIN_BODY_LINES.join('\n');

// REAL_WEBTICKET_ICS_LINES -- the real decoded wt0.ics attachment, verbatim.
const REAL_WEBTICKET_ICS_LINES = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//WebTicket//NONSGML v1.0//EN',
  'BEGIN:VEVENT',
  'UID:6ae1ca363e827',
  'DTSTAMP:20261028T101102Z',
  'DTSTART:20261228T180000Z',
  'DTEND:20261228T180000Z',
  'SUMMARY:Biograf láska 2: Nový příběh',
  'LOCATION:Divadlo Kalich, Jungmannova 9, Praha 1 | www.divadlokalich.cz | tel: 722 922 070',
  'END:VEVENT',
  'END:VCALENDAR',
];
const REAL_WEBTICKET_ICS_TEXT = REAL_WEBTICKET_ICS_LINES.join('\r\n') + '\r\n';

const REAL_WEBTICKET_FROM_HEADER = '"WebTicket.cz" <automat@webticket.cz>';
const REAL_WEBTICKET_SUBJECT = 'WebTicket prodej #3064785 / kal:00795453 \u{1F3AB}';
const WEBTICKET_TICKET_PDF_NAME = 'webticket_3064785.pdf';
const WEBTICKET_ICS_ATTACHMENT_NAME = 'wt0.ics';
const REAL_WEBTICKET_RECEIVED_DATE = new Date(Date.UTC(2026, 9, 28, 10, 11, 2));

// webticketRealShapedMessage -- real MIME attachment order: PDF first, then
// the .ics. `overrides` may replace `attachments` and/or `plainBody`.
function webticketRealShapedMessage(overrides) {
  const opts = overrides || {};
  const attachments = opts.attachments || [
    ticketportalCzFakeAttachment(WEBTICKET_TICKET_PDF_NAME, 'application/pdf'),
    ticketportalCzFakeAttachment(WEBTICKET_ICS_ATTACHMENT_NAME, 'text/calendar', REAL_WEBTICKET_ICS_TEXT),
  ];
  const plainBody = Object.prototype.hasOwnProperty.call(opts, 'plainBody') ? opts.plainBody : REAL_WEBTICKET_PLAIN_BODY_TEXT;

  return fakeMessage(REAL_WEBTICKET_FROM_HEADER, attachments, plainBody, REAL_WEBTICKET_RECEIVED_DATE, REAL_WEBTICKET_SUBJECT);
}

// EXPECTED_WEBTICKET_DESCRIPTION (quick-261028-h1n Task 2, D-08) -- the
// description buildWebticketParsedTicket's body enrichment builds from the
// real plain body: eventName, the FULL trimmed LOCATION, the seat line, and
// the "Zakázka #.../kal:..." + "Cena: ..." order lines, each paragraph
// joined by '\n\n'.
const EXPECTED_WEBTICKET_DESCRIPTION =
  'Biograf láska 2: Nový příběh\n\nDivadlo Kalich, Jungmannova 9, Praha 1 | www.divadlokalich.cz | tel: 722 922 070\n\nBalkón, řada 2, sedadlo 19 (5. kategorie) ... 849 Kč\n\nZakázka #3064785 / kal:00795453\nCena: 849 Kč';

const EXPECTED_WEBTICKET_RESOURCE = {
  summary: 'Biograf láska 2: Nový příběh',
  location: 'Divadlo Kalich, Jungmannova 9, Praha 1',
  start: { dateTime: '2026-12-28T19:00:00', timeZone: 'Europe/Prague' },
  end: { dateTime: '2026-12-28T21:00:00', timeZone: 'Europe/Prague' },
  description: EXPECTED_WEBTICKET_DESCRIPTION,
  extendedProperties: { private: { ticketIdentifier: '3064785' } },
  attachments: [
    {
      fileId: 'FILE_1',
      fileUrl: 'https://drive.example/FILE_1',
      title: 'Biograf láska 2- Nový příběh - 2026-12-28 - 3064785.pdf',
      mimeType: 'application/pdf',
    },
  ],
};

// WEBTICKET_DERIVED_HTML_RENDERING_LINES (Task 2; DERIVED) -- the first 19
// lines of ticketingHtmlToPlainText's own rendering of the real HTML part,
// captured by the planner. The real HTML part itself is not committed; this
// stands for the body source ticketingMessageBodyText would hand over if
// Gmail ever returned a blank plain body for this sender.
const WEBTICKET_DERIVED_HTML_RENDERING_LINES = [
  'zakázka #3064785',
  'kal:00795453',
  'Děkujeme za Váš nákup, zakázka byla uhrazena.',
  'Upozorňujeme, že dle obchodních podmínek není možné zakoupené vstupenky vrátit ani vyměnit.',
  'Vstupenku ve formátu PDF si můžete uložit nebo vytisknout, je v příloze tohoto emailu.',
  'Aktuální stav této zakázky naleznete na serveru WebTicket, stačí kliknout na následující odkaz:',
  'Zobraz zakázku',
  'Na stránce zakázky si také můžete přidat vstupenku do Peněženky Google / Apple.',
  'Přidat do Peněženky Google',
  'Přidat do Peněženky Apple',
  'Zakázka #3064785 / kal:00795453',
  'Po 28. 12. 2026 19:00 - Biograf láska 2: Nový příběh',
  'Divadlo Kalich, Jungmannova 9, Praha 1 | www.divadlokalich.cz | tel: 722 922 070',
  'Balkón, řada 2, sedadlo 19 (5. kategorie) ... 849 Kč',
  '1 ks, 849 Kč',
  'Vytvořeno: 28.10.2026',
  'Stav: prodáno',
  'Cena: 849 Kč',
  'V případě nesrovnalostí neprodleně kontaktujte administrátora nebo technickou podporu serveru WebTicket.',
];

// WEBTICKET_DERIVED_ICS_LATER_DTEND_TEXT / _EMPTY_SUMMARY_TEXT (Task 2;
// DERIVED from REAL_WEBTICKET_ICS_TEXT) -- the real .ics with exactly one
// field changed each.
const WEBTICKET_DERIVED_ICS_LATER_DTEND_TEXT = REAL_WEBTICKET_ICS_TEXT.replace('DTEND:20261228T180000Z', 'DTEND:20261228T203000Z');
const WEBTICKET_DERIVED_ICS_EMPTY_SUMMARY_TEXT = REAL_WEBTICKET_ICS_TEXT.replace('SUMMARY:Biograf láska 2: Nový příběh', 'SUMMARY:');

// WEBTICKET_DERIVED_TWO_SEAT_PLAIN_BODY_TEXT (Task 2; DERIVED, built by
// mapping REAL_WEBTICKET_PLAIN_BODY_LINES) -- a second seat line added
// right after the real one, and the ks-count/total-price lines updated to
// match a 2-seat purchase.
const WEBTICKET_DERIVED_TWO_SEAT_PLAIN_BODY_LINES = [];
REAL_WEBTICKET_PLAIN_BODY_LINES.forEach(function (line) {
  if (line === 'Balkón, řada 2, sedadlo 19 (5. kategorie) ... 849 Kč') {
    WEBTICKET_DERIVED_TWO_SEAT_PLAIN_BODY_LINES.push(line, 'Balkón, řada 2, sedadlo 20 (5. kategorie) ... 849 Kč');
  } else if (line === '_1 ks, 849 Kč_ ') {
    WEBTICKET_DERIVED_TWO_SEAT_PLAIN_BODY_LINES.push('_2 ks, 1 698 Kč_ ');
  } else if (line === 'Cena: 849 Kč') {
    WEBTICKET_DERIVED_TWO_SEAT_PLAIN_BODY_LINES.push('Cena: 1 698 Kč');
  } else {
    WEBTICKET_DERIVED_TWO_SEAT_PLAIN_BODY_LINES.push(line);
  }
});
const WEBTICKET_DERIVED_TWO_SEAT_PLAIN_BODY_TEXT = WEBTICKET_DERIVED_TWO_SEAT_PLAIN_BODY_LINES.join('\n');

test('quick-261028-h1n: TICKETING_PORTALS_ACTION.run on the real-shaped WebTicket.cz message gives exactly ONE insert, the exact resource (incl. description), the renamed attached PDF and the ticketIdentifier=3064785 dedup query, with the .ics UID nowhere in the resource (D-01, D-03, D-04, D-05, D-06, D-07, D-08)', () => {
  const message = webticketRealShapedMessage();
  const thread = ticketportalCzOneMessageThread(message);

  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true);

  const jobs = resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION.config.ticketingPortals);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'ics');
  assert.strictEqual(jobs[0].message, message);
  assert.equal(jobs[0].portal.identifyingEmail, 'automat@webticket.cz');

  withTicketportalCzIcsRunGlobals(function (calls) {
    const listCalls = [];
    const previousList = global.Calendar.Events.list;
    global.Calendar.Events.list = function (calendarId, params) {
      listCalls.push({ calendarId: calendarId, params: params });
      return previousList(calendarId, params);
    };

    TICKETING_PORTALS_ACTION.run(thread);

    assert.equal(calls.inserted.length, 1);
    const insertCall = calls.inserted[0];
    assert.equal(insertCall.calendarId, 'DEFAULT_CAL');
    assert.deepEqual(insertCall.resource, EXPECTED_WEBTICKET_RESOURCE);
    assert.deepEqual(insertCall.optionalArgs, { supportsAttachments: true });
    assert.equal(calls.created.length, 1);
    assert.equal(calls.created[0].name, EXPECTED_WEBTICKET_RESOURCE.attachments[0].title);
    assert.equal(calls.fetched.length, 0);

    assert.equal(listCalls.length, 1);
    assert.equal(listCalls[0].params.privateExtendedProperty, 'ticketIdentifier=3064785');

    assert.equal(JSON.stringify(insertCall.resource).indexOf('6ae1ca363e827'), -1);
  });
});

test('quick-261028-h1n: pin -- parseIcs(REAL_WEBTICKET_ICS_TEXT) returns exactly 1 event with the real quirks this whole section depends on (D-01)', () => {
  const events = parseIcs(REAL_WEBTICKET_ICS_TEXT);
  assert.equal(events.length, 1);
  assert.strictEqual(events[0].uid, '6ae1ca363e827');
  assert.strictEqual(events[0].summary, 'Biograf láska 2: Nový příběh');
  assert.strictEqual(events[0].location, 'Divadlo Kalich, Jungmannova 9, Praha 1 | www.divadlokalich.cz | tel: 722 922 070');
  assert.equal(events[0].start.getTime(), Date.UTC(2026, 11, 28, 18, 0, 0));
  assert.equal(events[0].end.getTime(), Date.UTC(2026, 11, 28, 18, 0, 0));
});

test('quick-261028-h1n: buildWebticketParsedTicket (four arguments) returns the real eventName/location/wall-clock/ticketIdentifier, has no own end, and never uses the .ics UID (D-03, D-04, D-05)', () => {
  const realEvent = parseIcs(REAL_WEBTICKET_ICS_TEXT)[0];
  const parsed = buildWebticketParsedTicket(realEvent, 'webticket_3064785.pdf', 'Europe/Prague', intlFormatDateForTests);

  assert.equal(parsed.eventName, 'Biograf láska 2: Nový příběh');
  assert.equal(parsed.location, 'Divadlo Kalich, Jungmannova 9, Praha 1');
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.month, 11);
  assert.equal(parsed.day, 28);
  assert.equal(parsed.hour, 19);
  assert.equal(parsed.minute, 0);
  assert.equal(parsed.ticketIdentifier, '3064785');
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'end'), false);
  assert.notStrictEqual(parsed.ticketIdentifier, realEvent.uid);
});

test('quick-261028-h1n: extractWebticketOrderNumberFromPdfName reads the order number case-insensitively from the real filename, and returns null for every non-matching input (D-05)', () => {
  assert.equal(extractWebticketOrderNumberFromPdfName('webticket_3064785.pdf'), '3064785');
  assert.equal(extractWebticketOrderNumberFromPdfName('WEBTICKET_3064785.PDF'), '3064785');
  assert.equal(extractWebticketOrderNumberFromPdfName('eTicket_13634244.pdf'), null);
  assert.equal(extractWebticketOrderNumberFromPdfName('webticket.pdf'), null);
  assert.equal(extractWebticketOrderNumberFromPdfName(null), null);
  assert.equal(extractWebticketOrderNumberFromPdfName(undefined), null);
  assert.equal(extractWebticketOrderNumberFromPdfName(''), null);
});

test('quick-261028-h1n: findWebticketTicketPdfAttachment finds the real ticket PDF (identity), ignores the .ics, returns null when no webticket_ PDF exists, and is registered in TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL (D-06)', () => {
  const message = webticketRealShapedMessage();
  assert.strictEqual(findWebticketTicketPdfAttachment(message), message.getAttachments()[0]);

  const termsOnlyMessage = fakeMessage(REAL_WEBTICKET_FROM_HEADER, [ticketportalCzFakeAttachment('terms.pdf', 'application/pdf')], '', undefined, '');
  assert.equal(findWebticketTicketPdfAttachment(termsOnlyMessage), null);

  assert.strictEqual(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL['automat@webticket.cz'], findWebticketTicketPdfAttachment);
});

test('quick-261028-h1n: TICKET_ICS_PARSED_TICKET_BUILDERS_BY_IDENTIFYING_EMAIL registers both ICS-sourced portals, its keys deepEqual TICKET_ICS_MODE_SENDERS, and automat@webticket.cz is absent from every other registry (D-02)', () => {
  assert.strictEqual(TICKET_ICS_PARSED_TICKET_BUILDERS_BY_IDENTIFYING_EMAIL['automat@webticket.cz'], buildWebticketParsedTicket);
  assert.strictEqual(TICKET_ICS_PARSED_TICKET_BUILDERS_BY_IDENTIFYING_EMAIL['vstupenky@ticketportal.cz'], buildTicketportalCzParsedTicket);
  assert.deepEqual(Object.keys(TICKET_ICS_PARSED_TICKET_BUILDERS_BY_IDENTIFYING_EMAIL), TICKET_ICS_MODE_SENDERS);

  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL, 'automat@webticket.cz'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL, 'automat@webticket.cz'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL, 'automat@webticket.cz'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL, 'automat@webticket.cz'), false);
});

test('quick-261028-h1n: TICKETING_PORTALS_ACTION.config.ticketingPortals[7] is the shipped WebTicket.cz entry, and resolveTicketingCalendarId on it returns the passed default (D-07)', () => {
  const portals = TICKETING_PORTALS_ACTION.config.ticketingPortals;
  assert.deepEqual(portals[7], { identifyingEmail: 'automat@webticket.cz', calendarId: null, insertPdfIntoEvent: true });
  assert.equal(resolveTicketingCalendarId(portals[7], 'GLOBAL_DEFAULT_CAL'), 'GLOBAL_DEFAULT_CAL');
});

// --- parseWebticketOrderText (Task 2, D-08) ----------------------------------

test('quick-261028-h1n: parseWebticketOrderText extracts the order number, order reference, seat line and total price line identically from the real all-caps plain body, its CRLF variant, and the HTML rendering (D-08)', () => {
  const expected = {
    orderNumber: '3064785',
    orderReference: 'kal:00795453',
    seatLines: ['Balkón, řada 2, sedadlo 19 (5. kategorie) ... 849 Kč'],
    totalPriceLine: 'Cena: 849 Kč',
  };

  assert.deepEqual(parseWebticketOrderText(REAL_WEBTICKET_PLAIN_BODY_TEXT), expected);
  assert.deepEqual(parseWebticketOrderText(REAL_WEBTICKET_PLAIN_BODY_TEXT.replace(/\n/g, '\r\n')), expected);
  assert.deepEqual(parseWebticketOrderText(WEBTICKET_DERIVED_HTML_RENDERING_LINES.join('\n')), expected);
});

test('quick-261028-h1n: parseWebticketOrderText on a two-seat derived body lists both seat lines in order and the updated total price line (D-08)', () => {
  const parsed = parseWebticketOrderText(WEBTICKET_DERIVED_TWO_SEAT_PLAIN_BODY_TEXT);
  assert.deepEqual(parsed.seatLines, [
    'Balkón, řada 2, sedadlo 19 (5. kategorie) ... 849 Kč',
    'Balkón, řada 2, sedadlo 20 (5. kategorie) ... 849 Kč',
  ]);
  assert.equal(parsed.totalPriceLine, 'Cena: 1 698 Kč');
});

test('quick-261028-h1n: parseWebticketOrderText never throws on null/undefined/empty/non-string input, and the order-number anchor requires the literal "#" (never matching a bare URL path segment) (D-08)', () => {
  const empty = { orderNumber: null, orderReference: null, seatLines: [], totalPriceLine: null };
  assert.deepEqual(parseWebticketOrderText(null), empty);
  assert.deepEqual(parseWebticketOrderText(undefined), empty);
  assert.deepEqual(parseWebticketOrderText(''), empty);
  assert.deepEqual(parseWebticketOrderText(42), empty);

  const urlOnlyText = 'Zobraz zakázku [https://www.webticket.cz/wt4/zakazka/3064785/A1B2C3D4/305024]';
  assert.equal(parseWebticketOrderText(urlOnlyText).orderNumber, null);
});

// --- buildWebticketParsedTicket, five arguments (Task 2, D-08) --------------

test('quick-261028-h1n: buildWebticketParsedTicket (five arguments) with the real .ics, PDF filename and plain body deepEquals the full expected ticket, with the identical description from the HTML-derived body too (D-03, D-04, D-05, D-08)', () => {
  const realEvent = parseIcs(REAL_WEBTICKET_ICS_TEXT)[0];

  const parsed = buildWebticketParsedTicket(realEvent, 'webticket_3064785.pdf', 'Europe/Prague', intlFormatDateForTests, REAL_WEBTICKET_PLAIN_BODY_TEXT);
  assert.deepEqual(parsed, {
    eventName: 'Biograf láska 2: Nový příběh',
    location: 'Divadlo Kalich, Jungmannova 9, Praha 1',
    year: 2026,
    month: 11,
    day: 28,
    hour: 19,
    minute: 0,
    ticketIdentifier: '3064785',
    description: EXPECTED_WEBTICKET_DESCRIPTION,
  });

  const parsedFromHtmlRendering = buildWebticketParsedTicket(
    realEvent,
    'webticket_3064785.pdf',
    'Europe/Prague',
    intlFormatDateForTests,
    WEBTICKET_DERIVED_HTML_RENDERING_LINES.join('\n')
  );
  assert.equal(parsedFromHtmlRendering.description, EXPECTED_WEBTICKET_DESCRIPTION);
});

test('quick-261028-h1n: buildWebticketParsedTicket falls back to the body order number when no PDF name is given, and still builds the two-paragraph description when the body is also empty (D-05, D-08)', () => {
  const realEvent = parseIcs(REAL_WEBTICKET_ICS_TEXT)[0];

  const withBodyFallback = buildWebticketParsedTicket(realEvent, null, 'Europe/Prague', intlFormatDateForTests, REAL_WEBTICKET_PLAIN_BODY_TEXT);
  assert.equal(withBodyFallback.ticketIdentifier, '3064785');
  assert.equal(withBodyFallback.description, EXPECTED_WEBTICKET_DESCRIPTION);

  const withNoBodyAtAll = buildWebticketParsedTicket(realEvent, null, 'Europe/Prague', intlFormatDateForTests, '');
  assert.equal(withNoBodyAtAll.ticketIdentifier, null);
  assert.equal(
    withNoBodyAtAll.description,
    'Biograf láska 2: Nový příběh\n\nDivadlo Kalich, Jungmannova 9, Praha 1 | www.divadlokalich.cz | tel: 722 922 070'
  );
});

test('quick-261028-h1n: buildWebticketParsedTicket honors a later DTEND as a real end, and throws naming WebTicket.cz on an empty .ics SUMMARY (D-03)', () => {
  const laterEndEvent = parseIcs(WEBTICKET_DERIVED_ICS_LATER_DTEND_TEXT)[0];
  const parsedWithLaterEnd = buildWebticketParsedTicket(laterEndEvent, 'webticket_3064785.pdf', 'Europe/Prague', intlFormatDateForTests, REAL_WEBTICKET_PLAIN_BODY_TEXT);
  assert.deepEqual(parsedWithLaterEnd.end, { year: 2026, month: 11, day: 28, hour: 21, minute: 30 });

  const emptySummaryEvent = parseIcs(WEBTICKET_DERIVED_ICS_EMPTY_SUMMARY_TEXT)[0];
  assert.throws(
    function () {
      buildWebticketParsedTicket(emptySummaryEvent, 'webticket_3064785.pdf', 'Europe/Prague', intlFormatDateForTests, REAL_WEBTICKET_PLAIN_BODY_TEXT);
    },
    /WebTicket\.cz/
  );
});

test('quick-261028-h1n: Ticketportal.cz REGRESSION -- buildTicketportalCzParsedTicket still ignores a fifth bodyText argument and deepEquals its existing quick-261005-orv expected object, unchanged (D-02)', () => {
  const realTicketportalEvent = parseIcs(REAL_TICKETPORTAL_CZ_ICS_TEXT)[0];
  const parsed = buildTicketportalCzParsedTicket(realTicketportalEvent, 'eTicket_13634244.pdf', 'Europe/Prague', intlFormatDateForTests, 'any body text');

  assert.deepEqual(parsed, {
    eventName: 'HELENA Forever',
    location: 'BOBYHALL, Sportovní 559/2A, Brno',
    year: 2026,
    month: 9,
    day: 19,
    hour: 19,
    minute: 0,
    end: { year: 2026, month: 9, day: 19, hour: 21, minute: 30 },
    ticketIdentifier: '13634244',
  });
});

// --- processTicketFromIcsAttachment, WebTicket.cz enrichment and hardening --
// --- (Task 2) -----------------------------------------------------------------

test('quick-261028-h1n: processTicketFromIcsAttachment with insertPdfIntoEvent false still tags ticketIdentifier and builds the description, but creates no attachment and no Drive copy (D-08)', () => {
  withTicketportalCzIcsRunGlobals(function (calls) {
    const message = webticketRealShapedMessage();
    processTicketFromIcsAttachment(message, { identifyingEmail: 'automat@webticket.cz', calendarId: 'WT_CAL', insertPdfIntoEvent: false });

    assert.equal(calls.inserted.length, 1);
    const insertCall = calls.inserted[0];
    assert.equal(insertCall.calendarId, 'WT_CAL');
    assert.equal(Object.prototype.hasOwnProperty.call(insertCall.resource, 'attachments'), false);
    assert.equal(calls.created.length, 0);
    assert.equal(insertCall.resource.extendedProperties.private.ticketIdentifier, '3064785');
    assert.equal(insertCall.resource.description, EXPECTED_WEBTICKET_DESCRIPTION);
  });
});

test('quick-261028-h1n: a WebTicket.cz message with NO ticket PDF still gets exactly one event, deduped by the body order-number fallback (D-05, D-08)', () => {
  withTicketportalCzIcsRunGlobals(function (calls) {
    const noPdfMessage = webticketRealShapedMessage({
      attachments: [ticketportalCzFakeAttachment(WEBTICKET_ICS_ATTACHMENT_NAME, 'text/calendar', REAL_WEBTICKET_ICS_TEXT)],
    });
    const thread = ticketportalCzOneMessageThread(noPdfMessage);

    TICKETING_PORTALS_ACTION.run(thread);

    assert.equal(calls.inserted.length, 1);
    const insertCall = calls.inserted[0];
    assert.equal(insertCall.resource.extendedProperties.private.ticketIdentifier, '3064785');
    assert.equal(Object.prototype.hasOwnProperty.call(insertCall.resource, 'attachments'), false);
    assert.equal(calls.created.length, 0);
  });
});

test('quick-261028-h1n: a two-seat WebTicket.cz purchase still yields exactly ONE event, whose description lists both seat lines (D-08, one-event-per-purchase)', () => {
  withTicketportalCzIcsRunGlobals(function (calls) {
    const twoSeatMessage = webticketRealShapedMessage({ plainBody: WEBTICKET_DERIVED_TWO_SEAT_PLAIN_BODY_TEXT });
    const thread = ticketportalCzOneMessageThread(twoSeatMessage);

    TICKETING_PORTALS_ACTION.run(thread);

    assert.equal(calls.inserted.length, 1);
    const description = calls.inserted[0].resource.description;
    assert.match(description, /Balkón, řada 2, sedadlo 19 \(5\. kategorie\) \.\.\. 849 Kč/);
    assert.match(description, /Balkón, řada 2, sedadlo 20 \(5\. kategorie\) \.\.\. 849 Kč/);
  });
});

test('quick-261028-h1n: processTicketFromIcsAttachment -- when the spy list returns an existing tagged event, there are 0 inserts and 0 Drive copies for WebTicket.cz too (D-07)', () => {
  withTicketportalCzIcsRunGlobals(function (calls) {
    global.Calendar.Events.list = function () {
      return { items: [{ id: 'existing-event' }] };
    };

    const message = webticketRealShapedMessage();
    processTicketFromIcsAttachment(message, { identifyingEmail: 'automat@webticket.cz', calendarId: null, insertPdfIntoEvent: true });

    assert.equal(calls.inserted.length, 0);
    assert.equal(calls.created.length, 0);
  });
});

test('quick-261028-h1n: a WebTicket.cz message carrying only the ticket PDF and the real body (no .ics) yields zero jobs, and appliesTo is false (D-09)', () => {
  const noIcsMessage = webticketRealShapedMessage({ attachments: [ticketportalCzFakeAttachment(WEBTICKET_TICKET_PDF_NAME, 'application/pdf')] });

  const jobs = resolveTicketProcessingJobs([noIcsMessage], TICKETING_PORTALS_ACTION.config.ticketingPortals);
  assert.equal(jobs.length, 0);

  const thread = ticketportalCzOneMessageThread(noIcsMessage);
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), false);
});

// =============================================================================
// quick-261029-pmx: GoOut, the NINTH portal, BODY-SOURCED from schema.org
// EventReservation microdata in an HTML-only confirmation
// =============================================================================
//
// MIME FACTS (from the real sample .eml, decoded by the planner):
//   - multipart/mixed: ONE text/html part (37490 decoded chars, quoted-
//     printable) and NO text/plain part at all (the Fever situation --
//     unlike smsticket.cz's own empty-but-PRESENT text/plain part).
//   - Five image/png parts named "ticket_<13 digits>.png", each with
//     Content-Disposition: attachment (NOT inline) and a Content-ID
//     referenced by cid: in the HTML as the per-ticket QR code --
//     GmailMessage.getAttachments() returns them, since the disposition
//     is "attachment".
//   - One application/pdf: the real ticket PDF, filename
//     "Vanocni koncert (19.12.2026 17:00 lbynb).pdf" -- a plain ASCII
//     filename (diacritic-stripped event name, parenthesized date/time
//     and a random lowercase token), carrying NO order number at all.
//   - One application/pdf named "receipt.pdf" -- a purchase receipt, NOT
//     a ticket.
//
// WHY THE RAW HTML (D-01): the event data lives entirely in schema.org
// EventReservation microdata ATTRIBUTES (itemprop/content/href). Gmail's
// own getPlainBody() of this HTML-only message, AND this file's own
// ticketingHtmlToPlainText, both discard every tag attribute -- neither
// preserves the microdata. So this portal's body input is
// message.getBody() itself, via TICKET_BODY_RAW_HTML_SENDERS /
// ticketingBodyInputForSender, never a plain-text rendering.
//
// THE THREE-`name`-ITEMPROP TRAP (D-02): each of the five
// EventReservation blocks carries THREE itemprop="name" properties --
// the buyer (Person, FIRST), the event (Event), and the venue (Place) --
// in that DOM order. A flat /itemprop="name" content="([^"]*)"/ regex
// therefore returns the BUYER'S OWN NAME as the event name. Extraction
// must be scope-aware (ticketingReadMicrodataItems); the test below pins
// that the naive regex really would grab the wrong value.
//
// FIXTURE PROVENANCE (D-13): this is a real-structure EXCERPT of the
// decoded HTML body, generated mechanically by the planner from the real
// sample. Source lines 1-42, 81-281 and 362-511 are kept; the dropped
// regions are complete, balanced rows (the logo/nav/hero rows and the
// promo/social-icon rows). Substitutions, applied uniformly:
//   - the five real QR ticket numbers (each one IS the QR payload printed
//     on its own ticket -- a LIVE entry credential for a general-
//     admission event) become 1111111111111 through 5555555555555, in
//     every one of their 4 places each;
//   - the .pkpass order hash (a BEARER link's path segment) becomes 32
//     zeros, and the five per-ticket suffixes become aaaaaaa through
//     eeeeeee;
//   - the buyer's real name becomes the fictional "Jan Novák" (5 places)
//     -- a DELIBERATE DEVIATION from the brief's suggestion to keep the
//     real name, following this suite's own Ticketmaster CZ redaction
//     precedent (buyer name/phone redacted, see that section's own
//     "fixture integrity" note) and the 2026-08-03 history squash
//     recorded in COMMIT-MESSAGES.md for exactly this class of PII; the
//     fictional name still differs from the event/venue names, so the
//     D-02 name-trap test below stays meaningful.
// Every U+00A0 no-break space is written as the literal 6-character
// escape \u00A0 (8 places), which this template literal turns back into
// a real U+00A0 at evaluation time -- never a raw no-break space typed
// directly. No PNG or PDF bytes are committed anywhere in this repo.

// quick-261029-pmx: the NINTH portal, GoOut
const GOOUT_FIXTURE_HTML = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd">

<html xmlns="http://www.w3.org/1999/xhtml">
<head>
    <meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
    <meta name="viewport" content="width=device-width, initial-scale=1"/>
    <title>Tvé vstupenky: Vánoční koncert (Objednávka č. 45153208)</title>
    <style type="text/css">
        @font-face {
            font-family: 'Dela Gothic One';
            src: url('https://static.goout.net/fonts/DelaGothicOneRegular.ttf') format('truetype');
            font-weight: 400;
        }
        body {
            background-color: #EAE8EE;
        }
        * {
            font-family: 'Public Sans', Arial, sans-serif;
            color: #11002D;
            -webkit-text-size-adjust:100%;
            -ms-text-size-adjust:100%;
        }
    </style>
</head>



<body style="background-color: #EAE8EE;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #EAE8EE;">
<tr>
<td align="center">
    <div style="display: none;">
        <img src="https://goout.net/services/saleform/email/v1/seen?item=ticket&amp;id=45153208" width="1" height="1" alt=""/>
    </div>
    <table cellpadding="0" cellspacing="0" border="0">
        <tr>
            <td style="display:none !important; visibility:hidden; opacity:0; color:transparent; height:0; width:0; mso-hide:all; line-height:0px; font-size:0px">
                GoOut | Tvé vstupenky: Vánoční koncert (Objednávka č. 45153208) |
            </td>
        </tr>
    </table>
    <table style="margin:0 auto; padding:0; max-width: 600px; width: 600px; line-height: 100% !important; border: none;" cellpadding="0" cellspacing="0" border="0">
        <tr>
            <td style="background-color: #ffffff;">
                <div style="text-align:center;">

    <table cellpadding="0" cellspacing="0" style="margin: 0 auto 0 auto; width: 100%;">

                <tr>
                    <td style="padding: 32px 24px; text-align: center;">
                        <div style="font-family: 'Dela Gothic One', Arial, sans-serif; font-size: 19px; color: #11002D; line-height: 26px; margin-bottom: 8px; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;">
                            Vánoční koncert
                        </div>
                            <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; color: #413357; line-height: 26px;">
                                Sobota\u00A019.\u00A012.\u00A017:00–18:05<br/>
                                Červený kostel                            </div>
                    </td>
                </tr>

                <tr>
                    <td style="padding: 0 24px;">
                        <table cellpadding="0" cellspacing="0" style="margin: 0 auto 0 auto; width: 552px; background-color: #f8f7f9; border-radius: 24px;">
                            <tr>
                                <td style="width: 552px;">
                                    <table cellpadding="0" cellspacing="0" style="margin: 0 auto 0 auto; width: 552px;">

                                        <tr data-id="394100965" data-index="1" data-sorted="5" data-total="5">
                                            <td style="padding: 40px 24px; text-align: center;">
                                                <span style="line-height: 40px; border-radius: 50%; font-size: 15px; margin: 0 auto;
                                                             background-color: #11002D; width: 40px; height: 40px; display: block;
                                                             color: #fff; font-family: 'Public Sans', Arial, sans-serif; font-weight: 600;">1</span>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; font-weight: 400; line-height: 26px; color: #413357; margin: 15px 0 0 0;">
                                                            1111111111111
                                                </div>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; font-weight: 400; line-height: 26px; color: #413357;">
                                                    
                                                </div>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; color: #413357; line-height: 26px;">
                                                            Sekce C2
                                                        
                                                            <br>
490\u00A0Kč                                                </div>
                                                    <img src="cid:1111111111111"
                                                         style="display: block; margin: 20px auto; max-width: 290px; width: auto; background-color: #fff;"/>
                                                        <a href="https://goout.net/services/ticketmaker/passbook/00000000000000000000000000000000/aaaaaaa.pkpass"
                                                            style="display: block; font-family: 'Dela Gothic One', Arial, sans-serif;
                                                                    color: #11002D; font-size: 14px; margin: 15px auto; text-decoration: underline;
                                                                    text-align: center; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;">Přidat vstupenku do Apple Wallet</a>
                                                <br style="display: none;" data-id="1">
                                            </td>
                                        </tr>

                                        <tr data-id="394100966" data-index="2" data-sorted="5" data-total="5">
                                            <td style="padding: 40px 24px; text-align: center;">
                                                <span style="line-height: 40px; border-radius: 50%; font-size: 15px; margin: 0 auto;
                                                             background-color: #11002D; width: 40px; height: 40px; display: block;
                                                             color: #fff; font-family: 'Public Sans', Arial, sans-serif; font-weight: 600;">2</span>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; font-weight: 400; line-height: 26px; color: #413357; margin: 15px 0 0 0;">
                                                            2222222222222
                                                </div>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; font-weight: 400; line-height: 26px; color: #413357;">
                                                    
                                                </div>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; color: #413357; line-height: 26px;">
                                                            Sekce C2
                                                        
                                                            <br>
490\u00A0Kč                                                </div>
                                                    <img src="cid:2222222222222"
                                                         style="display: block; margin: 20px auto; max-width: 290px; width: auto; background-color: #fff;"/>
                                                        <a href="https://goout.net/services/ticketmaker/passbook/00000000000000000000000000000000/bbbbbbb.pkpass"
                                                            style="display: block; font-family: 'Dela Gothic One', Arial, sans-serif;
                                                                    color: #11002D; font-size: 14px; margin: 15px auto; text-decoration: underline;
                                                                    text-align: center; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;">Přidat vstupenku do Apple Wallet</a>
                                                <br style="display: none;" data-id="2">
                                            </td>
                                        </tr>

                                        <tr data-id="394100967" data-index="3" data-sorted="5" data-total="5">
                                            <td style="padding: 40px 24px; text-align: center;">
                                                <span style="line-height: 40px; border-radius: 50%; font-size: 15px; margin: 0 auto;
                                                             background-color: #11002D; width: 40px; height: 40px; display: block;
                                                             color: #fff; font-family: 'Public Sans', Arial, sans-serif; font-weight: 600;">3</span>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; font-weight: 400; line-height: 26px; color: #413357; margin: 15px 0 0 0;">
                                                            3333333333333
                                                </div>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; font-weight: 400; line-height: 26px; color: #413357;">
                                                    
                                                </div>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; color: #413357; line-height: 26px;">
                                                            Sekce C2
                                                        
                                                            <br>
490\u00A0Kč                                                </div>
                                                    <img src="cid:3333333333333"
                                                         style="display: block; margin: 20px auto; max-width: 290px; width: auto; background-color: #fff;"/>
                                                        <a href="https://goout.net/services/ticketmaker/passbook/00000000000000000000000000000000/ccccccc.pkpass"
                                                            style="display: block; font-family: 'Dela Gothic One', Arial, sans-serif;
                                                                    color: #11002D; font-size: 14px; margin: 15px auto; text-decoration: underline;
                                                                    text-align: center; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;">Přidat vstupenku do Apple Wallet</a>
                                                <br style="display: none;" data-id="3">
                                            </td>
                                        </tr>

                                        <tr data-id="394100968" data-index="4" data-sorted="5" data-total="5">
                                            <td style="padding: 40px 24px; text-align: center;">
                                                <span style="line-height: 40px; border-radius: 50%; font-size: 15px; margin: 0 auto;
                                                             background-color: #11002D; width: 40px; height: 40px; display: block;
                                                             color: #fff; font-family: 'Public Sans', Arial, sans-serif; font-weight: 600;">4</span>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; font-weight: 400; line-height: 26px; color: #413357; margin: 15px 0 0 0;">
                                                            4444444444444
                                                </div>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; font-weight: 400; line-height: 26px; color: #413357;">
                                                    
                                                </div>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; color: #413357; line-height: 26px;">
                                                            Sekce C2
                                                        
                                                            <br>
490\u00A0Kč                                                </div>
                                                    <img src="cid:4444444444444"
                                                         style="display: block; margin: 20px auto; max-width: 290px; width: auto; background-color: #fff;"/>
                                                        <a href="https://goout.net/services/ticketmaker/passbook/00000000000000000000000000000000/ddddddd.pkpass"
                                                            style="display: block; font-family: 'Dela Gothic One', Arial, sans-serif;
                                                                    color: #11002D; font-size: 14px; margin: 15px auto; text-decoration: underline;
                                                                    text-align: center; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;">Přidat vstupenku do Apple Wallet</a>
                                                <br style="display: none;" data-id="4">
                                            </td>
                                        </tr>

                                        <tr data-id="394100969" data-index="5" data-sorted="5" data-total="5">
                                            <td style="padding: 40px 24px; text-align: center;">
                                                <span style="line-height: 40px; border-radius: 50%; font-size: 15px; margin: 0 auto;
                                                             background-color: #11002D; width: 40px; height: 40px; display: block;
                                                             color: #fff; font-family: 'Public Sans', Arial, sans-serif; font-weight: 600;">5</span>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; font-weight: 400; line-height: 26px; color: #413357; margin: 15px 0 0 0;">
                                                            5555555555555
                                                </div>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; font-weight: 400; line-height: 26px; color: #413357;">
                                                    
                                                </div>
                                                <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; color: #413357; line-height: 26px;">
                                                            Sekce C2
                                                        
                                                            <br>
490\u00A0Kč                                                </div>
                                                    <img src="cid:5555555555555"
                                                         style="display: block; margin: 20px auto; max-width: 290px; width: auto; background-color: #fff;"/>
                                                        <a href="https://goout.net/services/ticketmaker/passbook/00000000000000000000000000000000/eeeeeee.pkpass"
                                                            style="display: block; font-family: 'Dela Gothic One', Arial, sans-serif;
                                                                    color: #11002D; font-size: 14px; margin: 15px auto; text-decoration: underline;
                                                                    text-align: center; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;">Přidat vstupenku do Apple Wallet</a>
                                                <br style="display: none;" data-id="5">
                                            </td>
                                        </tr>

                                    </table>
                                </td>
                            </tr>
                        </table>
                    </td>
                </tr>
    </table>

    <div style="text-align: center; padding: 32px 24px 48px;">
                <a href='https://goout.net/settings/tickets' style="-webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;
        white-space: nowrap; display: block; background: #06D373; color: #ffffff;
        margin: 0 auto; text-decoration: none; height: 48px; width: 100%; max-width: 552px;
        line-height: 48px; font-family: 'Public Sans', Arial, sans-serif; font-size: 16px;
        font-weight: 800; text-align: center; border-radius: 49px;">
                        Zobrazit mé vstupenky a rezervace
                </a>


    </div>
</div>

            </td>
        </tr>
            <tr>
                <td style="background-color: #ffffff;">
                            <table cellpadding="0" cellspacing="0" border="0" style="width:100%; padding: 24px;">
            <tr>
                <td style="width: 50%; vertical-align: middle; padding: 8px 12px 8px 0;">
                    <div style="font-family: 'Dela Gothic One', Arial, sans-serif; font-size: 19px; color: #11002D; line-height: 26px; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale;">
                        Červený kostel
                    </div>
                        <div style="font-family: 'Public Sans', Arial, sans-serif; font-size: 16px; color: #06D373; line-height: 26px; padding-top: 8px;">
                            Komenského náměstí 2,<br/>Brno
                        </div>
                </td>
                <td style="width: 50%; line-height: 0; padding: 8px 0 8px 12px;">
                    <a style="line-height: 0; display: block;"
                            href="https://www.google.com/maps/search/?api=1&amp;query=49.1978,16.6033">
                        <img src="https://gcf.goout.net/php-maps-proxy?size=400x500&amp;center=49.1978,16.6033&amp;zoom=13"
                             style="width:100%;display:block;border-radius: 24px;" alt="Map" title="Map"/>
                    </a>
                </td>
            </tr>
        </table>

                </td>
            </tr>
    </table>
        <table style="margin:0 auto; padding:0; max-width: 600px; width: 600px;" cellpadding="0" cellspacing="0" border="0">
            <tr>
                <td style="padding: 16px 20px; text-align: center;">
                        <div style="text-align: center; color: #6B6B6B; margin-bottom: 20px; font-family: 'Public Sans', Arial, sans-serif; font-size: 14px; line-height: 1.5;">
        Tento e-mail je potvrzením objednávky č. 45153208.
        Zakoupením vstupenky zákazník souhlasí s <a href="https://terms.goout.net/?utm_source=transactional&utm_medium=email&utm_campaign=terms" style="color: #999; text-decoration: underline;">Podmínkami nákupu vstupenek</a>,
<a href="https://terms.goout.net/article/455-zasady-pouzivani-cookies?utm_source=transactional&utm_medium=email&utm_campaign=terms" style="color: #999; text-decoration: underline;">Zásadami používání cookies</a><span style="color: #999;"> a </span>
<a href="https://terms.goout.net/article/454-zasady-soukromi?utm_source=transactional&utm_medium=email&utm_campaign=terms" style="color: #999; text-decoration: underline;">Zásadami soukromí</a>.
    </div>

            <div itemscope itemtype="http://schema.org/EventReservation">
                <meta itemprop="reservationNumber" content="45153208"/>
                <link itemprop="reservationStatus" href="http://schema.org/Confirmed"/>
                <div itemprop="underName" itemscope itemtype="http://schema.org/Person">
                    <meta itemprop="name" content="Jan Novák"/>
                </div>
                <div itemprop="reservationFor" itemscope itemtype="http://schema.org/Event">
                    <meta itemprop="name" content="Vánoční koncert"/>
                        <meta itemprop="startDate" content="2026-12-19T17:00:00+01:00"/>
                    <div itemprop="location" itemscope itemtype="http://schema.org/Place">
                        <meta itemprop="name" content="Červený kostel"/>
                        <div itemprop="address" itemscope itemtype="http://schema.org/PostalAddress">
                            <meta itemprop="streetAddress" content="Komenského náměstí 2"/>
                            <meta itemprop="addressLocality" content="Brno"/>
                            <meta itemprop="addressRegion" content="CZE">
                            <meta itemprop="postalCode" content="CZE">
                            <meta itemprop="addressCountry" content="CZE">
                        </div>
                    </div>
                </div>
                    <meta itemprop="venueSeat" content=""/>
                    <meta itemprop="venueRow" content=""/>
                    <meta itemprop="venueSection" content=""/>
                <meta itemprop="ticketToken" content="qrCode:1111111111111"/>
                <meta itemprop="ticketNumber" content="1111111111111"/>
            </div>
            <div itemscope itemtype="http://schema.org/EventReservation">
                <meta itemprop="reservationNumber" content="45153208"/>
                <link itemprop="reservationStatus" href="http://schema.org/Confirmed"/>
                <div itemprop="underName" itemscope itemtype="http://schema.org/Person">
                    <meta itemprop="name" content="Jan Novák"/>
                </div>
                <div itemprop="reservationFor" itemscope itemtype="http://schema.org/Event">
                    <meta itemprop="name" content="Vánoční koncert"/>
                        <meta itemprop="startDate" content="2026-12-19T17:00:00+01:00"/>
                    <div itemprop="location" itemscope itemtype="http://schema.org/Place">
                        <meta itemprop="name" content="Červený kostel"/>
                        <div itemprop="address" itemscope itemtype="http://schema.org/PostalAddress">
                            <meta itemprop="streetAddress" content="Komenského náměstí 2"/>
                            <meta itemprop="addressLocality" content="Brno"/>
                            <meta itemprop="addressRegion" content="CZE">
                            <meta itemprop="postalCode" content="CZE">
                            <meta itemprop="addressCountry" content="CZE">
                        </div>
                    </div>
                </div>
                    <meta itemprop="venueSeat" content=""/>
                    <meta itemprop="venueRow" content=""/>
                    <meta itemprop="venueSection" content=""/>
                <meta itemprop="ticketToken" content="qrCode:2222222222222"/>
                <meta itemprop="ticketNumber" content="2222222222222"/>
            </div>
            <div itemscope itemtype="http://schema.org/EventReservation">
                <meta itemprop="reservationNumber" content="45153208"/>
                <link itemprop="reservationStatus" href="http://schema.org/Confirmed"/>
                <div itemprop="underName" itemscope itemtype="http://schema.org/Person">
                    <meta itemprop="name" content="Jan Novák"/>
                </div>
                <div itemprop="reservationFor" itemscope itemtype="http://schema.org/Event">
                    <meta itemprop="name" content="Vánoční koncert"/>
                        <meta itemprop="startDate" content="2026-12-19T17:00:00+01:00"/>
                    <div itemprop="location" itemscope itemtype="http://schema.org/Place">
                        <meta itemprop="name" content="Červený kostel"/>
                        <div itemprop="address" itemscope itemtype="http://schema.org/PostalAddress">
                            <meta itemprop="streetAddress" content="Komenského náměstí 2"/>
                            <meta itemprop="addressLocality" content="Brno"/>
                            <meta itemprop="addressRegion" content="CZE">
                            <meta itemprop="postalCode" content="CZE">
                            <meta itemprop="addressCountry" content="CZE">
                        </div>
                    </div>
                </div>
                    <meta itemprop="venueSeat" content=""/>
                    <meta itemprop="venueRow" content=""/>
                    <meta itemprop="venueSection" content=""/>
                <meta itemprop="ticketToken" content="qrCode:3333333333333"/>
                <meta itemprop="ticketNumber" content="3333333333333"/>
            </div>
            <div itemscope itemtype="http://schema.org/EventReservation">
                <meta itemprop="reservationNumber" content="45153208"/>
                <link itemprop="reservationStatus" href="http://schema.org/Confirmed"/>
                <div itemprop="underName" itemscope itemtype="http://schema.org/Person">
                    <meta itemprop="name" content="Jan Novák"/>
                </div>
                <div itemprop="reservationFor" itemscope itemtype="http://schema.org/Event">
                    <meta itemprop="name" content="Vánoční koncert"/>
                        <meta itemprop="startDate" content="2026-12-19T17:00:00+01:00"/>
                    <div itemprop="location" itemscope itemtype="http://schema.org/Place">
                        <meta itemprop="name" content="Červený kostel"/>
                        <div itemprop="address" itemscope itemtype="http://schema.org/PostalAddress">
                            <meta itemprop="streetAddress" content="Komenského náměstí 2"/>
                            <meta itemprop="addressLocality" content="Brno"/>
                            <meta itemprop="addressRegion" content="CZE">
                            <meta itemprop="postalCode" content="CZE">
                            <meta itemprop="addressCountry" content="CZE">
                        </div>
                    </div>
                </div>
                    <meta itemprop="venueSeat" content=""/>
                    <meta itemprop="venueRow" content=""/>
                    <meta itemprop="venueSection" content=""/>
                <meta itemprop="ticketToken" content="qrCode:4444444444444"/>
                <meta itemprop="ticketNumber" content="4444444444444"/>
            </div>
            <div itemscope itemtype="http://schema.org/EventReservation">
                <meta itemprop="reservationNumber" content="45153208"/>
                <link itemprop="reservationStatus" href="http://schema.org/Confirmed"/>
                <div itemprop="underName" itemscope itemtype="http://schema.org/Person">
                    <meta itemprop="name" content="Jan Novák"/>
                </div>
                <div itemprop="reservationFor" itemscope itemtype="http://schema.org/Event">
                    <meta itemprop="name" content="Vánoční koncert"/>
                        <meta itemprop="startDate" content="2026-12-19T17:00:00+01:00"/>
                    <div itemprop="location" itemscope itemtype="http://schema.org/Place">
                        <meta itemprop="name" content="Červený kostel"/>
                        <div itemprop="address" itemscope itemtype="http://schema.org/PostalAddress">
                            <meta itemprop="streetAddress" content="Komenského náměstí 2"/>
                            <meta itemprop="addressLocality" content="Brno"/>
                            <meta itemprop="addressRegion" content="CZE">
                            <meta itemprop="postalCode" content="CZE">
                            <meta itemprop="addressCountry" content="CZE">
                        </div>
                    </div>
                </div>
                    <meta itemprop="venueSeat" content=""/>
                    <meta itemprop="venueRow" content=""/>
                    <meta itemprop="venueSection" content=""/>
                <meta itemprop="ticketToken" content="qrCode:5555555555555"/>
                <meta itemprop="ticketNumber" content="5555555555555"/>
            </div>

                </td>
            </tr>
        </table>
</td>
</tr>
</table>
</body>
</html>`;

const GOOUT_FIXTURE_SHA256 = '6f01e8f56277bac3ecbc09055fa0d561d2c71ad6498be3a1ad3da69854f189d7';

// GOOUT_EXPECTED_HELPER_LINES -- ticketingHtmlToPlainText(GOOUT_FIXTURE_HTML).split('\n'),
// prototype-verified by the planner. Entry 2 (the visible date/time line)
// carries the U+2013 en dash (\u2013), which ticketingHtmlToPlainText never
// touches (it is not one of the nbsp/lt/gt/quot/apos/amp entities, nor a
// numeric character reference in this fixture).
const GOOUT_EXPECTED_HELPER_LINES = [
  'GoOut | Tvé vstupenky: Vánoční koncert (Objednávka č. 45153208) |',
  'Vánoční koncert',
  'Sobota 19. 12. 17:00\u201318:05',
  'Červený kostel',
  '1',
  '1111111111111',
  'Sekce C2',
  '490 Kč',
  'Přidat vstupenku do Apple Wallet',
  '2',
  '2222222222222',
  'Sekce C2',
  '490 Kč',
  'Přidat vstupenku do Apple Wallet',
  '3',
  '3333333333333',
  'Sekce C2',
  '490 Kč',
  'Přidat vstupenku do Apple Wallet',
  '4',
  '4444444444444',
  'Sekce C2',
  '490 Kč',
  'Přidat vstupenku do Apple Wallet',
  '5',
  '5555555555555',
  'Sekce C2',
  '490 Kč',
  'Přidat vstupenku do Apple Wallet',
  'Zobrazit mé vstupenky a rezervace',
  'Červený kostel',
  'Komenského náměstí 2,',
  'Brno',
  'Tento e-mail je potvrzením objednávky č. 45153208.',
  'Zakoupením vstupenky zákazník souhlasí s Podmínkami nákupu vstupenek,',
  'Zásadami používání cookies a',
  'Zásadami soukromí.',
];

const GOOUT_FIXTURE_FROM = 'GoOut <info@mg.goout.net>';
const GOOUT_FIXTURE_SUBJECT = 'Tvé vstupenky: Vánoční koncert (Objednávka č. 45153208)';
const GOOUT_FIXTURE_RECEIVED_DATE = new Date(Date.UTC(2026, 9, 29, 17, 12, 2));
const GOOUT_FIXTURE_TICKET_NUMBERS = ['1111111111111', '2222222222222', '3333333333333', '4444444444444', '5555555555555'];
const GOOUT_FIXTURE_TICKET_PDF_NAME = 'Vanocni koncert (19.12.2026 17:00 lbynb).pdf';
const GOOUT_FIXTURE_RECEIPT_PDF_NAME = 'receipt.pdf';

/**
 * gooutRealAttachments -- a fresh array, in the real MIME order: the five
 * ticket_<number>.png QR codes, the real ticket PDF (copyBlob returns a
 * fake application/pdf blob), then receipt.pdf, whose copyBlob THROWS if
 * ever reached (D-11: receipt.pdf must never be copied).
 */
function gooutRealAttachments() {
  const pngs = GOOUT_FIXTURE_TICKET_NUMBERS.map(function (n) {
    return fakeAttachment('ticket_' + n + '.png', 'image/png');
  });
  const ticketPdf = Object.assign(fakeAttachment(GOOUT_FIXTURE_TICKET_PDF_NAME, 'application/pdf'), {
    copyBlob: function () {
      return entradioFakeBlob('application/pdf');
    },
  });
  const receiptPdf = Object.assign(fakeAttachment(GOOUT_FIXTURE_RECEIPT_PDF_NAME, 'application/pdf'), {
    copyBlob: function () {
      throw new Error('receipt.pdf must never be copied (D-11)');
    },
  });
  return pngs.concat([ticketPdf, receiptPdf]);
}

/**
 * gooutRealShapedMessage -- the real-shaped GoOut confirmation, modeled on
 * smsticketRealShapedMessage. getPlainBody() THROWS unless
 * overrides.plainBody is explicitly supplied -- passing a test proves
 * processTicketFromMessageBody never calls it for this raw-HTML sender
 * (D-01).
 */
function gooutRealShapedMessage(overrides) {
  const opts = overrides || {};

  return {
    getFrom: function () {
      return GOOUT_FIXTURE_FROM;
    },
    getBody: function () {
      return Object.prototype.hasOwnProperty.call(opts, 'htmlBody') ? opts.htmlBody : GOOUT_FIXTURE_HTML;
    },
    getPlainBody: function () {
      if (Object.prototype.hasOwnProperty.call(opts, 'plainBody')) {
        return opts.plainBody;
      }
      throw new Error('getPlainBody must not be called for a raw-HTML sender (D-01)');
    },
    getSubject: function () {
      return Object.prototype.hasOwnProperty.call(opts, 'subject') ? opts.subject : GOOUT_FIXTURE_SUBJECT;
    },
    getDate: function () {
      return GOOUT_FIXTURE_RECEIVED_DATE;
    },
    getAttachments: function () {
      return Object.prototype.hasOwnProperty.call(opts, 'attachments') ? opts.attachments : gooutRealAttachments();
    },
  };
}

const EXPECTED_GOOUT_FIRST_RESERVATION_ITEM = {
  '@type': 'EventReservation',
  reservationNumber: '45153208',
  reservationStatus: 'http://schema.org/Confirmed',
  underName: { '@type': 'Person', name: 'Jan Novák' },
  reservationFor: {
    '@type': 'Event',
    name: 'Vánoční koncert',
    startDate: '2026-12-19T17:00:00+01:00',
    location: {
      '@type': 'Place',
      name: 'Červený kostel',
      address: {
        '@type': 'PostalAddress',
        streetAddress: 'Komenského náměstí 2',
        addressLocality: 'Brno',
        addressRegion: 'CZE',
        postalCode: 'CZE',
        addressCountry: 'CZE',
      },
    },
  },
  venueSeat: '',
  venueRow: '',
  venueSection: '',
  ticketToken: 'qrCode:1111111111111',
  ticketNumber: '1111111111111',
};

// EXPECTED_GOOUT_DESCRIPTION (D-08, D-09, Task 2) -- five paragraphs joined
// by '\n\n': eventName, location, the visible date/time LINE (not just the
// matched substring), the five ticket lines (each 'Sekce C2 | 490 Kč |
// <number>') joined by '\n', and the order-number paragraph.
const EXPECTED_GOOUT_DESCRIPTION = [
  'Vánoční koncert',
  'Červený kostel, Komenského náměstí 2, Brno',
  'Sobota 19. 12. 17:00–18:05',
  ['Sekce C2 | 490 Kč | 1111111111111', 'Sekce C2 | 490 Kč | 2222222222222', 'Sekce C2 | 490 Kč | 3333333333333', 'Sekce C2 | 490 Kč | 4444444444444', 'Sekce C2 | 490 Kč | 5555555555555'].join(
    '\n'
  ),
  'Objednávka č. 45153208',
].join('\n\n');

// EXPECTED_GOOUT_PARSED_TICKET (Task 2) -- the Task 1 fields plus the
// cross-validated end (D-08) and the full description (D-09), asserted in
// ONE deepEqual.
const EXPECTED_GOOUT_PARSED_TICKET = {
  eventName: 'Vánoční koncert',
  location: 'Červený kostel, Komenského náměstí 2, Brno',
  year: 2026,
  month: 11,
  day: 19,
  hour: 17,
  minute: 0,
  ticketIdentifier: '45153208',
  utcOffset: '+01:00',
  end: { year: 2026, month: 11, day: 19, hour: 18, minute: 5 },
  description: EXPECTED_GOOUT_DESCRIPTION,
};

// EXPECTED_GOOUT_RESOURCE (Task 2) -- EXPECTED_GOOUT_TASK1_RESOURCE with the
// real cross-validated end (18:05, not the 120-minute default) and the
// full description added.
const EXPECTED_GOOUT_RESOURCE = {
  summary: 'Vánoční koncert',
  location: 'Červený kostel, Komenského náměstí 2, Brno',
  start: { dateTime: '2026-12-19T17:00:00+01:00', timeZone: 'Europe/Prague' },
  end: { dateTime: '2026-12-19T18:05:00+01:00', timeZone: 'Europe/Prague' },
  description: EXPECTED_GOOUT_DESCRIPTION,
  extendedProperties: { private: { ticketIdentifier: '45153208' } },
};

// --- DERIVED variants (Task 2, D-08/D-09/D-04/D-06/D-07) --------------------
// Each is built from GOOUT_FIXTURE_HTML by a single split/join, per the
// plan's <sample_data> table. "DERIVED from GOOUT_FIXTURE_HTML" labels each.

// DERIVED from GOOUT_FIXTURE_HTML: split '17:00–18:05', join '17:00–01:30' (rollover past midnight)
const GOOUT_DERIVED_ROLLOVER_HTML = GOOUT_FIXTURE_HTML.split('17:00–18:05').join('17:00–01:30');

// DERIVED from GOOUT_FIXTURE_HTML: split '17:00–18:05', join '17:00–17:00' (zero-length span)
const GOOUT_DERIVED_ZERO_LENGTH_HTML = GOOUT_FIXTURE_HTML.split('17:00–18:05').join('17:00–17:00');

// DERIVED from GOOUT_FIXTURE_HTML: split '17:00–18:05', join '18:00–19:30' (visible start disagrees with the microdata start)
const GOOUT_DERIVED_MISMATCHED_VISIBLE_TIME_HTML = GOOUT_FIXTURE_HTML.split('17:00–18:05').join('18:00–19:30');

// DERIVED from GOOUT_FIXTURE_HTML: split '17:00–18:05', join '17:00' (no end time at all on the visible line)
const GOOUT_DERIVED_NO_END_TIME_HTML = GOOUT_FIXTURE_HTML.split('17:00–18:05').join('17:00');

// DERIVED from GOOUT_FIXTURE_HTML: split '490 Kč', join '' (no price text survives at all)
const GOOUT_DERIVED_NO_PRICE_HTML = GOOUT_FIXTURE_HTML.split('490 Kč').join('');

// DERIVED from GOOUT_FIXTURE_HTML: split 'Sekce C2', join 'Řada 5, místo 12<br>Sekce C2' (a seated layout)
const GOOUT_DERIVED_SEATED_HTML = GOOUT_FIXTURE_HTML.split('Sekce C2').join('Řada 5, místo 12<br>Sekce C2');

// DERIVED from GOOUT_FIXTURE_HTML: split 'content="Vánoční koncert"', join 'content="Vánoční koncert &amp; hosté"' (an HTML entity in the event name)
const GOOUT_DERIVED_ENTITY_NAME_HTML = GOOUT_FIXTURE_HTML.split('content="Vánoční koncert"').join('content="Vánoční koncert &amp; hosté"');

// DERIVED from GOOUT_FIXTURE_HTML: slice out every itemscope block entirely (no EventReservation microdata survives)
const GOOUT_DERIVED_NO_RESERVATION_HTML =
  GOOUT_FIXTURE_HTML.slice(0, GOOUT_FIXTURE_HTML.indexOf('<div itemscope')) + GOOUT_FIXTURE_HTML.slice(GOOUT_FIXTURE_HTML.lastIndexOf('</div>') + 6);

// DERIVED from GOOUT_FIXTURE_HTML: split 'http://schema.org/Confirmed', join 'http://schema.org/Cancelled' (every reservation cancelled)
const GOOUT_DERIVED_ALL_CANCELLED_HTML = GOOUT_FIXTURE_HTML.split('http://schema.org/Confirmed').join('http://schema.org/Cancelled');

// DERIVED from GOOUT_FIXTURE_HTML: replace only the LAST 'http://schema.org/Confirmed' with 'http://schema.org/Cancelled' (one of five cancelled)
const GOOUT_DERIVED_ONE_CANCELLED_HTML = (function () {
  const marker = 'http://schema.org/Confirmed';
  const lastIndex = GOOUT_FIXTURE_HTML.lastIndexOf(marker);
  return GOOUT_FIXTURE_HTML.slice(0, lastIndex) + 'http://schema.org/Cancelled' + GOOUT_FIXTURE_HTML.slice(lastIndex + marker.length);
})();

// DERIVED from GOOUT_FIXTURE_HTML: split the reservationStatus <link> (5 occurrences), join '' (no status at all)
const GOOUT_DERIVED_NO_STATUS_HTML = GOOUT_FIXTURE_HTML.split('<link itemprop="reservationStatus" href="http://schema.org/Confirmed"/>').join('');

// DERIVED from GOOUT_FIXTURE_HTML: split 'http://schema.org/Confirmed', join 'http://schema.org/ReservationConfirmed' (the tolerated alternate spelling)
const GOOUT_DERIVED_RESERVATION_CONFIRMED_HTML = GOOUT_FIXTURE_HTML.split('http://schema.org/Confirmed').join('http://schema.org/ReservationConfirmed');

// DERIVED from GOOUT_FIXTURE_HTML: replace only the LAST 'content="45153208"' with 'content="45153209"' (a second, inconsistent order number)
const GOOUT_DERIVED_SECOND_ORDER_HTML = (function () {
  const marker = 'content="45153208"';
  const lastIndex = GOOUT_FIXTURE_HTML.lastIndexOf(marker);
  return GOOUT_FIXTURE_HTML.slice(0, lastIndex) + 'content="45153209"' + GOOUT_FIXTURE_HTML.slice(lastIndex + marker.length);
})();

// DERIVED from GOOUT_FIXTURE_HTML: split 'content="Vánoční koncert"', join 'content=""' (empty event name)
const GOOUT_DERIVED_EMPTY_EVENT_NAME_HTML = GOOUT_FIXTURE_HTML.split('content="Vánoční koncert"').join('content=""');

// DERIVED from GOOUT_FIXTURE_HTML: split '2026-12-19T17:00:00+01:00', join '19.12.2026 17:00' (an unrecognized startDate shape)
const GOOUT_DERIVED_BAD_START_HTML = GOOUT_FIXTURE_HTML.split('2026-12-19T17:00:00+01:00').join('19.12.2026 17:00');

// DERIVED from GOOUT_FIXTURE_HTML: split '2026-12-19T17:00:00+01:00', join '2026-13-19T17:00:00+01:00' (month out of range)
const GOOUT_DERIVED_MONTH_13_HTML = GOOUT_FIXTURE_HTML.split('2026-12-19T17:00:00+01:00').join('2026-13-19T17:00:00+01:00');

// DERIVED from GOOUT_FIXTURE_HTML: split 'itemprop="reservationNumber" content="45153208"', join 'itemprop="reservationNumber" content=""' (no order number)
const GOOUT_DERIVED_NO_ORDER_NUMBER_HTML = GOOUT_FIXTURE_HTML.split('itemprop="reservationNumber" content="45153208"').join(
  'itemprop="reservationNumber" content=""'
);

// --- THE TRACER: appliesTo + resolveTicketProcessingJobs + run, end to end -

test('quick-261029-pmx: TICKETING_PORTALS_ACTION.appliesTo is true for the real-shaped GoOut confirmation, read from the raw HTML (D-01, D-02, D-10)', () => {
  const thread = smsticketOneMessageThread(gooutRealShapedMessage());
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true);
});

test('quick-261029-pmx: resolveTicketProcessingJobs gives exactly ONE job for the real-shaped GoOut message: mode "body", the message by identity, portal info@mg.goout.net (D-01)', () => {
  const message = gooutRealShapedMessage();
  const jobs = resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION.config.ticketingPortals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
  assert.strictEqual(jobs[0].message, message);
  assert.equal(jobs[0].portal.identifyingEmail, 'info@mg.goout.net');
});

test('quick-261029-pmx TRACER: TICKETING_PORTALS_ACTION.run on the real-shaped GoOut thread produces exactly ONE insert whose resource deepEquals EXPECTED_GOOUT_RESOURCE (real end time, full description), with no attachments, zero Drive copies, zero fetches, and getPlainBody never called (D-01, D-02, D-04, D-05, D-06, D-07, D-08, D-09)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    const recordedListParams = [];
    const realList = global.Calendar.Events.list;
    global.Calendar.Events.list = function (calendarId, params) {
      recordedListParams.push(params);
      return realList(calendarId, params);
    };

    const thread = smsticketOneMessageThread(gooutRealShapedMessage());
    TICKETING_PORTALS_ACTION.run(thread);

    assert.equal(calls.inserted.length, 1);
    const insertCall = calls.inserted[0];
    assert.equal(insertCall.calendarId, 'DEFAULT_CAL');
    assert.deepEqual(insertCall.resource, EXPECTED_GOOUT_RESOURCE);
    assert.equal(Object.prototype.hasOwnProperty.call(insertCall.resource, 'attachments'), false);
    assert.deepEqual(insertCall.optionalArgs, {});

    assert.equal(calls.created.length, 0);
    assert.equal(calls.fetched.length, 0);

    assert.ok(
      recordedListParams.some(function (p) {
        return p && p.privateExtendedProperty === 'ticketIdentifier=45153208';
      }),
      'expected a Calendar.Events.list call with privateExtendedProperty ticketIdentifier=45153208'
    );
  });
});

// --- FIXTURE INTEGRITY ------------------------------------------------------

test('quick-261029-pmx: GOOUT_FIXTURE_HTML sha256 matches the pinned value (D-13 transcription guard)', () => {
  const crypto = require('node:crypto');
  const hash = crypto.createHash('sha256').update(GOOUT_FIXTURE_HTML, 'utf8').digest('hex');
  assert.equal(hash, GOOUT_FIXTURE_SHA256);
});

test('quick-261029-pmx: GOOUT_FIXTURE_HTML never contains the buyer\'s real given name, and does contain the fictional "Jan Novák" (D-13). The real surname itself is never typed into this file at all -- not even inside a negative check -- since Task 2\'s credential gate is a literal grep that cannot distinguish a check for absence from a leak.', () => {
  assert.equal(GOOUT_FIXTURE_HTML.indexOf('Radek'), -1);
  assert.ok(GOOUT_FIXTURE_HTML.indexOf('Jan Novák') !== -1);
});

test('quick-261029-pmx: the naive /itemprop="name" content="([^"]*)"/ regex really DOES grab the buyer\'s name first -- proving the D-02 three-name trap is real, not hypothetical', () => {
  const naiveMatch = /itemprop="name" content="([^"]*)"/.exec(GOOUT_FIXTURE_HTML);
  assert.ok(naiveMatch);
  assert.equal(naiveMatch[1], 'Jan Novák');
});

test('quick-261029-pmx: ticketingHtmlToPlainText(GOOUT_FIXTURE_HTML) deepEquals GOOUT_EXPECTED_HELPER_LINES', () => {
  assert.deepEqual(ticketingHtmlToPlainText(GOOUT_FIXTURE_HTML).split('\n'), GOOUT_EXPECTED_HELPER_LINES);
});

// --- THE SCHEMA.ORG MICRODATA READER, on the real fixture (D-02) -----------

test('quick-261029-pmx: ticketingReadMicrodataItems(GOOUT_FIXTURE_HTML, "EventReservation") returns 5 items; item 0 deepEquals EXPECTED_GOOUT_FIRST_RESERVATION_ITEM; the ticketNumber list deepEquals the fixture numbers (D-02)', () => {
  const items = ticketingReadMicrodataItems(GOOUT_FIXTURE_HTML, 'EventReservation');

  assert.equal(items.length, 5);
  assert.deepEqual(items[0], EXPECTED_GOOUT_FIRST_RESERVATION_ITEM);
  assert.deepEqual(
    items.map(function (i) {
      return i.ticketNumber;
    }),
    GOOUT_FIXTURE_TICKET_NUMBERS
  );
});

// --- THE SCHEMA.ORG MICRODATA READER, contract (inline snippets) (D-02) ----

test('quick-261029-pmx: ticketingReadMicrodataItems never throws on null/undefined/empty input, or on a document with no matching type (D-02)', () => {
  assert.deepEqual(ticketingReadMicrodataItems(null, 'EventReservation'), []);
  assert.deepEqual(ticketingReadMicrodataItems(undefined, 'EventReservation'), []);
  assert.deepEqual(ticketingReadMicrodataItems('', 'EventReservation'), []);
  assert.deepEqual(ticketingReadMicrodataItems('<div itemscope itemtype="http://schema.org/Event"></div>', 'EventReservation'), []);
});

test('quick-261029-pmx: ticketingReadMicrodataItems handles single quotes, the https scheme, attribute order and an unclosed meta tag (D-02)', () => {
  const html = "<div itemscope itemtype='https://schema.org/EventReservation'><meta content='A' itemprop='reservationNumber'></div>";
  assert.deepEqual(ticketingReadMicrodataItems(html, 'EventReservation'), [{ '@type': 'EventReservation', reservationNumber: 'A' }]);
});

test('quick-261029-pmx: ticketingReadMicrodataItems -- FIRST itemprop occurrence wins on a tag with a duplicate (D-02)', () => {
  const html =
    '<div itemscope itemtype="http://schema.org/EventReservation">' +
    '<meta itemprop="reservationNumber" content="1"/>' +
    '<meta itemprop="reservationNumber" content="2"/>' +
    '</div>';
  const items = ticketingReadMicrodataItems(html, 'EventReservation');
  assert.equal(items[0].reservationNumber, '1');
});

test('quick-261029-pmx: ticketingReadMicrodataItems -- an itemprop="__proto__" adds no own __proto__ key, and the item\'s prototype is untouched (T-261029-08, D-02)', () => {
  const html = '<div itemscope itemtype="http://schema.org/EventReservation"><meta itemprop="__proto__" content="x"/></div>';
  const items = ticketingReadMicrodataItems(html, 'EventReservation');
  assert.equal(Object.prototype.hasOwnProperty.call(items[0], '__proto__'), false);
  assert.equal(Object.getPrototypeOf(items[0]), Object.prototype);
});

test('quick-261029-pmx: ticketingReadMicrodataItems -- an EventReservation inside an HTML comment or inside <script> gives [] (D-02)', () => {
  const insideComment = '<!-- <div itemscope itemtype="http://schema.org/EventReservation"></div> -->';
  const insideScript = '<script><div itemscope itemtype="http://schema.org/EventReservation"></div></script>';
  assert.deepEqual(ticketingReadMicrodataItems(insideComment, 'EventReservation'), []);
  assert.deepEqual(ticketingReadMicrodataItems(insideScript, 'EventReservation'), []);
});

test('quick-261029-pmx: ticketingReadMicrodataItems decodes entities in attribute values via ticketingDecodeHtmlEntities (D-02, D-03)', () => {
  const html = '<div itemscope itemtype="http://schema.org/EventReservation"><meta itemprop="x" content="Rock &amp; Roll &#x159;"/></div>';
  const items = ticketingReadMicrodataItems(html, 'EventReservation');
  assert.equal(items[0].x, 'Rock & Roll ř');
});

test('quick-261029-pmx: ticketingReadMicrodataItems -- a multi-token itemtype is collected if ANY token matches, and @type is the FIRST token\'s last segment (D-02)', () => {
  const html = '<div itemscope itemtype="http://schema.org/Thing http://schema.org/EventReservation"></div>';
  const items = ticketingReadMicrodataItems(html, 'EventReservation');
  assert.equal(items.length, 1);
  assert.equal(items[0]['@type'], 'Thing');
});

test('quick-261029-pmx: ticketingReadMicrodataItems -- an EventReservation with no itemprop nested inside an Order itemscope is collected as top-level, and the Order itself is not (D-02)', () => {
  const html =
    '<div itemscope itemtype="http://schema.org/Order">' + '<div itemscope itemtype="http://schema.org/EventReservation"></div>' + '</div>';
  const items = ticketingReadMicrodataItems(html, 'EventReservation');
  assert.equal(items.length, 1);
  assert.equal(items[0]['@type'], 'EventReservation');
});

test('quick-261029-pmx: ticketingReadMicrodataItems reads a value from the "datetime" attribute when "content" is absent (D-02)', () => {
  const html =
    '<div itemscope itemtype="http://schema.org/EventReservation">' +
    '<time itemprop="startDate" datetime="2026-12-19T17:00:00+01:00">19. 12.</time>' +
    '</div>';
  const items = ticketingReadMicrodataItems(html, 'EventReservation');
  assert.equal(items[0].startDate, '2026-12-19T17:00:00+01:00');
});

test('quick-261029-pmx: ticketingReadMicrodataItems -- a text-content-only itemprop value (no content/datetime/href/src attribute) gives "" (D-02)', () => {
  const html = '<div itemscope itemtype="http://schema.org/EventReservation"><span itemprop="name">Text</span></div>';
  const items = ticketingReadMicrodataItems(html, 'EventReservation');
  assert.equal(items[0].name, '');
});

test('quick-261029-pmx: ticketingReadMicrodataItems -- a stray closing tag and an unclosed <p> inside a scope leave the FOLLOWING sibling props in the right scope (D-02)', () => {
  const html =
    '<div itemscope itemtype="http://schema.org/EventReservation">' +
    '<p>' +
    '<meta itemprop="x" content="1">' +
    '</span>' +
    '<meta itemprop="y" content="2">' +
    '</div>';
  const items = ticketingReadMicrodataItems(html, 'EventReservation');
  assert.equal(items[0].x, '1');
  assert.equal(items[0].y, '2');
});

// --- D-03 HELPERS, extracted byte-identically from ticketingHtmlToPlainText

test('quick-261029-pmx: ticketingDecodeHtmlEntities decodes a double-encoded ampersand and a hex numeric reference, amp always last (D-03)', () => {
  assert.equal(ticketingDecodeHtmlEntities('&amp;lt;'), '&lt;');
  assert.equal(ticketingDecodeHtmlEntities('&#x159;'), 'ř');
});

test('quick-261029-pmx: ticketingStripHtmlScriptStyleAndComments removes style/script content and comments, keeping ordinary surrounding text (D-03)', () => {
  const stripped = ticketingStripHtmlScriptStyleAndComments('<style>.x{}</style>A<!-- c -->B<script>1</script>');
  assert.ok(stripped.indexOf('A') !== -1);
  assert.ok(stripped.indexOf('B') !== -1);
  assert.equal(stripped.indexOf('.x'), -1);
  assert.equal(stripped.indexOf(' c '), -1);
  assert.equal(stripped.indexOf('1'), -1);
});

// --- THE PARSER, on the real fixture (Task 1 fields only, D-04/D-06/D-07) --

test('quick-261029-pmx: parseGooutTicketHtml(GOOUT_FIXTURE_HTML) gives the core microdata-sourced fields, asserted individually -- eventName is NOT the buyer\'s name, location does not contain "CZE" (D-04, D-07; updated quick-261029-pmx Task 2, which adds end/description, see the full-parse EXPECTED_GOOUT_PARSED_TICKET test below)', () => {
  const parsed = parseGooutTicketHtml(GOOUT_FIXTURE_HTML);

  assert.equal(parsed.eventName, 'Vánoční koncert');
  assert.notEqual(parsed.eventName, 'Jan Novák');
  assert.equal(parsed.location, 'Červený kostel, Komenského náměstí 2, Brno');
  assert.equal(parsed.location.indexOf('CZE'), -1);
  assert.equal(parsed.year, 2026);
  assert.equal(parsed.month, 11);
  assert.equal(parsed.day, 19);
  assert.equal(parsed.hour, 17);
  assert.equal(parsed.minute, 0);
  assert.equal(parsed.ticketIdentifier, '45153208');
  assert.equal(parsed.utcOffset, '+01:00');
});

test('quick-261029-pmx: parseGooutTicketHtml ignores its referenceDate and subject arguments (BODY-PARSER CONTRACT) (D-04)', () => {
  const withoutExtras = parseGooutTicketHtml(GOOUT_FIXTURE_HTML);
  const withExtras = parseGooutTicketHtml(GOOUT_FIXTURE_HTML, new Date(0), 'unrelated subject');
  assert.deepEqual(withExtras, withoutExtras);
});

// --- THE BUILDER'S UTC-OFFSET SUPPORT (D-05) --------------------------------

test('quick-261029-pmx: buildTicketCalendarEventResource appends a valid utcOffset verbatim to both dateTimes; an invalid or absent one adds no suffix (D-05)', () => {
  const minimalTicket = { eventName: 'X', location: '', year: 2026, month: 11, day: 19, hour: 17, minute: 0 };

  const withOffset = buildTicketCalendarEventResource(Object.assign({}, minimalTicket, { utcOffset: '+01:00' }), 'Europe/Prague', []);
  assert.equal(withOffset.resource.start.dateTime, '2026-12-19T17:00:00+01:00');
  assert.equal(withOffset.resource.end.dateTime, '2026-12-19T19:00:00+01:00');

  const withZ = buildTicketCalendarEventResource(Object.assign({}, minimalTicket, { utcOffset: 'Z' }), 'Europe/Prague', []);
  assert.equal(withZ.resource.start.dateTime, '2026-12-19T17:00:00Z');

  ['+1:00', 'Europe/Prague', 5].forEach(function (badOffset) {
    const withBad = buildTicketCalendarEventResource(Object.assign({}, minimalTicket, { utcOffset: badOffset }), 'Europe/Prague', []);
    assert.equal(withBad.resource.start.dateTime, '2026-12-19T17:00:00');
  });

  const withNone = buildTicketCalendarEventResource(minimalTicket, 'Europe/Prague', []);
  assert.equal(withNone.resource.start.dateTime, '2026-12-19T17:00:00');
});

// --- THE RAW-HTML BODY SOURCE (D-01) ----------------------------------------

test('quick-261029-pmx: TICKET_BODY_RAW_HTML_SENDERS deepEquals ["info@mg.goout.net", "noreply@cinemacity.cz"] (updated quick-261225-jck), and every entry also has a TICKET_BODY_PARSERS entry (D-01)', () => {
  assert.deepEqual(TICKET_BODY_RAW_HTML_SENDERS, ['info@mg.goout.net', 'noreply@cinemacity.cz']);
  TICKET_BODY_RAW_HTML_SENDERS.forEach(function (sender) {
    assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL, sender), true);
  });
});

test('quick-261029-pmx: ticketingBodyInputForSender returns the raw HTML for info@mg.goout.net without ever calling getPlainBody, and the UNCHANGED ticketingMessageBodyText result for an ordinary body-sourced sender (D-01)', () => {
  const gooutMessage = gooutRealShapedMessage();
  assert.equal(ticketingBodyInputForSender(gooutMessage, 'info@mg.goout.net'), GOOUT_FIXTURE_HTML);

  const smsticketMessage = smsticketRealShapedMessage();
  assert.equal(ticketingBodyInputForSender(smsticketMessage, 'info@smsticket.cz'), ticketingMessageBodyText(smsticketMessage));
});

test('quick-261029-pmx: ticketingMessageRawHtml returns "" for a message with no getBody method at all (D-01)', () => {
  assert.equal(
    ticketingMessageRawHtml({
      getPlainBody: function () {
        return 'irrelevant';
      },
    }),
    ''
  );
});

// --- THE DETECTOR (D-10) ----------------------------------------------------

test('quick-261029-pmx: gooutHtmlHasConfirmedReservation(GOOUT_FIXTURE_HTML) is strictly true (D-10)', () => {
  assert.strictEqual(gooutHtmlHasConfirmedReservation(GOOUT_FIXTURE_HTML), true);
});

// --- REGISTRY WIRING AND ABSENCE (D-01, D-10) -------------------------------

test('quick-261029-pmx: info@mg.goout.net is wired to parseGooutTicketHtml and gooutHtmlHasConfirmedReservation, and is absent from the text-parser, ICS-mode and attachment-fetcher registries (D-01, D-10)', () => {
  assert.strictEqual(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL['info@mg.goout.net'], parseGooutTicketHtml);
  assert.strictEqual(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL['info@mg.goout.net'], gooutHtmlHasConfirmedReservation);

  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL, 'info@mg.goout.net'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL, 'info@mg.goout.net'), false);
  assert.equal(TICKET_ICS_MODE_SENDERS.indexOf('info@mg.goout.net'), -1);
});

// --- CONFIG (D-12) -----------------------------------------------------------

test('quick-261029-pmx: TICKETING_PORTALS_ACTION.config.ticketingPortals[8] deepEquals the shipped GoOut entry, and resolveTicketingCalendarId falls back to the passed default for it (D-12)', () => {
  const ninthPortal = TICKETING_PORTALS_ACTION.config.ticketingPortals[8];
  assert.deepEqual(ninthPortal, { identifyingEmail: 'info@mg.goout.net', calendarId: null, insertPdfIntoEvent: false });
  assert.equal(resolveTicketingCalendarId(ninthPortal, 'DEFAULT_CAL'), 'DEFAULT_CAL');
});


// --- FULL PARSE (Task 2, D-08/D-09 combined) --------------------------------

test('quick-261029-pmx: parseGooutTicketHtml(GOOUT_FIXTURE_HTML) deepEquals EXPECTED_GOOUT_PARSED_TICKET in ONE assertion (D-08, D-09)', () => {
  assert.deepEqual(parseGooutTicketHtml(GOOUT_FIXTURE_HTML), EXPECTED_GOOUT_PARSED_TICKET);
});

// --- END-TIME VARIANTS (D-08) -----------------------------------------------

test('quick-261029-pmx: parseGooutTicketHtml rolls the end time past midnight to the next day when the visible end precedes the start (D-08)', () => {
  const parsed = parseGooutTicketHtml(GOOUT_DERIVED_ROLLOVER_HTML);
  assert.deepEqual(parsed.end, { year: 2026, month: 11, day: 20, hour: 1, minute: 30 });
  assert.ok(parsed.description.indexOf('Sobota 19. 12. 17:00\u201301:30') !== -1);
});

test('quick-261029-pmx: parseGooutTicketHtml sets NO own end for a zero-length visible span, keeping the dateTimeText paragraph (D-08)', () => {
  const parsed = parseGooutTicketHtml(GOOUT_DERIVED_ZERO_LENGTH_HTML);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'end'), false);
  assert.ok(parsed.description.indexOf('Sobota 19. 12. 17:00\u201317:00') !== -1);
});

test('quick-261029-pmx: parseGooutTicketHtml ignores a visible line whose START disagrees with the microdata start, synthesizing dateTimeText instead (D-08)', () => {
  const parsed = parseGooutTicketHtml(GOOUT_DERIVED_MISMATCHED_VISIBLE_TIME_HTML);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'end'), false);
  assert.ok(parsed.description.indexOf('19. 12. 2026 17:00') !== -1);
});

test('quick-261029-pmx: parseGooutTicketHtml sets NO own end when the visible line carries no end time at all (D-08)', () => {
  const parsed = parseGooutTicketHtml(GOOUT_DERIVED_NO_END_TIME_HTML);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'end'), false);
  assert.ok(parsed.description.indexOf('Sobota 19. 12. 17:00') !== -1);
});

// --- TICKET-LINE VARIANTS (D-09) --------------------------------------------

test('quick-261029-pmx: parseGooutTicketHtml degrades to five bare ticket numbers when no price text survives at all (D-09)', () => {
  const parsed = parseGooutTicketHtml(GOOUT_DERIVED_NO_PRICE_HTML);
  const ticketParagraph = parsed.description.split('\n\n')[3];
  assert.equal(ticketParagraph, GOOUT_FIXTURE_TICKET_NUMBERS.join('\n'));
});

test('quick-261029-pmx: parseGooutTicketHtml includes the seat/row line for a seated layout (D-09)', () => {
  const parsed = parseGooutTicketHtml(GOOUT_DERIVED_SEATED_HTML);
  const ticketParagraph = parsed.description.split('\n\n')[3];
  assert.equal(
    ticketParagraph,
    [
      'Řada 5, místo 12 | Sekce C2 | 490 Kč | 1111111111111',
      'Řada 5, místo 12 | Sekce C2 | 490 Kč | 2222222222222',
      'Řada 5, místo 12 | Sekce C2 | 490 Kč | 3333333333333',
      'Řada 5, místo 12 | Sekce C2 | 490 Kč | 4444444444444',
      'Řada 5, místo 12 | Sekce C2 | 490 Kč | 5555555555555',
    ].join('\n')
  );
});

// --- ENTITY DECODING IN THE EVENT NAME ---------------------------------------

test('quick-261029-pmx: parseGooutTicketHtml decodes an HTML entity in the event name (D-04)', () => {
  const parsed = parseGooutTicketHtml(GOOUT_DERIVED_ENTITY_NAME_HTML);
  assert.equal(parsed.eventName, 'Vánoční koncert & hosté');
});

// --- THROWS (D-04, D-06), each ending in the diagnostic suffix --------------

test('quick-261029-pmx: parseGooutTicketHtml throws naming no EventReservation microdata when every itemscope block is removed (D-04)', () => {
  assert.throws(
    function () {
      parseGooutTicketHtml(GOOUT_DERIVED_NO_RESERVATION_HTML);
    },
    function (err) {
      return (
        err.message.indexOf('Unrecognized GoOut ticket HTML: no schema.org EventReservation microdata found') === 0 &&
        err.message.indexOf('. Full raw HTML body:\n' + GOOUT_DERIVED_NO_RESERVATION_HTML) !== -1
      );
    }
  );
});

test('quick-261029-pmx: parseGooutTicketHtml throws naming no event name when reservationFor.name is empty (D-04)', () => {
  assert.throws(
    function () {
      parseGooutTicketHtml(GOOUT_DERIVED_EMPTY_EVENT_NAME_HTML);
    },
    function (err) {
      return (
        err.message.indexOf('Unrecognized GoOut ticket HTML: the EventReservation microdata carries no event name (reservationFor.name)') === 0 &&
        err.message.indexOf('. Full raw HTML body:\n' + GOOUT_DERIVED_EMPTY_EVENT_NAME_HTML) !== -1
      );
    }
  );
});

test('quick-261029-pmx: parseGooutTicketHtml throws naming an unrecognized startDate shape (D-04)', () => {
  assert.throws(
    function () {
      parseGooutTicketHtml(GOOUT_DERIVED_BAD_START_HTML);
    },
    function (err) {
      return (
        err.message.indexOf('Unrecognized GoOut ticket HTML: unrecognized reservationFor.startDate') === 0 &&
        err.message.indexOf('. Full raw HTML body:\n' + GOOUT_DERIVED_BAD_START_HTML) !== -1
      );
    }
  );
});

test('quick-261029-pmx: parseGooutTicketHtml throws "Month out of range (13) in GoOut reservationFor.startDate" for an out-of-range month (D-04)', () => {
  assert.throws(
    function () {
      parseGooutTicketHtml(GOOUT_DERIVED_MONTH_13_HTML);
    },
    function (err) {
      return (
        err.message.indexOf('Month out of range (13) in GoOut reservationFor.startDate') === 0 &&
        err.message.indexOf('. Full raw HTML body:\n' + GOOUT_DERIVED_MONTH_13_HTML) !== -1
      );
    }
  );
});

test('quick-261029-pmx: parseGooutTicketHtml throws naming more than one distinct reservation when the fifth block\'s order number disagrees (D-06)', () => {
  assert.throws(
    function () {
      parseGooutTicketHtml(GOOUT_DERIVED_SECOND_ORDER_HTML);
    },
    function (err) {
      return (
        err.message.indexOf(
          'Unrecognized GoOut ticket HTML: the email carries more than one distinct reservation (reservation number, event name or start differ between EventReservation blocks); one event per purchase cannot be built safely'
        ) === 0 && err.message.indexOf('. Full raw HTML body:\n' + GOOUT_DERIVED_SECOND_ORDER_HTML) !== -1
      );
    }
  );
});

// --- OPTIONAL ORDER NUMBER (D-07) -------------------------------------------

test('quick-261029-pmx: parseGooutTicketHtml gives ticketIdentifier null and no "Objednávka č." paragraph when the order number is empty (D-07)', () => {
  const parsed = parseGooutTicketHtml(GOOUT_DERIVED_NO_ORDER_NUMBER_HTML);
  assert.equal(parsed.ticketIdentifier, null);
  assert.equal(parsed.description.indexOf('Objednávka č.'), -1);
});

// --- DETECTOR (D-10) ---------------------------------------------------------

test('quick-261029-pmx: gooutHtmlHasConfirmedReservation is false for no-reservation and fully/partially cancelled markup (D-10)', () => {
  assert.equal(gooutHtmlHasConfirmedReservation(GOOUT_DERIVED_NO_RESERVATION_HTML), false);
  assert.equal(gooutHtmlHasConfirmedReservation(GOOUT_DERIVED_ALL_CANCELLED_HTML), false);
  assert.equal(gooutHtmlHasConfirmedReservation(GOOUT_DERIVED_ONE_CANCELLED_HTML), false);
});

test('quick-261029-pmx: gooutHtmlHasConfirmedReservation is true for an absent status and the tolerated "ReservationConfirmed" spelling (D-10)', () => {
  assert.equal(gooutHtmlHasConfirmedReservation(GOOUT_DERIVED_NO_STATUS_HTML), true);
  assert.equal(gooutHtmlHasConfirmedReservation(GOOUT_DERIVED_RESERVATION_CONFIRMED_HTML), true);
});

test('quick-261029-pmx: gooutHtmlHasConfirmedReservation is false for a marketing schema.org/Event listing (no EventReservation), and never throws on null/undefined/"" (D-10)', () => {
  const marketingHtml =
    '<div itemscope itemtype="http://schema.org/Event"><meta itemprop="name" content="X"/><meta itemprop="startDate" content="2026-12-19T17:00:00+01:00"/></div>';
  assert.equal(gooutHtmlHasConfirmedReservation(marketingHtml), false);
  assert.equal(gooutHtmlHasConfirmedReservation(null), false);
  assert.equal(gooutHtmlHasConfirmedReservation(undefined), false);
  assert.equal(gooutHtmlHasConfirmedReservation(''), false);
});

// --- ADMISSION INTEGRATION ---------------------------------------------------

test('quick-261029-pmx: a GoOut thread with ALL_CANCELLED or NO_RESERVATION markup gives appliesTo false and zero resolveTicketProcessingJobs (D-10)', () => {
  [GOOUT_DERIVED_ALL_CANCELLED_HTML, GOOUT_DERIVED_NO_RESERVATION_HTML].forEach(function (htmlBody) {
    const message = gooutRealShapedMessage({ htmlBody: htmlBody });
    const thread = smsticketOneMessageThread(message);

    assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), false);
    assert.deepEqual(resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION.config.ticketingPortals), []);
  });
});

// --- PDF FINDER (D-11) -------------------------------------------------------

test('quick-261029-pmx: findGooutTicketPdfAttachment returns the real ticket PDF by identity from gooutRealAttachments() (D-11)', () => {
  const attachments = gooutRealAttachments();
  const found = findGooutTicketPdfAttachment({
    getAttachments: function () {
      return attachments;
    },
  });
  assert.strictEqual(found, attachments[5]);
  assert.equal(found.getName(), GOOUT_FIXTURE_TICKET_PDF_NAME);
});

test('quick-261029-pmx: findGooutTicketPdfAttachment still returns the ticket when the receipt is placed BEFORE it (D-11)', () => {
  const receipt = Object.assign(fakeAttachment(GOOUT_FIXTURE_RECEIPT_PDF_NAME, 'application/pdf'), {
    copyBlob: function () {
      throw new Error('receipt.pdf must never be copied (D-11)');
    },
  });
  const ticket = fakeAttachment(GOOUT_FIXTURE_TICKET_PDF_NAME, 'application/pdf');
  const found = findGooutTicketPdfAttachment({
    getAttachments: function () {
      return [receipt, ticket];
    },
  });
  assert.strictEqual(found, ticket);
});

test('quick-261029-pmx: findGooutTicketPdfAttachment returns null for receipt-only attachments, a non-matching single PDF, a date-tailed receipt name, and PNG-only attachments (D-11)', () => {
  const receiptOnly = findGooutTicketPdfAttachment({
    getAttachments: function () {
      return [fakeAttachment(GOOUT_FIXTURE_RECEIPT_PDF_NAME, 'application/pdf')];
    },
  });
  assert.equal(receiptOnly, null);

  const nonMatchingSingle = findGooutTicketPdfAttachment({
    getAttachments: function () {
      return [fakeAttachment('Vanocni koncert.pdf', 'application/pdf')];
    },
  });
  assert.equal(nonMatchingSingle, null);

  const dateTailedReceipt = findGooutTicketPdfAttachment({
    getAttachments: function () {
      return [fakeAttachment('receipt (19.12.2026 17:00 abcde).pdf', 'application/pdf')];
    },
  });
  assert.equal(dateTailedReceipt, null);

  const pngOnly = findGooutTicketPdfAttachment({
    getAttachments: function () {
      return [fakeAttachment('ticket_1111111111111.png', 'image/png')];
    },
  });
  assert.equal(pngOnly, null);
});

test('quick-261029-pmx: TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL["info@mg.goout.net"] === findGooutTicketPdfAttachment (D-11)', () => {
  assert.strictEqual(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL['info@mg.goout.net'], findGooutTicketPdfAttachment);
});

// --- ATTACHMENT PATH (D-11) --------------------------------------------------

test('quick-261029-pmx: processTicketFromMessageBody with insertPdfIntoEvent true attaches the renamed real ticket PDF, never the receipt, and the receipt\'s throwing copyBlob is never reached (D-11)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    processTicketFromMessageBody(gooutRealShapedMessage(), { identifyingEmail: 'info@mg.goout.net', calendarId: 'GO_CAL', insertPdfIntoEvent: true });

    assert.equal(calls.inserted.length, 1);
    const insertCall = calls.inserted[0];
    assert.equal(insertCall.calendarId, 'GO_CAL');
    assert.deepEqual(insertCall.resource.attachments, [
      {
        fileId: 'FILE_1',
        fileUrl: 'https://drive.example/FILE_1',
        title: 'Vánoční koncert - 2026-12-19 - 45153208.pdf',
        mimeType: 'application/pdf',
      },
    ]);
    assert.deepEqual(insertCall.optionalArgs, { supportsAttachments: true });
    assert.equal(calls.created.length, 1);
    assert.equal(calls.created[0].name, 'Vánoční koncert - 2026-12-19 - 45153208.pdf');
  });
});

test('quick-261029-pmx: with ONLY the receipt attached, insertPdfIntoEvent true still creates the event with no own attachments key and zero Drive copies (D-11)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    const receiptOnlyMessage = gooutRealShapedMessage({
      attachments: [
        Object.assign(fakeAttachment(GOOUT_FIXTURE_RECEIPT_PDF_NAME, 'application/pdf'), {
          copyBlob: function () {
            throw new Error('receipt.pdf must never be copied (D-11)');
          },
        }),
      ],
    });

    processTicketFromMessageBody(receiptOnlyMessage, { identifyingEmail: 'info@mg.goout.net', calendarId: 'GO_CAL', insertPdfIntoEvent: true });

    assert.equal(calls.inserted.length, 1);
    assert.equal(Object.prototype.hasOwnProperty.call(calls.inserted[0].resource, 'attachments'), false);
    assert.equal(calls.created.length, 0);
  });
});

// --- DEDUP --------------------------------------------------------------------

test('quick-261029-pmx: with an existing tagged event, TICKETING_PORTALS_ACTION.run on the real-shaped GoOut thread gives 0 inserts and 0 Drive copies (D-07)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    global.Calendar.Events.list = function () {
      return { items: [{ id: 'existing-event' }] };
    };

    const thread = smsticketOneMessageThread(gooutRealShapedMessage());
    TICKETING_PORTALS_ACTION.run(thread);

    assert.equal(calls.inserted.length, 0);
    assert.equal(calls.created.length, 0);
  });
});

// --- ABSENCE PROOFS (D-18, D-01) ---------------------------------------------

test('quick-261029-pmx: info@mg.goout.net has no attachment fetcher, and TICKET_ICS_MODE_SENDERS is unchanged (D-18, D-01)', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL, 'info@mg.goout.net'), false);
  assert.deepEqual(Object.keys(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL), ['no-reply@app.entradio.cz']);
  assert.deepEqual(TICKET_ICS_MODE_SENDERS, ['vstupenky@ticketportal.cz', 'automat@webticket.cz']);
});

// =============================================================================
// quick-261120-ue1: Golden Tours, the TENTH portal, the SECOND PDF/OCR-sourced
// one (after enigoo.cz)
// =============================================================================
//
// MIME FACTS (real sample, decoded by the orchestrator): the confirmation is
// `multipart/mixed` containing a `multipart/alternative` (text/plain +
// text/html, identical, marketing-style summary only, no usable event data,
// no .ics, no schema.org microdata -- PDF/OCR mode never reads the body
// anyway) plus exactly ONE `application/pdf` attachment whose
// `Content-Disposition` filename is literally `voucher`, with NO `.pdf`
// extension at all. `isTicketPdfAttachment`'s existing content-type fallback
// already matches this with zero code change (D-03).
//
// THE DUAL-REFERENCE SITUATION (D-05, D-06): the voucher PDF carries its OWN
// "Order Reference" -- almost certainly what its own QR code encodes, the
// real boarding/entry credential -- which is a DIFFERENT literal value from
// curatedplanet.com's own booking-platform reference shown in the
// confirmation email's subject and body. Since PDF/OCR mode's parser only
// ever receives the OCR'd PDF text (never the message body), dedup's
// `ticketIdentifier` is the voucher's OWN Order Reference -- the single
// source of truth every other field already comes from. curatedplanet.com's
// own reference is still worth surfacing for the owner's own inbox search,
// which is why the PDF/OCR PARSER CONTRACT gains its first-ever second
// argument (the message SUBJECT), inert by default and never blocking a
// throw, threaded through resolveTicketProcessingJobs's 'pdf' job and
// processTicketPdfAttachment.
//
// FIXTURE PROVENANCE (D-10, UPDATED by debug/golden-tours-no-event):
// GOLDEN_TOURS_VOUCHER_TEXT below WAS a RECONSTRUCTION of the real
// voucher's OCR'd text (assembled with no live OCR access, before this
// portal had ever been run live) -- that reconstruction turned out to be
// WRONG about reading order. The owner's first live run (processed label
// applied, no event, no error -- see debug/golden-tours-no-event's round
// 1) eventually surfaced a loud, specific parser error whose message body
// is the REAL Google Drive OCR output for this exact voucher, pasted
// verbatim by the owner. GOLDEN_TOURS_VOUCHER_TEXT below is now built
// directly from THAT real OCR text (byte-for-byte line structure), not the
// earlier guess -- this is what this parser actually has to survive in
// production, including the two confirmed scrambling patterns the
// reconstruction missed: the two-word "Order Reference" label split across
// its own line with the colon dropped, and label/value RUNS where a value
// can land before its own label (Travel Date) or where sibling labels
// group together with both their values following afterward (Meeting
// Point / Meeting Time). See parseGoldenToursTicketText's own updated
// class-level doc in src/07-action-ticketing-portals.js for the fix.
//
// GATE-ONLY REAL VALUES -- NEVER TYPE EITHER OF THESE LITERALLY INTO src/ OR
// test/ (D-11, carried forward unchanged by this update). A committed test
// must never type a real credential/PII value literally, not even inside a
// negative check or an explanatory comment, since the grep gate cannot
// tell the difference, and push-public.bat copies test/*.test.js verbatim
// into the public GitHub repo. The two gate-only real values (the
// voucher's own Order Reference, almost certainly its QR-encoded boarding
// credential; and the buyer's real full name) are recorded ONLY in
// .planning/debug/golden-tours-no-event.md (gitignored), never here. Below,
// only the SAME FICTIONAL shape-identical substitutes D-11 already
// established are typed, now embedded in the REAL text's own scrambled
// line structure instead of the old reconstructed one: Y4JKTVB1 (Order
// Reference, substitutes the real X6HZEZX0) and Petr Dvořák (buyer name,
// substitutes the real Radek Šimčík).

const GOLDEN_TOURS_VOUCHER_TEXT = [
  'Entry',
  'Voucher',
  'Order',
  'Reference Y4JKTVB1',
  'Tel: +44 (0)20 7630 2032 Website: www.goldentours.com',
  'Booking Details',
  'Supplier Ref:',
  'Petr Dvořák Tue 05 Jan, 2027 Name: Travel Date:',
  'Product:',
  'Harry Potter Warner Bros. Studio Tour London with Transport',
  'Option: London Departures Tickets: 2x Adults',
  'Meeting Point: Meeting Time:',
  'Golden Tours Visitor Centre Baker Street, Marylebone Road, London, UK 09:40 AM Product Code: WB',
  'Payment Details',
  'Total paid: £188.00',
  'Paid by:',
  'Additional information and instructions',
  'You must board the bus that you have pre-booked. Check-in at the MEETING TIME (15 mins prior to departure time). Click here to see timetable. If you are making your own way, ignore Bus Departure Time. Please show this e-ticket when boarding the bus and you will be given your Studio entry tickets. A fee is charged for transportation only for infants aged 3 & 4, as a seat is required on the bus. Please see the product page for free cancellation terms and conditions. Butterbeer™ may contain nuts and other ingredients that may cause allergies etc. *Branded buses are subject to availability. Alternative buses may be used during peak periods.',
  'Please note',
  '1. This voucher / ticket is valid only for use on the date and time booked (if specified).',
  '2. This ticket cannot be resold and is non transferable.',
  '3. For full terms and conditions, please visit www.goldentours.com/terms',
  '4. Booked and payable by Golden Tours Ltd.',
  'Note to supplier: If applicable, please send this voucher to Golden Tours for payment unless otherwise arranged.',
].join('\n');

// GOLDEN_TOURS_CLEAN_VOUCHER_TEXT (debug/golden-tours-no-event, hardening
// variant): the ORIGINAL reconstructed/direct-order text GOLDEN_TOURS_
// VOUCHER_TEXT used to be, kept as its own named fixture rather than
// discarded. This is NOT a second hand-typed fixture duplicating real
// field values independently -- every value below is copy-identical to
// GOLDEN_TOURS_VOUCHER_TEXT's own, just laid out in direct label-then-
// value order instead of the real OCR's scrambled one. Pins that the fix
// for the real scrambled ordering (nearest-by-distance matching, scope
// carving) did not regress the simpler direct ordering, should some FUTURE
// Golden Tours voucher happen to OCR cleanly.
const GOLDEN_TOURS_CLEAN_VOUCHER_TEXT = [
  'Order Reference: Y4JKTVB1',
  'Entry Voucher',
  'Tel: +44 (0)20 7630 2032  Website: www.goldentours.com',
  'Booking Details:',
  'Name: Petr Dvořák',
  'Travel Date: Tue 05 Jan, 2027',
  'Product: Harry Potter Warner Bros. Studio Tour London with Transport',
  'Option: London Departures',
  'Tickets: 2x Adults',
  'Meeting Point: Golden Tours Visitor Centre Baker Street, Marylebone Road, London, UK',
  'Meeting Time: 09:40 AM',
  'Product Code: WB',
  'Payment Details: Total paid: £188.00',
].join('\n');

const GOLDEN_TOURS_FIXTURE_FROM = '"Golden Tours" <assistant@curatedplanet.com>';
const GOLDEN_TOURS_FIXTURE_SUBJECT = '✅ Your Golden Tours Confirmation - Ref: QGXW94GF';
const GOLDEN_TOURS_FIXTURE_PDF_NAME = 'voucher';
const GOLDEN_TOURS_FIXTURE_PDF_CONTENT_TYPE = 'application/pdf';

function goldenToursRealAttachments() {
  return [fakeAttachment(GOLDEN_TOURS_FIXTURE_PDF_NAME, GOLDEN_TOURS_FIXTURE_PDF_CONTENT_TYPE)];
}

function goldenToursRealShapedMessage(overrides) {
  const opts = overrides || {};
  return fakeMessage(
    Object.prototype.hasOwnProperty.call(opts, 'from') ? opts.from : GOLDEN_TOURS_FIXTURE_FROM,
    Object.prototype.hasOwnProperty.call(opts, 'attachments') ? opts.attachments : goldenToursRealAttachments(),
    Object.prototype.hasOwnProperty.call(opts, 'plainBody') ? opts.plainBody : '',
    opts.receivedDate,
    Object.prototype.hasOwnProperty.call(opts, 'subject') ? opts.subject : GOLDEN_TOURS_FIXTURE_SUBJECT
  );
}

const EXPECTED_GOLDEN_TOURS_PARSED_TICKET = {
  eventName: 'Harry Potter Warner Bros. Studio Tour London with Transport',
  location: 'Golden Tours Visitor Centre Baker Street, Marylebone Road, London, UK',
  year: 2027,
  month: 0,
  day: 5,
  hour: 9,
  minute: 40,
  ticketIdentifier: 'Y4JKTVB1',
  description: [
    'Option: London Departures',
    'Tickets: 2x Adults',
    'Order reference: Y4JKTVB1',
    'Golden Tours confirmation ref (for your own inbox search): QGXW94GF',
  ].join('\n\n'),
};

const GOLDEN_TOURS_EXPECTED_ATTACHMENT = {
  fileId: 'GOLDEN_TOURS_FILE_ID',
  fileUrl: 'https://drive.example/GOLDEN_TOURS_FILE_ID',
  title: buildTicketAttachmentFilename(
    EXPECTED_GOLDEN_TOURS_PARSED_TICKET.eventName,
    { year: 2027, month: 0, day: 5 },
    'Y4JKTVB1'
  ),
  mimeType: 'application/pdf',
};

const EXPECTED_GOLDEN_TOURS_RESOURCE = {
  resource: {
    summary: 'Harry Potter Warner Bros. Studio Tour London with Transport',
    location: 'Golden Tours Visitor Centre Baker Street, Marylebone Road, London, UK',
    start: { dateTime: '2027-01-05T09:40:00', timeZone: 'Europe/London' },
    end: { dateTime: '2027-01-05T11:40:00', timeZone: 'Europe/London' },
    description: EXPECTED_GOLDEN_TOURS_PARSED_TICKET.description,
    extendedProperties: { private: { ticketIdentifier: 'Y4JKTVB1' } },
    attachments: [GOLDEN_TOURS_EXPECTED_ATTACHMENT],
  },
  optionalArgs: { supportsAttachments: true },
};

// --- TRACER: the pure chain, end to end (D-01..D-08) ------------------------

test('quick-261120-ue1: resolveTicketProcessingJobs on the real-shaped Golden Tours message gives exactly ONE job, { mode: "pdf", attachment, portal, message } (D-01, D-03, D-06)', () => {
  const portals = [{ identifyingEmail: 'assistant@curatedplanet.com', calendarId: 'GT_CAL', insertPdfIntoEvent: true }];
  const message = goldenToursRealShapedMessage();

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'pdf');
  assert.equal(jobs[0].attachment.getName(), 'voucher');
  assert.equal(jobs[0].attachment.getContentType(), 'application/pdf');
  assert.equal(jobs[0].portal, portals[0]);
  assert.equal(jobs[0].message, message);
});

test('quick-261120-ue1: parseGoldenToursTicketText(GOLDEN_TOURS_VOUCHER_TEXT, GOLDEN_TOURS_FIXTURE_SUBJECT) deepEquals EXPECTED_GOLDEN_TOURS_PARSED_TICKET (D-05, D-06, D-08)', () => {
  assert.deepEqual(parseGoldenToursTicketText(GOLDEN_TOURS_VOUCHER_TEXT, GOLDEN_TOURS_FIXTURE_SUBJECT), EXPECTED_GOLDEN_TOURS_PARSED_TICKET);
});

test('quick-261120-ue1: calling parseGoldenToursTicketText with NO second argument, or with a subject carrying no "Ref:" token, gives every field identical except the description, which omits the confirmation-ref paragraph entirely -- never throws on a missing/unrecognized subject (D-06, D-08)', () => {
  const withoutSubject = parseGoldenToursTicketText(GOLDEN_TOURS_VOUCHER_TEXT);
  const withUnrelatedSubject = parseGoldenToursTicketText(GOLDEN_TOURS_VOUCHER_TEXT, 'an unrelated subject with no Ref token at all');

  const expectedWithoutConfirmationRef = Object.assign({}, EXPECTED_GOLDEN_TOURS_PARSED_TICKET, {
    description: ['Option: London Departures', 'Tickets: 2x Adults', 'Order reference: Y4JKTVB1'].join('\n\n'),
  });

  assert.deepEqual(withoutSubject, expectedWithoutConfirmationRef);
  assert.deepEqual(withUnrelatedSubject, expectedWithoutConfirmationRef);
});

test('quick-261120-ue1: buildTicketCalendarEventResource(EXPECTED_GOLDEN_TOURS_PARSED_TICKET, "Europe/London", [<the one attachment>]) deepEquals EXPECTED_GOLDEN_TOURS_RESOURCE (D-07)', () => {
  const built = buildTicketCalendarEventResource(EXPECTED_GOLDEN_TOURS_PARSED_TICKET, 'Europe/London', [GOLDEN_TOURS_EXPECTED_ATTACHMENT]);
  assert.deepEqual(built, EXPECTED_GOLDEN_TOURS_RESOURCE);
});

test('quick-261120-ue1: parseEnigooTicketText(REAL_ENIGOO_TICKET_TEXT, "unrelated second argument") deepEquals parseEnigooTicketText(REAL_ENIGOO_TICKET_TEXT) -- the PDF/OCR PARSER CONTRACT\'s new second argument is inert for the pre-existing portal (D-06)', () => {
  assert.deepEqual(parseEnigooTicketText(REAL_ENIGOO_TICKET_TEXT, 'unrelated second argument'), parseEnigooTicketText(REAL_ENIGOO_TICKET_TEXT));
});

// --- REGISTRY WIRING AND ABSENCE (D-01, D-02, D-03) -------------------------

test('quick-261120-ue1: TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL["assistant@curatedplanet.com"] === parseGoldenToursTicketText, and no other registry carries this sender (D-01, D-09)', () => {
  assert.strictEqual(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL['assistant@curatedplanet.com'], parseGoldenToursTicketText);

  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL, 'assistant@curatedplanet.com'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL, 'assistant@curatedplanet.com'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL, 'assistant@curatedplanet.com'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL, 'assistant@curatedplanet.com'), false);
  assert.equal(TICKET_ICS_MODE_SENDERS.indexOf('assistant@curatedplanet.com'), -1);
});

// --- CONFIG (D-07) -----------------------------------------------------------

test('quick-261120-ue1: TICKETING_PORTALS_ACTION.config.ticketingPortals[9] deepEquals the shipped Golden Tours entry, and resolveTicketingCalendarId falls back to the passed default for it (D-07)', () => {
  const tenthPortal = TICKETING_PORTALS_ACTION.config.ticketingPortals[9];
  assert.deepEqual(tenthPortal, { identifyingEmail: 'assistant@curatedplanet.com', calendarId: null, insertPdfIntoEvent: true });
  assert.equal(resolveTicketingCalendarId(tenthPortal, 'DEFAULT_CAL'), 'DEFAULT_CAL');
});

// =============================================================================
// quick-261120-ue1 Task 2 (expansion): required-anchor throws, optional-field
// graceful degradation, meridiem/case/weekday edge cases
// =============================================================================
//
// Every derived variant below is built via a targeted string replace/removal
// on GOLDEN_TOURS_VOUCHER_TEXT -- never a second hand-typed fixture --
// mirroring the DERIVED-constant naming style already used for
// WebTicket.cz/GoOut (WEBTICKET_DERIVED_ICS_LATER_DTEND_TEXT,
// GOOUT_DERIVED_ROLLOVER_HTML). UPDATED by debug/golden-tours-no-event:
// these now target GOLDEN_TOURS_VOUCHER_TEXT's REAL-OCR scrambled line
// structure (see its own updated FIXTURE PROVENANCE comment above), not
// the old reconstructed one -- each `.replace()` targets the EXACT
// literal substring that carries that field's label and/or value in the
// real text's own layout, which is why some of these no longer remove a
// single clean "Label: value\n" line.

const GOLDEN_TOURS_DERIVED_NO_ORDER_REFERENCE = GOLDEN_TOURS_VOUCHER_TEXT.replace('Order\nReference Y4JKTVB1\n', '');
const GOLDEN_TOURS_DERIVED_NO_PRODUCT = GOLDEN_TOURS_VOUCHER_TEXT.replace(
  'Product:\nHarry Potter Warner Bros. Studio Tour London with Transport\n',
  ''
);
// Removes ONLY the "Meeting Point:" literal from the real text's adjacent
// "Meeting Point: Meeting Time:" label run -- "Meeting Time:" (and the
// shared value line after it) is left untouched, so this isolates the
// Meeting Point anchor exactly.
const GOLDEN_TOURS_DERIVED_NO_MEETING_POINT = GOLDEN_TOURS_VOUCHER_TEXT.replace('Meeting Point: Meeting Time:', 'Meeting Time:');
// Removes ONLY the "Meeting Time:" literal from that same label run,
// leaving "Meeting Point:" (and the shared value line) untouched -- the
// mirror image of _NO_MEETING_POINT above.
const GOLDEN_TOURS_DERIVED_NO_MEETING_TIME = GOLDEN_TOURS_VOUCHER_TEXT.replace('Meeting Point: Meeting Time:', 'Meeting Point:');
// Removes ONLY the "Travel Date:" literal from the real text's
// values-before-labels row ("...Tue 05 Jan, 2027 Name: Travel Date:"),
// leaving the date-shaped VALUE and the "Name:" label both still present
// -- proves the parser requires the field's OWN label, not merely a
// coincidentally-shaped nearby value.
const GOLDEN_TOURS_DERIVED_NO_TRAVEL_DATE = GOLDEN_TOURS_VOUCHER_TEXT.replace(
  'Petr Dvořák Tue 05 Jan, 2027 Name: Travel Date:',
  'Petr Dvořák Tue 05 Jan, 2027 Name:'
);
const GOLDEN_TOURS_DERIVED_BAD_MONTH = GOLDEN_TOURS_VOUCHER_TEXT.replace('Jan', 'Xxx');
// Both Option and Tickets sit on the SAME real-text line ("Option: London
// Departures Tickets: 2x Adults") -- removing both together (rather than
// two separate single-field replaces) is the real-shaped equivalent of
// the old fixture's two-line removal.
const GOLDEN_TOURS_DERIVED_NO_OPTION_TICKETS = GOLDEN_TOURS_VOUCHER_TEXT.replace('Option: London Departures Tickets: 2x Adults\n', '');
const GOLDEN_TOURS_DERIVED_LOWERCASE_MONTH = GOLDEN_TOURS_VOUCHER_TEXT.replace('Jan', 'jan');
const GOLDEN_TOURS_DERIVED_DEC = GOLDEN_TOURS_VOUCHER_TEXT.replace('Jan', 'Dec');
const GOLDEN_TOURS_DERIVED_NOON = GOLDEN_TOURS_VOUCHER_TEXT.replace('09:40 AM', '12:00 PM');
const GOLDEN_TOURS_DERIVED_MIDNIGHT = GOLDEN_TOURS_VOUCHER_TEXT.replace('09:40 AM', '12:00 AM');
const GOLDEN_TOURS_DERIVED_OUT_OF_RANGE_HOUR = GOLDEN_TOURS_VOUCHER_TEXT.replace('09:40 AM', '13:40 AM');
const GOLDEN_TOURS_DERIVED_NO_WEEKDAY_PREFIX = GOLDEN_TOURS_VOUCHER_TEXT.replace('Tue 05 Jan, 2027', '05 Jan, 2027');

// GOLDEN_TOURS_DERIVED_TRAVEL_DATE_MISSING_WITH_FOOTER_DECOY
// (debug/golden-tours-no-event, BOUNDARY): the real Travel Date VALUE is
// replaced with a non-date placeholder ("TBC") -- the "Travel Date:" and
// "Name:" labels are both still present, same as the real voucher -- and a
// coincidentally date-shaped decoy ("15 Feb, 2099") is injected into the
// footer boilerplate, which sits AFTER this voucher's own "Product:"
// anchor. Proves Travel Date's nearest-match search is actually BOUNDED to
// the text before "Product:", not merely "nearest in the whole document":
// an unbounded search would find the decoy (the only remaining date-shaped
// text anywhere) and silently fabricate a WRONG travel date instead of
// throwing.
const GOLDEN_TOURS_DERIVED_TRAVEL_DATE_MISSING_WITH_FOOTER_DECOY = GOLDEN_TOURS_VOUCHER_TEXT.replace('Tue 05 Jan, 2027', 'TBC').replace(
  'Additional information and instructions',
  'Additional information and instructions (seen on 15 Feb, 2099 at the depot)'
);

// GOLDEN_TOURS_DERIVED_MEETING_POINT_VALUE_EMPTY (debug/golden-tours-
// no-event, BOUNDARY): the "Meeting Point:" label and the "Meeting Time:"
// value are both still present -- but the location's own free text
// (everything between them in the real text's shared value line) is
// removed, leaving NOTHING for the carve-and-strip derivation to find once
// "Meeting Time:" and its own resolved value are stripped out of the
// scope. Exercises the EMPTY-location throw specifically (both labels
// present, value genuinely blank), distinct from _NO_MEETING_POINT (label
// itself absent) above.
const GOLDEN_TOURS_DERIVED_MEETING_POINT_VALUE_EMPTY = GOLDEN_TOURS_VOUCHER_TEXT.replace(
  'Golden Tours Visitor Centre Baker Street, Marylebone Road, London, UK 09:40 AM Product Code: WB',
  '09:40 AM Product Code: WB'
);

const GOLDEN_TOURS_SUBJECT_NO_REF = 'Your Golden Tours booking is confirmed';

function assertGoldenToursThrows(derivedText, messagePattern) {
  assert.throws(
    () => parseGoldenToursTicketText(derivedText),
    (err) => {
      assert.match(err.message, messagePattern);
      assert.ok(err.message.indexOf(derivedText) !== -1, 'the thrown error must append the COMPLETE raw voucher text');
      return true;
    }
  );
}

// --- REQUIRED-ANCHOR THROWS (D-08) -------------------------------------------

test('quick-261120-ue1: _NO_ORDER_REFERENCE throws, naming the missing Order Reference, full raw text in the message (D-08)', () => {
  assertGoldenToursThrows(GOLDEN_TOURS_DERIVED_NO_ORDER_REFERENCE, /Order Reference/);
});

test('quick-261120-ue1: _NO_PRODUCT throws (D-08)', () => {
  assertGoldenToursThrows(GOLDEN_TOURS_DERIVED_NO_PRODUCT, /Product/);
});

test('quick-261120-ue1: _NO_MEETING_POINT throws (D-08)', () => {
  assertGoldenToursThrows(GOLDEN_TOURS_DERIVED_NO_MEETING_POINT, /Meeting Point/);
});

test('debug/golden-tours-no-event: BOUNDARY -- Meeting Point throws when both labels are present but the location\'s own free text is genuinely empty once Meeting Time\'s label and value are stripped out of the shared scope (distinct from the label-missing case above)', () => {
  assertGoldenToursThrows(GOLDEN_TOURS_DERIVED_MEETING_POINT_VALUE_EMPTY, /Meeting Point/);
});

test('quick-261120-ue1: _NO_TRAVEL_DATE throws (D-08)', () => {
  assertGoldenToursThrows(GOLDEN_TOURS_DERIVED_NO_TRAVEL_DATE, /Travel Date/);
});

test('debug/golden-tours-no-event: BOUNDARY -- Travel Date throws rather than fabricating a value from a coincidentally date-shaped decoy in the footer boilerplate, which sits AFTER this voucher\'s own "Product:" anchor (proves the nearest-match search is scope-BOUNDED, not merely nearest-in-the-whole-document)', () => {
  assertGoldenToursThrows(GOLDEN_TOURS_DERIVED_TRAVEL_DATE_MISSING_WITH_FOOTER_DECOY, /Travel Date/);
});

test('quick-261120-ue1: _NO_MEETING_TIME throws (D-08)', () => {
  assertGoldenToursThrows(GOLDEN_TOURS_DERIVED_NO_MEETING_TIME, /Meeting Time/);
});

test('quick-261120-ue1: _BAD_MONTH ("Jan" -> "Xxx") throws, naming the unrecognized month abbreviation (D-08)', () => {
  assertGoldenToursThrows(GOLDEN_TOURS_DERIVED_BAD_MONTH, /unrecognized month abbreviation "Xxx"/);
});

// --- OPTIONAL-FIELD GRACEFUL DEGRADATION (D-06, D-08) -----------------------

test('quick-261120-ue1: _NO_OPTION_TICKETS parses fine; its description has exactly two paragraphs (Order reference, then the confirmation ref) (D-08)', () => {
  const parsed = parseGoldenToursTicketText(GOLDEN_TOURS_DERIVED_NO_OPTION_TICKETS, GOLDEN_TOURS_FIXTURE_SUBJECT);
  assert.equal(
    parsed.description,
    ['Order reference: Y4JKTVB1', 'Golden Tours confirmation ref (for your own inbox search): QGXW94GF'].join('\n\n')
  );
  assert.equal(parsed.eventName, EXPECTED_GOLDEN_TOURS_PARSED_TICKET.eventName);
  assert.equal(parsed.location, EXPECTED_GOLDEN_TOURS_PARSED_TICKET.location);
});

test('quick-261120-ue1: GOLDEN_TOURS_SUBJECT_NO_REF (no "Ref:" token) parses fine; its description omits the confirmation-ref paragraph entirely, with no trailing "\\n\\n" artifact (D-06)', () => {
  const parsed = parseGoldenToursTicketText(GOLDEN_TOURS_VOUCHER_TEXT, GOLDEN_TOURS_SUBJECT_NO_REF);
  assert.equal(parsed.description, ['Option: London Departures', 'Tickets: 2x Adults', 'Order reference: Y4JKTVB1'].join('\n\n'));
  assert.equal(parsed.description.endsWith('\n\n'), false);
});

// --- MERIDIEM/CASE/WEEKDAY EDGE CASES ---------------------------------------

test('quick-261120-ue1: _NOON ("09:40 AM" -> "12:00 PM") gives hour 12', () => {
  assert.equal(parseGoldenToursTicketText(GOLDEN_TOURS_DERIVED_NOON).hour, 12);
});

test('quick-261120-ue1: _MIDNIGHT ("09:40 AM" -> "12:00 AM") gives hour 0', () => {
  assert.equal(parseGoldenToursTicketText(GOLDEN_TOURS_DERIVED_MIDNIGHT).hour, 0);
});

test('quick-261120-ue1: _OUT_OF_RANGE_HOUR ("09:40 AM" -> "13:40 AM") throws, naming the 1-12 range', () => {
  assertGoldenToursThrows(GOLDEN_TOURS_DERIVED_OUT_OF_RANGE_HOUR, /Hour out of range \(1-12\)/);
});

test('quick-261120-ue1: _LOWERCASE_MONTH ("Jan" -> "jan") parses correctly, month still 0', () => {
  assert.equal(parseGoldenToursTicketText(GOLDEN_TOURS_DERIVED_LOWERCASE_MONTH).month, 0);
});

test('quick-261120-ue1: _DEC ("Jan" -> "Dec") parses correctly, month is 11', () => {
  assert.equal(parseGoldenToursTicketText(GOLDEN_TOURS_DERIVED_DEC).month, 11);
});

test('quick-261120-ue1: _NO_WEEKDAY_PREFIX ("Tue 05 Jan, 2027" -> "05 Jan, 2027") parses identically to the unmodified fixture', () => {
  const parsed = parseGoldenToursTicketText(GOLDEN_TOURS_DERIVED_NO_WEEKDAY_PREFIX, GOLDEN_TOURS_FIXTURE_SUBJECT);
  assert.deepEqual(parsed, EXPECTED_GOLDEN_TOURS_PARSED_TICKET);
});

// =============================================================================
// debug/golden-tours-no-event (round 2): the real Google Drive OCR output
// scrambles this voucher's reading order; the parser must handle BOTH that
// scrambled ordering AND the original direct ordering with the SAME code
// =============================================================================
//
// THE REAL INCIDENT: round 1's fix (a configured-but-unhandled sender now
// fails loudly) worked exactly as designed and surfaced the REAL bug: once
// the live code was up to date, parseGoldenToursTicketText itself could not
// parse the REAL Google Drive OCR output for this voucher -- the pre-live
// fixture above (GOLDEN_TOURS_VOUCHER_TEXT) was a RECONSTRUCTION that
// guessed a reading order the real OCR does not produce. See this fixture's
// own updated FIXTURE PROVENANCE comment, and parseGoldenToursTicketText's
// own class-level doc in src/07-action-ticketing-portals.js, for the full
// mechanism.

// GOLDEN_TOURS_DATE_PATTERN_FOR_TEST -- a TEST-LOCAL regex, shape-identical
// to src/07-action-ticketing-portals.js's own (non-exported)
// GOLDEN_TOURS_DATE_PATTERN, used only to exercise
// goldenToursFindValueNearestLabel's own generic nearest-by-distance
// behavior directly, decoupled from the production date shape's own
// identity (the helper itself is shape-agnostic; it is tested here as
// such).
const GOLDEN_TOURS_DATE_PATTERN_FOR_TEST = /(?:[A-Za-z]+\s+)?(\d{1,2})\s+([A-Za-z]+),?\s*(\d{4})/g;

test('debug/golden-tours-no-event: GOLDEN_TOURS_CLEAN_VOUCHER_TEXT (the ORIGINAL direct-order reconstruction, kept as a named hardening fixture) still parses to the same fields as the real scrambled text -- the fix does not regress the simpler ordering', () => {
  const parsed = parseGoldenToursTicketText(GOLDEN_TOURS_CLEAN_VOUCHER_TEXT);
  assert.equal(parsed.eventName, EXPECTED_GOLDEN_TOURS_PARSED_TICKET.eventName);
  assert.equal(parsed.location, EXPECTED_GOLDEN_TOURS_PARSED_TICKET.location);
  assert.equal(parsed.year, EXPECTED_GOLDEN_TOURS_PARSED_TICKET.year);
  assert.equal(parsed.month, EXPECTED_GOLDEN_TOURS_PARSED_TICKET.month);
  assert.equal(parsed.day, EXPECTED_GOLDEN_TOURS_PARSED_TICKET.day);
  assert.equal(parsed.hour, EXPECTED_GOLDEN_TOURS_PARSED_TICKET.hour);
  assert.equal(parsed.minute, EXPECTED_GOLDEN_TOURS_PARSED_TICKET.minute);
  assert.equal(parsed.ticketIdentifier, EXPECTED_GOLDEN_TOURS_PARSED_TICKET.ticketIdentifier);
});

test('debug/golden-tours-no-event: goldenToursFindValueNearestLabel returns null when the label is entirely absent, even though a value-shaped candidate exists', () => {
  assert.equal(goldenToursFindValueNearestLabel('05 Jan, 2027 is the date', 'Travel Date:', GOLDEN_TOURS_DATE_PATTERN_FOR_TEST), null);
});

test('debug/golden-tours-no-event: goldenToursFindValueNearestLabel returns null when the label is present but no value-shaped candidate exists anywhere', () => {
  assert.equal(goldenToursFindValueNearestLabel('Travel Date: unknown', 'Travel Date:', GOLDEN_TOURS_DATE_PATTERN_FOR_TEST), null);
});

test('debug/golden-tours-no-event: goldenToursFindValueNearestLabel picks the NEAREST candidate, not the first or the last, when more than one value-shaped match exists (boundary neighbor: two equally-plausible candidates at different distances)', () => {
  // "01 Feb, 2020" sits far BEFORE the label; "03 Mar, 2021" sits
  // immediately AFTER it -- the nearer one must win even though the
  // farther one occurs first in the string.
  const text = '01 Feb, 2020 ... some filler text well before the label ... Travel Date: 03 Mar, 2021';
  const match = goldenToursFindValueNearestLabel(text, 'Travel Date:', GOLDEN_TOURS_DATE_PATTERN_FOR_TEST);
  assert.equal(match[1], '03');
  assert.equal(match[2], 'Mar');
  assert.equal(match[3], '2021');
});

test('debug/golden-tours-no-event: goldenToursFindValueNearestLabel picks a candidate BEFORE the label when it is nearer than any candidate after it (the real Travel Date row\'s own shape)', () => {
  const text = 'Tue 05 Jan, 2027 Name: Travel Date:';
  const match = goldenToursFindValueNearestLabel(text, 'Travel Date:', GOLDEN_TOURS_DATE_PATTERN_FOR_TEST);
  assert.equal(match[1], '05');
  assert.equal(match[2], 'Jan');
  assert.equal(match[3], '2027');
});

// --- JSDOC COMPLETENESS ------------------------------------------------------
//
// Both files' class-level JSDoc and the new banner/getter-comment
// paragraphs specified in Task 1's GREEN step are present, at the
// prior-provider level of detail -- grepped for a few of their key phrases,
// not just function existence.

const GOLDEN_TOURS_ACTION_FILE_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', '07-action-ticketing-portals.js'), 'utf8');
const GOLDEN_TOURS_CFG_FILE_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', '07-action-cfg-ticketing-portals.js'), 'utf8');

test('quick-261120-ue1: the action file\'s class-level "Three processing modes" doc names Golden Tours as the second PDF/OCR-sourced portal and the contract extension', () => {
  assert.ok(GOLDEN_TOURS_ACTION_FILE_SOURCE.indexOf('Golden Tours, assistant@curatedplanet.com) exists') !== -1);
});

test('quick-261120-ue1: the action file\'s DEDUP SAFETY NET doc names Golden Tours\' identifier as the voucher\'s own Order Reference, never curatedplanet.com\'s own reference', () => {
  assert.ok(GOLDEN_TOURS_ACTION_FILE_SOURCE.indexOf("Golden\r\n * Tours' (quick-261120-ue1) identifier is the voucher PDF's OWN") !== -1);
});

test('quick-261120-ue1: resolveTicketProcessingJobs\'s own JSDoc documents the new "message" key on \'pdf\'-mode jobs as the PDF/OCR PARSER CONTRACT\'s first extension (D-06)', () => {
  assert.ok(GOLDEN_TOURS_ACTION_FILE_SOURCE.indexOf("mode: 'pdf', attachment, portal, message") !== -1);
  assert.ok(GOLDEN_TOURS_ACTION_FILE_SOURCE.indexOf('D-06 — the FIRST\r\n *     extension of the PDF/OCR PARSER CONTRACT') !== -1);
});

test('quick-261120-ue1: processTicketPdfAttachment\'s own JSDoc documents the new "message" parameter and confirms it is inert for enigoo.cz', () => {
  assert.ok(GOLDEN_TOURS_ACTION_FILE_SOURCE.indexOf("inert for\r\n * enigoo.cz's one-argument parseEnigooTicketText") !== -1);
});

test('quick-261120-ue1: the config file documents the TENTH portal, the SECOND PDF/OCR-sourced mode, and the D-09 no-content-detector rationale at the WebTicket.cz/GoOut level of detail (updated quick-261225-jck: seeds TWELVE entries)', () => {
  assert.ok(GOLDEN_TOURS_CFG_FILE_SOURCE.indexOf('The shipped default seeds TWELVE entries') !== -1);
  assert.ok(GOLDEN_TOURS_CFG_FILE_SOURCE.indexOf('GOLDEN TOURS (assistant@curatedplanet.com, quick-261120-ue1): PDF/OCR-') !== -1);
  assert.ok(
    GOLDEN_TOURS_CFG_FILE_SOURCE.indexOf('NO content detector is registered for this sender') !== -1 ||
      GOLDEN_TOURS_CFG_FILE_SOURCE.indexOf('NO content detector is registered\n  // for this sender') !== -1
  );
});

// --- FULL REGRESSION (baseline 1084 plus every test from both tasks) -------
//
// Covered by the overall suite run (node --test test/*.test.js), not a
// dedicated test here -- see this plan's own <verify> block.

// =============================================================================
// debug/golden-tours-no-event: a sender that matches a CONFIGURED portal but
// has NO processing mode in the RUNNING code must fail LOUDLY
// =============================================================================
//
// THE INCIDENT: the owner added the Golden Tours entry to the live
// 07-action-ticketing-portals-TICKETING_PORTALS Script Property and
// reprocessed the real confirmation. The live Apps Script project had never
// been clasp-pushed past the GoOut work, so the code it was RUNNING had no
// handler for assistant@curatedplanet.com at all. The portal resolved,
// matched none of the three processing-mode registries, produced zero jobs,
// appliesTo returned false -- and processEmails labeled the thread processed:
// no event, no failed label, no notification.
//
// Script Properties take effect instantly; code changes only on a manual
// clasp push. "Config ahead of code" is therefore a structurally reachable
// state, and it is a deployment/config ERROR -- never "not applicable".
// "Not applicable" (a registered portal's mail that simply is not a ticket)
// stays silent, exactly as before; the boundary tests below pin both sides.

const { dispatchActions } = require('../src/03-action-management.js');
const {
  ticketingExtractEmailAddress: unhandledPortalExtractEmailAddress,
  ticketingPortalHasProcessingMode,
  findUnhandledTicketingPortalSenders,
  // debug/golden-tours-no-event (round 2): the real-OCR scrambled-reading-
  // order fix's own shared helper.
  goldenToursFindValueNearestLabel,
} = require('../src/07-action-ticketing-portals.js');

const UNHANDLED_PORTAL_SENDER = 'tickets@unsupported-portal.example';
const UNHANDLED_PORTAL_FROM = '"Unsupported Portal" <tickets@unsupported-portal.example>';
const SECOND_UNHANDLED_PORTAL_SENDER = 'orders@another-unsupported.example';
const GOLDEN_TOURS_SENDER = 'assistant@curatedplanet.com';

function unhandledPortalThread(messages) {
  return {
    getId: function () {
      return 'thread-unhandled-portal';
    },
    getMessages: function () {
      return messages;
    },
  };
}

function countOccurrences(haystack, needle) {
  return haystack.split(needle).length - 1;
}

// withLiveTicketingPortalsSetting -- injects a fake PropertiesService whose
// ONLY stored value is the 07-action-ticketing-portals-TICKETING_PORTALS JSON
// (exactly the shape of an owner's live Script Properties override), plus a
// capturing notifyOwnerOfFailure stub for dispatchActions (it lives in
// src/02-main.js; under GAS every file shares one global scope). Every other
// setting reads as unset, so enabled/notifyOnFailure take their code defaults
// (both true). Restores both globals afterwards.
function withLiveTicketingPortalsSetting(portals, fn) {
  const saved = {};
  ['PropertiesService', 'notifyOwnerOfFailure'].forEach(function (key) {
    saved[key] = { had: Object.prototype.hasOwnProperty.call(global, key), value: global[key] };
  });

  const store = { '07-action-ticketing-portals-TICKETING_PORTALS': JSON.stringify(portals) };
  const notifications = [];

  global.PropertiesService = {
    getScriptProperties: function () {
      return {
        getProperty: function (key) {
          return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
        },
      };
    },
  };
  global.notifyOwnerOfFailure = function (actionName, thread, error) {
    notifications.push({ actionName: actionName, thread: thread, error: error });
  };

  try {
    return fn(notifications);
  } finally {
    Object.keys(saved).forEach(function (key) {
      if (saved[key].had) {
        global[key] = saved[key].value;
      } else {
        delete global[key];
      }
    });
  }
}

// withGoldenToursHandlerRemoved -- reproduces the incident's STALE DEPLOY:
// the running code has no Golden Tours handler. Removes the key from the
// real, shared registry object for the duration of `fn` only.
function withGoldenToursHandlerRemoved(fn) {
  const savedParser = TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL[GOLDEN_TOURS_SENDER];
  delete TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL[GOLDEN_TOURS_SENDER];
  try {
    return fn();
  } finally {
    TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL[GOLDEN_TOURS_SENDER] = savedParser;
  }
}

test('debug/golden-tours-no-event: THE INCIDENT -- Golden Tours configured live while the running code has no handler for it: dispatch reports a failure naming the sender and notifies the owner, never a silent success', () => {
  withGoldenToursHandlerRemoved(function () {
    withLiveTicketingPortalsSetting(
      [{ identifyingEmail: GOLDEN_TOURS_SENDER, calendarId: 'owner-calendar@group.calendar.google.com', insertPdfIntoEvent: true }],
      function (notifications) {
        const thread = unhandledPortalThread([goldenToursRealShapedMessage()]);
        const result = dispatchActions(thread, [TICKETING_PORTALS_ACTION]);

        assert.equal(result.hadError, true);
        assert.equal(result.errors.length, 1);
        assert.equal(result.errors[0].action, 'ticketing-portals');
        assert.match(result.errors[0].error, /assistant@curatedplanet\.com/);
        assert.match(result.errors[0].error, /clasp push/);
        assert.equal(notifications.length, 1);
        assert.equal(notifications[0].actionName, 'ticketing-portals');
        assert.strictEqual(notifications[0].thread, thread);
      }
    );
  });
});

test('debug/golden-tours-no-event: a configured sender with no registered processing mode -- appliesTo claims the thread and run throws a descriptive error naming the sender', () => {
  withLiveTicketingPortalsSetting([{ identifyingEmail: UNHANDLED_PORTAL_SENDER, calendarId: null, insertPdfIntoEvent: false }], function () {
    const thread = unhandledPortalThread([fakeMessage(UNHANDLED_PORTAL_FROM, [fakeAttachment('tickets.pdf', 'application/pdf')], 'Your tickets')]);

    assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true);
    assert.throws(
      function () {
        TICKETING_PORTALS_ACTION.run(thread);
      },
      function (err) {
        return (
          err instanceof Error &&
          err.message.indexOf(UNHANDLED_PORTAL_SENDER) !== -1 &&
          /no processing mode/i.test(err.message) &&
          /clasp push/.test(err.message)
        );
      }
    );
  });
});

test('debug/golden-tours-no-event: BOUNDARY -- the unhandled-sender error does not depend on the message content (no attachments, empty body still fails loudly)', () => {
  withLiveTicketingPortalsSetting([{ identifyingEmail: UNHANDLED_PORTAL_SENDER, calendarId: null, insertPdfIntoEvent: false }], function () {
    const thread = unhandledPortalThread([fakeMessage(UNHANDLED_PORTAL_FROM, [], '')]);

    assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true);
    assert.throws(function () {
      TICKETING_PORTALS_ACTION.run(thread);
    }, /tickets@unsupported-portal\.example/);
  });
});

test('debug/golden-tours-no-event: BOUNDARY -- NOT APPLICABLE STAYS SILENT: a REGISTERED portal (Golden Tours) whose message carries no qualifying PDF is still skipped with no error and no notification', () => {
  withLiveTicketingPortalsSetting(
    [{ identifyingEmail: GOLDEN_TOURS_SENDER, calendarId: 'owner-calendar@group.calendar.google.com', insertPdfIntoEvent: true }],
    function (notifications) {
      const thread = unhandledPortalThread([goldenToursRealShapedMessage({ attachments: [fakeAttachment('logo.png', 'image/png')] })]);

      assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), false);
      assert.doesNotThrow(function () {
        TICKETING_PORTALS_ACTION.run(thread);
      });
      const result = dispatchActions(thread, [TICKETING_PORTALS_ACTION]);
      assert.equal(result.hadError, false);
      assert.equal(notifications.length, 0);
    }
  );
});

test('debug/golden-tours-no-event: BOUNDARY -- a sender that matches NO configured portal is still skipped silently, even when an unhandled portal IS configured', () => {
  withLiveTicketingPortalsSetting([{ identifyingEmail: UNHANDLED_PORTAL_SENDER, calendarId: null, insertPdfIntoEvent: false }], function (notifications) {
    const thread = unhandledPortalThread([fakeMessage('Newsletter <newsletter@random.example>', [fakeAttachment('flyer.pdf', 'application/pdf')], 'Hi')]);

    assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), false);
    assert.doesNotThrow(function () {
      TICKETING_PORTALS_ACTION.run(thread);
    });
    assert.equal(dispatchActions(thread, [TICKETING_PORTALS_ACTION]).hadError, false);
    assert.equal(notifications.length, 0);
  });
});

test('debug/golden-tours-no-event: BOUNDARY -- matching is case-insensitive and display-name tolerant on BOTH sides, and a sender repeated across messages is named exactly once', () => {
  withLiveTicketingPortalsSetting([{ identifyingEmail: ' Tickets@Unsupported-Portal.EXAMPLE ', calendarId: null, insertPdfIntoEvent: false }], function () {
    const thread = unhandledPortalThread([
      fakeMessage('"Unsupported" <TICKETS@unsupported-portal.example>', [], ''),
      fakeMessage('Newsletter <newsletter@random.example>', [], ''),
      fakeMessage('tickets@UNSUPPORTED-portal.example', [], ''),
    ]);

    assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true);
    let caught = null;
    try {
      TICKETING_PORTALS_ACTION.run(thread);
    } catch (err) {
      caught = err;
    }
    assert.ok(caught instanceof Error, 'run must throw');
    assert.equal(countOccurrences(caught.message, UNHANDLED_PORTAL_SENDER), 1);
    assert.equal(caught.message.indexOf('newsletter@random.example'), -1);
  });
});

test('debug/golden-tours-no-event: BOUNDARY -- two DIFFERENT unhandled configured senders on one thread are both named', () => {
  withLiveTicketingPortalsSetting(
    [
      { identifyingEmail: UNHANDLED_PORTAL_SENDER, calendarId: null, insertPdfIntoEvent: false },
      { identifyingEmail: SECOND_UNHANDLED_PORTAL_SENDER, calendarId: null, insertPdfIntoEvent: false },
    ],
    function () {
      const thread = unhandledPortalThread([fakeMessage(UNHANDLED_PORTAL_FROM, [], ''), fakeMessage(SECOND_UNHANDLED_PORTAL_SENDER, [], '')]);

      assert.throws(
        function () {
          TICKETING_PORTALS_ACTION.run(thread);
        },
        function (err) {
          return err.message.indexOf(UNHANDLED_PORTAL_SENDER) !== -1 && err.message.indexOf(SECOND_UNHANDLED_PORTAL_SENDER) !== -1;
        }
      );
    }
  );
});

test('debug/golden-tours-no-event: an unhandled sender never blocks a HANDLED job on the same thread -- the handled event is still created, THEN run throws', () => {
  withLiveTicketingPortalsSetting(
    [
      { identifyingEmail: 'vstupenky@ticketportal.cz', calendarId: null, insertPdfIntoEvent: true },
      { identifyingEmail: UNHANDLED_PORTAL_SENDER, calendarId: null, insertPdfIntoEvent: false },
    ],
    function () {
      withTicketportalCzIcsRunGlobals(function (calls) {
        const thread = unhandledPortalThread([ticketportalCzRealShapedMessage(), fakeMessage(UNHANDLED_PORTAL_FROM, [], '')]);

        assert.throws(function () {
          TICKETING_PORTALS_ACTION.run(thread);
        }, /tickets@unsupported-portal\.example/);
        assert.equal(calls.inserted.length, 1);
        assert.equal(calls.inserted[0].resource.start.dateTime, '2026-10-19T19:00:00');
      });
    }
  );
});

test('debug/golden-tours-no-event: ticketingPortalHasProcessingMode is true for a sender in EACH of the three registries and false for an unregistered or empty key', () => {
  assert.equal(ticketingPortalHasProcessingMode('no-reply@enigoo.cz'), true);
  assert.equal(ticketingPortalHasProcessingMode(GOLDEN_TOURS_SENDER), true);
  assert.equal(ticketingPortalHasProcessingMode('rezervace@kinoart.cz'), true);
  assert.equal(ticketingPortalHasProcessingMode('vstupenky@ticketportal.cz'), true);
  assert.equal(ticketingPortalHasProcessingMode(UNHANDLED_PORTAL_SENDER), false);
  assert.equal(ticketingPortalHasProcessingMode(''), false);
});

test('debug/golden-tours-no-event: FIDELITY -- the guard fires exactly where resolveTicketProcessingJobs can never produce a job, whatever the message carries', () => {
  const portals = [{ identifyingEmail: UNHANDLED_PORTAL_SENDER, calendarId: null, insertPdfIntoEvent: false }];
  const everythingMessage = fakeMessage(
    UNHANDLED_PORTAL_FROM,
    [fakeAttachment('tickets.pdf', 'application/pdf'), fakeAttachment('event.ics', 'text/calendar')],
    'Order confirmed'
  );

  assert.deepEqual(resolveTicketProcessingJobs([everythingMessage], portals), []);
  assert.deepEqual(findUnhandledTicketingPortalSenders([everythingMessage], portals), [UNHANDLED_PORTAL_SENDER]);
  assert.deepEqual(findUnhandledTicketingPortalSenders([], portals), []);
  assert.deepEqual(findUnhandledTicketingPortalSenders(null, portals), []);
});

test('debug/golden-tours-no-event: INVARIANT -- every SHIPPED default TICKETING_PORTALS entry has a processing mode, so the guard can never fire on the shipped config', () => {
  const shippedPortals = TICKETING_PORTALS_ACTION.config.ticketingPortals;
  assert.ok(shippedPortals.length > 0);

  shippedPortals.forEach(function (portal) {
    const senderKey = unhandledPortalExtractEmailAddress(portal.identifyingEmail);
    assert.equal(ticketingPortalHasProcessingMode(senderKey), true, 'shipped portal has no processing mode: ' + senderKey);
  });

  const oneMessagePerShippedSender = shippedPortals.map(function (portal) {
    return fakeMessage(portal.identifyingEmail, [], '');
  });
  assert.deepEqual(findUnhandledTicketingPortalSenders(oneMessagePerShippedSender, shippedPortals), []);
});

// =============================================================================
// quick-261210-w1v: Colosseum/NPÚ (vstupenky.npu@colosseum.eu), the ELEVENTH
// portal, the THIRD PDF/OCR-sourced one (after enigoo.cz and Golden Tours)
// =============================================================================
//
// MIME FACTS (real sample, decoded by the orchestrator and re-checked by the
// planner against the raw headers): `From: vstupenky.npu@colosseum.eu` (a
// bare address, no display name). The subject is the fixed, generic
// `Potvrzení nákupu` (RFC 2047), carrying no order number or venue.
// multipart/mixed with one text/html part (which PDF/OCR mode never reads --
// the body itself says "Toto není e-vstupenka. E-vstupenku naleznete v
// příloze.") plus THREE `application/pdf` parts, each a bare
// `Content-Disposition: attachment` with NO filename there -- names come
// only from each part's own `Content-Type` `name=` parameter:
// `name=Vstupenky.pdf` (plain ASCII, the real ticket), `name=Doklad.pdf`
// (plain ASCII, a tax receipt, NOT ticket data), and a THIRD name that is
// RFC 2047-encoded INSIDE a quoted `Content-Type` parameter (technically
// non-compliant) -- decoding to "Obchodní podmínky.pdf" (terms and
// conditions, NOT ticket data). GAS's own `getName()` may return that third
// name still undecoded, the same LIVE CAVEAT smsticket.cz's own finder
// documents.
//
// THE NEW PDF-MODE ADMISSION WRINKLE (D-03, D-04): this is the FIRST
// PDF/OCR-sourced portal that sends SEVERAL PDFs where only ONE is a ticket.
// `findColosseumNpuTicketPdfAttachments` runs BEFORE any Drive upload/OCR:
// its PRIMARY rule positively selects every PDF whose lowercased name
// contains "vstupenk" (so the ticket is selected by what it clearly IS, not
// by excluding what the receipt/terms names happen to look like -- the
// terms PDF's name may reach `getName()` still RFC 2047-encoded, and a
// pure deny-list could be defeated by that). Only when NO PDF matches that
// positive rule does a FALLBACK deny-list (excluding names matching
// /doklad|obchodn/i) admit whatever remains, so a renamed ticket is still
// processed rather than silently dropped -- the opposite cost asymmetry
// from GoOut's own "no fallback" rule (see D-04 in the plan). Both
// `resolveTicketProcessingJobs`'s 'pdf' branch AND `appliesTo` condition
// (a) now call the SAME shared `findTicketPdfModeAttachments(message,
// senderKey)` helper, so the two gates can never disagree -- the exact
// reasoning already proven by `ticketBodyLooksProcessable`.
//
// DEDUP (D-05): `ticketIdentifier` is the ticket's own printed QR code
// number -- the FIRST standalone run of 10 or more digits (no digit
// directly before or after). This excludes the 8-digit IČO/receipt numbers
// entirely, and is never the e-shop purchase number (body-only, never read
// by this parser) and never the tax receipt's own number.
//
// VISIT VS. ISSUE (D-06): the ticket carries TWO `DD.MM.YYYY HH:MM`-shaped
// timestamps -- the VISIT (what the event needs) and the "Datum vystavení"
// ISSUE/purchase timestamp (what must never be mistaken for the visit). The
// issue occurrence is located by PROXIMITY to its own label
// ('Datum vystaven', an ASCII-safe prefix tolerating a missing colon or the
// diacritic í) via the EXISTING `goldenToursFindValueNearestLabel` (reused
// as-is, Golden Tours lesson 3: anchor by proximity to the field's own
// label, never by position relative to a DIFFERENT field). The visit is the
// first occurrence, in TEXT order, whose value differs from the issue's.
//
// VENUE/CIRCUIT HAVE NO LABELS (D-07): both are anchored to the VISIT
// match's own line. CIRCUIT is the trimmed text on that same line, before
// the match. VENUE is the nearest preceding non-empty line, skipping any
// line `colosseumNpuLineIsKnownNonVenue` recognizes as boilerplate (the
// ticket code, the "Kód nepřehýbejte!" notice, the ticket-type/price lines,
// the "Datum vystavení"/"Tisk Colosseum"/"Jazyk prohlídky"/"osvobozeno od
// DPH" lines, or a lone 2-letter uppercase token). VENUE is REQUIRED and
// throws if no qualifying preceding line exists -- including when the
// venue is merged onto the visit's own line (unobserved OCR shape): every
// OTHER preceding line in that case is itself boilerplate, so the search
// exhausts and throws rather than ever returning the ticket code or a
// boilerplate line as the venue.
//
// FIXTURE PROVENANCE (D-13): the three fixtures below are EXTRACTED, not
// reconstructed -- real `pdftotext` text-layer orderings of the real
// `Vstupenky.pdf` (default reading-order mode, `-layout`, and `-raw`/
// content-stream order), run by the planner. This is a real improvement on
// Golden Tours' own reconstructed fixture (debug/golden-tours-no-event), but
// these are STILL NOT Google Drive OCR output -- Drive's own line merges,
// diacritic handling, the "§" mapped to "$" in the PDF's own text layer, and
// spacing inside the 11-digit code may all differ live. This is flagged as a
// LIVE-VERIFICATION RISK in both source files' JSDoc, this header, and the
// SUMMARY. The owner's live check (Task 3's human-check) is the authority.
//
// GATE-ONLY REAL VALUES -- NEVER TYPE EITHER OF THESE LITERALLY INTO src/ OR
// test/ (D-14). A committed test must never type a real credential/PII value
// literally, not even inside a negative check or an explanatory comment,
// since push-public.bat copies test/*.test.js verbatim into the public
// GitHub repo. The two gate-only real values (the ticket's own real printed
// QR code number, the entry credential; and the buyer's real full name) are
// recorded ONLY in this plan's own gitignored `.planning/quick/` directory,
// never here. Below, only the FICTIONAL, shape-identical substitutes D-14
// establishes are typed: `10051926388` (the QR code number, replacing the
// real 11-digit value) and `Dvořák Petr` (the buyer's name in the negative
// Doklad fixture, the SAME existing fictional name already used by every
// prior portal's own credential/PII substitution in this file).

// Fixture A (PRIMARY), pdftotext default reading-order mode -- note the two
// merged lines (circuit/visit-date-time/language all on one line).
const COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER = [
  'Lysice',
  'I. Reprezentační prostory 30.12.2026 10:00 Jazyk prohlídky CZ',
  '10051926388',
  'Kód nepřehýbejte!',
  'Základní 2 os.',
  '440 Kč',
  'Vstupné je osvobozeno od DPH podle $ 61 e) zákona č. 235/2004 Sb.',
  'Datum vystavení: 10.12.2026 22:35 Tisk Colosseum',
].join('\n');

// Fixture B, pdftotext -layout mode -- leading spaces and empty lines kept
// exactly as extracted.
const COLOSSEUM_NPU_TICKET_TEXT_LAYOUT = [
  '               Lysice',
  '',
  '   I. Reprezentační prostory 30.12.2026 10:00',
  '                   Jazyk prohlídky CZ',
  '',
  '                             10051926388',
  '',
  '                                  Kód nepřehýbejte!',
  '',
  '                        Základní 2 os.',
  '',
  '                            440 Kč',
  '',
  'Vstupné je osvobozeno od DPH podle $ 61 e) zákona č. 235/2004 Sb.',
  '',
  '                      Datum vystavení: 10.12.2026 22:35',
  '                                    Tisk Colosseum',
].join('\n');

// Fixture C, pdftotext -raw mode -- the PDF's own content-stream order,
// heavily scrambled: the language VALUE comes BEFORE its own label, and the
// footer comes first.
const COLOSSEUM_NPU_TICKET_TEXT_CONTENT_STREAM = [
  'Tisk Colosseum',
  'Kód nepřehýbejte!',
  '10051926388',
  'Lysice',
  'I. Reprezentační prostory 30.12.2026 10:00',
  '440 Kč',
  'Základní 2 os.',
  'Vstupné je osvobozeno od DPH podle $ 61 e) zákona č. 235/2004 Sb.',
  'Datum vystavení: 10.12.2026 22:35',
  'CZ',
  'Jazyk prohlídky',
].join('\n');

// Negative fixture: the real Doklad.pdf (tax receipt) text layer, abridged.
// The buyer's real name is replaced with the EXISTING fictional "Dvořák
// Petr" per D-14. The receipt number and NPÚ's own IČO/DIČ are public,
// non-credential registry data and stay real.
const COLOSSEUM_NPU_DOKLAD_TEXT = [
  'Daňový doklad',
  'č. 00113395',
  'DODAVATEL Lysice NPÚ, Valdštejnské náměstí 162/3 118 00, Praha-Malá Strana IČO DIČ',
  '75032333 CZ75032333',
  'ODBĚRATEL Dvořák Petr Datum vystavení',
  '10.12.2026',
  'POLOŽKY 2 ks',
  'I. Reprezentační prostory (30.12.2026) - Základní',
  'ÚHRADY Kartou online',
  'Cena bez DPH Sazba DPH',
  '440,00 Kč',
  'CENA ZA MJ 220,00 Kč',
  'CELKEM BEZ DPH 440,00 Kč',
].join('\n');

const COLOSSEUM_NPU_FIXTURE_FROM = 'vstupenky.npu@colosseum.eu';
const COLOSSEUM_NPU_FIXTURE_SUBJECT = 'Potvrzení nákupu';

function colosseumNpuRealAttachments() {
  return [
    fakeAttachment('Vstupenky.pdf', 'application/pdf'),
    fakeAttachment('Doklad.pdf', 'application/pdf'),
    fakeAttachment('Obchodní podmínky.pdf', 'application/pdf'),
  ];
}

function colosseumNpuRealShapedMessage(overrides) {
  const opts = overrides || {};
  return fakeMessage(
    Object.prototype.hasOwnProperty.call(opts, 'from') ? opts.from : COLOSSEUM_NPU_FIXTURE_FROM,
    Object.prototype.hasOwnProperty.call(opts, 'attachments') ? opts.attachments : colosseumNpuRealAttachments(),
    Object.prototype.hasOwnProperty.call(opts, 'plainBody') ? opts.plainBody : '',
    opts.receivedDate,
    Object.prototype.hasOwnProperty.call(opts, 'subject') ? opts.subject : COLOSSEUM_NPU_FIXTURE_SUBJECT
  );
}

const EXPECTED_COLOSSEUM_NPU_PARSED_TICKET = {
  eventName: 'Lysice - I. Reprezentační prostory',
  location: 'Lysice',
  year: 2026,
  month: 11,
  day: 30,
  hour: 10,
  minute: 0,
  ticketIdentifier: '10051926388',
  description: ['Základní 2 os.', 'Cena: 440 Kč', 'Jazyk prohlídky: CZ', 'Kód vstupenky: 10051926388'].join('\n\n'),
};

const COLOSSEUM_NPU_EXPECTED_ATTACHMENT = {
  fileId: 'COLOSSEUM_NPU_FILE_ID',
  fileUrl: 'https://drive.example/COLOSSEUM_NPU_FILE_ID',
  title: buildTicketAttachmentFilename(EXPECTED_COLOSSEUM_NPU_PARSED_TICKET.eventName, { year: 2026, month: 11, day: 30 }, '10051926388'),
  mimeType: 'application/pdf',
};

const EXPECTED_COLOSSEUM_NPU_RESOURCE = {
  resource: {
    summary: 'Lysice - I. Reprezentační prostory',
    location: 'Lysice',
    start: { dateTime: '2026-12-30T10:00:00', timeZone: 'Europe/Prague' },
    end: { dateTime: '2026-12-30T12:00:00', timeZone: 'Europe/Prague' },
    description: EXPECTED_COLOSSEUM_NPU_PARSED_TICKET.description,
    extendedProperties: { private: { ticketIdentifier: '10051926388' } },
    attachments: [COLOSSEUM_NPU_EXPECTED_ATTACHMENT],
  },
  optionalArgs: { supportsAttachments: true },
};

// --- TRACER: the pure chain, end to end (D-01, D-03, D-04, D-05, D-06, D-07, D-08, D-09, D-13) --

test('quick-261210-w1v: resolveTicketProcessingJobs on the real-shaped Colosseum/NPÚ message (3 PDFs) gives exactly ONE job, for Vstupenky.pdf only (D-01, D-03, D-04)', () => {
  const portals = [{ identifyingEmail: 'vstupenky.npu@colosseum.eu', calendarId: 'NPU_CAL', insertPdfIntoEvent: true }];
  const message = colosseumNpuRealShapedMessage();

  const jobs = resolveTicketProcessingJobs([message], portals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'pdf');
  assert.equal(jobs[0].attachment.getName(), 'Vstupenky.pdf');
  assert.equal(jobs[0].attachment.getContentType(), 'application/pdf');
  assert.equal(jobs[0].portal, portals[0]);
  assert.equal(jobs[0].message, message);
});

test('quick-261210-w1v: TICKETING_PORTALS_ACTION.appliesTo is true for a one-message thread of the real-shaped Colosseum/NPÚ message under the shipped default config (D-03)', () => {
  const thread = { getMessages: function () { return [colosseumNpuRealShapedMessage()]; } };
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true);
});

test('quick-261210-w1v: parseColosseumNpuTicketText deepEquals EXPECTED_COLOSSEUM_NPU_PARSED_TICKET for all three real text-layer orderings (fixtures A, B, C) (D-05, D-06, D-07, D-08, D-13)', () => {
  assert.deepEqual(parseColosseumNpuTicketText(COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER), EXPECTED_COLOSSEUM_NPU_PARSED_TICKET);
  assert.deepEqual(parseColosseumNpuTicketText(COLOSSEUM_NPU_TICKET_TEXT_LAYOUT), EXPECTED_COLOSSEUM_NPU_PARSED_TICKET);
  assert.deepEqual(parseColosseumNpuTicketText(COLOSSEUM_NPU_TICKET_TEXT_CONTENT_STREAM), EXPECTED_COLOSSEUM_NPU_PARSED_TICKET);
});

test('quick-261210-w1v: parseColosseumNpuTicketText(fixture A, "Potvrzení nákupu") deepEquals the one-argument call -- the inert second argument (D-10)', () => {
  assert.deepEqual(
    parseColosseumNpuTicketText(COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER, 'Potvrzení nákupu'),
    parseColosseumNpuTicketText(COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER)
  );
});

test('quick-261210-w1v: buildTicketCalendarEventResource(EXPECTED_COLOSSEUM_NPU_PARSED_TICKET, "Europe/Prague", [<the one attachment>]) deepEquals EXPECTED_COLOSSEUM_NPU_RESOURCE, end via the 2-hour default (D-09, D-11)', () => {
  const built = buildTicketCalendarEventResource(EXPECTED_COLOSSEUM_NPU_PARSED_TICKET, 'Europe/Prague', [COLOSSEUM_NPU_EXPECTED_ATTACHMENT]);
  assert.deepEqual(built, EXPECTED_COLOSSEUM_NPU_RESOURCE);
});

// --- REGISTRY WIRING AND ABSENCE (D-01, D-02, D-03, D-12) -------------------

test('quick-261210-w1v: TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL["vstupenky.npu@colosseum.eu"] === parseColosseumNpuTicketText, and no other registry carries this sender (D-01, D-12)', () => {
  assert.strictEqual(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL['vstupenky.npu@colosseum.eu'], parseColosseumNpuTicketText);

  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL, 'vstupenky.npu@colosseum.eu'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL, 'vstupenky.npu@colosseum.eu'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL, 'vstupenky.npu@colosseum.eu'), false);
  assert.equal(
    Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL, 'vstupenky.npu@colosseum.eu'),
    false
  );
  assert.equal(TICKET_ICS_MODE_SENDERS.indexOf('vstupenky.npu@colosseum.eu'), -1);
  assert.equal(ticketingPortalHasProcessingMode('vstupenky.npu@colosseum.eu'), true);
});

test('quick-261210-w1v: TICKET_PDF_MODE_ATTACHMENT_FINDERS_BY_IDENTIFYING_EMAIL carries EXACTLY ONE sender key, "vstupenky.npu@colosseum.eu" -> findColosseumNpuTicketPdfAttachments (D-03)', () => {
  assert.deepEqual(Object.keys(TICKET_PDF_MODE_ATTACHMENT_FINDERS_BY_IDENTIFYING_EMAIL), ['vstupenky.npu@colosseum.eu']);
  assert.strictEqual(TICKET_PDF_MODE_ATTACHMENT_FINDERS_BY_IDENTIFYING_EMAIL['vstupenky.npu@colosseum.eu'], findColosseumNpuTicketPdfAttachments);
});

test('quick-261210-w1v: findTicketPdfModeAttachments with an unregistered sender key equals findTicketPdfAttachments (DELIBERATE ABSENCE for enigoo.cz and Golden Tours) (D-03)', () => {
  const message = colosseumNpuRealShapedMessage();
  assert.deepEqual(findTicketPdfModeAttachments(message, 'no-reply@enigoo.cz'), findTicketPdfAttachments(message));
  assert.deepEqual(findTicketPdfModeAttachments(message, 'assistant@curatedplanet.com'), findTicketPdfAttachments(message));
});

// --- CONFIG (D-11) -----------------------------------------------------------

test('quick-261210-w1v: TICKETING_PORTALS_ACTION.config.ticketingPortals[10] deepEquals the shipped Colosseum/NPÚ entry, and resolveTicketingCalendarId falls back to the passed default for it (D-11)', () => {
  const eleventhPortal = TICKETING_PORTALS_ACTION.config.ticketingPortals[10];
  assert.deepEqual(eleventhPortal, { identifyingEmail: 'vstupenky.npu@colosseum.eu', calendarId: null, insertPdfIntoEvent: true });
  assert.equal(resolveTicketingCalendarId(eleventhPortal, 'DEFAULT_CAL'), 'DEFAULT_CAL');
});

// =============================================================================
// quick-261210-w1v Task 2 (expansion): ticket-PDF selection/admission table,
// required-anchor throws, optional-field degradation and JSDoc completeness
// =============================================================================
//
// Every derived variant below is built via a targeted string replace/removal
// on fixtures A/B/C -- never a second hand-typed fixture -- mirroring the
// DERIVED-constant naming style already used for Golden Tours
// (GOLDEN_TOURS_DERIVED_NO_ORDER_REFERENCE etc.).

// --- FINDER / ADMISSION TABLE (D-03, D-04) ----------------------------------

test('quick-261210-w1v: findColosseumNpuTicketPdfAttachments on the real-shaped message returns exactly [Vstupenky.pdf] (D-04)', () => {
  const message = colosseumNpuRealShapedMessage();
  const found = findColosseumNpuTicketPdfAttachments(message);
  assert.equal(found.length, 1);
  assert.equal(found[0].getName(), 'Vstupenky.pdf');
});

test('quick-261210-w1v: a lowercase "vstupenky.pdf" is still selected by the PRIMARY rule (D-04)', () => {
  const message = colosseumNpuRealShapedMessage({
    attachments: [
      fakeAttachment('vstupenky.pdf', 'application/pdf'),
      fakeAttachment('Doklad.pdf', 'application/pdf'),
      fakeAttachment('Obchodní podmínky.pdf', 'application/pdf'),
    ],
  });
  const found = findColosseumNpuTicketPdfAttachments(message);
  assert.equal(found.length, 1);
  assert.equal(found[0].getName(), 'vstupenky.pdf');
});

test('quick-261210-w1v: replacing the terms PDF\'s name with the raw UNDECODED RFC 2047 string still returns [Vstupenky.pdf] -- the positive rule never reads that name at all (D-04)', () => {
  const message = colosseumNpuRealShapedMessage({
    attachments: [
      fakeAttachment('Vstupenky.pdf', 'application/pdf'),
      fakeAttachment('Doklad.pdf', 'application/pdf'),
      fakeAttachment('=?utf-8?B?T2JjaG9kbsOtIHBvZG3DrW5reS5wZGY=?=', 'application/pdf'),
    ],
  });
  const found = findColosseumNpuTicketPdfAttachments(message);
  assert.equal(found.length, 1);
  assert.equal(found[0].getName(), 'Vstupenky.pdf');
});

test('quick-261210-w1v: a RENAMED ticket "Ticket.pdf" alongside Doklad.pdf and the terms PDF is selected through the FALLBACK deny-list (D-04)', () => {
  const message = colosseumNpuRealShapedMessage({
    attachments: [
      fakeAttachment('Ticket.pdf', 'application/pdf'),
      fakeAttachment('Doklad.pdf', 'application/pdf'),
      fakeAttachment('Obchodní podmínky.pdf', 'application/pdf'),
    ],
  });
  const found = findColosseumNpuTicketPdfAttachments(message);
  assert.equal(found.length, 1);
  assert.equal(found[0].getName(), 'Ticket.pdf');
});

test('quick-261210-w1v: Doklad.pdf plus the decoded terms PDF only returns [] -- resolveTicketProcessingJobs gives 0 jobs, and appliesTo is false (D-04)', () => {
  const portals = [{ identifyingEmail: 'vstupenky.npu@colosseum.eu', calendarId: 'NPU_CAL', insertPdfIntoEvent: true }];
  const message = colosseumNpuRealShapedMessage({
    attachments: [fakeAttachment('Doklad.pdf', 'application/pdf'), fakeAttachment('Obchodní podmínky.pdf', 'application/pdf')],
  });

  assert.deepEqual(findColosseumNpuTicketPdfAttachments(message), []);
  assert.deepEqual(resolveTicketProcessingJobs([message], portals), []);

  // appliesTo reads from the SHIPPED config (which already carries this
  // sender, D-11), not the locally-built `portals` array above -- same
  // message, no qualifying PDF, so condition (a) never fires.
  const thread = {
    getMessages: function () {
      return [message];
    },
  };
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), false);
});

test('quick-261210-w1v: an enigoo.cz message with TWO PDFs still gives TWO \'pdf\' jobs, and findTicketPdfModeAttachments with an unregistered key equals findTicketPdfAttachments (DELIBERATE ABSENCE, D-03)', () => {
  const portals = [{ identifyingEmail: 'no-reply@enigoo.cz', calendarId: 'ENIGOO_CAL', insertPdfIntoEvent: false }];
  const message = fakeMessage('no-reply@enigoo.cz', [
    fakeAttachment('ticket1.pdf', 'application/pdf'),
    fakeAttachment('ticket2.pdf', 'application/pdf'),
  ]);

  const jobs = resolveTicketProcessingJobs([message], portals);
  assert.equal(jobs.length, 2);
  assert.deepEqual(findTicketPdfModeAttachments(message, 'no-reply@enigoo.cz'), findTicketPdfAttachments(message));
});

// --- REQUIRED-ANCHOR THROWS (D-05, D-06, D-07) ------------------------------

function assertColosseumNpuThrows(derivedText, messagePattern) {
  assert.throws(
    () => parseColosseumNpuTicketText(derivedText),
    (err) => {
      assert.match(err.message, messagePattern);
      assert.ok(err.message.indexOf(derivedText) !== -1, 'the thrown error must append the COMPLETE raw extracted text');
      return true;
    }
  );
}

const COLOSSEUM_NPU_DERIVED_NO_CODE = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace('10051926388\n', '');
const COLOSSEUM_NPU_DERIVED_8_DIGIT_CODE = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace('10051926388', '75032333');
const COLOSSEUM_NPU_DERIVED_NO_VISIT_DATETIME = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace('30.12.2026 10:00 ', '');
const COLOSSEUM_NPU_DERIVED_NO_ISSUE_LABEL = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace('Datum vystavení: ', '');
const COLOSSEUM_NPU_DERIVED_SWAPPED_DATETIMES = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace('30.12.2026 10:00', '<TEMP>')
  .replace('10.12.2026 22:35', '30.12.2026 10:00')
  .replace('<TEMP>', '10.12.2026 22:35');
const COLOSSEUM_NPU_DERIVED_OUT_OF_RANGE_HOUR = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace('10:00', '25:00');
const COLOSSEUM_NPU_DERIVED_NO_VENUE_LAYOUT = COLOSSEUM_NPU_TICKET_TEXT_LAYOUT.replace(/^\s*Lysice\n/, '');
const COLOSSEUM_NPU_DERIVED_MERGED_VENUE_CONTENT_STREAM = COLOSSEUM_NPU_TICKET_TEXT_CONTENT_STREAM.replace(
  'Lysice\nI. Reprezentační prostory',
  'Lysice I. Reprezentační prostory'
);

test('quick-261210-w1v: _NO_CODE (ticket-code line removed) throws, naming the missing ticket code (D-05)', () => {
  assertColosseumNpuThrows(COLOSSEUM_NPU_DERIVED_NO_CODE, /ticket code/);
});

test('quick-261210-w1v: _8_DIGIT_CODE (code replaced by the 8-digit IČO 75032333) throws -- excludes runs shorter than 10 digits (D-05)', () => {
  assertColosseumNpuThrows(COLOSSEUM_NPU_DERIVED_8_DIGIT_CODE, /ticket code/);
});

test('quick-261210-w1v: _NO_VISIT_DATETIME (visit removed, issue timestamp kept) throws -- no visit distinct from the issue (D-06)', () => {
  assertColosseumNpuThrows(COLOSSEUM_NPU_DERIVED_NO_VISIT_DATETIME, /no visit date\/time found distinct/);
});

test('quick-261210-w1v: _NO_ISSUE_LABEL (label removed, both timestamps stay) throws -- ambiguous, never guessed (D-06)', () => {
  assertColosseumNpuThrows(COLOSSEUM_NPU_DERIVED_NO_ISSUE_LABEL, /ambiguous/);
});

test('quick-261210-w1v: _SWAPPED_DATETIMES (visit and issue values swapped) throws -- visit chronologically EARLIER than issue (D-06)', () => {
  assertColosseumNpuThrows(COLOSSEUM_NPU_DERIVED_SWAPPED_DATETIMES, /chronologically EARLIER/);
});

test('quick-261210-w1v: _OUT_OF_RANGE_HOUR ("10:00" -> "25:00") throws (D-06)', () => {
  assertColosseumNpuThrows(COLOSSEUM_NPU_DERIVED_OUT_OF_RANGE_HOUR, /Hour out of range \(0-23\)/);
});

test('quick-261210-w1v: _NO_VENUE (fixture B, venue line removed) throws -- no venue found (D-07)', () => {
  assertColosseumNpuThrows(COLOSSEUM_NPU_DERIVED_NO_VENUE_LAYOUT, /no venue line found/);
});

test('quick-261210-w1v: _MERGED_VENUE (fixture C, venue merged onto the visit line, separate Lysice line removed) throws for venue -- never returns the ticket code or boilerplate as venue (D-07)', () => {
  assertColosseumNpuThrows(COLOSSEUM_NPU_DERIVED_MERGED_VENUE_CONTENT_STREAM, /no venue line found/);
});

test('quick-261210-w1v: COLOSSEUM_NPU_DOKLAD_TEXT (the real tax receipt) throws -- defense in depth if a receipt were ever admitted (D-05)', () => {
  assertColosseumNpuThrows(COLOSSEUM_NPU_DOKLAD_TEXT, /ticket code/);
});

// --- ANCHORS STILL RESOLVE (D-06, D-07) -------------------------------------

test('quick-261210-w1v: with the "Datum vystavení" clause removed entirely and only the visit timestamp remaining, that timestamp is used as the visit (D-06)', () => {
  const derived = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace('Datum vystavení: 10.12.2026 22:35 ', '');
  assert.deepEqual(parseColosseumNpuTicketText(derived), EXPECTED_COLOSSEUM_NPU_PARSED_TICKET);
});

test('quick-261210-w1v: the issue label without its diacritic ("Datum vystaveni:") gives the identical parsed ticket (D-06)', () => {
  const derived = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace('vystavení:', 'vystaveni:');
  assert.deepEqual(parseColosseumNpuTicketText(derived), EXPECTED_COLOSSEUM_NPU_PARSED_TICKET);
});

test('quick-261210-w1v: a "Kód nepřehýbejte!" line inserted between the venue line and the visit line still resolves venue "Lysice" (D-07)', () => {
  const derived = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace('Lysice\n', 'Lysice\nKód nepřehýbejte!\n');
  assert.deepEqual(parseColosseumNpuTicketText(derived), EXPECTED_COLOSSEUM_NPU_PARSED_TICKET);
});

test('quick-261210-w1v: fixture A concatenated TWICE (a multi-page repeat) gives the IDENTICAL parsed ticket -- first occurrence wins throughout (D-05, D-06, D-07)', () => {
  const derived = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER + '\n' + COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER;
  assert.deepEqual(parseColosseumNpuTicketText(derived), EXPECTED_COLOSSEUM_NPU_PARSED_TICKET);
});

// --- OPTIONAL-FIELD DEGRADATION (D-07, D-08) --------------------------------

test('quick-261210-w1v: with the circuit text removed from the visit line, eventName and location are both "Lysice" (D-07)', () => {
  const derived = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace('I. Reprezentační prostory 30.12.2026 10:00', '30.12.2026 10:00');
  const parsed = parseColosseumNpuTicketText(derived);
  assert.equal(parsed.eventName, 'Lysice');
  assert.equal(parsed.location, 'Lysice');
});

test('quick-261210-w1v: with the ticket-type, price and language lines removed, the description is exactly "Kód vstupenky: 10051926388" -- no stray "\\n\\n" (D-08)', () => {
  const derived = COLOSSEUM_NPU_TICKET_TEXT_READING_ORDER.replace(' Jazyk prohlídky CZ', '')
    .replace('Základní 2 os.\n', '')
    .replace('440 Kč\n', '');
  const parsed = parseColosseumNpuTicketText(derived);
  assert.equal(parsed.description, 'Kód vstupenky: 10051926388');
});

// --- JSDOC COMPLETENESS (D-13, D-17) ----------------------------------------

const COLOSSEUM_NPU_ACTION_FILE_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', '07-action-ticketing-portals.js'), 'utf8');
const COLOSSEUM_NPU_CFG_FILE_SOURCE = fs.readFileSync(path.join(__dirname, '..', 'src', '07-action-cfg-ticketing-portals.js'), 'utf8');

test('quick-261210-w1v: the action file\'s class-level "Three processing modes" doc names Colosseum/NPÚ as the third PDF/OCR-sourced portal', () => {
  assert.ok(COLOSSEUM_NPU_ACTION_FILE_SOURCE.indexOf('Since quick-261210-w1v, a THIRD PDF/OCR-sourced portal (Colosseum /') !== -1);
});

test('quick-261210-w1v: the action file\'s DEDUP SAFETY NET doc names Colosseum/NPÚ\'s identifier as the ticket\'s own printed QR code number', () => {
  assert.ok(COLOSSEUM_NPU_ACTION_FILE_SOURCE.indexOf("Colosseum/NPÚ's (quick-261210-w1v) identifier is likewise the ticket's") !== -1);
});

test('quick-261210-w1v: parseColosseumNpuTicketText\'s own JSDoc states the fixture-provenance live-verification risk (D-13)', () => {
  assert.ok(COLOSSEUM_NPU_ACTION_FILE_SOURCE.indexOf('FIXTURE-PROVENANCE LIVE RISK (D-13): the three fixtures this parser is') !== -1);
});

test('quick-261210-w1v: findColosseumNpuTicketPdfAttachments\'s own JSDoc states the RFC 2047 LIVE CAVEAT', () => {
  assert.ok(COLOSSEUM_NPU_ACTION_FILE_SOURCE.indexOf("LIVE CAVEAT (RFC 2047): the real terms-and-conditions PDF's name arrives") !== -1);
});

test('quick-261210-w1v: the config file documents the ELEVENTH portal (Colosseum/NPÚ), the THIRD PDF/OCR-sourced mode, and the no-content-detector rationale at the Golden Tours level of detail (updated quick-261225-jck: seeds TWELVE entries)', () => {
  assert.ok(COLOSSEUM_NPU_CFG_FILE_SOURCE.indexOf('The shipped default seeds TWELVE entries') !== -1);
  assert.ok(COLOSSEUM_NPU_CFG_FILE_SOURCE.indexOf('COLOSSEUM / NPÚ (vstupenky.npu@colosseum.eu, quick-261210-w1v): PDF/OCR-') !== -1);
  assert.ok(COLOSSEUM_NPU_CFG_FILE_SOURCE.indexOf('to ship it off. NO content detector is registered for this sender,') !== -1);
});

// =============================================================================
// debug/enigoo-open-validity-no-time: an OPEN-VALIDITY enigoo.cz ticket (no
// visit date/time anywhere) becomes ONE all-day expiry-reminder event
// =============================================================================
//
// THE INCIDENT: a real enigoo.cz email (subject "STORY OF LIGHTS Hrad
// Špilberk", organizer DECOLED s.r.o.) failed with "Unrecognized enigoo.cz
// ticket text: no date/time pattern found". parseEnigooTicketText modeled
// only ONE enigoo.cz ticket shape, a scheduled performance anchored on a
// mandatory `DD.MM.YYYY HH:MM`. This ticket is an OPEN-VALIDITY pass: its
// text layer carries only "Purchased: DD.MM.YYYY" and "Valid until: D. M.
// YYYY" (no time, spaced dots), English-only labels ("Price:", "ID:"), and
// its event name and venue exist ONLY as raster images Drive OCR never
// extracts. No visit date exists anywhere in the message (PDF or body).
//
// OWNER DECISION (2026-12-14): Q1=B -- ONE all-day event on the LAST valid
// day only (the "Valid until" date, end exclusive = the next day), as an
// expiry reminder; never a range event, never repeating Fri-Sun events.
// Q2=T2 -- title = the message subject; location = the line after
// "ADDRESS" in this organizer's (DECOLED's) own HTML body, '' when absent
// (never a throw). That makes the HTML body an opt-in THIRD argument of the
// PDF/OCR PARSER CONTRACT, passed ONLY for senders listed in
// TICKET_PDF_MODE_BODY_HTML_SENDERS (enigoo.cz) via
// ticketingInvokePdfTextParser -- every other PDF/OCR-sourced portal's
// parser is still called with exactly (text, subject).
//
// The dated enigoo.cz path stays FIRST and unchanged: the open-validity
// branch is entered only when NO `DD.MM.YYYY HH:MM` exists AND a "Valid
// until:" date does. Text with neither still throws the EXISTING error.
//
// FIXTURE PROVENANCE:
//   - ENIGOO_OPEN_VALIDITY_TICKET_LINES is the REAL ticket PDF's own text
//     layer, extracted mechanically (PyMuPDF get_text, cross-checked against
//     pdftotext -raw), its 4 pages one after another. "Fri–Sun" and "3–14"
//     carry the REAL U+2013 EN DASH, and pages 3-4's ticket-type label really
//     wraps onto two lines. The owner's real Drive-OCR failure text carried
//     the same content. ..._MERGED_LINES is pdftotext's DEFAULT-mode reading
//     order of the same PDF ("Purchased" and "Valid until" on ONE line, the
//     wrapped label unwrapped) -- a plausible OCR line merge.
//   - DECOLED_ENIGOO_FIXTURE_HTML is the COMPLETE real text/html MIME part,
//     quoted-printable-decoded and emitted into this template literal BY A
//     SCRIPT, never hand-transcribed. The body carries no buyer name and no
//     ticket ID. The ONLY substitution: its 7 distinct SparkPost
//     click-tracking tokens and 2 open-tracking pixel tokens (per-recipient
//     identifiers) become REDACTED-CLICK-TRACKING-TOKEN-1..7 and
//     REDACTED-OPEN-TRACKING-TOKEN-1..2.
//
// GATE-ONLY REAL VALUES -- NEVER TYPE THESE LITERALLY INTO src/ OR test/. The
// four real printed ticket IDs (possibly entry credentials for a ticket valid
// until 10. 1. 2027) are recorded ONLY in the gitignored
// .planning/debug/enigoo-open-validity-no-time.md. Below, only the
// FICTIONAL, shape-identical substitutes 70001-70004 are typed;
// push-public.bat copies test/*.test.js verbatim into the public repo.

const ENIGOO_OPEN_VALIDITY_TICKET_LINES = [
  'Basic Fri–Sun',
  'Price: 330 CZK incl. 12% VAT',
  '+ manipulation fee 20 CZK (incl. 12 % VAT)',
  'Purchased: 14.12.2026',
  'Valid until: 10. 1. 2027',
  'ID: 70001',
  'Basic Fri–Sun',
  'Price: 330 CZK incl. 12% VAT',
  '+ manipulation fee 20 CZK (incl. 12 % VAT)',
  'Purchased: 14.12.2026',
  'Valid until: 10. 1. 2027',
  'ID: 70002',
  'Children aged 3–14, senior citizens,',
  'students, disabled visitors, Fri–Sun',
  'Price: 230 CZK incl. 12% VAT',
  '+ manipulation fee 20 CZK (incl. 12 % VAT)',
  'Purchased: 14.12.2026',
  'Valid until: 10. 1. 2027',
  'ID: 70003',
  'Children aged 3–14, senior citizens,',
  'students, disabled visitors, Fri–Sun',
  'Price: 230 CZK incl. 12% VAT',
  '+ manipulation fee 20 CZK (incl. 12 % VAT)',
  'Purchased: 14.12.2026',
  'Valid until: 10. 1. 2027',
  'ID: 70004',
];

const ENIGOO_OPEN_VALIDITY_TICKET_TEXT = ENIGOO_OPEN_VALIDITY_TICKET_LINES.join('\n');

const ENIGOO_OPEN_VALIDITY_TICKET_TEXT_MERGED_LINES = ENIGOO_OPEN_VALIDITY_TICKET_TEXT.split('Purchased: 14.12.2026\nValid until:')
  .join('Purchased: 14.12.2026 Valid until:')
  .split('senior citizens,\nstudents')
  .join('senior citizens, students');

const ENIGOO_OPEN_VALIDITY_SUBJECT = 'STORY OF LIGHTS Hrad Špilberk';

const DECOLED_ENIGOO_FIXTURE_HTML = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">

  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <meta name="x-apple-disable-message-reformatting">
    <meta name="color-scheme" content="dark">
    <meta name="supported-color-schemes" content="dark">
    <title>Story of Lights tickets</title>
    <!--[if mso]>
<xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch><o:AllowPNG/></o:OfficeDocumentSettings></xml>
<![endif]-->
    <style type="text/css">
      html,
      body {
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        background: #0a0908 !important
      }

      body,
      table,
      td,
      a {
        -webkit-text-size-adjust: 100%;
        -ms-text-size-adjust: 100%
      }

      table,
      td {
        mso-table-lspace: 0pt;
        mso-table-rspace: 0pt;
        border-collapse: collapse
      }

      img {
        border: 0;
        outline: none;
        text-decoration: none;
        display: block;
        -ms-interpolation-mode: bicubic
      }

      a {
        color: #c4a148;
        text-decoration: underline
      }

      @media (prefers-color-scheme:dark) {
        .dk {
          background: #0a0908 !important
        }

        .dk-surf {
          background: #131110 !important
        }

        .dk-w {
          color: #ffffff !important
        }

        .dk-g {
          color: #c4a148 !important
        }

        .dk-dim {
          color: #a8a29a !important
        }
      }

      @media (min-width:601px) {
        .w {
          width: 600px !important
        }

        .px {
          padding-left: 40px !important;
          padding-right: 40px !important
        }

        .h1 {
          font-size: 30px !important;
          line-height: 36px !important
        }
      }
    </style>
  </head>

  <body style="margin:0;padding:0;background:#0a0908;font-family:Arial,Helvetica,sans-serif">
<div style="color:transparent;visibility:hidden;opacity:0;font-size:0px;border:0;max-height:1px;width:1px;margin:0px;padding:0px;border-width:0px!important;display:none!important;line-height:0px!important;"><img border="0" width="1" height="1" src="https://go.eu.sparkpostmail1.com/q/REDACTED-OPEN-TRACKING-TOKEN-1" alt=""/></div>

    <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">Story of Lights tickets — Hrad Špilberk.</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dk" style="background:#0a0908">
      <tr>
        <td align="center" style="padding:0">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="w" style="width:100%;max-width:600px;background:#0a0908">

            <tr>
              <td align="center" class="px" style="padding:16px 20px 0;background:#0a0908">
                <img src="https://storyoflights.cz/assets/mail/logo-sol.png" width="96" alt="DECOLED Story of Lights" style="width:96px;max-width:96px;height:auto;margin:0 auto">
              </td>
            </tr>
            <tr>
              <td align="center" class="px dk-g" style="padding:12px 20px 0;font-family:Arial,Helvetica,sans-serif;font-size:21px;line-height:26px;font-weight:bold;letter-spacing:0.16em;color:#c4a148">Hrad Špilberk</td>
            </tr>
            <tr>
              <td align="center" style="padding:13px 20px 0">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="64">
                  <tr>
                    <td style="height:2px;background:#c4a148;font-size:0;line-height:0">&nbsp;</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="px h1 dk-w" style="padding:18px 20px 0;font-family:Arial,Helvetica,sans-serif;font-size:25px;line-height:30px;font-weight:bold;color:#ffffff">Thank you.<br>Your tickets are ready.</td>
            </tr>
            <tr>
              <td class="px dk-dim" style="padding:10px 20px 18px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:23px;color:#a8a29a">Nothing to print — just show the tickets on your phone at the entrance. They are attached as PDF.</td>
            </tr>

            <tr>
              <td class="px" style="padding:0 20px 18px">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dk-surf" style="background:#1a1613;border:2px solid #c4a148">
                  <tr>
                    <td class="dk-g" style="padding:14px 18px 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;letter-spacing:0.1em;color:#c4a148">TICKET VALIDITY UNTIL</td>
                  </tr>
                  <tr>
                    <td class="dk-g" style="padding:6px 18px 0;font-family:Arial,Helvetica,sans-serif;font-size:26px;line-height:32px;font-weight:bold;color:#c4a148">10. 01. 2027</td>
                  </tr>
                  <tr>
                    <td class="dk-dim" style="padding:4px 18px 16px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:21px;color:#a8a29a">Valid anytime during the park season listed on the <a href="https://go.eu.sparkpostmail1.com/f/a/REDACTED-CLICK-TRACKING-TOKEN-1" style="color:#c4a148;text-decoration:underline">website</a></td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td class="px" style="padding:0 20px 16px">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="dk-surf" style="background:#131110;border:1px solid #2b2519">
                  <tr>
                    <td style="height:3px;background:#c4a148;font-size:0;line-height:0">&nbsp;</td>
                  </tr>
                  <tr>
                    <td class="dk-g" style="padding:16px 18px 0;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;letter-spacing:0.1em;color:#c4a148">TICKET</td>
                  </tr>
                  <tr>
                    <td style="padding:8px 18px 0">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td class="dk-w" style="padding:8px 8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:26px;font-weight:bold;color:#ffffff">Základní Pá-Ne</td>
                          <td align="right" class="dk-g" style="padding:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:19px;line-height:22px;font-weight:bold;color:#c4a148;white-space:nowrap">330&nbsp;CZK</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:8px 18px 0">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td class="dk-w" style="padding:8px 8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:26px;font-weight:bold;color:#ffffff">Základní Pá-Ne</td>
                          <td align="right" class="dk-g" style="padding:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:19px;line-height:22px;font-weight:bold;color:#c4a148;white-space:nowrap">330&nbsp;CZK</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:8px 18px 0">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td class="dk-w" style="padding:8px 8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:26px;font-weight:bold;color:#ffffff">Snížené Pá-Ne</td>
                          <td align="right" class="dk-g" style="padding:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:19px;line-height:22px;font-weight:bold;color:#c4a148;white-space:nowrap">230&nbsp;CZK</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:8px 18px 0">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td class="dk-w" style="padding:8px 8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:26px;font-weight:bold;color:#ffffff">Snížené Pá-Ne</td>
                          <td align="right" class="dk-g" style="padding:8px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:19px;line-height:22px;font-weight:bold;color:#c4a148;white-space:nowrap">230&nbsp;CZK</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:16px 18px 0">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td colspan="2" style="height:1px;background:#2b2519;font-size:0;line-height:0">&nbsp;</td>
                        </tr>
                        <tr>
                          <td class="dk-dim" style="padding:12px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:21px;color:#a8a29a">Attached</td>
                          <td align="right" class="dk-w" style="padding:12px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:21px;color:#ffffff">PDF ticket</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:0 18px 20px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:#8d877f">Price includes VAT</td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td class="px" style="padding:0 20px">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="height:1px;background:#2b2519;font-size:0;line-height:0">&nbsp;</td>
                  </tr>
                  <tr>
                    <td class="dk-w" style="padding:26px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:26px;font-weight:bold;color:#ffffff">When to arrive</td>
                  </tr>
                  <tr>
                    <td style="padding:14px 0 8px">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td class="dk-g" style="padding:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;letter-spacing:0.08em;color:#c4a148">OPENING HOURS</td>
                        </tr>
                        <tr>
                          <td class="dk-w" style="padding:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:24px;color:#ffffff"><span style="white-space:nowrap">17:30–22:00</span></td>
                        </tr>
                        <tr>
                          <td class="dk-g" style="padding:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;letter-spacing:0.08em;color:#c4a148">LAST ENTRY</td>
                        </tr>
                        <tr>
                          <td class="dk-w" style="padding:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:24px;color:#ffffff"><span style="white-space:nowrap">21:30</span></td>
                        </tr>
                        <tr>
                          <td class="dk-dim" style="padding:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:22px;color:#a8a29a">After the last entry the gate closes; the trail stays open until closing time.</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td class="px" style="padding:0 20px">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="height:1px;background:#2b2519;font-size:0;line-height:0">&nbsp;</td>
                  </tr>
                  <tr>
                    <td class="dk-w" style="padding:26px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:26px;font-weight:bold;color:#ffffff">Where to arrive</td>
                  </tr>
                  <tr>
                    <td style="padding:14px 0 8px">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td class="dk-g" style="padding:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;letter-spacing:0.08em;color:#c4a148">VENUE</td>
                        </tr>
                        <tr>
                          <td class="dk-w" style="padding:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:24px;color:#ffffff">Hrad Špilberk</td>
                        </tr>
                        <tr>
                          <td class="dk-g" style="padding:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;letter-spacing:0.08em;color:#c4a148">ADDRESS</td>
                        </tr>
                        <tr>
                          <td class="dk-w" style="padding:0 0 6px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:24px;color:#ffffff">Hrad Špilberk, Špilberk 210/1, 662&nbsp;24 Brno</td>
                        </tr>
                        <tr>
                          <td class="dk-g" style="padding:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;letter-spacing:0.08em;color:#c4a148">HOW TO GET THERE</td>
                        </tr>
                        <tr>
                          <td class="dk-w" style="padding:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:24px;color:#ffffff">From Česká take trolleybus 35 or 39, or bus x4, to Tvrdého; from the main station tram 5 or 12 to Šilingrovo náměstí.</td>
                        </tr>
                        <tr>
                          <td class="dk-g" style="padding:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;letter-spacing:0.08em;color:#c4a148">PARKING</td>
                        </tr>
                        <tr>
                          <td class="dk-w" style="padding:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:24px;color:#ffffff">DOMINI PARK (Husova 712/14a), also Besední, Husova or Velký Špalíček covered parking — 7–10 minutes on foot up to the castle.</td>
                        </tr>
                        <tr>
                          <td style="padding:4px 0 18px">
                            <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                              <tr>
                                <td style="border:1px solid #c4a148;padding:11px 16px"><a href="https://go.eu.sparkpostmail1.com/f/a/REDACTED-CLICK-TRACKING-TOKEN-2" style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:20px;font-weight:bold;letter-spacing:0.04em;color:#c4a148;text-decoration:none">Google Maps &rsaquo;</a></td>
                                <td style="width:10px;font-size:0">&nbsp;</td>
                                <td style="border:1px solid #c4a148;padding:11px 16px"><a href="https://go.eu.sparkpostmail1.com/f/a/REDACTED-CLICK-TRACKING-TOKEN-3" style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:20px;font-weight:bold;letter-spacing:0.04em;color:#c4a148;text-decoration:none">Mapy.cz &rsaquo;</a></td>
                              </tr>
                            </table>
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td class="px" style="padding:0 20px">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="height:1px;background:#2b2519;font-size:0;line-height:0">&nbsp;</td>
                  </tr>
                  <tr>
                    <td class="dk-w" style="padding:26px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:26px;font-weight:bold;color:#ffffff">Before you set off</td>
                  </tr>
                  <tr>
                    <td style="padding:14px 0 8px">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td class="dk-dim" style="padding:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:#a8a29a">Reduced admission applies to children aged 3&ndash;14, visitors 65+, students and holders of ZTP and ZTP/P cards. Please bring your ID. Children under&nbsp;2 and prams free.</td>
                        </tr>
                        <tr>
                          <td class="dk-dim" style="padding:0 0 14px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:#a8a29a">Špilberk is a medieval castle: stairs, not wheelchair- or pram-friendly. Dogs on a leash with a muzzle. National-monument rules apply; follow staff.</td>
                        </tr>
                        <tr>
                          <td class="dk-dim" style="padding:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:24px;color:#a8a29a">Check closing days (including public holidays) on the <a href="https://go.eu.sparkpostmail1.com/f/a/REDACTED-CLICK-TRACKING-TOKEN-1" style="color:#c4a148;text-decoration:underline">website</a>.</td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td class="px" style="padding:0 20px">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="height:1px;background:#2b2519;font-size:0;line-height:0">&nbsp;</td>
                  </tr>
                  <tr>
                    <td class="dk-w" style="padding:26px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:20px;line-height:26px;font-weight:bold;color:#ffffff">Contact</td>
                  </tr>
                  <tr>
                    <td style="padding:14px 0 8px">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                          <td class="dk-w" style="padding:0 0 8px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:24px;color:#ffffff"><a href="mailto:info@storyoflights.cz" style="color:#c4a148;text-decoration:underline">info@storyoflights.cz</a></td>
                        </tr>
                        <tr>
                          <td class="dk-g" style="padding:0 0 4px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:16px;font-weight:bold;letter-spacing:0.08em;color:#c4a148">HELPLINE</td>
                        </tr>
                        <tr>
                          <td class="dk-w" style="padding:0 0 18px;font-family:Arial,Helvetica,sans-serif;font-size:17px;line-height:24px;color:#ffffff"><a href="tel:+420461049232" style="color:#c4a148;text-decoration:underline">+420&nbsp;461&nbsp;049&nbsp;232</a></td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <tr>
              <td class="px" style="padding:8px 20px 0">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="height:1px;background:#2b2519;font-size:0;line-height:0">&nbsp;</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:24px 20px 0">
                <img src="https://storyoflights.cz/assets/mail/kompas.png" width="72" alt="" style="width:72px;height:72px;margin:0 auto">
              </td>
            </tr>
            <tr>
              <td align="center" class="px" style="padding:14px 20px 0;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;color:#8d877f">
                <a href="https://go.eu.sparkpostmail1.com/f/a/REDACTED-CLICK-TRACKING-TOKEN-4" style="color:#c4a148;text-decoration:underline">Terms and conditions</a> &nbsp;·&nbsp; <a href="https://go.eu.sparkpostmail1.com/f/a/REDACTED-CLICK-TRACKING-TOKEN-5" style="color:#c4a148;text-decoration:underline">Park rules</a> &nbsp;·&nbsp; <a href="https://go.eu.sparkpostmail1.com/f/a/REDACTED-CLICK-TRACKING-TOKEN-6" style="color:#c4a148;text-decoration:underline">Privacy</a> &nbsp;·&nbsp; <a href="https://go.eu.sparkpostmail1.com/f/a/REDACTED-CLICK-TRACKING-TOKEN-7" style="color:#c4a148;text-decoration:underline">Cookies</a>
              </td>
            </tr>
            <tr>
              <td align="center" class="px" style="padding:14px 20px 34px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:19px;color:#6d6862">
                Organiser DECOLED s.r.o., Kladenská 37, 252&nbsp;61 Dobrovíz<br>IČO&nbsp;25683853 &nbsp;·&nbsp; DIČ CZ25683853
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  
<img border="0" width="1" height="1" alt="" src="https://go.eu.sparkpostmail1.com/q/REDACTED-OPEN-TRACKING-TOKEN-2">
</body>

</html>`;

const EXPECTED_ENIGOO_OPEN_VALIDITY_PARSED_TICKET = {
  eventName: 'STORY OF LIGHTS Hrad Špilberk',
  location: 'Hrad Špilberk, Špilberk 210/1, 662 24 Brno',
  year: 2027,
  month: 0,
  day: 10,
  allDay: true,
  ticketIdentifier: '70001',
  description: [
    'Open-validity ticket, valid until 10. 1. 2027. This all-day event marks the LAST valid day (an expiry reminder), not a booked visit date.',
    'Purchased: 14. 12. 2026',
    'Ticket IDs: 70001, 70002, 70003, 70004',
  ].join('\n\n'),
};

const ENIGOO_OPEN_VALIDITY_EXPECTED_ATTACHMENT = {
  fileId: 'FILE_ID',
  fileUrl: 'https://drive.example/FILE_ID',
  title: 'STORY OF LIGHTS Hrad Špilberk - 2027-01-10 - 70001.pdf',
  mimeType: 'application/pdf',
};

const EXPECTED_ENIGOO_OPEN_VALIDITY_RESOURCE = {
  resource: {
    summary: 'STORY OF LIGHTS Hrad Špilberk',
    location: 'Hrad Špilberk, Špilberk 210/1, 662 24 Brno',
    start: { date: '2027-01-10' },
    end: { date: '2027-01-11' },
    description: EXPECTED_ENIGOO_OPEN_VALIDITY_PARSED_TICKET.description,
    extendedProperties: { private: { ticketIdentifier: '70001' } },
    attachments: [ENIGOO_OPEN_VALIDITY_EXPECTED_ATTACHMENT],
  },
  optionalArgs: { supportsAttachments: true },
};

const ENIGOO_NO_DATE_TIME_ERROR_PREFIX = 'Unrecognized enigoo.cz ticket text: no date/time pattern found. Full extracted text:\n';

// A duck-typed GmailMessage fake that records every method call, so a test
// can prove which message methods a code path did -- and did NOT -- read.
function makeEnigooOpenValidityFakeMessage(subject, html, calls) {
  return {
    getSubject: function () {
      calls.push('getSubject');
      return subject;
    },
    getBody: function () {
      calls.push('getBody');
      return html;
    },
    getPlainBody: function () {
      calls.push('getPlainBody');
      return 'the plain body must never be read by PDF/OCR mode';
    },
  };
}

// --- FIXTURE INTEGRITY ---------------------------------------------------------

test('debug/enigoo-open-validity-no-time: the real DECOLED HTML fixture carries no un-redacted SparkPost tracking token, and does carry the real ADDRESS row', () => {
  assert.equal(/sparkpostmail1\.com\/(?:f\/a|q)\/(?!REDACTED-)/.test(DECOLED_ENIGOO_FIXTURE_HTML), false);
  assert.ok(DECOLED_ENIGOO_FIXTURE_HTML.indexOf('>ADDRESS</td>') !== -1);
  assert.ok(DECOLED_ENIGOO_FIXTURE_HTML.indexOf('>Hrad Špilberk, Špilberk 210/1, 662&nbsp;24 Brno</td>') !== -1);
});

// --- THE REAL TICKET (owner decision Q1=B, Q2=T2) --------------------------------

test('debug/enigoo-open-validity-no-time: the REAL open-validity ticket text + the real subject + the real DECOLED HTML body parse to ONE all-day expiry-reminder ticket on the "Valid until" date, titled by the subject, located by the body\'s ADDRESS line', () => {
  assert.deepEqual(
    parseEnigooTicketText(ENIGOO_OPEN_VALIDITY_TICKET_TEXT, ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML),
    EXPECTED_ENIGOO_OPEN_VALIDITY_PARSED_TICKET
  );
});

test('debug/enigoo-open-validity-no-time: CR-joined, CRLF-joined and merged-line (pdftotext default order) variants of the real text all parse identically (separator-agnostic)', () => {
  const variants = [
    ENIGOO_OPEN_VALIDITY_TICKET_LINES.join('\r'),
    ENIGOO_OPEN_VALIDITY_TICKET_LINES.join('\r\n'),
    ENIGOO_OPEN_VALIDITY_TICKET_TEXT_MERGED_LINES,
  ];
  assert.notEqual(ENIGOO_OPEN_VALIDITY_TICKET_TEXT_MERGED_LINES, ENIGOO_OPEN_VALIDITY_TICKET_TEXT);

  variants.forEach(function (variant) {
    assert.deepEqual(
      parseEnigooTicketText(variant, ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML),
      EXPECTED_ENIGOO_OPEN_VALIDITY_PARSED_TICKET
    );
  });
});

// --- THE DATED PATH STAYS FIRST AND UNCHANGED ------------------------------------

test('debug/enigoo-open-validity-no-time: a DATED ticket text carrying a stray "Valid until:" line still takes the dated path -- identical to the pre-existing single-argument result, no allDay key', () => {
  const datedWithStrayValidUntil = REAL_ENIGOO_LIVE_FAILURE_TEXT_SINGLE + '\n' + ENIGOO_OPEN_VALIDITY_TICKET_TEXT;
  const parsed = parseEnigooTicketText(datedWithStrayValidUntil, ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML);

  assert.deepEqual(parsed, parseEnigooTicketText(REAL_ENIGOO_LIVE_FAILURE_TEXT_SINGLE));
  assert.equal(Object.prototype.hasOwnProperty.call(parsed, 'allDay'), false);
});

test('debug/enigoo-open-validity-no-time: the new second (subject) and third (body) arguments are INERT on the dated path -- every pre-existing dated fixture parses identically with or without them', () => {
  [REAL_ENIGOO_TICKET_TEXT, REAL_ENIGOO_LIVE_FAILURE_TEXT_SINGLE, REAL_ENIGOO_LIVE_FAILURE_TEXT_DOUBLE].forEach(function (datedText) {
    assert.deepEqual(
      parseEnigooTicketText(datedText, ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML),
      parseEnigooTicketText(datedText)
    );
  });
});

test('debug/enigoo-open-validity-no-time: text with NEITHER a date/time NOR a "Valid until:" date still throws the EXISTING error message, unchanged, with the full raw text -- with or without the new arguments', () => {
  const purchasedOnly = ENIGOO_OPEN_VALIDITY_TICKET_LINES.filter(function (line) {
    return line.indexOf('Valid until:') !== 0;
  }).join('\n');
  const noAnchorTexts = ['Event\nnot a date\nVenue Cena/price: 100 Kč', 'Event\nnot a date\nVenue Cena/price: 100 Kč\nsome trailing OCR noise', purchasedOnly];

  noAnchorTexts.forEach(function (rawText) {
    [
      function () {
        parseEnigooTicketText(rawText);
      },
      function () {
        parseEnigooTicketText(rawText, ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML);
      },
    ].forEach(function (call) {
      assert.throws(call, (err) => {
        assert.equal(err.message, ENIGOO_NO_DATE_TIME_ERROR_PREFIX + rawText);
        return true;
      });
    });
  });
});

// --- LOCATION: the body's ADDRESS line, '' when absent (never a throw) -----------

test('debug/enigoo-open-validity-no-time: location is \'\' (never a throw) when the body is absent, empty, has no ADDRESS label, or has an ADDRESS label with no value -- every other field unchanged', () => {
  const noAddressLabel = DECOLED_ENIGOO_FIXTURE_HTML.split('>ADDRESS<').join('>ADRESA<');
  const emptyAddressValue = DECOLED_ENIGOO_FIXTURE_HTML.split('>Hrad Špilberk, Špilberk 210/1, 662&nbsp;24 Brno<').join('><');
  assert.notEqual(noAddressLabel, DECOLED_ENIGOO_FIXTURE_HTML);
  assert.notEqual(emptyAddressValue, DECOLED_ENIGOO_FIXTURE_HTML);

  const expectedWithoutLocation = Object.assign({}, EXPECTED_ENIGOO_OPEN_VALIDITY_PARSED_TICKET, { location: '' });

  assert.deepEqual(parseEnigooTicketText(ENIGOO_OPEN_VALIDITY_TICKET_TEXT, ENIGOO_OPEN_VALIDITY_SUBJECT), expectedWithoutLocation);
  [undefined, null, '', noAddressLabel, emptyAddressValue].forEach(function (body) {
    assert.deepEqual(parseEnigooTicketText(ENIGOO_OPEN_VALIDITY_TICKET_TEXT, ENIGOO_OPEN_VALIDITY_SUBJECT, body), expectedWithoutLocation);
  });
});

// --- EVENT NAME: the subject, falling back to the first ticket-type label --------

test('debug/enigoo-open-validity-no-time: the event name is the TRIMMED subject', () => {
  const parsed = parseEnigooTicketText(ENIGOO_OPEN_VALIDITY_TICKET_TEXT, '  ' + ENIGOO_OPEN_VALIDITY_SUBJECT + '  ', DECOLED_ENIGOO_FIXTURE_HTML);
  assert.equal(parsed.eventName, 'STORY OF LIGHTS Hrad Špilberk');
});

test('debug/enigoo-open-validity-no-time: a blank or missing subject falls back to the FIRST ticket-type label (text before the first "Price:"), whitespace-collapsed even when it wraps', () => {
  [undefined, null, '', '   '].forEach(function (subject) {
    assert.equal(parseEnigooTicketText(ENIGOO_OPEN_VALIDITY_TICKET_TEXT, subject, DECOLED_ENIGOO_FIXTURE_HTML).eventName, 'Basic Fri–Sun');
  });

  const reducedPagesOnly = ENIGOO_OPEN_VALIDITY_TICKET_LINES.slice(12).join('\n');
  assert.equal(parseEnigooTicketText(reducedPagesOnly, '', DECOLED_ENIGOO_FIXTURE_HTML).eventName, 'Children aged 3–14, senior citizens, students, disabled visitors, Fri–Sun');
});

test('debug/enigoo-open-validity-no-time: a blank subject AND no ticket-type label before "Price:" throws a controlled error naming the problem, with the full raw text', () => {
  const noLabel = ENIGOO_OPEN_VALIDITY_TICKET_LINES.slice(1, 6).join('\n');
  assert.throws(
    () => parseEnigooTicketText(noLabel, '', DECOLED_ENIGOO_FIXTURE_HTML),
    (err) => {
      assert.ok(/no event name/.test(err.message), 'error message should name the missing event name');
      assert.ok(err.message.includes(noLabel), 'error message should include the full raw extracted text');
      return true;
    }
  );
});

// --- THE "VALID UNTIL" DATE ------------------------------------------------------

function enigooOpenValidityTextWithValidUntil(validUntilValue) {
  return ENIGOO_OPEN_VALIDITY_TICKET_TEXT.split('Valid until: 10. 1. 2027').join('Valid until: ' + validUntilValue);
}

test('debug/enigoo-open-validity-no-time: the "Valid until" date tolerates the zero-padded, unspaced DD.MM.YYYY shape too', () => {
  const parsed = parseEnigooTicketText(enigooOpenValidityTextWithValidUntil('10.01.2027'), ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML);
  assert.deepEqual([parsed.year, parsed.month, parsed.day], [2027, 0, 10]);
});

test('debug/enigoo-open-validity-no-time: a leap day 29. 2. 2028 is a real date (month zero-indexed)', () => {
  const parsed = parseEnigooTicketText(enigooOpenValidityTextWithValidUntil('29. 2. 2028'), ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML);
  assert.deepEqual([parsed.year, parsed.month, parsed.day], [2028, 1, 29]);
});

test('debug/enigoo-open-validity-no-time: a "Valid until" value that is not a real calendar date throws a controlled error with the full raw text (never a silently rolled-over date)', () => {
  ['29. 2. 2027', '31. 4. 2027', '0. 1. 2027', '32. 1. 2027', '10. 13. 2027', '10. 0. 2027'].forEach(function (badValue) {
    const rawText = enigooOpenValidityTextWithValidUntil(badValue);
    assert.throws(
      () => parseEnigooTicketText(rawText, ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML),
      (err) => {
        assert.ok(/not a real calendar date/.test(err.message), 'error message should name the problem for ' + badValue);
        assert.ok(err.message.includes(rawText), 'error message should include the full raw extracted text');
        return true;
      }
    );
  });
});

// --- OPTIONAL FIELDS: ticketIdentifier and the description's paragraphs ----------

test('debug/enigoo-open-validity-no-time: with no "ID:" line, ticketIdentifier is null (never throws) and the description omits the "Ticket IDs" paragraph -- the body\'s own "Please bring your ID." is never read as an identifier', () => {
  const noIds = ENIGOO_OPEN_VALIDITY_TICKET_LINES.filter(function (line) {
    return line.indexOf('ID:') !== 0;
  }).join('\n');
  const parsed = parseEnigooTicketText(noIds, ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML);

  assert.ok(DECOLED_ENIGOO_FIXTURE_HTML.indexOf('Please bring your ID.') !== -1);
  assert.equal(parsed.ticketIdentifier, null);
  assert.equal(
    parsed.description,
    [
      'Open-validity ticket, valid until 10. 1. 2027. This all-day event marks the LAST valid day (an expiry reminder), not a booked visit date.',
      'Purchased: 14. 12. 2026',
    ].join('\n\n')
  );
});

test('debug/enigoo-open-validity-no-time: with no "Purchased:" line the description omits that paragraph -- the purchase date is never required', () => {
  const noPurchased = ENIGOO_OPEN_VALIDITY_TICKET_LINES.filter(function (line) {
    return line.indexOf('Purchased:') !== 0;
  }).join('\n');
  const parsed = parseEnigooTicketText(noPurchased, ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML);

  assert.equal(parsed.ticketIdentifier, '70001');
  assert.equal(
    parsed.description,
    [
      'Open-validity ticket, valid until 10. 1. 2027. This all-day event marks the LAST valid day (an expiry reminder), not a booked visit date.',
      'Ticket IDs: 70001, 70002, 70003, 70004',
    ].join('\n\n')
  );
});

// --- THE ALL-DAY CALENDAR RESOURCE (opt-in, end EXCLUSIVE) ------------------------

test('debug/enigoo-open-validity-no-time: buildTicketAttachmentFilename names the renamed ticket PDF after the subject and the Valid-until date', () => {
  const parsed = EXPECTED_ENIGOO_OPEN_VALIDITY_PARSED_TICKET;
  assert.equal(buildTicketAttachmentFilename(parsed.eventName, parsed, parsed.ticketIdentifier), ENIGOO_OPEN_VALIDITY_EXPECTED_ATTACHMENT.title);
});

test('debug/enigoo-open-validity-no-time: buildTicketCalendarEventResource turns the all-day parsed ticket into an all-day { date } event on 2027-01-10, end EXCLUSIVE 2027-01-11, no timeZone/dateTime, tagged and attached as usual', () => {
  const built = buildTicketCalendarEventResource(EXPECTED_ENIGOO_OPEN_VALIDITY_PARSED_TICKET, 'Europe/Prague', [ENIGOO_OPEN_VALIDITY_EXPECTED_ATTACHMENT]);
  assert.deepEqual(built, EXPECTED_ENIGOO_OPEN_VALIDITY_RESOURCE);
});

test('debug/enigoo-open-validity-no-time: the all-day end date is the NEXT day across month, year and leap-day boundaries (boundary neighbours of the end-exclusive rule)', () => {
  const cases = [
    [{ year: 2027, month: 0, day: 1 }, '2027-01-01', '2027-01-02'],
    [{ year: 2027, month: 0, day: 31 }, '2027-01-31', '2027-02-01'],
    [{ year: 2027, month: 1, day: 28 }, '2027-02-28', '2027-03-01'],
    [{ year: 2028, month: 1, day: 28 }, '2028-02-28', '2028-02-29'],
    [{ year: 2028, month: 1, day: 29 }, '2028-02-29', '2028-03-01'],
    [{ year: 2027, month: 3, day: 30 }, '2027-04-30', '2027-05-01'],
    [{ year: 2026, month: 11, day: 31 }, '2026-12-31', '2027-01-01'],
  ];

  cases.forEach(function (entry) {
    const parsedTicket = Object.assign({ eventName: 'E', location: '', allDay: true, ticketIdentifier: null }, entry[0]);
    const built = buildTicketCalendarEventResource(parsedTicket, 'Europe/Prague', []);
    assert.deepEqual(built.resource.start, { date: entry[1] });
    assert.deepEqual(built.resource.end, { date: entry[2] });
  });
});

test('debug/enigoo-open-validity-no-time: all-day support is OPT-IN -- a timed parsed ticket with allDay false or absent builds the identical pre-existing timed resource', () => {
  const withoutFlag = buildTicketCalendarEventResource(ENIGOO_SHAPED_PARSED_TICKET, 'Europe/Prague', []);
  const withFalseFlag = buildTicketCalendarEventResource(Object.assign({}, ENIGOO_SHAPED_PARSED_TICKET, { allDay: false }), 'Europe/Prague', []);

  assert.deepEqual(withFalseFlag, withoutFlag);
  assert.deepEqual(withoutFlag.resource.start, { dateTime: '2026-08-15T19:00:00', timeZone: 'Europe/Prague' });
  assert.deepEqual(withoutFlag.resource.end, { dateTime: '2026-08-15T21:00:00', timeZone: 'Europe/Prague' });
});

// --- THE PDF/OCR PARSER CONTRACT'S OPT-IN THIRD (BODY) ARGUMENT ------------------

test('debug/enigoo-open-validity-no-time: TICKET_PDF_MODE_BODY_HTML_SENDERS is exactly ["no-reply@enigoo.cz"], every entry is a registered PDF/OCR parser, and none is body-sourced', () => {
  assert.deepEqual(TICKET_PDF_MODE_BODY_HTML_SENDERS, ['no-reply@enigoo.cz']);
  TICKET_PDF_MODE_BODY_HTML_SENDERS.forEach(function (senderKey) {
    assert.equal(typeof TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL[senderKey], 'function');
    assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL, senderKey), false);
  });
});

test('debug/enigoo-open-validity-no-time: ticketingInvokePdfTextParser calls an opted-in (enigoo.cz) parser with exactly (text, subject, raw HTML body) and never reads the plain body', () => {
  const calls = [];
  const message = makeEnigooOpenValidityFakeMessage(ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML, calls);
  let receivedArgs = null;
  const spyParser = function () {
    receivedArgs = Array.prototype.slice.call(arguments);
    return { spy: true };
  };

  const result = ticketingInvokePdfTextParser(spyParser, 'OCR TEXT', message, 'no-reply@enigoo.cz');

  assert.deepEqual(result, { spy: true });
  assert.deepEqual(receivedArgs, ['OCR TEXT', ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML]);
  assert.equal(calls.indexOf('getPlainBody'), -1);
});

test('debug/enigoo-open-validity-no-time: ticketingInvokePdfTextParser calls every NON-opted-in PDF/OCR parser with exactly (text, subject) and never reads the body at all -- inert for Golden Tours and Colosseum/NPÚ', () => {
  ['assistant@curatedplanet.com', 'vstupenky.npu@colosseum.eu'].forEach(function (senderKey) {
    const calls = [];
    const message = makeEnigooOpenValidityFakeMessage('a subject', '<p>an HTML body</p>', calls);
    let receivedArgs = null;
    const spyParser = function () {
      receivedArgs = Array.prototype.slice.call(arguments);
      return { spy: senderKey };
    };

    assert.deepEqual(ticketingInvokePdfTextParser(spyParser, 'OCR TEXT', message, senderKey), { spy: senderKey });
    assert.deepEqual(receivedArgs, ['OCR TEXT', 'a subject']);
    assert.deepEqual(calls, ['getSubject']);
  });
});

test('debug/enigoo-open-validity-no-time: END TO END through the seam -- ticketingInvokePdfTextParser(parseEnigooTicketText, <real OCR text>, <message with the real subject and real HTML body>, enigoo.cz) gives the expected all-day ticket', () => {
  const calls = [];
  const message = makeEnigooOpenValidityFakeMessage(ENIGOO_OPEN_VALIDITY_SUBJECT, DECOLED_ENIGOO_FIXTURE_HTML, calls);
  assert.deepEqual(
    ticketingInvokePdfTextParser(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL['no-reply@enigoo.cz'], ENIGOO_OPEN_VALIDITY_TICKET_TEXT, message, 'no-reply@enigoo.cz'),
    EXPECTED_ENIGOO_OPEN_VALIDITY_PARSED_TICKET
  );
});

test('debug/enigoo-open-validity-no-time: a duck-typed message with NO getBody method still parses (location \'\') -- never throws for a missing body', () => {
  const message = { getSubject: function () { return ENIGOO_OPEN_VALIDITY_SUBJECT; } };
  assert.deepEqual(
    ticketingInvokePdfTextParser(parseEnigooTicketText, ENIGOO_OPEN_VALIDITY_TICKET_TEXT, message, 'no-reply@enigoo.cz'),
    Object.assign({}, EXPECTED_ENIGOO_OPEN_VALIDITY_PARSED_TICKET, { location: '' })
  );
});

test('debug/enigoo-open-validity-no-time: processTicketPdfAttachment (GAS-only, not unit-testable) parses through the ticketingInvokePdfTextParser seam, never by calling the parser directly', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', '07-action-ticketing-portals.js'), 'utf8');
  const start = source.indexOf('function processTicketPdfAttachment(');
  const end = source.indexOf('function processTicketFromMessageBody(');
  assert.ok(start !== -1 && end > start);
  const body = source.slice(start, end);

  assert.ok(body.indexOf('ticketingInvokePdfTextParser(parseTicketText, extractedText, message, senderKey)') !== -1);
  assert.equal(body.indexOf('parseTicketText(extractedText'), -1);
});

// =============================================================================
// quick-261225-jck: Cinema City (noreply@cinemacity.cz), the TWELFTH portal,
// BODY-SOURCED from an HTML table in its raw HTML
// =============================================================================
//
// MIME facts (the real decoded sample): multipart/mixed with ONE text/html
// part (about 102,000 bytes, more than half CSS) and ONE application/pdf
// part named "PrintAtHome-<15 digits>.pdf" in plain ASCII (no RFC 2047
// caveat) -- there is NO text/plain part at all, so this portal is read
// from the RAW HTML (TICKET_BODY_RAW_HTML_SENDERS), like GoOut. The body
// repeats everything twice (Czech, then English, identical values) inside a
// real HTML TABLE: one header row of column labels, one value row, in the
// SAME column order -- not inline "Label: value" text and not schema.org
// microdata, so this is a genuinely new extraction TECHNIQUE needing its
// own generic table reader (ticketingReadLeafTables) plus a parser that
// pairs each value to its header by column index.
//
// D-13 FIXTURE PROVENANCE: real structure and values (venue, film, dates,
// screen, seat, prices, company data) are kept. The order number and the
// greeting name are FICTIONAL -- substituted for the same reason Golden
// Tours and Colosseum/NPÚ substituted theirs: the real order number is
// printed beside the ticket's own entry QR code and may be usable to
// collect the tickets at the box office, and this test file is published to
// a public repo around the real 28 Dec 2026 screening. The real buyer's
// full name is NOT in the greeting at all -- it exists only in Microsoft
// Office document-properties metadata in the HTML <head> (a third party's
// name, the email template's own editor/author), alongside an internal
// SharePoint URL; this fixture omits that block entirely.

const CINEMA_CITY_FIXTURE_HTML = `<!DOCTYPE html>
<html lang="cs" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
    <meta charset="UTF-8">
    <title>Potvrzení transakce</title>
    <style type="text/css">
        #lev-customer_confirmation #templateBody .mcnTextContent { font-size: 16px !important; }
    </style>
</head>
<body style="height: 100%;margin: 0;padding: 0;width: 100%;background-color: #FFFFFF;">
<!--*|IF:MC_PREVIEW_TEXT|*-->
<!--[if !gte mso 9]><!----><span class="mcnPreviewText" style="display:none; font-size:0px;"></span>
<!--<![endif]-->
<!--*|END:IF|*-->
<center id="lev-customer_confirmation">
<table align="center" border="0" cellpadding="0" cellspacing="0" width="640" id="bodyTable">
<tr>
<td align="center" valign="top" id="bodyCell">
<!--[if (gte mso 9)|(IE)]>
<table align="center" border="0" cellspacing="0" cellpadding="0" width="600" style="width:600px;">
<tr>
<td align="center" valign="top" width="600" style="width:600px;">
<![endif]-->
<table border="0" cellpadding="0" cellspacing="0" width="100%" class="templateContainer">
<tr>
<td valign="top" id="templateHeader">
    <!--[if mso]>
    <table align="left" border="0" cellspacing="0" cellpadding="0" width="100%"
           style="width:100%;">
        <tr>
    <![endif]-->
    <table align="left" border="0" cellpadding="0" cellspacing="0" width="100%" class="mcnTextContentContainer">
        <tbody>
        <tr>
            <td valign="top" class="mcnTextContent" style="line-height: 100%; padding-bottom: 20px;">
                <i><font style="font-size: 12px;"><b>FOR ENGLISH PLEASE SCROLL DOWN OR <a href="#ENG">CLICK HERE</a></b></font></i>
            </td>
        </tr>
        <tr>
            <td valign="top" class="mcnTextContent" style="line-height: 100%;">
                <b style="text-align: left; font-size: 18px;">POTVRZENÍ OBJEDNÁVKY (Daňový doklad)</b>
            </td>
        </tr>
        <tr>
            <td valign="top" class="mcnTextContent" style="line-height: 100%;">
                <p style="text-align: left;">Číslo objednávky/dokladu: <span style="color: #f5821e">12345-67890-12345</span></p>
            </td>
        </tr>
        </tbody>
    </table>
    <!--[if mso]>
    </tr>
    </table>
    <![endif]-->
</td>
</tr>
<tr>
<td valign="top" id="templateBody">
    <table align="left" border="0" cellpadding="0" cellspacing="0" width="100%" class="mcnTextContentContainer">
        <tbody>
        <tr>
            <td valign="top" class="mcnTextContent" style="padding: 0px 0px 9px; line-height: 100%;">
                <div dir="ltr" style="text-align: left; color: #f5821e">Dobrý den 
                <strong>Jan</strong>,
                </div>
            </td>
        </tr>
        <tr>
            <td valign="top" class="mcnTextContent" style="padding: 0px 0px 9px; line-height: 100%;">
                <div dir="ltr" style="text-align: left;">
                    Děkujeme, že jste se rozhodli navštívit Cinema City
 Slovanský dům!
                </div>
            </td>
        </tr>
        </tbody>
    </table>
    <table align="left" border="0" cellpadding="0" cellspacing="0" width="100%" class="mcnTextContentContainer">
        <tbody>
        <tr>
            <td valign="top" class="mcnTextContent" style="padding: 18px 0; line-height: 100%;">
                <h2 dir="ltr" style="text-align: left;">DETAILY OBJEDNÁVKY:

</h2>
            </td>
        </tr>
        </tbody>
    </table>
    <table align="center" border="0" cellpadding="0" cellspacing="0" style="max-width:100%; min-width:100%;" width="100%">
        <tbody>
            <tr> 
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 24px; font-weight: bold;"> Datum a čas </td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 24px; font-weight: bold;"> Název filmu </td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 24px; font-weight: bold;"> Sál </td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 24px; font-weight: bold;"> Počet vstupenek </td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 24px; font-weight: bold;"> Řada a sedadlo </td>
            </tr>
            <tr>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 32px;" valign="top">28/12/2026 19:20</td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 32px;" valign="top">Duna: část třetí</td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 32px;" valign="top">Sál 05</td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 32px;" valign="top">1</td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 32px;" valign="top">Řada: 7,  Sedadlo: 5  </td>
            </tr>
        </tbody>
    </table>
    <table align="left" border="0" cellpadding="0" cellspacing="0" width="100%" class="mcnTextContentContainer">
        <tbody>
        <tr>
            <td valign="top" class="mcnTextContent" style="padding: 18px 0px; text-align: right;">
                <strong dir="ltr" style="text-align: right; font-size: 16px;">Celkem:<span dir="ltr">319,00\u00a0Kč</span>
                </strong>
                <!-- Added service fee and VAT section -->
                <br>
                <small dir="ltr" style="text-align: right; font-size: 10px;">Manipulační poplatek:<span dir="ltr"> 24Kč</span>                <!-- total of service fees in transaction -->
                </small><br>
                <small dir="ltr" style="text-align: right; font-size: 10px;">Sazba DPH:<span dir="ltr"> 12%</span>                               <!-- VAT pulled from system and not hardcoded -->
                </small><br>
                <small dir="ltr" style="text-align: right; font-size: 10px;">Datum a čas transakce:<span dir="ltr"> 25/12/2026 13:43</span>        <!-- Date and time of transaction -->
                </small>
                <!-- END -->
            </td>
        </tr>
        <tr>
            <td valign="top" class="mcnTextContent" style="padding: 18px 0px; text-align: leftt;">
                <strong dir="ltr" style="text-align: left; font-size: 14px;">Cinema City Czech s.r.o. </span>
                </strong>
                <br>
                <small dir="ltr" style="text-align: right; font-size: 14px;">5. května 1746/22, 140 00 Praha 4 <br>
                IC: 26449242, DIC: CZ26449242<br>
                OR vedený Mestským soudem v Praze oddíl B., vložka 82991
                </small>
            </td>
        </tr>
        </tbody>
    </table>
    <br>
    <table align="left" border="0" cellpadding="0" cellspacing="0" width="100%" class="mcnTextContentContainer">
        <tbody>
        <tr>
            <td valign="top" class="mcnTextContent" style="line-height: 100%;">
                <b style="text-align: left; font-size: 18px;">ORDER CONFIRMATION (Invoice)</b>
            </td>
        </tr>
        <tr>
            <td valign="top" class="mcnTextContent" style="line-height: 100%;">
                <p style="text-align: left;">Booking number: <span style="color: #f5821e">12345-67890-12345</span></p>
            </td>
        </tr>
        <tr>
            <td valign="top" class="mcnTextContent" style="padding: 0px 0px 9px; line-height: 100%;">
                <div dir="ltr" style="text-align: left; color: #f5821e">Hello <strong>Jan</strong>,
                </div>
            </td>
        </tr>
        <tr>
            <td valign="top" class="mcnTextContent" style="padding: 0px 0px 9px; line-height: 100%;">
                <div dir="ltr" style="text-align: left;">
                    Thank you for your ticket purchase to Cinema City Slovanský dům
                </div>
            </td>
        </tr>
        <tr>
            <td valign="top" class="mcnTextContent" style="padding: 18px 0; line-height: 100%;">
                <h2 dir="ltr" style="text-align: left;">Order details:</h2>
            </td>
        </tr>
        </tbody>
    </table>
    <table align="center" border="0" cellpadding="0" cellspacing="0" style="max-width:100%; min-width:100%;" width="100%">
        <tbody>
            <tr> 
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 24px; font-weight: bold;"> Date and Hour </td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 24px; font-weight: bold;"> Film Title </td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 24px; font-weight: bold;"> Screen </td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 24px; font-weight: bold;"> No of Tickets </td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 24px; font-weight: bold;"> Row and Seat </td>
            </tr>
            <tr>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 32px;" valign="top">28/12/2026 19:20</td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 32px;" valign="top">Duna: část třetí</td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 32px;" valign="top">Sál 05</td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 32px;" valign="top">1</td>
                <td align="center" style="border-bottom: solid 1px #DDDDDD; font-size: 12px; line-height: 32px;" valign="top">Row: 7,  Seat: 5 </td>
            </tr>
        </tbody>
    </table>
    <table align="left" border="0" cellpadding="0" cellspacing="0" width="100%" class="mcnTextContentContainer">
        <tbody>
        <tr>
            <td valign="top" class="mcnTextContent" style="padding: 18px 0px; text-align: right;">
                <strong dir="ltr" style="text-align: right; font-size: 16px;">Total: <span dir="ltr">319,00\u00a0Kč</span>
                </strong>
                <br>
                <small dir="ltr" style="text-align: right; font-size: 10px;">Convenience fee:<span dir="ltr"> 24Kč</span>                      <!-- total of service fees in transaction -->
                </small><br>
                <small dir="ltr" style="text-align: right; font-size: 10px;">Transaction date:<span dir="ltr"> 25/12/2026 13:43</span>              <!-- Date and time of transaction -->
                </small>
            </td>
        </tr>
        </tbody>
    </table>
</td>
</tr>
</table>
<!--[if (gte mso 9)|(IE)]>
</td>
</tr>
</table>
<![endif]-->
</td>
</tr>
</table>
</center>
</body>
</html>`;

const CINEMA_CITY_FIXTURE_FROM = 'Cinema City <noreply@cinemacity.cz>';
const CINEMA_CITY_FIXTURE_SUBJECT = 'Potvrzení transakce v Cinema City Slovanský dům';
const CINEMA_CITY_FIXTURE_RECEIVED_DATE = new Date(Date.UTC(2026, 11, 25, 12, 44, 1));
const CINEMA_CITY_FIXTURE_TICKET_PDF_NAME = 'PrintAtHome-123456789012345.pdf';

// CINEMA_CITY_FIXTURE_MARKETING_HTML -- a fictional newsletter: a table with
// a date but no order-details table at all (no "Název filmu"/"Film Title"
// column), used by the content-detector/admission tests (D-09, Task 2).
const CINEMA_CITY_FIXTURE_MARKETING_HTML =
  '<html><body><p>Novinky v Cinema City Slovanský dům</p><table><tr><td>Datum a čas</td><td>Kino</td></tr><tr><td>28/12/2026 19:20</td><td>Slovanský dům</td></tr></table></body></html>';

// EXPECTED_CINEMA_CITY_DESCRIPTION -- six paragraphs joined by '\n\n':
// eventName; location; the date/time cell's own raw text; the one ticket
// line (screen | seat | count label); the total+fee block (joined by a
// single '\n', not a blank line); the order-number paragraph (D-07's
// dashed, human-searchable form).
const EXPECTED_CINEMA_CITY_DESCRIPTION = [
  'Duna: část třetí',
  'Cinema City Slovanský dům',
  '28/12/2026 19:20',
  'Sál 05 | Řada: 7, Sedadlo: 5 | Počet vstupenek: 1',
  ['Celkem: 319,00 Kč', 'Manipulační poplatek: 24Kč'].join('\n'),
  'Číslo objednávky: 12345-67890-12345',
].join('\n\n');

const EXPECTED_CINEMA_CITY_PARSED_TICKET = {
  eventName: 'Duna: část třetí',
  location: 'Cinema City Slovanský dům',
  year: 2026,
  month: 11,
  day: 28,
  hour: 19,
  minute: 20,
  ticketIdentifier: '123456789012345',
  description: EXPECTED_CINEMA_CITY_DESCRIPTION,
};

// EXPECTED_CINEMA_CITY_RESOURCE -- no explicit end in the parsed ticket, so
// the shared 120-minute DEFAULT_EVENT_DURATION_MINUTES default applies
// (19:20 + 2h = 21:20).
const EXPECTED_CINEMA_CITY_RESOURCE = {
  summary: 'Duna: část třetí',
  location: 'Cinema City Slovanský dům',
  start: { dateTime: '2026-12-28T19:20:00', timeZone: 'Europe/Prague' },
  end: { dateTime: '2026-12-28T21:20:00', timeZone: 'Europe/Prague' },
  description: EXPECTED_CINEMA_CITY_DESCRIPTION,
  extendedProperties: { private: { ticketIdentifier: '123456789012345' } },
};

/**
 * cinemaCityRealAttachments -- a fresh array holding the one real PrintAtHome
 * PDF attachment, copyBlob returning a fake application/pdf blob (D-10).
 */
function cinemaCityRealAttachments() {
  return [
    Object.assign(fakeAttachment(CINEMA_CITY_FIXTURE_TICKET_PDF_NAME, 'application/pdf'), {
      copyBlob: function () {
        return entradioFakeBlob('application/pdf');
      },
    }),
  ];
}

/**
 * cinemaCityRealShapedMessage -- the real-shaped Cinema City confirmation,
 * modeled on gooutRealShapedMessage. getPlainBody() THROWS unless
 * overrides.plainBody is explicitly supplied -- passing a test proves
 * processTicketFromMessageBody never calls it for this raw-HTML sender
 * (D-02).
 */
function cinemaCityRealShapedMessage(overrides) {
  const opts = overrides || {};

  return {
    getFrom: function () {
      return CINEMA_CITY_FIXTURE_FROM;
    },
    getBody: function () {
      return Object.prototype.hasOwnProperty.call(opts, 'htmlBody') ? opts.htmlBody : CINEMA_CITY_FIXTURE_HTML;
    },
    getPlainBody: function () {
      if (Object.prototype.hasOwnProperty.call(opts, 'plainBody')) {
        return opts.plainBody;
      }
      throw new Error('getPlainBody must not be called for a raw-HTML sender (D-02)');
    },
    getSubject: function () {
      return Object.prototype.hasOwnProperty.call(opts, 'subject') ? opts.subject : CINEMA_CITY_FIXTURE_SUBJECT;
    },
    getDate: function () {
      return CINEMA_CITY_FIXTURE_RECEIVED_DATE;
    },
    getAttachments: function () {
      return Object.prototype.hasOwnProperty.call(opts, 'attachments') ? opts.attachments : cinemaCityRealAttachments();
    },
  };
}

// --- THE TRACER: appliesTo + resolveTicketProcessingJobs + run, end to end -

test('quick-261225-jck: TICKETING_PORTALS_ACTION.appliesTo is true for the real-shaped Cinema City confirmation, read from the raw HTML (D-01, D-02, D-09)', () => {
  const thread = smsticketOneMessageThread(cinemaCityRealShapedMessage());
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), true);
});

test('quick-261225-jck: resolveTicketProcessingJobs gives exactly ONE job for the real-shaped Cinema City message: mode "body", the message by identity, portal noreply@cinemacity.cz (D-01)', () => {
  const message = cinemaCityRealShapedMessage();
  const jobs = resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION.config.ticketingPortals);

  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].mode, 'body');
  assert.strictEqual(jobs[0].message, message);
  assert.equal(jobs[0].portal.identifyingEmail, 'noreply@cinemacity.cz');
});

test('quick-261225-jck TRACER: TICKETING_PORTALS_ACTION.run on the real-shaped Cinema City thread produces exactly ONE insert whose resource deepEquals EXPECTED_CINEMA_CITY_RESOURCE, with no attachments key, zero Drive copies, zero fetches, getPlainBody never called, and the recorded Calendar.Events.list options carry privateExtendedProperty ticketIdentifier=123456789012345 (D-01, D-02, D-03, D-05, D-06, D-07, D-11)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    const recordedListParams = [];
    const realList = global.Calendar.Events.list;
    global.Calendar.Events.list = function (calendarId, params) {
      recordedListParams.push(params);
      return realList(calendarId, params);
    };

    const thread = smsticketOneMessageThread(cinemaCityRealShapedMessage());
    TICKETING_PORTALS_ACTION.run(thread);

    assert.equal(calls.inserted.length, 1);
    const insertCall = calls.inserted[0];
    assert.equal(insertCall.calendarId, 'DEFAULT_CAL');
    assert.deepEqual(insertCall.resource, EXPECTED_CINEMA_CITY_RESOURCE);
    assert.equal(Object.prototype.hasOwnProperty.call(insertCall.resource, 'attachments'), false);
    assert.deepEqual(insertCall.optionalArgs, {});

    assert.equal(calls.created.length, 0);
    assert.equal(calls.fetched.length, 0);
    assert.equal(calls.notified.length, 0);

    assert.ok(
      recordedListParams.some(function (p) {
        return p && p.privateExtendedProperty === 'ticketIdentifier=123456789012345';
      }),
      'expected a Calendar.Events.list call with privateExtendedProperty ticketIdentifier=123456789012345'
    );
  });
});

// --- parseCinemaCityTicketHtml, on the real fixture (D-03 to D-08) --------

test('quick-261225-jck: parseCinemaCityTicketHtml(CINEMA_CITY_FIXTURE_HTML, ...) deepEquals EXPECTED_CINEMA_CITY_PARSED_TICKET (D-03, D-05, D-06, D-07)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_FIXTURE_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
  assert.deepEqual(parsed, EXPECTED_CINEMA_CITY_PARSED_TICKET);
});

test('quick-261225-jck: the digits of CINEMA_CITY_FIXTURE_TICKET_PDF_NAME equal the parsed ticketIdentifier (D-07)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_FIXTURE_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
  const pdfDigits = CINEMA_CITY_FIXTURE_TICKET_PDF_NAME.replace(/\D/g, '');
  assert.equal(pdfDigits, parsed.ticketIdentifier);
});

// --- ticketingReadLeafTables, the generic HTML TABLE READER (D-03) --------

test('quick-261225-jck: ticketingReadLeafTables returns only the INNERMOST table when one table is nested inside another', () => {
  const html = '<table><tr><td><table><tr><td>inner</td></tr></table></td></tr></table>';
  const tables = ticketingReadLeafTables(html);

  assert.equal(tables.length, 1);
  assert.deepEqual(tables[0], [['inner']]);
});

test('quick-261225-jck: ticketingReadLeafTables treats both <th> and <td> as cells', () => {
  const html = '<table><tr><th>Header</th><td>Value</td></tr></table>';
  assert.deepEqual(ticketingReadLeafTables(html), [[['Header', 'Value']]]);
});

test('quick-261225-jck: ticketingReadLeafTables folds &nbsp; to a plain space and keeps an empty cell as \'\'', () => {
  const html = '<table><tr><td>foo&nbsp;bar</td><td></td></tr></table>';
  assert.deepEqual(ticketingReadLeafTables(html), [[['foo bar', '']]]);
});

test('quick-261225-jck: ticketingReadLeafTables ignores a table that lives entirely inside an HTML comment', () => {
  const html = '<!-- <table><tr><td>ghost</td></tr></table> --><table><tr><td>real</td></tr></table>';
  assert.deepEqual(ticketingReadLeafTables(html), [[['real']]]);
});

test('quick-261225-jck: ticketingReadLeafTables never throws on null/undefined/empty input', () => {
  assert.deepEqual(ticketingReadLeafTables(null), []);
  assert.deepEqual(ticketingReadLeafTables(undefined), []);
  assert.deepEqual(ticketingReadLeafTables(''), []);
});

// KILLS THE "row/cell patterns unbounded on unclosed tags" MUTANT (Rule-1
// fix found while verifying T-261225-05's own claim): TICKETING_LEAF_TABLE_
// PATTERN was already bounded by a negated lookahead, but
// TICKETING_TABLE_ROW_PATTERN/TICKETING_TABLE_CELL_PATTERN originally had
// none -- an unclosed <tr> or <td> repeated 60,000 times made every failed
// non-greedy match rescan the remaining text, an O(N^2) blowup measured at
// ~12.8s each before the same negated-lookahead bound was applied to both.
// 2000ms is generous headroom over the <10ms this now takes; a real
// regression back to O(N^2) would blow well past it.
test('quick-261225-jck: ticketingReadLeafTables stays well under 2s on 60,000 unclosed <tr> or <td> tags (T-261225-05 regression guard)', () => {
  const unclosedRows = '<table>' + '<tr>b'.repeat(60000) + '</table>';
  const startRows = Date.now();
  ticketingReadLeafTables(unclosedRows);
  assert.ok(Date.now() - startRows < 2000, 'unclosed <tr> tags must not cause quadratic blowup');

  const unclosedCells = '<table><tr>' + '<td>c'.repeat(60000) + '</tr></table>';
  const startCells = Date.now();
  ticketingReadLeafTables(unclosedCells);
  assert.ok(Date.now() - startCells < 2000, 'unclosed <td> tags must not cause quadratic blowup');
});

// --- Registries (D-01, D-02, D-09, D-10) -----------------------------------

test('quick-261225-jck: the parser, detector, PDF finder and raw-HTML list all carry noreply@cinemacity.cz', () => {
  assert.strictEqual(TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL['noreply@cinemacity.cz'], parseCinemaCityTicketHtml);
  assert.strictEqual(TICKET_BODY_CONTENT_DETECTORS_BY_IDENTIFYING_EMAIL['noreply@cinemacity.cz'], cinemaCityHtmlHasOrderTable);
  assert.strictEqual(TICKET_BODY_MODE_PDF_FINDERS_BY_IDENTIFYING_EMAIL['noreply@cinemacity.cz'], findCinemaCityTicketPdfAttachment);
  assert.ok(TICKET_BODY_RAW_HTML_SENDERS.indexOf('noreply@cinemacity.cz') !== -1);
});

test('quick-261225-jck: noreply@cinemacity.cz is absent from TICKET_TEXT_PARSERS, TICKET_ICS_MODE_SENDERS and TICKET_BODY_MODE_ATTACHMENT_FETCHERS (D-01)', () => {
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_TEXT_PARSERS_BY_IDENTIFYING_EMAIL, 'noreply@cinemacity.cz'), false);
  assert.equal(TICKET_ICS_MODE_SENDERS.indexOf('noreply@cinemacity.cz'), -1);
  assert.equal(Object.prototype.hasOwnProperty.call(TICKET_BODY_MODE_ATTACHMENT_FETCHERS_BY_IDENTIFYING_EMAIL, 'noreply@cinemacity.cz'), false);
});

// --- The twelfth config entry (D-11, D-12) ---------------------------------

test('quick-261225-jck: ticketingPortals[11] deepEquals the shipped Cinema City entry, and resolveTicketingCalendarId falls back to the passed default (D-11, D-12)', () => {
  const portals = TICKETING_PORTALS_ACTION.config.ticketingPortals;
  const twelfthPortal = portals[11];

  assert.deepEqual(twelfthPortal, { identifyingEmail: 'noreply@cinemacity.cz', calendarId: null, insertPdfIntoEvent: false });
  assert.equal(resolveTicketingCalendarId(twelfthPortal, 'DEFAULT_CAL'), 'DEFAULT_CAL');
});

// =============================================================================
// quick-261225-jck Task 2: DERIVED variants (D-03..D-10), expansion coverage
// for Cinema City. Every variant below is built from CINEMA_CITY_FIXTURE_HTML
// (or from CINEMA_CITY_CZECH_VALUE_ROW, itself SLICED out of the fixture by
// locating its own <tr>...</tr>, never hand-retyped) by a targeted
// split/join -- the same GOOUT_DERIVED_* convention used earlier in this
// file. Every throw is asserted through one shared helper so the
// "every message ends with the complete raw HTML" diagnostic is never
// forgotten on a single test.
// =============================================================================

function assertCinemaCityThrows(fn, html, expectedPrefix) {
  assert.throws(fn, function (err) {
    return err.message.indexOf(expectedPrefix) === 0 && err.message.indexOf('. Full raw HTML body:\n' + html) !== -1;
  });
}

// The exact Czech value row, sliced out by locating its own <tr>...</tr>
// around the known date/time cell -- never hand-retyped, so no
// whitespace/CRLF-matching risk.
const CINEMA_CITY_CZECH_ROW_START = CINEMA_CITY_FIXTURE_HTML.lastIndexOf('<tr>', CINEMA_CITY_FIXTURE_HTML.indexOf('28/12/2026 19:20'));
const CINEMA_CITY_CZECH_ROW_END = CINEMA_CITY_FIXTURE_HTML.indexOf('</tr>', CINEMA_CITY_CZECH_ROW_START) + '</tr>'.length;
const CINEMA_CITY_CZECH_VALUE_ROW = CINEMA_CITY_FIXTURE_HTML.slice(CINEMA_CITY_CZECH_ROW_START, CINEMA_CITY_CZECH_ROW_END);

// --- Multi-seat (D-08) derived HTML -----------------------------------------

// DERIVED: a second value row, differing only in the seat ('Sedadlo: 6')
const CINEMA_CITY_DERIVED_TWO_SEATS_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(
  CINEMA_CITY_CZECH_VALUE_ROW + '\n' + CINEMA_CITY_CZECH_VALUE_ROW.split('Sedadlo: 5').join('Sedadlo: 6')
);

// DERIVED: one row, count 2, a seat cell listing two seats
const CINEMA_CITY_MULTI_SEAT_VALUE_ROW = CINEMA_CITY_CZECH_VALUE_ROW
  .split('valign="top">1</td>')
  .join('valign="top">2</td>')
  .split('Řada: 7,  Sedadlo: 5  ')
  .join('Řada: 7, Sedadlo: 5, 6');
const CINEMA_CITY_DERIVED_MULTI_SEAT_ONE_ROW_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(CINEMA_CITY_MULTI_SEAT_VALUE_ROW);

// DERIVED: a second value row at a DIFFERENT screening time -- a hard failure
const CINEMA_CITY_DERIVED_SECOND_SCREENING_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(
  CINEMA_CITY_CZECH_VALUE_ROW + '\n' + CINEMA_CITY_CZECH_VALUE_ROW.split('28/12/2026 19:20').join('28/12/2026 21:30')
);

// DERIVED: a second value row with an EMPTY date cell -- also a hard failure,
// never silently picked
const CINEMA_CITY_DERIVED_SECOND_ROW_EMPTY_DATE_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(
  CINEMA_CITY_CZECH_VALUE_ROW + '\n' + CINEMA_CITY_CZECH_VALUE_ROW.split('valign="top">28/12/2026 19:20</td>').join('valign="top"></td>')
);

// --- Table shape (D-03, D-04) derived HTML ----------------------------------

// DERIVED: empty seat cell
const CINEMA_CITY_DERIVED_EMPTY_SEAT_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(
  CINEMA_CITY_CZECH_VALUE_ROW.split('valign="top">Řada: 7,  Sedadlo: 5  </td>').join('valign="top"></td>')
);

// DERIVED: swap the Sál / Počet vstupenek COLUMNS (both header labels and the
// corresponding values, moved together) -- proves column-index pairing, not
// position. \u0001 placeholders avoid the two swaps colliding with each other.
const CINEMA_CITY_DERIVED_SWAPPED_COLUMNS_HTML = CINEMA_CITY_FIXTURE_HTML
  .split('> Sál </td>')
  .join('> \u0001SWAP\u0001 </td>')
  .split('> Počet vstupenek </td>')
  .join('> Sál </td>')
  .split('> \u0001SWAP\u0001 </td>')
  .join('> Počet vstupenek </td>')
  .split('valign="top">Sál 05</td>')
  .join('valign="top">\u0001SWAP\u0001</td>')
  .split('valign="top">1</td>')
  .join('valign="top">Sál 05</td>')
  .split('valign="top">\u0001SWAP\u0001</td>')
  .join('valign="top">1</td>');

// DERIVED: a trailing all-empty spacer row after the value row -- ignored
const CINEMA_CITY_DERIVED_TRAILING_SPACER_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(
  CINEMA_CITY_CZECH_VALUE_ROW + '\n            <tr><td></td><td></td><td></td><td></td><td></td></tr>'
);

// DERIVED: the value row missing its LAST (seat) cell -- 4 cells, 5 expected
const CINEMA_CITY_MISSING_CELL_SEAT_TD_START = CINEMA_CITY_CZECH_VALUE_ROW.lastIndexOf('<td', CINEMA_CITY_CZECH_VALUE_ROW.indexOf('Řada: 7'));
const CINEMA_CITY_MISSING_CELL_VALUE_ROW = CINEMA_CITY_CZECH_VALUE_ROW.slice(0, CINEMA_CITY_MISSING_CELL_SEAT_TD_START) + '</tr>';
const CINEMA_CITY_DERIVED_MISSING_CELL_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(CINEMA_CITY_MISSING_CELL_VALUE_ROW);

// DERIVED: the Czech header survives with NO value row at all -- a hard failure
const CINEMA_CITY_DERIVED_NO_VALUE_ROW_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join('');

// DERIVED: the Czech "Název filmu" header renamed -- falls back to English
const CINEMA_CITY_DERIVED_CZECH_FILM_RENAMED_HTML = CINEMA_CITY_FIXTURE_HTML.split('> Název filmu </td>').join('> Film </td>');

// --- Date (D-05) derived HTML ------------------------------------------------

const CINEMA_CITY_DERIVED_MONTH_13_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(
  CINEMA_CITY_CZECH_VALUE_ROW.split('28/12/2026 19:20').join('28/13/2026 19:20')
);
const CINEMA_CITY_DERIVED_DAY_32_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(
  CINEMA_CITY_CZECH_VALUE_ROW.split('28/12/2026 19:20').join('32/12/2026 19:20')
);
const CINEMA_CITY_DERIVED_HOUR_24_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(
  CINEMA_CITY_CZECH_VALUE_ROW.split('28/12/2026 19:20').join('28/12/2026 24:20')
);
const CINEMA_CITY_DERIVED_MINUTE_60_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(
  CINEMA_CITY_CZECH_VALUE_ROW.split('28/12/2026 19:20').join('28/12/2026 19:60')
);
const CINEMA_CITY_DERIVED_DOTTED_DATE_HTML = CINEMA_CITY_FIXTURE_HTML.split(CINEMA_CITY_CZECH_VALUE_ROW).join(
  CINEMA_CITY_CZECH_VALUE_ROW.split('28/12/2026 19:20').join('28.12.2026 19:20')
);

// DERIVED: the date/time cell emptied in BOTH tables (Czech AND English) --
// proves the parser never falls back to "Datum a čas transakce"/"Transaction
// date" (the purchase timestamp)
const CINEMA_CITY_DERIVED_NO_DATE_BOTH_HTML = CINEMA_CITY_FIXTURE_HTML.split('valign="top">28/12/2026 19:20</td>').join('valign="top"></td>');

// --- Venue (D-06) derived HTML -----------------------------------------------

const CINEMA_CITY_DERIVED_CZECH_VENUE_ALTERED_HTML = CINEMA_CITY_FIXTURE_HTML.split('rozhodli navštívit').join('šli se podívat na');
const CINEMA_CITY_DERIVED_BOTH_VENUE_ALTERED_HTML = CINEMA_CITY_DERIVED_CZECH_VENUE_ALTERED_HTML.split('ticket purchase to').join('went to see a film at');

// --- Order number (D-07) derived HTML ----------------------------------------

const CINEMA_CITY_DERIVED_CZECH_ORDER_LABEL_ALTERED_HTML = CINEMA_CITY_FIXTURE_HTML.split('Číslo objednávky/dokladu:').join('Číslo objednávky/dokladu XX:');
const CINEMA_CITY_DERIVED_BOTH_ORDER_LABELS_ALTERED_HTML = CINEMA_CITY_DERIVED_CZECH_ORDER_LABEL_ALTERED_HTML.split('Booking number:').join('Booking num:');

// --- Optional amounts derived HTML -------------------------------------------

const CINEMA_CITY_DERIVED_NO_AMOUNTS_HTML = CINEMA_CITY_FIXTURE_HTML
  .split('Celkem:<span dir="ltr">319,00\u00a0Kč</span>')
  .join('Celkem:<span dir="ltr"></span>')
  .split('Total: <span dir="ltr">319,00\u00a0Kč</span>')
  .join('Total: <span dir="ltr"></span>')
  .split('Manipulační poplatek:<span dir="ltr"> 24Kč</span>')
  .join('Manipulační poplatek:<span dir="ltr"></span>')
  .split('Convenience fee:<span dir="ltr"> 24Kč</span>')
  .join('Convenience fee:<span dir="ltr"></span>');

// --- Tests: multi-seat (D-08) ------------------------------------------------

test('quick-261225-jck: two value rows differing only in seat collapse into ONE ticket with two ticket lines, same identifier (D-08)', () => {
  assert.notEqual(CINEMA_CITY_DERIVED_TWO_SEATS_HTML, CINEMA_CITY_FIXTURE_HTML);
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_TWO_SEATS_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
  assert.equal(parsed.ticketIdentifier, '123456789012345');
  assert.ok(parsed.description.indexOf('Sál 05 | Řada: 7, Sedadlo: 5 | Počet vstupenek: 1') !== -1);
  assert.ok(parsed.description.indexOf('Sál 05 | Řada: 7, Sedadlo: 6 | Počet vstupenek: 1') !== -1);
});

test('quick-261225-jck: a single row with count 2 and a seat cell listing two seats gives ONE ticket line ending "Počet vstupenek: 2" (D-08)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_MULTI_SEAT_ONE_ROW_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
  assert.ok(parsed.description.indexOf('Sál 05 | Řada: 7, Sedadlo: 5, 6 | Počet vstupenek: 2') !== -1);
});

test('quick-261225-jck: a second value row at a different screening time throws "more than one distinct screening" (D-08)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_SECOND_SCREENING_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_SECOND_SCREENING_HTML,
    'Unrecognized Cinema City ticket HTML: the order-details table carries more than one distinct screening'
  );
});

test('quick-261225-jck: a second value row with an empty date cell ALSO throws "more than one distinct screening" -- never silently picked (D-08)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_SECOND_ROW_EMPTY_DATE_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_SECOND_ROW_EMPTY_DATE_HTML,
    'Unrecognized Cinema City ticket HTML: the order-details table carries more than one distinct screening'
  );
});

test('quick-261225-jck: TICKETING_PORTALS_ACTION.run on the two-seat variant still gives exactly ONE insert (D-08)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    const thread = smsticketOneMessageThread(cinemaCityRealShapedMessage({ htmlBody: CINEMA_CITY_DERIVED_TWO_SEATS_HTML }));
    TICKETING_PORTALS_ACTION.run(thread);
    assert.equal(calls.inserted.length, 1);
  });
});

// --- Tests: table shape (D-03, D-04) ------------------------------------------

test('quick-261225-jck: an empty seat cell still parses, the ticket line becomes "Sál 05 | Počet vstupenek: 1" (seat simply omitted) (D-04)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_EMPTY_SEAT_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
  assert.ok(parsed.description.indexOf('Sál 05 | Počet vstupenek: 1') !== -1);
});

test('quick-261225-jck: swapping the Sál and Počet vstupenek columns (both header labels and values) gives an UNCHANGED parsed ticket -- paired by column index, not position (D-03)', () => {
  assert.notEqual(CINEMA_CITY_DERIVED_SWAPPED_COLUMNS_HTML, CINEMA_CITY_FIXTURE_HTML);
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_SWAPPED_COLUMNS_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
  assert.deepEqual(parsed, EXPECTED_CINEMA_CITY_PARSED_TICKET);
});

test('quick-261225-jck: a trailing all-empty row after the value row is ignored as a spacer, never counted and never thrown on (D-04)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_TRAILING_SPACER_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
  assert.deepEqual(parsed, EXPECTED_CINEMA_CITY_PARSED_TICKET);
});

test('quick-261225-jck: a value row missing its seat cell (4 cells, 5 expected by the header) throws loudly naming the mismatch (D-04)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_MISSING_CELL_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_MISSING_CELL_HTML,
    'Unrecognized Cinema City ticket HTML: a value row has 4 cells, expected 5'
  );
});

test('quick-261225-jck: a header with NO value row at all throws (D-04)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_NO_VALUE_ROW_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_NO_VALUE_ROW_HTML,
    'Unrecognized Cinema City ticket HTML: order-details table has a header but no value row'
  );
});

test('quick-261225-jck: renaming the Czech "Název filmu" header falls back to the English table ("Row: 7, Seat: 5", "No of Tickets: 1") (D-03)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_CZECH_FILM_RENAMED_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
  assert.equal(parsed.eventName, 'Duna: část třetí');
  assert.ok(parsed.description.indexOf('Row: 7, Seat: 5') !== -1);
  assert.ok(parsed.description.indexOf('No of Tickets: 1') !== -1);
});

// --- Tests: date (D-05) --------------------------------------------------------

test('quick-261225-jck: an out-of-range month (13) throws "Month out of range (13) in Cinema City ticket date/time cell" (D-05)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_MONTH_13_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_MONTH_13_HTML,
    'Month out of range (13) in Cinema City ticket date/time cell'
  );
});

test('quick-261225-jck: an out-of-range day (32) throws "Day out of range (32) in Cinema City ticket date/time cell" (D-05)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_DAY_32_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_DAY_32_HTML,
    'Day out of range (32) in Cinema City ticket date/time cell'
  );
});

test('quick-261225-jck: an out-of-range hour (24) throws "Hour out of range (24) in Cinema City ticket date/time cell" (D-05)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_HOUR_24_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_HOUR_24_HTML,
    'Hour out of range (24) in Cinema City ticket date/time cell'
  );
});

test('quick-261225-jck: an out-of-range minute (60) throws "Minute out of range (60) in Cinema City ticket date/time cell" (D-05)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_MINUTE_60_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_MINUTE_60_HTML,
    'Minute out of range (60) in Cinema City ticket date/time cell'
  );
});

test('quick-261225-jck: a dotted date ("28.12.2026 19:20") is an unrecognized shape, never silently coerced (D-05)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_DOTTED_DATE_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_DOTTED_DATE_HTML,
    'Unrecognized Cinema City ticket HTML: unrecognized date/time cell "28.12.2026 19:20"'
  );
});

test('quick-261225-jck: the date/time cell emptied in BOTH tables throws -- NEVER falls back to "Datum a čas transakce"/"Transaction date" (D-05)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_NO_DATE_BOTH_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_NO_DATE_BOTH_HTML,
    'Unrecognized Cinema City ticket HTML: unrecognized date/time cell ""'
  );
});

// --- Tests: venue (D-06) ---------------------------------------------------------

test('quick-261225-jck: with subject null, the venue comes from the Czech "rozhodli navštívit" sentence (D-06)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_FIXTURE_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, null);
  assert.equal(parsed.location, 'Cinema City Slovanský dům');
});

test('quick-261225-jck: with subject \'\' and the Czech venue sentence altered, falls back to the English "ticket purchase to" sentence (D-06)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_CZECH_VENUE_ALTERED_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, '');
  assert.equal(parsed.location, 'Cinema City Slovanský dům');
});

test('quick-261225-jck: with subject \'\' and BOTH venue sentences altered, location is \'\' and the event is still created with no empty paragraph (D-06)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_BOTH_VENUE_ALTERED_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, '');
  assert.equal(parsed.location, '');
  assert.equal(parsed.description.indexOf('\n\n\n'), -1);
});

test('quick-261225-jck: no variant\'s parsed location ever contains the registered-office street "5. května" (D-06)', () => {
  [CINEMA_CITY_FIXTURE_HTML, CINEMA_CITY_DERIVED_CZECH_VENUE_ALTERED_HTML, CINEMA_CITY_DERIVED_BOTH_VENUE_ALTERED_HTML].forEach(function (html) {
    const parsed = parseCinemaCityTicketHtml(html, CINEMA_CITY_FIXTURE_RECEIVED_DATE, '');
    assert.equal(parsed.location.indexOf('5. května'), -1);
  });
});

// --- Tests: order number (D-07) ---------------------------------------------------

test('quick-261225-jck: altering the Czech order-number label falls back to the English "Booking number" line, same ticketIdentifier (D-07)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_CZECH_ORDER_LABEL_ALTERED_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
  assert.equal(parsed.ticketIdentifier, '123456789012345');
});

test('quick-261225-jck: altering BOTH the Czech and English order-number labels throws "no order number found" (D-07)', () => {
  assertCinemaCityThrows(
    function () {
      parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_BOTH_ORDER_LABELS_ALTERED_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
    },
    CINEMA_CITY_DERIVED_BOTH_ORDER_LABELS_ALTERED_HTML,
    'Unrecognized Cinema City ticket HTML: no order number found'
  );
});

// --- Tests: optional amounts ---------------------------------------------------------

test('quick-261225-jck: with the total and fee lines removed, the description omits "Celkem"/"Manipulační poplatek" entirely -- no empty paragraph (D-03)', () => {
  const parsed = parseCinemaCityTicketHtml(CINEMA_CITY_DERIVED_NO_AMOUNTS_HTML, CINEMA_CITY_FIXTURE_RECEIVED_DATE, CINEMA_CITY_FIXTURE_SUBJECT);
  assert.equal(parsed.description.indexOf('Celkem'), -1);
  assert.equal(parsed.description.indexOf('Manipulační poplatek'), -1);
  assert.equal(parsed.description.indexOf('\n\n\n'), -1);
});

// --- Tests: detector and admission (D-09) ---------------------------------------------

test('quick-261225-jck: cinemaCityHtmlHasOrderTable is true for the real fixture and false for the marketing newsletter, never throwing on null/undefined/\'\' (D-09)', () => {
  assert.equal(cinemaCityHtmlHasOrderTable(CINEMA_CITY_FIXTURE_HTML), true);
  assert.equal(cinemaCityHtmlHasOrderTable(CINEMA_CITY_FIXTURE_MARKETING_HTML), false);
  assert.equal(cinemaCityHtmlHasOrderTable(null), false);
  assert.equal(cinemaCityHtmlHasOrderTable(undefined), false);
  assert.equal(cinemaCityHtmlHasOrderTable(''), false);
});

test('quick-261225-jck: a Cinema City marketing newsletter (no film-title column) is NOT admitted -- appliesTo false, zero jobs (D-09)', () => {
  const message = cinemaCityRealShapedMessage({ htmlBody: CINEMA_CITY_FIXTURE_MARKETING_HTML });
  const thread = smsticketOneMessageThread(message);
  assert.equal(TICKETING_PORTALS_ACTION.appliesTo(thread), false);
  assert.equal(resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION.config.ticketingPortals).length, 0);
});

test('quick-261225-jck: a Cinema City message with BOTH order-number labels altered is still ADMITTED (the order table is intact) but run() throws loudly rather than silently skipping (D-09)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    const message = cinemaCityRealShapedMessage({ htmlBody: CINEMA_CITY_DERIVED_BOTH_ORDER_LABELS_ALTERED_HTML });
    const jobs = resolveTicketProcessingJobs([message], TICKETING_PORTALS_ACTION.config.ticketingPortals);
    assert.equal(jobs.length, 1);

    assert.throws(function () {
      TICKETING_PORTALS_ACTION.run(smsticketOneMessageThread(message));
    }, /no order number found/);
    assert.equal(calls.inserted.length, 0);
  });
});

// --- Tests: PDF finder and attachment (D-10) ------------------------------------------

test('quick-261225-jck: findCinemaCityTicketPdfAttachment returns the PrintAtHome PDF by identity, null for an unrelated PDF, and null when the name matches but the content-type/extension is not a PDF (D-10)', () => {
  const printAtHome = fakeAttachment(CINEMA_CITY_FIXTURE_TICKET_PDF_NAME, 'application/pdf');
  assert.strictEqual(
    findCinemaCityTicketPdfAttachment({
      getAttachments: function () {
        return [printAtHome];
      },
    }),
    printAtHome
  );

  const terms = fakeAttachment('terms.pdf', 'application/pdf');
  assert.equal(
    findCinemaCityTicketPdfAttachment({
      getAttachments: function () {
        return [terms];
      },
    }),
    null
  );

  const nonPdf = fakeAttachment('PrintAtHome-999999999999999.txt', 'text/plain');
  assert.equal(
    findCinemaCityTicketPdfAttachment({
      getAttachments: function () {
        return [nonPdf];
      },
    }),
    null
  );
});

test('quick-261225-jck: processTicketFromMessageBody with insertPdfIntoEvent true attaches exactly one renamed PDF titled "Duna- část třetí - 2026-12-28 - 123456789012345.pdf" (D-10)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    processTicketFromMessageBody(cinemaCityRealShapedMessage(), {
      identifyingEmail: 'noreply@cinemacity.cz',
      calendarId: 'CINEMA_CAL',
      insertPdfIntoEvent: true,
    });

    assert.equal(calls.inserted.length, 1);
    const insert = calls.inserted[0];
    assert.deepEqual(
      insert.resource.attachments.map(function (a) {
        return a.title;
      }),
      ['Duna- část třetí - 2026-12-28 - 123456789012345.pdf']
    );
    assert.deepEqual(
      insert.resource.attachments.map(function (a) {
        return a.mimeType;
      }),
      ['application/pdf']
    );
    assert.equal(calls.created.length, 1);
  });
});

// --- Tests: dedup safety net (D-07) -------------------------------------------------

test('quick-261225-jck: a pre-existing tagged event makes TICKETING_PORTALS_ACTION.run skip the insert entirely (dedup safety net) (D-07)', () => {
  withTicketBodyRunGlobals({}, function (calls) {
    global.Calendar.Events.list = function () {
      return { items: [{ id: 'existing' }] };
    };
    const thread = smsticketOneMessageThread(cinemaCityRealShapedMessage());
    TICKETING_PORTALS_ACTION.run(thread);
    assert.equal(calls.inserted.length, 0);
  });
});

// --- Tests: JSDoc / documentation (D-01, D-02, D-11, D-12) --------------------------

test('quick-261225-jck: the class-level JSDoc names Cinema City\'s FOURTH extraction technique and its undashed dedup identifier', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', '07-action-ticketing-portals.js'), 'utf8');
  const classDocEnd = source.indexOf('function resolveTicketingPortal(');
  const classDoc = source.slice(0, classDocEnd);

  assert.ok(classDoc.indexOf('a FOURTH extraction technique') !== -1);
  assert.ok(classDoc.indexOf('Cinema City (noreply@cinemacity.cz)') !== -1);
  assert.ok(classDoc.indexOf("Cinema City's") !== -1);
  assert.ok(classDoc.indexOf('UNDASHED') !== -1);
});

test('quick-261225-jck: the "HTML TABLE READER" banner section exists ahead of ticketingReadLeafTables', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', '07-action-ticketing-portals.js'), 'utf8');
  assert.ok(source.indexOf('HTML TABLE READER (quick-261225-jck)') !== -1);
});

test('quick-261225-jck: src/07-action-cfg-ticketing-portals.js documents the twelfth portal under a "CINEMA CITY" paragraph and the TWELVE-entries count', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', '07-action-cfg-ticketing-portals.js'), 'utf8');
  assert.ok(source.indexOf('CINEMA CITY (noreply@cinemacity.cz, quick-261225-jck)') !== -1);
  assert.ok(source.indexOf('The shipped default seeds TWELVE entries') !== -1);
});
