import { Link, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';

import { CatalogueProvider } from './catalogue';
import { usePageProgress, useScrollDirection } from './hooks/scroll';

function Chrome() {
  const progress = usePageProgress();
  const direction = useScrollDirection();

  return (
    <>
      <motion.header
        className="chrome"
        animate={{ y: direction === 'down' ? '-100%' : '0%' }}
        transition={{ type: 'spring', stiffness: 320, damping: 34 }}
      >
        <Link to="/" className="wordmark">
          fabfourmat
        </Link>
        <span className="chrome-note">1962–1970 · written, recorded, released</span>
      </motion.header>
      <motion.div className="progress" style={{ scaleX: progress }} aria-hidden />
    </>
  );
}

export default function App() {
  const location = useLocation();

  return (
    <CatalogueProvider>
      <Chrome />
      <main>
        {/* Route transitions. mode="wait" keeps the two views from overlapping while
            we have no design; a crossfade or shared-element handoff can replace it. */}
        <AnimatePresence mode="wait">
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>
    </CatalogueProvider>
  );
}
