import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../../'+name, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
assert.match(pkg.version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/, 'package.json must use a stable SemVer x.y.z');
assert.equal(lock.version, pkg.version, 'package-lock version must match package.json');
assert.equal(lock.packages?.['']?.version, pkg.version, 'package-lock root package version must match package.json');
assert.match(read('CHANGELOG.md'), /^## \[Unreleased\]\s*$/m, 'CHANGELOG.md must retain an Unreleased section');
console.log(`Release metadata: ${pkg.version} matches lockfile; Unreleased changelog present.`);
