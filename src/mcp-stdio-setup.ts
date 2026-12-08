// Side-effect module for the MCP server; it must be the first import of src/mcp-server.ts.
// - stdout carries the MCP protocol, so console.log/info/debug (ours or a dependency's) are sent
//   to stderr instead; the stdio transport writes to process.stdout directly and is unaffected.
// - The project's modules use paths relative to the project root (.env, data/evidence/,
//   eval/cache/), and an MCP client may start the server from any directory, so move there
//   before any of them load.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

console.log = console.error;
console.info = console.error;
console.debug = console.error;

process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), '..'));
