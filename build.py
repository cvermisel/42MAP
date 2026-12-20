import json
import re
import sys
from pathlib import Path

import requests
from bs4 import BeautifulSoup
from geopy.exc import GeocoderServiceError
from geopy.extra.rate_limiter import RateLimiter
from geopy.geocoders import Nominatim


ROOT = Path(__file__).resolve().parent
SQUADS_PATH = ROOT / "squads.txt"
GEOJSON_PATH = ROOT / "static" / "russia.geojson"
CACHE_PATH = ROOT / "geo_cache.json"
OUTPUT_PATH = ROOT / "squads.json"
FLAGS_DIR = ROOT / "static" / "flags"
TELEGRAM_LINK_PATTERN = re.compile(r"^https://t\.me/([A-Za-z0-9_]{1,32})/?$")
HTTP_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    )
}
EXAMPLE_LINE = "42 Иркутск | Иркутск | https://t.me/test | flags/irk.png | Описание"
BELARUS_LOCATION_NAMES = {
    "минск",
    "брест",
    "гомель",
    "гродно",
    "могилёв",
    "могилев",
    "витебск",
    "minsk",
    "brest",
    "gomel",
    "grodno",
    "hrodna",
    "mogilev",
    "vitebsk",
    "минская область",
    "брестская область",
    "гомельская область",
    "гродненская область",
    "могилёвская область",
    "могилевская область",
    "витебская область",
    "minsk region",
    "brest region",
    "gomel region",
    "grodno region",
    "mogilev region",
    "vitebsk region",
}


def normalize_location(location: str) -> str:
    return " ".join(location.casefold().replace("ё", "е").split())


BELARUS_LOCATION_NAMES_NORMALIZED = {
    normalize_location(name) for name in BELARUS_LOCATION_NAMES
}


def country_code_for_location(location: str):
    normalized = normalize_location(location)
    if (
        normalized in BELARUS_LOCATION_NAMES_NORMALIZED
        or "беларус" in normalized
        or "belarus" in normalized
    ):
        return "by"
    return None


def create_squads_file() -> None:
    with GEOJSON_PATH.open(encoding="utf-8") as geojson_file:
        geojson = json.load(geojson_file)

    region_names = []
    for feature in geojson.get("features", []):
        properties = feature.get("properties") or {}
        name = properties.get("name") or properties.get("name_latin")
        if name:
            region_names.append(str(name).strip())

    if len(region_names) != 83:
        raise ValueError(
            "Expected 83 named Russian regions in {}, found {}.".format(
                GEOJSON_PATH, len(region_names)
            )
        )

    lines = [EXAMPLE_LINE]
    lines.extend(" | {} | | | ".format(name) for name in region_names)
    lines.append(" | Беларусь | | | ")
    SQUADS_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")


def load_cache() -> dict:
    if not CACHE_PATH.exists():
        return {}
    with CACHE_PATH.open(encoding="utf-8") as cache_file:
        cache = json.load(cache_file)
    if not isinstance(cache, dict):
        raise ValueError("{} must contain a JSON object.".format(CACHE_PATH))
    return cache


def fetch_telegram_avatar(telegram: str) -> str:
    """Download a Telegram channel avatar found on its public web page.

    Returns the relative flag path (``flags/<slug>.jpg``) on success, or an
    empty string when the link is invalid, the page has no avatar, or any
    network error occurs.
    """
    match = TELEGRAM_LINK_PATTERN.match(telegram)
    if match is None:
        return ""
    channel_slug = match.group(1)

    FLAGS_DIR.mkdir(parents=True, exist_ok=True)
    image_path = FLAGS_DIR / "{}.jpg".format(channel_slug)
    relative_path = "flags/{}.jpg".format(channel_slug)
    if image_path.exists():
        return relative_path

    try:
        page_response = requests.get(telegram, headers=HTTP_HEADERS, timeout=30)
        page_response.raise_for_status()
        soup = BeautifulSoup(page_response.text, "html.parser")
        og_image = soup.find("meta", property="og:image")
        if og_image is None:
            return ""
        avatar_url = (og_image.get("content") or "").strip()
        if not avatar_url:
            return ""

        image_response = requests.get(avatar_url, headers=HTTP_HEADERS, timeout=30)
        image_response.raise_for_status()
        if not image_response.content:
            return ""
        image_path.write_bytes(image_response.content)
        return relative_path
    except requests.RequestException as error:
        print(
            "Could not fetch Telegram avatar for {}: {}".format(telegram, error),
            file=sys.stderr,
        )
        return ""


def save_json(path: Path, data: object) -> None:
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def build_squads() -> None:
    if not SQUADS_PATH.exists():
        create_squads_file()

    cache = load_cache()
    geolocator = Nominatim(user_agent="42map")
    geocode = RateLimiter(
        geolocator.geocode,
        min_delay_seconds=1,
        max_retries=0,
        swallow_exceptions=False,
    )
    squads = []

    with SQUADS_PATH.open(encoding="utf-8") as squads_file:
        for line_number, raw_line in enumerate(squads_file, start=1):
            if not raw_line.strip():
                continue

            fields = raw_line.split("|", 4)
            if len(fields) != 5:
                print(
                    "Skipping line {}: expected five pipe-separated fields.".format(line_number),
                    file=sys.stderr,
                )
                continue

            name, location, telegram, flag, description = (
                field.strip() for field in fields
            )
            if not name:
                continue
            if not location:
                print(
                    "Skipping line {} ({}): location is empty.".format(line_number, name),
                    file=sys.stderr,
                )
                continue

            country_code = country_code_for_location(location)
            cache_key = location if country_code is None else "{}|country={}".format(location, country_code)
            coordinates = cache.get(cache_key)
            if coordinates is None:
                try:
                    result = (
                        geocode(location, country_codes=country_code)
                        if country_code
                        else geocode(location)
                    )
                except GeocoderServiceError as error:
                    print(
                        "Could not geocode {!r} on line {}: {}".format(
                            location, line_number, error
                        ),
                        file=sys.stderr,
                    )
                    continue
                if result is None:
                    print(
                        "No geocoding result for {!r} on line {}.".format(
                            location, line_number
                        ),
                        file=sys.stderr,
                    )
                    continue

                coordinates = {"lat": result.latitude, "lng": result.longitude}
                cache[cache_key] = coordinates
                save_json(CACHE_PATH, cache)

            if not isinstance(coordinates, dict) or "lat" not in coordinates or "lng" not in coordinates:
                raise ValueError(
                    "Invalid coordinate entry for {!r} in {}.".format(location, CACHE_PATH)
                )

            if not flag and telegram:
                flag = fetch_telegram_avatar(telegram)

            squads.append(
                {
                    "name": name,
                    "location": location,
                    "tg": telegram,
                    "flag": flag,
                    "desc": description,
                    "lat": coordinates["lat"],
                    "lng": coordinates["lng"],
                }
            )

    save_json(OUTPUT_PATH, squads)
    print("Saved {} squads to {}.".format(len(squads), OUTPUT_PATH))


if __name__ == "__main__":
    build_squads()
