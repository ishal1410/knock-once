import { mountJack } from './app.ts';
import type { CanvasLike } from './app.ts';

const canvas = document.getElementById('pumpkin') as unknown as CanvasLike | null;

mountJack({
  document,
  url: URL,
  navigate: (href) => window.location.assign(href),
  ...(canvas ? { canvas } : {}),
});
