# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Static HTML/CSS in `website/`, no framework, no build step. Colours come from
`design/tokens.css` via `npm run tokens` (tools/tokens-sync.mjs). Deployed by
the owner per FTP to a Netcup webhosting package under performingsoft.de.

## Users

Freelance artists and small teams (1–5 people) in the performing arts in the
DACH region: independent theatre and dance groups, production offices, solo
artists. They visit the site to understand what the apps do, whether they can
trust them with sensitive data, and how to get them. Secondary audience:
funders and venues who hear of the apps from artists.

## Product Purpose

"performing soft" is the umbrella name (since 11.12.2026) for three desktop
apps that take the paperwork off people who make theatre and performance:

- **Antrag 3000** – find suitable public funding, prepare applications
  (Word export), track status and deadlines, settle the grant afterwards
  (receipts split across funders, Verwendungsnachweis). Released (0.7.0),
  Windows, macOS pilot.
- **Papierkram 3000** – bookkeeping for freelance artists in Germany:
  receipts, bank import, invoices, VAT return, EÜR, yearly archive.
  In development, pilot on request.
- **Dispo 3000** – theatre scheduling (Disposition): rehearsal and
  performance plans, people and rooms, warnings, tours, fees, shared plans
  for the team and a phone link for cast and crew. In development, pilot on
  request.

The website's success: a visitor understands the three apps in seconds, trusts
the data promise, and either downloads Antrag 3000 or writes for a pilot.

## Positioning

Sensitive data (names, addresses, IBAN, budgets, fees, contracts) are stored
only locally and encrypted with the user's password; they never leave the
device. Where a team shares something (Dispo), it travels end-to-end
encrypted. Open source (GPLv3); a possible subscription concerns the service
and data, never the app code. Built by people from the field for the field,
not by a SaaS company.

## Operating Context

Visitors come from word of mouth, funding contexts and theatre networks, on
laptops and phones. Antrag 3000 download from our own server
(sync.antrag3000.de/updates), SHA-256 checksums published on GitHub Releases; the Windows installer is not yet code-signed (SignPath
applied), so Windows warns on first install. Contact only by mail
(pilot@antrag3000.de).

## Capabilities and Constraints

- German only, informal "du", calm and honest tone, no hype.
- No tracking, no cookies, no external fonts, CDNs or embeds (the site must
  keep the apps' data promise).
- No inline `style=""` attributes; one shared stylesheet.
- App names stay; each app is shown as "… von performing soft".
- Papierkram 3000 and Dispo 3000: describe features, mark as "in
  Entwicklung, Pilot auf Anfrage", no download.
- Open decision: Impressum (owner does not want to publish a home address);
  the site goes online only after this is settled.
- antrag3000.de is to redirect to the Antrag page later.

## Brand Commitments

- Antrag 3000 mark: a hand-stacked pile of rounded bars ("Aktenstapel"),
  Türkis #14b7a8 / Navy #123a5e. Role colours: Papierkram = Violett
  (#7c5cf5, button #5b3cc4), Dispo = Beere (#a3266f).
- Papierkram 3000, Dispo 3000 and performing soft get their own marks in the
  same family (same stroke vocabulary of rounded, slightly tilted bars, one
  motif per app) – decision 11.12.2026.
- System fonts only (`--schrift-sans`, `--schrift-serif`).

## Evidence on Hand

- Logos/icons: `branding/` (Antrag 3000 mark, wordmark, app icon).
- Real feature lists: README.md, DATENSCHUTZ.md, CODE_SIGNING.md, handbooks
  in `docs/`.
- No testimonials, user numbers, press or prices exist; never invent them.

## Product Principles

1. The data promise is the product: say exactly what stays local and what
   travels, nothing vaguer.
2. Honest status: released vs. in development, signed vs. unsigned.
3. Made for people with little technical knowledge: plain German, no jargon.
4. Three apps, one family: recognisably related, each clearly its own.

## Accessibility & Inclusion

WCAG AA: text contrast ≥ 4.5:1, full keyboard use, visible focus, clean
heading structure, alt texts, respects reduced motion, works on phones.
Apps must never be told apart by colour alone.
