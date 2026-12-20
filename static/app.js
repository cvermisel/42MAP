(function () {
  "use strict";

  const map = L.map("map", {
    attributionControl: false,
    zoomControl: true,
    maxZoom: 19,
    preferCanvas: true,
    maxBoundsViscosity: 1.0
  }).setView([62.0, 95.0], 3);
  const defaultStyle = { color: "#3a3a3c", weight: 1.5, fillColor: "#1c1c1e", fillOpacity: 0.85 };
  const selectedStyle = { color: "#FACC15", weight: 2.5, fillColor: "#FACC15", fillOpacity: 0.3 };
  const regionRenderer = L.canvas({ padding: 0.5 });
  const panel = document.getElementById("region-panel");
  const regionName = document.getElementById("region-name");
  const searchInput = document.getElementById("squad-search");
  const clearSearch = document.getElementById("clear-search");
  const counter = document.getElementById("squad-counter");
  const markerLayers = L.markerClusterGroup({
    spiderfyOnMaxZoom: true,
    showCoverageOnHover: false,
    maxClusterRadius: 48,
    iconCreateFunction: function (cluster) {
      return L.divIcon({
        className: "marker-cluster",
        html: '<div class="squad-cluster">' + cluster.getChildCount() + "</div>",
        iconSize: [42, 42]
      });
    }
  });
  let selectedLayer = null;
  let squads = [];

  markerLayers.addTo(map);

  function getRegionName(feature) {
    const properties = feature.properties || {};
    const name = properties.name || properties.shapeName || properties.NAME_1 || properties.name_1 ||
      properties.NAME || properties.region || properties.Region || properties.title;
    if (properties.shapeISO === "BLR" || String(name).toLowerCase() === "belarus") {
      return "Беларусь";
    }
    return name ? String(name) : "Unknown region";
  }

  function shiftNegativeLongitudes(geojson) {
    function shiftCoordinates(coordinates) {
      if (!Array.isArray(coordinates)) return;
      if (typeof coordinates[0] === "number") {
        if (coordinates[0] < 0) coordinates[0] += 360;
        return;
      }
      coordinates.forEach(shiftCoordinates);
    }

    function shiftGeometry(geometry) {
      if (!geometry) return;
      if (geometry.type === "GeometryCollection") {
        (geometry.geometries || []).forEach(shiftGeometry);
      } else {
        shiftCoordinates(geometry.coordinates);
      }
    }

    if (geojson.type === "FeatureCollection") {
      (geojson.features || []).forEach(function (feature) {
        shiftGeometry(feature.geometry);
      });
    } else if (geojson.type === "Feature") {
      shiftGeometry(geojson.geometry);
    } else {
      shiftGeometry(geojson);
    }
  }

  function closePanel() {
    panel.classList.remove("open");
    panel.setAttribute("aria-hidden", "true");
    if (selectedLayer) {
      selectedLayer.setStyle(defaultStyle);
      selectedLayer = null;
    }
  }

  function onEachRegion(feature, layer) {
    const name = getRegionName(feature);
    layer.bindTooltip(name, { className: "region-tooltip", sticky: true, direction: "top" });

    layer.on({
      mouseover: function () {
        if (layer !== selectedLayer) layer.setStyle({ color: "#FACC15", weight: 2.5 });
        if (layer.bringToFront) layer.bringToFront();
      },
      mouseout: function () {
        if (layer !== selectedLayer) layer.setStyle(defaultStyle);
      },
      click: function () {
        if (selectedLayer && selectedLayer !== layer) selectedLayer.setStyle(defaultStyle);
        selectedLayer = layer;
        selectedLayer.setStyle(selectedStyle);
        regionName.textContent = name;
        panel.classList.add("open");
        panel.setAttribute("aria-hidden", "false");
      }
    });
  }

  function flagSource(flag) {
    if (!flag || typeof flag !== "string") return "";
    const value = flag.trim();
    if (!value) return "";
    if (/^https?:\/\//i.test(value)) return value;
    return "/static/" + value.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/");
  }

  function createFlagContent(container) {
    const fallback = document.createElement("span");
    fallback.className = "flag-fallback";
    fallback.textContent = "42";
    fallback.hidden = true;
    container.appendChild(fallback);
    return fallback;
  }

  function createFlag(flag, className) {
    const container = document.createElement("div");
    container.className = className;

    // Map pins get an inner circular viewport so the avatar fills the whole
    // circle of the rotated pin with no black half-moon cutoff. The wrapper
    // is not rotated, so its circular clip always matches the visible round
    // part of the pin and the image needs no counter-rotation.
    let host = container;
    if (className === "squad-marker") {
      host = document.createElement("div");
      host.className = "marker-avatar";
      container.appendChild(host);
    }

    const fallback = createFlagContent(host);

    const source = flagSource(flag);
    if (!source) {
      fallback.hidden = false;
      return container;
    }

    const image = document.createElement("img");
    image.className = "flag-image";
    image.alt = "";
    image.src = source;
    image.addEventListener("error", function () {
      image.hidden = true;
      fallback.hidden = false;
    }, { once: true });
    host.appendChild(image);
    return container;
  }

  function createPopup(squad) {
    const card = document.createElement("article");
    card.className = "squad-popup-card";

    const flagRow = document.createElement("div");
    flagRow.className = "popup-flag-row";
    flagRow.appendChild(createFlag(squad.flag, "popup-flag"));
    const flagLabel = document.createElement("span");
    flagLabel.textContent = "Flag";
    flagRow.appendChild(flagLabel);
    card.appendChild(flagRow);

    const heading = document.createElement("h2");
    heading.textContent = squad.name;
    card.appendChild(heading);

    const location = document.createElement("p");
    location.className = "popup-location";
    location.textContent = squad.location;
    card.appendChild(location);

    if (squad.desc) {
      const description = document.createElement("p");
      description.className = "popup-description";
      description.textContent = squad.desc;
      card.appendChild(description);
    }

    const telegramUrl = safeTelegramUrl(squad.tg);
    if (telegramUrl) {
      const telegramButton = document.createElement("a");
      telegramButton.className = "telegram-button";
      telegramButton.href = telegramUrl;
      telegramButton.target = "_blank";
      telegramButton.rel = "noopener noreferrer";
      telegramButton.textContent = "OPEN TELEGRAM";
      card.appendChild(telegramButton);
    }
    return card;
  }

  function safeTelegramUrl(value) {
    if (typeof value !== "string" || !value.trim()) return "";
    try {
      const url = new URL(value.trim(), window.location.origin);
      if (url.protocol !== "https:" && url.protocol !== "http:") return "";
      return url.href;
    } catch (error) {
      console.warn("Ignoring invalid Telegram URL:", value);
      return "";
    }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[ch];
    });
  }

  function makeMarker(squad) {
    // Plain, unrotated circular marker: an <img> when a flag/avatar exists,
    // otherwise the default "42" text. No inline transform/rotate/scale.
    const source = flagSource(squad.flag);
    const inner = source
      ? '<img src="' + escapeHtml(source) + '" alt="" onerror="this.style.display=\'none\';this.parentNode.querySelector(\'.flag-fallback\').style.display=\'grid\'">'
      : "";
    const iconContent =
      '<div class="squad-marker-circle">' +
      inner +
      '<span class="flag-fallback"' + (source ? ' style="display:none"' : "") + '>42</span>' +
      "</div>";
    const marker = L.marker([Number(squad.lat), Number(squad.lng)], {
      icon: L.divIcon({
        className: "squad-marker-wrap",
        html: iconContent,
        iconSize: [38, 38],
        iconAnchor: [19, 19]
      })
    });
    marker.bindPopup(createPopup(squad), { maxWidth: 320 });
    return marker;
  }

  function renderSquads() {
    const query = searchInput.value.trim().toLocaleLowerCase();
    const visibleSquads = squads.filter(function (squad) {
      return !query || (squad.name + " " + squad.location).toLocaleLowerCase().includes(query);
    });

    markerLayers.clearLayers();
    visibleSquads.forEach(function (squad) {
      markerLayers.addLayer(makeMarker(squad));
    });
    counter.textContent = visibleSquads.length + " ACTIVE " +
      (visibleSquads.length === 1 ? "SQUAD" : "SQUADS");
    clearSearch.hidden = !searchInput.value;
  }

  function validSquad(squad) {
    return squad && typeof squad.name === "string" && squad.name.trim() &&
      typeof squad.location === "string" && squad.location.trim() &&
      Number.isFinite(Number(squad.lat)) && Number.isFinite(Number(squad.lng)) &&
      Number(squad.lat) >= -90 && Number(squad.lat) <= 90 &&
      Number(squad.lng) >= -180 && Number(squad.lng) <= 180;
  }

  document.getElementById("close-panel").addEventListener("click", closePanel);
  document.getElementById("search-form").addEventListener("submit", function (event) {
    event.preventDefault();
  });
  searchInput.addEventListener("input", renderSquads);
  clearSearch.addEventListener("click", function () {
    searchInput.value = "";
    renderSquads();
    searchInput.focus();
  });

  function loadRegionLayer(url, label, adjustAntimeridian) {
    return fetch(url)
      .then(function (response) {
        if (!response.ok) throw new Error("Could not load " + label + " boundaries (" + response.status + ").");
        return response.json();
      })
      .then(function (data) {
        if (adjustAntimeridian) shiftNegativeLongitudes(data);
        return L.geoJSON(data, {
          style: defaultStyle,
          onEachFeature: onEachRegion,
          smoothFactor: 2.0,
          renderer: regionRenderer
        }).addTo(map);
      });
  }

  Promise.all([
    loadRegionLayer("/static/russia.geojson", "Russia", true),
    loadRegionLayer("/static/belarus.geojson", "Belarus")
  ])
    .then(function (layers) {
      const bounds = L.featureGroup(layers).getBounds();
      if (!bounds.isValid()) throw new Error("Russia and Belarus boundaries have no valid bounds.");
      map.fitBounds(bounds, { padding: [24, 24] });
      map.setMaxBounds(bounds.pad(0.04));
    })
    .catch(function (error) {
      console.error("Failed to load Russia and Belarus boundaries:", error);
    });

  fetch("/squads.json")
    .then(function (response) {
      if (!response.ok) throw new Error("Could not load squad data (" + response.status + ").");
      return response.json();
    })
    .then(function (data) {
      if (!Array.isArray(data)) throw new Error("Squad data must be a JSON array.");
      squads = data.filter(validSquad);
      renderSquads();
    })
    .catch(function (error) {
      counter.textContent = "SQUAD DATA UNAVAILABLE";
      console.error("Failed to load squads:", error);
    });
})();
