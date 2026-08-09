import { useRef, useState, type RefObject } from 'react';
import { useMotionValueEvent, useScroll, useSpring, type MotionValue } from 'motion/react';

// Scroll primitives for the visualiser. All of these read scroll rather than taking it
// over: they run off the browser's own scrolling, so momentum, rubber-banding and the
// address-bar collapse on iOS all behave natively. See the note in CLAUDE.md about why
// we are not reaching for a scroll-hijacking library.

/** Whole-page progress, 0 to 1, spring-smoothed so bars driven by it don't judder. */
export function usePageProgress(): MotionValue<number> {
  const { scrollYProgress } = useScroll();
  return useSpring(scrollYProgress, { stiffness: 120, damping: 30, restDelta: 0.001 });
}

/**
 * Progress of one element through the viewport, for scroll-linked sections.
 * 0 as its top enters the bottom of the viewport, 1 as its bottom leaves the top.
 */
export function useElementProgress(ref: RefObject<HTMLElement | null>): MotionValue<number> {
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] });
  return scrollYProgress;
}

/**
 * Scroll direction with a dead zone, for chrome that hides on the way down and returns on
 * the way up. The threshold matters on touch: without it, the smallest drag flickers the
 * header, and iOS rubber-banding at the extremes reports direction changes that no user
 * intended.
 */
export function useScrollDirection(threshold = 12): 'up' | 'down' {
  const { scrollY } = useScroll();
  const [direction, setDirection] = useState<'up' | 'down'>('up');
  const last = useRef(0);

  useMotionValueEvent(scrollY, 'change', (y) => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    if (y < 0 || y > max) return; // rubber-band overscroll, not a real move
    if (Math.abs(y - last.current) < threshold) return;
    setDirection(y > last.current ? 'down' : 'up');
    last.current = y;
  });

  return direction;
}
