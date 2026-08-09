#!/usr/bin/env node
// Aggregates data/releases/*.json into one payload for the visualiser.
// Generated output - never hand-edit the targets.
//
//   node scripts/build-index.mjs

import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const releasesDir = join(root, 'data', 'releases');

const OUTPUTS = [join(root, 'data', 'index.json'), join(root, 'web', 'public', 'catalogue.json')];

const read = (...p) => JSON.parse(readFileSync(join(root, ...p), 'utf8'));

const registries = {
  people: read('data', 'people.json'),
  instruments: read('data', 'instruments.json'),
  studios: read('data', 'studios.json'),
  sources: read('data', 'sources.json'),
};

const files = readdirSync(releasesDir).filter((f) => f.endsWith('.json')).sort();
const raw = files.map((f) => JSON.parse(readFileSync(join(releasesDir, f), 'utf8')));

raw.sort((a, b) => (a.releaseDate?.value ?? '').localeCompare(b.releaseDate?.value ?? ''));

// -- canonical song map, keyed by id. Refs resolve through this, so the app never
//    chases a reference across files; it does one lookup.
const songs = {};
for (const release of raw) {
  for (const track of release.tracks) {
    if (track.ref) continue;
    const { position, side, ...song } = track;
    songs[song.id] = { ...song, homeReleaseId: release.id, appearsOn: [] };
  }
}

const isBeatle = (id) => registries.people[id]?.beatle === true;

function rollUp(tracks) {
  const byCategory = {};
  const primaryWriters = {};
  const players = new Set();
  const guests = new Set();
  const sessionDates = [];
  const writingDates = [];

  for (const { song } of tracks) {
    byCategory[song.writing.category] = (byCategory[song.writing.category] ?? 0) + 1;

    const primary = song.writing.shares.find((s) => s.primary);
    if (primary) primaryWriters[primary.person] = (primaryWriters[primary.person] ?? 0) + 1;

    for (const p of song.personnel) {
      players.add(p.person);
      if (!isBeatle(p.person)) guests.add(p.person);
    }
    for (const r of song.recording) if (r.date) sessionDates.push(r.date);
    if (song.writing.written?.start) writingDates.push(song.writing.written.start);
  }

  const span = (list) => {
    const sorted = [...list].sort();
    return sorted.length ? { first: sorted[0], last: sorted[sorted.length - 1] } : null;
  };

  return {
    trackCount: tracks.length,
    byCategory,
    coverCount: byCategory.cover ?? 0,
    primaryWriters,
    players: [...players].sort(),
    guests: [...guests].sort(),
    recordingSpan: span(sessionDates),
    writingSpan: span(writingDates),
  };
}

const releases = raw.map((release) => {
  const tracks = release.tracks.map((track) => {
    const id = track.ref ?? track.id;
    const song = songs[id];
    if (!song) throw new Error(`${release.id}: ref "${id}" does not resolve - run validate.mjs`);
    song.appearsOn.push(release.id);
    return {
      songId: id,
      position: track.position,
      side: track.side ?? null,
      // Release-specific overrides. A ref may carry its own duration and note where this
      // release's version differs from the one at the song's home.
      duration: track.duration ?? song.duration ?? null,
      note: track.note ?? null,
      isRef: Boolean(track.ref),
      song,
    };
  });

  const { tracks: _drop, ...meta } = release;
  return { ...meta, tracks: tracks.map(({ song: _s, ...t }) => t), rollups: rollUp(tracks) };
});

const totals = {
  releases: releases.length,
  songs: Object.keys(songs).length,
  covers: Object.values(songs).filter((s) => s.writing.category === 'cover').length,
  primaryWriters: Object.values(songs).reduce((acc, s) => {
    const p = s.writing.shares.find((x) => x.primary);
    if (p) acc[p.person] = (acc[p.person] ?? 0) + 1;
    return acc;
  }, {}),
  window: {
    first: releases[0]?.releaseDate?.value ?? null,
    last: releases[releases.length - 1]?.releaseDate?.value ?? null,
  },
};

const payload = {
  generatedAt: new Date().toISOString(),
  totals,
  registries,
  releases,
  songs,
};

const json = JSON.stringify(payload, null, 2);
for (const out of OUTPUTS) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, json + '\n');
}

console.log(
  `${releases.length} releases, ${Object.keys(songs).length} songs, ` +
    `${(json.length / 1024).toFixed(0)}KB -> ${OUTPUTS.map((o) => o.replace(root + '/', '')).join(', ')}`
);
