// Extracción y validación de facturas españolas (reglas, sin IA).
// Todo se ejecuta en el navegador; no se envía nada a ningún servidor.

const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };

// ---------- NIF / CIF ----------
const NIF_LETRAS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const ID_RE = /\b([A-HJNPQRSUVW][-\s]?\d{7}[-\s]?[0-9A-J]|\d{8}[-\s]?[A-Z]|[XYZ][-\s]?\d{7}[-\s]?[A-Z])\b/g;

export function normalizaId(s) { return (s || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); }

export function validaId(raw) {
  const id = normalizaId(raw);
  if (/^\d{8}[A-Z]$/.test(id)) return NIF_LETRAS[+id.slice(0, 8) % 23] === id[8];
  if (/^[XYZ]\d{7}[A-Z]$/.test(id)) {
    const n = +('XYZ'.indexOf(id[0]) + id.slice(1, 8));
    return NIF_LETRAS[n % 23] === id[8];
  }
  if (/^[A-HJNPQRSUVW]\d{7}[0-9A-J]$/.test(id)) {
    const d = id.slice(1, 8).split('').map(Number);
    const par = d[1] + d[3] + d[5];
    const impar = [d[0], d[2], d[4], d[6]].reduce((a, x) => a + Math.floor(x * 2 / 10) + (x * 2) % 10, 0);
    const c = (10 - (par + impar) % 10) % 10;
    const ctrl = id[8];
    const letra = 'JABCDEFGHI'[c];
    if ('PQRSNW'.includes(id[0])) return ctrl === letra;
    if ('ABEH'.includes(id[0])) return ctrl === String(c);
    return ctrl === String(c) || ctrl === letra;
  }
  return false;
}

// ---------- Importes ----------
const IMPORTE_RE = /-?\s?(?:\d{1,3}(?:\.\d{3})+,\d{2}|\d+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})(?!\d)/g;

export function parseImporte(s) {
  let t = s.replace(/\s/g, '');
  if (/,\d{2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(/,/g, '');
  return Math.round(parseFloat(t) * 100) / 100;
}

function importes(linea) {
  const sinPct = linea.replace(/\d{1,2}(?:[.,]\d+)?\s*%/g, ' ');
  return (sinPct.match(IMPORTE_RE) || []).map(parseImporte);
}
function ultimoImporte(linea) { const a = importes(linea); return a.length ? a[a.length - 1] : null; }
function porcentaje(linea) { const m = linea.match(/(\d{1,2}(?:[.,]\d+)?)\s*%/); return m ? parseFloat(m[1].replace(',', '.')) : null; }

// ---------- Fechas ----------
function fechaEnLinea(l) {
  let m = l.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b/);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = l.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = l.toLowerCase().match(/\b(\d{1,2})\s+de\s+([a-záéíóú]+)\s+(?:de\s+)?(\d{4})\b/);
  if (m && MESES[m[2]]) return iso(+m[3], MESES[m[2]], +m[1]);
  return null;
}
function iso(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// ---------- Extracción ----------
export function extraer(texto, miId = '') {
  const lineas = texto.split(/\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const mio = normalizaId(miId);
  const r = { emisor: null, nif: null, numero: null, fecha: null, base: null, tipoIva: null,
    cuotaIva: null, tipoRet: null, retencion: null, total: null };

  // NIF del emisor: el primero que no sea el tuyo
  for (const l of lineas) {
    for (const m of l.matchAll(ID_RE)) {
      const id = normalizaId(m[1]);
      if (id !== mio && !r.nif) r.nif = id;
    }
  }
  // Emisor: primera línea con letras antes del NIF que no sea un rótulo
  for (const l of lineas) {
    if (/^(factura|invoice)\b/i.test(l) || /^(cif|nif)\b/i.test(l)) continue;
    if (/[a-záéíóúñ]{3}/i.test(l)) { r.emisor = l; break; }
  }
  // Número
  for (const l of lineas) {
    const m = l.match(/(?:n[ºo°]\.?\s*(?:de\s+)?factura|n[úu]mero\s+de\s+factura|factura\s*(?:n[ºo°]\.?|n[úu]mero)?|invoice\s*(?:n[ºo°]|number)?)\s*[:#]?\s*#?\s*([A-Z0-9][A-Z0-9\-\/.]{2,})/i);
    if (m && /\d/.test(m[1])) { r.numero = m[1].replace(/[.]$/, ''); break; }
  }
  // Fecha: preferir la línea que dice "fecha"
  const lf = lineas.find(l => /fecha/i.test(l) && fechaEnLinea(l));
  r.fecha = lf ? fechaEnLinea(lf) : (lineas.map(fechaEnLinea).find(Boolean) || null);

  // Importes
  for (const l of lineas) {
    const low = l.toLowerCase();
    if (/base imponible|subtotal|importe neto|base\b/.test(low) && r.base === null) r.base = ultimoImporte(l);
    else if (/(retenci[oó]n|irpf)/.test(low)) {
      r.tipoRet = porcentaje(l); const v = ultimoImporte(l); r.retencion = v === null ? null : Math.abs(v);
    } else if (/\biva\b/.test(low) && !/total/.test(low)) {
      r.tipoIva = porcentaje(l); r.cuotaIva = ultimoImporte(l);
    } else if (/\btotal\b/.test(low) && !/subtotal/.test(low)) {
      const v = ultimoImporte(l); if (v !== null) r.total = v;
    }
  }
  return r;
}

// ---------- Validación ----------
const casi = (a, b) => Math.abs(a - b) <= 0.02;
const eur = n => n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

export function validar(f, vistos) {
  const errores = [], avisos = [];
  const faltan = ['nif', 'numero', 'fecha', 'base', 'total'].filter(k => f[k] === null || f[k] === undefined);
  if (faltan.length) avisos.push('No encuentro: ' + faltan.join(', '));
  if (f.nif && !validaId(f.nif)) errores.push(`NIF/CIF ${f.nif} no es válido (letra o dígito de control incorrecto)`);
  if (f.base !== null && f.tipoIva !== null && f.cuotaIva !== null && !casi(f.base * f.tipoIva / 100, f.cuotaIva))
    errores.push(`IVA mal calculado: ${f.tipoIva}% de ${eur(f.base)} es ${eur(f.base * f.tipoIva / 100)}, no ${eur(f.cuotaIva)}`);
  if (f.base !== null && f.total !== null) {
    const esperado = f.base + (f.cuotaIva || 0) - (f.retencion || 0);
    if (!casi(esperado, f.total)) errores.push(`El total no cuadra: debería ser ${eur(esperado)} y pone ${eur(f.total)}`);
  }
  if (f.fecha && f.fecha > new Date().toISOString().slice(0, 10)) avisos.push('Fecha en el futuro');
  if (f.nif && f.numero) {
    const k = f.nif + '|' + f.numero;
    if (vistos.has(k)) errores.push(`Duplicada: ya está "${vistos.get(k)}"`);
    else vistos.set(k, f.archivo);
  }
  f.errores = errores; f.avisos = avisos;
  f.estado = errores.length ? 'error' : avisos.length ? 'aviso' : 'ok';
  return f;
}

export function trimestre(fecha) {
  if (!fecha) return 'Sin fecha';
  return `${fecha.slice(0, 4)}-T${Math.ceil(+fecha.slice(5, 7) / 3)}`;
}
