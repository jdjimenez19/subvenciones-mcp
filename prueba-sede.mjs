import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extraerPeriodos } from './sede.mjs';

const htmlSintetico = `
  <dl>
    <dt>Objeto</dt><dd>Convocatoria 2026-2027: fecha 31/12/2099 12:00</dd>
    <dt>Plazo de presentación:</dt><dd>
      <div><span id="txt_inicio1">Fecha Inicio: 1/9/2026 0:0</span>
        <span id="txt_fin1">Fecha Fin: 15/9/2026 23:59</span>
        Condici&oacute;n: <span class="li_dd">-Primer periodo: contrataci&oacute;n v&aacute;lida.</span>
      </div>
      <div><span id="txt_inicio2">Fecha Inicio: 31/2/2026 0:0</span>
        <span id="txt_fin2">Fecha Fin: 15/3/2026 23:59</span>
        Condición: <span class="li_dd">Fecha imposible.</span>
      </div>
      <div><span id="txt_inicio3">Fecha Inicio: 1/4/2026 0:0</span>
        Condición: <span class="li_dd">Periodo sin fecha final.</span>
      </div>
      <div><span id="txt_inicio4">Fecha Inicio: 2/4/2026 0:0</span>
        <span id="txt_fin4">Fecha Fin: 3/4/2026 23:60</span>
      </div>
    </dd>
    <dt>Resolución</dt><dd><span id="txt_inicio5">Fecha Inicio: 1/1/2026 0:0</span></dd>
  </dl>`;

assert.deepEqual(extraerPeriodos(htmlSintetico), [{
  inicio: '2026-09-01', fin: '2026-09-15', hora_inicio: '00:00', hora_fin: '23:59',
  condicion: 'Primer periodo: contratación válida.',
}]);
assert.deepEqual(extraerPeriodos('<dt>Objeto</dt><dd>Sin plazo de presentación 1/1/2026</dd>'), []);
assert.deepEqual(extraerPeriodos(null), []);
console.log('Pruebas sintéticas: correctas');

const expected = {
  '4406': { count: 3, first: ['2026-09-01', '2026-09-15'] },
  '4586': { count: 3, first: ['2026-09-01', '2026-09-15'] },
  '4823': { count: 3, first: ['2026-06-20', '2026-09-16'] },
  '11005': { count: 1, first: ['2026-11-20', '2026-12-03'] },
};

for (const path of process.argv.slice(2)) {
  const id = path.match(/(?:^|\D)(4406|4586|4823|11005)(?:\D|$)/)?.[1];
  assert.ok(id && expected[id], `No puedo deducir el ID del fichero ${path}`);
  const html = await readFile(path, 'utf8');
  const periods = extraerPeriodos(html);
  assert.equal(periods.length, expected[id].count, `Cantidad de periodos en trámite ${id}`);
  assert.deepEqual([periods[0].inicio, periods[0].fin], expected[id].first, `Primer periodo en trámite ${id}`);
  assert.ok(periods.every(({ inicio, fin, hora_inicio, hora_fin }) =>
    /^\d{4}-\d{2}-\d{2}$/.test(inicio) && /^\d{4}-\d{2}-\d{2}$/.test(fin)
    && /^\d{2}:\d{2}$/.test(hora_inicio) && /^\d{2}:\d{2}$/.test(hora_fin)));
  if (id === '11005') assert.equal(periods[0].condicion, '');
  else assert.ok(periods.every((period) => period.condicion.length > 0), `Condiciones en trámite ${id}`);
  console.log(`${id}: ${periods.length} periodos`, JSON.stringify(periods));
}
