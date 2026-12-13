// Cada operación tiene su propio presupuesto, también bajo concurrencia en el Worker.
export function presupuesto(ms=42000, peticiones=44) {
  return {hasta: Date.now()+ms, restantes:peticiones, reintentos:0};
}

export async function leer(url,{tipo='json',limite=presupuesto(),timeout=12000}={}) {
  for (let intento=0; ; intento++) {
    const ms=Math.min(timeout,limite.hasta-Date.now());
    if (ms<1 || limite.restantes<1) throw Error('Se alcanzó el límite de tiempo o consultas.');
    limite.restantes--;
    let espera=250, repetir=true;
    try {
      const r=await fetch(url,{headers:{Accept:tipo==='json'?'application/json':'text/html'},
        redirect:'manual',signal:AbortSignal.timeout(ms)});
      if (!r.ok) {
        repetir=[408,429,500,502,503,504].includes(r.status);
        const retry=r.headers.get('Retry-After');
        if (retry) {
          const demora=/^\d+$/.test(retry)?Number(retry)*1000:Date.parse(retry)-Date.now();
          if (Number.isFinite(demora)) espera=Math.max(espera,demora);
        }
        await r.body?.cancel();
        throw Error('Consulta de la fuente no disponible (HTTP '+r.status+').');
      }
      return tipo==='json'?await r.json():await r.text();
    } catch (error) {
      if (!repetir || intento || espera>2000 || Date.now()+espera>=limite.hasta || limite.restantes<1) throw error;
      limite.reintentos++;
      await new Promise(resolve=>setTimeout(resolve,espera));
    }
  }
}

export const enlaceBDNS=id=>'https://www.infosubvenciones.es/bdnstrans/GE/es/convocatoria/'+id;

export async function oficial(id,limite) {
  if (!/^\d{1,10}$/.test(String(id))) throw Error('Código BDNS inválido.');
  const d=await leer('https://www.infosubvenciones.es/bdnstrans/api/convocatorias?numConv='+id,{limite});
  if (String(d?.codigoBDNS)!==String(id)) throw Error('Código BDNS inesperado');
  return d;
}
