import { getDocumentProxy } from 'unpdf';
import { z } from 'zod';
import { oficial } from './fuentes.mjs';
import { verificar } from './verificar.mjs';
import { interpretarPlazo } from './plazos.mjs';

const api = 'https://www.infosubvenciones.es/bdnstrans/api/';
const fuente = 'https://www.infosubvenciones.es/bdnstrans/GE/es/convocatoria/';
const codigo = z.string().regex(/^[0-9]{1,10}$/);
const texto = z.string().trim().min(1).max(180);
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const etiquetas = valores => (valores ?? []).map(x => x.descripcion?.trim()).filter(Boolean);

const categorias = {
  documentacion:/documentación|documentos? (?:que|a presentar|acreditativo)|declaración responsable|certificado/i,
  anexos:/anex[oa]\s+[\dIVX]+\b/i,
  presentacion:/sede electrónica|registro electrónico|presentar(?:se)? (?:en|a través)/i,
  plazos:/plazo de (?:presentación|solicitud)|días (?:hábiles|naturales)/i,
  requisitos:/beneficiari[oa]s?|podrán (?:solicitar|optar)|requisitos|actividad subvencionable/i,
};

async function leerBases(d, seleccionado) {
  const adjuntos=(d.documentos??[]).map(x=>({id:String(x.id),nombre:x.nombreFic,descripcion:x.descripcion,url:api+'convocatorias/documentos?idDocumento='+encodeURIComponent(x.id)}));
  const pdfs=adjuntos.filter(x=>/\.pdf$/i.test(x.nombre));
  const doc=seleccionado ? pdfs.find(x=>x.id===seleccionado) : pdfs.find(x=>/bases|convocatoria/i.test(x.nombre))??pdfs[0];
  if(seleccionado && !doc) throw Error('Ese PDF no figura en esta convocatoria.');
  const datos={adjuntos,bases:d.urlBasesReguladoras??null,documento:doc??null,evidencias:[],avisos:[]};
  if(!doc){datos.avisos.push('Sin PDF adjunto legible. Consultar las bases enlazadas.');return datos}
  const meta=d.documentos.find(x=>String(x.id)===doc.id);
  if(meta.long>4000000){datos.avisos.push('El PDF supera el máximo de 4 MB. Revisar el original.');return datos}
  let pdf;
  try {
    const r=await fetch(doc.url,{signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw Error();
    const bytes=new Uint8Array(await r.arrayBuffer());
    if(bytes.length>4000000)throw Error();
    pdf=await getDocumentProxy(bytes,{useSystemFonts:false});
    for(let pagina=1;pagina<=Math.min(pdf.numPages,40);pagina++){
      const page=await pdf.getPage(pagina);
      const contenido=await page.getTextContent();
      const lineas=contenido.items.map(x=>(x.str??'')+(x.hasEOL?'\n':' ')).join('');
      const parrafos=lineas.split(/(?<=[.;:])\s+|\n\s*\n/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);
      for(const [tema,patron] of Object.entries(categorias)){
        if(datos.evidencias.filter(x=>x.tema===tema).length>=10)continue;
        const cita=parrafos.find(x=>patron.test(x));
        if(cita){const i=Math.max(0,cita.search(patron)-110);datos.evidencias.push({tema,pagina,cita:cita.slice(i,i+650),fuente:doc.url});}
      }
      page.cleanup();
    }
    if(pdf.numPages>40)datos.avisos.push('Se han revisado las primeras 40 páginas.');
    if(!datos.evidencias.length)datos.avisos.push('Sin texto pertinente extraíble. Puede necesitar OCR o revisión manual.');
  }catch{datos.avisos.push('No se pudo leer el PDF. Revisar el original.');}
  finally{if(pdf)await pdf.cleanup()}
  return datos;
}

export function clasificar(d,perfil,ahora,plazo=interpretarPlazo(d,ahora)){
  const cumple=[], no_cumple=[], pendiente=[];
  for(const [campo,lista] of [['beneficiario',etiquetas(d.tiposBeneficiarios)],['actividad',etiquetas(d.sectores)],['territorio',etiquetas(d.regiones)]]){
    const valor=perfil[campo];
    if(!valor)continue;
    const coincide=lista.some(x=>norm(x)===norm(valor));
    const region=/^ES[0-9A-Z]{0,4}$/.test(valor) && lista.some(x=>{const c=x.split(' - ')[0];return c==='ES'||valor===c||valor.startsWith(c)&&c.startsWith('ES')});
    (coincide||region?cumple:pendiente).push({criterio:campo,perfil:valor,registro:lista});
  }

  if(plazo.estado==='admision_con_penalizacion')no_cumple.push({
    criterio:'Plazo ordinario vencido. Todavía se admite la solicitud con penalización.',
    fecha:plazo.cierre_ordinario, admision_hasta:plazo.cierre_con_penalizacion
  });
  if(plazo.estado==='cerrado')no_cumple.push({
    criterio:plazo.cierre_con_penalizacion?'Plazo definitivo cerrado':'Plazo ordinario vencido',
    fecha:plazo.cierre_con_penalizacion??plazo.cierre_ordinario
  });
  if(plazo.estado==='por_verificar')pendiente.push({criterio:'Plazo de presentación. Revisar la fuente oficial.'});
  if(plazo.condicion)pendiente.push({criterio:'Comprobar el periodo aplicable',condicion:plazo.condicion});
  if(perfil.proyecto)pendiente.push({criterio:'Proyecto subvencionable',perfil:perfil.proyecto});
  return {cumple,no_cumple,pendiente,plazo,alcance:'Coincidencias con la ficha. Contrastar el perfil con las citas y resolver los pendientes antes de afirmar elegibilidad.'};
}

async function hash(valor){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(valor)));
  return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
}
const firma=z.string().regex(/^[a-f0-9]{64}$/);
const muestra=z.object({consulta:firma,fecha:z.string().datetime(),fichas:z.array(z.object({id:codigo,plazo:firma,bases:firma})).max(12)});
async function observar(id){
  const d=await oficial(id);
  const docs=(d.documentos??[]).map(x=>[x.id,x.datMod,x.long,x.nombreFic]).sort((a,b)=>Number(a[0])-Number(b[0]));
  return {id,plazo:await hash([d.fechaInicioSolicitud,d.fechaFinSolicitud,d.textInicio,d.textFin]),bases:await hash([d.urlBasesReguladoras,d.descripcionBasesReguladoras,docs])};
}

export function registrar(server,schemas,buscar,resultado,annotations){
  const registrar=(nombre,description,inputSchema,fn)=>server.registerTool(nombre,{description,inputSchema,annotations},async args=>resultado(await fn(args)));
  registrar('evaluar_encaje','Contrasta un perfil anónimo con la ficha y los requisitos citados de las bases. Usar etiquetas oficiales o código territorial. No incluir datos privados.',{
    codigo_bdns:codigo,perfil:z.object({beneficiario:texto.optional(),territorio:texto.optional(),actividad:texto.optional(),proyecto:texto.optional()}).refine(x=>Object.keys(x).length>0)
  },async({codigo_bdns,perfil})=>{
    const d=await oficial(codigo_bdns);const bases=await leerBases(d);
    return {fuente:fuente+codigo_bdns,...clasificar(d,perfil,undefined,await verificar(d)),requisitos:bases.evidencias.filter(x=>x.tema==='requisitos'),bases:bases.bases,avisos:bases.avisos};
  });
  registrar('preparar_solicitud','Extrae del PDF oficial citas por página sobre documentación, anexos, sede, requisitos y plazos. Para revisar otro adjunto, indica su id.',{codigo_bdns:codigo,documento:codigo.optional()},async({codigo_bdns,documento})=>{
    const d=await oficial(codigo_bdns);const bases=await leerBases(d,documento);
    const plazo=await verificar(d);
    return {fuente:fuente+codigo_bdns,sede:d.sedeElectronica,inicio:d.fechaInicioSolicitud||d.textInicio,fin:plazo.cierre_ordinario,plazo,...bases,pendiente_de_verificar:Object.keys(categorias).filter(k=>!bases.evidencias.some(x=>x.tema===k))};
  });
  registrar('detectar_novedades','Compara una página de búsqueda con una revisión previa. Conserva la búsqueda y la revision devuelta en tu cliente y reenvíalas en la próxima consulta. La primera consulta establece la referencia.',{busqueda:z.object(schemas),anterior:muestra.optional()},async({busqueda,anterior})=>{
    const consulta=await hash(busqueda);
    if(anterior&&anterior.consulta!==consulta)throw Error('La revisión pertenece a una búsqueda o página diferente.');
    const lista=await buscar(busqueda);
    const ids=lista.content.map(x=>String(x.numeroConvocatoria));
    const prev=new Map((anterior?.fichas??[]).map(x=>[x.id,x]));
    const observadas=new Map();
    const todas=[...new Set([...ids,...prev.keys()])];
    for(let i=0;i<todas.length;i+=3)for(const ficha of await Promise.all(todas.slice(i,i+3).map(observar)))observadas.set(ficha.id,ficha);
    const cambios=[];
    for(const [id,antes] of prev){
      const nueva=observadas.get(id);const campos=['plazo','bases'].filter(k=>antes[k]!==nueva[k]);
      if(campos.length)cambios.push({id,campos,fuente:fuente+id});
    }
    return {busqueda,primera_revision:!anterior,nuevas_en_esta_pagina:anterior?ids.filter(id=>!prev.has(id)).map(id=>({id,fuente:fuente+id})):[],cambios,hasNext:lista.hasNext??busqueda.pagina+1<lista.totalPages,revision:{consulta,fecha:new Date().toISOString(),fichas:ids.map(id=>observadas.get(id))},alcance:'Una página por revisión. Detecta fechas y cambios registrados en los enlaces o metadatos de las bases y adjuntos. Una entrada en la página no implica una nueva publicación.'};
  });
}
