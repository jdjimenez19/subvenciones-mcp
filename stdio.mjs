import { Console } from 'node:console';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

// PDF diagnostics and other library messages must never share the MCP stream.
globalThis.console = new Console(process.stderr);
const { crearServidor } = await import('./servidor.mjs');
await crearServidor().connect(new StdioServerTransport());
