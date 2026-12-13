export const normalizar = valor => String(valor ?? '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

export const esNominativa = titulo => /\bnomin(?:ativ|ad)[ao]s?\b|\bnominativamente\b/.test(
  normalizar(titulo).replace(/\bno nomin(?:ativ|ad)[ao]s?\b/g,''));

export function clasificarAcceso(ficha) {
  const texto = ficha.descripcion ?? ficha.titulo ?? '';
  const t = normalizar(texto);
  const tipo = normalizar(ficha.tipoConvocatoria);
  const excluir = motivo => ({estado:'excluir', motivo});
  if (esNominativa(t)) return excluir('Nominativa indicada en el título.');
  if (/\b(?:p|procedimientos?) arbitral(?:es)? laboral(?:es)?\b/.test(t))
    return excluir('Procedimiento arbitral laboral individual.');
  if (/\bliquidacion (?:definitiva |provisional )?de (?:las )?aportaciones concedidas a\b/.test(t))
    return excluir('Liquidación de aportaciones ya concedidas.');
  const destinatario = /\b(?:a favor de|a la|con la|para la|a) (?:la )?(?:fundacion|asociacion|entidad|sociedad) [a-z0-9]/.test(t);
  const mercantil = /\b(?:a|con|para) (?:[a-z0-9]+ ){1,12}(?:s l u|s l|s a|slu|sl|sau)\b/.test(t);
  const convenio = /\b(?:conv|convenio|encomienda)\b/.test(t);
  if (convenio && /\bcon (?:la )?entidad [a-z0-9]/.test(t))
    return excluir('Convenio con una entidad concreta.');
  const concreta = ficha.nombreBeneficiario || ficha.beneficiario || destinatario || mercantil;
  if (concreta && (convenio || /\b(?:subvencion|ayuda|aportacion|concesion)\b/.test(t)))
    return excluir('Destinatario individual identificado en la convocatoria.');
  if (/\bconcurrencia competitiva\b/.test(tipo) || /programa de (?:la )?contratacion|incentivos? a la contratacion/.test(t+' '+tipo)
      || /\bauto\s*\+/i.test(texto) || (tipo.includes('directa canonica') && /\bconvocatoria\b/.test(t)))
    return {estado:'candidata',motivo:'Convocatoria general sin destinatario individual identificado.'};
  return {estado:'revisar',motivo:'No se acredita una convocatoria general. Revisar destinatarios y bases.'};
}
