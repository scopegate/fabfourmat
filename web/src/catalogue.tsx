import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Catalogue, Release, Song } from './types';

// One fetch of the generated payload, held in context. The file is built by
// scripts/build-index.mjs into web/public/catalogue.json before dev and build.

const CatalogueContext = createContext<Catalogue | null>(null);

export function CatalogueProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Catalogue | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`${import.meta.env.BASE_URL}catalogue.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
        return r.json() as Promise<Catalogue>;
      })
      .then((d) => live && setData(d))
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, []);

  if (error) {
    return (
      <p className="notice">
        Could not load the catalogue ({error}). Run <code>node scripts/build-index.mjs</code>.
      </p>
    );
  }
  if (!data) return <p className="notice">Loading…</p>;

  return <CatalogueContext.Provider value={data}>{children}</CatalogueContext.Provider>;
}

export function useCatalogue(): Catalogue {
  const value = useContext(CatalogueContext);
  if (!value) throw new Error('useCatalogue must be used inside CatalogueProvider');
  return value;
}

// -- lookups, so components never index into the registries directly

export function usePeople() {
  const { registries } = useCatalogue();
  return (id: string) => registries.people[id]?.name ?? id;
}

export function useInstruments() {
  const { registries } = useCatalogue();
  return (id: string) => registries.instruments[id]?.name ?? id;
}

export function useStudios() {
  const { registries } = useCatalogue();
  return (id: string) => registries.studios[id]?.name ?? id;
}

/**
 * Beatle-only primary-writer counts, highest first. `rollups.primaryWriters` includes
 * outside writers of covers, which would otherwise show up alongside "6 covers" and
 * double-count the same song.
 */
export function useBeatleTally() {
  const { registries } = useCatalogue();
  return (counts: Record<string, number>) =>
    Object.entries(counts)
      .filter(([person]) => registries.people[person]?.beatle)
      .sort((a, b) => b[1] - a[1]);
}

/** The writer the visualiser counts a song against, or null where sources say it was even. */
export function primaryWriter(song: Song): string | null {
  return song.writing.shares.find((s) => s.primary)?.person ?? null;
}

/**
 * Servable URL for a release's sleeve, or null where none is sourced yet. The path in the
 * data points into assets/, which the site does not serve; build-index copies the file into
 * the app's public dir and records `src`.
 */
export function artworkUrl(release: Release): string | null {
  return release.artwork?.src ? `${import.meta.env.BASE_URL}${release.artwork.src}` : null;
}

/** First session date - the answer to "when was this recorded". */
export function firstSession(song: Song): string | null {
  const dates = song.recording.map((r) => r.date).filter(Boolean).sort();
  return dates[0] ?? null;
}
