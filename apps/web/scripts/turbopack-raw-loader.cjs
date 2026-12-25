/**
 * Tiny CommonJS loader enabling Vite-style `?raw` imports inside Next.js 16 Turbopack
 * (used by `@muejam/sandbox` to embed `@muejam/sdk` TypeScript module sources).
 */
module.exports = function turbopackRawLoader(source) {
  return `export default ${JSON.stringify(String(source))};`;
};
