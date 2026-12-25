# GAS Email Manager

A Google Apps Script application that periodically scans a Gmail account for
unlabeled emails within a configurable time window, runs a pluggable set of
"actions" against each match, and labels the email once processed.

Five actions ship today:

- **ICS-to-Calendar import** — any sender, generic `.ics` calendar attachments
- **Booking.com reservation management** — booking.com
- **Ticketing-portal import** — enigoo.cz, Kino Art (kinoart.cz), Ticketmaster CZ (ticketmaster.cz), Entradio (app.entradio.cz), Fever (feverup.com), Ticketportal.cz (ticketportal.cz), smsticket (smsticket.cz), WebTicket (webticket.cz), GoOut (goout.net), Golden Tours (via curatedplanet.com), Colosseum/NPÚ (vstupenky.npu@colosseum.eu, Czech National Heritage Institute castles and chateaux), Cinema City (cinemacity.cz)
- **Transport ticket import** — RegioJet (regiojet.cz), IDOS.cz (idos.svt.cz)
- **Meetings** — body-sourced meeting invites with no `.ics` attachment, matched by sender domain; Teamio (teamio.com) ships first

Every matching email reliably gets its action(s) applied exactly once — no
duplicate processing, no silent failures: if any action throws, the owner
gets a plain-text failure notification and the thread is labeled as failed
in addition to processed, so nothing is lost silently.

## Features

- **ICS-to-Calendar import** — detects `.ics` attachments (by filename or
  `text/calendar` content-type) from any sender by default, parses every
  `VEVENT` (single, multiple, all-day, and recurring), and imports each into
  a configured Google Calendar with idempotent dedup and full timezone
  resolution. See [ICS-to-Calendar import](#ics-to-calendar-import).
- **Booking.com reservation management** — on a booking confirmation email,
  adds a safety-net calendar event with the check-in/check-out times, room
  type, guest count, address, and the full "Reservation details" section
  from the email in the description — but only if Google's own native
  Gmail-to-Calendar detection hasn't already created one for that
  reservation. On a cancellation email, deletes the matching event. See
  [Booking.com matching](#bookingcom-matching) for how a match is found.
- **Ticketing-portal import** — for a configured portal (identified by its
  confirmation email's sender address), extracts the event name, date/time,
  and venue either from the attached PDF ticket via Google Drive's
  PDF-to-Docs OCR conversion (Apps Script has no native PDF text parser),
  straight from the email body (its plain-text part; for portals whose
  plain-text part is empty, a plain-text rendering of its HTML; or the
  machine-readable schema.org reservation markup some portals embed in
  their HTML), or from the confirmation's own `.ics` attachment,
  depending on where that portal actually puts the data. Either way it
  creates one calendar event per purchase regardless of how many tickets
  it contains, and can optionally attach the original ticket PDF to the
  event. See
  [Ticketing portals](#ticketing-portals).
- **Transport ticket import (train/bus)** — for a configured carrier
  (identified by its confirmation email's sender address), builds the
  calendar event either from the `.ics` invite the confirmation email
  already carries (RegioJet) or, for a carrier with no `.ics` at all, by
  parsing the plain-text email body directly (IDOS.cz) — and optionally
  archives + attaches the accompanying ticket PDF to the created event
  either way. See [Transport tickets](#transport-tickets).
- **Meetings** — for a general meeting-invitation email with NO `.ics`
  attachment (the ICS action already owns any thread that has one), matched
  to a configured "system" by the sender's domain (subdomain wildcards
  supported, e.g. `*.teamio.com`), parses the event's date/time/location
  straight out of the email body (Czech and English label text both
  recognized) and creates a calendar event, deduped by a tag so reprocessing
  the same email never creates a second one. Teamio ships as the first
  system. See [Meetings](#meetings).
- **Sender allow-list (opt-in) and hand-off (exclude-list)** — restrict
  either action to specific sender addresses; unlisted senders are silently
  skipped (no error, thread still marked processed). Empty by default,
  meaning any sender's email is processed by the ICS action; the booking.com
  action defaults to `noreply@booking.com` only. The ICS action also
  supports the inverse — an `excludeFrom` list (empty by default) that hands
  a sender off to a more specific action instead, e.g. so the transport
  ticket action can own a carrier's `.ics` invites without the generic ICS
  action also importing them as a second, competing event.
- **Per-action enable/disable toggle** — every action (and, for the
  booking.com action, its add and remove sub-behaviors independently) can be
  turned off without deleting code — a disabled action is skipped before its
  `appliesTo`/`run` are ever called.
- **Multi-calendar routing** — a single `CONFIG.calendarId` default, with each
  action able to override it, and the ICS action additionally able to route
  different senders to entirely different calendars. See
  [Configuration reference](#configuration-reference).
- **Settings survive redeploys** — every setting can be set live via
  `PropertiesService`, which `clasp push` never touches, instead of editing
  the checked-in code. See
  [Live settings override](#live-settings-override-script-properties).
- **Owner-only admin web app** — a one-page UI (deployed separately from the
  time-driven trigger) to run the three manual maintenance functions and edit
  every setting, including the JSON ones as structured rows instead of
  hand-typed JSON, without opening the Apps Script editor. See
  [Admin web app](#admin-web-app).
- **Fail-closed parsing** — a malformed `.ics` is fully parsed before any
  calendar write; a parse error produces zero calendar writes.
- **Owner failure notifications** — if an action fails, a plain-text email
  describes the failing action, the affected thread, and the error.
- **No duplicate processing** — once a thread is labeled (success or
  failure), it's excluded from all future runs.
- **Pluggable action framework** — each action lives in its own file with
  its own config block kept at the top of the file (so settings are the
  first thing visible when opening it); adding an unrelated future action
  requires no changes to the dispatch/labeling core.

## ICS-to-Calendar import

Detects `.ics` calendar attachments (by filename or `text/calendar`
content-type) from any sender by default — unlike the other actions, no
specific sender needs to be registered ahead of time; any `.ics`-carrying
email qualifies unless explicitly excluded (see
[Configuration reference](#configuration-reference)). It:

1. Parses every `VEVENT` in the attachment (single, multiple, all-day, and
   recurring), resolving `TZID`-based wall-clock times through the `.ics`
   file's own embedded `VTIMEZONE` rules (standard RFC 5545 practice for
   Outlook/Exchange, Apple Calendar, Google Calendar, etc.) rather than
   assuming a fixed offset.
2. Imports via the Advanced Calendar Service's `Events.import`, which is
   idempotent by the `.ics` file's own `UID` (`iCalUID`) — but only when
   writing is safe. Gmail's own native invite detection often reaches the
   same `.ics` first and adds a genuine attendee copy (real organizer, you as
   a pending guest, Accept/Decline UI). Before importing, the script looks up
   any existing event for that `iCalUID` and, if it already carries real
   guests, leaves it untouched instead of writing over it — `Events.import`
   is a full-resource replace, and since this action never sends
   `organizer`/`attendees` (see [Security notes](#security-notes)), writing
   over a live invite would silently strip its guest list and your ability to
   respond. When no such guest-bearing event exists yet (a fresh invite, or
   an event this script created itself), import proceeds exactly as before.
   The `.ics`'s own `SEQUENCE` revision number is also parsed and carried
   through for those imports, so reprocessing an invite Gmail's native
   detection has already updated doesn't get rejected as a stale update; a
   genuine conflict is recovered with one bounded re-fetch-and-retry,
   following the Calendar API's own documented recovery instructions.
3. Carries the organizer/attendee list into the event description as plain
   informational text (never as real Calendar guests — see
   [Security notes](#security-notes)), along with the meeting description
   and an online-meeting URL (e.g. a Microsoft Teams link). Nested
   sub-components (like a VALARM reminder) are correctly excluded from the
   event's own fields, and excessive blank lines common in real
   Outlook/Exchange invites are collapsed to a single blank-line separator.
4. **Recovers a mislabeled attachment encoding.** Some senders (observed:
   LinkedIn's "You're attending ..." event mail) declare their `.ics` part as
   `Content-Transfer-Encoding: 7bit` while the body is actually base64 — a
   sender-side MIME defect. Since `7bit` means "already plain text," a
   standards-honoring mail parser performs no decoding, and the parser would
   otherwise see the literal base64 string instead of calendar data. The
   parser now recognizes this case and transparently base64-decodes before
   parsing; a well-formed `.ics` attachment is completely unaffected. If an
   attachment matched as `.ics` still isn't valid iCalendar data even after
   that recovery, the action now fails loudly — the thread gets the failed
   label and you get a notification — instead of silently labeling the
   thread processed with no event created.

**Hand-off to a more specific action:** any sender configured in the
ticketing-portals action's `ticketingPortals` list is skipped by this action
automatically and unconditionally — no `excludeFrom` entry needed, and this
holds regardless of whether the ticketing-portals action itself is enabled.
A sender with some *other* more specialized action registered for it (e.g.
the transport-tickets action) still needs to be added to
`ICS_ACTION_CONFIG.excludeFrom` by hand so this generic action stands down
for it instead of creating a second, competing event for the same `.ics`
invite. See [Transport tickets](#transport-tickets) and
[Security notes](#security-notes).

## Booking.com matching

Google's own Gmail-to-Calendar detection (`eventType: "fromGmail"`) auto-
creates a calendar event from a booking confirmation email before this
script ever sees it — but the Calendar API only ever exposes a generic,
useless placeholder for that event's `description` field, never the real
reservation details, and `description` isn't one of the fields Google allows
patching on that event type either. So matching can't rely on API-readable
text at all for that first encounter. Instead, this action:

1. Tries an **exact match** first, via a private `extendedProperties` tag
   (`confirmationNumber=...`) — instant and precise once an event has been
   tagged.
2. Falls back to a **fuzzy match** (hotel name found in the event's
   `summary`/`location`, combined with a check-in/check-out date-range
   overlap against the event's `start`/`end`) for an untagged event's first
   encounter — this is necessarily lower-precision than an exact match, but
   it's the only information the Calendar API actually exposes for a
   Google-native event.
3. Once a fuzzy match succeeds, the event is immediately tagged with the
   confirmation number, so every future lookup for that same booking hits
   the fast, exact path instead.

An event this script creates itself is tagged from birth and never needs the
fuzzy fallback. The residual risk of the fuzzy fallback is a false match
between two different bookings at similarly-named properties with
overlapping stay dates — narrow, but not impossible; there is currently no
dry-run mode, so the remove path deletes a matched event outright.

## Language packs

The booking.com action's email-text matching (labels like "Check-in",
"Confirmation Number", "Reservation details", and the confirmation/
cancellation subject phrases) is driven by per-language "packs" instead of
hardcoded strings, so it isn't tied to English-language booking.com emails.
**English (`src/06-lang-en.js`) and Czech (`src/06-lang-cs.js`) ship today.**

Each language lives in exactly one file, `src/06-lang-<code>.js`, which
registers into a shared registry; every registered language's labels are
unioned together at match time, so the action doesn't need to detect or
guess which language a given email is written in.

Most of a language pack is just label arrays — copy an existing pack,
translate the string values, keep every key name identical, register under
the new language code. **Two pieces can require actual code, not just
translated strings, if your language's booking.com emails differ
structurally from an existing pack:**
- **Date/time format** — a `parseDateLine` function reference on the pack.
  Building the Czech pack surfaced that its date lines are day-first with a
  genitive month name and no comma (`"11. září 2026"`). It also surfaced
  that booking.com's own templates aren't consistent even within one
  language: some Czech properties render the time window as two separate
  `od`/`do`-prefixed 24-hour clauses (`"(od 14:00)"` / `"(do 10:00)"`),
  others as a single `HH:MM–HH:MM` range on each line (`"(15:00–22:00)"`) —
  structurally the same shape English already uses. `parseCzechBookingDateLine`
  in `src/06-lang-cs.js` tries the range form first, falling back to the
  `od`/`do` form, and is a worked example for handling more than one
  real-world variant within a single language. If your language's format
  matches an existing pack's, you can just reference that pack's
  `parseDateLine` instead of writing a new one.
- **Hotel name position in the subject** — `confirmationHotelNameSeparators`
  and `cancellationHotelNameSeparators`, each an array of
  `{ separator, side: 'before' | 'after' }`. Czech needed this because the
  same separator (an en dash) puts the hotel name *before* it in a
  confirmation subject but *after* it in a cancellation subject — the
  opposite of English's fixed "after" assumption on both.

See `src/06-lang-cs.js`'s and `src/06-lang-en.js`'s header comments for the
exact required keys.

## Ticketing portals

Ticketing portals disagree about where the event's real data lives, so this
action supports **three processing modes** and each configured portal uses
whichever one matches its emails. All three modes converge on the same
one-event-per-purchase creation, dedup, and PDF-attachment steps downstream —
only the extraction differs.

| Portal | Mode | Where the event data comes from |
| --- | --- | --- |
| enigoo.cz | PDF/OCR | the attached PDF ticket (plus the email body, for the open-validity-pass case below) |
| Golden Tours (via curatedplanet.com) | PDF/OCR | the attached PDF voucher |
| Kino Art (kinoart.cz) | body | the plain-text email body |
| Ticketmaster CZ (ticketmaster.cz) | body | the plain-text email body |
| Entradio (app.entradio.cz) | body | the plain-text email body |
| Fever (feverup.com) | body | the plain-text email body (event name from the subject line) |
| Ticketportal.cz (ticketportal.cz) | ics | the confirmation's own `.ics` attachment |
| smsticket (smsticket.cz) | body | the email's HTML body (its plain-text part is empty; event name from the subject line) |
| WebTicket (webticket.cz) | ics | the confirmation's own `.ics` attachment (seat, price and order details from the email body) |
| GoOut (goout.net) | body | the schema.org reservation markup embedded in the email's HTML (exact start time; end time, section and price from the visible HTML) |
| Colosseum / NPÚ (colosseum.eu) | PDF/OCR | the attached `Vstupenky.pdf` ticket only (the tax receipt and terms PDFs are ignored) |
| Cinema City (cinemacity.cz) | body | the order-details table in the email's HTML (venue from the subject line) |

A portal is assigned a mode implicitly, by which parser registry its sender
address is registered in — there is no `mode` config field here (unlike the
transport-tickets action, which declares one explicitly).

### PDF/OCR mode

Some portals send a confirmation whose body is pure boilerplate ("thanks for
your purchase, your e-ticket is attached") — every real detail (event name,
date/time, venue) lives only inside the attached PDF. Since Apps Script has
no native PDF text parser, this mode:

1. Uploads the PDF to a project-owned, auto-managed temp Drive folder
   (`GAS Email Manager - Temp`, created automatically if missing).
2. Converts it to a Google Doc via the Drive Advanced Service — this
   triggers Google's OCR pipeline, which works whether the source PDF has a
   real text layer or is a scanned image.
3. Reads the converted Doc's text, deletes the temp Doc, and parses the
   result with the matching portal's own parser.
4. Creates ONE calendar event for the whole purchase, no matter how many
   tickets/pages the PDF contains.
5. If that portal's `insertPdfIntoEvent` is on, moves the original PDF into
   your permanent configured Drive folder and attaches it to the event as a
   real Calendar attachment; otherwise deletes it. Nothing lingers in
   either Drive folder unless you asked for it.

**Golden Tours** (`assistant@curatedplanet.com`) is worth calling out:
the voucher PDF carries its OWN order reference, a different literal
value from the booking reference shown in the confirmation email's
subject and body — since this mode only ever reads the OCR'd PDF text,
the PDF's own reference is what dedup uses. The booking-platform's own
reference is still captured — from the email's subject line, not its
body — and surfaced in the event's description, so the owner can
cross-reference their inbox. The event's location is the voucher's own
meeting point; its date and time come from the voucher's own "Travel
Date"/"Meeting Time" fields, including an English three-letter month
abbreviation (e.g. "Jan") via a small lookup table. The ticket PDF is
attached by default (`insertPdfIntoEvent` shipped on), since it is both
the real boarding voucher and the source of the dedup identifier. No
content detector is registered for this sender; this plan's SUMMARY
documents why.

**Colosseum / NPÚ** (`vstupenky.npu@colosseum.eu`) confirmations from
the Czech National Heritage Institute (castles and chateaux) carry
THREE PDF attachments — a real ticket, a tax receipt, and a terms and
conditions document — and only the ticket is ever uploaded, OCR'd or
attached; the receipt and terms PDFs are never read. The event's title
is the venue plus the tour circuit (e.g. "Lysice - I. Reprezentační
prostory"), and its location is the venue alone. The visit date and
time come from the ticket itself, never from the "Datum vystavení"
issue/purchase timestamp printed alongside it. Dedup uses the number
printed under the ticket's own QR code — one QR code covering several
people on the same ticket still creates exactly one event. With no end
time on the ticket, a 2-hour default length applies, same as every
other PDF/OCR portal. The ticket PDF is attached by default
(`insertPdfIntoEvent` shipped on). No content detector is registered
for this sender. Other institutions on the shared colosseum.eu
ticketing platform send from their own addresses and are not covered
yet — they would each need their own entry, added once a real sample
from that institution is available.

**enigoo.cz** also sends a second kind of ticket: an open-validity
pass (e.g. "STORY OF LIGHTS" at hrad Špilberk) that can be used on any
of several days within a validity window, rather than a single
scheduled performance. Its PDF has no specific visit date or time at
all — only a purchase date and a "Valid until" expiry date — so for
this case only, enigoo.cz's parser also receives the confirmation
email's HTML body (every other PDF/OCR portal still gets just the
OCR'd PDF text). It creates ONE all-day event on the pass's last valid
day, as an expiry reminder — titled from the email subject (since the
event name on this kind of ticket is a banner image, not OCR'able
text) and located via the "ADDRESS" line in the email body. Ordinary
enigoo.cz tickets with a real scheduled date and time are unaffected
and keep working exactly as before.

### Body mode

Other portals put everything in the email body itself. This mode reads
`message.getPlainBody()` and never touches Drive or OCR at all — no temp
folder, no Doc conversion. When that comes back blank, the action renders
the HTML body to plain text itself and parses that instead. A portal
whose HTML carries schema.org reservation markup (GoOut), or whose event
data sits in a real HTML table (Cinema City), is read from the raw HTML
instead, because any plain-text rendering throws that markup away or
flattens the table's columns. If that portal's `insertPdfIntoEvent` is
on and it has a ticket PDF worth keeping, the PDF is moved straight into
your permanent Drive folder and attached; there is nothing to clean up
otherwise, because nothing was ever uploaded.

Each body-mode portal anchors on literal markers that actually appear in its
own emails, never on line positions — email-to-plain-text rendering reflows
text unpredictably, and a layout-position parser breaks the first time a
template shifts.

**Fever** (`hello@feverup.com`) is worth calling out: unlike every other
body-mode portal, the event name is read from the email's **Subject line**
first (a literal-prefix match, never a colon split, since a real Fever event
name can carry its own internal colon), falling back to the body's own first
surviving line only if the subject doesn't yield one. That body fallback is
hardened against Gmail's own `[image: <alt text>]` placeholder lines, which
Gmail's `getPlainBody()` rendering can leave as the apparent "first line" in
place of the real text. Fever also sends ordinary marketing mail from the
same address, so a content detector gates admission on purchase-detail
markers actually being present, never on sender address alone.

**smsticket.cz** (`info@smsticket.cz`) is worth calling out: its
confirmation carries a plain-text part that is present but empty, so the
action reads its own rendering of the HTML body instead. The event name
comes from the subject line first (a literal-prefix match, never a colon
split), falling back to the body. The date, time and venue come from the
body; there is no end time, so the 2-hour default applies. One event
covers the whole purchase however many seats it contains, and the
description lists each seat, its price and its entry code. Dedup is keyed
on the purchase's first entry code. smsticket.cz also sends newsletters
from the same address, so a content detector admits a message only when it
carries both an event date and at least one entry code. The single PDF
holding every ticket of the purchase can be attached when
`insertPdfIntoEvent` is on (shipped off).

**GoOut** (`info@mg.goout.net`) is worth calling out: its confirmation
has no plain-text part at all. Instead of parsing rendered text, the
action reads the machine-readable schema.org reservation markup GoOut
embeds in the HTML for Gmail: one block per ticket, carrying the event
name, an exact start time including its UTC offset, and the venue's
name and street address. The buyer's own name sits in the same markup
and is never used. One event covers the whole order. Its end time comes
from the visible "17:00–18:05" line only when that line agrees with
the markup's start, otherwise the 2-hour default applies. Its
description lists each ticket's section, price and ticket number, plus
the order number. Dedup is keyed on the order number. GoOut also sends
promotional mail through the same pipeline, so a content detector
admits only mail carrying reservation markup, and never a reservation
marked as anything other than confirmed (a cancellation never creates
an event). The ticket PDF is recognized by the date-and-time tail of
its filename and is never confused with the separate `receipt.pdf`. It
is attached when `insertPdfIntoEvent` is on (shipped off). The Apple
Wallet links in the email are never followed. Because the markup is the
same one Gmail reads, Google Calendar's own "Events from Gmail" feature
may add its own copy of the event. That copy is Google's, not this
action's.

**Cinema City** (`noreply@cinemacity.cz`) is worth calling out: its
confirmation repeats the whole order twice, in Czech then in English, and
each language's values are matched to their own column headers in a real
HTML table, not to fixed positions — a renamed or reordered column (or an
English fallback, when the Czech table can't be read) still works. The
start time is the screening time printed in that table, never the separate
transaction timestamp also printed in the email — that is just when the
purchase was made. The location is the cinema's own name only, taken from
the subject line (or, failing that, the body's own venue sentence); the
email gives no street address for the cinema itself, only the company's
unrelated registered-office address in the footer, which is never read.
With no end time in the email, the 2-hour default applies. One event
covers the whole order, however many seats it lists — whether that is
several rows or one row naming several seats — and its description lists
the screen, every seat, the ticket count, the total and the service fee,
plus the order number. An order whose rows disagree about which screening
they belong to is reported as a failure rather than guessed at. Dedup is
keyed on the order number. Cinema City also sends newsletters from the
same address, so a content detector admits a message only when the
order-details table is actually present. The ticket PDF (its filename
always starts with "PrintAtHome") can be attached when `insertPdfIntoEvent`
is on (shipped off).

**Entradio** (`no-reply@app.entradio.cz`) is worth calling out: it is a
white-label platform many venues send through, not a venue itself, so the one
sender address covers every venue on it and its parser anchors purely on
Entradio's own template structure. Its confirmations carry **no ticket PDF at
all** — the only attachment is the venue's terms and conditions, so no PDF
finder is registered for it. Instead, when that portal's `insertPdfIntoEvent`
is on, the action follows the confirmation's own "download tickets" link and
attaches whatever file comes back; unconditionally (regardless of that
toggle), it also fetches each purchased seat's QR-code image straight from
Entradio's own endpoint and attaches those too — both land in your permanent
Drive folder alongside every other portal's attachments. If a fetch fails
(an expired link, a network hiccup), the event is still created — an
attachment is never allowed to block the event — and you get a one-off
e-mail only if literally nothing could be attached. The created event gets
the order number, the venue address, and a description listing each seat
(section/row/seat) from the order.

### ICS mode

Ticketportal.cz's confirmation email carries a genuine `.ics` attachment with
clean, structured event data — `SUMMARY`, `LOCATION`, and a real `DTSTART`/
`DTEND` resolved through the attachment's own `VTIMEZONE`, unlike every other
portal above, which has nothing to parse but Gmail's rendered body text. This
mode reuses the ICS action's own `.ics` parser directly (see
[ICS-to-Calendar import](#ics-to-calendar-import)) rather than regexing
anything, so it inherits that parser's mislabeled-encoding recovery for free
and needs no portal-specific date/time parsing at all. The event's end time
comes from the `.ics`'s real `DTEND`, not the fixed 2-hour default every
body/PDF-mode portal falls back to when its source carries no end time.

The confirmation's ticket PDF is found by filename among several attachments
(a fee receipt and the general terms-and-conditions PDF are also attached but
are not tickets) and, when `insertPdfIntoEvent` is on, attached to the event
exactly like every other portal. The dedup identifier comes from that PDF's
own filename (the order number), deliberately **not** from the `.ics`'s own
`UID` — that UID identifies the performance/showing, not the individual
order, and two different real orders for the same show would otherwise be
wrongly treated as duplicates of each other.

**WebTicket.cz** (`automat@webticket.cz`) is worth calling out: its
plain-text part writes the event name in capitals, while its `.ics` keeps
the real casing, which is why it is an ics-mode portal. Its `.ics` gives an
exact start time but an end equal to the start, so the 2-hour default
applies. The event's location is the venue's address part, and the full
venue line (website and phone) goes in the description, along with each
seat and its price and the order reference ("Zakázka #..." plus the
venue's own number). Dedup is keyed on the WebTicket order number from the
ticket PDF's filename, falling back to the order number in the body. It is
never the `.ics` UID, which WebTicket mints fresh for every email it
sends. WebTicket sells on behalf of many venues, so the one sender address
covers them all. The ticket PDF is attached by default (`insertPdfIntoEvent`
shipped on), since it also supplies the dedup identifier. Before this
version, WebTicket's `.ics` was picked up by the generic ICS import as a
zero-length event. Configuring the portal hands it to this action instead.

**No `excludeFrom` entry needed.** Unlike an `'ics'`-mode transport-tickets
carrier (see [Transport tickets](#transport-tickets)), a ticketing-portals
sender never needs to be added to `ICS_ACTION_CONFIG.excludeFrom` by hand —
see [Security notes](#security-notes) for why.

**Duplicate protection:** each created event is tagged with a stable
identifier extracted from the ticket (its ticket or order number — for
smsticket.cz, the purchase's first entry code) via a
private `extendedProperties` tag, checked against existing calendar events
before creating a new one — the same tag-before-create pattern the
booking.com action already uses, so reprocessing the same email can never
create a second event. A portal whose emails carry no stable number at all
(Ticketmaster CZ) is a documented exception that simply does not get this
protection.

**Per-portal parsers, one shared file.** A portal's PDF or body layout is
platform-specific code, not just configuration — same principle as a
language pack's `parseDateLine`. Unlike language packs, all portal parsers
live together in one file, `src/07-action-ticketing-portals.js` (an explicit
project choice, not a limitation) — adding a new portal means adding a
config entry plus a parser function in that same file.

**New OAuth scopes:** this action needs `https://www.googleapis.com/auth/drive`
(folder/file management — the broader scope, not `drive.file`, since it
needs to find folders you may have created yourself, not just ones the
script created), `https://www.googleapis.com/auth/documents` (reading the
OCR-converted Doc's text), and `https://www.googleapis.com/auth/script.external_request`
(this project's first outbound HTTP fetch, added for Entradio's ticket-file
and QR-code downloads). You'll be prompted to re-authorize the first time
you run anything after adding this action.

## Transport tickets

A train/bus carrier's confirmation email either already carries a `.ics`
invite with the trip's real data (RegioJet), or has no `.ics` at all and
carries every detail only in the plain-text body (IDOS.cz). Each registered
carrier declares which shape its email has via a `mode` field
(`'ics'` or `'body'`) — both modes share the exact same dedup / PDF-archive /
Calendar-write pipeline downstream; only how the event's data is extracted
differs.

**`mode: 'ics'`** (RegioJet):

1. Reuses the ICS action's own iCalendar parser to read the invite's `.ics`
   attachment: departure/arrival stops and times (resolved through the
   invite's own `VTIMEZONE` rules, same as the ICS action), route summary,
   and the invite's `UID`/`SEQUENCE`. Sharing the same parser also means it
   inherits the ICS action's mislabeled-encoding recovery (see
   [ICS-to-Calendar import](#ics-to-calendar-import)) for free.

**`mode: 'body'`** (IDOS.cz):

1. Parses `message.getPlainBody()` directly with a carrier-specific text
   parser (no `.ics`, no PDF text extraction) — station names, departure/
   arrival date and time, seats, and the order code, all pattern-anchored
   (never dependent on line position, since Gmail's rendering of a message
   body isn't guaranteed to preserve line boundaries).

**Both modes then:**

2. If the carrier's `insertPdfIntoEvent` is on, copy the accompanying ticket
   PDF into your permanent configured Drive folder (the same one the
   ticketing-portals action uses) and attach it to the event as a real
   Calendar attachment.
3. Tag the created event with a stable identifier extracted from the ticket
   (its ticket/order number — purchase-scoped when the carrier sells
   multi-seat orders as one ticket, e.g. IDOS.cz's own order code, rather
   than a narrower per-seat number) via a private `extendedProperties` tag,
   checked against existing calendar events before creating a new one —
   same tag-before-create pattern the booking.com and ticketing-portals
   actions already use.

**Cancellations (`mode: 'ics'` carriers only, e.g. RegioJet):** a cancellation
email carries its own `.ics` with the VEVENT's `STATUS` set to `CANCELLED` —
detected purely from that RFC 5545 field, never from the email's subject or
body text, so it works identically regardless of which language/locale the
carrier sends the email in. A match deletes the calendar event the original
confirmation created; a cancellation matching nothing (already removed, or
its confirmation was never processed) is a silent no-op, never a failure.

**Reissued tickets update in place, and out-of-order delivery can't undo
that:** a rebooking after a cancellation (or any reissue) can arrive from the
carrier with the SAME ticket number and the SAME iCalendar `UID` as the
original, just with different seats. Since a `.ics`-carrying entry's Calendar
write is already idempotent by that `UID`, the ticket-number dedup check
(point 3 above) is applied only to carriers with no `.ics` at all — a
UID-bearing reissue always reaches the write and updates the existing event
rather than being silently skipped or duplicated. Because a cancellation and
its superseding rebooking are independent emails that can be processed in
either order, every write also records the invite's own `DTSTAMP` (the
"generated at" timestamp, which — unlike `SEQUENCE` — some carriers do NOT
keep increasing across a cancel-then-rebook sequence, so `SEQUENCE` alone
isn't a safe staleness check): a cancellation is applied only if it isn't
already older than what's currently on the calendar, so a cancellation
processed after its own rebooking can't delete it.

**Adding a carrier with no `mode` field:** an entry with no `mode` set
resolves to `'ics'` unless a body-mode parser has been registered for that
carrier's sender address in the source code — this is a back-compat
guarantee, not something to rely on for a new carrier. Always set `mode`
explicitly when registering one.

**Why a separate action instead of just using the ICS action for `'ics'`-mode
carriers?** The generic ICS action would already import a `.ics`-carrying
carrier's invite on its own — but without archiving or attaching the ticket
PDF, and without the ticket's own identifier as the dedup key. Registering an
`'ics'`-mode carrier here is only useful alongside adding that carrier's
sender address to the ICS action's `excludeFrom` list (see
[Configuration reference](#configuration-reference)), so the two actions
don't both create a competing event for the same email. This doesn't apply
to `'body'`-mode carriers like IDOS.cz — the generic ICS action has nothing
to import for them in the first place, since there's no `.ics` attachment at
all.

## Meetings

For a general meeting-invitation email — an interview invite, a Teams/Zoom/
Google Meet link, anything that isn't a structured `.ics` — the event data
lives only in the email BODY, not an attachment. This action owns exactly
that case: it only ever claims a message that has NO `.ics` attachment at
all (the ICS action already imports those correctly on its own), matched to
a configured "system" by the sender's email domain.

**Detection — sender domain AND invitation-shaped body, not sender alone:**
each configured system is a `{ domainPattern, calendarId }` entry.
`domainPattern` supports a `*.`-prefixed subdomain wildcard (`*.teamio.com`
matches `recruit.teamio.com`, `notify.teamio.com`, and bare `teamio.com`
itself) or an exact domain with no wildcard. A domain match alone is not
enough to claim a message: the body must also carry that system's
invitation label pairs (e.g. Teamio's `Kdy:`/`Čas:` or `When:`/`Time:`).
Sender-matched mail without that structure — a rejection notice, a status
update, anything that isn't actually an invitation — is left alone
entirely, not claimed and not labeled as failed. Adding a new system needs
one new config entry plus one new parser function *and* a matching
invitation-detector function, both registered by that same domain-pattern
string — the matching logic itself never changes.

**Teamio** (`*.teamio.com`) is the first system:

1. Reads the matched label lines from the email body — Czech (`Kdy:`,
   `Čas:`, `Kde:`) or English (`When:`, `Time:`, `Where:`) — for the date,
   time (+ duration, when stated), and location.
2. **Location is read from the HTML body, not the plain-text body.** Teamio's
   mailer rewrites every plain-text URL into a `track.teamio.com`
   click-tracking redirect, so the real, human-recognizable meeting URL
   (e.g. a `teams.microsoft.com` link) exists only in the email's HTML part.
   The action reads it from there; if no HTML body is available it falls
   back to the plain-text value.
3. The description echoes the same resolved location back on its own `Kde:`/
   `Where:` line (never a second, independently-sourced copy), followed by
   every other distinct link found in the body — e.g. a "confirm your
   attendance" link — under a `Links:` heading, one blank line between each
   entry.
4. **Every event's description always opens with the sender's identity** —
   `From: <display name> <email address>` as its first line, followed by a
   blank line, then the rest of the description. This is applied once, at
   the pipeline level shared by every configured system, not inside Teamio's
   own parser — so it holds for Teamio today and for any future system with
   no extra work. The display name is sanitized (line breaks collapsed,
   angle brackets stripped) since it comes from an unauthenticated email
   header.
5. When the body states no explicit duration, falls back to
   `defaultDurationMinutes` (see [Configuration reference](#configuration-reference)).
6. Tags the created event with a stable identifier via a private
   `extendedProperties` tag, checked against existing calendar events before
   creating a new one — same tag-before-create dedup pattern the
   booking.com/ticketing-portals/transport-tickets actions already use, since
   a body-sourced invite has no `.ics` `UID` to key off of.

**Why a separate action instead of extending the ICS action?** The ICS
action's entire design is built around parsing a structured `.ics`
attachment — a general meeting invite with no attachment has nothing for it
to parse. This action is scoped to exactly the complementary case (no `.ics`
present) so the two never compete for the same email.

## Security notes

- **Attendees are never real Calendar guests.** Organizer/attendee names
  from an `.ics` are surfaced as plain text in the event description only.
  The script never adds them as actual Calendar participants and never
  sends a calendar invitation on your behalf — the `.ics` attachment is
  untrusted, attacker-controllable input, and doing so would let a
  malicious invite make your account contact or notify arbitrary third
  parties.
- **Sender allow-lists are a convenience filter, not an authentication
  boundary.** They check the Gmail "From" header as GmailApp reports it —
  there is no SPF/DKIM/DMARC verification in-script.
- **The booking.com action's remove path deletes a real calendar event with
  no dry-run mode.** Matching is exact when a confirmation-number tag is
  present, and fuzzy (hotel name + date overlap) otherwise — see
  [Booking.com matching](#bookingcom-matching). Review the matching logic
  and test against your own real emails before relying on it unattended.
- **The ticketing-portals action's Drive scope is broader than strictly
  needed for defense-in-depth (`drive`, not `drive.file`).** This is
  necessary so it can find a permanent attachment folder you created
  yourself, rather than only folders the script created — be aware this
  scope grants the script access to your Drive generally, not just the
  folders this feature uses.
- **The ICS action structurally refuses any sender configured in the
  ticketing-portals action**, so a portal like Ticketportal.cz whose
  confirmation carries a genuine `.ics` attachment can never get a second,
  unlinked calendar event from the generic ICS action racing its own
  ticket-specific one. This is deliberately **not** implemented as another
  `excludeFrom` entry (empty by default, so an entry you forgot to add would
  silently fail to protect you) — it's checked directly against the
  ticketing-portals action's own configured sender list, so it holds with no
  setup step and covers every current and future ticketing portal for free.
## Project layout

Apps Script's editor lists files alphabetically with no manual reordering,
so files are numbered to keep related code grouped:

| File | Contents |
|------|----------|
| `src/01-setup.js` | Global runtime `CONFIG`, one-time `setup()` (labels + trigger) |
| `src/02-main.js` | `processEmails()` entry point, label helpers, failure notification |
| `src/03-action-management.js` | Action registry + per-action dispatch/isolation (incl. the enable/disable toggle) |
| `src/04-----------.js` | Empty — visual separator before the actions section |
| `src/05-action-cfg-ics-import.js` | `ICS_ACTION_CONFIG` — the ICS action's settings |
| `src/05-action-ics-import.js` | The ICS-to-Calendar action (parser, action descriptor) |
| `src/06-action-cfg-booking-com-management.js` | `BOOKING_ACTION_CONFIG` — the booking.com action's settings |
| `src/06-action-booking-com-management.js` | The booking.com management action (parsers, matching, action descriptor) |
| `src/06-lang-en.js` | English language pack for the booking.com action's email-text matching |
| `src/06-lang-cs.js` | Czech language pack (see [Language packs](#language-packs)) |
| `src/07-action-cfg-ticketing-portals.js` | `TICKETING_PORTALS_ACTION_CONFIG` — the ticketing-portals action's settings |
| `src/07-action-ticketing-portals.js` | The ticketing-portals action (Drive/OCR pipeline, every portal's parser, action descriptor) |
| `src/08-action-cfg-transport-tickets.js` | `TRANSPORT_TICKETS_ACTION_CONFIG` — the transport-tickets action's settings |
| `src/08-action-transport-tickets.js` | The transport-tickets action (.ics-VEVENT-sourced, reuses the ICS action's parser, action descriptor) |
| `src/10-action-cfg-meetings.js` | `MEETINGS_ACTION_CONFIG` — the meetings action's settings |
| `src/10-action-meetings.js` | The meetings action (domain-matched systems, Teamio's body/HTML parser, action descriptor) |
| `src/appsscript.json` | Apps Script manifest (timezone, OAuth scopes, Advanced Calendar/Drive/Documents Services) |

Each action's own settings live in a `const *_CONFIG` object in its own
sibling `*-cfg-*.js` file — global, cross-action settings live in
`01-setup.js`. An action descriptor reads its config through a `get
config()` getter rather than a plain object property, so which of the two
files Apps Script happens to load first never matters.

## Setup

1. Install [clasp](https://github.com/google/clasp) and log in:
   ```
   npm install -g @google/clasp
   clasp login
   ```
2. Create a new Apps Script project (or use an existing one) and copy
   `.clasp.json.example` to `.clasp.json`, filling in your script ID:
   ```
   cp .clasp.json.example .clasp.json
   ```
3. Push the source:
   ```
   clasp push
   ```
4. Run `rebuildScriptProperties()` once from the function picker, then set
   your real values in Project Settings → Script Properties (recommended —
   see [Live settings override](#live-settings-override-script-properties),
   these survive every future `clasp push`). At minimum, set
   `01-setup-CALENDAR_ID` to your target Google Calendar's ID (find it under
   Calendar Settings → Settings and sharing → Integrate calendar). Editing
   `CONFIG`/`ICS_ACTION_CONFIG`/`BOOKING_ACTION_CONFIG` directly in the code
   files still works too, but any value set there gets overwritten on your
   next `clasp push`.
5. In the Apps Script editor, confirm the **Calendar** Advanced Service
   shows as enabled (Services panel, left sidebar) — required for
   `Events.import`. If it's not listed, add it (its scope is already
   declared in the manifest, so this should already be linked after a
   `clasp push`).
6. Run `setup()` once from the editor and authorize the requested scopes
   (Gmail modify, Calendar, Drive, Documents, mail send, user email — Drive
   and Documents are needed only by the ticketing-portals action's PDF/OCR
   pipeline). This creates the processed/failed Gmail labels and installs
   the time-driven trigger.
7. `processEmails()` now runs automatically on the configured interval, or
   you can run it manually to test.

## Configuration reference

Every field below can also be set live via Script Properties instead of
editing code — see
[Live settings override](#live-settings-override-script-properties) for the
exact property key each one maps to.

**Global** — `CONFIG` at the top of `src/01-setup.js` (no bound spreadsheet):

| Field | Meaning |
|-------|---------|
| `calendarId` | DEFAULT/fallback Google Calendar ID — used by both actions unless an action-level or per-sender override below applies |
| `labelName` | Gmail label applied once a thread has been processed |
| `failedLabelName` | Additional label applied if any action failed |
| `daysBack` | How many days back to search for unlabeled threads |
| `installTrigger` | Whether `setup()` installs the time-driven trigger |
| `triggerIntervalMinutes` | Trigger interval — must be one of `1, 5, 10, 15, 30` |
| `ticketAttachmentDriveFolderName` | Drive folder name (looked up or created, not a folder ID) where a ticket PDF is stored when a portal's `insertPdfIntoEvent` is on |

**ICS import action** — `ICS_ACTION_CONFIG` in
`src/05-action-cfg-ics-import.js`:

| Field | Meaning |
|-------|---------|
| `enabled` | Cross-cutting toggle — `false` skips this action entirely |
| `notifyOnFailure` | Whether a failure notification email is sent when this action throws |
| `importOnlyFrom` | Array of sender email addresses to restrict import to; empty (default) imports from any sender |
| `excludeFrom` | Array of sender email addresses to skip entirely, regardless of `importOnlyFrom` — empty (default) excludes nobody. Use this to hand a sender off to a more specific action that isn't the ticketing-portals action (e.g. an `'ics'`-mode transport-tickets carrier) so the two don't both create an event for the same email. A ticketing-portals sender needs no entry here — that hand-off is automatic and unconditional, see [Security notes](#security-notes) |
| `calendarId` | Overrides `CONFIG.calendarId` for every ICS import, regardless of sender, unless a `calendarIdBySender` entry below also matches |
| `calendarIdBySender` | Array of `{ from, calendarId }` — routes a specific sender's `.ics` invites to a specific calendar, taking priority over both this action's own `calendarId` and the global default. First match in list order wins. Independent of `importOnlyFrom` (a separate gate for whether a message is processed at all) |

**Booking.com management action** — `BOOKING_ACTION_CONFIG` in
`src/06-action-cfg-booking-com-management.js` (language-dependent label text
lives separately — see [Language packs](#language-packs)):

| Field | Meaning |
|-------|---------|
| `enabled` | Cross-cutting toggle — `false` skips this action entirely |
| `notifyOnFailure` | Whether a failure notification email is sent when this action throws |
| `senderAllowList` | Sender addresses this action processes; defaults to `noreply@booking.com` only |
| `addToCalendar.enabled` | Whether the confirmation-email safety-net event creation is active |
| `removeFromCalendar.enabled` | Whether the cancellation-email event deletion is active |
| `searchWindowPaddingDays` | Days padded around check-in/check-out when enumerating candidate calendar events |
| `wideFallbackWindowYears` | Fallback search window half-width (years) when check-in/check-out dates can't be parsed |
| `eventOverlapToleranceDays` | Slop tolerance (days) for the fuzzy date-overlap match |
| `calendarId` | Overrides `CONFIG.calendarId` for ALL of this action's Calendar API calls (add and remove paths alike). No per-sender map — booking.com only ever sends from one known address in practice |

**Ticketing-portals action** — `TICKETING_PORTALS_ACTION_CONFIG` in
`src/07-action-cfg-ticketing-portals.js`:

| Field | Meaning |
|-------|---------|
| `enabled` | Cross-cutting toggle — `false` skips this action entirely |
| `notifyOnFailure` | Whether a failure notification email is sent when this action throws |
| `ticketingPortals` | Array of `{ identifyingEmail, calendarId, insertPdfIntoEvent }` — one entry per supported ticketing portal, matched by its confirmation email's sender address. `calendarId` falls back to `CONFIG.calendarId` when unset. See [Ticketing portals](#ticketing-portals) |

**Transport-tickets action** — `TRANSPORT_TICKETS_ACTION_CONFIG` in
`src/08-action-cfg-transport-tickets.js`:

| Field | Meaning |
|-------|---------|
| `enabled` | Cross-cutting toggle — `false` skips this action entirely |
| `notifyOnFailure` | Whether a failure notification email is sent when this action throws |
| `transportSenders` | Array of `{ identifyingEmail, calendarId, insertPdfIntoEvent, mode }` — one entry per supported carrier, matched by its confirmation email's sender address. `mode` is `'ics'` or `'body'` (see [Transport tickets](#transport-tickets)); always set it explicitly for a new carrier — an entry with no `mode` falls back to `'ics'` unless a body parser is registered for that address in the source code. `calendarId` falls back to `CONFIG.calendarId` when unset. Ships with a RegioJet (`mode: 'ics'`) and an IDOS.cz (`mode: 'body'`) entry by default. For an `'ics'`-mode carrier, remember to also add its sender address to `ICS_ACTION_CONFIG.excludeFrom` above |

**Meetings action** — `MEETINGS_ACTION_CONFIG` in
`src/10-action-cfg-meetings.js`:

| Field | Meaning |
|-------|---------|
| `enabled` | Cross-cutting toggle — `false` skips this action entirely |
| `notifyOnFailure` | Whether a failure notification email is sent when this action throws |
| `defaultDurationMinutes` | Fallback event duration (minutes) used only when a matched invitation's own body states no explicit duration |
| `meetingSystems` | Array of `{ domainPattern, calendarId }` — one entry per supported meeting system, matched by the sender's email domain (`*.`-prefixed subdomain wildcard supported). `calendarId` falls back to `CONFIG.calendarId` when unset. Ships with one Teamio (`*.teamio.com`) entry. See [Meetings](#meetings) |

## Live settings override (Script Properties)

`clasp push` always overwrites `src/*.js` with your local copy — so any
setting you edit directly in a code file gets silently reset on the next
push. Every setting above can instead be set in **Script Properties**
(Apps Script editor → Project Settings → Script Properties), which `clasp
push` never touches at all. The code file's own value becomes just the
fallback default and living documentation (comments, examples) — the
*actual* live value, once set, survives every future push.

**Setup:** run `rebuildScriptProperties()` once from the function picker.
It writes all 32 settings as visible rows — anything you've already
customized in code is preserved as-is, and everything else appears with the
literal placeholder text `DefaultValue` (Script Properties can't store an
empty value, so this stands in for "not overridden — use the code
default"). Edit any row's value to activate that override; set it back to
the literal text `DefaultValue`, or delete the row, to revert to the code
default. Re-run `rebuildScriptProperties()` any time a future update adds a
new setting — it only fills in what's missing, never touches an existing
value, and keeps every row in a consistent order.

**Property key naming:** each key is prefixed with the file it comes
from — `01-setup-*` (from `CONFIG`), `05-action-ics-*` (from
`ICS_ACTION_CONFIG`), `06-action-booking-com-*` (from `BOOKING_ACTION_CONFIG`),
`07-action-ticketing-portals-*` (from `TICKETING_PORTALS_ACTION_CONFIG`),
`08-action-transport-tickets-*` (from `TRANSPORT_TICKETS_ACTION_CONFIG`)
— followed by the setting name in caps, e.g. `01-setup-CALENDAR_ID`,
`06-action-booking-com-CALENDAR_ID`. Simple list settings
(`importOnlyFrom`, `excludeFrom`, `senderAllowList`) are entered as a
comma-separated string (`alice@example.com, bob@example.com`);
`calendarIdBySender`, `ticketingPortals`, and `transportSenders` are the
settings that need valid JSON — **note that JSON requires double-quoted
keys and string values** (`[{"from":"boss@work.com","calendarId":"abc@group.calendar.google.com"}]`),
unlike a plain JavaScript object literal (single quotes / unquoted keys),
which will silently fail to parse and fall back to the code default with no
visible error. Each setting's own code-file comment shows a correct example
value ready to paste in.

**`checkScriptPropertiesSyntax()`** — run manually any time to validate
every stored value against its expected type (boolean, number, or the
`calendarIdBySender` JSON shape) without changing anything. Reports the
exact key and problem for anything malformed. At runtime, a malformed value
never crashes `processEmails()` — it's used as the trigger to catch a typo
ahead of time, not a hard requirement; a bad value just falls back to the
code default silently.

## Admin web app

A single owner-only page that covers the manual maintenance work the [Setup](#setup)
and [Live settings override](#live-settings-override-script-properties)
sections above otherwise require opening the Apps Script editor for: running
`processEmails()` / `rebuildScriptProperties()` / `checkScriptPropertiesSyntax()`
on demand with the result shown directly in the page, and viewing/editing
every one of the 34 settings from [Configuration reference](#configuration-reference)
in one place.

**The four JSON-shaped settings** (`calendarIdBySender`, `ticketingPortals`,
`transportSenders`, `meetingSystems`) render as structured, add/copy/remove-row
tables with one input per field — not a free-text JSON box. This removes the
JSON-vs-JS-object-literal pitfall called out in [Live settings override](#live-settings-override-script-properties)
entirely: there's nothing to hand-type, so there's nothing to get wrong. Each
row also carries a **Copy** button, which appends a new row pre-filled with
that row's current values — duplicating a near-identical portal or sender
entry is one click and a tweak, not retyping every field by hand.

**Deploying it:**

1. `clasp push`, then Apps Script editor → **Deploy → New deployment**, type
   **Web app**.
2. Set **Execute as: Me** and **Who has access: Only myself** — this is not
   optional. `appsscript.json` already declares this in its `webapp` block,
   but a deployment carries its own access setting that can diverge from the
   manifest, so confirm it explicitly in the Deploy dialog itself (and again
   later in **Manage deployments** if you ever re-deploy).
3. Open the deployment's `/exec` URL while signed into the same Google
   account the script runs as. Every request — the page load and every
   button/save action — is independently re-checked server-side
   (`Session.getActiveUser()` vs `Session.getEffectiveUser()`); the access
   setting above is necessary but the app does not rely on it alone.

**On the page:** a **Run** tab with the three maintenance buttons (one shared
result box, labeled by which action produced it) and a **Settings** tab, with
six sub-tabs mirroring this codebase's own file layout (Setup, ICS Import,
Booking.com, Ticketing Portals, Transport Tickets, Meetings). Settings load showing
their current *effective* value (a live Script Property override if one is
set, otherwise the code default) and save with one **Save settings** button
that writes every changed key in a single all-or-nothing call — if any value
fails validation, nothing is written, not even the fields that were fine.

No execution history or log viewer — this only shows the immediate result of
whatever you just ran, not a persisted history. Use the Apps Script editor's
own **Executions** view for that.

## Testing

The parser, builder, matcher, and notification-body logic are pure functions
(no GAS globals), exported via a guarded `module.exports` that's inert under
the Apps Script runtime, so they're testable under plain Node:

```
node --test test/*.test.js
```

## License

MIT — see [LICENSE](./LICENSE).
