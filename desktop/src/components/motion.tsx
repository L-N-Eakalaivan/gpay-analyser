import { useEffect, useState, type ReactNode } from 'react';
import {
  motion,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  type Variants,
} from 'framer-motion';

/**
 * Soft page-to-page transition. The new page mounts immediately and fades in —
 * there is no exit-wait handshake, so navigation never stalls when the window is
 * occluded and animation frames are throttled.
 */
export function PageTransition({ pageKey, children }: { pageKey: string; children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      key={pageKey}
      initial={reduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
      className="grid min-w-0 grid-cols-1 content-start gap-[18px]"
    >
      {children}
    </motion.div>
  );
}

const listVariants: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.045, delayChildren: 0.02 } },
};

const itemVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] } },
};

/** Staggered entrance for a small group (metric cards, statement cards). */
export function Stagger({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className={className}
      variants={reduced ? undefined : listVariants}
      initial={reduced ? false : 'hidden'}
      animate="show"
    >
      {children}
    </motion.div>
  );
}

export function StaggerItem({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion();
  return (
    <motion.div className={className} variants={reduced ? undefined : itemVariants}>
      {children}
    </motion.div>
  );
}

/** Counts up to `value` once. Numeric formatting stays with the caller. */
export function AnimatedNumber({
  value,
  format,
  className,
  duration = 0.7,
}: {
  value: number;
  format: (n: number) => string;
  className?: string;
  duration?: number;
}) {
  const reduced = useReducedMotion();
  const spring = useSpring(0, { stiffness: 90, damping: 22, mass: 0.6, duration });
  const [text, setText] = useState(() => format(reduced ? value : 0));

  useEffect(() => {
    if (reduced || document.hidden) {
      setText(format(value));
      return;
    }
    spring.set(value);
    // Safety net: if frames are throttled (occluded window) the spring may never
    // report, so snap to the true value instead of leaving a stale number up.
    const snap = window.setTimeout(() => setText(format(value)), 900);
    return () => window.clearTimeout(snap);
  }, [value, spring, reduced, format]);

  useMotionValueEvent(spring, 'change', (latest) => {
    if (!reduced) setText(format(latest));
  });

  return (
    <span className={className} aria-label={format(value)}>
      {text}
    </span>
  );
}

/** Fade-slide a single element in when it mounts (bulk bars, inline notices). */
export function PopIn({ children, className }: { children: ReactNode; className?: string }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduced ? false : { opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 1 } : { opacity: 0, y: 8, scale: 0.98 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
