from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen


URLS = (
    "https://raw.githubusercontent.com/timurkanaz/Russia_geojson_boundaries/master/GeoJson's/Countries/Russia_regions.geojson",
    "https://raw.githubusercontent.com/codeforamerica/click_that_hood/master/public/data/russia.geojson",
)
DESTINATION = Path(__file__).parent / "static" / "russia.geojson"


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


if __name__ == "__main__":
    download_geojson()
