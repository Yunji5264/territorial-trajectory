"use strict";

import * as topojson from "topojson-client";
import { Topology } from "topojson-specification";

export interface GeoFeature {
    type: "Feature";
    properties: { code: string; nom: string; [key: string]: unknown };
    geometry: unknown;
    id?: string | number;
}

export interface GeoCollection {
    type: "FeatureCollection";
    features: GeoFeature[];
}

const topoData: Topology = require("./communeData.json");

export const communeGeo: GeoCollection =
    topojson.feature(topoData, (topoData as any).objects.data) as unknown as GeoCollection;
