import type { ShelfDef } from '../types';

// Shelf 1 starts with the tutorial puzzle. Its top row is full, so the
// first move is obvious. Sizes: six 5x5, five 8x8, four 10x10, ordered
// roughly by line-logic rounds so difficulty rises through the shelf. The one
// exception is the Birdhouse, an easy 8x8 placed fourth (see its note).
const shelf: ShelfDef = {
  id: 'garden',
  name: 'Garden',
  accent: 'g',
  puzzles: [
    {
      id: 'garden-01',
      name: 'Tulip',
      art: [
        'rrrrr',
        'rrrrr',
        '.rrr.',
        '..g..',
        '.ggg.',
      ],
    },
    {
      id: 'garden-02',
      name: 'Sprout',
      // No line is settled from the start: the first moves are overlaps and
      // single crossing cells (playtest: the old Sprout fell to five clue taps).
      art: [
        'll.l.',
        '.lgll',
        '..g..',
        '..g..',
        '.uuu.',
      ],
    },
    {
      id: 'garden-03',
      name: 'Mushroom',
      // Spotted cap (the spots are gaps) on a thick stem: a different shape
      // and clue set from the Tulip (playtest: the old one felt like a rerun).
      art: [
        '.rrr.',
        'r.r.r',
        'rrrrr',
        '.tt..',
        '.tt..',
      ],
    },
    {
      id: 'garden-08',
      name: 'Birdhouse',
      // Fourth, ahead of the last 5x5s: an easy 8x8, so the Daily (opens
      // after four solves) isn't the first big grid (playtest round 4). Its
      // 6-in-8 rows open with overlaps, building on the Sprout (round 5: the
      // Apple's full rows felt like extra clicking).
      art: [
        '...rr...',
        '..rrrr..',
        '.rrrrrr.',
        'rrrrrrrr',
        '.tttttt.',
        '.ttkktt.',
        '.ttkktt.',
        '...uu...',
      ],
    },
    {
      id: 'garden-04',
      name: 'Carrot',
      art: [
        'g.g.g',
        '.ggg.',
        '.ooo.',
        '.ooo.',
        '..o..',
      ],
    },
    {
      id: 'garden-05',
      name: 'Strawberry',
      art: [
        '.ggg.',
        'rrgrr',
        'ryrry',
        '.rrr.',
        '..r..',
      ],
    },
    {
      id: 'garden-06',
      name: 'Leaf',
      art: [
        '..ggg',
        '.gglg',
        'gglgg',
        'glgg.',
        'l....',
      ],
    },
    {
      id: 'garden-07',
      name: 'Apple',
      art: [
        '....ug..',
        '...ugg..',
        '.rrurrr.',
        'rrrrrrwr',
        'rrrrrrwr',
        'rrrrrrrr',
        '.rrrrrr.',
        '..rrrr..',
      ],
    },
    {
      id: 'garden-09',
      name: 'Ladybug',
      art: [
        '..k..k..',
        '...kk...',
        '..rkkr..',
        'rkrkkrkr',
        'rrrkkrrr',
        'rkrkkrkr',
        '.rrkkrr.',
        '...kk...',
      ],
    },
    {
      id: 'garden-10',
      name: 'Bee',
      art: [
        '.k....k.',
        '..kkkk..',
        'c.yyyy.c',
        'cckkkkcc',
        '.cyyyyc.',
        '...kk...',
        '..yyyy..',
        '...kk...',
      ],
    },
    {
      id: 'garden-11',
      name: 'Worm',
      art: [
        '....mmm.',
        '...mmmkm',
        '...mmmmm',
        '....mm..',
        '...mm...',
        '.mmm....',
        '...m....',
        'uuuuuuuu',
      ],
    },
    {
      id: 'garden-12',
      name: 'Snail',
      art: [
        '........k.',
        '..oooo.k.l',
        '.ouuuuo.ll',
        'ouoouuo.ll',
        'ouuouuolll',
        'ouoooollll',
        '.oooo.llll',
        '.lllllllll',
        'lllllllll.',
        '..........',
      ],
    },
    {
      id: 'garden-13',
      name: 'Butterfly',
      art: [
        '.kk....kk.',
        '...k..k...',
        'pp..kk..pp',
        'pyppkkppyp',
        'ppppkkpppp',
        '.pppkkppp.',
        '..ppkkpp..',
        '.pmpkkpmp.',
        '.pppkkppp.',
        '..pp..pp..',
      ],
    },
    {
      id: 'garden-14',
      name: 'Sunflower',
      art: [
        '..y.yy.y..',
        '.yyyyyyyy.',
        '.yyuuuuyy.',
        'yyuuuuuuyy',
        'yyuuuuuuyy',
        '.yyuuuuyy.',
        '.y..yy..y.',
        '..y.gg.y..',
        '.gg.gg.gg.',
        '...gggg...',
      ],
    },
    {
      id: 'garden-15',
      name: 'Watering Can',
      art: [
        '....bbbb..',
        '...b....b.',
        'a..b.....b',
        'aa.bbbbbbb',
        '.bbbbnnbbb',
        '..bbbnnbbb',
        '...bbbbbb.',
        '...bbbbbb.',
        '...bbbbbb.',
        '....nnnnn.',
      ],
    },
  ],
};

export default shelf;
