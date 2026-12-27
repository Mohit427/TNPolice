"""Saves the OpenStreetMap layers for central Chennai, as packaged by the Overture Maps Foundation.

Usage: python tools/map/fetch.py   (needs internet and `pip install pyarrow`)
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.dataset as ds
import pyarrow.fs as fs
import pyarrow.parquet as pq

RELEASE = "2026-12-16.0"
WEST, SOUTH, EAST, NORTH = 80.255, 13.026, 80.302, 13.090
LAYERS = {"building": "buildings", "segment": "transportation", "water": "base", "land": "base", "land_use": "base"}
COLUMNS = ("id", "geometry", "sources", "names", "height", "num_floors", "class", "subtype")


def save(layer: str) -> None:
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2")
    data = ds.dataset(f"overturemaps-us-west-2/release/{RELEASE}/theme={LAYERS[layer]}/type={layer}/", filesystem=s3)
    box = [pc.field("bbox", k) for k in ("xmin", "xmax", "ymin", "ymax")]
    inside = (box[0] < EAST) & (box[1] > WEST) & (box[2] < NORTH) & (box[3] > SOUTH)
    table = data.to_table(columns=[c for c in COLUMNS if c in data.schema.names], filter=inside)
    pq.write_table(table, Path(__file__).parent / f"{layer}.parquet")
    print(layer, table.num_rows)


if __name__ == "__main__":
    with ThreadPoolExecutor() as pool:
        list(pool.map(save, LAYERS))
