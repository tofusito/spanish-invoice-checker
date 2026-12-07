const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/';
import * as pdfjsLib from 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/legacy/build/pdf.min.mjs';
import { extraer, validar, trimestre, normalizaId } from './parser.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';

const EJEMPLOS = ['01-luz-electra.pdf', '02-papeleria.pdf', '03-asesora-laura.pdf', '04-software-softnube.pdf',
  '05-material-dental.pdf', '06-papeleria-reenviada.pdf', '07-limpieza.pdf'];
const MODELO_IA = 'claude-haiku-5-5';

const $ = s => document.querySelector(s);
const estado = { facturas: [] };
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
  if (!res.ok) throw new Error(`La IA respondió ${res.status}${res.status === 401 ? ' (clave no válida)' : ''}`);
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
  $('#progreso').textContent = `Leyendo ${archivos.length} factura(s)…`;
  const clave = $('#usar-ia').checked ? $('#clave-ia').value.trim() : '';
  for (const { nombre, buf } of archivos) {
    let f, metodo = 'Reglas', nota = null;
    try {
      const texto = await textoPdf(buf.slice(0));
      if (clave) {
        try { f = await extraerConIA(buf, clave); metodo = 'IA'; }
        catch (e) { nota = e.message + '; uso reglas'; f = extraer(texto, miIdInput.value); }
      } else {
        f = extraer(texto, miIdInput.value);
        if (texto.replace(/\s/g, '').length < 20) nota = 'Parece un PDF escaneado: activa el modo IA para leerlo';
      }
    } catch (e) { f = extraer('', ''); nota = 'No se pudo abrir el PDF'; }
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
const eur = n => n === null || n === undefined ? '—' : n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }) + ' €';
const pct = n => n === null || n === undefined ? '—' : `${String(n).replace('.', ',')}%`;
const esc = s => String(s ?? '—').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ICONO = { ok: '✓', aviso: '!', error: '✗' };
const esDuplicada = f => f.errores.some(e => e.startsWith('Duplicada'));

function pintar() {
  const fs = estado.facturas;
  $('#resultados').hidden = fs.length === 0;
  $('#tabla tbody').innerHTML = fs.map(f => `
    <tr class="${f.estado}">
      <td><span class="badge ${f.estado}" title="${f.estado}">${ICONO[f.estado]}</span></td>
      <td>${esc(f.emisor)}<div class="sub">${esc(f.archivo)} · ${f.metodo}</div></td>
      <td>${esc(f.nif)}</td><td>${esc(f.numero)}</td><td>${f.fecha ? f.fecha.split('-').reverse().join('/') : '—'}</td>
      <td class="n">${eur(f.base)}</td><td class="n">${pct(f.tipoIva)}</td><td class="n">${eur(f.cuotaIva)}</td>
      <td class="n">${f.retencion ? eur(f.retencion) : '—'}</td><td class="n"><b>${eur(f.total)}</b></td>
      <td class="inc">${[...f.errores, ...f.avisos].map(esc).join('<br>') || 'Todo correcto'}</td>
    </tr>`).join('');

  const validas = fs.filter(f => !esDuplicada(f));
  const suma = k => validas.reduce((a, f) => a + (f[k] || 0), 0);
  const problemas = fs.filter(f => f.estado === 'error').length;
  $('#resumen').innerHTML = `
    <div class="card"><span>Facturas</span><b>${fs.length}</b></div>
    <div class="card"><span>Base imponible</span><b>${eur(suma('base'))}</b></div>
    <div class="card"><span>IVA soportado</span><b>${eur(suma('cuotaIva'))}</b></div>
    <div class="card"><span>Retenciones IRPF</span><b>${eur(suma('retencion'))}</b></div>
    <div class="card ${problemas ? 'mal' : 'bien'}"><span>Con problemas</span><b>${problemas}</b></div>`;

  const porT = new Map();
  for (const f of validas) {
    const t = trimestre(f.fecha);
    const a = porT.get(t) || { n: 0, base: 0, iva: 0, ret: 0 };
    a.n++; a.base += f.base || 0; a.iva += f.cuotaIva || 0; a.ret += f.retencion || 0; porT.set(t, a);
  }
  $('#trimestres tbody').innerHTML = [...porT].sort().map(([t, a]) =>
    `<tr><td>${t}</td><td class="n">${a.n}</td><td class="n">${eur(a.base)}</td><td class="n">${eur(a.iva)}</td><td class="n">${eur(a.ret)}</td></tr>`).join('');
}

// ---------- Exportar ----------
function csv() {
  const num = n => n === null || n === undefined ? '' : String(n.toFixed(2)).replace('.', ',');
  const q = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const filas = [['Archivo', 'Emisor', 'NIF/CIF', 'Nº factura', 'Fecha', 'Base imponible', 'Tipo IVA %', 'Cuota IVA',
    'Tipo IRPF %', 'Retención IRPF', 'Total', 'Estado', 'Incidencias'].map(q).join(';')];
  for (const f of estado.facturas) filas.push([q(f.archivo), q(f.emisor), q(f.nif), q(f.numero),
    q(f.fecha ? f.fecha.split('-').reverse().join('/') : ''), num(f.base), num(f.tipoIva), num(f.cuotaIva),
    num(f.tipoRet), num(f.retencion), num(f.total), q(f.estado), q([...f.errores, ...f.avisos].join(' | '))].join(';'));
  const blob = new Blob(['﻿' + filas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'facturas-para-gestoria.csv' });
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
$('#limpiar').addEventListener('click', () => { estado.facturas = []; pintar(); });
$('#exportar').addEventListener('click', csv);
$('#usar-ia').addEventListener('change', e => { $('#caja-ia').hidden = !e.target.checked; });
window.__facturas = estado; // para pruebas
