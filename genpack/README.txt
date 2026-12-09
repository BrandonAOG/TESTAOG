GenPack (v3.5.0)

Files
- index.html          the tool (Estimate group on the hub)
- genpack-rules.js    the logic: parser for Eric's walk-through script, sizing, pick lists, code checks, form fills
- genpack-sheet.json  Eric's template sheet as data. Every size, count and rule GenPack uses comes from here.
- riser-pack.js       Eric's riser reader (reads ../risers/)
- tools/sheet2json.py turns the .xlsx into genpack-sheet.json

When Eric updates the template sheet
  pip install openpyxl
  python3 genpack/tools/sheet2json.py GenPack_Template_Sheet.xlsx genpack/genpack-sheet.json
Upload the new genpack-sheet.json. Phones pick it up the next time they're online.
Only rows marked "Current" go on a pick list; only "Signed off" code checks run.

The hub forms GenPack fills (Site Visit, Pre-Checklist, Gas Install, Elect Install, Load Calc)
load ../genpack-fill.js, which applies the hand-off once and shows a "Filled by GenPack" banner.

Drawings
- ../risers/  65 riser packs + index.json (with "v" per pack) + slots.json (where GenPack writes the address,
              the ASE wording and the sheet's generator-run sizes). Rebuild slots.json with tools/riser_slots.py.
- ../isos/    6 gas iso packs + index.json + slots.json (address, generator Btu, each pipe run).
              Rebuild slots.json with tools/iso_slots.py.
GenPack covers each spot with white and prints the job's text in the same place; anything it can't
place for sure is listed under the riser / gas section to write by hand.
