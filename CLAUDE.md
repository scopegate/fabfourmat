# fabfourmat

A data visualiser for the Beatles' recorded output, 1963–1970. Every song the group
released in that window, with — where it can be sourced — who wrote it (and in what
proportion), when it was written, when it was recorded, when it was released, and who
played what on it. Every fact is citable.

The primary visualisation layer is **the release**: albums and EPs (and singles) are the
top-level unit a user browses, and songs hang off them.

It exists to answer questions at a glance, e.g.:

- How many songs did John write on *Sgt. Pepper*?
- When was the last Beatles cover recorded, and when was it released?
- Which songs feature a non-Beatle instrumentalist?
- How long did a song typically sit between writing and release, and how did that change
  across the decade?

## Ground rules

**Never invent data.** This is a reference dataset; a plausible-looking wrong date is worse
than a missing one. If a fact cannot be sourced, the field is `null` and its
`confidence` is `"unknown"`. Do not fill gaps from memory, do not round a vague
recollection into a precise date, and do not write a citation you have not actually read
or fetched. Fabricated citations are the single worst failure mode for this project.

**Every fact-bearing field carries a citation.** See [Citations](#citations). A field with
no `cite` entry is treated as unverified and should be surfaced as such in the UI.

**Disagreement is data.** Sources contradict each other constantly here, especially on
authorship splits and writing dates. Record the disagreement (`confidence: "disputed"`,
multiple citations, a `notes` string) rather than silently picking a winner.

**Scope is the UK core catalogue.** The canonical spine is the UK Parlophone releases
1963–1970 plus the UK singles and EPs. US releases (Capitol's re-cut albums, *Magical
Mystery Tour* as an LP, etc.) diverge heavily and are out of scope for v1; `market` is
recorded on every release so they can be layered in later without a migration.
`Let It Be` (1970-05-08) closes the window. *Anthology*-era material and 1994+ releases are
out of scope.

## Repository layout

```
data/
  index.json            # generated — the ordered list of releases, do not hand-edit
  people.json           # person registry (Beatles, guests, session players)
  instruments.json      # controlled vocabulary for instrument names
  sources.json          # registry of books/sites cited repeatedly
  releases/
    1963-03-22-please-please-me.json
    1963-11-22-with-the-beatles.json
    ...
assets/
  artwork/              # front cover per release, <release-id>.jpg
    thumbs/             # generated derivatives
scripts/                # build/validation helpers
```

### Release filenames

`YYYY-MM-DD-<slug>.json`, using the **UK release date** and a kebab-case slug of the title.
The date prefix makes the directory sort chronologically, which is the order the visualiser
presents by default. Singles use the A-side title as the slug
(`1963-08-23-she-loves-you.json`).

## Data model

### `data/releases/<file>.json`

```jsonc
{
  "id": "please-please-me",          // stable, kebab-case, matches slug in filename
  "title": "Please Please Me",
  "type": "album",                   // album | ep | single
  "market": "UK",
  "releaseDate": {
    "value": "1963-03-22",
    "precision": "day",
    "confidence": "documented",
    "cite": [{ "source": "lewisohn-chronicle", "locator": "p. 96" }]
  },
  "label": "Parlophone",
  "catalogueNumber": "PMC 1202",
  "artwork": {
    "file": "assets/artwork/please-please-me.jpg",
    "credit": "Angus McBean",
    "sourceUrl": "https://…",
    "rights": "cover art, low-res, editorial use"
  },
  "notes": null,
  "tracks": [ /* see below */ ]
}
```

### Tracks

A track is either a **song definition** or a **reference** to a song defined elsewhere.
Songs recur across releases (a single's A-side later appearing on an LP or a compilation),
and duplicating them would guarantee drift. So:

- A song is defined **once**, in the file for its **earliest UK release**.
- Every later appearance is `{ "ref": "<song-id>", "position": n }` — nothing else.
- `data/index.json` resolves refs so the visualiser never has to.

```jsonc
{
  "id": "i-saw-her-standing-there",   // globally unique across the dataset
  "position": 1,
  "side": "A",
  "title": "I Saw Her Standing There",
  "duration": 175,                    // seconds, null if unknown
  "writing": { /* see below */ },
  "recording": [ /* see below */ ],
  "personnel": [ /* see below */ ],
  "notes": null
}
```

### `writing`

```jsonc
{
  "category": "lennon-mccartney",     // lennon-mccartney | harrison | starkey | cover | other
  "credit": "Lennon-McCartney",       // the credit as printed on the release
  "shares": [
    { "person": "paul-mccartney", "percent": 80, "confidence": "reported",
      "cite": [{ "source": "miles-many-years", "locator": "p. 93" }] },
    { "person": "john-lennon", "percent": 20, "confidence": "reported",
      "cite": [{ "source": "miles-many-years", "locator": "p. 93" }] }
  ],
  "written": {
    "start": "1962-09", "end": "1962-10",
    "precision": "month",             // day | month | year | decade
    "circa": true,
    "confidence": "reported",
    "cite": [{ "source": "miles-many-years", "locator": "p. 93" }]
  },
  "notes": "McCartney recalls writing it at Forthlin Road; Lennon's contribution is limited to one line."
}
```

Rules:

- `percent` values in `shares` must sum to 100. When the split is genuinely unknown but
  joint, use 50/50 with `confidence: "disputed"` and say so in `notes` — do not present a
  guess as documented.
- `category: "cover"` covers **everything written by non-Beatles**, per the brief. The
  actual writers still go in `shares` (with `person` entries in `people.json` marked
  `beatle: false`), so "who wrote *Twist and Shout*" is still answerable.
- A Beatle co-writing with an outsider is `category: "other"`.
- `credit` is what the sleeve says; `shares` is what the evidence says. They differ often
  (the Lennon–McCartney credit is a contract, not a description) and that gap is one of the
  more interesting things this dataset can show. Keep them separate.

### `recording`

An array — songs were frequently recorded across multiple sessions, and the spread matters.

```jsonc
[
  {
    "date": "1963-02-11",
    "precision": "day",
    "studio": "EMI Studios, Abbey Road",
    "room": "Studio Two",
    "activity": "basic track",        // basic track | overdub | vocal | mixing | remake
    "takes": "1-9",
    "producer": "george-martin",
    "engineer": "norman-smith",
    "confidence": "documented",
    "cite": [{ "source": "lewisohn-sessions", "locator": "p. 24" }]
  }
]
```

The visualiser derives "date of recording" as the **first** entry's date, and exposes the
full span on drill-down.

### `personnel`

```jsonc
[
  { "person": "john-lennon", "instruments": ["lead-vocal", "rhythm-guitar"],
    "confidence": "documented",
    "cite": [{ "source": "macdonald-revolution", "locator": "p. 62" }] },
  { "person": "billy-preston", "instruments": ["electric-piano"], "role": "guest",
    "confidence": "documented", "cite": [{ "source": "…", "locator": "…" }] }
]
```

- `role`: `beatle` (default, omit) | `guest` | `session` | `producer`.
- Instrument strings must exist in `data/instruments.json`. Add new ones there rather than
  inventing free text, so the "who played what" view can group reliably.
- Uncredited session players (the *Eleanor Rigby* string octet, the *A Day in the Life*
  orchestra) get a single entry with `person` pointing at a group record in `people.json`
  and a `notes` string naming individuals where known.

### `data/people.json`

```jsonc
{
  "john-lennon": { "name": "John Lennon", "beatle": true, "pronouns": "he/him" },
  "billy-preston": { "name": "Billy Preston", "beatle": false },
  "eleanor-rigby-strings": { "name": "String octet (uncredited)", "type": "ensemble" }
}
```

Pronouns are recorded because the UI writes prose about these people; use they/them for
anyone whose pronouns aren't in the registry.

## Citations

Two tiers, to avoid retyping a book's details 200 times:

1. **`data/sources.json`** — the registry. Anything cited more than once lives here.

   ```jsonc
   {
     "lewisohn-sessions": {
       "type": "book",
       "author": "Mark Lewisohn",
       "title": "The Complete Beatles Recording Sessions",
       "year": 1988,
       "isbn": "978-0-600-55798-2"
     },
     "beatles-bible": {
       "type": "website",
       "title": "The Beatles Bible",
       "url": "https://www.beatlesbible.com/"
     }
   }
   ```

2. **`cite` arrays on individual fields** — `{ "source": "<id>", "locator": "p. 24" }`.
   `locator` is a page, session date, or URL path. For web sources add
   `"url"` and `"accessed": "YYYY-MM-DD"`, since pages change.

A one-off source can be inlined as a full object instead of a `source` id, but prefer
registering it.

`confidence` vocabulary, used on any field that has a `cite`:

| value | meaning |
| --- | --- |
| `documented` | Primary/archival source: session tapes, EMI paperwork, Lewisohn. |
| `reported` | Recollection or secondary source; plausible, single-sourced. |
| `disputed` | Sources conflict; `notes` should say how. |
| `unknown` | Not established. Value is `null`. |

## `data/index.json`

Generated, never hand-edited. It aggregates every release file into one payload the
visualiser can fetch in a single request: releases in chronological order, `ref` tracks
resolved to their full song objects, and precomputed rollups (per-release writer counts,
cover counts, personnel sets). Regenerate after any data change:

```bash
node scripts/build-index.mjs
```

## Working on this repo

- **One release per commit** when entering data, so a bad source can be reverted cleanly.
- **Validate before committing.** `scripts/validate.mjs` should check: unique song ids,
  every `ref` resolves, `shares` sum to 100, instruments and people exist in their
  registries, every `cite.source` exists in `sources.json`, dates are ISO and within
  1957–1970 for writing/recording and 1963–1970 for release.
- **Artwork**: one front cover per release at `assets/artwork/<release-id>.jpg`, longest
  edge ~1400px. Record provenance in the release's `artwork` block. These are copyrighted
  covers used editorially — keep them low-res, keep the credit, and don't ship them as a
  redistributable asset pack.
- **Prefer Lewisohn for anything session-related.** For authorship splits, expect to cite
  two sources that disagree (typically Lennon's 1980 *Playboy* interview vs. McCartney via
  Miles) and record both.

## Status / open questions

Nothing is built yet — this file defines the shape before data entry starts. Decisions
still to make, flagged rather than silently assumed:

1. **Front end.** Not chosen. The data format above is deliberately framework-agnostic;
   a static site reading `index.json` is the obvious default.
2. **Singles as first-class releases.** Currently yes (`type: "single"`), which means the
   default chronological view interleaves singles with albums. If that reads as noise,
   the alternative is a filter rather than a schema change.
3. **`Yellow Submarine` (1969)** — half George Martin orchestral score. Likely include the
   four new Beatles songs and mark the score tracks as out of scope.
4. **Live/BBC and Decca-era recordings** — out of scope for v1 (nothing released
   1963–1970), but the `recording` array would hold them fine if that changes.
