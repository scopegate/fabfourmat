import { memo, useState } from 'react';
import { motion } from 'motion/react';

import type { Row, RowGeometry, Writer } from './layout';

// One drawn master. Three kinds of date, three marks: filled square for writing, small round
// dots for sessions, open rings for releases. Three shapes rather than three sizes of circle,
// so the writing date is told from a session at a glance and without counting pixels.
// Dotted appears exactly twice and never ambiguously - to the left of the first session it
// means "writing date unknown", to the right of the first ring it means "same tape, issued
// again".
//
// A song with more than one writer stripes at 45 degrees in each of their colours, and its
// dots are banded on the same diagonal. Two writers gives the diagonal split; three gives
// three bands. What Goes On, the only Lennon-McCartney-Starkey song, is the three-band case.

const LANE_HEIGHT = 15;

/** Stable id for the pattern painting a given combination of writers. */
export const stripeId = (writers: Writer[]) => `tl-stripe-${writers.join('-')}`;

export const paintFor = (writers: Writer[]) =>
  writers.length === 1 ? `var(--w-${writers[0]})` : `url(#${stripeId(writers)})`;

/** Paint servers cannot be used where a solid stroke is needed, so fall back to the first. */
export const solidFor = (writers: Writer[]) => `var(--w-${writers[0]})`;

/** A session dot: solid for one writer, banded at 45 degrees for several. */
function Dot({ cx, r, writers }: { cx: number; r: number; writers: Writer[] }) {
  if (writers.length === 1) return <circle cx={cx} cy={0} r={r} fill={`var(--w-${writers[0]})`} />;
  const band = (r * 2) / writers.length;
  return (
    <g transform={`translate(${cx} 0)`} clipPath={`url(#tl-clip-${r})`}>
      <g transform="rotate(-45)">
        {writers.map((w, i) => (
          <rect key={w} x={-r + i * band} y={-r * 1.6} width={band} height={r * 3.2} fill={`var(--w-${w})`} />
        ))}
      </g>
    </g>
  );
}

/** Half the side of the writing square. A touch under the old 5.5 radius, because a square
    of the same measure carries a third more ink and would outweigh the release ring. */
const COMPOSITION = 5;

/** The writing date: a square, so it is never mistaken for a session dot or release ring. */
function Square({ cx, s, writers }: { cx: number; s: number; writers: Writer[] }) {
  if (writers.length === 1)
    return <rect x={cx - s} y={-s} width={s * 2} height={s * 2} fill={`var(--w-${writers[0]})`} />;
  // Bands run perpendicular to the 45 degree axis, so they have to span the square's
  // diagonal rather than its side. Plus a hair: at exactly the diagonal all four corners
  // land on a band edge and antialiasing nicks them. The clip trims the excess.
  const d = s * Math.SQRT2 + 1;
  const band = (d * 2) / writers.length;
  return (
    <g transform={`translate(${cx} 0)`} clipPath="url(#tl-clip-square)">
      <g transform="rotate(-45)">
        {writers.map((w, i) => (
          <rect key={w} x={-d + i * band} y={-d} width={band} height={d * 2} fill={`var(--w-${w})`} />
        ))}
      </g>
    </g>
  );
}

interface Props {
  row: Row;
  geo: RowGeometry;
  y: number;
  dimmed: boolean;
  /** Suppress the composition mark: a sibling master draws it once for the whole song. */
  suppressComposition: boolean;
  onHover: (row: Row | null, geo: RowGeometry, y: number) => void;
  onSelect: (row: Row) => void;
  reduceMotion: boolean;
}

function TrackMarkImpl({ row, geo, y, dimmed, suppressComposition, onHover, onSelect, reduceMotion }: Props) {
  // `:focus` does not reliably match on SVG shapes, so focus is tracked explicitly.
  const [focused, setFocused] = useState(false);
  const paint = paintFor(row.writers);
  const solid = solidFor(row.writers);
  const hitX = geo.x0 - 7;
  // 14 is the natural width of a mark written and released on the same day - both ends of
  // the 7px overhang and nothing between. Padding it out further would have degenerate
  // marks reach past their neighbour, since packing only clears 16px between the two.
  const hitWidth = Math.max(14, geo.xLastRelease + 7 - hitX);
  const label = `${row.title}${row.masterLabel ? `, ${row.masterLabel}` : ''}`;

  return (
    <motion.g
      className="tl-lane"
      data-gap={row.isGap || undefined}
      data-dim={dimmed || undefined}
      initial={false}
      animate={{ y }}
      transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 32 }}
    >
      {!row.writingStart && (
        <line
          className="tl-stub"
          x1={geo.xLead}
          x2={geo.x0}
          y1={0}
          y2={0}
          stroke={`url(#tl-fade-${row.writers[0]})`}
          strokeWidth={2.5}
          strokeDasharray="1 4"
          strokeLinecap="round"
        />
      )}

      <line x1={geo.x0} x2={geo.xFirstRelease} y1={0} y2={0} stroke={paint} strokeWidth={2.5} />

      {geo.rings.length > 1 && (
        <line
          className="tl-reissue"
          x1={geo.xFirstRelease}
          x2={geo.xLastRelease}
          y1={0}
          y2={0}
          stroke={solid}
          strokeWidth={2}
          strokeDasharray="2 4"
          strokeLinecap="round"
          strokeOpacity={0.85}
        />
      )}

      {!suppressComposition && row.writingStart && (
        geo.offScale ? (
          <path
            d={`M ${geo.x0 - 1} -5.5 L ${geo.x0 + 5.5} 0 L ${geo.x0 - 1} 5.5`}
            fill="none"
            stroke={solid}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <Square cx={geo.x0} s={COMPOSITION} writers={row.writers} />
        )
      )}

      {geo.sessions.map((cx, i) => (
        <Dot key={i} cx={cx} r={3.5} writers={row.writers} />
      ))}

      {geo.rings.map((cx, i) => (
        <circle key={i} cx={cx} cy={0} r={5} fill="var(--tl-surface)" stroke={solid} strokeWidth={2.5} />
      ))}

      {/* The mark's own extent, deliberately excluding the dotted lead-in: that stub is a
          statement about what we don't know, not something to aim at. */}
      <rect
        className="tl-hit"
        data-focused={focused || undefined}
        x={hitX}
        y={-LANE_HEIGHT / 2}
        width={hitWidth}
        height={LANE_HEIGHT}
        tabIndex={0}
        role="button"
        aria-label={label}
        onPointerEnter={() => onHover(row, geo, y)}
        onPointerLeave={() => onHover(null, geo, y)}
        onFocus={() => {
          setFocused(true);
          onHover(row, geo, y);
        }}
        onBlur={() => {
          setFocused(false);
          onHover(null, geo, y);
        }}
        onClick={() => onSelect(row)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(row);
          }
        }}
      />
    </motion.g>
  );
}

export const TrackMark = memo(TrackMarkImpl);
export { COMPOSITION, LANE_HEIGHT };
