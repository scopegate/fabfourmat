#!/usr/bin/env node
// Validates the release files against the rules in CLAUDE.md.
// No dependencies. Exits 1 if any error is found; warnings do not fail the run.
//
//   node scripts/validate.mjs [--quiet]

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const releasesDir = join(root, 'data', 'releases');

const CONFIDENCE = ['documented', 'reported', 'disputed', 'unknown'];
const PRECISION = ['day', 'month', 'year', 'decade'];
const CATEGORY = ['lennon-mccartney', 'harrison', 'starkey', 'cover', 'other'];
const RELEASE_TYPE = ['album', 'ep', 'single'];
const ACTIVITY = ['basic track', 'overdub', 'vocal', 'mixing', 'remake'];
const ROLE = ['beatle', 'guest', 'session', 'producer'];
const REF_KEYS = ['ref', 'position', 'side', 'duration', 'note'];

// The catalogue opens with the Love Me Do single and closes with Let It Be.
const RELEASE_WINDOW = ['1962-10-01', '1970-12-31'];
// Writing and recording dates. The lower bound is not 1957: McCartney wrote the melody of
// When I'm Sixty-Four at about fourteen, in 1956, and it sat unrecorded for a decade.
const SESSION_WINDOW = ['1954-01-01', '1970-12-31'];

const issues = [];
const err = (file, path, message) => issues.push({ level: 'error', file, path, message });
const warn = (file, path, message) => issues.push({ level: 'warning', file, path, message });

const isPartialDate = (v) => typeof v === 'string' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(v);
const isFullDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const inWindow = (v, [lo, hi]) => v >= lo.slice(0, v.length) && v <= hi.slice(0, v.length);

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    err(basename(path), '', `does not parse: ${e.message}`);
    return null;
  }
}

// ---------------------------------------------------------------- registries

const people = readJson(join(root, 'data', 'people.json')) ?? {};
const instruments = readJson(join(root, 'data', 'instruments.json')) ?? {};
const sources = readJson(join(root, 'data', 'sources.json')) ?? {};
const studios = readJson(join(root, 'data', 'studios.json')) ?? {};

const files = readdirSync(releasesDir)
  .filter((f) => f.endsWith('.json'))
  .sort();

if (files.length === 0) err('data/releases', '', 'no release files found');

// ------------------------------------------------------------------- helpers

function checkPerson(file, path, id) {
  if (typeof id !== 'string') return err(file, path, `person must be a string id, got ${JSON.stringify(id)}`);
  if (!(id in people)) err(file, path, `person "${id}" is not in people.json`);
}

function checkConfidence(file, path, value) {
  if (!CONFIDENCE.includes(value)) {
    err(file, path, `confidence "${value}" is not one of ${CONFIDENCE.join(', ')}`);
  }
}

function checkCite(file, path, cite, { required = true } = {}) {
  if (!Array.isArray(cite)) {
    if (required) err(file, path, 'missing cite array');
    return;
  }
  if (required && cite.length === 0) err(file, path, 'cite array is empty');
  cite.forEach((c, i) => {
    const at = `${path}.cite[${i}]`;
    if (!c || typeof c !== 'object') return err(file, at, 'citation must be an object');
    if (!c.source) return err(file, at, 'citation has no source');
    if (!(c.source in sources)) err(file, at, `source "${c.source}" is not in sources.json`);
    const registered = sources[c.source];
    if (registered?.type === 'website') {
      if (!c.url) warn(file, at, `web source "${c.source}" cited without a specific url`);
      if (!c.accessed) warn(file, at, `web source "${c.source}" cited without an accessed date`);
      else if (!isFullDate(c.accessed)) err(file, at, `accessed "${c.accessed}" is not YYYY-MM-DD`);
    }
    if (registered?.type === 'book' && !c.locator) {
      warn(file, at, `book source "${c.source}" cited without a page locator`);
    }
  });
}

// A dated, sourced value: { value | start/end, precision, confidence, cite }
function checkDateBlock(file, path, block, { full = false, window = SESSION_WINDOW } = {}) {
  if (!block || typeof block !== 'object') return err(file, path, 'missing date block');
  checkConfidence(file, path, block.confidence);
  checkCite(file, path, block.cite, { required: block.confidence !== 'unknown' });

  const fields = 'value' in block ? ['value'] : ['start', 'end'];
  for (const f of fields) {
    const v = block[f];
    if (v === null || v === undefined) {
      if (block.confidence !== 'unknown' && f !== 'end') {
        warn(file, `${path}.${f}`, `is null but confidence is "${block.confidence}" rather than "unknown"`);
      }
      continue;
    }
    const ok = full ? isFullDate(v) : isPartialDate(v);
    if (!ok) {
      err(file, `${path}.${f}`, `"${v}" is not ${full ? 'YYYY-MM-DD' : 'YYYY, YYYY-MM or YYYY-MM-DD'}`);
      continue;
    }
    if (!inWindow(v, window)) {
      err(file, `${path}.${f}`, `"${v}" falls outside ${window[0]}..${window[1]}`);
    }
  }

  if (block.confidence === 'unknown') {
    for (const f of fields) {
      if (block[f] !== null && block[f] !== undefined) {
        err(file, `${path}.${f}`, `confidence is "unknown" so the value must be null, got "${block[f]}"`);
      }
    }
  }

  if (block.precision !== null && block.precision !== undefined && !PRECISION.includes(block.precision)) {
    err(file, `${path}.precision`, `"${block.precision}" is not one of ${PRECISION.join(', ')}`);
  }
  if (block.start && block.end && block.end < block.start) {
    err(file, path, `end "${block.end}" precedes start "${block.start}"`);
  }
}

// ---------------------------------------------------------------- validation

const songHome = new Map(); // song id -> { file, releaseId, date }
const songSessions = new Map(); // song id -> Set of recording dates
const songMasters = new Map(); // song id -> masters[]
const songReleases = new Map(); // song id -> Set of release ids it appears on
const refs = []; // { file, path, id, date }
const releaseIds = new Map();
const releaseDates = new Map(); // release id -> release date

for (const filename of files) {
  const file = `data/releases/${filename}`;
  const release = readJson(join(releasesDir, filename));
  if (!release) continue;

  // -- filename must encode the release date and slug
  const m = filename.match(/^(\d{4}-\d{2}-\d{2})-(.+)\.json$/);
  if (!m) {
    err(file, '', 'filename must be YYYY-MM-DD-<slug>.json');
  } else {
    const [, filedate, slug] = m;
    if (release.id !== slug) err(file, 'id', `"${release.id}" does not match the filename slug "${slug}"`);
    if (release.releaseDate?.value !== filedate) {
      err(file, 'releaseDate.value', `"${release.releaseDate?.value}" does not match the filename date "${filedate}"`);
    }
  }

  if (releaseIds.has(release.id)) {
    err(file, 'id', `duplicate release id "${release.id}", also in ${releaseIds.get(release.id)}`);
  } else {
    releaseIds.set(release.id, file);
  }
  releaseDates.set(release.id, release.releaseDate?.value ?? '9999-99-99');

  if (!RELEASE_TYPE.includes(release.type)) {
    err(file, 'type', `"${release.type}" is not one of ${RELEASE_TYPE.join(', ')}`);
  }
  // Most EPs repackage tracks already issued elsewhere. The flag says which ones actually
  // brought something new, so the rest can be filtered out of "what came out when" views.
  if (release.type === 'ep' && typeof release.containsNewTracks !== 'boolean') {
    err(file, 'containsNewTracks', 'required on an EP: true if it carried any previously unreleased track, false if it repackages');
  }
  if (release.type !== 'ep' && release.containsNewTracks !== undefined) {
    err(file, 'containsNewTracks', 'only applies to EPs');
  }
  if (!release.title) err(file, 'title', 'missing');
  if (!release.market) err(file, 'market', 'missing');

  checkDateBlock(file, 'releaseDate', release.releaseDate, { full: true, window: RELEASE_WINDOW });
  if (release.stereoReleaseDate) {
    checkDateBlock(file, 'stereoReleaseDate', release.stereoReleaseDate, { full: true, window: RELEASE_WINDOW });
  }
  if (release.producer) checkPerson(file, 'producer', release.producer);

  if (release.artwork?.file) {
    if (!existsSync(join(root, release.artwork.file))) {
      err(file, 'artwork.file', `"${release.artwork.file}" does not exist`);
    }
  } else {
    warn(file, 'artwork', 'no artwork file yet');
  }

  const releaseDate = release.releaseDate?.value ?? '9999-99-99';

  // No `tracks` key at all means the track list has not been entered yet - a normal
  // intermediate state, since release metadata usually lands first. An empty array means
  // it was declared and left blank, which is a mistake.
  if (release.tracks === undefined) {
    warn(file, 'tracks', 'not entered yet - release metadata only');
    continue;
  }
  if (!Array.isArray(release.tracks) || release.tracks.length === 0) {
    err(file, 'tracks', 'declared but empty; omit the key entirely for a release still being entered');
    continue;
  }

  const seen = new Map(); // "side:position" -> track label
  release.tracks.forEach((track, i) => {
    const path = `tracks[${i}]`;

    const key = `${track.side ?? '-'}:${track.position}`;
    if (seen.has(key)) err(file, path, `duplicate position ${key}, already used by ${seen.get(key)}`);
    seen.set(key, track.ref ?? track.id ?? path);
    if (!Number.isInteger(track.position)) err(file, `${path}.position`, 'missing or not an integer');

    // -- reference to a song defined on an earlier release
    if (track.ref) {
      const extra = Object.keys(track).filter((k) => !REF_KEYS.includes(k));
      if (extra.length) {
        err(file, path, `ref carries fields that belong on the song: ${extra.join(', ')}`);
      }
      refs.push({ file, path, id: track.ref, date: releaseDate });
      if (!songReleases.has(track.ref)) songReleases.set(track.ref, new Set());
      songReleases.get(track.ref).add(release.id);
      return;
    }

    // -- full song definition
    if (!track.id) return err(file, `${path}.id`, 'missing (a track needs either id or ref)');
    if (!track.title) err(file, `${path}.title`, 'missing');
    if (songHome.has(track.id)) {
      err(file, `${path}.id`, `song "${track.id}" is already defined in ${songHome.get(track.id).file}`);
    } else {
      songHome.set(track.id, { file, releaseId: release.id, date: releaseDate });
    }
    if (!songReleases.has(track.id)) songReleases.set(track.id, new Set());
    songReleases.get(track.id).add(release.id);
    if (track.duration !== null && track.duration !== undefined && !Number.isInteger(track.duration)) {
      err(file, `${path}.duration`, 'must be an integer number of seconds, or null');
    }

    // writing
    const w = track.writing;
    if (!w) {
      err(file, `${path}.writing`, 'missing');
    } else {
      if (!CATEGORY.includes(w.category)) {
        err(file, `${path}.writing.category`, `"${w.category}" is not one of ${CATEGORY.join(', ')}`);
      }
      if (!w.credit) err(file, `${path}.writing.credit`, 'missing');

      if (!Array.isArray(w.shares) || w.shares.length === 0) {
        err(file, `${path}.writing.shares`, 'missing or empty');
      } else {
        let primaries = 0;
        const percents = [];
        w.shares.forEach((s, j) => {
          const sp = `${path}.writing.shares[${j}]`;
          checkPerson(file, `${sp}.person`, s.person);
          checkConfidence(file, sp, s.confidence);
          checkCite(file, sp, s.cite);
          if (s.primary === true) primaries += 1;
          if (s.percent !== null && s.percent !== undefined) {
            if (typeof s.percent !== 'number' || s.percent <= 0 || s.percent > 100) {
              err(file, `${sp}.percent`, `"${s.percent}" must be a number in 1..100, or null`);
            } else {
              percents.push(s.percent);
            }
          }
          if ((s.percent === null || s.percent === undefined) && !s.basis) {
            warn(file, sp, 'has no percent and no basis, so records nothing about the contribution');
          }
        });
        if (primaries > 1) {
          err(file, `${path}.writing.shares`, `${primaries} sharers marked primary, at most one is allowed`);
        }
        if (percents.length) {
          if (percents.length !== w.shares.length) {
            err(file, `${path}.writing.shares`, 'percent is set on some shares but not all; set it on all or none');
          } else {
            const total = percents.reduce((a, b) => a + b, 0);
            if (total !== 100) err(file, `${path}.writing.shares`, `percents sum to ${total}, not 100`);
          }
        }
        // A cover whose sharers are all Beatles, or an original with none, is a miscategorisation.
        const anyBeatle = w.shares.some((s) => people[s.person]?.beatle);
        if (w.category === 'cover' && anyBeatle) {
          err(file, `${path}.writing`, 'category is "cover" but a Beatle is listed as a writer');
        }
        if (w.category !== 'cover' && w.category !== 'other' && !anyBeatle) {
          err(file, `${path}.writing`, `category is "${w.category}" but no Beatle is listed as a writer`);
        }
      }

      if (w.written) checkDateBlock(file, `${path}.writing.written`, w.written);
      else err(file, `${path}.writing.written`, 'missing (use nulls with confidence "unknown" if unestablished)');
    }

    // recording
    if (!Array.isArray(track.recording) || track.recording.length === 0) {
      err(file, `${path}.recording`, 'missing or empty');
    } else {
      const dates = new Set();
      track.recording.forEach((r, j) => {
        const rp = `${path}.recording[${j}]`;
        checkDateBlock(file, rp, { value: r.date, precision: r.precision, confidence: r.confidence, cite: r.cite }, { full: true });
        if (r.date) {
          if (dates.has(r.date)) warn(file, rp, `duplicate session date "${r.date}"`);
          dates.add(r.date);
        }
        if (!ACTIVITY.includes(r.activity)) {
          err(file, `${rp}.activity`, `"${r.activity}" is not one of ${ACTIVITY.join(', ')}`);
        }
        if (!r.studio) {
          warn(file, `${rp}.studio`, 'missing');
        } else if (!(r.studio in studios)) {
          err(file, `${rp}.studio`, `"${r.studio}" is not in studios.json`);
        } else if (r.room) {
          const rooms = studios[r.studio].rooms;
          if (Array.isArray(rooms) && !rooms.includes(r.room)) {
            err(file, `${rp}.room`, `"${r.room}" is not a room of ${r.studio}: ${rooms.join(', ')}`);
          }
        }
        if (r.producer) checkPerson(file, `${rp}.producer`, r.producer);
        if (r.engineer) checkPerson(file, `${rp}.engineer`, r.engineer);
        if (r.secondEngineer) checkPerson(file, `${rp}.secondEngineer`, r.secondEngineer);
      });
      songSessions.set(track.id, dates);

      const written = track.writing?.written?.start;
      const firstSession = [...dates].sort()[0];
      if (written && firstSession && written.slice(0, 7) > firstSession.slice(0, 7)) {
        err(file, path, `written "${written}" is after the first recording session "${firstSession}"`);
      }
    }

    // masters - optional, and only for songs with more than one released recording
    if (track.masters !== undefined) {
      if (!Array.isArray(track.masters) || track.masters.length < 2) {
        err(file, `${path}.masters`, 'must be an array of at least 2; omit it for a single-master song');
      } else {
        const ids = new Set();
        const sessionDates = songSessions.get(track.id) ?? new Set();
        track.masters.forEach((m, j) => {
          const mp = `${path}.masters[${j}]`;
          if (!m.id) err(file, `${mp}.id`, 'missing');
          else if (ids.has(m.id)) err(file, `${mp}.id`, `duplicate master id "${m.id}"`);
          else ids.add(m.id);
          checkCite(file, mp, m.cite);
          if (!Array.isArray(m.sessions) || m.sessions.length === 0) {
            err(file, `${mp}.sessions`, 'missing or empty');
          } else {
            for (const s of m.sessions) {
              if (!sessionDates.has(s)) err(file, `${mp}.sessions`, `"${s}" is not a session of this song`);
            }
          }
          if (!Array.isArray(m.usedOn) || m.usedOn.length === 0) {
            err(file, `${mp}.usedOn`, 'missing or empty - a master nothing was released from is not a master');
          }
        });
        songMasters.set(track.id, track.masters);
      }
    }

    // personnel
    if (!Array.isArray(track.personnel) || track.personnel.length === 0) {
      err(file, `${path}.personnel`, 'missing or empty');
    } else {
      track.personnel.forEach((p, j) => {
        const pp = `${path}.personnel[${j}]`;
        checkPerson(file, `${pp}.person`, p.person);
        checkConfidence(file, pp, p.confidence);
        checkCite(file, pp, p.cite);
        if (!Array.isArray(p.instruments) || p.instruments.length === 0) {
          err(file, `${pp}.instruments`, 'missing or empty');
        } else {
          p.instruments.forEach((inst) => {
            if (!(inst in instruments)) {
              err(file, `${pp}.instruments`, `"${inst}" is not in instruments.json`);
            }
          });
        }
        if (p.role && !ROLE.includes(p.role)) {
          err(file, `${pp}.role`, `"${p.role}" is not one of ${ROLE.join(', ')}`);
        }
        if (p.master) {
          const ids = new Set((track.masters ?? []).map((m) => m.id));
          if (ids.size === 0) {
            err(file, `${pp}.master`, `"${p.master}" set but the song declares no masters`);
          } else if (!ids.has(p.master)) {
            err(file, `${pp}.master`, `"${p.master}" is not one of this song's master ids`);
          }
        }
      });
    }
  });
}

// -- refs resolve, and resolve backwards in time
for (const { file, path, id, date } of refs) {
  const home = songHome.get(id);
  if (!home) {
    err(file, path, `ref "${id}" does not resolve to any defined song`);
  } else if (home.date > date) {
    err(
      file,
      path,
      `ref "${id}" points forward: the song is defined on ${home.releaseId} (${home.date}), ` +
        `which is later than this release (${date}). Move the definition to the earlier release.`
    );
  }
}

// -- a session cannot postdate the release that carries what it produced.
//    With masters declared, each master is checked against its own earliest release: a
//    later master's sessions legitimately postdate an earlier one's release, which is
//    exactly what Let It Be does - the album remix was cut a month after the single came
//    out. Without masters, every session must precede the last release the song appears on.
for (const [songId, dates] of songSessions) {
  const home = songHome.get(songId);
  if (!home) continue;
  const masters = songMasters.get(songId);
  const dateOf = (rel) => releaseDates.get(rel) ?? '9999-99-99';

  if (masters) {
    for (const m of masters) {
      const first = [...(m.usedOn ?? [])].map(dateOf).sort()[0];
      if (!first) continue;
      for (const session of m.sessions ?? []) {
        if (session > first) {
          err(home.file, `${songId}.masters[${m.id}]`, `session "${session}" postdates its release "${first}"`);
        }
      }
    }
  } else {
    const last = [...(songReleases.get(songId) ?? [])].map(dateOf).sort().pop();
    for (const session of dates) {
      if (last && session > last) {
        err(home.file, songId, `session "${session}" postdates every release carrying it (latest "${last}")`);
      }
    }
  }
}

// -- every release of a multi-master song is claimed by exactly one master
for (const [songId, masters] of songMasters) {
  const home = songHome.get(songId);
  const appearsOn = songReleases.get(songId) ?? new Set();
  const claimedBy = new Map(); // release id -> [master ids]

  for (const m of masters) {
    for (const rel of m.usedOn ?? []) {
      if (!releaseIds.has(rel)) {
        err(home.file, `${songId}.masters`, `master "${m.id}" claims unknown release "${rel}"`);
      } else if (!appearsOn.has(rel)) {
        err(home.file, `${songId}.masters`, `master "${m.id}" claims "${rel}", which does not carry this song`);
      }
      if (!claimedBy.has(rel)) claimedBy.set(rel, []);
      claimedBy.get(rel).push(m.id);
    }
  }

  for (const rel of appearsOn) {
    const claims = claimedBy.get(rel) ?? [];
    if (claims.length === 0) {
      err(home.file, `${songId}.masters`, `no master says which take "${rel}" carries`);
    } else if (claims.length > 1) {
      err(home.file, `${songId}.masters`, `"${rel}" is claimed by ${claims.length} masters (${claims.join(', ')})`);
    }
  }
}

// -- registry hygiene
const usedPeople = new Set();
for (const { file } of songHome.values()) void file;
const walk = (node) => {
  if (Array.isArray(node)) return node.forEach(walk);
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'person' || k === 'producer' || k === 'engineer' || k === 'secondEngineer') {
        if (typeof v === 'string') usedPeople.add(v);
      } else walk(v);
    }
  }
};
for (const filename of files) {
  const release = readJson(join(releasesDir, filename));
  if (release) walk(release);
}
for (const id of Object.keys(people)) {
  if (!usedPeople.has(id)) warn('data/people.json', id, 'registered but not referenced by any release');
}

// ------------------------------------------------------------------- reporting

const quiet = process.argv.includes('--quiet');
const errors = issues.filter((i) => i.level === 'error');
const warnings = issues.filter((i) => i.level === 'warning');

const render = (list) =>
  list.forEach(({ level, file, path, message }) => {
    const tag = level === 'error' ? 'ERROR' : 'warn ';
    console.log(`${tag} ${file}${path ? ` ${path}` : ''}: ${message}`);
  });

render(errors);
if (!quiet) render(warnings);

const songCount = songHome.size;
console.log(
  `\n${files.length} releases, ${songCount} songs, ${refs.length} refs - ` +
    `${errors.length} error${errors.length === 1 ? '' : 's'}, ` +
    `${warnings.length} warning${warnings.length === 1 ? '' : 's'}`
);

process.exit(errors.length ? 1 : 0);
