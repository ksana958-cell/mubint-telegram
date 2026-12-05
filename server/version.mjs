import { readFileSync } from 'node:fs';

// Read the package shipped with this running server, never a remote GitHub branch.
export const appVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
