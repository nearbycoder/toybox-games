// Teach by playing: short tips that react to what the player just did, shown
// the first time each idea comes up.

import type { Ev } from '../locks/types';
import type { MechDef } from '../locks/mech';

export interface Tip {
  id: string;
  text: string;
}

/** A tip to show when a stage starts. */
export function startTip(lockId: string, def: MechDef, stageIdx: number, touch: boolean): Tip | null {
  const tap = touch ? 'Tap' : 'Click';
  if (lockId === 'bakery') return { id: 'pins-start', text: `${tap} a pin to lift it with the pick. One pin is binding: find it.` };
  if (lockId === 'mailbox') return { id: 'wafer-start', text: 'Each wafer hangs down by its stripes. Slide the rake so a tooth with the same stripes sits under it, then Rake!' };
  if (lockId === 'cafe') return { id: 'spool-start', text: 'This lock has a blue spool pin. When the plug kicks back, lift that same pin once more.' };
  if (lockId === 'seachest') return { id: 'lever-start', text: 'Slide the white stump right through every lever. A red dot on a lever button means that lever blocks the next step: lift or lower it.' };
  if (lockId === 'museum') return { id: 'lever-false', text: 'Careful: one lever has a false gate that leads nowhere.' };
  if (lockId === 'cellar') return { id: 'lever-double', text: 'Double throw: halfway along, the levers need setting again.' };
  if (lockId === 'kayak') return { id: 'disc-start', text: 'Turn each disc until its gate is at the top, under the white marks.' };
  if (lockId === 'tackle') return { id: 'disc-link', text: 'The arc means linked: turning the yellow disc turns the orange one too.' };
  if (lockId === 'greenhouse') return { id: 'disc-rev', text: '⇄ is a gear: the linked disc turns the other way.' };
  if (lockId === 'ferry') return { id: 'disc-cw', text: '↻ is a ratchet: it only drags when turned clockwise.' };
  if (lockId === 'toysafe') return { id: 'dial-start', text: 'The dial drags the wheels. Bring the back wheel to its gate first, then reverse for the next. Par counts spins: each change of direction.' };
  if (lockId === 'office') return { id: 'dial-cam', text: 'This safe has a cam (brass). Finish with its notch at the top too.' };
  if (lockId === 'deposit' || lockId === 'cabinet') return null;
  if (stageIdx > 0) return { id: `stage-${lockId}-${stageIdx}`, text: `Next mechanism: ${famName(def)}.` };
  return null;
}

export function famName(def: MechDef): string {
  return { pins: 'pin tumbler', wafer: 'wafer lock', lever: 'lever lock', disc: 'disc detainer', dial: 'combination dial' }[def.family];
}

/** A tip reacting to events, the first time each happens. */
export function eventTip(def: MechDef, ev: Ev[]): Tip | null {
  const has = (t: string) => ev.some((e) => e.type === t);
  if (def.family === 'pins') {
    if (has('overset')) return { id: 'pins-overset', text: 'Oops, that pin was already set and got pushed too far. Release tension to drop them all.' };
    if (has('falseSet')) return { id: 'pins-falseset', text: 'The plug kicked back: a spool! Lift the same pin once more.' };
    if (has('set')) return { id: 'pins-set', text: 'Click! Set at the shear line. Now find the next binding pin.' };
    if (has('hold')) return { id: 'pins-hold', text: 'It stayed up: that pin is binding. Keep lifting it.' };
    if (has('spring')) return { id: 'pins-spring', text: "Boing! That one isn't binding. Try another pin." };
  }
  if (def.family === 'wafer') {
    if (has('knock')) return { id: 'wafer-knock', text: 'Too tall! A taller tooth pushes a set wafer out. Order matters.' };
    if (has('miss')) return { id: 'wafer-miss', text: 'Wrong height: those wafers fell back. Match the stripes.' };
    if (has('caught')) return { id: 'wafer-caught', text: 'Caught level! Set wafers stay put while the rake keeps clear of them.' };
  }
  if (def.family === 'lever') {
    if (has('boltBlocked')) return { id: 'lever-blocked', text: 'Blocked: the flashing lever is in the way. Lift or lower it.' };
  }
  if (def.family === 'dial') {
    if (has('pickup')) return { id: 'dial-pickup', text: 'Click: the next wheel got caught and now turns too.' };
  }
  return null;
}
