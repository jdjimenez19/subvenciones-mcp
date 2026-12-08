import { interpretarPlazo } from './plazos.mjs';
import { registrar } from './mejoras.mjs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

const api = 'https://www.accountingspain.com/subvenciones/api/';
const fuente = 'https://www.infosubvenciones.es/bdnstrans/GE/es/convocatoria/';
const territorios = ['', 'ES', 'ES61', 'ES24', 'ES12', 'ES53', 'ES70', 'ES13', 'ES41', 'ES42', 'ES51', 'ES52', 'ES43', 'ES11', 'ES30', 'ES62', 'ES22', 'ES21', 'ES23', 'ES63', 'ES64'];
const annotations = {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true};

async function consultar(ruta, params) {
  const response = await fetch(api + ruta + '?' + new URLSearchParams(params), {
    headers: {Accept: 'application/json'}, signal: AbortSignal.timeout(25000)
  });
  if (!response.ok) throw new Error('Consulta de la fuente no disponible (HTTP ' + response.status + ').');
  return response.json();
}
const resultado = data => ({content: [{type: 'text', text: JSON.stringify(data)}]});

export function crearServidor() {
  const server = new McpServer({name:'subvenciones-accounting-spain',version:'1.1.0'});
  const schema={texto:z.string().max(200).default(''),territorio:z.enum(territorios).default(''),administracion:z.enum(['','LOCAL','AUTONOMICA','ESTADO','OTROS']).default(''),pagina:z.number().int().min(0).max(999999).default(0),
    nominativas:z.enum(['','excluir','solo']).default(''),procedimiento:z.enum(['','competitiva','directa']).default(''),plazo:z.enum(['','abierto','fin','futuro','bases','7','30']).default(''),beneficiario:z.string().max(200).default(''),instrumento:z.string().max(200).default('')};
  async function buscar({texto,territorio,administracion,pagina,nominativas,procedimiento,plazo,beneficiario,instrumento}){
    const avanzado=Boolean(nominativas||procedimiento||plazo||beneficiario||instrumento);
    const params={q:texto,territorio,tipo:administracion,page:pagina};
    if(avanzado)Object.assign(params,{nominativas,proc:({competitiva:'comp',directa:'dir'})[procedimiento]||'',plazo,benef:beneficiario,ins:instrumento});
    const datos=await consultar(avanzado?'avanzada':'busqueda',params);
    for(const row of datos.content)row.fuente=fuente+row.numeroConvocatoria;
    return datos;
  }
  server.registerTool('buscar_subvenciones',{description:'Busca en España. Los filtros 7/30 usan la fecha BDNS y no certifican el plazo ordinario. Beneficiario e instrumento usan la etiqueta BDNS exacta. Nominativas identificadas en el título. Una página filtrada vacía puede tener hasNext=true.',inputSchema:schema,annotations},async params=>resultado(await buscar(params)));
  registrar(server,schema,buscar,resultado,annotations);
  server.registerTool('consultar_convocatoria',{
    description:'Consulta beneficiarios, territorio, procedimiento y plazos por código BDNS. Comprueba los plazos relativos en las bases.',
    inputSchema:{codigo_bdns:z.string().regex(/^[0-9]{1,10}$/)}, annotations
  },async ({codigo_bdns})=>{
    const datos=await consultar('ficha',{bdns:codigo_bdns});
    if (String(datos.codigoBDNS)!==codigo_bdns) throw new Error('La ficha no coincide con el código solicitado.');
    return resultado({...datos,fuente:fuente+codigo_bdns,plazo:interpretarPlazo(datos)});
  });
  return server;
}
