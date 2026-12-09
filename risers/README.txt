AOG riser library pack (corrected set, 12/9/26)

- 1,326 riser PDFs (65 layouts x Ufer/Rods x 14-80 kW) packed into 65 <layout>.json.gz files + index.json (245 MB total).
- Images and parts shared by the kW versions of a layout are stored once. Every PDF rebuilds byte-for-byte; each is checked against its original SHA-1.
- riser-pack.js: drop the folder into the hub as ./risers/ and load the script.
    const pdf = await AOGRisers.get('28kW - 200A MM - ATS inside - UG - Rods');   // Uint8Array of the original PDF
    const names = await AOGRisers.list();                                          // all 1,326 file names
- Largest pack 9.3 MB (under GitHub's 25 MB web-upload limit); 67 files fit in one upload.

Hub notes (v3.1.7)
- This folder is ./risers/ at the hub root. GenPack (./genpack/) reads it with its own copy of riser-pack.js.
- index.json is already here, so GenPack can rank the layouts. Upload the 65 .json.gz packs from
  AOG_riser_library_packed.zip into this same folder to make the drawings open and attach.
- When Eric re-packs: run this folder's pack.py (it adds a "v" per layout to index.json) and upload
  the changed packs + index.json. Phones then fetch the new pack instead of the old offline copy.
