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

The window opens at the **`Love Me Do` single, 1962-10-05**, not 1963. Four of the fourteen
tracks on *Please Please Me* had already been issued on the first two singles, and the
"define each song at its earliest UK release" rule below only holds if those singles are in
the dataset. The 1962 single is flagged in its own `notes` as sitting outside the headline
1963–1970 window.

## Repository layout

```
data/
  index.json            # generated — the ordered list of releases, do not hand-edit
  people.json           # person registry (Beatles, guests, session players)
  instruments.json      # controlled vocabulary for instrument names
  studios.json          # studio registry, with rooms
  sources.json          # registry of books/sites cited repeatedly
  releases/
    1963-03-22-please-please-me.json
    1963-11-22-with-the-beatles.json
    ...
assets/
  artwork/              # front cover per release, named after the sleeve
    albums/             #   1963-03-please-please-me.jpeg
    eps/
    singles/
scripts/                # build/validation helpers
```

### Release filenames

`YYYY-MM-DD-<slug>.json`, using the **UK release date** and a kebab-case slug of the title.
The date prefix makes the directory sort chronologically, which is the order the visualiser
presents by default. Singles use the A-side title with a `-single` suffix
(`1963-08-23-she-loves-you-single.json`) — always, not only when it would collide, so the
release type is readable from the path and there is no case-by-case judgement to make.

The slug must equal the release `id`; the validator enforces both that and the date prefix
against `releaseDate.value`.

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
- Every later appearance is a ref: `{ "ref": "<song-id>", "position": n, "side": "B" }`,
  plus `duration` and a `note` where this release's version differs from the one at the
  song's home. No other fields — anything else belongs on the song.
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
    { "person": "paul-mccartney", "primary": true, "percent": 80,
      "basis": "Verse and chorus.", "confidence": "reported",
      "cite": [{ "source": "miles-many-years", "locator": "p. 93" }] },
    { "person": "john-lennon", "primary": false, "percent": 20,
      "basis": "Middle eight.", "confidence": "reported",
      "cite": [{ "source": "miles-many-years", "locator": "p. 93" }] }
  ],
  "written": {
    "start": "1962-09", "end": "1962-10",
    "precision": "month",             // day | month | year | decade; describes `start`
    "circa": true,
    "confidence": "reported",
    "cite": [{ "source": "miles-many-years", "locator": "p. 93" }]
  },
  "notes": "McCartney recalls writing it at Forthlin Road; Lennon's contribution is limited to one line."
}
```

Rules:

- **`primary` is the field the visualiser counts on**, not `percent`. "How many songs did
  John write on *Sgt. Pepper*" is answered by `shares[].primary`, which sources actually
  support ("principally a Lennon composition", "that's Paul's song"). Exactly one sharer
  may be `primary: true`; set none if the sources say it was genuinely even.
- `percent` is the optional finer layer and is usually `null`. Set it only when a source
  apportions the song numerically or unambiguously (a sole writer is 100). When present
  across a song's shares it must sum to 100. Never derive a percentage from a qualitative
  description — put the description in `basis` and leave `percent` null.
- Do not use 50/50 to mean "unknown". For an outside writing partnership where no source
  breaks the contribution down, 50/50 is the conventional credit and is fine, but say so in
  `notes`. For Lennon and McCartney, where the split is the interesting question, an
  unsourced 50/50 is a fabrication — use nulls and `confidence: "disputed"`.
- List a person in `shares` only where a source evidences their contribution. A remark like
  "it was mainly his" implies someone else had a hand in it but does not establish who or
  what; that belongs in `notes`, not in a share.
- **Composition dates for covers are out of scope.** When the writers are outside the group,
  `written` is nulls with `confidence: "unknown"` and a `notes` line saying it was not
  researched rather than not found — the distinction matters, because "unresearched" views
  should not list these as gaps to chase. The original's release date, where it is useful
  context, goes in `notes`. Who wrote it still goes in `shares`.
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
    "studio": "emi-abbey-road",       // id from studios.json
    "room": "Studio Two",             // must be one of that studio's rooms
    "activity": "basic track",        // basic track | overdub | vocal | mixing | remake
    "takes": "1-9",
    "producer": "george-martin",
    "engineer": "norman-smith",
    "secondEngineer": "richard-langham",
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

### Multiple masters

Some songs exist as more than one released recording — most notoriously *Love Me Do*, where
the single carries the 4 September 1962 take with Starr drumming and the album carries the
11 September remake with session drummer Andy White, Starr demoted to tambourine.

The song is still defined once, and declares its masters:

```jsonc
"masters": [
  {
    "id": "1962-09-04",              // the session that produced it
    "label": "4 September 1962 master",
    "sessions": ["1962-09-04"],      // dates that must exist in `recording`
    "usedOn": ["love-me-do-single"], // release ids
    "notes": "Starr on drums.",
    "cite": [ … ]
  },
  { "id": "1962-09-11", "sessions": ["1962-09-11"], "usedOn": ["please-please-me"], … }
]
```

- **`masters` is optional and almost always absent.** A song without it has one implicit
  master built from all its sessions and used on every release it appears on. Only declare
  it where a song genuinely has more than one released recording.
- `usedOn` is the single source of truth for which release carries which master. When
  `masters` is present, every release the song appears on must be claimed by exactly one —
  the validator enforces both halves, so a new release can't silently inherit the wrong take.
- `personnel` entries that differ between masters carry a matching `"master": "<id>"`. An
  entry with no `master` applies to all of them.
- Every session still goes in `recording`; `masters[].sessions` selects from it.

Do not split the song into two records. The question "who played on *Love Me Do*" has two
answers and the data should say so — but the writing is shared, and duplicating the song
would double-count it in every tally.

**Mixes are not masters.** Mono and stereo mixes of the same take, or a later remix, are a
different axis and out of scope: nearly every song before 1969 would carry two, and the
distinction answers none of the questions this project exists for.

### Release-level fields

Beyond the block above: `producer` (person id), `sleeveNotes` (string),
`catalogueNumbers` (`{ "mono": …, "stereo": … }` — `catalogueNumber` remains the primary
one for display), and `stereoReleaseDate` as a full date object where the stereo pressing
came out separately, as it did for *Please Please Me*.

**`containsNewTracks` is required on every EP** and forbidden elsewhere. Most of the EPs
repackage tracks already issued on an album or single; a handful — *Long Tall Sally*,
*Magical Mystery Tour* — brought new material. Without the flag the EPs trebly count songs
in every tally and clutter the chronology with releases that carry nothing new, so the
visualiser needs a cheap way to set them aside. The validator enforces it.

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

### `data/studios.json`

`recording[].studio` is an id into this registry, never a free-text name. The same room
gets written a dozen different ways otherwise ("Abbey Road", "EMI Studios", "EMI Studio
Two"), and a studios view — where the catalogue was actually made, and how that scatters
after 1967 — falls apart if the strings don't match.

```jsonc
{
  "emi-abbey-road": {
    "name": "EMI Studios",
    "address": "3 Abbey Road, St John's Wood",
    "city": "London",
    "country": "United Kingdom",
    "type": "recording",              // recording | film
    "rooms": ["Studio One", "Studio Two", "Studio Three"],
    "note": "Renamed Abbey Road Studios after the 1969 album."
  }
}
```

- `rooms` is a closed list when known, and `recording[].room` is validated against it. Set
  `rooms: null` where the room breakdown isn't established — the field then goes unchecked
  rather than being wrongly rejected.
- `type: "film"` marks sound stages such as Twickenham. Useful to keep separate: the
  January 1969 Twickenham rehearsals are part of the chronology but produced no released
  master.
- Unlike `people.json`, this registry may be populated ahead of the data. Studios are a
  small, stable, publicly documented set, so seeding them costs nothing and carries no
  fabrication risk; the validator does not warn about unreferenced studios.

Anything asserting that a *particular session* happened at a particular studio is a claim
and lives in the release file with its citation. The registry only says what the studio is.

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

## Design

[`docs/design-brief.html`](docs/design-brief.html) is the reference brief for the timeline
view — the primary visualisation. Open it in a browser: it carries a working wireframe
built from the real entered data, not a picture of one. Settled there and binding on
implementation:

- **The track mark.** A line per track: filled **square** at the writing date, small round
  dots at every recording session, open ring on the release date. Three kinds of date, three
  marks, distinguishable without colour — three *shapes* rather than three sizes of circle,
  so writing is told from a session at a glance. Where a song appears on several releases
  the ring sits on the first.
- **A song with more than one writer stripes at 45°** in each of their colours, with its
  dots banded on the same diagonal. Two writers gives the red/blue diagonal split; three
  gives three bands. Not a gradient: a blend goes muddy at a 2.5px stroke. Not grey: grey
  already means "cover".
- **Which writers get striped** is normally the evidenced authorship — the primary where
  sources name one, otherwise every Beatle with a share. The exception is
  `category: "other"`, where the *printed credit* drives the stripe, because there the
  credit is the notable fact: *What Goes On* is the only Lennon–McCartney–Starkey song in
  the catalogue and a solid red mark would hide that. Tallies always count `primary`, so
  the chart can show the credit while the counts follow the evidence.
- **Writing dates plot at the earliest possible day.** "Early 1962" is 1 January 1962. The
  mark means "no earlier than here", which is the only claim the data supports.
- **No writing date → no terminal square.** A dotted line fades in from the left and the
  sessions stay small dots. The square means "end of a span that began somewhere known"; a
  song without a writing date has not earned one. This is most covers.
- **The axis floors at 1 January 1962.** A handful of songs were written years before the
  group existed — *When I'm Sixty-Four* in 1956, *I'll Follow the Sun* around 1958, *What
  Goes On* in 1959, *Hold Me Tight* in 1961 — and letting them set the scale squeezes the
  decade everything else happened in into the right-hand half. Those four are **pinned to
  the floor and marked with a right-pointing chevron** instead of a composition square: the
  mark says "starts here or earlier, and runs this way".
- **Writer is colour**: John red, Paul blue, George green, Ringo yellow, covers grey. This
  is a deliberate choice made against the measured advice — see the brief's colour section
  for the numbers. Colour therefore never carries identity alone: the legend is always
  present and hover and panel both name the writer.
- **A row is a master, not a song.** *Love Me Do*'s two takes are two rows sharing one
  writing date. Selecting a release lights the master that release actually carries. A
  song's masters pack into adjacent lanes and share **one** composition square, forked down
  into each lane — the song was written once however many times it was recorded. Selecting
  a release moves that square to the master being shown.
- **Solid to the first release, dotted onward to a reissue.** The solid line runs from the
  first session to the ring on the release that first carried this master. Where the *same
  master* comes out again later — a single's A-side turning up on an album, or the reverse —
  a **dotted tail** runs on to a second ring at that date. Dotted because nothing happened
  to the recording in between: it is the same tape, issued twice, and drawing it solid would
  claim work that never took place. Every release carrying the master gets a ring.
- **The dotted lead-in is the only other dotted mark**, and means "we don't know when this
  was written". The two never appear on the same side of a mark, so there is no ambiguity:
  dots to the left of the first session are unknown writing, dots to the right of the first
  ring are a reissue.
- **The hit area is the mark, not the row, and not the lead-in.** It runs from the
  composition square (or first session) to the last ring. The dotted stub is a statement
  about what we don't know, not something to aim at.
- **Reaching outside a selection drops it.** Clicking a track not on the selected release
  clears the release and opens that track; clicking empty background clears it too.
- **The hit area is the track's own horizontal extent**, lead-in included, not the width of
  its row — rows are shared, so a full-width target picks up the neighbour.
- **Lanes pack greedily**; vertical position means nothing and carries no labels. Within a
  release, tracks are ordered by running order.
- **Packing ignores the dotted lead-in**, and clears 16px between marks sharing a lane. The
  lead-in is a gesture, not a measurement — its length carries nothing — so it is drawn into
  whatever room the lane happens to leave rather than reserving space. Reserving it in full
  cost 29 of 72 lanes at zoom 1, for pixels that mean nothing; the plot now floors at 43,
  which is the real maximum overlap of the catalogue.
- **Artwork rail is detached from the axis** — 120px sleeves captioned with the release
  name, in one row that **scrolls sideways**. Thirty-six sleeves wrapped into four rows of
  artwork that pushed the plot up the page and read as the main event; on one line the rail
  stays a strip you skim. Selecting one dims the rest and drops its tracks to the bottom.
- **Selecting a release scrolls the plot to it.** Dropping its tracks to the bottom band is
  no use if they sit off the side of a zoomed plot. Centres the release's own span — earliest
  session through to its ring — rather than the full extent of its marks, because composition
  dates reach back years (*When I'm Sixty-Four* is pinned to the 1962 floor on a 1967 album)
  and would drag the midpoint off the cluster you clicked for. Where that span is wider than
  the viewport — the *Let It Be* single runs from a May 1967 session to a March 1970 release —
  centring buries both ends, so the release end is anchored instead and the history reads
  backwards from the ring.
- **The legend is also the writer filter.** The swatch already means "these marks", so
  clicking it selects them: the rest dim and that writer's tracks gather **at the top**,
  earliest mark first, so the run reads as a career from the first row down. Top rather than
  bottom because the release band already owns the bottom. A release and a writer are two
  answers to the same question, so they are mutually exclusive — picking one clears the
  other — and the plot grows to hold the bunch where it is taller than the packed lanes
  (John and Paul carry 91 masters each against 43 lanes).
- **The clear space either side of the axis is fixed pixels, not padded time.** Padding the
  domain made the gap before the 1962 tick scale with zoom, so at zoom 6 there was most of a
  screen of empty chart before the first mark.
- **A song on two releases is one line.** Selecting either release lights it, using that
  release's running-order position.

## The web app

`web/` — **Vite + React 19 + TypeScript**, with **Motion** for animation and **React
Router** for deep links.

Why this and not Next.js: there is no server, no auth and no per-request data here. It is a
static dataset and a static site, so a framework built around server rendering and route
handlers is weight with nothing to carry. Vite builds in under a second and deploys as
plain files anywhere.

- **Motion** (`motion/react`, the package formerly published as framer-motion) does the
  work the brief actually calls for: layout animation, `AnimatePresence` for enter/exit,
  shared-element handoff via `layoutId`, and `useScroll` for scroll-linked values. Springs
  by default, and it respects `prefers-reduced-motion`.
- **No scroll-hijacking library** (Lenis, Locomotive) — a deliberate omission, not an
  oversight. They win a smoother wheel on desktop and cost you native momentum,
  rubber-banding, the iOS address-bar collapse, and find-in-page. `src/hooks/scroll.ts`
  reads the browser's own scroll instead. If a specific effect later needs virtualised
  scroll, add it for that view only.

```
web/
  public/catalogue.json     # generated, gitignored
  src/
    types.ts                # hand-maintained mirror of the JSON schema
    catalogue.tsx           # one fetch, context, registry lookups
    hooks/scroll.ts         # page progress, element progress, scroll direction
    timeline/
      layout.ts             # rows, scales, lane packing - pure, no React
      TrackMark.tsx         # one drawn master
      Timeline.tsx          # the view: plot, rail, panel, gaps toggle, zoom
      timeline.css
    routes/Chronology.tsx   # the release-by-release list
    routes/ReleaseView.tsx  # tracks, expandable to writing/sessions/personnel/citations
```

Routes: `/` is the timeline, `/releases` the list, `/release/:id` the detail. The list and
detail pages are the **table-view twin** the timeline leans on — every value in the chart is
also readable as text with its citation, so the chart is a way in rather than the only way.

`layout.ts` holds the geometry as pure functions precisely so the packing can be reasoned
about without rendering. If a mark lands in the wrong place, that is where to look.

Two SVG gotchas already paid for, so don't undo them: `:focus` and `:focus-visible` do not
reliably match on SVG shapes here, so `TrackMark` tracks focus itself and styles
`[data-focused]`; and the scroll container needs an explicit `max-width: 100%` or the wide
plot pushes the whole page sideways instead of scrolling inside its box.

```bash
npm --prefix web run dev
```

`predev` and `prebuild` regenerate the catalogue, so the app can never render stale data.

Notes for whoever picks this up:

- Registry ids are never rendered raw. `usePeople()`, `useInstruments()` and `useStudios()`
  resolve them to names; add a lookup rather than reaching into `registries` in a component.
- `rollups.primaryWriters` includes outside writers of covers. `useBeatleTally()` filters
  them out for display — counting Arthur Alexander alongside "6 covers" double-counts the
  same song.
- The confidence value is rendered, not hidden. A `disputed` or `unknown` field should look
  different from a documented one; that is half the point of the dataset.

## `data/index.json`

Generated and gitignored — never hand-edited. It aggregates every release file into one
payload the visualiser fetches in a single request:

- `releases` in chronological order, each with precomputed `rollups` (primary-writer
  counts, cover count, players, guests, recording and writing spans).
- `songs`, a canonical map keyed by song id. Release tracks carry a `songId` plus the
  release-specific bits (`position`, `side`, `duration`, `note`) and look the song up
  here. Refs are resolved in the sense that matters — nothing chases a reference across
  files — without embedding the same song three times for a track that recurs.
- `registries`, so the app needs one request rather than five.

The same command writes `web/public/catalogue.json`. Regenerate after any data change:

```bash
node scripts/build-index.mjs
```

## Working on this repo

- **One release per commit** when entering data, so a bad source can be reverted cleanly.
- **Validate before committing:**

  ```bash
  node scripts/validate.mjs
  ```

  It checks unique release and song ids, that every `ref` resolves *and points backwards in
  time* (a ref to a song defined on a later release means the definition is in the wrong
  file), controlled vocabularies, that people, instruments and studios exist in their
  registries and that a `room` belongs to the studio claimed for it,
  that every `cite.source` exists in `sources.json`, that `percent` values are all-or-none
  and sum to 100, that at most one sharer is `primary`, that `confidence: "unknown"` really
  does carry a null, that no session postdates its release or predates the song's writing,
  and that covers are not credited to Beatles. Errors exit 1; warnings (missing artwork,
  an uncited book page, an unreferenced person) do not. `--quiet` suppresses warnings.
- **Keep the registries tight.** A person is added to `people.json` when a release actually
  references them, not in advance — the validator warns about entries nothing points at.
- **Artwork** lives in `assets/artwork/{albums,eps,singles}/`, named `YYYY-MM-<slug>` after
  the sleeve rather than the release id. Point at it with `artwork.file` as a repo-relative
  path and record provenance in the same block. `build-index.mjs` copies whatever is
  referenced into `web/public/artwork/<release-id>.<ext>` and adds a servable `src`, because
  the site cannot serve `assets/` — so the app reads `artwork.src`, never `artwork.file`.
  These are copyrighted covers used editorially: keep them low-res, keep the credit, and
  don't ship them as a redistributable asset pack.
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
