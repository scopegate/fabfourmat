import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

import { artworkUrl, useCatalogue, useInstruments, usePeople, useStudios } from '../catalogue';
import type { Release } from '../types';
import { buildRows, DOMAIN_FLOOR, domainOf, packRows, yearTicks, type Row, type Writer } from './layout';
import { COMPOSITION, LANE_HEIGHT, TrackMark, paintFor, stripeId } from './TrackMark';

const BASE_WIDTH = 960;
// The clear space either side of the data, in pixels rather than in time: the domain is
// unpadded (see `domainOf`) so these hold at every zoom. Sized to keep the earliest marks'
// dotted lead-ins off the left edge and the last release ring off the right.
const PAD_L = 66;
const PAD_R = 72;
const TOP_PAD = 30;
const BOT_PAD = 18;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

const WRITERS: { key: Writer; label: string }[] = [
  { key: 'john', label: 'John' },
  { key: 'paul', label: 'Paul' },
  { key: 'george', label: 'George' },
  { key: 'ringo', label: 'Ringo' },
  { key: 'cover', label: 'Cover' },
];

export default function Timeline() {
  const catalogue = useCatalogue();
  const nameOf = usePeople();
  const instrumentOf = useInstruments();
  const studioOf = useStudios();
  const reduceMotion = useReducedMotion() ?? false;

  const [zoom, setZoom] = useState(1);
  const [showGaps, setShowGaps] = useState(false);
  const [selectedRelease, setSelectedRelease] = useState<string | null>(null);
  // A release and a writer are two answers to the same question - "which tracks am I looking
  // at" - so they are mutually exclusive rather than composable. Two live selections would
  // need the bands to cross.
  const [selectedWriter, setSelectedWriter] = useState<Writer | null>(null);
  const [openRow, setOpenRow] = useState<Row | null>(null);
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  // The popover lives outside the scroller (see below), so it has to be told where the
  // scroller has been scrolled to.
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scrollLeft, setScrollLeft] = useState(0);

  const rows = useMemo(() => buildRows(catalogue), [catalogue]);
  const domain = useMemo(() => domainOf(rows), [rows]);

  const width = Math.round(BASE_WIDTH * zoom);
  const scale = useMemo(() => {
    const [lo, hi] = domain;
    return (t: number) => PAD_L + ((t - lo) / (hi - lo)) * (width - PAD_L - PAD_R);
  }, [domain, width]);

  const { geometry, laneCount } = useMemo(
    () => packRows(rows, scale, DOMAIN_FLOOR),
    [rows, scale]
  );

  // Running order on the selected release, so its tracks arrive at the bottom as the
  // sequence you would hear them in.
  const dropped = useMemo(() => {
    if (!selectedRelease) return new Map<string, number>();
    const mine = rows
      .filter((r) => r.appearances.some((a) => a.releaseId === selectedRelease))
      .sort((a, b) => {
        const pa = a.appearances.find((x) => x.releaseId === selectedRelease)!.position;
        const pb = b.appearances.find((x) => x.releaseId === selectedRelease)!.position;
        return pa.localeCompare(pb, undefined, { numeric: true });
      });
    return new Map(mine.map((r, i) => [r.key, i]));
  }, [rows, selectedRelease]);

  // A writer's tracks gather at the top, earliest mark first, so the run reads as a career
  // from the first row down. The bottom already belongs to the release band.
  const bunched = useMemo(() => {
    if (!selectedWriter) return new Map<string, number>();
    const mine = rows
      .filter((r) => r.writers.includes(selectedWriter))
      .sort((a, b) => {
        const d = geometry.get(a.key)!.x0 - geometry.get(b.key)!.x0;
        return d !== 0 ? d : a.title.localeCompare(b.title);
      });
    return new Map(mine.map((r, i) => [r.key, i]));
  }, [rows, geometry, selectedWriter]);

  const isDimmed = (row: Row) =>
    (selectedRelease !== null && !row.appearances.some((a) => a.releaseId === selectedRelease)) ||
    (selectedWriter !== null && !row.writers.includes(selectedWriter));

  // John and Paul carry 91 masters each, well past the 43 packed lanes, so the plot has to
  // grow to hold a bunched writer rather than running them off the bottom.
  const height = TOP_PAD + Math.max(laneCount, bunched.size) * LANE_HEIGHT + BOT_PAD + 40;
  const yFor = (row: Row) => {
    const lift = bunched.get(row.key);
    if (lift !== undefined) return TOP_PAD + lift * LANE_HEIGHT;
    const drop = dropped.get(row.key);
    if (drop === undefined) return TOP_PAD + geometry.get(row.key)!.row * LANE_HEIGHT;
    return height - BOT_PAD - 8 - (dropped.size - 1 - drop) * LANE_HEIGHT;
  };

  // Every distinct multi-writer combination on screen needs its own stripe pattern.
  const stripeCombos = useMemo(() => {
    const seen = new Map<string, Writer[]>();
    for (const row of rows) {
      if (row.writers.length > 1) seen.set(row.writers.join('-'), row.writers);
    }
    return [...seen.values()];
  }, [rows]);

  // A song's masters share one composition dot, drawn once by the first of them.
  const compositionOwner = useMemo(() => {
    const owner = new Map<string, string>();
    for (const row of rows) if (!owner.has(row.songId)) owner.set(row.songId, row.key);
    return owner;
  }, [rows]);

  const clearSelection = () => {
    setSelectedRelease(null);
    setSelectedWriter(null);
    setOpenRow(null);
  };

  /**
   * Scroll the plot to the release just picked. Its tracks drop to the bottom band, which is
   * no use at all if they sit off the side of a zoomed plot.
   *
   * Centres the release's own span - earliest session through to its ring - rather than the
   * full extent of its marks. Composition dates reach back years (When I'm Sixty-Four is
   * pinned to the 1962 floor on a 1967 album) and would drag the midpoint well off the
   * cluster you clicked for.
   */
  const centreOnRelease = (releaseId: string) => {
    const el = scrollerRef.current;
    if (!el) return;
    const overflow = el.scrollWidth - el.clientWidth;
    if (overflow <= 0) return; // Nothing to scroll: the whole span is already on screen.

    let lo = Infinity;
    let hi = -Infinity;
    for (const row of rows) {
      if (!row.appearances.some((a) => a.releaseId === releaseId)) continue;
      const geo = geometry.get(row.key)!;
      lo = Math.min(lo, geo.sessions[0] ?? geo.x0);
      hi = Math.max(hi, geo.xLastRelease);
    }
    if (lo > hi) return;

    // Centre the span where it fits. Where it doesn't - the Let It Be single runs from a May
    // 1967 session to a March 1970 release, two and a half years of chart - centring buries
    // both ends off-screen, so anchor the release end instead: the ring is what ties the
    // sleeve you clicked to the axis, and the history reads backwards from it.
    // The SVG renders one user unit to the pixel, so geometry is already scroll coordinates.
    const left =
      hi - lo <= el.clientWidth
        ? (lo + hi) / 2 - el.clientWidth / 2
        : hi + 24 - el.clientWidth;

    el.scrollTo({ left: clamp(left, 0, overflow), behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  const onSelectWriter = (writer: Writer) => {
    setSelectedWriter((current) => (current === writer ? null : writer));
    setSelectedRelease(null);
    setOpenRow(null);
  };

  const onSelectRow = (row: Row) => {
    // Reaching outside the current selection drops it - you have changed the subject.
    if (selectedRelease && !row.appearances.some((a) => a.releaseId === selectedRelease)) {
      setSelectedRelease(null);
    }
    if (selectedWriter && !row.writers.includes(selectedWriter)) setSelectedWriter(null);
    setOpenRow(row);
  };

  return (
    <div className="tl">
      <header className="tl-head">
        <div>
          {/* The chart is the headline. A display-size title on top of it only pushed the
              first row of marks below the fold. */}
          <h1 className="wordmark">fabfourmat</h1>
          <p className="tl-sub">
            {catalogue.totals.songs} songs, {catalogue.totals.covers} covers, {catalogue.totals.releases}{' '}
            releases, 1962–1970. <Link to="/releases">Browse as a list</Link>
          </p>
        </div>

        <div className="tl-controls">
          <button
            type="button"
            className="tl-toggle"
            aria-pressed={showGaps}
            onClick={() => setShowGaps((v) => !v)}
          >
            show gaps
          </button>
          <label className="tl-zoom">
            <span>zoom</span>
            <input
              type="range"
              min={1}
              max={6}
              step={0.25}
              value={zoom}
              aria-label="Horizontal zoom"
              onChange={(e) => setZoom(Number(e.target.value))}
            />
          </label>
        </div>

        {/* The legend is also the writer filter: the swatch already means "these marks", so
            clicking it selecting them is the reading you would guess at. */}
        <ul className="tl-legend">
          {WRITERS.map((w) => (
            <li key={w.key}>
              <button
                type="button"
                className="tl-writer"
                aria-pressed={selectedWriter === w.key}
                onClick={() => onSelectWriter(w.key)}
              >
                <i className="tl-swatch" style={{ background: `var(--w-${w.key})` }} />
                {w.label}
              </button>
            </li>
          ))}
        </ul>
      </header>

      <div className="tl-stage">
        <div className="tl-plot-wrap">
          <div
            className="tl-scroller"
            ref={scrollerRef}
            onScroll={(e) => {
              // Only while a popover is up: otherwise every wheel tick re-renders the plot
              // to move something that isn't on screen.
              if (hover) setScrollLeft(e.currentTarget.scrollLeft);
            }}
          >
            <svg
              ref={svgRef}
              className="tl-plot"
              data-gaps={showGaps || undefined}
              viewBox={`0 0 ${width} ${height}`}
              style={{ width, height }}
              role="img"
              aria-label={`Timeline of ${rows.length} recordings from writing through to release.`}
              onClick={(e) => {
                if (e.target === svgRef.current) clearSelection();
              }}
            >
              <defs>
                {/* One pattern per combination of writers actually on screen. Bands are
                    2.5px so the stripe still reads on a 2.5px stroke. */}
                {stripeCombos.map((writers) => (
                  <pattern
                    key={writers.join('-')}
                    id={stripeId(writers)}
                    width={2.5 * writers.length}
                    height={5}
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(45)"
                  >
                    {writers.map((w, i) => (
                      <rect key={w} x={i * 2.5} width={2.5} height={5} fill={`var(--w-${w})`} />
                    ))}
                  </pattern>
                ))}
                {/* Clips for the banded multi-writer marks: a disc for the session dots,
                    a square for the writing mark. */}
                {[3.5].map((r) => (
                  <clipPath key={r} id={`tl-clip-${r}`}>
                    <circle cx={0} cy={0} r={r} />
                  </clipPath>
                ))}
                <clipPath id="tl-clip-square">
                  <rect
                    x={-COMPOSITION}
                    y={-COMPOSITION}
                    width={COMPOSITION * 2}
                    height={COMPOSITION * 2}
                  />
                </clipPath>
                {WRITERS.map((w) => (
                  <linearGradient key={w.key} id={`tl-fade-${w.key}`}>
                    <stop offset="0" stopColor={`var(--w-${w.key})`} stopOpacity={0} />
                    <stop offset="1" stopColor={`var(--w-${w.key})`} stopOpacity={0.85} />
                  </linearGradient>
                ))}
              </defs>

              {yearTicks(domain).map(({ t, label }) => (
                <g key={label}>
                  <line className="tl-grid" x1={scale(t)} x2={scale(t)} y1={TOP_PAD - 8} y2={height - BOT_PAD} />
                  <text className="tl-axis" x={scale(t) + 4} y={TOP_PAD - 14}>
                    {label}
                  </text>
                </g>
              ))}

              {/* Shared composition stems, drawn under the marks. */}
              {[...new Set(rows.filter((r) => r.multiMaster && r.writingStart).map((r) => r.songId))].map(
                (songId) => {
                  const block = rows.filter((r) => r.songId === songId);
                  const chosen = block.filter((r) => !isDimmed(r));
                  const use = chosen.length ? chosen : block;
                  const ys = use.map(yFor);
                  const top = Math.min(...ys);
                  const geo = geometry.get(block[0].key)!;
                  return (
                    <motion.line
                      key={songId}
                      className="tl-stem"
                      x1={geo.x0}
                      x2={geo.x0}
                      y1={0}
                      y2={Math.max(...ys) - top}
                      stroke={paintFor(block[0].writers)}
                      strokeWidth={2.5}
                      initial={false}
                      animate={{ y: top }}
                      transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 32 }}
                      data-dim={(chosen.length === 0 && block.some(isDimmed)) || undefined}
                    />
                  );
                }
              )}

              {rows.map((row) => (
                <TrackMark
                  key={row.key}
                  row={row}
                  geo={geometry.get(row.key)!}
                  y={yFor(row)}
                  dimmed={isDimmed(row)}
                  suppressComposition={row.multiMaster && compositionOwner.get(row.songId) !== row.key}
                  reduceMotion={reduceMotion}
                  onHover={(r, geo, y) => {
                    if (r) setScrollLeft(scrollerRef.current?.scrollLeft ?? 0);
                    setHover(
                      r
                        ? {
                            label: r.masterLabel ? `${r.title} — ${r.masterLabel}` : r.title,
                            x: (geo.x0 + geo.xLastRelease) / 2,
                            y,
                          }
                        : null
                    );
                  }}
                  onSelect={onSelectRow}
                />
              ))}
            </svg>
          </div>

          {/* Outside the scroller on purpose. `overflow-x: auto` computes overflow-y to
              `auto` as well, so a popover in there is clipped at the top edge - and the top
              lane is exactly where it wants to sit. Out here it can overflow the plot, at
              the cost of converting from scrolled to viewport coordinates. */}
          {hover && (
            <span
              className="tl-pop"
              style={{
                left: `${clamp(
                  hover.x - scrollLeft,
                  12,
                  (scrollerRef.current?.clientWidth ?? Infinity) - 12
                )}px`,
                top: `${hover.y}px`,
              }}
              role="status"
            >
              {hover.label}
            </span>
          )}

          <Rail
            releases={catalogue.releases}
            selected={selectedRelease}
            onSelect={(id) => {
              const next = selectedRelease === id ? null : id;
              setSelectedRelease(next);
              setSelectedWriter(null);
              setOpenRow(null);
              if (next) centreOnRelease(next);
            }}
          />
        </div>

        <AnimatePresence initial={false}>
          {openRow && (
            <motion.aside
              className="tl-panel"
              initial={reduceMotion ? false : { opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 12 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
              <Panel
                row={openRow}
                onClose={() => setOpenRow(null)}
                nameOf={nameOf}
                instrumentOf={instrumentOf}
                studioOf={studioOf}
              />
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Rail({
  releases,
  selected,
  onSelect,
}: {
  releases: Release[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="tl-rail">
      {releases.map((release) => (
        <button
          key={release.id}
          type="button"
          className="tl-sleeve"
          aria-pressed={release.id === selected}
          onClick={() => onSelect(release.id)}
        >
          <span className="tl-art">
            {artworkUrl(release) ? <img src={artworkUrl(release)!} alt="" /> : release.type}
          </span>
          <span className="tl-sleeve-name">{release.title}</span>
          <span className="tl-sleeve-date">{release.releaseDate.value}</span>
        </button>
      ))}
    </div>
  );
}

function Panel({
  row,
  onClose,
  nameOf,
  instrumentOf,
  studioOf,
}: {
  row: Row;
  onClose: () => void;
  nameOf: (id: string) => string;
  instrumentOf: (id: string) => string;
  studioOf: (id: string) => string;
}) {
  const { songs, registries, releases } = useCatalogue();
  const titleOf = (id: string) => releases.find((r) => r.id === id)?.title ?? id;
  const song = songs[row.songId];
  const master = song.masters.find((m) => m.id === row.masterId)!;
  const sessions = song.recording.filter((r) => master.sessions.includes(r.date));

  const cites = [
    ...song.writing.shares.flatMap((s) => s.cite ?? []),
    ...(song.writing.written.cite ?? []),
    ...sessions.flatMap((s) => s.cite ?? []),
    ...master.personnel.flatMap((p) => p.cite ?? []),
  ];
  const unique = [...new Map(cites.map((c) => [`${c.source}|${c.locator ?? c.url ?? ''}`, c])).values()];

  const isCover = row.writers.includes('cover');
  const written = isCover && !row.writingStart ? 'out of scope (cover)' : row.writingStart ?? 'not established';

  return (
    <>
      <div className="tl-panel-head">
        <div>
          <h2>{song.title}</h2>
          <p className="tl-who" style={{ color: `var(--w-${row.writers[0]})` }}>
            {song.writing.credit}
          </p>
        </div>
        <button type="button" className="tl-close" onClick={onClose} aria-label="Close panel">
          ×
        </button>
      </div>

      {row.masterLabel && <p className="tl-master">{row.masterLabel}</p>}

      <dl>
        <dt>Written</dt>
        <dd>
          {written}
          <em className="tl-confidence" data-level={song.writing.written.confidence}>
            {song.writing.written.confidence}
          </em>
        </dd>

        <dt>Shares</dt>
        <dd>
          {song.writing.shares.map((s) => (
            <span key={s.person}>
              {nameOf(s.person)}
              {s.percent !== null && ` ${s.percent}%`}
              {s.primary && ' (primary)'}
              {s.basis && <em> — {s.basis}</em>}
            </span>
          ))}
        </dd>

        <dt>Recorded</dt>
        <dd>
          {sessions.map((s, i) => (
            <span key={i}>
              {s.date} · {studioOf(s.studio)}
              {s.room && `, ${s.room}`} · {s.activity}
              {s.takes && ` · takes ${s.takes}`}
            </span>
          ))}
        </dd>

        <dt>Played by</dt>
        <dd>
          {master.personnel.map((p, i) => (
            <span key={i}>
              {nameOf(p.person)}: {p.instruments.map(instrumentOf).join(', ')}
            </span>
          ))}
        </dd>

        <dt>{row.appearances.length > 1 ? 'Issued on' : 'Released'}</dt>
        <dd>
          {row.appearances.map((a) => (
            <span key={a.releaseId}>
              <Link to={`/release/${a.releaseId}`}>
                {a.position} · {titleOf(a.releaseId)}
              </Link>{' '}
              {a.date}
            </span>
          ))}
        </dd>
      </dl>

      {song.notes && <p className="tl-note">{song.notes}</p>}

      <ul className="tl-cites">
        {unique.map((c, i) => (
          <li key={i}>
            {c.url ? (
              <a href={c.url} target="_blank" rel="noreferrer">
                {registries.sources[c.source]?.title ?? c.source}
              </a>
            ) : (
              registries.sources[c.source]?.title ?? c.source
            )}
            {c.locator && <span> — {c.locator}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}
