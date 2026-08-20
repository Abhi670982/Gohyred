import 'dotenv/config';
import { globSync } from 'glob';
import { pathToFileURL } from 'url';
import path from 'path';

(async () => {
  const testFiles = globSync('src/tests/**/*.test.ts');
  for (const file of testFiles) {
    const resolved = pathToFileURL(path.resolve(file)).href;
    await import(resolved);
  }
})();
