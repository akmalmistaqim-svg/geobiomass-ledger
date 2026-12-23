from typing import Any, Dict, List

DEFAULT_EAST_JAVA_PRESETS: List[Dict[str, Any]] = [
    {
        "slug": "ngawi-paddy",
        "title": "Sentra Padi Irigasi Ngawi",
        "regency": "Kabupaten Ngawi",
        "province": "Jawa Timur",
        "description": (
            "Hamparan sawah irigasi teknis penghasil jerami padi pascapanen "
            "untuk bahan baku biopelet dan biochar."
        ),
        "crop_type": "paddy",
        "default_conversion_target": "biopellet",
        "area_ha": 171.65,
        "geojson_geometry": {
            "type": "Polygon",
            "coordinates": [
                [
                    [111.420, -7.415],
                    [111.434, -7.415],
                    [111.434, -7.425],
                    [111.420, -7.425],
                    [111.420, -7.415],
                ]
            ],
        },
    },
    {
        "slug": "madiun-sugarcane",
        "title": "Klaster Perkebunan Tebu Madiun",
        "regency": "Kabupaten Madiun",
        "province": "Jawa Timur",
        "description": (
            "Lahan perkebunan tebu intensif dengan potensi limbah daun kering (klaras) "
            "berkalori tinggi untuk ko-firing biopelet."
        ),
        "crop_type": "sugarcane",
        "default_conversion_target": "biopellet",
        "area_ha": 196.03,
        "geojson_geometry": {
            "type": "Polygon",
            "coordinates": [
                [
                    [111.532, -7.726],
                    [111.548, -7.726],
                    [111.548, -7.736],
                    [111.532, -7.736],
                    [111.532, -7.726],
                ]
            ],
        },
    },
    {
        "slug": "malang-mixed",
        "title": "Lahan Pertanian Campuran Malang",
        "regency": "Kabupaten Malang",
        "province": "Jawa Timur",
        "description": (
            "Area budidaya rotasi padi-tebu-palawija dengan potensi pemanfaatan "
            "residu campuran menjadi biochar pembenah tanah."
        ),
        "crop_type": "mixed",
        "default_conversion_target": "biochar",
        "area_ha": 121.16,
        "geojson_geometry": {
            "type": "Polygon",
            "coordinates": [
                [
                    [112.610, -8.170],
                    [112.621, -8.170],
                    [112.621, -8.179],
                    [112.610, -8.179],
                    [112.610, -8.170],
                ]
            ],
        },
    },
]
