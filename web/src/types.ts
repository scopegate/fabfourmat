// Mirrors the JSON schema documented in CLAUDE.md. Hand-maintained: if the schema
// changes there, change it here too.

export type Confidence = 'documented' | 'reported' | 'disputed' | 'unknown';
export type Precision = 'day' | 'month' | 'year' | 'decade' | null;
export type WritingCategory = 'lennon-mccartney' | 'harrison' | 'starkey' | 'cover' | 'other';
export type ReleaseType = 'album' | 'ep' | 'single';

export interface Cite {
  source: string;
  locator?: string;
  url?: string;
  accessed?: string;
}

export interface DateValue {
  value: string | null;
  precision: Precision;
  confidence: Confidence;
  notes?: string | null;
  cite?: Cite[];
}

export interface DateRange {
  start: string | null;
  end: string | null;
  precision: Precision;
  circa?: boolean;
  confidence: Confidence;
  notes?: string | null;
  cite?: Cite[];
}

export interface Share {
  person: string;
  primary?: boolean;
  percent: number | null;
  basis?: string;
  confidence: Confidence;
  cite: Cite[];
}

export interface Writing {
  category: WritingCategory;
  credit: string;
  shares: Share[];
  written: DateRange;
  notes: string | null;
}

export interface Session {
  date: string;
  precision: Precision;
  studio: string;
  room: string | null;
  activity: 'basic track' | 'overdub' | 'vocal' | 'mixing' | 'remake';
  takes: string | null;
  producer?: string;
  engineer?: string | null;
  secondEngineer?: string;
  confidence: Confidence;
  notes: string | null;
  cite: Cite[];
}

export interface Credit {
  person: string;
  instruments: string[];
  role?: 'beatle' | 'guest' | 'session' | 'producer';
  master?: string;
  note?: string;
  confidence: Confidence;
  cite: Cite[];
}

/**
 * A released recording. Songs with one are the norm; build-index synthesises an implicit
 * master for them, so consumers never branch on whether the source file declared any.
 */
export interface Master {
  id: string;
  label: string | null;
  /** Session dates, a subset of the song's `recording`. */
  sessions: string[];
  /** Release ids carrying this master. Every release of the song is claimed by exactly one. */
  usedOn: string[];
  notes: string | null;
  cite: Cite[];
  /** True when build-index invented this because the source file declared no masters. */
  implicit: boolean;
  /** Personnel for this master: untagged credits plus those tagged with its id. */
  personnel: Credit[];
}

export interface Song {
  id: string;
  title: string;
  duration: number | null;
  writing: Writing;
  recording: Session[];
  personnel: Credit[];
  /** Always populated by build-index, with at least one entry. */
  masters: Master[];
  /** Release id -> master id. */
  masterFor: Record<string, string>;
  notes: string | null;
  /** Added by build-index: the release this song is defined on. */
  homeReleaseId: string;
  /** Added by build-index: every release id this song appears on, in order. */
  appearsOn: string[];
}

/** A track slot on a release. The song itself lives in `catalogue.songs`. */
export interface TrackEntry {
  songId: string;
  position: number;
  side: string | null;
  duration: number | null;
  note: string | null;
  isRef: boolean;
  /** Which master of the song this release carries. */
  masterId: string | null;
}

export interface Rollups {
  trackCount: number;
  byCategory: Partial<Record<WritingCategory, number>>;
  coverCount: number;
  primaryWriters: Record<string, number>;
  players: string[];
  guests: string[];
  recordingSpan: { first: string; last: string } | null;
  writingSpan: { first: string; last: string } | null;
}

export interface Artwork {
  /** Canonical path inside assets/, as written in the release file. Not servable. */
  file: string | null;
  /** Added by build-index: path relative to the app's base URL. Null if the file is absent. */
  src?: string | null;
  credit?: string | null;
  date?: string | null;
  description?: string | null;
  sourceUrl?: string | null;
  rights?: string | null;
  note?: string | null;
}

export interface Release {
  id: string;
  title: string;
  type: ReleaseType;
  market: string;
  releaseDate: DateValue;
  stereoReleaseDate?: DateValue;
  label: string;
  catalogueNumber: string;
  catalogueNumbers?: { mono?: string; stereo?: string };
  producer?: string;
  artwork: Artwork | null;
  sleeveNotes?: string;
  notes: string | null;
  tracks: TrackEntry[];
  rollups: Rollups;
}

export interface Person {
  name: string;
  fullName?: string;
  beatle: boolean;
  pronouns?: string;
  born?: string;
  died?: string;
  role?: string;
  note?: string;
}

export interface Instrument {
  name: string;
  family: string;
}

export interface Studio {
  name: string;
  address: string | null;
  city: string;
  country: string;
  type: 'recording' | 'film';
  rooms: string[] | null;
  note: string | null;
}

export interface Source {
  type: 'book' | 'website' | 'interview';
  title: string;
  author?: string;
  publisher?: string;
  year?: number;
  isbn?: string;
  url?: string;
  note?: string;
}

export interface Catalogue {
  generatedAt: string;
  totals: {
    releases: number;
    songs: number;
    covers: number;
    primaryWriters: Record<string, number>;
    window: { first: string | null; last: string | null };
  };
  registries: {
    people: Record<string, Person>;
    instruments: Record<string, Instrument>;
    studios: Record<string, Studio>;
    sources: Record<string, Source>;
  };
  releases: Release[];
  songs: Record<string, Song>;
}
