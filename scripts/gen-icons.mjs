/**
 * 生成 PWA 图标：public/icons/{icon-192,icon-512,icon-maskable-512}.png
 * 用法：node scripts/gen-icons.mjs（改了设计后重跑即可）
 */
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';

const PIN = (scale) => `
  <g transform="translate(256 256) scale(${scale}) translate(-256 -256)">
    <path d="M256 64c-106 0-192 86-192 192 0 116 150 262 177 287a22 22 0 0 0 30 0c27-25 177-171 177-287 0-106-86-192-192-192Z" fill="#f5b32b"/>
    <circle cx="256" cy="248" r="112" fill="#0c0a09"/>
    <circle cx="256" cy="248" r="82" fill="none" stroke="#f5b32b" stroke-width="17"/>
    <circle cx="256" cy="248" r="28" fill="#f5b32b"/>
    <g stroke="#0c0a09" stroke-width="17" stroke-linecap="round">
      <line x1="256" y1="136" x2="256" y2="188"/>
      <line x1="368" y1="248" x2="316" y2="248"/>
      <line x1="256" y1="360" x2="256" y2="308"/>
      <line x1="144" y1="248" x2="196" y2="248"/>
    </g>
  </g>`;

const roundedSquare = `<rect width="512" height="512" rx="96" fill="#0c0a09"/>${PIN(0.82)}`;
const maskable = `<rect width="512" height="512" fill="#0c0a09"/>${PIN(0.6)}`;

await mkdir('public/icons', { recursive: true });
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${roundedSquare}</svg>`))
  .resize(192, 192)
  .png()
  .toFile('public/icons/icon-192.png');
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${roundedSquare}</svg>`))
  .png()
  .toFile('public/icons/icon-512.png');
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${maskable}</svg>`))
  .png()
  .toFile('public/icons/icon-maskable-512.png');
console.log('icons written to public/icons/');
