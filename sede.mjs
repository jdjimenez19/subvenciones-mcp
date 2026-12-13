/* Extract submission periods from the public Sede HTML without a DOM. */

const decodeEntities = (value) => String(value)
  .replace(/&#x([\da-f]+);?/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);?/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
  .replace(/&([a-z][a-z\d]+);/gi, (entity, name) => {
    const entities = {
      amp: '&', apos: "'", gt: '>', lt: '<', nbsp: ' ', quot: '"',
      aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
      Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
      ntilde: 'ñ', Ntilde: 'Ñ',uuml: 'ü', Uuml: 'Ü',
    };
    return Object.hasOwn(entities, name) ? entities[name] : entity;
  });

const plainText = (html) => decodeEntities(String(html)
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/\s+/g, ' ')).trim();

const normalized = (html) => plainText(html)
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function parseFecha(raw) {
  const text = plainText(raw).replace(/^Fecha\s+(?:Inicio|Fin)\s*:\s*/i, '').trim();
  const match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{1,2})$/);
  if (!match) return null;
  const [, d, m, y, h, min] = match;
  const day = Number(d), month = Number(m), year = Number(y);
  const hour = Number(h), minute = Number(min);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day
      || hour > 23 || minute > 59) return null;
  return {
    date: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

function spanValue(region, id) {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<span\\b(?=[^>]*\\bid\\s*=\\s*["']${escaped}["'])[^>]*>([\\s\\S]*?)<\\/span\\s*>`, 'i');
  return re.exec(region)?.[1] ?? null;
}

function presentationSections(html) {
  const sections = [];
  const dtRe = /<dt\b[^>]*>([\s\S]*?)<\/dt\s*>/gi;
  let match;
  while ((match = dtRe.exec(html))) {
    if (!normalized(match[1]).includes('plazo de presentacion')) continue;
    const start = dtRe.lastIndex;
    const next = /<dt\b|<\/dl\s*>/ig;
    next.lastIndex = start;
    const endMatch = next.exec(html);
    sections.push(html.slice(start, endMatch ? endMatch.index : html.length));
  }
  return sections;
}

/**
 * Parse the submission dates shown in Sede's "Plazo de presentación" section.
 * A period is returned only when both dates and times are complete and valid.
 * @param {string} html
 * @returns {{inicio:string,fin:string,hora_inicio:string,hora_fin:string,condicion:string}[]}
 */
export function extraerPeriodos(html) {
  if (typeof html !== 'string' || !html) return [];
  const periods = [];
  for (const section of presentationSections(html)) {
    const starts = [...section.matchAll(/<span\b(?=[^>]*\bid\s*=\s*["']txt_inicio(\d+)["'])[^>]*>([\s\S]*?)<\/span\s*>/gi)];
    for (let i = 0; i < starts.length; i++) {
      const startMatch = starts[i];
      const number = startMatch[1];
      const finRaw = spanValue(section, `txt_fin${number}`);
      if (finRaw === null) continue;
      const inicio = parseFecha(startMatch[2]);
      const fin = parseFecha(finRaw);
      if (!inicio || !fin) continue;

      const afterEnd = section.slice(startMatch.index + startMatch[0].length);
      const nextStart = starts[i + 1];
      const untilNext = nextStart ? afterEnd.slice(0, nextStart.index - startMatch.index - startMatch[0].length) : afterEnd;
      const condMatch = /Condici(?:ó|o|&oacute;|&#243;|&#xF3;)n\s*:\s*(?:<span\b[^>]*class\s*=\s*["'][^"']*\bli_dd\b[^"']*["'][^>]*>([\s\S]*?)<\/span\s*>|([^<\r\n]*))/i.exec(untilNext);
      let condicion = condMatch ? plainText(condMatch[1] ?? condMatch[2]) : '';
      condicion = condicion.replace(/^[-–—]\s*/, '').trim();
      periods.push({
        inicio: inicio.date,
        fin: fin.date,
        hora_inicio: inicio.time,
        hora_fin: fin.time,
        condicion,
      });
    }
  }
  return periods;
}
