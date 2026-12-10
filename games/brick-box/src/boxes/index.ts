import type { BoxDef } from '../logic/types.ts';
import { RED } from './red.ts';
import { BLUE } from './blue.ts';
import { GOLD } from './gold.ts';

export const BOXES: BoxDef[] = [RED, BLUE, GOLD];
export const boxById = (id: string) => BOXES.find((b) => b.id === id);
