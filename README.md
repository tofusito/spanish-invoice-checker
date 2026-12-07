# Facturas → Gestoría

Arrastra las facturas de tus proveedores (PDF) y obtén al momento la tabla lista para tu gestoría, con los problemas ya marcados.

**[Probar la demo](https://tofusito.github.io/spanish-invoice-checker/)** · funciona con 7 facturas de ejemplo ficticias, sin instalar nada.

## Qué hace

- Lee cada factura y saca **proveedor, NIF/CIF, número, fecha, base imponible, IVA, retención IRPF y total**.
- Detecta lo que suele colarse y luego da guerra con la gestoría:
  - IVA mal calculado
  - totales que no cuadran
  - NIF/CIF mal escritos (comprueba la letra o dígito de control)
  - facturas duplicadas (el mismo proveedor reenvía la misma factura)
- Resume base, IVA soportado y retenciones **por trimestre**.
- Descarga un CSV que abre directamente en Excel.

## Privacidad

Todo se procesa **en tu navegador**. Las facturas no se suben a ningún servidor.

El **modo IA** es opcional y sirve para facturas con formatos raros o escaneadas: usa tu propia clave de API de Claude, que solo vive en la pestaña abierta. En ese modo, cada PDF se envía a Anthropic para leerlo.

## Cómo funciona

| Pieza | Qué hace |
|---|---|
| `parser.js` | Reglas para facturas españolas: importes `1.234,56`, fechas `15/10/2026` o `3 de noviembre de 2026`, validación de NIF/NIE/CIF y cuadre de importes |
| `app.js` | Extrae el texto del PDF con [pdf.js](https://mozilla.github.io/pdf.js/), aplica las reglas (o la IA) y pinta la tabla |
| `tools/gen_facturas.py` | Genera las facturas de ejemplo ficticias (Python sin dependencias) |

Es una web estática: no hay servidor ni base de datos. Para probarla en local:

```bash
python3 tools/gen_facturas.py ejemplos   # crea las facturas de ejemplo
python3 -m http.server 8000              # abre http://localhost:8000
```

## Limitaciones

- En modo reglas, lee facturas en PDF con texto (las que genera cualquier programa de facturación). Para escaneadas o fotos, usa el modo IA.
- Los totales son orientativos. Revisa siempre las cifras con tu gestoría.

## ¿Lo quieres para tu negocio?

Esto es una demo. La versión real se adapta a tu caso: que lea las facturas directamente de tu correo, que las suba a tu programa de contabilidad o que avise cuando algo no cuadre.

## Licencia

MIT. pdf.js es de Mozilla (Apache 2.0) y se carga desde jsDelivr.
