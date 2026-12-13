import test from 'node:test';
import assert from 'node:assert/strict';
import { leer, presupuesto } from './fuentes.mjs';
import { verificar, seleccionar, plazoBOE } from './verificar.mjs';
import { explorar, enPlazo } from './oportunidades.mjs';
import { clasificarAcceso } from './filtro.mjs';
import worker from './worker.mjs';

const ahora = new Date('2026-12-13T21:00:00Z');
const ficha = id=>({codigoBDNS:id,descripcion:'Línea de inversión',tipoConvocatoria:'Concurrencia competitiva',
  fechaInicioSolicitud:'2026-01-01',fechaFinSolicitud:'2026-12-31'});
const enlace = (id,a)=>'<a href="/convocatorias/'+id+'">Publicación de la Convocatoria '+a+'</a>';
const periodo = (n,inicio,fin,c='')=>'<span id="txt_inicio'+n+'">'+inicio+' 0:0</span><span id="txt_fin'+n+'">'+fin+' 23:59</span>Condición: <span class="li_dd">'+c+'</span>';
const seccion=s=>'<dl><dt>Plazo de presentación:</dt><dd>'+s+'</dd></dl>';
const sede='https://sede.gobiernodecanarias.org/sede/tramites/';
const boc='https://www.gobiernodecanarias.org/boc/';
const programas=enlace('836341','2025-2026')+enlace('909747','2026-2027')+seccion(
  periodo(1,'1/9/2026','15/9/2026')+periodo(2,'1/12/2026','15/12/2026','Contratos de septiembre a noviembre')+
  periodo(3,'1/4/2027','15/4/2027','Contratos de diciembre a marzo'));

test('La anualidad del enlace y el extracto coinciden. El hueco entre periodos no está abierto',async t=>{
  t.mock.method(globalThis,'fetch',async u=>new Response(u.startsWith(boc)?'BDNS (Identif.): 909747.':programas));
  const d={codigoBDNS:'909747',urlBasesReguladoras:sede+'4406',textFin:'Por periodos'};
  const p=await verificar(d,ahora);
  assert.equal(p.cierre_ordinario,'2026-12-15');
  assert.equal(p.periodos.length,3);
  assert.match(p.condicion,/septiembre/);
  assert.equal(p.bdns.textFin,'Por periodos');
  assert.equal(enPlazo(p,'7',ahora),true);
  assert.equal(seleccionar(p.periodos,'Atlantic/Canary',new Date('2026-12-15T23:59:59Z')).estado,'ordinario_abierto');
  assert.equal(seleccionar(p.periodos,'Atlantic/Canary',new Date('2026-12-16T00:00:00Z')).estado,'no_iniciado');
  assert.equal((await verificar({...d,codigoBDNS:'836341'},ahora)).estado,'por_verificar');
});

test('El cierre de la sede prevalece sobre la fecha genérica, conservando el campo BDNS',async t=>{
  const ruta='2026/233/4051.html';
  t.mock.method(globalThis,'fetch',async u=>new Response(u.startsWith(boc)?'BDNS (Identif.): 941865.':
    boc+ruta+seccion(periodo(1,'20/11/2026','3/12/2026'))));
  const p=await verificar({...ficha('941865'),urlBasesReguladoras:sede+'11005'},ahora);
  assert.equal(p.estado,'cerrado');assert.equal(p.cierre_ordinario,'2026-12-03');
  assert.equal(p.bdns.fechaFinSolicitud,'2026-12-31');assert.ok(p.avisos.length);
});

test('No reutilizar convocatorias ni confiar en URLs arbitrarias o periodos truncados',async t=>{
  const d=ficha('1234');
  const f=t.mock.method(globalThis,'fetch',async()=>new Response(enlace('1234','2026')+seccion(periodo(1,'1/2/2026','1/12/2026')+'<span id="txt_inicio2">2/12/2026 0:0</span>')));
  for(const url of ['https://otro.example/sede/tramites/2','https://sede.gobiernodecanarias.org.otro.example/tramites/9']){
    assert.equal((await verificar({...d,sedeElectronica:url},ahora)).verificacion,'informado_bdns');
  }
  assert.equal(f.mock.callCount(),0);
  assert.equal((await verificar({...d,sedeElectronica:sede+'1'},ahora)).estado,'por_verificar');
});

test('BOE verifica el código y la hora peninsular, y detecta cambios de fecha',async t=>{
  const html='BDNS(Identif.):1234 El plazo de presentación de solicitudes comenzará el día 1 de octubre de 2026, a las 10:00 (hora peninsular), y finalizará el 31 de diciembre de 2026 a las 14:00 (hora peninsular).';
  t.mock.method(globalThis,'fetch',async()=>new Response(html));
  const d={codigoBDNS:'1234',anuncios:[{cve:'BOE-B-2026-1234'}]};
  assert.equal(plazoBOE(html,'12'),null);
  assert.equal((await verificar(d,new Date('2026-12-31T12:59:00Z'))).estado,'ordinario_abierto');
  assert.equal((await verificar(d,new Date('2026-12-31T13:01:00Z'))).estado,'cerrado');
  assert.equal((await verificar({...d,fechaFinSolicitud:'2026-12-29'},ahora)).estado,'por_verificar');
});

test('503 transitorio y JSON roto se reintentan, 404 y Retry-After largo no',async t=>{
  let cola=[new Response(null,{status:503}),Response.json({ok:true}),new Response('{'),Response.json({ok:true}),
    new Response(null,{status:404}),new Response(null,{status:429,headers:{'retry-after':'90'}})];
  const limite=presupuesto();
  t.mock.method(globalThis,'fetch',async()=>cola.shift());
  for(let i=0;i<2;i++)assert.equal((await leer('https://test.invalid',{limite})).ok,true);
  for(const n of [404,429])await assert.rejects(leer('https://test.invalid',{limite}),new RegExp('HTTP '+n));
  assert.equal(limite.reintentos,2);
});

const filas=ids=>ids.map(id=>({numeroConvocatoria:id,descripcion:'Ayudas a pymes'}));
const listar=async(_,pagina)=>({totalPages:3,totalElements:4,content:filas([[],['1','2'],['2','3']][pagina])});
test('Página vacía intermedia, deduplicación, cobertura y reanudación',async()=>{
  const d=await explorar({max_paginas:3},{ahora,listar,detalle:ficha});
  assert.deepEqual(d.content.map(x=>x.numeroConvocatoria),['1','2','3']);
  assert.equal(d.cobertura.duplicadas,1);
  assert.equal(d.cobertura.completa,true);
  const a=await explorar({max_paginas:1},{ahora,listar,detalle:ficha});
  assert.equal(a.cobertura.siguiente_pagina,1);assert.equal(a.cobertura.completa,false);
});

test('Si falta una ficha las otras sobreviven. No ocultar la página fallida',async()=>{
  const detalle=id=>{if(id==='1')throw Error('HTTP 503');return ficha(id)};
  const d=await explorar({},{ahora,listar,detalle});
  assert.deepEqual(d.cobertura.paginas_con_error,[1]);assert.equal(d.cobertura.completa,false);
  assert.deepEqual(d.content.map(x=>x.numeroConvocatoria),['2','3']);
  const e=await explorar({},{ahora,listar:()=>{throw Error('HTTP 503')}});
  assert.equal(e.cobertura.siguiente_pagina,0);assert.equal(e.cobertura.completa,false);
  await assert.rejects(explorar({pagina:1},{simple:true,ahora,listar,detalle}),/incompleta/);
});

test('No mezclar convocatorias dudosas, cerradas ni individuales con candidatas',async()=>{
  const datos=[ficha('1'),{...ficha('2'),textFin:'Por periodos'},{...ficha('3'),fechaFinSolicitud:'2026-12-03'},
    {...ficha('4'),descripcion:'Subvención nominativa para inversiones'}];
  const d=await explorar({},{ahora,listar:()=>({content:filas(['1','2','3','4']),totalPages:1}),detalle:id=>datos[+id-1]});
  assert.deepEqual(d.content.map(x=>x.numeroConvocatoria),['1']);
  assert.equal(d.revisar[0].numeroConvocatoria,'2');assert.equal(d.excluidas[0].codigo_bdns,'4');
  for(const descripcion of ['P. ARBITRALES LABORALES. 2ª quincena','PROCEDIMIENTOS ARBITRALES LABORALES',
    'Subvención directa a Empresa Ejemplo, S.L.U.', 'Convenio con la entidad de prueba S.L.'])
    assert.equal(clasificarAcceso({descripcion}).estado,'excluir',descripcion);
  assert.equal(clasificarAcceso({...ficha('5'),descripcion:'Convocatoria de subvenciones no nominativas'}).estado,'candidata');
});

test('Worker expone siete herramientas de lectura y resuelve las dos nuevas por JSON-RPC',async t=>{
  t.mock.timers.enable({apis:['Date'],now:ahora});
  t.mock.method(globalThis,'fetch',async u=>u.includes('/busqueda?')?
    Response.json({content:filas(['1234']),totalPages:1,totalElements:1}):Response.json(ficha('1234')));
  async function rpc(method,params={}){
    const res=await worker.fetch(new Request('https://ejemplo.test/mcp',{method:'POST',
      headers:{Accept:'application/json, text/event-stream','Content-Type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}));
    const {result}=await res.json();assert.ok(result&&!result.isError,JSON.stringify(result));return result;
  }
  const {tools}=await rpc('tools/list');
  assert.equal(tools.length,7);assert.ok(tools.every(t=>t.annotations.readOnlyHint));
  for (const [name,args] of [['verificar_plazos',{codigo_bdns:'1234'}],['buscar_oportunidades',{}]]){
    const r=JSON.parse((await rpc('tools/call',{name,arguments:args})).content[0].text);
    assert.equal((r.plazo??r.content[0].plazo).estado,'ordinario_abierto');
  }
});

test('Si la sede falla, se conserva la ficha sin declarar completa la búsqueda',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:404}));
  const d=await explorar({},{ahora,listar:()=>({content:filas(['1']),totalPages:1}),detalle:id=>({...ficha(id),sedeElectronica:sede+'111'})});
  assert.equal(d.revisar.length,1);assert.equal(d.content.length,0);
  assert.equal(d.cobertura.completa,false);assert.deepEqual(d.cobertura.paginas_con_error,[0]);
});

test('El fin informado sin inicio no acredita apertura', async()=>{
  const p=await verificar({...ficha('1'),fechaInicioSolicitud:null},ahora);
  assert.equal(p.estado,'por_verificar');
});

test('El Worker usa redirección manual y rechaza el salto sin seguirlo',async t=>{
  const f=t.mock.method(globalThis,'fetch',async(u,opts)=>{
    assert.equal(opts.redirect,'manual');
    return Response.redirect('https://otro.example/',302);
  });
  await assert.rejects(leer('https://ejemplo.test/'),/HTTP 302/);
  assert.equal(f.mock.callCount(),1);
});
