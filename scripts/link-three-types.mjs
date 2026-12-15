// three 0.187 ships no types, and @types/three's exports map points at missing JS.
// Point the package at the declarations and let those relative imports resolve.
import { readFileSync, writeFileSync } from 'node:fs';

const three = JSON.parse(readFileSync('node_modules/three/package.json', 'utf8'));
three.exports['.'].types = '../@types/three/index.d.ts';
writeFileSync('node_modules/three/package.json', JSON.stringify(three, null, 2) + '\n');

const types = JSON.parse(readFileSync('node_modules/@types/three/package.json', 'utf8'));
delete types.exports;
writeFileSync('node_modules/@types/three/package.json', JSON.stringify(types, null, 2) + '\n');
