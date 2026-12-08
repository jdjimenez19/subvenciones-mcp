import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { crearServidor } from './servidor.mjs';

export default {
  async fetch(request) {
    if (new URL(request.url).pathname !== '/mcp') return new Response('Not found', {status:404});
    if (request.method !== 'POST') return new Response(null, {status:405, headers:{Allow:'POST'}});
    const origin=request.headers.get('Origin');
    if (origin && origin !== new URL(request.url).origin) return new Response(null,{status:403});
    const server = crearServidor();
    const transport = new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
    await server.connect(transport);
    return transport.handleRequest(request);
  }
};
