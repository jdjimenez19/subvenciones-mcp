import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const stdio = fileURLToPath(new URL('./stdio.mjs', import.meta.url));
const preload = `data:text/javascript,${encodeURIComponent(`
  import assert from 'node:assert/strict';

  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, 'https://www.accountingspain.com/subvenciones/api/busqueda');
    assert.equal(url.searchParams.get('territorio'), 'ES70');
    assert.equal(url.searchParams.get('page'), '0');
    assert.equal(options.headers.Accept, 'application/json');
    assert.ok(options.signal instanceof AbortSignal);

    console.log('diagnóstico de la fuente simulada');
    switch (url.searchParams.get('q')) {
      case 'http': return new Response(null, { status: 503 });
      case 'disconnect': throw new TypeError('fetch failed');
      case 'invalid-json': return new Response('{');
      case 'invalid-data': return Response.json({ content: null });
      case '': return Response.json({ content: [{ numeroConvocatoria: 945404 }] });
      default: throw new Error('Búsqueda inesperada');
    }
  };
`)}`;

test('Node stdio emite JSON-RPC y sobrevive a fallos de la fuente', { timeout: 10_000 }, async (t) => {
  const child = spawn(process.execPath, ['--import', preload, stdio]);
  const closed = once(child, 'close');
  t.after(() => child.kill());

  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  t.after(() => output.return());

  function send(message) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  }

  let id = 0;
  async function request(method, params) {
    send({ id: ++id, method, params });
    const response = await output.next();
    assert.equal(response.done, false, stderr);
    const message = JSON.parse(response.value);
    assert.equal(message.jsonrpc, '2.0');
    assert.equal(message.id, id);
    assert.ok(message.result, response.value);
    return message.result;
  }

  async function search(args) {
    return request('tools/call', { name: 'buscar_subvenciones', arguments: args });
  }

  const info = await request('initialize', {
    protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' },
  });
  assert.ok(info.capabilities.tools);
  send({ method: 'notifications/initialized' });

  const { tools } = await request('tools/list', {});
  assert.deepEqual(tools.map((tool) => tool.name).sort(), [
    'buscar_oportunidades', 'buscar_subvenciones', 'consultar_convocatoria', 'detectar_novedades',
    'evaluar_encaje', 'preparar_solicitud', 'verificar_plazos',
  ]);
  assert.ok(tools.every((tool) => tool.annotations.readOnlyHint));

  const badInput = await search({ territorio: 'INVALID' });
  assert.equal(badInput.isError, true);
  assert.match(badInput.content[0].text, /territorio/);

  for (const [texto, mensaje] of [
    ['http', /HTTP 503/],
    ['disconnect', /fetch failed/],
    ['invalid-json', /JSON/],
    ['invalid-data', /content/],
  ]) {
    const failure = await search({ territorio: 'ES70', texto });
    assert.equal(failure.isError, true, texto);
    assert.match(failure.content[0].text, mensaje);
  }

  const result = await search({ territorio: 'ES70' });
  assert.ok(!result.isError);
  assert.deepEqual(JSON.parse(result.content[0].text), { content: [{
    numeroConvocatoria: 945404,
    fuente: 'https://www.infosubvenciones.es/bdnstrans/GE/es/convocatoria/945404',
  }] });

  child.stdin.end();
  assert.equal((await output.next()).done, true, 'stdout contiene una línea inesperada');
  assert.deepEqual(await closed, [0, null], stderr);
  assert.match(stderr, /diagnóstico de la fuente simulada/);
});
