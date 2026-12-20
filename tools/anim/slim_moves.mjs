import { NodeIO } from '@gltf-transform/core';
import { resample, prune, dedup } from '@gltf-transform/functions';
const [,, inp, out] = process.argv;
const io = new NodeIO();
const doc = await io.read(inp);
let removed = 0;
for (const anim of doc.getRoot().listAnimations()) {
  for (const ch of anim.listChannels()) {
    const path = ch.getTargetPath(), name = ch.getTargetNode()?.getName();
    if (path === 'scale' || (path === 'translation' && name !== 'pelvis') || name === 'root' || /leaf/.test(name)) {
      const s = ch.getSampler(); ch.dispose(); s.dispose(); removed++;
    }
  }
}
// Pas de maillage : seulement le squelette et les clips.
for (const m of doc.getRoot().listMeshes()) m.dispose();
await doc.transform(resample({ tolerance: 2e-4 }), dedup(), prune());
await io.write(out, doc);
console.log('canaux retirés', removed);
