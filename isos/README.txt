AOG gas iso pack (12/12/26 set: 92 isos; added LP-18A and NG-09B, new tee in existing underground poly, AC + LC)

- 88 gas isometric PDFs (AC 49 air-cooled, LC 39 liquid-cooled; 12/10/26 added CSST-02A/02B, LP underground tank + attic CSST) packed into 6 iso_<set>_<family>.json.gz files + index.json (32 MB total, from 140 MB of PDFs).
- Parts the PDFs share (title block, logos, images) are stored once. Every PDF rebuilds byte-for-byte; each is checked against its original SHA-1.
- Sent as two zips so each fits in an email: Part 1 = the AC packs, Part 2 = the LC packs, index.json, iso-pack.js and this README. Unzip both into the same folder.
- iso-pack.js: put the packs and index.json in the hub as ./isos/ and load the script.
    const pdf = await AOGIsos.get('AC LP-15 500g Underground Tank - Standard Dome - Underground Poly');   // Uint8Array of the original PDF
    const names = await AOGIsos.list();                                                                    // all 88 file names
- The Gas isometrics tab of the template sheet says which iso fits which job. File names are "<AC|LC> <ID> <template name>".

Hub notes (v3.5.0)
- This folder is ./isos/ at the hub root. GenPack reads it with its own copy of iso-pack.js (genpack/iso-pack.js).
- index.json here has a "v" per pack (fingerprint of the .json.gz) added for the hub, so a new pack replaces
  the copy phones keep offline. If Eric sends a new set, re-add it: for each group, v = first 12 hex of the
  pack file's SHA-1 (genpack/tools/iso_slots.py has the command in its notes).
- slots.json marks where GenPack writes the job's numbers on each iso (address, generator Btu, each pipe run's
  footage and size). Rebuild it with genpack/tools/iso_slots.py when the iso PDFs change.
