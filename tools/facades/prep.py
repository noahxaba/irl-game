"""
Textures photo des façades (Poly Haven, licence CC0) préparées pour le jeu :
  python3 prep.py <dossier des téléchargements 1k> <public/textures/facades>
La couleur est ramenée à un « détail » de moyenne 0,5 (le shader la multiplie par 2 puis par la couleur du mur
donnée par OpenStreetMap) : chaque immeuble garde sa teinte, la photo n'apporte que la matière.
Le relief (normal map OpenGL) est réduit à 512 px.
"""
import sys, os
import numpy as np
from PIL import Image

SRC = {'brique': 'red_brick', 'pierre': 'sandstone_blocks_08', 'enduit': 'white_stucco', 'beton': 'concrete_wall_008'}
CONTRAST = {'brique': 2.1, 'pierre': 2.2, 'enduit': 1.6, 'beton': 1.6}
src, dst = sys.argv[1], sys.argv[2]
os.makedirs(dst, exist_ok=True)
for name, ph in SRC.items():
    c = np.asarray(Image.open(os.path.join(src, f'{ph}_Diffuse.jpg')).convert('RGB').resize((1024, 1024), Image.LANCZOS), dtype=np.float32)
    lum = c.mean(axis=2, keepdims=True)
    # Détail en luminance, plus un peu de la couleur propre de la photo (joints, nuances de brique).
    detail = 0.7 * lum / lum.mean() + 0.3 * c / c.reshape(-1, 3).mean(0)
    # Contraste renforcé : vue de la rue, la matière doit se lire (joints, blocs), pas seulement le grain.
    detail = 1.0 + (detail - 1.0) * CONTRAST[name]
    out = np.clip(detail * 0.5 * 255, 0, 255).astype(np.uint8)
    Image.fromarray(out).save(os.path.join(dst, f'{name}_col.webp'), quality=82)
    Image.open(os.path.join(src, f'{ph}_nor_gl.jpg')).convert('RGB').resize((512, 512), Image.LANCZOS).save(os.path.join(dst, f'{name}_nrm.webp'), quality=88)
    print(name, ph)
