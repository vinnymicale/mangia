/**
 * A control on a planned entry. With a mouse it shows when the entry is pointed
 * at or has the focus, so that a full week reads as food. A finger cannot point,
 * so there it is always in view.
 */
export const QUIET =
  'transition-opacity pointer-fine:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
