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

/**
 * The exact time window the rows occupy, deliberately unpadded. The clear space either side
 * is a fixed pixel inset applied by the scale, so it stays the same width at every zoom -
 * padding the *domain* instead made the gap before the 1962 tick grow with the plot, which
 * is a lot of empty chart to scroll past at zoom 6.
 */
export function domainOf(rows: Row[]): [number, number] {
  const points: number[] = [];
  for (const row of rows) {
    const w = earliest(row.writingStart);
    if (w !== null) points.push(w);
    for (const s of row.sessions) points.push(earliest(s)!);
    for (const a of row.appearances) points.push(earliest(a.date)!);
  }
  if (points.length === 0) return [DOMAIN_FLOOR, Date.UTC(1970, 11, 31)];
  return [Math.max(Math.min(...points), DOMAIN_FLOOR), Math.max(...points)];
}

export interface RowGeometry {
  /** Composition mark, the pinned floor where the date predates it, or the first session. */
  x0: number;
  /**
   * Leftmost ink, including the dotted lead-in. Drawn extent only - packing deliberately
   * ignores it, and it is not resolved until a lane has been chosen. See `packRows`.
   */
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
  /**
   * Pixels of clear space required between two marks sharing a lane. Sized so the hit
   * rects, which overhang the mark by 7px each side, still cannot touch.
   */
  gap?: number;
  /** Longest dotted lead-in drawn where no writing date is established. */
  stub?: number;
  /** Shortest lead-in still worth drawing, where the lane leaves less room than `stub`. */
  minStub?: number;
}

/**
 * Places rows into lanes, packing left to right so unrelated tracks share horizontal space.
 * A song's masters are kept in adjacent lanes as one block, so they can share a single
 * composition mark with a short stem rather than a stem spanning the chart.
 *
 * Packing keys off `x0` - the composition mark, or the first session - and not off the
 * dotted lead-in. The lead-in is a gesture, not a measurement: it says "written at some
 * unknown earlier date" and its length carries nothing, so reserving lane space for it buys
 * nothing and costs a great deal. Roughly half the catalogue has no established writing
 * date, and at zoom 1 a 74px stub is ten months of phantom extent apiece: reserving it
 * pushed the plot from 43 lanes to 72. Instead the stub is drawn into whatever room the
 * lane happens to leave, which is why `xLead` is resolved here rather than above.
 */
export function packRows(
  rows: Row[],
  x: (t: number) => number,
  floor: number,
  { gap = 16, stub = 74, minStub = 12 }: PackOptions = {}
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
      // Provisional: a row with no writing date has its lead-in fitted to its lane below.
      xLead: x0,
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

  const leadOf = (block: Row[]) => Math.min(...block.map((r) => geometry.get(r.key)!.x0));
  const ordered = [...blocks.values()].sort((a, b) => leadOf(a) - leadOf(b));

  const laneEnds: number[] = [];
  for (const block of ordered) {
    const from = leadOf(block);
    let base = 0;
    while (!block.every((_, i) => (laneEnds[base + i] ?? -Infinity) + gap < from)) base += 1;
    block.forEach((row, i) => {
      const geo = geometry.get(row.key)!;
      geo.row = base + i;
      if (!row.writingStart) {
        // Blocks arrive left to right, so whatever this lane already ends at is the mark
        // immediately to the left. Fit the lead-in into the space before it.
        const prev = laneEnds[base + i];
        const room = prev === undefined ? geo.x0 : geo.x0 - prev - gap;
        geo.xLead = Math.max(0, geo.x0 - Math.max(minStub, Math.min(stub, room)));
      }
      laneEnds[base + i] = geo.xLastRelease;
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
