/** Prints the GitHub release text of a version from its What's new file: `npm run release-notes -- 0.5.0` */
import { releaseFor, releaseMarkdown } from '../../shared/whats-new';

const version = process.argv[2] ?? '';
const release = releaseFor(version);
if (!release) {
  console.error(`No notes for "${version}" in shared/whats-new`);
  process.exit(1);
}
process.stdout.write(releaseMarkdown(release));
