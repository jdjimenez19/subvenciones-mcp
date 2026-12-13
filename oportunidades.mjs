import { clasificarAcceso, esNominativa, normalizar } from './filtro.mjs';
import { enlaceBDNS, leer, oficial, presupuesto } from './fuentes.mjs';
import { verificar } from './verificar.mjs';

const etiquetas=['PERSONAS FÍSICAS QUE NO DESARROLLAN ACTIVIDAD ECONÓMICA','PERSONAS JURÍDICAS QUE NO DESARROLLAN ACTIVIDAD ECONÓMICA',
  'PYME Y PERSONAS FÍSICAS QUE DESARROLLAN ACTIVIDAD ECONÓMICA','GRAN EMPRESA','SIN INFORMACION ESPECIFICA'];
const listado='https://www.accountingspain.com/subvenciones/api/busqueda?';

export async function paginaOrigen(filtro,pagina,limite) {
  const p=new URLSearchParams({q:filtro.texto||'',territorio:filtro.territorio||'',tipo:filtro.administracion||'',page:pagina});
  const benef=etiquetas.findIndex(e=>normalizar(e)===normalizar(filtro.beneficiario))+1;
  if(benef) p.set('tiposBeneficiario',String(benef));
  if(filtro.nominativas==='solo'&&!filtro.texto)p.set('q','nomin');
  const datos=await leer(listado+p,{limite});
  if(!Array.isArray(datos?.content)||!Number.isInteger(datos.totalPages)||datos.totalPages<0 ||
    datos.content.some(row=>!/^\d{1,10}$/.test(String(row?.numeroConvocatoria)))) throw Error('Página BDNS incompleta.');
  return datos;
}

function coincide(f,d) {
  const tipo=normalizar(d.tipoConvocatoria);
  if(f.procedimiento==='competitiva'&&!tipo.includes('concurrencia competitiva'))return false;
  if(f.procedimiento==='directa'&&!tipo.includes('concesion directa'))return false;
  const contiene=(lista,v)=>!v||lista?.some(x=>normalizar(x.descripcion)===normalizar(v));
  return contiene(d.tiposBeneficiarios,f.beneficiario)&&contiene(d.instrumentos,f.instrumento);
}

export function enPlazo(p,filtro,ahora) {
  if(!filtro) return true;
  if(filtro==='bases')return p.estado==='por_verificar';
  if(filtro==='fin')return p.estado==='cerrado';
  if(filtro==='futuro')return p.estado==='no_iniciado';
  if(p.estado!=='ordinario_abierto')return false;
  if(filtro==='abierto')return true;
  const hoy=new Intl.DateTimeFormat('sv-SE',{timeZone:p.zona_horaria||'Europe/Madrid'}).format(ahora);
  const dias=(Date.parse(p.cierre_ordinario)-Date.parse(hoy))/86400000;
  return dias>=0 && dias<=Number(filtro);
}

export async function explorar(f,{simple=false,ahora=new Date(),limite=presupuesto(),listar=paginaOrigen,
  detalle=oficial,resolver=verificar}={}) {
  const content=[],revisar=[],errores=[],excluidas=[],vistas=new Set(),paginas=[];
  let examinadas=0,duplicadas=0,pagina=f.pagina??0,hayMas=true,total=null,candidatas=null;
  const max=simple?1:(f.max_paginas??3);
  const plazo=f.plazo??'abierto';
  async function procesar(row) {
    const id=String(row.numeroConvocatoria);
    if(vistas.has(id)){duplicadas++;return}
    vistas.add(id);
    const nominativa=esNominativa(row.descripcion);
    if(simple && ((f.nominativas==='solo'&&!nominativa)||(f.nominativas==='excluir'&&nominativa)))return;
    if(!simple){
      const previa=clasificarAcceso(row);
      if(previa.estado==='excluir'){excluidas.push({codigo_bdns:id,motivo:previa.motivo});return}
    }
    try{
      const d=await detalle(id,limite);
      if(!coincide(f,d))return;
      const acceso=clasificarAcceso(d);
      if(!simple&&acceso.estado==='excluir'){excluidas.push({codigo_bdns:id,motivo:acceso.motivo});return}
      const p=await resolver(d,ahora,limite);
      if(p.error_fuente)errores.push({pagina,codigo_bdns:id,motivo:p.avisos[0]});
      const item={...row,fuente:enlaceBDNS(id),plazo:p};
      for(const k of ['tipoConvocatoria','fechaInicioSolicitud','fechaFinSolicitud','textInicio','textFin','tiposBeneficiarios','instrumentos'])
        item[k]=d[k]??null;
      if(!simple)item.acceso=acceso;
      if(!simple && (p.estado==='por_verificar'||p.estado==='admision_con_penalizacion'||acceso.estado==='revisar')){
        if(p.estado==='por_verificar'||p.estado==='admision_con_penalizacion'||enPlazo(p,plazo,ahora))return {revisar:item};
        return;
      }
      if(enPlazo(p,plazo,ahora)) return {content:item};
      if(simple&&p.estado==='por_verificar')return {revisar:item};
    } catch(error) {
      errores.push({pagina,codigo_bdns:id,motivo:error.message});
    }
  }
  for(let n=0;n<max && hayMas && pagina<=999999;n++){
    if(limite.restantes<1 || Date.now()>=limite.hasta || (n>0 && limite.restantes<13))break;
    let datos;
    try{datos=await listar(f,pagina,limite)}
    catch(e){
      if(simple)throw e;
      errores.push({pagina,motivo:e.message});break;
    }
    total=datos.totalPages;candidatas=datos.totalElements;
    paginas.push(pagina);
    examinadas+=datos.content.length;
    for(let i=0;i<datos.content.length;i+=3){
      const grupo=await Promise.all(datos.content.slice(i,i+3).map(procesar));
      for(const resultado of grupo){
        if(resultado?.content)content.push(resultado.content);
        if(resultado?.revisar)revisar.push(resultado.revisar);
      }
    }
    pagina++;
    hayMas=pagina<total;
  }
  const pendientes=[...new Set(errores.map(e=>e.pagina))].sort((a,b)=>a-b);
  const siguiente=hayMas?pagina:null;
  const desde=f.pagina??0;
  const cobertura={desde,paginas,examinadas,duplicadas,pendientes_de_revision:revisar.length,reintentos:limite.reintentos,
    paginas_con_error:pendientes,errores,siguiente_pagina:siguiente,
    completa:desde===0&&!hayMas&&!errores.length};
  // El seguimiento antiguo no debe guardar una revisión incompleta como línea base.
  if(simple&&errores.length)throw Error('Página incompleta. Reintentar página '+desde+'. '+errores[0].motivo);
  return {content,revisar,excluidas,cobertura,page:desde,scanned:examinadas,hasNext:hayMas,
    candidatePages:total,candidateTotal:candidatas,totalPages:null,totalElements:null,
    alcance:'Cobertura del listado. Revisar las fichas dudosas y las páginas con error. Los plazos informados por la BDNS no acreditan crédito ni elegibilidad.'};
}
