// Rebuilds the PNG icons from public/icon.svg. Needs sharp:  npm i --no-save sharp
import sharp from 'sharp';

const make = (size, name) => sharp('public/icon.svg', { density: 144 }).resize(size, size).png().toFile(`public/${name}`);
await Promise.all([
  make(192, 'icon-192.png'),
  make(512, 'icon-512.png'),
  // The artwork already sits inside the safe zone that Android may crop to.
  make(512, 'icon-maskable-512.png'),
  make(180, 'apple-touch-icon.png'),
]);
