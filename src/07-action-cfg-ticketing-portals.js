/**
 * TICKETING_PORTALS_ACTION_CONFIG — the config block for
 * TICKETING_PORTALS_ACTION (defined in the sibling
 * src/07-action-ticketing-portals.js). Same "*-action-cfg-*.js" split
 * pattern already established for the ICS and booking.com actions — see
 * their own config files' class-level JSDoc for the full load-order/getter
 * rationale (an ES6 getter is not evaluated at object-construction time,
 * only when something actually reads the property, which is what makes
 * this split safe regardless of which of the two sibling files loads first
 * alphabetically). Every field below is an ES6 GETTER, PropertiesService-
 * backed with a code-default fallback, per the Script Properties
 * live-config override feature (quick-260726-spr) — see
 * src/01-setup.js's class-level JSDoc for the full mechanism.
 *
 * v0.6.0 NEW ACTION (quick-260731-tix): detects ticket-purchase
 * confirmation emails (concerts, theater, cinema, events) from configured
 * ticketing portals. See the sibling action file's class-level JSDoc for
 * the full architecture (the Drive/OCR pipeline, one-event-per-purchase
 * design, why all portal-specific parsers live in that ONE file rather
 * than one file per portal, etc.) — including, since quick-260731-kar,
 * the SECOND body-sourced processing mode (Kino Art) alongside the
 * original PDF/OCR-sourced mode (enigoo.cz). Since quick-261026-ma6,
 * body-sourced portals whose plain-text part is empty (smsticket.cz) are
 * parsed from a plain-text rendering of the HTML body instead. Since
 * quick-261028-h1n, a SECOND ICS-sourced portal (WebTicket.cz) exists
 * alongside Ticketportal.cz, routed through a per-sender `.ics`
 * parsed-ticket builder registry
 * (TICKET_ICS_PARSED_TICKET_BUILDERS_BY_IDENTIFYING_EMAIL) in the sibling
 * action file, rather than a hardcoded single-portal call. Since
 * quick-261029-pmx, a body-sourced portal (GoOut) is parsed from the
 * schema.org reservation MICRODATA in its RAW HTML rather than any text
 * rendering, since every text rendering strips the attributes that
 * microdata lives in. Since quick-261120-ue1, a SECOND PDF/OCR-sourced
 * portal (Golden Tours) exists alongside enigoo.cz — the first to use the
 * PDF/OCR PARSER CONTRACT's new inert second (subject) argument. Since
 * quick-261210-w1v, a THIRD PDF/OCR-sourced portal (Colosseum/NPÚ) exists
 * — the first where the confirmation carries several PDFs and only one is
 * the real ticket, selected before upload/OCR by a new per-sender PDF-mode
 * attachment-finder registry. Since quick-261225-jck, a FOURTH extraction
 * TECHNIQUE exists within the body-sourced mode (Cinema City) — a real HTML
 * header/value TABLE, read via a new generic leaf-table reader
 * (ticketingReadLeafTables) and paired by column index, the second portal
 * (after GoOut) to read its RAW HTML rather than a text rendering.
 */
const TICKETING_PORTALS_ACTION_CONFIG = {
  // Cross-cutting per-action enable/disable toggle, same convention as
  // every other action's config. Script Property override:
  // 07-action-ticketing-portals-ENABLED (boolean).
  // Script Properties value example: true
  get enabled() {
    return getBooleanSetting('07-action-ticketing-portals-ENABLED', true);
  },

  // Notify the script owner when this action throws. Script Property
  // override: 07-action-ticketing-portals-NOTIFY_ON_FAILURE (boolean).
  // Script Properties value example: true
  get notifyOnFailure() {
    return getBooleanSetting('07-action-ticketing-portals-NOTIFY_ON_FAILURE', true);
  },

  // TICKETING_PORTALS: array of { identifyingEmail, calendarId,
  // insertPdfIntoEvent }. Each entry identifies one supported ticketing
  // portal by its confirmation email's sender address (case-insensitive
  // match via resolveTicketingPortal in the sibling action file — same
  // comparison convention as every other sender-matching helper in this
  // codebase), the calendar its events should be created on, and whether
  // the original ticket PDF should be attached to the created Calendar
  // event (see the action file's class-level "Drive/OCR pipeline" doc for
  // exactly what this toggle controls: the PDF is ALWAYS uploaded to the
  // temp Drive folder for OCR either way — this toggle only decides
  // whether it then survives in the permanent folder + becomes a real
  // Calendar attachment, or is deleted).
  //
  // The shipped default seeds TWELVE entries: enigoo.cz (the original portal
  // this feature was built from, PDF/OCR-sourced — see the sibling action
  // file's parseEnigooTicketText), Kino Art (kinoart.cz, a Czech cinema,
  // added quick-260731-kar, BODY-SOURCED — see the sibling action file's
  // parseKinoArtTicketText and its class-level "THREE PROCESSING MODES" doc
  // for the full architecture), Ticketmaster CZ (ticketmaster.cz,
  // added quick-260816-ocw, also BODY-SOURCED — see the sibling action
  // file's parseTicketmasterCzTicketText), Entradio
  // (no-reply@app.entradio.cz, added debug/entradio-portal-not-supported,
  // also BODY-SOURCED — see the sibling action file's
  // parseEntradioTicketText), Fever (hello@feverup.com, added
  // quick-260921-gj0, also BODY-SOURCED — see the sibling action file's
  // parseFeverTicketText), Ticketportal.cz (vstupenky@ticketportal.cz,
  // added quick-261005-orv, ICS-SOURCED — see the sibling action file's
  // processTicketFromIcsAttachment), smsticket.cz (info@smsticket.cz,
  // added quick-261026-ma6, also BODY-SOURCED — see the sibling action
  // file's parseSmsticketTicketText), WebTicket.cz
  // (automat@webticket.cz, added quick-261028-h1n, ICS-SOURCED like
  // Ticketportal.cz — see the sibling action file's
  // buildWebticketParsedTicket), GoOut (info@mg.goout.net, added
  // quick-261029-pmx, BODY-SOURCED from the schema.org EventReservation
  // microdata in its raw HTML — see the sibling action file's
  // parseGooutTicketHtml), Golden Tours (assistant@curatedplanet.com,
  // added quick-261120-ue1, PDF/OCR-sourced, the SECOND portal to use this
  // mode after enigoo.cz — see the sibling action file's
  // parseGoldenToursTicketText), and Colosseum/NPÚ
  // (vstupenky.npu@colosseum.eu, added quick-261210-w1v, PDF/OCR-sourced,
  // the THIRD portal to use this mode — see the sibling action file's
  // parseColosseumNpuTicketText), and Cinema City
  // (noreply@cinemacity.cz, added quick-261225-jck, BODY-SOURCED from a
  // real HTML header/value table in its raw HTML — see the sibling
  // action file's parseCinemaCityTicketHtml). The first five entries, the
  // seventh, THE NINTH AND THE TWELFTH ship with calendarId left null and
  // insertPdfIntoEvent left false — the owner fills in the real calendar
  // ID and decides the attachment toggle live, per entry, via
  // rebuildScriptProperties() + Script Properties, matching the
  // now-established settings workflow (never committed to git — same
  // placeholder-calendar-ID convention as CONFIG.calendarId itself). The
  // SIXTH, EIGHTH, TENTH AND ELEVENTH entries (Ticketportal.cz,
  // WebTicket.cz, Golden Tours and Colosseum/NPÚ) ship with
  // insertPdfIntoEvent TRUE — an owner decision, not a placeholder: all
  // four portals' ticket PDFs also supply the dedup ticketIdentifier (see
  // TICKETPORTAL.CZ, WEBTICKET.CZ, GOLDEN TOURS and COLOSSEUM / NPÚ
  // below), so there is no reason to ship any of them off. The NINTH
  // entry (GoOut) stays false. The TWELFTH entry (Cinema City) also stays
  // false: dedup comes from the body's own order number, not the PDF, so
  // the reason to ship a PDF on does not apply (see CINEMA CITY below).
  //
  // FEVER (hello@feverup.com): the sender also sends ordinary marketing
  // mail, which is why a content detector (feverTextHasPurchaseDetails) is
  // registered for it in the sibling action file — applied from day one
  // rather than discovered live, per debug/ticketmaster-cz-order-confirm.
  // Unlike Entradio, this portal DOES have a registered PDF finder
  // (findFeverTicketPdfAttachment), so turning insertPdfIntoEvent on
  // attaches the real ticket PDF the confirmation email carries.
  //
  // ENTRADIO IS A PLATFORM, NOT A VENUE (worth knowing before adding a
  // "missing" venue here): app.entradio.cz is a white-label ticketing system
  // that many venues send through — the sample this entry was built from
  // came from Kino Metropol Olomouc, but the SENDER address is shared across
  // every venue on the platform, so this ONE entry already covers all of
  // them. Its parser anchors on Entradio's own template structure, never on
  // any single venue's name. A new Entradio venue needs no config change at
  // all; it only needs its own calendarId here if the owner wants it routed
  // somewhere other than this entry's calendar (a per-venue split this
  // sender-keyed config shape cannot express — it would need a different
  // mechanism, and no such need exists today).
  //
  // ENTRADIO AND insertPdfIntoEvent (REWRITTEN IN ROUND 2 of
  // debug/entradio-portal-not-supported — round 1's version of this note said
  // leaving it false was "the only meaningful setting", which is NO LONGER
  // TRUE and is corrected here rather than left to contradict the code):
  //
  // For this portal the toggle means "ALSO DOWNLOAD THE TICKET FILE". An
  // Entradio confirmation carries no ticket PDF among its attachments (only
  // the venue's terms and conditions), so the sibling action file still
  // registers no PDF finder for it — but it DOES register an attachment
  // FETCHER (fetchEntradioAttachments), which follows the "STÁHNOUT
  // VSTUPENKY" link over HTTP when this toggle is ON and attaches the
  // downloaded file to the event.
  //
  // THE PER-SEAT QR CODES ARE NOT GATED BY THIS TOGGLE AT ALL. They are
  // fetched from Entradio's own qrcode endpoint and attached on EVERY
  // Entradio event regardless, because a QR code is not a PDF and it is the
  // artifact that actually gets the owner through the door. So the shipped
  // `false` below is a real, usable setting rather than a placeholder: the
  // event still arrives with one QR attachment per seat.
  //
  // NOTE: this portal is the reason src/appsscript.json now declares the
  // script.external_request OAuth scope — the first outbound HTTP in this
  // project. See the sibling action file's "ENTRADIO ATTACHMENT PIPELINE"
  // section.
  //
  // TICKETPORTAL.CZ (vstupenky@ticketportal.cz, quick-261005-orv):
  // ICS-SOURCED — its event data comes from the order confirmation's own
  // `.ics` attachment, never a text/body parser (see the sibling action
  // file's processTicketFromIcsAttachment). Its eTicket PDF finder
  // (findTicketportalCzTicketPdfAttachment) supplies BOTH the Calendar
  // attachment (when insertPdfIntoEvent is true) AND, via the PDF's own
  // filename, the dedup ticketIdentifier — never the .ics UID, which names
  // the PERFORMANCE rather than the ORDER. ICS_CALENDAR_ACTION
  // (src/05-action-ics-import.js) structurally skips this sender (and every
  // OTHER configured TICKETING_PORTALS sender) via isTicketingPortalSender,
  // so the same .ics can never be imported twice through two unlinked
  // paths.
  //
  // SMSTICKET.CZ (info@smsticket.cz, quick-261026-ma6): BODY-SOURCED, the
  // SEVENTH portal. Its real confirmation's text/plain MIME part is PRESENT
  // but EMPTY, so its body text comes from ticketingMessageBodyText's HTML
  // fallback (the sibling action file's own "SHARED BODY-TEXT SOURCE"
  // section) rather than message.getPlainBody() directly. A content
  // detector (smsticketTextHasPurchaseDetails) is registered because
  // info@smsticket.cz also sends newsletters/weekly-promo mail from the
  // same address — its own real confirmation's footer advertises them.
  // Dedup is keyed on the FIRST entry code found in the purchase's body
  // (see TICKET_BODY_PARSERS_BY_IDENTIFYING_EMAIL's parseSmsticketTicketText
  // in the sibling action file). A PDF finder IS registered
  // (findSmsticketTicketPdfAttachment), but insertPdfIntoEvent ships FALSE
  // below — unlike Ticketportal.cz, this portal's PDF filename carries no
  // per-order identifier, so there is no reason tied to dedup to ship it
  // on; the owner decides live.
  //
  // WEBTICKET.CZ (automat@webticket.cz, quick-261028-h1n): ICS-SOURCED, the
  // EIGHTH portal, the SECOND ics-sourced one after Ticketportal.cz. Why
  // ICS-sourced: the real confirmation's text/plain body renders the event
  // name in ALL CAPS on its date line, while the confirmation's OWN `.ics`
  // attachment keeps the proper case, an exact UTC start time and the
  // venue LOCATION — see the sibling action file's buildWebticketParsedTicket.
  // Its real `.ics` DTEND equals DTSTART (a zero-length VEVENT), so the
  // shared 2-hour DEFAULT_EVENT_DURATION_MINUTES default applies, same as
  // every portal with no explicit end time. `location` is only the
  // venue/address segment (Google Calendar turns it into a Maps lookup);
  // the full venue line (website, phone) stays in the description instead.
  // Dedup is keyed on the WebTicket order number read from the ticket PDF's
  // own filename (`webticket_<order>.pdf`, via
  // extractWebticketOrderNumberFromPdfName), with a body fallback (D-08) —
  // NEVER the `.ics` UID, which WebTicket mints fresh PER SENT EMAIL (a
  // PHP uniqid(), confirmed against the DKIM timestamp), so a re-sent
  // confirmation would otherwise duplicate the event. No content detector
  // is registered: ICS-mode admission already requires a `.ics` attachment
  // from this sender, and that structural requirement is itself the gate
  // (`automat@` is a transactional robot address; no marketing variant
  // carrying a `.ics` has been observed). A PDF finder IS registered
  // (findWebticketTicketPdfAttachment), and insertPdfIntoEvent ships TRUE
  // below — the same Ticketportal.cz precedent: the PDF's filename is the
  // primary dedup source, and the PDF is also the real entry ticket (it
  // carries the owner's admission barcode). The order-status/wallet links
  // in the body are bearer links (whoever holds the link's access key can
  // open the order and its wallet passes) and are never followed or
  // fetched. Before this entry existed, the generic ICS_CALENDAR_ACTION
  // (importOnlyFrom defaults to every sender) was already importing this
  // sender's `.ics` as a ZERO-LENGTH event; registering this portal here
  // routes it to this action instead, via the same structural
  // isTicketingPortalSender exclusion every other TICKETING_PORTALS sender
  // already gets.
  //
  // GOOUT (info@mg.goout.net, quick-261029-pmx): BODY-SOURCED, the NINTH
  // portal. Its real confirmation is HTML-only (no text/plain part at
  // all), so it is read as RAW HTML through TICKET_BODY_RAW_HTML_SENDERS
  // in the sibling action file, never a text rendering — its event data
  // lives entirely in schema.org EventReservation microdata attributes,
  // which every plain-text rendering strips (D-01). A scope-aware
  // microdata reader (ticketingReadMicrodataItems) avoids the "three
  // itemprop=name values per block" trap (the buyer's own name sits in
  // the same markup and is never used as the event name). The start time
  // is exact and offset-qualified, carried verbatim into the Calendar
  // API alongside the resolved timeZone. Dedup is keyed on the order's
  // own reservationNumber (identical across every per-ticket block),
  // never a per-seat ticketNumber; ONE event covers the whole order. The
  // detector (gooutHtmlHasConfirmedReservation) is REQUIRED — GoOut is a
  // bulk ESP (Mailgun) that markets through this same pipeline, and a
  // cancelled reservation must never create an event. A PDF finder IS
  // registered (findGooutTicketPdfAttachment), hard-excluding the
  // separate receipt.pdf; insertPdfIntoEvent ships FALSE below, since the
  // ticket PDF's filename carries no order number (no dedup reason to
  // ship it on) — the owner decides live. The .pkpass Apple Wallet links
  // in the body are bearer links and are never followed or fetched; no
  // new OAuth scope is needed. Google's own "Events from Gmail" feature
  // may add its OWN copy of the event from this same markup — that copy
  // is Google's, not this script's, and carries no ticketIdentifier tag.
  //
  // GOLDEN TOURS (assistant@curatedplanet.com, quick-261120-ue1): PDF/OCR-
  // SOURCED, the TENTH portal, the SECOND ever to use this mode (after
  // enigoo.cz). The confirmation email's body carries only a short
  // marketing-style summary with no usable event data (no .ics, no
  // schema.org microdata); every real detail (the product name, the exact
  // meeting point and time, and the dedup identifier) lives only inside
  // the attached voucher PDF, whose filename is literally "voucher" with
  // no .pdf extension at all — isTicketPdfAttachment's existing
  // content-type fallback already matches it with zero code change
  // (D-03). Dedup is keyed on the voucher PDF's OWN "Order Reference" —
  // almost certainly the value its own QR code encodes, the real
  // boarding/entry credential — NEVER curatedplanet.com's own
  // booking-platform reference shown in the confirmation email's subject
  // and body (D-05). A new English 3-letter month-abbreviation map
  // (GOLDEN_TOURS_MONTH_ABBREVIATIONS, D-04) parses the voucher's own
  // "Travel Date" field, since neither pre-existing month table fits.
  // curatedplanet.com's own booking-platform reference is still captured
  // — from the message SUBJECT, not the body — via the PDF/OCR PARSER
  // CONTRACT's new inert-by-default second argument (D-06), surfaced in
  // the event description for the owner's own inbox-search convenience,
  // never used for dedup. insertPdfIntoEvent ships TRUE below (D-07): the
  // voucher PDF is both the real boarding/entry credential and the source
  // of the dedup ticketIdentifier, so there is no placeholder reason to
  // ship it off. NO content detector is registered for this sender
  // (D-09), despite curatedplanet.com's own purpose beyond this one
  // sample being unconfirmed (it could plausibly be a white-label
  // booking-confirmation platform shared by other brands, the same risk
  // category as Entradio/GoOut) — per this codebase's own established
  // FAIL-OPEN-BY-DESIGN, discovered-live philosophy, a detector is an
  // opt-in fix for a problem found LIVE, never a speculative preemptive
  // one; every REQUIRED anchor already fails loudly with the complete raw
  // OCR text in the owner's failure-notification email if this sender is
  // ever observed sending something that isn't a Golden Tours voucher.
  // FIXTURE-PROVENANCE CAVEAT (D-10): this plan's own test fixture is a
  // RECONSTRUCTION of the real voucher's OCR'd text, not a byte-exact
  // transcription (the plan was authored with no live OCR access) — the
  // owner's live checkpoint must specifically compare the real voucher's
  // OCR'd text against this parser's anchors before trusting the fixture
  // tests as proof the real pipeline works.
  //
  // COLOSSEUM / NPÚ (vstupenky.npu@colosseum.eu, quick-261210-w1v): PDF/OCR-
  // SOURCED, the ELEVENTH portal, the THIRD to use this mode (after
  // enigoo.cz and Golden Tours). The confirmation's own body says outright
  // that it is not the e-ticket ("Toto není e-vstupenka. E-vstupenku
  // naleznete v příloze.") and carries no date or time at all — every real
  // detail (venue, circuit, visit date/time, the dedup identifier) lives
  // only in the attached Vstupenky.pdf, read through the EXISTING Drive/OCR
  // pipeline unchanged. This is the FIRST PDF/OCR portal whose confirmation
  // carries SEVERAL PDFs where only ONE is the real ticket: Vstupenky.pdf
  // (the ticket), Doklad.pdf (a tax receipt) and a terms-and-conditions PDF
  // — a new per-sender PDF-mode attachment-finder registry
  // (TICKET_PDF_MODE_ATTACHMENT_FINDERS_BY_IDENTIFYING_EMAIL in the sibling
  // action file) picks out the ticket PDF BEFORE any Drive upload/OCR
  // happens, so the receipt and terms PDFs are never uploaded, OCR'd or
  // attached. Dedup is keyed on the ticket's OWN printed QR code number —
  // the FIRST standalone run of 10 or more digits — never the e-shop
  // purchase number (body-only, never read by this mode) and never the tax
  // receipt's own number. "2 os." (2 persons) on one printed code still
  // yields exactly ONE event, never one per person. No end time exists, so
  // the shared 2-hour DEFAULT_EVENT_DURATION_MINUTES default applies, same
  // as enigoo.cz and Golden Tours. insertPdfIntoEvent ships TRUE below: the
  // ticket PDF is both the real entry credential (its own QR code) and the
  // source of the dedup ticketIdentifier, so there is no placeholder reason
  // to ship it off. NO content detector is registered for this sender,
  // despite colosseum.eu's own scope beyond this one NPÚ sample being
  // unconfirmed (it is a shared platform, Perfect System, s.r.o. — other
  // institutions on it would send from their OWN addresses, which are not
  // matched here and would each need their own TICKETING_PORTALS entry,
  // added LATER from a real sample of theirs, never pre-registered
  // speculatively) — per this codebase's own FAIL-OPEN-BY-DESIGN,
  // discovered-live philosophy; every REQUIRED anchor already fails loudly
  // with the complete raw OCR text in the owner's failure-notification
  // email if this sender is ever observed sending something that isn't a
  // Colosseum/NPÚ ticket. FIXTURE-PROVENANCE CAVEAT (D-13): this plan's own
  // three test fixtures are EXTRACTED real pdftotext text-layer orderings
  // of the real ticket — a real improvement on Golden Tours' own
  // RECONSTRUCTED fixture — but they are STILL NOT Google Drive OCR
  // output; the owner's live checkpoint must specifically compare the real
  // OCR'd text against this parser's anchors before trusting the fixture
  // tests as proof the real pipeline works.
  //
  // CINEMA CITY (noreply@cinemacity.cz, quick-261225-jck): BODY-SOURCED,
  // the TWELFTH portal, the SECOND (after GoOut) to be read from the RAW
  // HTML rather than a text rendering — but for a DIFFERENT reason: its
  // event data lives in a real HTML TABLE pairing a header row of column
  // labels (Czech, with an English fallback) with one or more value rows
  // in the SAME column order, and every plain-text rendering drops empty
  // cells and shifts every later value by one column with no error at
  // all (a blank seat cell on unnumbered seating would do exactly that).
  // A new generic leaf-table reader (ticketingReadLeafTables, in the
  // sibling action file's "HTML TABLE READER" section) pairs each value
  // to its header by column INDEX, so a reordered or renamed column still
  // works. The screening start comes from the table's own date/time
  // column, NEVER the separate "Datum a čas transakce"/"Transaction date"
  // line (the purchase timestamp, not the screening time — its label
  // starts with the same words as the date column's own header, so
  // header matching is exact equality, never a substring check). Location
  // is the branch name ONLY (from the subject, or the body's own venue
  // sentence) — the footer's registered-office address
  // ("Cinema City Czech s.r.o.") is NEVER read or looked up. No end time
  // exists, so the shared 2-hour DEFAULT_EVENT_DURATION_MINUTES default
  // applies, same as enigoo.cz, Golden Tours and Colosseum/NPÚ. One event
  // per order: several value rows (one per seat) or one row listing
  // several seats both collapse into ONE event with one description line
  // per row — an UNOBSERVED ASSUMPTION, since only a single-row,
  // one-ticket sample has ever been seen; rows that disagree on
  // date/time, film or screen are a hard, loud failure, never a silent
  // pick. Dedup is keyed on the body's OWN order number, UNDASHED — never
  // a PDF filename lookup, since the body-parser contract never receives
  // attachments and the number is always in the body anyway. A content
  // detector IS registered (cinemaCityHtmlHasOrderTable), REQUIRED:
  // noreply@ is relayed through a bulk ESP (SendGrid) for a consumer
  // brand, the same risk category as the Ticketmaster CZ incident; it
  // checks for the order-details table alone, never also the order-number
  // line, so a missing order number fails LOUDLY in the parser instead of
  // silently skipping the mail. A PDF finder IS registered
  // (findCinemaCityTicketPdfAttachment, matching the real
  // "PrintAtHome-<digits>.pdf" attachment), but insertPdfIntoEvent ships
  // FALSE below: dedup already comes from the body, so the reason to ship
  // a PDF on elsewhere (the PDF supplies the identifier) does not apply
  // here — the owner can turn it on to keep the QR code on the event.
  //
  // Script Property override: 07-action-ticketing-portals-TICKETING_PORTALS
  // (json — array of {identifyingEmail, calendarId, insertPdfIntoEvent}
  // objects).
  // Script Properties value example (MUST be valid JSON — double-quoted
  // keys AND double-quoted string values, unlike a JS object literal; see
  // ICS_ACTION_CONFIG.calendarIdBySender's own comment in
  // src/05-action-cfg-ics-import.js for the exact same JSON-vs-JS-object-
  // literal pitfall a real owner mistake already hit once for that other
  // JSON-typed setting):
  // [{"identifyingEmail":"no-reply@enigoo.cz","calendarId":"abc123@group.calendar.google.com","insertPdfIntoEvent":true},{"identifyingEmail":"rezervace@kinoart.cz","calendarId":"def456@group.calendar.google.com","insertPdfIntoEvent":false},{"identifyingEmail":"noreply@ticketmaster.cz","calendarId":"ghi789@group.calendar.google.com","insertPdfIntoEvent":false},{"identifyingEmail":"no-reply@app.entradio.cz","calendarId":"jkl012@group.calendar.google.com","insertPdfIntoEvent":false},{"identifyingEmail":"hello@feverup.com","calendarId":"mno345@group.calendar.google.com","insertPdfIntoEvent":false},{"identifyingEmail":"vstupenky@ticketportal.cz","calendarId":"pqr678@group.calendar.google.com","insertPdfIntoEvent":true},{"identifyingEmail":"info@smsticket.cz","calendarId":"stu901@group.calendar.google.com","insertPdfIntoEvent":false},{"identifyingEmail":"automat@webticket.cz","calendarId":"vwx234@group.calendar.google.com","insertPdfIntoEvent":true},{"identifyingEmail":"info@mg.goout.net","calendarId":"yza567@group.calendar.google.com","insertPdfIntoEvent":false},{"identifyingEmail":"assistant@curatedplanet.com","calendarId":"bcd890@group.calendar.google.com","insertPdfIntoEvent":true},{"identifyingEmail":"vstupenky.npu@colosseum.eu","calendarId":"efg123@group.calendar.google.com","insertPdfIntoEvent":true},{"identifyingEmail":"noreply@cinemacity.cz","calendarId":"hij456@group.calendar.google.com","insertPdfIntoEvent":false}]
  get ticketingPortals() {
    return getJsonSetting(
      '07-action-ticketing-portals-TICKETING_PORTALS',
      [
        { identifyingEmail: 'no-reply@enigoo.cz', calendarId: null, insertPdfIntoEvent: false },
        { identifyingEmail: 'rezervace@kinoart.cz', calendarId: null, insertPdfIntoEvent: false },
        { identifyingEmail: 'noreply@ticketmaster.cz', calendarId: null, insertPdfIntoEvent: false },
        { identifyingEmail: 'no-reply@app.entradio.cz', calendarId: null, insertPdfIntoEvent: false },
        { identifyingEmail: 'hello@feverup.com', calendarId: null, insertPdfIntoEvent: false },
        { identifyingEmail: 'vstupenky@ticketportal.cz', calendarId: null, insertPdfIntoEvent: true },
        { identifyingEmail: 'info@smsticket.cz', calendarId: null, insertPdfIntoEvent: false },
        { identifyingEmail: 'automat@webticket.cz', calendarId: null, insertPdfIntoEvent: true },
        { identifyingEmail: 'info@mg.goout.net', calendarId: null, insertPdfIntoEvent: false },
        { identifyingEmail: 'assistant@curatedplanet.com', calendarId: null, insertPdfIntoEvent: true },
        { identifyingEmail: 'vstupenky.npu@colosseum.eu', calendarId: null, insertPdfIntoEvent: true },
        { identifyingEmail: 'noreply@cinemacity.cz', calendarId: null, insertPdfIntoEvent: false },
      ],
      isValidTicketingPortalsShape
    );
  },
};

// Node/GAS environment bridge for the Script Properties typed accessor
// helpers (getBooleanSetting/getJsonSetting) and the shape validator
// (isValidTicketingPortalsShape) — all defined in the sibling
// src/01-setup.js. Under GAS's shared global scope these are ALREADY
// visible here by bare name (01-setup.js loads alphabetically first) — no
// action needed, and this `if` block never executes there. Under Node,
// each `require()`d file is its own isolated module with its own scope, so
// the bare references inside TICKETING_PORTALS_ACTION_CONFIG's getters
// above would otherwise throw ReferenceError. Same `globalThis` bridge
// technique already established by the ICS and booking config files'
// equivalent bridges for these same kinds of helpers.
if (typeof module !== 'undefined' && module.exports) {
  const settingsHelpers = require('./01-setup.js');
  globalThis.getBooleanSetting = settingsHelpers.getBooleanSetting;
  globalThis.getJsonSetting = settingsHelpers.getJsonSetting;
  globalThis.isValidTicketingPortalsShape = settingsHelpers.isValidTicketingPortalsShape;
}

// GAS-safe Node export (inert under the Apps Script runtime).
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TICKETING_PORTALS_ACTION_CONFIG: TICKETING_PORTALS_ACTION_CONFIG };
}
