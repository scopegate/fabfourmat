import { Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';

import { CatalogueProvider } from './catalogue';
import { usePageProgress } from './hooks/scroll';

// No site header: the plot is the page, and a fixed bar across the top of it was a band of
// chrome competing with the chart for the first thing you look at. Each view carries the
// wordmark in its own lede instead. The scroll progress line stays - it is a hairline, and
// it is the only thing telling you how much chart is left.
function Progress() {
  const progress = usePageProgress();
  return <motion.div className="progress" style={{ scaleX: progress }} aria-hidden />;
}

export default function App() {
  const location = useLocation();

  return (
    <CatalogueProvider>
      <Progress />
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
