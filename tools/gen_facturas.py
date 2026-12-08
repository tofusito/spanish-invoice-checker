#!/usr/bin/env python3
"""Genera facturas de ejemplo FICTICIAS en PDF (texto real, sin librerías)."""
import os, sys

OUT = sys.argv[1]
CLIENTE = ["Cliente: Clínica Dental Sonrisa Ejemplo S.L.", "CIF: B87654323", "C/ Ficticia 1, 28000 Madrid"]


def pdf(lines, path):
    """lines: lista de (x, y, size, bold, texto)."""
    ops = []
    for x, y, size, bold, text in lines:
        t = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        t = "".join(c if ord(c) < 128 else "\\%03o" % c.encode("cp1252")[0] for c in t)
        ops.append(f"BT /{'F2' if bold else 'F1'} {size} Tf {x} {y} Td ({t}) Tj ET")
    stream = "\n".join(ops).encode("ascii")
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offs = []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    for o in offs:
        out += b"%010d 00000 n \n" % o
    out += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)
    with open(path, "wb") as f:
        f.write(out)


def factura(path, cabecera, meta, conceptos, totales, pie=None):
    L, y = [], 790
    for i, t in enumerate(cabecera):
        L.append((50, y, 16 if i == 0 else 10, i == 0, t)); y -= 18 if i == 0 else 14
    y -= 10
    L.append((50, y, 14, True, "FACTURA")); y -= 22
    for t in meta:
        L.append((50, y, 10, False, t)); y -= 14
    y -= 8
    for t in CLIENTE:
        L.append((50, y, 10, False, t)); y -= 14
    y -= 16
    L.append((50, y, 10, True, "Concepto")); L.append((450, y, 10, True, "Importe")); y -= 16
    for c, imp in conceptos:
        L.append((50, y, 10, False, c)); L.append((450, y, 10, False, imp)); y -= 14
    y -= 16
    for lab, val in totales:
        bold = lab.upper().startswith("TOTAL")
        L.append((300, y, 11 if bold else 10, bold, lab)); L.append((450, y, 11 if bold else 10, bold, val)); y -= 16
    if pie:
        L.append((50, 60, 8, False, pie))
    pdf(L, path)


os.makedirs(OUT, exist_ok=True)
factura(f"{OUT}/01-luz-electra.pdf",
        ["Electra Ejemplo S.A.", "CIF: A28461937", "Av. de la Energía 10, 28000 Madrid"],
        ["Factura nº: FE-2026-0412", "Fecha de emisión: 15/10/2026", "Periodo: 01/09/2026 - 30/09/2026"],
        [("Término de potencia", "48,20 €"), ("Término de energía consumida", "128,60 €"), ("Alquiler de equipos", "5,60 €")],
        [("Base imponible", "182,40 €"), ("IVA (21%)", "38,30 €"), ("TOTAL FACTURA", "220,70 €")])
factura(f"{OUT}/02-papeleria.pdf",
        ["Papelería Ejemplo S.L.", "NIF B19374651", "C/ del Papel 22, 46000 Valencia"],
        ["Nº factura A-1187", "Fecha: 3 de noviembre de 2026"],
        [("Cajas de guantes (x10)", "39,50"), ("Papel A4 (5 paquetes)", "25,00")],
        [("Subtotal", "64,50"), ("Cuota IVA 21 %", "13,55"), ("Total a pagar", "78,05")])
factura(f"{OUT}/03-asesora-laura.pdf",
        ["Laura Martín Ruiz (ficticia)", "NIF: 51234567C", "Asesoría de marketing"],
        ["Factura: 2026/031", "Fecha: 30-11-2026"],
        [("Gestión de redes sociales - noviembre", "300,00 €")],
        [("Base imponible", "300,00 €"), ("IVA 21%", "63,00 €"), ("Retención IRPF 15%", "-45,00 €"), ("TOTAL", "318,00 €")])
factura(f"{OUT}/04-software-softnube.pdf",
        ["SoftNube Ejemplo S.L.", "CIF B64582109", "Software de citas para clínicas"],
        ["Invoice #INV-88213", "Fecha: 2026-12-01"],
        [("Plan Profesional - diciembre 2026", "€ 49,00")],
        [("Importe neto", "€ 49,00"), ("IVA 21%", "€ 10,29"), ("Total", "€ 59,29")])
factura(f"{OUT}/05-material-dental.pdf",
        ["Distribuciones Dentales Ejemplo S.L.", "CIF: B30219877", "Pol. Ind. Ficticio, nave 4, 41000 Sevilla"],
        ["Número de factura: 2026-7781", "Fecha factura: 20/11/2026"],
        [("Composite (x6)", "210,00 €"), ("Anestesia (caja 50)", "120,00 €"), ("Fresas diamantadas", "80,00 €")],
        [("Base imponible", "410,00 €"), ("IVA (21%)", "86,10 €"), ("TOTAL FACTURA", "506,10 €")],
        "Factura de ejemplo con un error de cálculo a propósito.")
factura(f"{OUT}/06-papeleria-reenviada.pdf",
        ["Papelería Ejemplo S.L.", "NIF B19374651", "C/ del Papel 22, 46000 Valencia"],
        ["Nº factura A-1187", "Fecha: 3 de noviembre de 2026"],
        [("Cajas de guantes (x10)", "39,50"), ("Papel A4 (5 paquetes)", "25,00")],
        [("Subtotal", "64,50"), ("Cuota IVA 21 %", "13,55"), ("Total a pagar", "78,05")],
        "COPIA REENVIADA")
factura(f"{OUT}/07-limpieza.pdf",
        ["Limpiezas Ejemplo S.L.", "CIF: B55903216", "Servicios de limpieza"],
        ["Factura nº: L-0921", "Fecha: 28/11/2026"],
        [("Limpieza mensual de consulta - noviembre", "120,00 €")],
        [("Base imponible", "120,00 €"), ("IVA (21%)", "25,20 €"), ("TOTAL FACTURA", "145,20 €")],
        "Factura de ejemplo con un CIF mal escrito a propósito.")
# Extracto del banco de la clínica (ficticio) para probar la conciliación.
MOVIMIENTOS = [
    ("20/10/2026", "RECIBO ELECTRA EJEMPLO SA FE-2026-0412", -220.70),
    ("05/11/2026", "TRANSFERENCIA A PAPELERIA EJEMPLO SL FRA A-1187", -78.05),
    ("06/11/2026", "TRANSFERENCIA A PAPELERIA EJEMPLO SL", -78.05),
    ("15/11/2026", "COMPRA TARJ. AMAZON MKTPLACE", -34.99),
    ("24/11/2026", "COMPRA TARJ. ESTACION DE SERVICIO KM 12", -60.00),
    ("25/11/2026", "TRANSF. DISTRIBUCIONES DENTALES FRA 2026-7781", -496.10),
    ("28/11/2026", "ABONO TPV VENTAS", 3480.00),
    ("01/12/2026", "ABONO TPV VENTAS", 1912.50),
    ("02/12/2026", "RECIBO SOFTNUBE PLAN PROFESIONAL", -59.29),
    ("03/12/2026", "RECIBO LIMPIEZAS EJEMPLO SL", -145.20),
]


def eur(n):
    s = f"{abs(n):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")
    return ("-" if n < 0 else "") + s


saldo = 8000.00
filas = ["Movimientos de la cuenta - Clínica Dental Sonrisa Ejemplo S.L. (datos ficticios)", "",
         "Fecha operación;Fecha valor;Concepto;Importe;Saldo"]
for fecha, concepto, importe in MOVIMIENTOS:
    saldo += importe
    filas.append(f"{fecha};{fecha};{concepto};{eur(importe)};{eur(saldo)}")
with open(f"{OUT}/extracto-banco.csv", "w", encoding="utf-8-sig", newline="") as f:
    f.write("\r\n".join(filas) + "\r\n")
print("ok", sorted(os.listdir(OUT)))
