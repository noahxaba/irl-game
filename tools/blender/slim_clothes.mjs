// Allège les vêtements exportés par build_clothes.py : normales, uv et poids quantifiés (KHR_mesh_quantization,
// lu directement par three.js), positions intactes pour garder le repère du corps, doublons retirés.
// Usage : node slim_clothes.mjs entree.glb sortie.glb (gltf-transform doit être installé à côté du script).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, weld } from '@gltf-transform/functions';
const [,, inp, out] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
await doc.transform(weld(), dedup(), prune(), quantize({ pattern: /^(NORMAL|TEXCOORD_0|WEIGHTS_0|JOINTS_0)$/, quantizeNormal: 10, quantizeTexcoord: 8, quantizeWeight: 8 }));
await io.write(out, doc);
