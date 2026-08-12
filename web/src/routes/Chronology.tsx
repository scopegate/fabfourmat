import { Link } from 'react-router-dom';
import { motion } from 'motion/react';

import { artworkUrl, useBeatleTally, useCatalogue, usePeople } from '../catalogue';

// The primary visualisation layer: releases in chronological order. Everything here is
// placeholder markup - the point is that the data shape drives it.

export default function Chronology() {
  const { releases, totals } = useCatalogue();
  const nameOf = usePeople();
  const tally = useBeatleTally();

  return (
    <div className="page">
      <section className="lede">
        {/* Carries the wordmark now that there is no chrome bar - otherwise this view has
            no way back to the timeline. */}
        <Link to="/" className="wordmark">
          fabfourmat
        </Link>
        <h1>The Beatles, release by release</h1>
        <p>
          {totals.releases} releases, {totals.songs} songs, {totals.covers} of them covers.{' '}
          {totals.window.first} to {totals.window.last}.
        </p>
      </section>

      <ol className="chronology">
        {releases.map((release, i) => (
          <motion.li
            key={release.id}
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '0px 0px -15% 0px' }}
            transition={{ duration: 0.4, delay: Math.min(i * 0.05, 0.3), ease: [0.22, 1, 0.36, 1] }}
          >
            <Link to={`/release/${release.id}`} className="release-card">
              {/* layoutId hands this block over to the detail view as a shared element. */}
              <motion.span layoutId={`sleeve-${release.id}`} className="sleeve" data-type={release.type}>
                {artworkUrl(release) ? (
                  <img src={artworkUrl(release)!} alt="" />
                ) : (
                  <span className="sleeve-placeholder">{release.type}</span>
                )}
              </motion.span>

              <span className="release-meta">
                <time dateTime={release.releaseDate.value ?? undefined}>{release.releaseDate.value}</time>
                <strong>{release.title}</strong>
                <span className="tally">
                  {tally(release.rollups.primaryWriters)
                    .map(([person, n]) => `${nameOf(person)} ${n}`)
                    .join(' · ')}
                  {release.rollups.coverCount > 0 && ` · ${release.rollups.coverCount} covers`}
                </span>
              </span>
            </Link>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}
