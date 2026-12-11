// The branch and commit this page was built from, filled in by vite.config.ts at build time.
declare const __BUILD_COMMIT__: string;
declare const __BUILD_BRANCH__: string;

export function showBuildInfo(): void {
  const el = document.createElement('div');
  el.className = 'build-info';
  el.textContent = `${__BUILD_BRANCH__} · ${__BUILD_COMMIT__}`;
  el.title = 'Branch and commit this page was built from';
  document.body.append(el);
}
