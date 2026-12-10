import { h, button } from './dom.ts';
import { icon } from './icons.ts';
import { DEFS, TRACKS, SCULPTURES, scoopCount, chainChance, helperInterval, magnetNeed, type Track } from '../sim/econ.ts';
import type { Game } from '../sim/game.ts';

export function fmt(n: number): string {
  if (n < 10000) return Math.floor(n).toLocaleString('en-US');
  if (n < 1e6) return (n / 1000).toFixed(n < 1e5 ? 1 : 0).replace(/\.0$/, '') + 'k';
  return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
}

const STAT: Record<Track, (lv: number) => string> = {
  scoop: (lv) => `${scoopCount(lv)} bricks`,
  helpers: (lv) => (lv === 1 ? '1 robot' : `${lv} robots`),
  chain: (lv) => (lv ? `${Math.round(chainChance(lv) * 100)}% chance` : 'spreads'),
  magnet: (lv) => (lv ? `Lv ${lv}` : 'big grabs'),
  turbo: (lv) => `${(2 / helperInterval(lv)).toFixed(1)}×`,
};

interface Card {
  el: HTMLButtonElement;
  stat: HTMLElement;
  price: HTMLElement;
  pips: HTMLElement;
  state: string;
}

/**
 * The play HUD: coins, the sculpture's progress, the shop, the magnet gauge,
 * the golden balloon and short tips. Updates only what changed.
 */
export class Hud {
  readonly el: HTMLElement;
  readonly coinsEl: HTMLElement;
  readonly coinIcon: HTMLElement;
  private coinsVal: HTMLElement;
  private nameEl: HTMLElement;
  private barFill: HTMLElement;
  private pctEl: HTMLElement;
  private foundEl: HTMLElement;
  readonly shop: HTMLElement;
  private cards = new Map<Track, Card>();
  readonly magnet: HTMLElement;
  private magnetRing: SVGCircleElement;
  readonly balloon: HTMLButtonElement;
  private goldenBadge: HTMLElement;
  private goldenFill: HTMLElement;
  private tipEl: HTMLElement;
  private tipTimer = 0;
  readonly finger: HTMLElement;
  private shown = 0;
  private lastKey = '';
  onBuy: (t: Track) => void = () => {};
  onMenu: () => void = () => {};
  onBalloon: () => void = () => {};

  constructor() {
    this.coinsVal = h('span.val', {}, '0');
    this.coinIcon = h('span.coinic', {}, icon('coin'));
    this.coinsEl = h('div.coins', { 'aria-label': 'Coins' }, this.coinIcon, this.coinsVal);
    this.nameEl = h('span.name', {}, '');
    this.pctEl = h('span.pct', {}, '0%');
    this.barFill = h('span.fill');
    const bar = h('div.bar', {}, this.barFill);
    const prog = h('div.prog', {}, h('div.label', {}, this.nameEl, this.pctEl), bar);
    this.foundEl = h('span', {}, '0/6');
    const found = h('div.found', { title: 'Treasures found' }, icon('treasure'), this.foundEl);
    const menu = button('round.menu', icon('menu'), () => this.onMenu(), { 'aria-label': 'Menu' });
    const top = h('div.top', {}, menu, h('div.mid', {}, this.coinsEl, prog), found);

    this.shop = h('div.shop', { role: 'toolbar', 'aria-label': 'Upgrades' });
    TRACKS.forEach((t, i) => {
      const stat = h('span.stat', {}, '');
      const price = h('span.price', {}, '');
      const pips = h('span.pips', {}, '');
      const el = button(
        `card.t-${t}`,
        [h('span.icw', {}, icon(t)), h('span.txt', {}, h('span.nm', {}, DEFS[t].name), stat), h('span.buy', {}, pips, price), h('span.key', {}, String(i + 1))],
        () => this.onBuy(t),
        { 'data-track': t },
      );
      this.cards.set(t, { el, stat, price, pips, state: '' });
      this.shop.append(el);
    });

    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.classList.add('ring');
    const bg = document.createElementNS(ns, 'circle');
    bg.setAttribute('cx', '24');
    bg.setAttribute('cy', '24');
    bg.setAttribute('r', '20');
    bg.setAttribute('class', 'bg');
    this.magnetRing = document.createElementNS(ns, 'circle');
    this.magnetRing.setAttribute('cx', '24');
    this.magnetRing.setAttribute('cy', '24');
    this.magnetRing.setAttribute('r', '20');
    this.magnetRing.setAttribute('class', 'fg');
    svg.append(bg, this.magnetRing);
    this.magnet = h('div.magnet', { 'aria-label': 'Magnet charge' }, svg, h('span.mi', {}, icon('magnet')), h('span.ready', {}, 'Tap!'));

    this.balloon = button('balloon', icon('balloon'), () => this.onBalloon(), { 'aria-label': 'Golden balloon: tap for a golden scoop' });
    this.goldenFill = h('span.gfill');
    this.goldenBadge = h('div.golden', {}, h('span.gtxt', {}, 'Golden scoop! 2× bricks, 3× coins'), h('span.gbar', {}, this.goldenFill));
    this.tipEl = h('div.tip', { role: 'status', 'aria-live': 'polite' });
    this.finger = h('div.finger', { 'aria-hidden': 'true' }, icon('hand'), h('span', {}, 'Tap or hold to pop bricks'));
    this.el = h('div.hud', {}, top, this.magnet, this.goldenBadge, this.tipEl, this.finger, this.balloon, this.shop);
  }

  tip(text: string, ms = 2800) {
    this.tipEl.textContent = text;
    this.tipEl.classList.add('on');
    window.clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => this.tipEl.classList.remove('on'), ms);
  }

  /** Bump the coin counter (coins arrived). */
  pulseCoins() {
    this.coinsEl.classList.remove('pulse');
    void this.coinsEl.offsetWidth;
    this.coinsEl.classList.add('pulse');
  }

  cardRect(t: Track): DOMRect {
    return this.cards.get(t)!.el.getBoundingClientRect();
  }

  flashCard(t: Track) {
    const c = this.cards.get(t)!.el;
    c.classList.remove('bought');
    void c.offsetWidth;
    c.classList.add('bought');
  }

  /** Per frame: cheap, only touches the DOM when something changed. */
  update(g: Game, dt: number, shownCoins: number, encore: boolean) {
    // Counting coins up smoothly.
    const want = shownCoins;
    if (Math.abs(this.shown - want) < 1) this.shown = want;
    else this.shown += (want - this.shown) * Math.min(1, dt * 10);
    const ct = fmt(this.shown);
    if (this.coinsVal.textContent !== ct) this.coinsVal.textContent = ct;

    const info = SCULPTURES[g.sculpture];
    if (this.nameEl.textContent !== info.name) this.nameEl.textContent = info.name;
    const pct = Math.floor(g.progress * 100);
    const pt = `${pct}%`;
    if (this.pctEl.textContent !== pt) {
      this.pctEl.textContent = pt;
      this.barFill.style.transform = `scaleX(${g.progress})`;
    }
    const ft = `${g.found}/${SCULPTURES.length}`;
    if (this.foundEl.textContent !== ft) this.foundEl.textContent = ft;

    // Shop cards.
    for (const t of TRACKS) {
      const c = this.cards.get(t)!;
      const lv = g.levels[t];
      const max = lv >= DEFS[t].max;
      const vis = g.visible(t) || encore;
      const price = g.price(t);
      const can = g.canBuy(t);
      const needsHelper = t === 'turbo' && g.levels.helpers === 0;
      const state = !vis ? 'locked' : max ? 'max' : can ? 'can' : 'cant';
      const key = `${state}|${lv}|${price}|${needsHelper}`;
      if (c.state === key) continue;
      c.state = key;
      c.el.className = `card t-${t} ${state}`;
      c.el.disabled = state === 'locked' || state === 'max';
      if (state === 'locked') {
        c.stat.textContent = DEFS[t].unlockAt === g.sculpture + 1 ? 'next up' : 'later';
        c.price.textContent = '';
        c.pips.replaceChildren(icon('lock'));
        c.el.setAttribute('aria-label', `${DEFS[t].name}: unlocks later`);
      } else {
        c.stat.textContent = needsHelper ? 'needs a robot' : STAT[t](lv);
        c.pips.replaceChildren();
        if (max) c.price.textContent = 'MAX';
        else {
          c.price.replaceChildren(icon('coin', 'ic coin'), fmt(price));
        }
        c.el.setAttribute('aria-label', `${DEFS[t].name}, level ${lv}. ${DEFS[t].blurb}. ${max ? 'Maxed' : 'Costs ' + fmt(price) + ' coins'}`);
      }
    }

    // Magnet gauge.
    const hasMagnet = g.levels.magnet > 0;
    this.magnet.classList.toggle('on', hasMagnet && g.phase === 'play');
    if (hasMagnet) {
      const k = g.magnetReady ? 1 : Math.min(1, g.magnetCharge / magnetNeed(g.levels.magnet));
      const key = `${g.magnetReady}|${Math.round(k * 60)}`;
      if (key !== this.lastKey) {
        this.lastKey = key;
        this.magnetRing.style.strokeDashoffset = String(125.7 * (1 - k));
        this.magnet.classList.toggle('charged', g.magnetReady);
      }
    }

    // Golden balloon and golden mode.
    this.balloon.classList.toggle('on', g.goldenVisible && g.phase === 'play');
    const golden = g.golden && g.phase === 'play';
    this.goldenBadge.classList.toggle('on', golden);
    if (golden) this.goldenFill.style.transform = `scaleX(${Math.max(0, (g.goldenUntil - g.t) / 20)})`;
    this.el.classList.toggle('isgolden', golden);
  }
}
