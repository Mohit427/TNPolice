"""Prepares the photographs the front page is painted with (frontend/src/assets/chennai).

ground.jpg    Copernicus Sentinel-2 satellite picture of central Chennai, 20 November 2026, 5 m per pixel
surfaces.jpg  12 Poly Haven photo textures (CC0) in one strip, each scaled to the same average brightness
green.npy     plant cover from the same satellite pass, used by build.py to place trees (not shipped)

Usage: python tools/map/photos.py   (needs internet and `pip install rasterio pillow numpy`)
"""
import io
import json
import math
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from PIL import Image, ImageFilter
from rasterio.transform import Affine
from rasterio.warp import Resampling, reproject, transform_bounds
from rasterio.windows import from_bounds

HERE = Path(__file__).parent
OUT = HERE.parents[1] / "frontend/src/assets/chennai"
SCENE = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/44/P/MV/2026/11/S2C_44PMV_20261120_0_L2A"
LAT0, LON0 = 13.0610, 80.2745
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110610
W, H = 1600, 2000  # 8 km by 10 km around the origin
GRID = Affine(5 / KX, 0, LON0 - 4000 / KX, 0, -5 / KY, LAT0 + 5000 / KY)
# Order matters: the shader picks a surface by its number
SURFACES = ["painted_plaster_wall", "worn_mossy_plasterwall", "concrete_wall_006", "red_brick_03", "damaged_concrete_floor", "clay_roof_tiles_02",
            "corrugated_iron_02", "aerial_asphalt_01", "concrete_pavers", "aerial_sand", "dirt_aerial_03", "aerial_grass_rock"]


def band(name: str) -> np.ndarray:
    with rasterio.open(f"{SCENE}/{name}.tif") as src:
        box = transform_bounds("EPSG:4326", src.crs, LON0 - 4300 / KX, LAT0 - 5300 / KY, LON0 + 4300 / KX, LAT0 + 5300 / KY)
        win = from_bounds(*box, src.transform).round_offsets().round_lengths()
        out = np.zeros((H, W), "float32")
        reproject(src.read(1, window=win).astype("float32"), out, src_transform=src.window_transform(win), src_crs=src.crs, dst_transform=GRID, dst_crs="EPSG:4326", resampling=Resampling.cubic)
        return out / 10000


def fetch(url: str) -> bytes:
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "texture-fetch/1.0"}), timeout=60).read()


def surface(name: str) -> Image.Image:
    url = json.loads(fetch(f"https://api.polyhaven.com/files/{name}"))["Diffuse"]["1k"]["jpg"]["url"]
    img = np.asarray(Image.open(io.BytesIO(fetch(url))).convert("RGB").resize((512, 512), Image.LANCZOS), "float32") / 255
    lin = img**2.2
    return Image.fromarray((np.clip(lin / lin.mean((0, 1)) * 0.3, 0, 1) ** (1 / 2.2) * 255).astype("uint8"))


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    with ThreadPoolExecutor() as pool:
        red, green, blue, near = pool.map(band, ("B04", "B03", "B02", "B08"))
        tiles = list(pool.map(surface, SURFACES))
    np.save(HERE / "green.npy", (near - red) / np.maximum(near + red, 0.01))
    rgb = np.clip(np.stack([red, green, blue], -1) * 2.2, 0, 1) ** (1 / 2.2)
    Image.fromarray((rgb * 255).astype("uint8")).filter(ImageFilter.UnsharpMask(1.6, 90, 0)).save(OUT / "ground.jpg", quality=84)
    strip = Image.new("RGB", (512, 512 * len(tiles)))
    for i, t in enumerate(tiles):
        strip.paste(t, (0, 512 * i))
    strip.save(OUT / "surfaces.jpg", quality=86)
