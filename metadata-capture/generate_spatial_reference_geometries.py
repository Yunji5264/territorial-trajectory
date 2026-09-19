import argparse
import json
from pathlib import Path

import geopandas as gpd
import pandas as pd
from shapely.geometry import shape
from shapely.ops import unary_union


DEFAULT_INPUT = Path(
    r"C:\Users\ADMrechbay20\PycharmProjects\metadata capture\ref\ref_spatial\ref_spatial_complet.csv"
)

DEFAULT_OUTPUT_DIR = Path(
    r"C:\Users\ADMrechbay20\PycharmProjects\metadata capture\ref\ref_spatial\generated_geometry"
)

OUTPUT_DRIVER = "geoparquet"
OUTPUT_CRS = "EPSG:4326"


LEVELS = {
    "reg": {
        "code": "Code Officiel Région",
        "nom": "Nom Officiel Région",
    },
    "dep": {
        "code": "Code Officiel Département",
        "nom": "Nom Officiel Département",
    },
    "arr_dep": {
        "code": "Code Officiel Arrondissement départemental",
        "nom": "Nom Officiel Arrondissement départemental",
    },
    "zone_emploi_2020": {
        "code": "Code Officiel Zone emploi 2020",
        "nom": "Nom Officiel Zone emploi 2020",
    },
    "bassin_vie_2022": {
        "code": "Code Officiel Bassin vie 2022",
        "nom": "Nom Officiel Bassin vie 2022",
    },
    "epci": {
        "code": "Code Officiel EPCI",
        "nom": "Nom Officiel EPCI",
    },
    "ept": {
        "code": "Code Officiel EPT",
        "nom": "Nom Officiel EPT",
    },
    "com": {
        "code": "Code Officiel Commune",
        "nom": "Nom Officiel Commune",
    },
    "com_arr": {
        "code": "Code Officiel Commune / Arrondissement Municipal",
        "nom": "Nom Officiel Commune / Arrondissement Municipal",
    },
    "iris": {
        "code": "Code Officiel IRIS",
        "nom": "Nom Officiel IRIS",
    },
    "grand_quartier": {
        "code": "Code Grand Quartier",
        "nom": "Libellé Grand Quartier",
    },
    "zone_emploi_2010": {
        "code": "Code Officiel Zone emploi 2010",
        "nom": "Nom Officiel Zone emploi 2010",
    },
    "academie": {
        "code": "Code Officiel Académie",
        "nom": "Nom Officiel Académie",
    },
    "canton": {
        "code": "Code Officiel Canton",
        "nom": "Nom Officiel Canton",
    },
}


def _clean_text(value):
    if pd.isna(value):
        return ""
    return str(value).strip()


def _geometry_from_geojson(value):
    if pd.isna(value):
        return None
    text = str(value).strip()
    if not text:
        return None
    return shape(json.loads(text))


def _merge_geometries(existing, new_geom):
    if existing is None:
        return new_geom
    if new_geom is None:
        return existing
    return unary_union([existing, new_geom])


def _assert_parquet_magic(path):
    with open(path, "rb") as f:
        magic = f.read(4)
    if magic != b"PAR1":
        raise ValueError(f"{path} is not a real Parquet file; first 4 bytes are {magic!r}")


def _available_levels(input_path):
    columns = set(pd.read_csv(input_path, nrows=0, dtype=str).columns)
    return {
        level: cfg
        for level, cfg in LEVELS.items()
        if cfg["code"] in columns and cfg["nom"] in columns
    }


def build_all_level_geometries(input_path, output_dir, chunksize):
    levels = _available_levels(input_path)
    if not levels:
        raise ValueError("No known spatial levels were found in the input CSV header.")

    output_dir.mkdir(parents=True, exist_ok=True)

    usecols = {"Geo Shape"}
    for cfg in levels.values():
        usecols.add(cfg["code"])
        usecols.add(cfg["nom"])

    geometries = {level: {} for level in levels}
    names = {level: {} for level in levels}

    reader = pd.read_csv(
        input_path,
        usecols=sorted(usecols),
        dtype=str,
        chunksize=chunksize,
    )

    for chunk_index, chunk in enumerate(reader, start=1):
        chunk = chunk.dropna(subset=["Geo Shape"])
        if chunk.empty:
            continue

        chunk = chunk.copy()
        chunk["_geometry"] = chunk["Geo Shape"].map(_geometry_from_geojson)
        chunk = chunk.dropna(subset=["_geometry"])

        for level, cfg in levels.items():
            code_col = cfg["code"]
            nom_col = cfg["nom"]

            sub = chunk.dropna(subset=[code_col])
            if sub.empty:
                continue

            for code, rows in sub.groupby(code_col, sort=False):
                clean_code = _clean_text(code)
                if not clean_code:
                    continue

                first_name = rows[nom_col].dropna()
                if clean_code not in names[level]:
                    names[level][clean_code] = (
                        _clean_text(first_name.iloc[0]) if not first_name.empty else ""
                    )

                merged = unary_union(list(rows["_geometry"]))
                geometries[level][clean_code] = _merge_geometries(
                    geometries[level].get(clean_code),
                    merged,
                )

        print(f"Processed chunk {chunk_index}")

    for level in levels:
        rows = [
            {
                "code": code,
                "nom": names[level].get(code, ""),
                "geometry": geom,
            }
            for code, geom in geometries[level].items()
            if geom is not None
        ]

        out = gpd.GeoDataFrame(rows, geometry="geometry", crs=OUTPUT_CRS).sort_values("code")
        output_path = output_dir / f"{level}_geometry.parquet"
        out.to_parquet(output_path, index=False)
        _assert_parquet_magic(output_path)
        print(f"Wrote {level}: {len(out)} rows -> {output_path}")


def main():
    parser = argparse.ArgumentParser(
        description="Generate GeoParquet geometry reference files for every known spatial level."
    )
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--chunksize", type=int, default=10_000)
    args = parser.parse_args()

    build_all_level_geometries(args.input, args.output_dir, args.chunksize)


if __name__ == "__main__":
    main()
