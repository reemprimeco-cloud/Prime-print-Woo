// Turn a built single-file HTML into the body-only form the Artifact host wraps:
// drop doctype/html/head/body wrappers, keep title, metas, links, styles and scripts.
import { readFileSync, writeFileSync } from 'node:fs';
const [, , src, out] = process.argv;
let h = readFileSync(src, 'utf8');
h = h.replace(/<!doctype html>/i, '')
  .replace(/<html[^>]*>|<\/html>|<head>|<\/head>|<body>|<\/body>/gi, '')
  .replace(/<meta charset="utf-8">/i, '')
  .replace(/<meta name="viewport"[^>]*>/i, '');
writeFileSync(out, h.trim() + '\n');
console.log('wrote', out, (h.length / 1024).toFixed(0) + 'KB');
