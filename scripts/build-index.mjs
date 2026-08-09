#!/usr/bin/env node
// Aggregates data/releases/*.json into one payload for the visualiser.
// Generated output - never hand-edit the targets.
//
//   node scripts/build-index.mjs

import { readFileSync, readdirSync, writeFileSync, mkdirSync, copyFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const releasesDir = join(root, 'data', 'releases');
const artworkOut = join(root, 'web', 'public', 'artwork');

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
  for (const track of release.tracks ?? []) {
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
  // A release whose tracks have not been entered yet is a stub, not an error: metadata
  // often lands before the track list. validate.mjs is where that gets reported.
  const tracks = (release.tracks ?? []).map((track) => {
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

// -- masters. A song without a declared `masters` array has exactly one, built from all its
//    sessions and used everywhere it appears. Downstream, every song has masters, so the
//    visualiser never special-cases the common song against the Love Me Do case.
for (const song of Object.values(songs)) {
  const declared = song.masters;
  const all = song.recording.map((r) => r.date).filter(Boolean);

  song.masters = (declared ?? [{ id: 'master', sessions: all, usedOn: song.appearsOn }]).map((m) => ({
    id: m.id,
    label: m.label ?? null,
    sessions: [...m.sessions].sort(),
    usedOn: [...m.usedOn],
    notes: m.notes ?? null,
    cite: m.cite ?? [],
    implicit: !declared,
    // Untagged personnel apply to every master; tagged ones only to theirs.
    personnel: song.personnel.filter((p) => !p.master || p.master === m.id),
  }));

  song.masterFor = Object.fromEntries(
    song.masters.flatMap((m) => m.usedOn.map((rel) => [rel, m.id]))
  );
}

// Point each track at the master that release actually carries.
for (const release of releases) {
  for (const track of release.tracks) {
    track.masterId = songs[track.songId].masterFor[release.id] ?? null;
  }
}

// -- artwork. The canonical files live in assets/ and are organised by release type, which
//    a static site cannot serve. Copy what is referenced into the app's public dir under a
//    flat, release-id name and hand the app a servable path; assets/ stays the source of
//    truth and nothing has to guess at file extensions.
rmSync(artworkOut, { recursive: true, force: true });
mkdirSync(artworkOut, { recursive: true });
let copied = 0;
for (const release of releases) {
  const file = release.artwork?.file;
  if (!file) continue;
  const from = join(root, file);
  if (!existsSync(from)) {
    console.warn(`  artwork missing for ${release.id}: ${file}`);
    release.artwork = { ...release.artwork, src: null };
    continue;
  }
  const ext = basename(file).split('.').pop();
  const name = `${release.id}.${ext}`;
  copyFileSync(from, join(artworkOut, name));
  release.artwork = { ...release.artwork, src: `artwork/${name}` };
  copied += 1;
}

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
  `${releases.length} releases, ${Object.keys(songs).length} songs, ${copied} sleeves, ` +
    `${(json.length / 1024).toFixed(0)}KB -> ${OUTPUTS.map((o) => o.replace(root + '/', '')).join(', ')}`
);
