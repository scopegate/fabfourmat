// Geometry for the timeline view. Pure functions, no React, no DOM - so the packing and
// the scales can be reasoned about (and tested) without rendering anything.

import type { Catalogue, Song } from '../types';

export type Writer = 'john' | 'paul' | 'george' | 'ringo' | 'cover';

const BEATLE_WRITER: Record<string, Writer> = {
  'john-lennon': 'john',
  'paul-mccartney': 'paul',
  'george-harrison': 'george',
  'ringo-starr': 'ringo',
};

export interface Appearance {
  releaseId: string;
  date: string;
  position: string;
}

/** One drawn line: a master of a song, not a song. */
export interface Row {
  key: string;
  songId: string;
  masterId: string;
  title: string;
  masterLabel: string | null;
  /** True when the song has more than one master, so the composition dot is shared. */
  multiMaster: boolean;
  /** One entry is a solid colour; more than one stripes at 45 degrees. */
  writers: Writer[];
  writingStart: string | null;
  sessions: string[];
  /** Every release carrying this master, earliest first. */
  appearances: Appearance[];
  /**
   * A writing date nobody has established. Covers are excluded: their composition dates are
   * out of scope, so they are decisions rather than gaps.
   */
  isGap: boolean;
}

/** Earliest day a partial date can mean: "1962" -> 1 Jan 1962, "1962-03" -> 1 Mar 1962. */
export function earliest(value: string | null | undefined): number | null {
  if (!value) return null;
  const [y, m, d] = value.split('-').map(Number);
  return Date.UTC(y, (m ?? 1) - 1, d ?? 1);
}

const WRITER_ORDER: Writer[] = ['john', 'paul', 'george', 'ringo'];
/** Surnames as they appear in a printed credit line. */
const CREDIT_SURNAME: Record<string, Writer> = {
  lennon: 'john',
  mccartney: 'paul',
  harrison: 'george',
  starkey: 'ringo',
  starr: 'ringo',
};

/**
 * The writers a mark is striped with, in canonical order. One entry means a solid colour.
 *
 * Normally this is the evidenced authorship: the primary writer where sources name one,
 * otherwise every Beatle with a share. The exception is `category: "other"`, where the
 * printed credit is itself the notable fact - What Goes On is the only Lennon-McCartney-
 * Starkey song in the catalogue, and a solid red mark would hide that. There the credit
 * line drives the stripe. Tallies still count `primary`, so the chart shows the credit
 * while the counts follow the evidence.
 */
export function writersOf(song: Song, people: Catalogue['registries']['people']): Writer[] {
  if (song.writing.category === 'cover') return ['cover'];

  if (song.writing.category === 'other') {
    const credit = song.writing.credit.toLowerCase();
    const named = WRITER_ORDER.filter((w) =>
      Object.entries(CREDIT_SURNAME).some(([surname, writer]) => writer === w && credit.includes(surname))
    );
    if (named.length > 1) return named;
  }

  const primary = song.writing.shares.find((s) => s.primary);
  if (primary) {
    if (!people[primary.person]?.beatle) return ['cover'];
    return [BEATLE_WRITER[primary.person] ?? 'cover'];
  }

  const shared = WRITER_ORDER.filter((w) =>
    song.writing.shares.some((s) => people[s.person]?.beatle && BEATLE_WRITER[s.person] === w)
  );
  return shared.length ? shared : ['cover'];
}

export function buildRows(catalogue: Catalogue): Row[] {
  const { releases, songs, registries } = catalogue;

  const releaseDate = new Map(releases.map((r) => [r.id, r.releaseDate.value ?? '']));
  const positions = new Map<string, string>();
  for (const release of releases) {
    for (const track of release.tracks) {
      positions.set(`${track.songId}::${release.id}`, `${track.side ?? ''}${track.position}`);
    }
  }

  const rows: Row[] = [];
  for (const song of Object.values(songs)) {
    const writers = writersOf(song, registries.people);
    for (const master of song.masters) {
      const appearances = master.usedOn
        .map((releaseId) => ({
          releaseId,
          date: releaseDate.get(releaseId) ?? '',
          position: positions.get(`${song.id}::${releaseId}`) ?? '',
        }))
        .sort((a, b) => a.date.localeCompare(b.date));

      rows.push({
        key: `${song.id}::${master.id}`,
        songId: song.id,
        masterId: master.id,
        title: song.title,
        masterLabel: song.masters.length > 1 ? master.label ?? master.id : null,
        multiMaster: song.masters.length > 1,
        writers,
        writingStart: song.writing.written.start,
        sessions: [...master.sessions].sort(),
        appearances,
        isGap: !song.writing.written.start && !writers.includes('cover'),
      });
    }
  }
  return rows;
}

/**
 * Where the axis starts. A handful of songs were written years before the group existed -
 * When I'm Sixty-Four in 1956, I'll Follow the Sun around 1958, What Goes On in 1959 - and
 * letting them set the scale squeezes the decade everything else happened in into the right
 * half of the chart. The axis floors here and those three are pinned to it instead.
 */
export const DOMAIN_FLOOR = Date.UTC(1962, 0, 1);

/** The time window the rows actually occupy, padded so nothing sits on the edge. */
export function domainOf(rows: Row[]): [number, number] {
  const points: number[] = [];
  for (const row of rows) {
    const w = earliest(row.writingStart);
    if (w !== null) points.push(w);
    for (const s of row.sessions) points.push(earliest(s)!);
    for (const a of row.appearances) points.push(earliest(a.date)!);
  }
  if (points.length === 0) return [DOMAIN_FLOOR, Date.UTC(1970, 11, 31)];
  const lo = Math.max(Math.min(...points), DOMAIN_FLOOR);
  const hi = Math.max(...points);
  const pad = Math.max((hi - lo) * 0.04, 30 * 86400000);
  return [lo - pad, hi + pad];
}

export interface RowGeometry {
  /** Composition dot, the pinned floor where the date predates it, or the first session. */
  x0: number;
  /** Leftmost ink, including the dotted lead-in. Packing keys off this. */
  xLead: number;
  /** Ring on the release that first carried this master. */
  xFirstRelease: number;
  /** Ring on the last release to carry it; equal to xFirstRelease unless reissued. */
  xLastRelease: number;
  rings: number[];
  sessions: number[];
  /** The writing date predates the axis floor, so the mark is pinned and gets a chevron. */
  offScale: boolean;
  row: number;
}

export interface PackOptions {
  /** Pixels of clear space required between two marks sharing a lane. */
  gap?: number;
  /** Length of the dotted lead-in drawn where no writing date is established. */
  stub?: number;
}

/**
 * Places rows into lanes, packing left to right so unrelated tracks share horizontal space.
 * A song's masters are kept in adjacent lanes as one block, so they can share a single
 * composition dot with a short stem rather than a stem spanning the chart.
 */
export function packRows(
  rows: Row[],
  x: (t: number) => number,
  floor: number,
  { gap = 26, stub = 74 }: PackOptions = {}
): { geometry: Map<string, RowGeometry>; laneCount: number } {
  const geometry = new Map<string, RowGeometry>();

  for (const row of rows) {
    const sessions = row.sessions.map((s) => earliest(s)!);
    const written = earliest(row.writingStart);
    const start = written ?? sessions[0];
    // A writing date older than the floor is pinned to it and flagged, rather than being
    // allowed to drag the whole scale back past the group's existence.
    const offScale = written !== null && written < floor;
    const x0 = offScale ? x(floor) : x(start);
    const rings = row.appearances.map((a) => x(earliest(a.date)!));

    geometry.set(row.key, {
      x0,
      xLead: written !== null ? x0 : Math.max(0, x0 - stub),
      xFirstRelease: rings[0] ?? x0,
      xLastRelease: rings[rings.length - 1] ?? x0,
      rings,
      sessions: sessions.map(x),
      offScale,
      row: 0,
    });
  }

  const blocks = new Map<string, Row[]>();
  for (const row of rows) {
    if (!blocks.has(row.songId)) blocks.set(row.songId, []);
    blocks.get(row.songId)!.push(row);
  }

  const leadOf = (block: Row[]) => Math.min(...block.map((r) => geometry.get(r.key)!.xLead));
  const ordered = [...blocks.values()].sort((a, b) => leadOf(a) - leadOf(b));

  const laneEnds: number[] = [];
  for (const block of ordered) {
    const from = leadOf(block);
    let base = 0;
    while (!block.every((_, i) => (laneEnds[base + i] ?? -Infinity) + gap < from)) base += 1;
    block.forEach((row, i) => {
      geometry.get(row.key)!.row = base + i;
      laneEnds[base + i] = geometry.get(row.key)!.xLastRelease;
    });
  }

  return { geometry, laneCount: laneEnds.length };
}

/** Year boundaries inside the domain, for the gridlines. */
export function yearTicks([lo, hi]: [number, number]): { t: number; label: string }[] {
  const ticks: { t: number; label: string }[] = [];
  for (let y = new Date(lo).getUTCFullYear(); y <= new Date(hi).getUTCFullYear(); y++) {
    const t = Date.UTC(y, 0, 1);
    if (t >= lo && t <= hi) ticks.push({ t, label: String(y) });
  }
  return ticks;
}
