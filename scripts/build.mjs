import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const file = path => new URL(path, root);
await rm(file('dist/'), { force: true, recursive: true });
await cp(file('public/'), file('dist/'), { recursive: true });
if (process.argv.includes('--demo')) {
  const index = file('dist/index.html');
  const html = await readFile(index, 'utf8');
  await writeFile(index, html.replace('name="lift-transport" content="serverless"', 'name="lift-transport" content="demo"'));
}
await mkdir(file('dist/assets/'), { recursive: true });
await mkdir(file('dist/game/'), { recursive: true });
for (const name of ['routes.js', 'simulation.js']) {
  await cp(file(`tgcloud/lib/game/${name}`), file(`dist/game/${name}`));
}
const fontPackage = 'node_modules/@fontsource-variable/roboto-condensed/';
for (const script of ['cyrillic', 'latin']) {
  const font = `roboto-condensed-${script}-wght-normal.woff2`;
  await cp(file(`${fontPackage}files/${font}`), file(`dist/assets/${font}`));
}
await cp(file(`${fontPackage}LICENSE`), file('dist/assets/roboto-condensed-OFL.txt'));
await writeFile(file('dist/.nojekyll'), '');
