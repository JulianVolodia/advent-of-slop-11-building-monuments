import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';

// The branch and the commit the page was built from, shown in the corner of the page.
// On GitHub Actions the workflow provides them; on a laptop they come from git.
function git(args: string[]): string {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

const commit = (process.env.GITHUB_SHA ?? git(['rev-parse', 'HEAD'])).slice(0, 7) || 'unknown';
const branch = process.env.GITHUB_REF_NAME || git(['rev-parse', '--abbrev-ref', 'HEAD']) || 'unknown';

export default defineConfig({
  // Relative links, so the build works under https://<you>.github.io/<repository>/ whatever the repository is called.
  base: './',
  define: {
    __BUILD_COMMIT__: JSON.stringify(commit),
    __BUILD_BRANCH__: JSON.stringify(branch),
  },
});
