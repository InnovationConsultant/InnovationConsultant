// Entry: mounts the calculator on #ric-app (or any [data-ric-app] element).
import './ui/styles.css';
import { App } from './ui/app';

function mount() {
  const el = document.getElementById('ric-app') || document.querySelector<HTMLElement>('[data-ric-app]');
  if (!el) return;
  if (!el.id) el.id = 'ric-app';
  try {
    new App(el);
  } catch (err) {
    console.error('[RIC] failed to start', err);
    el.innerHTML = '<p style="padding:16px;font:16px sans-serif">Sorry, the calculator could not start in this browser. Please try another browser or contact Resilient Innovation.</p>';
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
