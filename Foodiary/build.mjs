import { mkdir, readFile, writeFile } from 'node:fs/promises';

const source = new URL('./', import.meta.url);
const load = path => readFile(new URL(path, source), 'utf8');
const output = new URL('./dist/server/', source);
const routes = [
  ['/', 'index.html', 'text/html'],
  ['/style.css', 'style.css', 'text/css'],
  ['/app.js', 'app.js', 'text/javascript'],
  ['/maps.mjs', 'maps.mjs', 'text/javascript'],
  ['/photo-editor.mjs', 'photo-editor.mjs', 'text/javascript'],
  ['/foodiary.webmanifest', 'foodiary.webmanifest', 'application/manifest+json'],
];
const assets = Object.fromEntries(await Promise.all(routes.map(async ([path, file, type]) => [
  path, {type:type + '; charset=utf-8', body:await load('dist/' + file)}
])));
assets['/index.html'] = assets['/'];
const images = ['foodiary-logo.png','foodiary-app-180.png','foodiary-app-192.png','foodiary-app-512.png'];
for (const image of images) {
  assets['/' + image] = {
    type:'image/png',
    base64:(await readFile(new URL('dist/' + image, source))).toString('base64')
  };
}
const resolver = (await load('dist/maps.mjs')).replace(/^export /gm,'');
const lookup = (await load('place-lookup.mjs')).replace(/^export /gm,'');
const worker = (await load('worker.mjs')).replace(/^import .*;\n/gm,'');
await mkdir(output, {recursive:true});
await writeFile(new URL('index.js', output), resolver + '\n' + lookup + '\nconst assets = ' + JSON.stringify(assets) + ';\n' + worker);
