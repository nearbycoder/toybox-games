import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import '@fontsource/fredoka/latin-700.css';
import './styles.css';
import { App } from './app';
import { Solver } from './logic/solver';

const root = document.getElementById('app');
if (root) {
  const app = new App(root);
  void app.boot();
  // For scripted playtests: ?debug exposes the app and the solver.
  if (new URLSearchParams(location.search).has('debug')) (window as unknown as Record<string, unknown>).ovh = { app, Solver };
}
