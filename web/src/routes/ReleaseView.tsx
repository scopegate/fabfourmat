import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';

import { artworkUrl, primaryWriter, useBeatleTally, useCatalogue, useInstruments, usePeople, useStudios } from '../catalogue';
import type { Song } from '../types';

const mmss = (s: number | null) => (s === null ? '' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

function Citations({ song }: { song: Song }) {
  const { registries } = useCatalogue();
  const cites = [
    ...song.writing.shares.flatMap((s) => s.cite ?? []),
    ...(song.writing.written.cite ?? []),
    ...song.recording.flatMap((r) => r.cite ?? []),
    ...song.personnel.flatMap((p) => p.cite ?? []),
  ];
  const unique = [...new Map(cites.map((c) => [`${c.source}|${c.locator ?? c.url ?? ''}`, c])).values()];

  return (
    <ul className="citations">
      {unique.map((c, i) => (
        <li key={i}>
          {c.url ? (
            <a href={c.url} target="_blank" rel="noreferrer">
              {registries.sources[c.source]?.title ?? c.source}
            </a>
          ) : (
            (registries.sources[c.source]?.title ?? c.source)
          )}
          {c.locator && <span className="locator"> — {c.locator}</span>}
        </li>
      ))}
    </ul>
  );
}

function TrackRow({ songId, position, side, duration, note }: {
  songId: string;
  position: number;
  side: string | null;
  duration: number | null;
  note: string | null;
}) {
  const { songs } = useCatalogue();
  const nameOf = usePeople();
  const instrumentOf = useInstruments();
  const studioOf = useStudios();
  const [open, setOpen] = useState(false);

  const song = songs[songId];
  const primary = primaryWriter(song);
  const isCover = song.writing.category === 'cover';

  return (
    <li className="track" data-cover={isCover || undefined}>
      <button className="track-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="pos">
          {side}
          {position}
        </span>
        <span className="title">{song.title}</span>
        <span className="writer">{isCover ? 'cover' : primary ? nameOf(primary) : 'joint'}</span>
        <span className="dur">{mmss(duration)}</span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="track-detail"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="track-detail-inner">
              {note && <p className="note">{note}</p>}

              <dl>
                <dt>Written</dt>
                <dd>
                  {song.writing.written.start ?? 'not established'}
                  {song.writing.written.end && song.writing.written.end !== song.writing.written.start
                    ? ` – ${song.writing.written.end}`
                    : ''}
                  <em className="confidence" data-level={song.writing.written.confidence}>
                    {song.writing.written.confidence}
                  </em>
                </dd>

                <dt>Credited</dt>
                <dd>{song.writing.credit}</dd>

                <dt>Shares</dt>
                <dd>
                  {song.writing.shares.map((s) => (
                    <span key={s.person} className="share">
                      {nameOf(s.person)}
                      {s.percent !== null && ` ${s.percent}%`}
                      {s.primary && ' (primary)'}
                      {s.basis && <em> — {s.basis}</em>}
                    </span>
                  ))}
                </dd>

                <dt>Recorded</dt>
                <dd>
                  {song.recording.map((r, i) => (
                    <span key={i} className="session">
                      {r.date} · {studioOf(r.studio)}
                      {r.room && `, ${r.room}`} · {r.activity}
                      {r.takes && ` · takes ${r.takes}`}
                      {r.notes && <em> — {r.notes}</em>}
                    </span>
                  ))}
                </dd>

                <dt>Played by</dt>
                <dd>
                  {song.personnel.map((p, i) => (
                    <span key={i} className="credit">
                      {nameOf(p.person)}: {p.instruments.map(instrumentOf).join(', ')}
                      {p.master && <em> (on the {p.master} master)</em>}
                    </span>
                  ))}
                </dd>
              </dl>

              {song.notes && <p className="note">{song.notes}</p>}
              <Citations song={song} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

export default function ReleaseView() {
  const { releaseId } = useParams();
  const { releases } = useCatalogue();
  const nameOf = usePeople();
  const tally = useBeatleTally();

  const release = releases.find((r) => r.id === releaseId);
  if (!release) {
    return (
      <div className="page">
        <p className="notice">
          No release “{releaseId}”. <Link to="/">Back to the chronology</Link>.
        </p>
      </div>
    );
  }

  const { rollups } = release;
  const sides = [...new Set(release.tracks.map((t) => t.side))];

  return (
    <div className="page">
      <Link to="/" className="back">
        ← chronology
      </Link>

      <header className="release-header">
        <motion.span layoutId={`sleeve-${release.id}`} className="sleeve large" data-type={release.type}>
          {artworkUrl(release) ? (
            <img src={artworkUrl(release)!} alt="" />
          ) : (
            <span className="sleeve-placeholder">{release.type}</span>
          )}
        </motion.span>

        <div>
          <h1>{release.title}</h1>
          <p className="release-sub">
            {release.label} {release.catalogueNumber} · {release.releaseDate.value}
            {release.stereoReleaseDate && ` (stereo ${release.stereoReleaseDate.value})`}
          </p>
          <p className="tally">
            {tally(rollups.primaryWriters)
              .map(([person, n]) => `${nameOf(person)} ${n}`)
              .join(' · ')}
            {rollups.coverCount > 0 && ` · ${rollups.coverCount} covers`}
          </p>
          {rollups.recordingSpan && (
            <p className="tally">
              recorded {rollups.recordingSpan.first} – {rollups.recordingSpan.last}
            </p>
          )}
          {rollups.guests.length > 0 && <p className="tally">guests: {rollups.guests.map(nameOf).join(', ')}</p>}
        </div>
      </header>

      {release.notes && <p className="note release-note">{release.notes}</p>}

      {sides.map((side) => (
        <section key={side ?? 'all'}>
          {side && <h2 className="side">Side {side}</h2>}
          <ol className="tracks">
            {release.tracks
              .filter((t) => t.side === side)
              .sort((a, b) => a.position - b.position)
              .map((t) => (
                <TrackRow key={`${t.side}-${t.position}`} {...t} />
              ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
