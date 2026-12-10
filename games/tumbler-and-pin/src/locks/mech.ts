// One interface over the five lock families, for the session, the hints and
// the verifier.

import type { Step } from './types.ts';
import { applyPins, initPins, parPins, pinsOpen, solvePins, type PinsDef, type PinsState, type PinsAction } from './pins.ts';
import { applyWafer, initWafer, solveWafer, waferOpen, type WaferDef, type WaferState, type WaferAction } from './wafer.ts';
import { applyLever, initLever, leverOpen, solveLever, type LeverDef, type LeverState, type LeverAction } from './lever.ts';
import { applyDisc, discOpen, initDisc, solveDisc, type DiscDef, type DiscState, type DiscAction } from './disc.ts';
import { applyDial, dialOpen, initDial, solveDial, spins, type DialDef, type DialState, type DialAction } from './dial.ts';

export type MechDef = PinsDef | WaferDef | LeverDef | DiscDef | DialDef;
export type MechState = PinsState | WaferState | LeverState | DiscState | DialState;
export type MechAction = PinsAction | WaferAction | LeverAction | DiscAction | DialAction;

export function initMech(def: MechDef): MechState {
  switch (def.family) {
    case 'pins':
      return initPins(def);
    case 'wafer':
      return initWafer(def);
    case 'lever':
      return initLever(def);
    case 'disc':
      return initDisc(def);
    case 'dial':
      return initDial(def);
  }
}

export function applyMech(def: MechDef, s: MechState, a: MechAction): Step<MechState> {
  switch (def.family) {
    case 'pins':
      return applyPins(def, s as PinsState, a as PinsAction);
    case 'wafer':
      return applyWafer(def, s as WaferState, a as WaferAction);
    case 'lever':
      return applyLever(def, s as LeverState, a as LeverAction);
    case 'disc':
      return applyDisc(def, s as DiscState, a as DiscAction);
    case 'dial':
      return applyDial(def, s as DialState, a as DialAction);
  }
}

export function mechOpen(def: MechDef, s: MechState): boolean {
  switch (def.family) {
    case 'pins':
      return pinsOpen(def, s as PinsState);
    case 'wafer':
      return waferOpen(def, s as WaferState);
    case 'lever':
      return leverOpen(def, s as LeverState);
    case 'disc':
      return discOpen(def, s as DiscState);
    case 'dial':
      return dialOpen(def, s as DialState);
  }
}

/** Optimal remaining actions from s (null if stuck for good). */
export function solveMech(def: MechDef, s: MechState): MechAction[] | null {
  switch (def.family) {
    case 'pins':
      return solvePins(def, s as PinsState);
    case 'wafer':
      return solveWafer(def, s as WaferState);
    case 'lever':
      return solveLever(def, s as LeverState);
    case 'disc':
      return solveDisc(def, s as DiscState);
    case 'dial':
      return solveDial(def, s as DialState);
  }
}

/** Moves for three stars. */
export function parMech(def: MechDef): number {
  if (def.family === 'pins') return parPins(def);
  const sol = solveMech(def, initMech(def));
  if (!sol) return 0;
  if (def.family === 'dial') return spins(sol as DialAction[]);
  return sol.length;
}

/** What the move counter calls a move. */
export function moveWord(def: MechDef): string {
  switch (def.family) {
    case 'pins':
      return 'lifts';
    case 'wafer':
      return 'passes';
    case 'dial':
      return 'spins';
    default:
      return 'moves';
  }
}
