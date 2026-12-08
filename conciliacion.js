// Conciliación bancaria: cruza las facturas con los movimientos del banco (CSV).
// Funciones puras, sin red ni DOM, para poder probarlas fuera del navegador.

// ---------- Lectura del CSV del banco ----------

// Separa una línea CSV respetando comillas.
function celdas(linea, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (q) {
      if (c === '"' && linea[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

const sinTildes = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Importe con formato español o inglés: -1.234,56 · 1,234.56 · -12,5 · 1.234
export function numero(s) {
  let t = String(s ?? '').replace(/[€\s]|EUR/gi, '');
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (t.endsWith('-')) { neg = true; t = t.slice(0, -1); }
  const coma = t.lastIndexOf(','), punto = t.lastIndexOf('.');
  if (coma >= 0 && punto >= 0) t = coma > punto ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (coma >= 0) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = parseFloat(t);
  if (isNaN(n)) return null;
  return Math.round((neg ? -n : n) * 100) / 100;
}

// Fecha dd/mm/aaaa, dd-mm-aa, aaaa-mm-dd → aaaa-mm-dd
export function fechaIso(s) {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/);
  if (m) {
    const a = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${a}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

const COL = {
  fecha: [/fecha.*operaci/, /^f\.? ?operaci/, /^fecha$/, /booking date|transaction date/, /^date$/, /fecha/, /date/],
  concepto: [/concepto|descripci|detalle|description|concept|beneficiari|ordenante|payee|memo|referencia|reference|details/],
  importe: [/^importe|importe$|^amount|amount$|cantidad/],
  cargo: [/cargo|debe|debit|salida|withdraw/],
  abono: [/abono|haber|credit|entrada|deposit/],
};
const buscar = (cab, pats, excluir = /saldo|balance|divisa|currency/) => {
  for (const p of pats) {
    const i = cab.findIndex(h => p.test(h) && !excluir.test(h));
    if (i >= 0) return i;
  }
  return -1;
};

// Devuelve { movimientos: [{ fecha, concepto, importe }], error } a partir del texto del CSV.
export function leerExtracto(texto) {
  const lineas = String(texto).replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  // Los bancos ponen a veces unas líneas de cabecera antes de la tabla: busco la fila de títulos.
  for (let h = 0; h < Math.min(lineas.length, 25); h++) {
    const sep = [';', '\t', ','].map(s => [s, lineas[h].split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
    const cab = celdas(lineas[h], sep).map(sinTildes);
    const iF = buscar(cab, COL.fecha), iI = buscar(cab, COL.importe);
    const iC = buscar(cab, COL.cargo), iA = buscar(cab, COL.abono);
    if (iF < 0 || (iI < 0 && iC < 0 && iA < 0)) continue;
    const conceptos = cab.map((x, i) => i).filter(i => COL.concepto[0].test(cab[i]) && i !== iF && i !== iI);
    const movimientos = [];
    for (const l of lineas.slice(h + 1)) {
      const c = celdas(l, sep);
      const fecha = fechaIso(c[iF]);
      let importe = iI >= 0 ? numero(c[iI]) : null;
      if (importe === null && (iC >= 0 || iA >= 0)) {
        const cargo = iC >= 0 ? numero(c[iC]) : null, abono = iA >= 0 ? numero(c[iA]) : null;
        if (cargo) importe = -Math.abs(cargo);
        else if (abono) importe = Math.abs(abono);
      }
      if (!fecha || importe === null) continue;
      movimientos.push({ fecha, concepto: conceptos.map(i => c[i]).filter(Boolean).join(' · '), importe });
    }
    if (movimientos.length) return { movimientos, error: null };
  }
  return { movimientos: [], error: 'formato' };
}

// ---------- Cruce ----------

const VACIAS = new Set(['s', 'l', 'sl', 'sa', 'slu', 'sll', 'scp', 'cb', 'de', 'del', 'la', 'las', 'el', 'los', 'y',
  'and', 'the', 'ltd', 'inc', 'srl', 'gmbh', 'ficticia', 'ficticio']);
const palabras = s => sinTildes(s).replace(/[^a-z0-9ñ]+/g, ' ').split(' ').filter(w => w.length >= 3 && !VACIAS.has(w));
const compacto = s => sinTildes(s).replace(/[^a-z0-9]/g, '');
const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const igual = (a, b) => Math.abs(a - b) < 0.005;

// Ventana en la que se suele pagar una factura: desde 10 días antes hasta 120 días después.
const ANTES = 10, DESPUES = 120;

function pista(f, m, distintivas) {
  const con = sinTildes(m.concepto), conC = compacto(m.concepto);
  const porNombre = palabras(f.emisor).filter(w => distintivas.has(w) && con.includes(w)).length > 0;
  const porNumero = f.numero && compacto(f.numero).length >= 3 && conC.includes(compacto(f.numero));
  const porNif = f.nif && conC.includes(compacto(f.nif));
  return { porNombre, porNumero, porNif, alguna: porNombre || porNumero || porNif };
}

// facturas: [{ emisor, nif, numero, fecha, total, ... }] (en el mismo orden que la tabla)
// Devuelve { porFactura: [{ estado, mov, otro? }], sinFactura: [mov], cobros: n, resumen }
// estado: 'pagada' | 'importe' (pagada con importe distinto) | 'doble' (duplicada y pagada otra vez) | 'pendiente'
export function conciliar(facturas, movimientos) {
  const pagos = movimientos.map((m, i) => ({ ...m, i })).filter(m => m.importe < 0);
  const cobros = movimientos.length - pagos.length;

  // Palabras que distinguen a un proveedor: las que no comparte con otros proveedores.
  const cuenta = new Map();
  for (const nombre of new Set(facturas.map(f => f.emisor).filter(Boolean)))
    for (const w of new Set(palabras(nombre))) cuenta.set(w, (cuenta.get(w) || 0) + 1);
  const distintivas = new Set([...cuenta].filter(([, n]) => n === 1).map(([w]) => w));

  const pares = [];
  facturas.forEach((f, fi) => {
    if (f.total === null || f.total === undefined || !f.fecha) return;
    for (const m of pagos) {
      const d = dias(f.fecha, m.fecha);
      if (d < -ANTES || d > DESPUES) continue;
      const p = pista(f, m, distintivas);
      const mismo = igual(-m.importe, f.total);
      if (!mismo && !(p.porNumero || p.porNif || (p.porNombre && Math.abs(-m.importe - f.total) <= f.total * 0.1))) continue;
      let puntos = (mismo ? 50 : 0) + (p.porNumero ? 40 : 0) + (p.porNif ? 40 : 0) + (p.porNombre ? 25 : 0);
      if (mismo && !p.alguna) puntos -= 20; // solo coincide el importe: vale, pero con menos seguridad
      puntos -= Math.abs(d) / 10;
      pares.push({ fi, mi: m.i, puntos, mismo, soloImporte: mismo && !p.alguna });
    }
  });

  // Las facturas duplicadas van al final: primero se asigna el pago a la original.
  const esDup = fi => (facturas[fi].errores || []).some(e => e.c === 'duplicada');
  pares.sort((a, b) => (esDup(a.fi) - esDup(b.fi)) || (b.puntos - a.puntos));

  const porFactura = facturas.map(() => ({ estado: 'pendiente', mov: null }));
  const usado = new Set();
  for (const p of pares) {
    if (porFactura[p.fi].mov || usado.has(p.mi)) continue;
    usado.add(p.mi);
    const mov = movimientos[p.mi];
    porFactura[p.fi] = { estado: esDup(p.fi) ? 'doble' : p.mismo ? 'pagada' : 'importe', mov, soloImporte: p.soloImporte };
  }
  const sinFactura = pagos.filter(m => !usado.has(m.i)).map(m => movimientos[m.i]);

  const suma = arr => Math.round(arr.reduce((a, x) => a + x, 0) * 100) / 100;
  const pendientes = facturas.filter((f, i) => porFactura[i].estado === 'pendiente' && !esDup(i));
  const resumen = {
    pagadas: porFactura.filter(r => r.estado === 'pagada' || r.estado === 'importe').length,
    pendientes: pendientes.length,
    importePendiente: suma(pendientes.map(f => f.total || 0)),
    sinFactura: sinFactura.length,
    importeSinFactura: suma(sinFactura.map(m => -m.importe)),
    revisar: porFactura.filter(r => r.estado === 'importe' || r.estado === 'doble').length,
    importeDoble: suma(porFactura.filter(r => r.estado === 'doble').map(r => -r.mov.importe)),
  };
  return { porFactura, sinFactura, cobros, resumen };
}
