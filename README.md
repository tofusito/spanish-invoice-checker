# Spanish Invoice Checker

Drop your supplier invoices (PDF) and get an accountant-ready table back, with the problems already flagged. Built for Spanish invoices: IVA, IRPF withholding and NIF/CIF tax IDs.

**[Try the live demo](https://tofusito.github.io/spanish-invoice-checker/)** · works with 7 fictitious sample invoices, nothing to install. Available in English and Spanish.

## What it does

- Reads each invoice and extracts **supplier, NIF/CIF, invoice number, date, taxable base, VAT (IVA), IRPF withholding and total**.
- Flags the mistakes that usually slip through and cause trouble with the accountant:
  - miscalculated VAT
  - totals that don't add up (base + VAT − withholding)
  - mistyped NIF/NIE/CIF (validates the check letter or digit)
  - duplicate invoices (the same supplier sends the same invoice twice)
- Sums base, input VAT and withholdings **by quarter**, ready for the quarterly tax returns.
- **Bank reconciliation:** upload your bank statement (the CSV your bank's website gives you) and see which invoices are paid, which are still unpaid, which were paid twice or with a different amount, and which payments have no invoice.
- Exports a CSV that opens straight in Excel (Spanish or English number format), with the bank payment for each invoice when you loaded a statement.

![Bank reconciliation with the sample invoices and statement](docs/bank-reconciliation.png)

## Privacy

Everything runs **in your browser**. Invoices and bank statements are never uploaded to a server.

**AI mode** is optional, for unusual layouts or scanned invoices. It uses your own model API key, which only lives in the open tab. In that mode, each PDF is sent to an external AI provider to be read.

## How it works

| Part | What it does |
|---|---|
| `parser.js` | Rules for Spanish invoices: amounts like `1.234,56`, dates like `15/10/2026` or `3 de noviembre de 2026`, NIF/NIE/CIF validation and total checks |
| `app.js` | Extracts the PDF text with [pdf.js](https://mozilla.github.io/pdf.js/), applies the rules (or the AI) and renders the table |
| `conciliacion.js` | Reads bank CSVs (`;`, `,` or tab; Spanish or English headers; amount or debit/credit columns) and matches each payment to one invoice by amount, invoice number, NIF/CIF, supplier name and date |
| `i18n.js` | English and Spanish interface texts |
| `tools/gen_facturas.py` | Generates the fictitious sample invoices and bank statement (plain Python, no dependencies) |

It is a static site: no server, no database. To run it locally:

```bash
python3 tools/gen_facturas.py ejemplos   # create the sample invoices and bank statement
python3 -m http.server 8000              # open http://localhost:8000
```

Tests: `bun test`. Every push to `main` runs the tests, regenerates the samples and publishes the site to GitHub Pages.

## Limitations

- Rules mode reads PDFs that contain text (what any invoicing software produces). For scans or photos, use AI mode.
- Reconciliation only matches outgoing payments to supplier invoices, one payment per invoice, within 10 days before and 120 days after the invoice date. Payments matched by amount alone are flagged for a check.
- Totals are indicative. Always check the figures with your accountant.

## Want this for your business?

This is a demo. A real setup adapts to your case: read invoices straight from your inbox, push them into your accounting software, or alert you when something doesn't add up.

## En español

Arrastra las facturas de tus proveedores y obtén la tabla lista para tu gestoría, con errores de IVA, totales que no cuadran, NIF/CIF mal escritos y duplicados ya marcados. Sube el extracto del banco en CSV y verás qué facturas están pagadas, cuáles faltan por pagar, cuáles pagaste dos veces y qué pagos no tienen factura. Todo se procesa en tu navegador. La demo tiene botón ES/EN.

## License

MIT. pdf.js is by Mozilla (Apache 2.0) and is loaded from jsDelivr.
