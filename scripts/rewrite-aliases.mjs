import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(full));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(full);
    }
  }
  return files;
}

if (!fs.existsSync(distDir)) {
  console.error('dist directory not found at', distDir);
  process.exit(1);
}

let updatedCount = 0;
for (const file of walk(distDir)) {
  const source = fs.readFileSync(file, 'utf8');
  if (!source.includes('require("@/') && !source.includes("require('@/")) {
    continue;
  }

  const fileDir = path.dirname(file);
  const rewritten = source.replace(
    /require\((['"])@\/([^'"]+)\1\)/g,
    (_match, quote, importSubpath) => {
      const target = path.join(distDir, importSubpath);
      let rel = path.relative(fileDir, target).replace(/\\/g, '/');
      if (!rel.startsWith('.')) {
        rel = `./${rel}`;
      }
      return `require(${quote}${rel}${quote})`;
    }
  );

  if (rewritten !== source) {
    fs.writeFileSync(file, rewritten, 'utf8');
    updatedCount += 1;
  }
}

console.log(`Rewrote @/ path aliases in ${updatedCount} compiled JS files.`);
