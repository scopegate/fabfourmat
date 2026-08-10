import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

import { artworkUrl, useCatalogue, useInstruments, usePeople, useStudios } from '../catalogue';
import type { Release } from '../types';
import { buildRows, DOMAIN_FLOOR, domainOf, packRows, yearTicks, type Row, type Writer } from './layout';
import { LANE_HEIGHT, TrackMark, paintFor, stripeId } from './TrackMark';

const BASE_WIDTH = 960;
const PAD_L = 34;
const PAD_R = 40;
const TOP_PAD = 30;
const BOT_PAD = 18;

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
  const [openRow, setOpenRow] = useState<Row | null>(null);
  const [hover, setHover] = useState<{ label: string; x: number; y: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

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

  const height = TOP_PAD + laneCount * LANE_HEIGHT + BOT_PAD + 40;
  const yFor = (row: Row) => {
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
    setOpenRow(null);
  };

  const onSelectRow = (row: Row) => {
    // Reaching outside the current selection drops it - you have changed the subject.
    if (selectedRelease && !row.appearances.some((a) => a.releaseId === selectedRelease)) {
      setSelectedRelease(null);
    }
    setOpenRow(row);
  };

  return (
    <div className="tl">
      <header className="tl-head">
        <div>
          <h1>The Beatles, written to released</h1>
          <p className="tl-sub">
            {catalogue.totals.songs} songs, {catalogue.totals.covers} covers, {catalogue.totals.releases}{' '}
            releases. <Link to="/releases">Browse as a list</Link>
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

        <ul className="tl-legend">
          {WRITERS.map((w) => (
            <li key={w.key}>
              <i className="tl-swatch" style={{ background: `var(--w-${w.key})` }} />
              {w.label}
            </li>
          ))}
        </ul>
      </header>

      <div className="tl-stage">
        <div className="tl-plot-wrap">
          <div className="tl-scroller">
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
                {[3.5, 5.5].map((r) => (
                  <clipPath key={r} id={`tl-clip-${r}`}>
                    <circle cx={0} cy={0} r={r} />
                  </clipPath>
                ))}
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
                  const chosen = selectedRelease
                    ? block.filter((r) => r.appearances.some((a) => a.releaseId === selectedRelease))
                    : block;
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
                      data-dim={
                        (selectedRelease !== null && chosen.length === 0) || undefined
                      }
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
                  dimmed={
                    selectedRelease !== null &&
                    !row.appearances.some((a) => a.releaseId === selectedRelease)
                  }
                  suppressComposition={row.multiMaster && compositionOwner.get(row.songId) !== row.key}
                  reduceMotion={reduceMotion}
                  onHover={(r, geo, y) =>
                    setHover(
                      r
                        ? {
                            label: r.masterLabel ? `${r.title} — ${r.masterLabel}` : r.title,
                            x: (geo.x0 + geo.xLastRelease) / 2,
                            y,
                          }
                        : null
                    )
                  }
                  onSelect={onSelectRow}
                />
              ))}
            </svg>

            {hover && (
              <span
                className="tl-pop"
                style={{ left: `${hover.x}px`, top: `${hover.y}px` }}
                role="status"
              >
                {hover.label}
              </span>
            )}
          </div>

          <Rail
            releases={catalogue.releases}
            selected={selectedRelease}
            onSelect={(id) => {
              setSelectedRelease((current) => (current === id ? null : id));
              setOpenRow(null);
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
