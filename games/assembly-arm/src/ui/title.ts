import type { App } from '../app';
import { h, button } from './dom';
import { icon } from './icons';
import { ALL, WORKSHOPS, buildLevel, type LevelDef } from '../levels/levels';
import { Stage } from '../render/stage';
import { run, initialState, parseProgram } from '../sim/sim';

export interface TitleScreen {
  el: HTMLElement;
  destroy(): void;
}

const LETTER_COLORS = ['#e8473c', '#f6c324', '#2f80e0', '#3aa84b', '#f5801f'];

function wordmark(): HTMLElement {
  const word = (w: string, off: number) =>
    h(
      'span.word',
      {},
      ...[...w].map((ch, i) => h('span.lb', { style: `--c:${LETTER_COLORS[(i + off) % LETTER_COLORS.length]};--i:${i + off}` }, h('span.lst'), ch)),
    );
  return h('h1.wordmark', { 'aria-label': 'Assembly Arm' }, word('ASSEMBLY', 0), word('ARM', 3));
}

// The title demo: the arm builds a little tower over and over.
const DEMO: LevelDef = {
  id: 'demo',
  name: 'Demo',
  w: 6,
  h: 4,
  start: ['g.....', 'b.....', 'y.....', 'r.....'],
  goal: ['.....r', '.....y', '.....b', '.....g'],
  tools: [],
  sol: '4(G E D H)',
  tip: '',
};

export function renderTitle(app: App): TitleScreen {
  const ready = app.ready;
  const solved = ready ? app.progress.solvedCount : 0;
  const started = solved > 0 || Object.keys(app.progress.d.levels).length > 0;
  const play = button('primary big', ready ? [icon('play'), started ? 'Continue' : 'Play'] : [h('span.spinner'), 'Loading'], () => app.continueGame());
  play.disabled = !ready;
  const levels = button('secondary', [icon('grid'), h('span', {}, 'Levels'), ready ? h('span.badge', {}, icon('star'), `${app.progress.starCount}/${ALL.length * 3}`) : null], () => app.showLevels());
  levels.disabled = !ready;
  const demoBox = h('div.demo');
  const corner = h('div.corner', {}, app.audioToggles());
  const el = h(
    'div.screen.title',
    {},
    h(
      'div.tcol',
      {},
      wordmark(),
      h('p.tag', {}, 'Snap command bricks together. Watch the arm build.'),
      h('div.menu', {}, play, levels),
    ),
    demoBox,
    h('p.foot', {}, `${ALL.length} puzzles in ${WORKSHOPS.length} workshops · free and open source`),
    h('a.allgames', { href: '../' }, '← All games'),
    corner,
  );

  let alive = true;
  let stage: Stage | null = null;
  const start = () => {
    if (!alive) return;
    stage = new Stage(demoBox);
    stage.sfx = () => {};
    // keep the rail out from under the sound buttons when they sit above the demo
    stage.insetTop = () => {
      const c = corner.getBoundingClientRect();
      const d = demoBox.getBoundingClientRect();
      return c.left < d.right && c.right > d.left && c.bottom > d.top ? c.bottom - d.top + 6 : 10;
    };
    const lv = buildLevel(DEMO);
    stage.setLevel(lv);
    stage.speed = 1.6;
    const res = run(lv, parseProgram(DEMO.sol));
    const loop = async () => {
      while (alive && stage) {
        await new Promise((r) => setTimeout(r, 700));
        for (let i = 0; i < res.steps.length && alive; i++) {
          await stage.play(res.steps[i], i ? res.steps[i - 1].after : initialState(lv));
        }
        if (!alive) return;
        stage.confetti();
        await new Promise((r) => setTimeout(r, 1800));
        if (!alive) return;
        stage.resetTo(initialState(lv), true);
      }
    };
    void loop();
  };
  requestAnimationFrame(start);
  return {
    el,
    destroy() {
      alive = false;
      stage?.destroy();
      stage = null;
    },
  };
}
