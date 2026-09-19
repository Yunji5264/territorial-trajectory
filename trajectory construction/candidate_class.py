from __future__ import annotations

from typing import Any, Dict, List, Optional


# ============================================================
# PREDEFINED REFERENCE STRUCTURES
# ============================================================

class Theme:
    def __init__(
        self,
        themeName: str,
        themeDescription: str = "",
        subThemes: Optional[List["Theme"]] = None
    ):
        self.themeName = themeName
        self.themeDescription = themeDescription
        self.subThemes = subThemes if subThemes is not None else []

    def to_dict(self) -> Dict[str, Any]:
        return {
            "themeName": self.themeName,
            "themeDescription": self.themeDescription,
            "subThemes": [
                theme.to_dict()
                for theme in self.subThemes
            ]
        }


class SpatialLevel:
    def __init__(
        self,
        spatialLevel: str,
        coarserLevels: Optional[List["SpatialLevel"]] = None
    ):
        self.spatialLevel = spatialLevel
        self.coarserLevels = (
            coarserLevels
            if coarserLevels is not None
            else []
        )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "spatialLevel": self.spatialLevel,
            "coarserLevels": [
                level.spatialLevel
                for level in self.coarserLevels
            ]
        }


class TemporalLevel:
    def __init__(
        self,
        temporalLevel: str,
        coarserLevels: Optional[List["TemporalLevel"]] = None
    ):
        self.temporalLevel = temporalLevel
        self.coarserLevels = (
            coarserLevels
            if coarserLevels is not None
            else []
        )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "temporalLevel": self.temporalLevel,
            "coarserLevels": [
                level.temporalLevel
                for level in self.coarserLevels
            ]
        }


# ============================================================
# REQUIREMENT
# ============================================================

class Requirement:
    def __init__(
        self,
        reqId: str,
        reqDescription: str
    ):
        self.reqId = reqId
        self.reqDescription = reqDescription

    def to_dict(self) -> Dict[str, Any]:
        return {
            "reqId": self.reqId,
            "reqDescription": self.reqDescription
        }


# ============================================================
# ATTRIBUTE
# ============================================================

class Attribute:
    def __init__(
        self,
        dataName: str,
        dataDescription: str,
        dataType: str,
        **properties: Any
    ):
        self.dataName = dataName
        self.dataDescription = dataDescription
        self.dataType = dataType
        self.properties = properties

    def to_dict(self) -> Dict[str, Any]:
        return {
            "dataName": self.dataName,
            "dataDescription": self.dataDescription,
            "dataType": self.dataType,
            **self.properties,
        }


# ============================================================
# TIME PERIOD
# ============================================================

class TimePeriod:
    def __init__(
        self,
        startTime: str,
        endTime: str
    ):
        self.startTime = startTime
        self.endTime = endTime

    def to_dict(self) -> Dict[str, Any]:
        return {
            "startTime": self.startTime,
            "endTime": self.endTime
        }


# ============================================================
# SPATIAL MATCH
# ============================================================

class SpatialMatch:
    def __init__(
        self,
        spatialScopeLevel: SpatialLevel,
        spatialScope: Optional[List[str]] = None
    ):
        self.spatialScopeLevel = spatialScopeLevel
        self.spatialScope = (
            spatialScope
            if spatialScope is not None
            else []
        )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "spatialScopeLevel": (
                self.spatialScopeLevel.spatialLevel
                if self.spatialScopeLevel
                else None
            ),
            "spatialScope": self.spatialScope
        }


# ============================================================
# TEMPORAL MATCH
# ============================================================

class TemporalMatch:
    def __init__(
        self,
        temporalScopeLevel: TemporalLevel,
        timePeriods: Optional[List[TimePeriod]] = None
    ):
        self.temporalScopeLevel = temporalScopeLevel
        self.timePeriods = (
            timePeriods
            if timePeriods is not None
            else []
        )

    def addPeriod(
        self,
        startTime: str,
        endTime: str
    ) -> TimePeriod:
        period = TimePeriod(
            startTime=startTime,
            endTime=endTime
        )
        self.timePeriods.append(period)
        return period

    def to_dict(self) -> Dict[str, Any]:
        return {
            "temporalScopeLevel": (
                self.temporalScopeLevel.temporalLevel
                if self.temporalScopeLevel
                else None
            ),
            "timePeriods": [
                period.to_dict()
                for period in self.timePeriods
            ]
        }


# ============================================================
# RAW DATASET REFERENCE
# ============================================================

class RawDataset:
    def __init__(
        self,
        rawzonePath: str,
        spatialGranularity: SpatialLevel,
        spatialScope: Any,
        temporalGranularity: TemporalLevel,
        temporalScope: Any,
        themes: Optional[List[Theme]] = None
    ):
        self.rawzonePath = rawzonePath
        self.spatialGranularity = spatialGranularity
        self.spatialScope = spatialScope
        self.temporalGranularity = temporalGranularity
        self.temporalScope = temporalScope
        self.themes = themes if themes is not None else []

    def to_dict(self) -> Dict[str, Any]:
        return {
            "rawzonePath": self.rawzonePath,

            "spatialGranularity": (
                self.spatialGranularity.spatialLevel
                if self.spatialGranularity
                else None
            ),

            "spatialScope": self.spatialScope,

            "temporalGranularity": (
                self.temporalGranularity.temporalLevel
                if self.temporalGranularity
                else None
            ),

            "temporalScope": self.temporalScope,

            "themes": [
                theme.to_dict()
                for theme in self.themes
            ]
        }


# ============================================================
# CANDIDATE DATASET
# ============================================================

class CandidateDataset:
    def __init__(
        self,

        # Identification
        id: str,
        prepzonePath: str,

        # Physical / structural information
        rowCount: int,
        colCount: int,
        fileSize: int,
        schemaSignature: str,
        checksum: str,
        creationTime: str,
        status: str,

        # Candidate descriptors
        thematicMatch: Optional[List[Theme]],
        spatialMatch: SpatialMatch,
        temporalMatch: TemporalMatch,
        spatialGranularity: SpatialLevel,
        temporalGranularity: TemporalLevel,

        # Relationships
        selectedAttributes: Optional[List[Attribute]] = None,
        usedFor: Optional[List[Requirement]] = None,
        extractedFrom: Optional[RawDataset] = None
    ):
        self.id = id
        self.prepzonePath = prepzonePath

        self.rowCount = rowCount
        self.colCount = colCount
        self.fileSize = fileSize
        self.schemaSignature = schemaSignature
        self.checksum = checksum
        self.creationTime = creationTime
        self.status = status

        self.thematicMatch = (
            thematicMatch
            if thematicMatch is not None
            else []
        )

        self.spatialMatch = spatialMatch
        self.temporalMatch = temporalMatch

        self.spatialGranularity = spatialGranularity
        self.temporalGranularity = temporalGranularity

        self.selectedAttributes = (
            selectedAttributes
            if selectedAttributes is not None
            else []
        )

        self.usedFor = (
            usedFor
            if usedFor is not None
            else []
        )

        self.extractedFrom = extractedFrom

    def to_dict(self) -> Dict[str, Any]:
        return {
            "id": self.id,
            "prepzonePath": self.prepzonePath,

            "rowCount": self.rowCount,
            "colCount": self.colCount,
            "fileSize": self.fileSize,
            "schemaSignature": self.schemaSignature,
            "checksum": self.checksum,
            "creationTime": self.creationTime,
            "status": self.status,

            "thematicMatch": [
                theme.to_dict()
                for theme in self.thematicMatch
            ],

            "spatialMatch": (
                self.spatialMatch.to_dict()
                if self.spatialMatch
                else None
            ),

            "temporalMatch": (
                self.temporalMatch.to_dict()
                if self.temporalMatch
                else None
            ),

            "spatialGranularity": (
                self.spatialGranularity.spatialLevel
                if self.spatialGranularity
                else None
            ),

            "temporalGranularity": (
                self.temporalGranularity.temporalLevel
                if self.temporalGranularity
                else None
            ),

            "selectedAttributes": [
                attribute.to_dict()
                for attribute in self.selectedAttributes
            ],

            "usedFor": [
                requirement.to_dict()
                for requirement in self.usedFor
            ],

            "extractedFrom": (
                self.extractedFrom.to_dict()
                if self.extractedFrom
                else None
            )
        }
