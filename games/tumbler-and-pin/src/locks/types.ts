// Shared shapes for the five lock families. Logic modules are pure and run in
// node too (tools/verify.ts), so they import with explicit .ts extensions.

export type Family = 'pins' | 'wafer' | 'lever' | 'disc' | 'dial';

/** Something that happened during one action; views animate it, sounds play it. */
export interface Ev {
  type: string;
  i?: number;
  j?: number;
  d?: number;
  list?: number[];
}

export interface Step<S> {
  s: S;
  ev: Ev[];
  /** Counts toward the move total. */
  counted: boolean;
}
