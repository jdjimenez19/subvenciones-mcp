import { verificar } from './verificar.mjs';
import { leer, oficial } from './fuentes.mjs';
import { explorar } from './oportunidades.mjs';
import { registrar } from './mejoras.mjs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

const api = 'https://www.accountingspain.com/subvenciones/api/';
const fuente = 'https://www.infosubvenciones.es/bdnstrans/GE/es/convocatoria/';
const territorios = ['', 'ES', 'ES61', 'ES24', 'ES12', 'ES53', 'ES70', 'ES13', 'ES41', 'ES42', 'ES51', 'ES52', 'ES43', 'ES11', 'ES30', 'ES62', 'ES22', 'ES21', 'ES23', 'ES63', 'ES64'];
const annotations = {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true};

async function consultar(ruta, params) {
  return leer(api + ruta + '?' + new URLSearchParams(params));
}
const resultado = data => ({content: [{type: 'text', text: JSON.stringify(data)}]});

export function crearServidor() {
  const server = new McpServer({name:'subvenciones-accounting-spain',version:'1.2.0'});
  const schema={texto:z.string().max(200).default(''),territorio:z.enum(territorios).default(''),administracion:z.enum(['','LOCAL','AUTONOMICA','ESTADO','OTROS']).default(''),pagina:z.number().int().min(0).max(999999).default(0),
    nominativas:z.enum(['','excluir','solo']).default(''),procedimiento:z.enum(['','competitiva','directa']).default(''),plazo:z.enum(['','abierto','fin','futuro','bases','7','30']).default(''),beneficiario:z.string().max(200).default(''),instrumento:z.string().max(200).default('')};
  async function buscar({texto,territorio,administracion,pagina,nominativas,procedimiento,plazo,beneficiario,instrumento}){
    if(plazo) return explorar({texto,territorio,administracion,pagina,nominativas,procedimiento,plazo,beneficiario,instrumento},{simple:true});
    const avanzado=Boolean(nominativas||procedimiento||plazo||beneficiario||instrumento);
    const params={q:texto,territorio,tipo:administracion,page:pagina};
    if(avanzado)Object.assign(params,{nominativas,proc:({competitiva:'comp',directa:'dir'})[procedimiento]||'',plazo,benef:beneficiario,ins:instrumento});
    const datos=await consultar(avanzado?'avanzada':'busqueda',params);
    if(!Array.isArray(datos?.content))throw Error('Respuesta inválida: falta content.');
    for(const row of datos.content)row.fuente=fuente+row.numeroConvocatoria;
    return datos;
  }
  server.registerTool('buscar_subvenciones',{description:'Busca en España. Con plazo se contrastan fuentes disponibles. Para recorrer páginas y separar destinatarios concretos usa buscar_oportunidades. Beneficiario e instrumento usan la etiqueta BDNS exacta. Nominativas identificadas en el título. Una página filtrada vacía puede tener hasNext=true.',inputSchema:schema,annotations},async params=>resultado(await buscar(params)));
  registrar(server,schema,buscar,resultado,annotations);
  server.registerTool('verificar_plazos',{
    description:'Contrasta la BDNS con los periodos de la sede canaria o el BOE cuando se identifican. Devuelve fechas, condición, fuente, zona y avisos. No presupone elegibilidad.',
    inputSchema:{codigo_bdns:z.string().regex(/^[0-9]{1,10}$/)},annotations
  },async({codigo_bdns})=>{
    const d=await oficial(codigo_bdns);
    return resultado({codigo_bdns,descripcion:d.descripcion,plazo:await verificar(d)});
  });
  const {nominativas:omitida,...filtros}=schema;
  server.registerTool('buscar_oportunidades',{
    description:'Recorre páginas desde pagina (base cero). Separa convocatorias, dudas y exclusiones. Continuar con cobertura.siguiente_pagina y reintentar paginas_con_error. No afirmar ausencia si la cobertura es parcial.',
    inputSchema:{...filtros,plazo:z.enum(['abierto','futuro','7','30','']).default('abierto'),
      max_paginas:z.number().int().min(1).max(10).default(3)},annotations
  },async args=>resultado(await explorar(args)));
  server.registerTool('consultar_convocatoria',{
    description:'Consulta beneficiarios, territorio, procedimiento y plazos por código BDNS. Comprueba los plazos relativos en las bases.',
    inputSchema:{codigo_bdns:z.string().regex(/^[0-9]{1,10}$/)}, annotations
  },async ({codigo_bdns})=>{
    const d=await oficial(codigo_bdns);
    const campos=['codigoBDNS','descripcion','presupuestoTotal','tipoConvocatoria','fechaInicioSolicitud','fechaFinSolicitud',
      'textInicio','textFin','tiposBeneficiarios','regiones','sectores','urlBasesReguladoras','sedeElectronica'];
    const datos=Object.fromEntries(campos.map(k=>[k,d[k]]));
    return resultado({...datos,fuente:fuente+codigo_bdns,plazo:await verificar(d)});
  });
  return server;
}
