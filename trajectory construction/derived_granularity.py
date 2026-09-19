"""Resolve and materialize derived observations without confusing scope with grain."""
from __future__ import annotations

import re
import io
import pandas as pd

ALIASES = {
    "commune": ["CODGEO", "Code commune", "commune_code", "COM"],
    "departement": ["DEP", "Code département", "departement_code"],
    "region": ["REG", "Code région Insee"],
    "iris": ["IRIS", "CODE_IRIS"], "epci": ["EPCI", "Code EPCI"],
    "year": ["year", "Année", "annee", "Rentrée scolaire"],
    "month": ["month", "mois"], "date": ["date"],
    "quarter": ["quarter", "trimestre"], "week": ["week", "semaine"],
}
REFERENCE_COLUMNS = {
    "commune": "Code Officiel Commune", "iris": "Code Officiel IRIS",
    "departement": "Code Officiel Département", "region": "Code Officiel Région",
    "academie": "Code Officiel Académie", "epci": "Code Officiel EPCI",
    "canton": "Code Officiel Canton", "arrondissement_departemental": "Code Officiel Arrondissement départemental",
    "arrondissement_communal": "Code Officiel Commune / Arrondissement Municipal",
}


def attach_reference_mappings(selections, reference_bytes, hierarchy):
    """Attach only unambiguous memberships; never split an observation among parents."""
    if not reference_bytes:
        return
    reference = pd.read_csv(io.BytesIO(reference_bytes), dtype=str,
                            usecols=lambda c: c in REFERENCE_COLUMNS.values())
    for selection in selections:
        native = selection.get("spatial_granularity")
        source_column = REFERENCE_COLUMNS.get(native)
        field = dimension_field(selection, native, "spatial")
        if source_column not in reference.columns or not field:
            continue
        wanted = set(selection["data"][field].map(lambda v: spatial_code(v, native)))
        source_codes = reference[source_column].map(lambda v: spatial_code(v, native))
        subset = reference.loc[source_codes.isin(wanted)].copy()
        subset["_source_code"] = source_codes.loc[subset.index]
        mappings = selection.setdefault("spatial_parent_maps", {})
        for parent in ancestors(native, hierarchy["spatial"]) - {native}:
            column = REFERENCE_COLUMNS.get(parent)
            if column not in subset.columns:
                continue
            pairs = {}
            for source, target in zip(subset["_source_code"], subset[column]):
                pairs.setdefault(source, set()).add(spatial_code(target, parent))
            if wanted and all(source in pairs and len(pairs[source]) == 1 and None not in pairs[source] for source in wanted):
                mappings[parent] = {source: next(iter(pairs[source])) for source in wanted}


def ancestors(level, branches):
    result = {level}
    for branch in branches:
        flat = [item for item in branch if isinstance(item, str)]
        if level in flat:
            result.update(flat[:flat.index(level) + 1])
    return result


def dimension_field(selection, level, kind):
    columns = list(selection["data"].columns)
    properties = selection.get("attribute_property_map") or {}
    fields = [c for c in columns if properties.get(c, {}).get(kind + "Level") == level]
    if kind == "spatial":
        fields.sort(key=lambda c: not bool(re.search(r"code|insee|codgeo", c, re.I)))
    aliases = {c.casefold(): c for c in columns}
    return next(iter(fields), None) or next(
        (aliases[a.casefold()] for a in ALIASES.get(level, []) if a.casefold() in aliases), None
    )


def spatial_code(value, level):
    if pd.isna(value) or str(value).strip() == "":
        return None
    text = re.sub(r"\.0$", "", str(value).strip()).upper()
    width = {"commune": 5, "iris": 9, "departement": 2, "region": 2, "academie": 2}.get(level, 0)
    return text.zfill(width)


def temporal_bucket(value, source, target):
    if pd.isna(value):
        return None
    text = str(value).strip()
    if source == "year":
        match = re.match(r"(\d{4})(?:\D|$)", text)
        return match.group(1) if match else None
    if source == "quarter":
        match = re.fullmatch(r"(\d{4})[- ]?[QT]([1-4])", text, re.I)
        if not match:
            return None
        return match.group(1) if target == "year" else f"{match[1]}Q{match[2]}"
    if source == "week":
        # ISO weeks may cross calendar years: no implicit annual reassignment.
        match = re.fullmatch(r"(\d{4})-?W(\d{2})", text, re.I)
        return f"{match[1]}-W{match[2]}" if match and target == "week" else None
    stamp = pd.to_datetime(text, errors="coerce")
    if pd.isna(stamp):
        return None
    if target == "year":
        return str(stamp.year)
    if target == "quarter":
        return f"{stamp.year}Q{stamp.quarter}"
    if target == "month":
        return stamp.strftime("%Y-%m")
    if target == "week":
        return stamp.strftime("%G-W%V")
    return stamp.strftime("%Y-%m-%d")


def resolve_derived_granularity(definition, selections, hierarchy):
    """Find the unique finest common *reachable* spatial and temporal grain."""
    aliases = {}
    for selection in selections:
        for alias in selection.get("formula_table_aliases") or [selection["formula_table_name"]]:
            key = alias.casefold()
            if key in aliases and aliases[key] is not selection:
                raise ValueError(f"Ambiguous formula table {alias!r}")
            aliases[key] = selection
    references = re.findall(r"([A-Za-z_][A-Za-z0-9_-]*)\s*\[([^\]]+)\]", definition["formula"])
    sources = {}
    for alias, field in references:
        selection = aliases.get(alias.casefold())
        if selection is None or field not in selection["data"].columns:
            raise ValueError(f"Unresolved derived dependency {alias}[{field}]")
        sources[selection["candidate_id"]] = selection
    if not sources:
        raise ValueError("A derived indicator needs at least one source field")
    bindings = []
    for selection in sources.values():
        binding = {"selection": selection}
        for kind in ("spatial", "temporal"):
            native = selection.get(kind + "_granularity")
            if not native or native == "mixed":
                raise ValueError(f"Unknown {kind} observation grain for {selection['candidate_id']}")
            options = {}
            for target in ancestors(native, hierarchy[kind]):
                field = dimension_field(selection, target, kind)
                if kind == "spatial":
                    if field:
                        options[target] = (field, target, False)
                    elif target in selection.get("spatial_parent_maps", {}):
                        field = dimension_field(selection, native, kind)
                        if field:
                            options[target] = (field, native, selection["spatial_parent_maps"][target])
                    elif target == "departement" and native == "commune":
                        field = dimension_field(selection, native, kind)
                        if field:
                            options[target] = (field, native, True)
                else:
                    field = dimension_field(selection, native, kind)
                    if field and not (native == "week" and target != "week"):
                        options[target] = (field, native, False)
            binding[kind] = options
        bindings.append(binding)
    result = {}
    for kind in ("spatial", "temporal"):
        common = set.intersection(*(set(b[kind]) for b in bindings))
        finest = [level for level in common if not any(
            level != other and level in ancestors(other, hierarchy[kind]) for other in common
        )]
        if len(finest) != 1:
            raise ValueError(f"No unique reachable common {kind} grain for {definition['name']}: {sorted(finest)}")
        result[kind + "Granularity"] = finest[0]
    return result, bindings


def observation_keys(frame, binding, granularity):
    spatial_level = granularity["spatialGranularity"]
    temporal_level = granularity["temporalGranularity"]
    spatial_field, native, prefix = binding["spatial"][spatial_level]
    temporal_field, temporal_native, _ = binding["temporal"][temporal_level]
    spatial = frame[spatial_field].map(lambda v: spatial_code(v, native))
    if isinstance(prefix, dict):
        spatial = spatial.map(prefix)
    elif prefix:
        spatial = spatial.map(lambda v: v[:3] if v and v.startswith(("97", "98")) else v[:2] if v else None)
    temporal = frame[temporal_field].map(lambda v: temporal_bucket(v, temporal_native, temporal_level))
    if spatial.isna().any() or temporal.isna().any():
        raise ValueError("Derived observations have missing or invalid dimension keys")
    return list(zip(spatial, temporal))


