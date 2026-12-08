// Ejecutar con: bun test   (o node --test con un runner compatible)
import { test, expect } from 'bun:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { numero, fechaIso, leerExtracto, conciliar } from '../conciliacion.js';

test('importes en formato español e inglés', () => {
  expect(numero('-1.234,56')).toBe(-1234.56);
  expect(numero('1,234.56')).toBe(1234.56);
  expect(numero('-12,5')).toBe(-12.5);
  expect(numero('1.234')).toBe(1234);
  expect(numero('(45,00)')).toBe(-45);
  expect(numero('45,00-')).toBe(-45);
  expect(numero('12,30 €')).toBe(12.3);
  expect(numero('')).toBe(null);
});

test('fechas', () => {
  expect(fechaIso('05/11/2026')).toBe('2026-11-05');
  expect(fechaIso('5-1-26')).toBe('2026-01-05');
  expect(fechaIso('2026-12-01')).toBe('2026-12-01');
  expect(fechaIso('hola')).toBe(null);
});

test('extracto con columnas de cargo y abono, coma y cabecera en inglés', () => {
  const csv = 'Account statement\nDate,Description,Debit,Credit,Balance\n2026-11-02,"Rent, November",950.00,,1000.00\n2026-11-03,Sale,,120.50,1120.50\n';
  const { movimientos, error } = leerExtracto(csv);
  expect(error).toBe(null);
  expect(movimientos).toEqual([
    { fecha: '2026-11-02', concepto: 'Rent, November', importe: -950 },
    { fecha: '2026-11-03', concepto: 'Sale', importe: 120.5 },
  ]);
});

test('CSV sin columnas reconocibles', () => {
  expect(leerExtracto('a;b;c\n1;2;3').error).toBe('formato');
});

// Las 7 facturas de ejemplo tal como las lee la demo, más el extracto de ejemplo.
const FACTURAS = [
  { emisor: 'Electra Ejemplo S.A.', nif: 'A28461937', numero: 'FE-2026-0412', fecha: '2026-10-15', total: 220.70, errores: [] },
  { emisor: 'Papelería Ejemplo S.L.', nif: 'B19374651', numero: 'A-1187', fecha: '2026-11-03', total: 78.05, errores: [] },
  { emisor: 'Laura Martín Ruiz (ficticia)', nif: '51234567C', numero: '2026/031', fecha: '2026-11-30', total: 318.00, errores: [] },
  { emisor: 'SoftNube Ejemplo S.L.', nif: 'B64582109', numero: 'INV-88213', fecha: '2026-12-01', total: 59.29, errores: [] },
  { emisor: 'Distribuciones Dentales Ejemplo S.L.', nif: 'B30219877', numero: '2026-7781', fecha: '2026-11-20', total: 506.10, errores: [{ c: 'total' }] },
  { emisor: 'Papelería Ejemplo S.L.', nif: 'B19374651', numero: 'A-1187', fecha: '2026-11-03', total: 78.05, errores: [{ c: 'duplicada' }] },
  { emisor: 'Limpiezas Ejemplo S.L.', nif: 'B55903216', numero: 'L-0921', fecha: '2026-11-28', total: 145.20, errores: [{ c: 'nif' }] },
];

test('caso de ejemplo completo', () => {
  execFileSync('python3', ['tools/gen_facturas.py', '/tmp/sic-ejemplos'], { cwd: new URL('..', import.meta.url).pathname });
  const { movimientos } = leerExtracto(readFileSync('/tmp/sic-ejemplos/extracto-banco.csv', 'utf8'));
  expect(movimientos.length).toBe(10);
  const r = conciliar(FACTURAS, movimientos);
  expect(r.porFactura.map(x => x.estado)).toEqual(['pagada', 'pagada', 'pendiente', 'pagada', 'importe', 'doble', 'pagada']);
  expect(r.porFactura[1].mov.fecha).toBe('2026-11-05'); // la original se lleva el pago con su número
  expect(r.porFactura[4].mov.importe).toBe(-496.10);
  expect(r.sinFactura.map(m => m.importe)).toEqual([-34.99, -60]);
  expect(r.cobros).toBe(2);
  expect(r.resumen).toEqual({ pagadas: 5, pendientes: 1, importePendiente: 318, sinFactura: 2,
    importeSinFactura: 94.99, revisar: 2, importeDoble: 78.05 });
});

test('solo coincide el importe: se acepta pero se marca', () => {
  const r = conciliar([{ emisor: 'Proveedor Uno', fecha: '2026-01-10', total: 100, errores: [] }],
    [{ fecha: '2026-01-15', concepto: 'TRANSFERENCIA', importe: -100 }]);
  expect(r.porFactura[0]).toMatchObject({ estado: 'pagada', soloImporte: true });
});

test('fuera de plazo no se cruza', () => {
  const r = conciliar([{ emisor: 'Proveedor Uno', fecha: '2026-01-10', total: 100, errores: [] }],
    [{ fecha: '2026-09-15', concepto: 'PROVEEDOR UNO', importe: -100 }]);
  expect(r.porFactura[0].estado).toBe('pendiente');
  expect(r.sinFactura.length).toBe(1);
});
