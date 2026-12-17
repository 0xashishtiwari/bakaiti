import type { Transition, Variants } from "framer-motion";

/**
 * Shared micro-motion presets. Durations stay in the 150–300ms band and
 * transforms are small (≤10px / scale pops) so motion reads as feedback,
 * not choreography. `MotionConfig reducedMotion="user"` (motion-root)
 * disables transform/layout animation for reduced-motion users globally.
 */

/** Gentle rise-and-fade for panels, banners and empty/error states. */
export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 8 },
  show: { opacity: 1, y: 0, transition: { duration: 0.24, ease: "easeOut" } },
};

/** Parent that staggers `staggerItem` children on mount. */
export const staggerParent: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05 } },
};

export const staggerItem: Variants = fadeUp;

/** Snappy spring for icon pops (like hearts, active-nav icons). */
export const popSpring: Transition = { type: "spring", stiffness: 550, damping: 22 };

/** Softer spring for pills/sliding indicators. */
export const slideSpring: Transition = { type: "spring", stiffness: 500, damping: 42, mass: 0.6 };
