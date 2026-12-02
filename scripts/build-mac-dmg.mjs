import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const release = resolve('release');
const filename = 'Next-Up-macOS-arm64.dmg';

await mkdir(release, { recursive: true });
const work = await mkdtemp(join(release, '.dmg-'));
try {
  const volume = join(work, 'volume');
  const image = join(work, filename);
  const checksum = image + '.sha256';
  await mkdir(volume);
  execFileSync(process.execPath, ['scripts/build-mac-app.mjs', '--distribution', volume], { stdio: 'inherit' });
  await symlink('/Applications', join(volume, 'Applications'));
  execFileSync('/usr/bin/hdiutil', ['create', '-volname', 'Next Up', '-srcfolder', volume, '-format', 'UDZO', image], {
    stdio: 'inherit',
  });
  execFileSync('/usr/bin/hdiutil', ['verify', image], { stdio: 'inherit' });
  const digest = createHash('sha256').update(await readFile(image)).digest('hex');
  await writeFile(checksum, digest + '  ' + filename + '\n');
  await rename(image, join(release, filename));
  await rename(checksum, join(release, filename + '.sha256'));
  console.log('Packaged ' + join(release, filename));
} finally {
  await rm(work, { recursive: true, force: true });
}
