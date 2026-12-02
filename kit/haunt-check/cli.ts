import { existsSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from './args.ts';
import { freshPage, launchBrowser } from './browser.ts';
import { detectMode } from './detect.ts';
import { ghostReplayFirstFailure } from './ghost-replay.ts';
import { DEFAULT_KIT_DWELL_MS, runKitMode, withDwell } from './kit-runner.ts';
import { runPageMode } from './page-runner.ts';
import { buildReport, reportPath, truncationWarning } from './report.ts';
import type { Report } from './report.ts';
import { startStaticServer } from './server.ts';

type Resolved = { rootDir: string; urlPath: string };

/** Resolve the target to a served root dir and a URL path, or the missing path. */
function resolveTarget(target: string): Resolved | { missing: string } {
  const abs = resolve(target);
  if (existsSync(abs) && statSync(abs).isFile()) {
    return { rootDir: dirname(abs), urlPath: encodeURIComponent(basename(abs)) };
  }
  // App dir: the vite build emits dist/apps/<dir>/index.html and shares dist/assets,
  // so serve the whole dist folder.
  const dir = target.split(/[\\/]+/).filter((s) => s.length > 0).pop() ?? '';
  const dist = resolve('dist');
  const candidates = [join(dist, 'apps', dir, 'index.html'), join(dist, dir, 'index.html')];
  const found = candidates.find((c) => existsSync(c));
  if (found === undefined) {
    return { missing: existsSync(abs) ? candidates[0] : abs };
  }
  const urlPath = relative(dist, found).split(/[\\/]/).map(encodeURIComponent).join('/');
  return { rootDir: dist, urlPath };
}

async function main(): Promise<number> {
  const opts = parseArgs(process.argv.slice(2));
  if ('error' in opts) {
    console.error(`haunt-check: ${opts.error}`);
    return 2;
  }

  const resolved = resolveTarget(opts.target);
  if ('missing' in resolved) {
    console.error(`haunt-check: target not found: ${resolved.missing}`);
    return 2;
  }

  const server = await startStaticServer(resolved.rootDir);
  const handle = await launchBrowser(opts.ghost).catch(async (err) => {
    await server.stop();
    throw err;
  });
  try {
    const url = server.url + resolved.urlPath;
    const log = (line: string) => console.log(line);

    const probe = await freshPage(handle.browser, url);
    let mode: 'kit' | 'page';
    try {
      mode = await detectMode(probe);
    } finally {
      await probe.context().close();
    }
    console.log(`haunt-check: ${opts.target} (${mode} mode)`);

    const run =
      mode === 'kit'
        ? await runKitMode(handle.browser, url, { dwellMs: opts.dwellMs ?? undefined, scanBudget: opts.scanBudget, log })
        : await runPageMode(handle.browser, url, { dwellMs: opts.dwellMs ?? undefined, budgetMs: opts.budgetMs, log });

    const report: Report = buildReport({
      target: opts.target,
      mode,
      dwellMs: run.dwellMs,
      operations: run.operations,
      traps: run.traps,
      truncated: run.truncated,
      truncatedReason: (run as { truncatedReason?: string }).truncatedReason,
    });

    const outPath = resolve(reportPath(opts.target));
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

    for (const op of report.operations) {
      console.log(
        `${op.id}\t${op.class}\t${op.selector}\t${op.scanSteps}` +
          (op.destination !== undefined ? `\t-> ${op.destination}` : ''),
      );
    }
    for (const trap of report.traps) {
      console.log(`TRAP\t${trap.selector}\t${trap.switchPath.length} step(s)`);
    }
    const warning = truncationWarning(report);
    if (warning !== null) console.log(warning);
    const inconclusive = report.operations.filter((op) => op.class === 'INCONCLUSIVE');
    if (inconclusive.length > 0) {
      console.log(`INCONCLUSIVE\t${inconclusive.map((op) => op.id).join(', ')}`);
    }
    console.log(
      `haunt-check: ${report.ok ? 'ok' : 'FAILED'}, worstScanSteps ${report.worstScanSteps}, ` +
        `inconclusive ${inconclusive.length}, report ${outPath}`,
    );

    if (opts.ghost) {
      const ghostUrl = mode === 'kit' ? withDwell(url, opts.dwellMs ?? DEFAULT_KIT_DWELL_MS) : url;
      const page = await freshPage(handle.browser, ghostUrl);
      await ghostReplayFirstFailure(page, report);
    }

    return report.ok ? 0 : 1;
  } finally {
    await handle.close().catch(() => {});
    await server.stop().catch(() => {});
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
