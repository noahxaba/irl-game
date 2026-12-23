"""
Prépare les textures d'un avatar Rocketbox pour le mobile (lancé avec python3 + Pillow) :
  python3 prep_textures.py <dossier Textures> <dossier sortie> [taille]
couleur et relief en JPEG, rugosité (tirée de la carte « specular ») en petit JPEG, opacité (cheveux, cils) en PNG.
"""
import sys, os, glob
import numpy as np
from PIL import Image, ImageFilter

src, dst = sys.argv[1], sys.argv[2]
size = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
os.makedirs(dst, exist_ok=True)

def bleed(im):
    """Étale la couleur des mèches sous les zones transparentes : sinon le fond (blanc ou noir) de la texture
    apparaît en liseré clair au bord des cheveux une fois la texture réduite et filtrée."""
    a = np.asarray(im.getchannel('A'), dtype=np.float32) / 255
    rgb = np.asarray(im.convert('RGB'), dtype=np.float32)
    small = (im.width // 8, im.height // 8)
    pm = Image.fromarray(np.clip(rgb * a[..., None], 0, 255).astype(np.uint8)).resize(small, Image.BILINEAR)
    al = Image.fromarray((a * 255).astype(np.uint8)).resize(small, Image.BILINEAR)
    out = rgb.copy()
    todo = a < 0.5
    for r in (0.5, 2, 6):  # du plus proche au plus lointain : chaque trou prend la couleur voisine la plus proche
        p = np.asarray(pm.filter(ImageFilter.GaussianBlur(r)).resize(im.size, Image.BILINEAR), dtype=np.float32)
        w = np.asarray(al.filter(ImageFilter.GaussianBlur(r)).resize(im.size, Image.BILINEAR), dtype=np.float32) / 255
        ok = todo & (w > 0.03)
        out[ok] = (p / np.maximum(w[..., None], 1e-3))[ok]
        todo &= ~ok
    res = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).convert('RGBA')
    res.putalpha(im.getchannel('A'))
    return res
for f in glob.glob(os.path.join(src, '*.tga')):
    base = os.path.basename(f)[:-4].lower()  # m002_body_color
    parts = base.split('_')
    part, kind = parts[-2], parts[-1]
    im = Image.open(f)
    if kind == 'color' and part == 'opacity':
        bleed(im.convert('RGBA')).resize((size, size), Image.LANCZOS).save(os.path.join(dst, 'opacity_color.png'))
    elif kind == 'color':
        im.convert('RGB').resize((size, size), Image.LANCZOS).save(os.path.join(dst, f'{part}_color.jpg'), quality=86)
    elif kind == 'normal':
        im.convert('RGB').resize((size, size), Image.LANCZOS).save(os.path.join(dst, f'{part}_normal.jpg'), quality=90)
    elif kind == 'specular':
        g = im.convert('L').resize((size // 2, size // 2), Image.LANCZOS)
        # Brillance -> rugosité : peau mate et tissus (0,85) jusqu'aux parties brillantes (0,35).
        r = g.point(lambda v: int(255 * max(0.35, min(0.92, 0.92 - v / 255 * 1.4))))
        Image.merge('RGB', (r, r, r)).save(os.path.join(dst, f'{part}_rough.jpg'), quality=85)
