from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen


URLS = (
    "https://raw.githubusercontent.com/timurkanaz/Russia_geojson_boundaries/master/GeoJson's/Countries/Russia_regions.geojson",
    "https://raw.githubusercontent.com/codeforamerica/click_that_hood/master/public/data/russia.geojson",
)
DESTINATION = Path(__file__).parent / "static" / "russia.geojson"
BELARUS_URL = (
    "https://www.geoboundaries.org/data/snapshots/"
    "1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/"
    "gbOpen/BLR/ADM0/geoBoundaries-BLR-ADM0_simplified.geojson"
)
BELARUS_DESTINATION = Path(__file__).parent / "static" / "belarus.geojson"


def download_geojson() -> None:
    DESTINATION.parent.mkdir(parents=True, exist_ok=True)
    errors = []

    for url in URLS:
        try:
            with urlopen(url, timeout=30) as response:
                data = response.read()
            if not data:
                raise ValueError("The downloaded file was empty.")
            DESTINATION.write_bytes(data)
            print("Saved Russia region boundaries to {}".format(DESTINATION))
            return
        except (URLError, TimeoutError, ValueError) as error:
            errors.append("{}: {}".format(url, error))

    raise RuntimeError("Could not download Russia region boundaries:\n{}".format("\n".join(errors)))


def download_belarus_geojson() -> None:
    try:
        with urlopen(BELARUS_URL, timeout=30) as response:
            data = response.read()
        if not data:
            raise ValueError("The downloaded file was empty.")
        BELARUS_DESTINATION.write_bytes(data)
        print("Saved Belarus boundary to {}".format(BELARUS_DESTINATION))
    except (URLError, TimeoutError, ValueError) as error:
        raise RuntimeError("Could not download Belarus boundary: {}".format(error)) from error


if __name__ == "__main__":
    download_geojson()
    download_belarus_geojson()
