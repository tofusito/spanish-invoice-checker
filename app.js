const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/';
import * as pdfjsLib from 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs';
import { extraer, validar, trimestre, normalizaId } from './parser.js';
import { t, fmt, lang, setLang } from './i18n.js';
import { leerExtracto, conciliar } from './conciliacion.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';

const EJEMPLOS = ['01-luz-electra.pdf', '02-papeleria.pdf', '03-asesora-laura.pdf', '04-software-softnube.pdf',
  '05-material-dental.pdf', '06-papeleria-reenviada.pdf', '07-limpieza.pdf'];
const MODELO_IA = 'claude-haiku-5-5';

const $ = s => document.querySelector(s);
const estado = { facturas: [], movimientos: null, conciliacion: null };
const miIdInput = $('#mi-id');
miIdInput.value = localStorage.getItem('mi-id') || 'B87654323';
miIdInput.addEventListener('change', () => { localStorage.setItem('mi-id', miIdInput.value); revalidar(); });

// ---------- Lectura de PDF ----------
async function textoPdf(buf) {
  const doc = await pdfjsLib.getDocument({ data: buf }).promise;
  const out = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { items } = await page.getTextContent();
    const filas = [];
    for (const it of items) {
      if (!it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      let f = filas.find(r => Math.abs(r.y - y) < 3);
      if (!f) filas.push(f = { y, partes: [] });
      f.partes.push({ x, s: it.str });
    }
    filas.sort((a, b) => b.y - a.y);
    for (const f of filas) out.push(f.partes.sort((a, b) => a.x - b.x).map(p => p.s).join(' '));
  }
  return out.join('\n');
}

// ---------- Modo IA (opcional) ----------
const PROMPT = `Extrae los datos de esta factura española recibida. El NIF/CIF del cliente (el mío) es "{MI}", no lo confundas con el del emisor.
Responde SOLO con JSON, sin texto extra, con estas claves (null si no aparece):
{"emisor": string, "nif": string, "numero": string, "fecha": "AAAA-MM-DD", "base": number, "tipoIva": number, "cuotaIva": number, "tipoRet": number, "retencion": number (positivo), "total": number}
Copia los importes tal cual aparecen en la factura, aunque estén mal calculados.`;

async function extraerConIA(buf, clave) {
  let bin = ''; const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': clave, 'anthropic-version': '2023-06-01', 'content-type': 'application/json',
      'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: MODELO_IA, max_tokens: 800, messages: [{ role: 'user', content: [
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: btoa(bin) } },
      { type: 'text', text: PROMPT.replace('{MI}', normalizaId(miIdInput.value)) }] }] })
  });
  if (!res.ok) throw Object.assign(new Error('ia'), { aviso: { c: 'iaError', status: res.status, clave: res.status === 401 } });
  const data = await res.json();
  const txt = data.content.map(c => c.text || '').join('').replace(/```(json)?/g, '').trim();
  const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
  const num = v => (v === null || v === undefined || v === '' || isNaN(+v)) ? null : Math.round(+v * 100) / 100;
  return { emisor: j.emisor || null, nif: j.nif ? normalizaId(j.nif) : null, numero: j.numero || null, fecha: j.fecha || null,
    base: num(j.base), tipoIva: num(j.tipoIva), cuotaIva: num(j.cuotaIva), tipoRet: num(j.tipoRet),
    retencion: j.retencion === null || j.retencion === undefined ? null : Math.abs(num(j.retencion)), total: num(j.total) };
}

// ---------- Proceso ----------
async function procesar(archivos) {
  $('#progreso').textContent = fmt(t().leyendo, { n: archivos.length });
  const clave = $('#usar-ia').checked ? $('#clave-ia').value.trim() : '';
  for (const { nombre, buf } of archivos) {
    let f, metodo = 'reglas', nota = null;
    try {
      const texto = await textoPdf(buf.slice(0));
      if (clave) {
        try { f = await extraerConIA(buf, clave); metodo = 'ia'; }
        catch (e) { nota = e.aviso || { c: 'iaError', status: e.message, clave: false }; f = extraer(texto, miIdInput.value); }
      } else {
        f = extraer(texto, miIdInput.value);
        if (texto.replace(/\s/g, '').length < 20) nota = { c: 'escaneado' };
      }
    } catch (e) { f = extraer('', ''); nota = { c: 'noPdf' }; }
    estado.facturas.push(Object.assign(f, { archivo: nombre, metodo, nota }));
  }
  $('#progreso').textContent = '';
  revalidar();
}

function revalidar() {
  const vistos = new Map();
  for (const f of estado.facturas) {
    validar(f, vistos);
    if (f.nota) f.avisos.unshift(f.nota), f.estado = f.estado === 'ok' ? 'aviso' : f.estado;
  }
  pintar();
}

// ---------- Pintado ----------
const eur = n => n === null || n === undefined ? '—' : n.toLocaleString(t().locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
const pct = n => n === null || n === undefined ? '—' : `${n.toLocaleString(t().locale)}%`;
// Traduce un mensaje { c, ...datos } del parser o de la lectura
function msg(m) {
  const tx = t(), v = { ...m };
  if (m.c === 'faltan') v.campos = m.campos.map(k => tx.campos[k]).join(', ');
  if (m.c === 'iva') Object.assign(v, { tipo: pct(m.tipo), base: eur(m.base), esperado: eur(m.esperado), cuota: eur(m.cuota) });
  if (m.c === 'total') Object.assign(v, { esperado: eur(m.esperado), total: eur(m.total) });
  if (m.c === 'iaError') v.extra = m.clave ? tx.m.claveMala : '';
  return fmt(tx.m[m.c], v).replace('%%', '%');
}
const fecha = f => !f ? '—' : lang === 'es' ? f.split('-').reverse().join('/') : f;
const nombreT = q => q ? fmt(t().trimestre, q) : t().sinFecha;
const esc = s => String(s ?? '—').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ICONO = { ok: '✓', aviso: '!', error: '✗' };
const esDuplicada = f => f.errores.some(e => e.c === 'duplicada');

function pintar() {
  const fs = estado.facturas;
  $('#resultados').hidden = fs.length === 0;
  $('#tabla tbody').innerHTML = fs.map(f => `
    <tr class="${f.estado}">
      <td><span class="badge ${f.estado}" title="${t().estados[f.estado]}">${ICONO[f.estado]}</span></td>
      <td>${esc(f.emisor)}<div class="sub">${esc(f.archivo)} · ${f.metodo === 'ia' ? t().iaMetodo : t().reglas}</div></td>
      <td>${esc(f.nif)}</td><td>${esc(f.numero)}</td><td>${fecha(f.fecha)}</td>
      <td class="n">${eur(f.base)}</td><td class="n">${pct(f.tipoIva)}</td><td class="n">${eur(f.cuotaIva)}</td>
      <td class="n">${f.retencion ? eur(f.retencion) : '—'}</td><td class="n"><b>${eur(f.total)}</b></td>
      <td class="inc">${[...f.errores, ...f.avisos].map(m => esc(msg(m))).join('<br>') || t().todoOk}</td>
    </tr>`).join('');

  const validas = fs.filter(f => !esDuplicada(f));
  const suma = k => validas.reduce((a, f) => a + (f[k] || 0), 0);
  const problemas = fs.filter(f => f.estado === 'error').length;
  const c = t().cards;
  $('#resumen').innerHTML = `
    <div class="card"><span>${c[0]}</span><b>${fs.length}</b></div>
    <div class="card"><span>${c[1]}</span><b>${eur(suma('base'))}</b></div>
    <div class="card"><span>${c[2]}</span><b>${eur(suma('cuotaIva'))}</b></div>
    <div class="card"><span>${c[3]}</span><b>${eur(suma('retencion'))}</b></div>
    <div class="card ${problemas ? 'mal' : 'bien'}"><span>${c[4]}</span><b>${problemas}</b></div>`;

  const porT = new Map();
  for (const f of validas) {
    const q = nombreT(trimestre(f.fecha));
    const a = porT.get(q) || { n: 0, base: 0, iva: 0, ret: 0 };
    a.n++; a.base += f.base || 0; a.iva += f.cuotaIva || 0; a.ret += f.retencion || 0; porT.set(q, a);
  }
  $('#trimestres tbody').innerHTML = [...porT].sort().map(([q, a]) =>
    `<tr><td>${q}</td><td class="n">${a.n}</td><td class="n">${eur(a.base)}</td><td class="n">${eur(a.iva)}</td><td class="n">${eur(a.ret)}</td></tr>`).join('');
  pintarBanco();
}

// ---------- Conciliación con el banco ----------
const ICONO_B = { pagada: ['ok', '✓'], importe: ['aviso', '!'], doble: ['error', '✗'], pendiente: ['pend', '·'], duplicada: ['pend', '·'] };
// Situación de una factura frente al banco: clave de estado y texto de detalle.
function situacion(f, r) {
  const tx = t();
  const est = r.estado === 'pendiente' && esDuplicada(f) ? 'duplicada' : r.estado;
  const pagado = r.mov ? eur(-r.mov.importe) : '';
  const det = est === 'pagada' && r.soloImporte ? tx.detalle.soloImporte : fmt(tx.detalle[est], { pagado, total: eur(f.total) });
  return { est, det, pagado };
}

function pintarBanco() {
  const hay = estado.movimientos && estado.facturas.length;
  $('#banco-res').hidden = !hay;
  estado.conciliacion = hay ? conciliar(estado.facturas, estado.movimientos) : null;
  if (!hay) return;
  const tx = t(), r = estado.conciliacion, c = tx.cardsB, s = r.resumen;
  $('#resumen-banco').innerHTML = `
    <div class="card bien"><span>${c[0]}</span><b>${s.pagadas}</b></div>
    <div class="card ${s.pendientes ? 'aviso' : 'bien'}"><span>${c[1]} (${s.pendientes})</span><b>${eur(s.importePendiente)}</b></div>
    <div class="card ${s.sinFactura ? 'aviso' : 'bien'}"><span>${c[2]} (${s.sinFactura})</span><b>${eur(s.importeSinFactura)}</b></div>
    <div class="card ${s.revisar ? 'mal' : 'bien'}"><span>${c[3]}</span><b>${s.revisar}</b></div>`;
  $('#tabla-banco tbody').innerHTML = estado.facturas.map((f, i) => {
    const rf = r.porFactura[i], { est, det } = situacion(f, rf), [cls, ico] = ICONO_B[est];
    const fila = cls === 'error' ? 'error' : cls === 'aviso' || rf.soloImporte ? 'aviso' : '';
    const pago = rf.mov ? `${fecha(rf.mov.fecha)} · <b>${eur(-rf.mov.importe)}</b><div class="sub">${esc(rf.mov.concepto)}</div>` : '—';
    return `<tr class="${fila}">
      <td><span class="badge ${cls}">${ico}</span></td>
      <td>${esc(f.emisor)}<div class="sub">${esc(f.archivo)}</div></td><td>${esc(f.numero)}</td>
      <td class="n">${eur(f.total)}</td><td>${pago}</td>
      <td class="inc"><b>${tx.pago[est]}</b><br>${esc(det)}</td></tr>`;
  }).join('');
  $('#sin-factura tbody').innerHTML = r.sinFactura.length
    ? r.sinFactura.map(m => `<tr><td>${fecha(m.fecha)}</td><td>${esc(m.concepto)}</td><td class="n">${eur(-m.importe)}</td></tr>`).join('')
    : `<tr><td colspan="3">${tx.nadaSinFactura}</td></tr>`;
  $('#cobros').textContent = r.cobros ? fmt(tx.cobros, { n: r.cobros }) : '';
}

// El CSV del banco suele venir en UTF-8 o en Windows-1252 (bancos españoles).
function decodificar(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}
function cargarExtracto(buf) {
  const { movimientos, error } = leerExtracto(decodificar(buf));
  $('#banco-error').hidden = !error;
  $('#banco-error').textContent = error ? t().bancoError : '';
  estado.movimientos = error ? null : movimientos;
  pintarBanco();
  if (!error) $('#banco-res').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- Exportar ----------
function csv() {
  const cfg = t().csv;
  const num = n => n === null || n === undefined ? '' : n.toFixed(2).replace('.', cfg.decimal);
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const conc = estado.conciliacion;
  const filas = [[...cfg.cols, ...(conc ? [t().colPago] : [])].map(q).join(cfg.sep)];
  estado.facturas.forEach((f, i) => {
    const fila = [q(f.archivo), q(f.emisor), q(f.nif), q(f.numero),
      q(f.fecha ? fecha(f.fecha) : ''), num(f.base), num(f.tipoIva), num(f.cuotaIva),
      num(f.tipoRet), num(f.retencion), num(f.total), q(t().estados[f.estado]),
      q([...f.errores, ...f.avisos].map(msg).join(' | '))];
    if (conc) {
      const rf = conc.porFactura[i], { est, det } = situacion(f, rf);
      fila.push(q([t().pago[est], rf.mov ? `${fecha(rf.mov.fecha)} ${eur(-rf.mov.importe)}` : '', det].filter(Boolean).join(' · ')));
    }
    filas.push(fila.join(cfg.sep));
  });
  const blob = new Blob(['﻿' + filas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: cfg.archivo });
  a.click(); URL.revokeObjectURL(a.href);
}

// ---------- Eventos ----------
const leer = files => Promise.all([...files].filter(f => /\.pdf$/i.test(f.name))
  .map(async f => ({ nombre: f.name, buf: await f.arrayBuffer() })));
$('#archivos').addEventListener('change', async e => { procesar(await leer(e.target.files)); e.target.value = ''; });
const zona = $('#zona');
zona.addEventListener('dragover', e => { e.preventDefault(); zona.classList.add('sobre'); });
zona.addEventListener('dragleave', () => zona.classList.remove('sobre'));
zona.addEventListener('drop', async e => { e.preventDefault(); zona.classList.remove('sobre'); procesar(await leer(e.dataTransfer.files)); });
$('#ejemplos').addEventListener('click', async () => {
  const arch = await Promise.all(EJEMPLOS.map(async n => ({ nombre: n, buf: await (await fetch('ejemplos/' + n)).arrayBuffer() })));
  procesar(arch);
});
$('#limpiar').addEventListener('click', () => { estado.facturas = []; estado.movimientos = null; $('#banco-error').hidden = true; pintar(); });
$('#extracto').addEventListener('change', async e => { if (e.target.files[0]) cargarExtracto(await e.target.files[0].arrayBuffer()); e.target.value = ''; });
$('#extracto-ejemplo').addEventListener('click', async () => cargarExtracto(await (await fetch('ejemplos/extracto-banco.csv')).arrayBuffer()));
$('#exportar').addEventListener('click', csv);
$('#usar-ia').addEventListener('change', e => { $('#caja-ia').hidden = !e.target.checked; });

// ---------- Idioma ----------
function aplicarIdioma() {
  const tx = t();
  document.documentElement.lang = lang;
  document.title = tx.titulo;
  document.querySelector('meta[name=description]').content = tx.descripcion;
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = tx[el.dataset.i18n]; });
  document.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = tx[el.dataset.i18nHtml]; });
  miIdInput.title = tx.miIdAyuda;
  $('#clave-ia').placeholder = tx.clave;
  $('#cabecera').innerHTML = tx.cols.map((h, i) => `<th${i >= 5 && i <= 9 ? ' class="n"' : ''}>${h}</th>`).join('');
  $('#cabecera-t').innerHTML = tx.colsT.map((h, i) => `<th${i ? ' class="n"' : ''}>${h}</th>`).join('');
  $('#cabecera-b').innerHTML = tx.colsB.map((h, i) => `<th${i === 3 ? ' class="n"' : ''}>${h}</th>`).join('');
  $('#cabecera-s').innerHTML = tx.colsS.map((h, i) => `<th${i === 2 ? ' class="n"' : ''}>${h}</th>`).join('');
  $('#banco-error').textContent = $('#banco-error').hidden ? '' : tx.bancoError;
  document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === lang));
  pintar();
}
document.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => { setLang(b.dataset.lang); aplicarIdioma(); }));
aplicarIdioma();
window.__facturas = estado; // para pruebas
