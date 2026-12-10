import { h, button } from './dom';
import { icon } from './icons';
import { UPGRADES, UPGRADE_IDS, upgradeCost, upgradesOpen, snapPower, helperPace, cargoMult, supplyRate, DOCK_PHASE, allBuilt } from '../sim/economy';
import type { Sim, UpgradeId } from '../sim/economy';
import { BUILDINGS, BOATS, DISTRICTS } from '../sim/content';

// The in-game overlay: bricks in stock, the building being restored, the three
// upgrades, plus toasts, hints and floating "+N" numbers.

const UP_ICON: Record<UpgradeId, string> = { snap: 'snap', help: 'helper', cargo: 'cargo' };

export interface HudActions {
  buy: (u: UpgradeId) => void;
  menu: () => void;
  light: () => void;
}

export class Hud {
  readonly el: HTMLElement;
  private stockN: HTMLElement;
  private stockPill: HTMLElement;
  private rate: HTMLElement;
  private next: HTMLElement;
  private helpers: HTMLElement;
  private bName: HTMLElement;
  private bDist: HTMLElement;
  private bBar: HTMLElement;
  private bCount: HTMLElement;
  private ups: Record<UpgradeId, { btn: HTMLButtonElement; sub: HTMLElement; cost: HTMLElement; pips: HTMLElement }>;
  private upBar: HTMLElement;
  private calm: HTMLElement;
  private calmT: HTMLElement;
  private toasts: HTMLElement;
  private hintEl: HTMLElement;
  private hand: HTMLElement;
  private floats: HTMLElement;
  private lightBtn: HTMLButtonElement;
  private shown = -1;
  private lastStock = -1;

  constructor(parent: HTMLElement, private act: HudActions) {
    this.stockN = h('b.num', {}, '0');
    this.rate = h('span.rate', {}, '');
    this.stockPill = h('div.pill.stock', { 'aria-label': 'Bricks' }, icon('brick'), h('div.stack', {}, this.stockN, this.rate));
    this.next = h('div.pill.small.next', {}, icon('boat'), h('span', {}, '…'));
    this.helpers = h('div.pill.small.helpers', {}, icon('helper'), h('span', {}, '1'));
    this.calmT = h('b', {}, '30');
    this.calm = h('div.pill.small.calm', {}, icon('sparkle'), h('span', {}, 'Calm seas '), this.calmT);
    const left = h('div.hud-left', {}, this.stockPill, h('div.row', {}, this.next, this.helpers), this.calm);
    const menuBtn = button('round.menu', icon('home'), () => this.act.menu(), { 'aria-label': 'Menu' });

    this.bDist = h('div.bdist', {}, '');
    this.bName = h('div.bname', {}, '');
    this.bBar = h('i', {});
    this.bCount = h('span.bcount', {}, '');
    const card = h('div.bcard', {}, this.bDist, this.bName, h('div.bbar', {}, this.bBar), this.bCount);

    const ups = {} as Hud['ups'];
    this.upBar = h('div.upbar');
    for (const u of UPGRADE_IDS) {
      const sub = h('span.sub', {}, '');
      const cost = h('span.cost', {}, '');
      const pips = h('span.pips', {});
      const btn = button('up', [icon(UP_ICON[u]), h('span.lbl', {}, h('span.name', {}, h('b', {}, UPGRADES[u].name), pips), sub), cost], () => this.act.buy(u), { 'aria-label': `Upgrade ${UPGRADES[u].name}` });
      ups[u] = { btn, sub, cost, pips };
      this.upBar.append(btn);
    }
    this.ups = ups;
    this.lightBtn = button('big.light', [icon('lighthouse'), h('span', {}, 'Light the lighthouse')], () => this.act.light());
    this.lightBtn.hidden = true;

    this.toasts = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
    this.hintEl = h('div.hint');
    this.hintEl.hidden = true;
    this.hand = h('div.hand', {}, icon('hand'));
    this.hand.hidden = true;
    this.floats = h('div.floats');
    this.el = h('div#hud', {}, this.floats, h('div.top', {}, left, card, menuBtn, this.toasts), this.hintEl, this.hand, this.lightBtn, this.upBar);
    parent.append(this.el);
  }

  update(s: Sim, stock: number) {
    // Stock counts up smoothly toward the real number.
    const n = Math.floor(stock);
    if (n !== this.lastStock) {
      if (n > this.lastStock && this.lastStock >= 0) {
        this.stockPill.classList.remove('bump');
        void this.stockPill.offsetWidth;
        this.stockPill.classList.add('bump');
      }
      this.lastStock = n;
      this.stockN.textContent = String(n);
    }
    this.stockPill.classList.toggle('out', s.stock < 1 && !allBuilt(s));
    const per = supplyRate(s) * 60 * (s.calm > 0 ? 2 : 1);
    this.rate.textContent = s.boats.length ? `bricks · +${Math.round(per)}/min` : 'bricks';
    // Next delivery.
    let best = Infinity;
    for (const b of s.boats) {
      const trip = BOATS[b.kind].trip / (s.calm > 0 ? 2 : 1);
      const left = (b.ph < DOCK_PHASE ? DOCK_PHASE - b.ph : 1 - b.ph + DOCK_PHASE) * trip;
      best = Math.min(best, left);
    }
    (this.next.lastChild as HTMLElement).textContent = s.boats.length ? (best < 1 ? 'Unloading!' : `Next boat ${Math.ceil(best)}s`) : 'No boats yet';
    (this.helpers.lastChild as HTMLElement).textContent = `${s.helpers} helper${s.helpers === 1 ? '' : 's'}`;

    // Building card.
    const b = Math.min(s.b, BUILDINGS.length - 1);
    const B = BUILDINGS[b];
    if (this.shown !== s.b) {
      this.shown = s.b;
      const D = DISTRICTS.find((d) => d.id === B.district)!;
      const inD = BUILDINGS.filter((x) => x.district === B.district);
      this.bDist.textContent = allBuilt(s) ? 'Every building restored' : `${D.name} · ${inD.indexOf(B) + 1} of ${inD.length}`;
      this.bName.textContent = allBuilt(s) ? 'The harbor is back!' : B.name;
    }
    const f = allBuilt(s) ? 1 : s.placed.length / B.pieces.length;
    this.bBar.style.width = `${(f * 100).toFixed(1)}%`;
    this.bCount.textContent = allBuilt(s) ? '' : `${s.placed.length} / ${B.pieces.length}`;

    // Upgrades.
    const open = upgradesOpen(s) && !allBuilt(s);
    this.upBar.classList.toggle('locked', !open);
    this.upBar.hidden = allBuilt(s);
    this.el.classList.toggle('done', allBuilt(s));
    for (const u of UPGRADE_IDS) {
      const x = this.ups[u];
      const c = upgradeCost(s, u);
      const lv = s.lv[u];
      const max = UPGRADES[u].val.length - 1;
      x.pips.textContent = '';
      for (let i = 0; i < max; i++) x.pips.append(h('i', { class: i < lv ? 'on' : '' }));
      if (u === 'snap') x.sub.textContent = c == null ? `${snapPower(s)} per tap` : `${snapPower(s)} → ${UPGRADES.snap.val[lv + 1]} per tap`;
      if (u === 'help') x.sub.textContent = c == null ? `${helperPace(s)}s a brick` : `${helperPace(s)}s → ${UPGRADES.help.val[lv + 1]}s`;
      if (u === 'cargo') x.sub.textContent = c == null ? `×${cargoMult(s)} loads` : `×${cargoMult(s)} → ×${UPGRADES.cargo.val[lv + 1]}`;
      x.cost.textContent = '';
      if (!open) x.cost.append(icon('lock'), 'After the Jetty');
      else if (c == null) x.cost.append('MAX');
      else x.cost.append(icon('brick'), String(c));
      const can = open && c != null && s.stock >= c;
      x.btn.disabled = !open || c == null;
      x.btn.classList.toggle('can', can);
      x.btn.classList.toggle('short', open && c != null && !can);
      x.btn.classList.toggle('max', c == null);
    }
    this.calm.classList.toggle('on', s.calm > 0);
    this.calmT.textContent = `${Math.ceil(s.calm)}s`;
  }

  showLight(on: boolean) {
    this.lightBtn.hidden = !on;
  }

  toast(text: string, ic = 'star', ms = 2800) {
    // The same message twice in a row just stays up.
    for (const c of this.toasts.children) if (c.textContent === text && !c.classList.contains('out')) return;
    const t = h('div', { class: 'toast' }, icon(ic), h('span', {}, text));
    this.toasts.append(t);
    while (this.toasts.children.length > 3) this.toasts.firstChild!.remove();
    window.setTimeout(() => t.classList.add('out'), ms);
    window.setTimeout(() => t.remove(), ms + 400);
  }

  /** A big centered banner (building and district finishes). */
  banner(title: string, sub: string, big = false) {
    const b = h('div', { class: big ? 'banner big' : 'banner' }, h('b', {}, title), h('span', {}, sub));
    this.el.append(b);
    window.setTimeout(() => b.classList.add('out'), big ? 3600 : 2200);
    window.setTimeout(() => b.remove(), big ? 4200 : 2700);
  }

  hint(text: string | null) {
    if (!text) {
      this.hintEl.hidden = true;
      return;
    }
    this.hintEl.textContent = text;
    this.hintEl.hidden = false;
  }

  /** The pointing hand, at a screen position (or hidden). */
  point(x: number | null, y = 0) {
    if (x == null) {
      this.hand.hidden = true;
      return;
    }
    this.hand.hidden = false;
    this.hand.style.transform = `translate(${x}px, ${y}px)`;
  }

  float(text: string, x: number, y: number, cls = '') {
    const f = h('div', { class: cls ? `float ${cls}` : 'float' }, text);
    f.style.left = `${x}px`;
    f.style.top = `${y}px`;
    this.floats.append(f);
    window.setTimeout(() => f.remove(), 1200);
  }

  /** Where the stock counter is, for bricks flying into it. */
  stockRect(): DOMRect {
    return this.stockPill.getBoundingClientRect();
  }

  flashUpgrade(u: UpgradeId) {
    const b = this.ups[u].btn;
    b.classList.remove('flash');
    void b.offsetWidth;
    b.classList.add('flash');
  }

  set visible(v: boolean) {
    this.el.classList.toggle('hidden', !v);
  }
}
