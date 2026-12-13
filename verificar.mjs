import { interpretarPlazo } from './plazos.mjs';
import { extraerPeriodos } from './sede.mjs';
import { leer, presupuesto } from './fuentes.mjs';

const sede='https://sede.gobiernodecanarias.org/sede/tramites/';
const boc='https://www.gobiernodecanarias.org/boc/';
const boe='https://www.boe.es/diario_boe/txt.php?id=';
const meses='enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const dos=n=>String(n).padStart(2,'0');
const limpio=s=>s.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/\s+/g,' ').trim();
const codigoEn=(html,id)=>new RegExp('(?:/convocatorias?/|BDNS\\s*\\(Identif\\.\\)\\s*:\\s*)'+id+'(?![0-9])','i').test(html);

// La sede puede reutilizar un trámite cada año. Los vínculos identifican la convocatoria,
// nunca se acepta una fecha por semejanza del título o por el número del trámite solo.
const boletinesCanarios=new Map([
  ['909747','2026/117/2035.html'],['909748','2026/117/2036.html'],
  ['902259','2026/089/1549.html'],['941865','2026/233/4051.html']
]);
function tramite(d) {
  for (const valor of [d.sedeElectronica,d.urlBasesReguladoras]) {
    const m=String(valor||'').trim().match(/^https?:\/\/\s*sede\.(?:gobiernodecanarias\.org|gobcan\.es)\/(?:[a-z_]+\/)*tramites\/(\d{1,8})\/?(?:[?#].*)?$/i);
    if(m) return sede+m[1];
  }
}

export function seleccionar(periodos,zona,ahora) {
  const partes=new Intl.DateTimeFormat('sv-SE',{timeZone:zona,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(ahora);
  const t=Object.fromEntries(partes.map(x=>[x.type,x.value]));
  const hoy=t.year+'-'+t.month+'-'+t.day+'T'+t.hour+':'+t.minute;
  const ventanas=periodos.map(p=>({...p,estado:hoy<p.inicio+'T'+(p.hora_inicio||'00:00')?'no_iniciado':
    hoy>p.fin+'T'+p.hora_fin?'cerrado':'ordinario_abierto'}));
  const abiertas=ventanas.filter(p=>p.estado==='ordinario_abierto');
  const actual=abiertas[0]??ventanas.find(p=>p.estado==='no_iniciado')??ventanas.at(-1);
  if (!actual || abiertas.length>1) return null;
  return {periodos:ventanas,estado:actual.estado,zona_horaria:zona,inicio_ordinario:actual.inicio,
    cierre_ordinario:actual.fin,hora_cierre:actual.hora_fin,condicion:actual.condicion||null};
}

function fecha(s) {
  const m=s.match(/^(\d{1,2}) de ([a-z]+) de (\d{4})$/i);
  if (!m) return null;
  const iso=m[3]+'-'+dos(meses.indexOf(m[2].toLowerCase())+1)+'-'+dos(m[1]);
  return Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso)?iso:null;
}

export function plazoBOE(html,id) {
  const s=limpio(html);
  if (!codigoEn(s,id)) return null;
  // Solo ventanas absolutas que explicitan hora peninsular y ambas fechas.
  const patron=/plazo de presentaci[oó]n de (?:las )?solicitudes(?: y documentaci[oó]n anexa)? comenzar[aá] el (?:d[ií]a )?(\d{1,2} de [a-z]+ de \d{4})(?:,? a las (\d{1,2}:\d{2}) \(hora peninsular\),?)? y finalizar[aá] el (\d{1,2} de [a-z]+ de \d{4}),? a las (\d{1,2}:\d{2})(?: horas del mediod[ií]a, | \()hora peninsular/gi;
  const matches=[...s.matchAll(patron)];
  if (matches.length!==1) return null;
  const [,a,h,b,f]=matches[0];
  const inicio=fecha(a),fin=fecha(b);
  if(!inicio||!fin||inicio>fin||[h,f].some(v=>v&&!/^([01]?\d|2[0-3]):[0-5]\d$/.test(v))) return null;
  return {inicio,fin,hora_inicio:h?.padStart(5,'0')??null,hora_fin:f.padStart(5,'0'),condicion:''};
}

export async function verificar(d,ahora=new Date(),limite=presupuesto()) {
  const base=interpretarPlazo(d,ahora), id=String(d.codigoBDNS);
  if (!/^\d{1,10}$/.test(id)) throw Error('Código BDNS inválido.');
  if (id==='932993') return base;
  const url=tramite(d);
  const anuncios=(d.anuncios||[]).filter(a=>/^BOE-B-\d{4}-\d+$/.test(a.cve));
  const enlaces=[...new Set(anuncios.map(a=>boe+a.cve))];
  const pendiente=motivo=>({...base,estado:'por_verificar',verificacion:'por_verificar',
    inicio_ordinario:null,cierre_ordinario:null,avisos:[motivo],fuentes:[base.fuente,...(url?[url]:[]),...enlaces]});
  if (!url && !enlaces.length && !base.inicio_ordinario && base.estado==='ordinario_abierto')
    return pendiente('Falta la fecha de apertura. Revisar la convocatoria.');
  const html=u=>leer(u,{tipo:'html',limite,timeout:6500});
  try {
    let rango,fuente,fuentes=[base.fuente];
    if (url) {
      const pagina=await html(url);
      const ids=new Set(Array.from(pagina.matchAll(/\/convocatorias?\/(\d{1,10})\b/gi),m=>m[1]));
      if (ids.size && !ids.has(id)) return pendiente('La sede enlaza otra convocatoria o varias anualidades.');
      const periodos=extraerPeriodos(pagina);
      if (!periodos.length || periodos.some((p,i)=>p.inicio+'T'+p.hora_inicio>p.fin+'T'+p.hora_fin || (i && p.inicio<=periodos[i-1].fin))
          || periodos.length!==[...pagina.matchAll(/\bid=["']txt_inicio\d+["']/gi)].length)
        return pendiente('Periodos incompletos, solapados o sin fecha válida.');
      if (ids.size>1) {
        const desde=periodos[0].inicio.slice(0,4), hasta=periodos.at(-1).fin.slice(0,4);
        const anualidad=desde===hasta?desde:desde+'-'+hasta;
        const vinculados=new Set(Array.from(pagina.matchAll(/\/convocatorias?\/(\d{1,10})\b[^>]*>([^<]*)<\/a>/gi))
          .filter(m=>m[2].replace(/\s*[-–/]\s*/g,'-').includes(anualidad)).map(m=>m[1]));
        if(vinculados.size!==1 || !vinculados.has(id)) return pendiente('La sede reutiliza el trámite para varias anualidades.');
      }
      const ruta=boletinesCanarios.get(id);
      if (ruta) {
        const anuncio=boc+ruta;
        if(!codigoEn(limpio(await html(anuncio)),id)) return pendiente('El código del BOC no coincide.');
        if (!ids.size && !pagina.includes('/boc/'+ruta)) return pendiente('No se pudo vincular la sede al extracto del BOC.');
        fuentes.push(anuncio);
      } else if(!ids.has(id)) return pendiente('La sede no identifica inequívocamente esta convocatoria.');
      rango=seleccionar(periodos,'Atlantic/Canary',ahora);
      if (!rango || (rango.estado==='ordinario_abierto' && /gesti[oó]n telem[aá]tica[^.]{0,160}fuera de plazo/i.test(limpio(pagina))))
        return pendiente('Periodos ambiguos o trámite desactivado. Revisar la sede.');
      fuente=url;
    } else if (enlaces.length) {
      if (enlaces.length!==1) return pendiente('Hay varios anuncios en el BOE. Revisar posibles modificaciones.');
      fuente=enlaces[0];
      const p=plazoBOE(await html(fuente),id);
      if(!p) return pendiente('El BOE no ofrece una ventana absoluta reconocible. Revisar las bases.');
      if ((base.bdns.fechaInicioSolicitud && p.inicio!==base.bdns.fechaInicioSolicitud) ||
          (base.bdns.fechaFinSolicitud && p.fin!==base.bdns.fechaFinSolicitud)) return pendiente('Discrepancia entre BOE y BDNS.');
      rango=seleccionar([p],'Europe/Madrid',ahora);
    } else return base;
    const avisos=[];
    if(base.bdns.fechaFinSolicitud && base.bdns.fechaFinSolicitud!==rango.periodos.at(-1).fin)
      avisos.push('La sede y la fecha estructurada de la BDNS difieren. Se conserva la fecha de la sede.');
    return {...base,...rango,fuente,fuentes:[...fuentes,fuente],verificacion:'verificado_fuente_oficial',avisos};
  } catch {
    return {...pendiente('No se pudo contrastar el plazo en la fuente oficial. Reintentar.'),error_fuente:true};
  }
}
