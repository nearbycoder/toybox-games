// Written by tools/design.ts --emit from the jigs in tools/specs.ts: the
// best-scoring cut of each jig, frozen here. tools/check.ts re-proves them.
import type { PuzzleDef } from '../logic/puzzle.ts';

export const CUT: Record<string, PuzzleDef> = {
  b4: { id: 'b4', name: 'Bent Bricks', key: 'k', layers: ['#####/#bbk#/#caa#', '#####/#cbk#/#cak#'] },
  b5: { id: 'b5', name: 'Pocket', key: 'k', layers: ['#####/#bbd#/#bdd#/#akk#', '#####/#acd#/#acc#/#a.k#'] },
  b6: { id: 'b6', name: 'Gatehouse', key: 'k', layers: ['#bad#/#aad#/#acd#', '#bcc#/#bck#/#acd#', '#####/#kkk#/#####'] },
  b7: { id: 'b7', name: 'Dovetail', key: 'k', layers: ['#bbd#/#bcc#/#bba#', '#kcd#/#kcd#/#kaa#'] },
  j1: { id: 'j1', name: 'Tunnel', key: 'k', layers: ['#cce#/#cee#/#kkk#', '#aae#/#cdd#/#kbd#', '##a##/##b##/##b##'] },
  j2: { id: 'j2', name: 'Stairs', key: 'k', layers: ['#ddaa#/#edbb#/#ddcb#', '#ffa.#/#eec.#/#ecc.#', '#kf..#/#kf..#/#kk..#'] },
  j3: { id: 'j3', name: 'Lid Box', key: 'k', layers: ['#ddc#/#dec#/#dff#', '#bbb#/#eec#/#dff#', '#a#b#/#akk#/#a#k#'] },
  j4: { id: 'j4', name: 'Capped Cube', key: 'k', layers: ['ddc/edd/abb', 'kkc/eec/aeb', 'k#c/###/a#b'] },
  j5: { id: 'j5', name: 'Back Door', key: 'k', layers: ['##.##/#edd#/#fff#/#efk#', '#####/#ecd#/#ecd#/#ekk#', '#####/#ccb#/#aab#/#a#b#'] },
  j6: { id: 'j6', name: 'Crossbeam', key: 'k', layers: ['#bbc#/#eec#/#ecc#', '#baa#/#eea#/#dkk#', '##a##/#daa#/#dkk#'] },
  j7: { id: 'j7', name: 'Two Posts', key: 'k', layers: ['#geeaa#/#g#e#c#/#ggdcc#', '#feeaa#/#g#d#c#/#ffdkk#', '#f#b#a#/#fbbbc#/#fbddk#'] },
  t1: { id: 't1', name: 'Chimney', key: 'k', layers: ['#ccb#/#cbb#', '#ddb#/#cda#', '#eea#/#eda#', '#k#a#/#kka#'] },
  t2: { id: 't2', name: 'Belfry', key: 'k', layers: ['#eed#/#ced#/#ccd#', '#kkd#/#ggf#/#c#d#', '#gka#/#gkf#/#cff#', '#baa#/#b#a#/#bbb#'] },
  t3: { id: 't3', name: 'Lantern', key: 'k', layers: ['#efg#/#eeg#/#deg#', '#ffg#/#dff#/#ddg#', '#bbk#/#bcc#/#bcc#', '#aak#/#bak#/#####'] },
  t4: { id: 't4', name: 'Keep', key: 'k', layers: ['#####/#gee#/#gfe#/#gke#', '#####/#g#e#/#ffd#/#gkd#', '#####/#cdd#/#ccd#/#ckk#', '#####/#bbb#/#baa#/##a##'] },
  t5: { id: 't5', name: 'Spire', key: 'k', layers: ['#egga#/#hhga#/#hgga#', '#eeea#/#ebbb#/#fffb#', '#.kk.#/#.bd.#/#.dd.#', '#.ck.#/#.cc.#/#....#'] },
  t6: { id: 't6', name: 'Arches', key: 'k', layers: ['#a.b#/#a.b#/#a.b#', '#aab#/#ccc#/#ggb#', '#edd#/#fgc#/#fgk#', '#e#d#/#ekk#/#f#k#'] },
  t7: { id: 't7', name: 'Watchtower', key: 'k', layers: ['#eei#/#efi#/#bbb#', '#dgi#/#ffh#/#a#h#', '#dgh#/#dgh#/#agg#', '#dcc#/#k#c#/#aac#', '#####/#kkk#/#####'] },
  m1: { id: 'm1', name: 'Vault', key: 'k', layers: ['######/#cbaa#/#ccgk#/#ddgk#', '###.##/#bbba#/#cffk#/#dfgk#', '######/#eeaa#/#eeff#/##gg##'] },
  m2: { id: 'm2', name: 'Strongbox', key: 'k', layers: ['#ffee#/#hffe#/#hgee#', '#fdda#/#ggdd#/#hgbc#', '#kkaa#/#k##c#/#bbbc#'] },
  m3: { id: 'm3', name: 'Safe', key: 'k', layers: ['######/#eghh#/#kggh#/#kkhh#', '######/#eecc#/#ebfa#/##ff##', '######/#dddc#/#ebaa#/#bbaa#'] },
  m4: { id: 'm4', name: 'Bell Tower', key: 'k', layers: ['#akc#/#abb#/#abc#', '#dkc#/#dkc#/#a#c#', '#ggg#/#dhh#/#aii#', '#fjj#/#d#h#/#eii#', '#fjj#/#ffh#/#eee#'] },
  m5: { id: 'm5', name: 'Treasury', key: 'k', layers: ['#ccce#/#fffg#/#fjjg#/#kjia#', '#ccee#/#b##g#/#fiih#/#kjia#', '#bbee#/#bddg#/#ddhh#/#kaaa#'] },
  m6: { id: 'm6', name: 'Citadel', key: 'k', layers: ['#ddee#/#ffgg#/#fggh#', '#cdee#/#ddhh#/#aagh#', '#ccce#/#bbii#/#aaih#', '#b##k#/#bbkk#/#a##k#'] },
  m7: { id: 'm7', name: 'Grand Lock', key: 'k', layers: ['#jjjg#/#hhhh#/#kkkg#', '#jjjg#/#i##g#/#iikg#', '#ifff#/#ieeg#/#decc#', '#defc#/#deec#/#d##c#', '#d##a#/#dbaa#/#bbba#'] },
};
