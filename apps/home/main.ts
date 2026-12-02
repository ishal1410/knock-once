import { mountHome } from './home.ts';

let storage: Storage | undefined;
try {
  storage = window.localStorage;
} catch {
  storage = undefined;
}

mountHome({ document, navigate: (href) => window.location.assign(href), storage });
