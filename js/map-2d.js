'use strict';

  var bbox = null;
  var parcelCivilCache = null;
  var parcelAccessCache = null;
  var ACCESS_FLOOD_THRESHOLD_M = 0.15;

  function toast(msg) {
    var el = $('toast');
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.style.display = 'none'; }, 4200);
  }
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function boxKm(b) {
    var mid = (b.north + b.south) / 2 * Math.PI / 180;
    var h = (b.north - b.south) * 111.32;
    var w = (b.east - b.west) * 111.32 * Math.cos(mid);
    return { w: Math.abs(w), h: Math.abs(h), area: Math.abs(w * h) };
  }
  function defaultBox(lat, lon, km) {
    km = km || 5;
    var dlat = (km / 2) / 111.32;
    var dlon = (km / 2) / (111.32 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
    return { south: lat - dlat, north: lat + dlat, west: lon - dlon, east: lon + dlon };
  }
  function lonLatToTile(lon, lat, z) {
    var n = Math.pow(2, z);
    var x = (lon + 180) / 360 * n;
    var latRad = lat * Math.PI / 180;
    var y = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n;
    return { x: x, y: y, n: n };
  }
  function loadImage(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      var t = setTimeout(function () { reject(new Error('tile timeout')); }, timeoutMs || 12000);
      img.onload = function () { clearTimeout(t); resolve(img); };
      img.onerror = function () { clearTimeout(t); reject(new Error('tile fail')); };
      img.src = url;
    });
  }
  function fetchTimeout(url, opt, ms) {
    opt = opt || {};
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (ctrl) opt.signal = ctrl.signal;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 18000);
    return fetch(url, opt).then(function (r) {
      clearTimeout(timer);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r;
    }).catch(function (e) { clearTimeout(timer); throw e; });
  }

  /* ---------- Map stage ---------- */
  var map, rectLayer, rectLabel, rectHandles = [], watershedLayer = null, pourPointMarker = null;
  var drawing = false, drawStart = null;
  var baseLayers = {}, activeBaseLayer = null, attributionButton = null;
  var districtMaskLayer = null, districtOutlineLayer = null, districtPlaceLayer = null, districtInitialFit = false;
  var districtMaxBounds = L.latLngBounds([7.95, 76.95], [8.68, 77.72]);
  var worldMaskRing = [[-85, -180], [-85, 180], [85, 180], [85, -180]];
  var DISTRICT_PLACES = [
    { en: 'Nagercoil', ta: 'நாகர்கோவில்', lat: 8.1833, lng: 77.4119, minZoom: 9 },
    { en: 'Kanniyakumari', ta: 'கன்னியாகுமரி', lat: 8.0883, lng: 77.5385, minZoom: 9 },
    { en: 'Killiyur', ta: 'கிள்ளியூர்', lat: 8.2345, lng: 77.2435, minZoom: 9 },
    { en: 'Marthandam', ta: 'மார்த்தாண்டம்', lat: 8.3065, lng: 77.2248, minZoom: 11 },
    { en: 'Kuzhithurai', ta: 'குழித்துறை', lat: 8.3186, lng: 77.1965, minZoom: 11 },
    { en: 'Thuckalay', ta: 'தக்கலை', lat: 8.2464, lng: 77.3193, minZoom: 11 },
    { en: 'Colachel', ta: 'குளச்சல்', lat: 8.1783, lng: 77.2561, minZoom: 11 },
    { en: 'Padmanabhapuram', ta: 'பத்மநாபபுரம்', lat: 8.2435, lng: 77.3267, minZoom: 11 },
    { en: 'Boothapandi', ta: 'பூதப்பாண்டி', lat: 8.2638, lng: 77.4342, minZoom: 11 },
    { en: 'Pechiparai', ta: 'பேச்சிப்பாறை', lat: 8.4485, lng: 77.3062, minZoom: 12 },
    { en: 'Thiruvattar', ta: 'திருவட்டாறு', lat: 8.3324, lng: 77.2654, minZoom: 12 },
    { en: 'Agastheeswaram', ta: 'அகஸ்தீஸ்வரம்', lat: 8.1118, lng: 77.5082, minZoom: 12 },
    { en: 'Rajakkamangalam', ta: 'இராஜாக்கமங்கலம்', lat: 8.1321, lng: 77.3752, minZoom: 12 },
    { en: 'Munchirai', ta: 'முன்சிறை', lat: 8.2889, lng: 77.1754, minZoom: 12 },
    { en: 'Kurunthencode', ta: 'குருந்தன்கோடு', lat: 8.2084, lng: 77.3025, minZoom: 12 }
  ];
  var fallbackKanniyakumariRing = [
    [8.58, 77.29], [8.56, 77.41], [8.53, 77.50], [8.47, 77.56],
    [8.38, 77.59], [8.29, 77.57], [8.20, 77.58], [8.11, 77.56],
    [8.07, 77.49], [8.08, 77.39], [8.10, 77.29], [8.13, 77.19],
    [8.14, 77.08], [8.24, 77.09], [8.33, 77.11], [8.42, 77.14],
    [8.51, 77.20], [8.57, 77.24]
  ];

  function getKanniyakumariRings(geojson) {
    if (!geojson || !Array.isArray(geojson.features)) return [];
    var features = geojson.features;
    for (var i = 0; i < features.length; i++) {
      var feature = features[i];
      var properties = feature.properties || {};
      var geometry = feature.geometry;
      var name = (properties.name || '') + ' ' + (properties.display_name || '');
      if (!/kanniyakumari/i.test(name) || properties.type !== 'administrative' ||
          !geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) continue;
      var polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
      var rings = polygons.map(function (polygon) { return polygon[0]; }).filter(function (ring) {
        return Array.isArray(ring) && ring.length >= 4;
      });
      if (!rings.length) continue;
      var points = [];
      rings.forEach(function (ring) {
        ring.forEach(function (point) {
          if (Array.isArray(point) && isFinite(point[0]) && isFinite(point[1])) points.push(point);
        });
      });
      if (!points.length) continue;
      var lons = points.map(function (point) { return point[0]; });
      var lats = points.map(function (point) { return point[1]; });
      var minLon = Math.min.apply(null, lons), maxLon = Math.max.apply(null, lons);
      var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
      if (maxLat - minLat < 0.25 || maxLon - minLon < 0.25 ||
          minLat < 7.8 || maxLat > 8.8 || minLon < 76.8 || maxLon > 77.9) continue;
      return rings.map(function (ring) {
        return ring.map(function (point) { return [point[1], point[0]]; });
      });
    }
    return [];
  }

  function renderKanniyakumariBoundary(rings) {
    if (!map || !rings.length) return;
    if (districtMaskLayer) map.removeLayer(districtMaskLayer);
    if (districtOutlineLayer) map.removeLayer(districtOutlineLayer);
    districtMaskLayer = L.polygon([worldMaskRing].concat(rings), {
      pane: 'districtMaskPane',
      className: 'district-exterior-mask',
      stroke: false,
      fillColor: '#08131E',
      fillOpacity: 0.62,
      fillRule: 'evenodd',
      interactive: false
    }).addTo(map);
    districtOutlineLayer = L.polygon(rings, {
      pane: 'districtOutlinePane',
      className: 'kanniyakumari-district-outline',
      color: '#38BDF8',
      weight: 2,
      opacity: 1,
      fill: false,
      interactive: false
    }).addTo(map);
    if (!districtInitialFit) {
      map.fitBounds(districtOutlineLayer.getBounds(), { padding: [28, 28], maxZoom: 10 });
      districtInitialFit = true;
    }
  }

  function loadKanniyakumariBoundary() {
    renderKanniyakumariBoundary([fallbackKanniyakumariRing]);
    var url = 'https://nominatim.openstreetmap.org/search?format=geojson&q=Kanniyakumari%20district%2C%20Tamil%20Nadu%2C%20India&polygon_geojson=1&limit=5';
    fetchTimeout(url, { headers: { Accept: 'application/geo+json' } }, 10000)
      .then(function (response) { return response.json(); })
      .then(function (geojson) {
        var rings = getKanniyakumariRings(geojson);
        if (!rings.length) throw new Error('Nominatim returned no valid Kanniyakumari district polygon');
        renderKanniyakumariBoundary(rings);
      })
      .catch(function (error) {
        console.warn('Kanniyakumari boundary request failed; using the embedded offline outline.', error);
        renderKanniyakumariBoundary([fallbackKanniyakumariRing]);
      });
  }

  function renderDistrictPlaceLabels() {
    if (!map || !districtPlaceLayer) return;
    districtPlaceLayer.clearLayers();
    var zoom = map.getZoom();
    DISTRICT_PLACES.forEach(function (place) {
      if (zoom < place.minZoom) return;
      var name = uiLanguage === 'ta' ? place.ta : place.en;
      L.marker([place.lat, place.lng], {
        pane: 'placeLabelsPane',
        interactive: false,
        keyboard: false,
        icon: L.divIcon({
          className: 'district-place-label-icon',
          html: '<span class="district-place-label"><span>' + name + '</span></span>',
          iconSize: [160, 20],
          iconAnchor: [80, 10]
        })
      }).addTo(districtPlaceLayer);
    });
  }

  function initMap() {
    setActiveStage('map');
    var initialPreset = watershedPresets[DEFAULT_WATERSHED_KEY];
    $('watershedSelect').value = DEFAULT_WATERSHED_KEY;
    map = L.map('map', {
      zoomControl: false,
      attributionControl: false,
      maxBounds: districtMaxBounds,
      maxBoundsViscosity: 0.5
    }).setView([initialPreset.lat, initialPreset.lon], 13);
    L.control.zoom({ position: 'topleft' }).addTo(map);
    var attribution = L.control({ position: 'bottomleft' });
    attribution.onAdd = function () {
      var container = L.DomUtil.create('div', 'leaflet-control attribution-compact');
      attributionButton = L.DomUtil.create('button', 'attribution-toggle', container);
      attributionButton.type = 'button';
      attributionButton.textContent = '© Esri…';
      attributionButton.setAttribute('aria-expanded', 'false');
      attributionButton.setAttribute('aria-label', 'Show map attribution');
      attributionButton.title = 'Show map attribution';
      attributionButton.addEventListener('click', function () {
        var expanded = attributionButton.getAttribute('aria-expanded') !== 'true';
        attributionButton.setAttribute('aria-expanded', String(expanded));
        attributionButton.textContent = expanded ? attributionText() : collapsedAttributionText();
        attributionButton.setAttribute('aria-label', expanded ? 'Hide map attribution' : 'Show map attribution');
        attributionButton.title = expanded ? 'Hide map attribution' : 'Show map attribution';
      });
      L.DomEvent.disableClickPropagation(container);
      return container;
    };
    attribution.addTo(map);
    var esri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
      maxZoom: 19
    });
    var osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    });
    var terrain = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      attribution: 'Map data: &copy; OpenStreetMap contributors, SRTM | Map style: &copy; OpenTopoMap',
      maxZoom: 17
    });
    baseLayers = { satellite: esri, terrain: terrain, light: osm };
    activeBaseLayer = esri;
    activeBaseLayer.addTo(map);
    map.createPane('refLabels');
    map.getPane('refLabels').style.zIndex = 450;
    map.getPane('refLabels').style.pointerEvents = 'none';
    map.createPane('districtMaskPane');
    map.getPane('districtMaskPane').style.zIndex = 430;
    map.getPane('districtMaskPane').style.pointerEvents = 'none';
    map.createPane('districtOutlinePane');
    map.getPane('districtOutlinePane').style.zIndex = 460;
    map.getPane('districtOutlinePane').style.pointerEvents = 'none';
    map.createPane('placeLabelsPane');
    map.getPane('placeLabelsPane').style.zIndex = 470;
    map.getPane('placeLabelsPane').style.pointerEvents = 'none';
    districtPlaceLayer = L.layerGroup().addTo(map);
    map.on('zoomend', renderDistrictPlaceLabels);
    renderDistrictPlaceLabels();
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', {
      pane: 'refLabels', maxZoom: 19, opacity: 0.9,
      attribution: 'Esri reference'
    }).addTo(map);
    var swapped = false;
    esri.on('tileerror', function () {
      if (swapped) return;
      swapped = true;
      map.removeLayer(esri);
      activeBaseLayer = osm;
      osm.addTo(map);
      $('baseLayerSelect').value = 'light';
      if (attributionButton) attributionButton.textContent = attributionButton.getAttribute('aria-expanded') === 'true'
        ? attributionText() : collapsedAttributionText();
    });
    $('baseLayerSelect').addEventListener('change', function () {
      var selectedLayer = baseLayers[this.value];
      if (!selectedLayer || selectedLayer === activeBaseLayer) return;
      if (map.hasLayer(activeBaseLayer)) map.removeLayer(activeBaseLayer);
      activeBaseLayer = selectedLayer;
      selectedLayer.addTo(map);
      if (attributionButton && attributionButton.getAttribute('aria-expanded') === 'true') {
        attributionButton.textContent = attributionText();
      } else if (attributionButton) {
        attributionButton.textContent = collapsedAttributionText();
      }
    });
    loadKanniyakumariBoundary();
    setBBox(defaultBox(initialPreset.lat, initialPreset.lon, 5), initialPreset.name, {
      skipFit: true, skipReverseGeocode: true, pourPoint: { lat: initialPreset.lat, lon: initialPreset.lon }
    });
    map.on('click', function (event) {
      if (drawing) return;
      var point = { lat: event.latlng.lat, lon: event.latlng.lng };
      setBBox(defaultBox(point.lat, point.lon, 5), placeName, { pourPoint: point });
    });

    $('watershedSelect').addEventListener('change', function () {
      var preset = watershedPresets[$('watershedSelect').value];
      if (!preset) {
        var customOption = $('watershedSelect').selectedOptions[0];
        if (customOption) $('search').value = customOption.textContent;
        return;
      }
      setBBox(defaultBox(preset.lat, preset.lon, 5), preset.name, {
        skipFit: true, skipReverseGeocode: true, pourPoint: { lat: preset.lat, lon: preset.lon }
      });
      map.flyTo([preset.lat, preset.lon], 13, { duration: 0.8 });
    });
    $('siteList').addEventListener('click', function (event) {
      var button = event.target.closest('[data-site-index]');
      if (!button) return;
      var index = parseInt(button.getAttribute('data-site-index'), 10);
      if (Scene.ready) {
        go3d();
        selectRecommendedSite(index);
      } else {
        Scene.pendingSiteIndex = index;
        $('simBtn').click();
      }
    });

    $('drawBtn').addEventListener('click', function () {
      drawing = !drawing;
      $('drawBtn').classList.toggle('on', drawing);
      $('drawBtn').setAttribute('aria-pressed', String(drawing));
      $('drawHint').classList.toggle('hidden', !drawing);
      map.dragging[drawing ? 'disable' : 'enable']();
      map.getContainer().style.cursor = drawing ? 'crosshair' : '';
    });
    map.on('mousedown', function (e) {
      if (!drawing) return;
      drawStart = e.latlng;
      removeCatchmentOverlay();
      rectLayer = L.rectangle(L.latLngBounds(drawStart, drawStart), catchmentStyle()).addTo(map);
      updateCatchmentDecorations(rectLayer.getBounds());
      L.DomEvent.stop(e.originalEvent);
    });
    map.on('mousemove', function (e) {
      if (!drawing || !drawStart || !rectLayer) return;
      var bounds = L.latLngBounds(drawStart, e.latlng);
      rectLayer.setBounds(bounds);
      updateCatchmentDecorations(bounds);
    });
    map.on('mouseup', function (e) {
      if (!drawing || !drawStart) return;
      var bounds = L.latLngBounds(drawStart, e.latlng);
      if (bounds.getNorth() === bounds.getSouth() || bounds.getEast() === bounds.getWest()) {
        setBBox(defaultBox(e.latlng.lat, e.latlng.lng, 5), placeName);
      } else {
        setBBox({
          south: bounds.getSouth(), north: bounds.getNorth(),
          west: bounds.getWest(), east: bounds.getEast()
        }, placeName);
      }
      drawing = false;
      drawStart = null;
      $('drawBtn').classList.remove('on');
      $('drawBtn').setAttribute('aria-pressed', 'false');
      $('drawHint').classList.add('hidden');
      map.dragging.enable();
      map.getContainer().style.cursor = '';
    });

    var searchTimer = null;
    $('search').addEventListener('input', function () {
      clearTimeout(searchTimer);
      var q = $('search').value.trim();
      var matchedPreset = syncWatershedOption(q);
      if (matchedPreset) {
        $('watershedSelect').dispatchEvent(new Event('change'));
        $('searchHits').classList.add('hidden');
        return;
      }
      if (q.length < 3) { $('searchHits').classList.add('hidden'); return; }
      searchTimer = setTimeout(function () { searchPlaces(q); }, 280);
    });
    $('search').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('searchHits').classList.add('hidden');
        searchPlaces($('search').value.trim(), true);
      }
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.searchWrap')) $('searchHits').classList.add('hidden');
    });
    positionMapControls();
    window.addEventListener('resize', positionMapControls);
    if (window.ResizeObserver) {
      new ResizeObserver(positionMapControls).observe(document.querySelector('.app-shell'));
    }
  }
  function positionMapControls() {
    var header = document.querySelector('.app-shell');
    if (!map || !header) return;
    var mobile = window.matchMedia('(max-width: 767px)').matches;
    var actions = $('mapActions');
    var search = document.querySelector('.searchWrap');
    var top = Math.ceil(header.getBoundingClientRect().bottom + 10);
    actions.style.top = top + 'px';
    search.style.top = (mobile ? top + actions.offsetHeight + 8 : top) + 'px';
    $('drawHint').style.top = (parseFloat(search.style.top) + search.offsetHeight + 8) + 'px';
    var zoom = map.getContainer().querySelector('.leaflet-top.leaflet-left');
    if (zoom) {
      zoom.style.top = (mobile
        ? parseFloat(search.style.top) + search.offsetHeight + 8
        : top + actions.offsetHeight + 12) + 'px';
    }
  }
  function attributionText() {
    var selected = $('baseLayerSelect').value;
    return selected === 'terrain'
      ? 'Map data © OpenStreetMap · SRTM · OpenTopoMap'
      : selected === 'light' ? '© OpenStreetMap contributors' : 'Tiles © Esri and contributors';
  }
  function collapsedAttributionText() {
    var selected = $('baseLayerSelect').value;
    return selected === 'terrain' ? '© OpenTopoMap…' : selected === 'light' ? '© OSM…' : '© Esri…';
  }
  function formatReverse(js) {
    var a = js.address || {};
    var loc = a.suburb || a.neighbourhood || a.quarter || a.village || a.city_district || a.hamlet;
    var city = a.city || a.town || a.county;
    var named = js.name || '';
    var isAirport = /airport|aerodrome/i.test(named + ' ' + (js.type || '') + ' ' + (js.class || ''));
    if (isAirport && loc) return loc + ' / ' + named;
    if (named && loc && named !== loc) return loc + ' / ' + named;
    if (named && city && named !== city) return named + ' / ' + city;
    if (loc && city && loc !== city) return loc + ' / ' + city;
    if (named) return named;
    if (loc) return loc;
    if (js.display_name) return js.display_name.split(',').slice(0, 2).join(',').trim();
    return placeName;
  }
  function reverseGeocode(b) {
    var lat = (b.north + b.south) / 2, lon = (b.east + b.west) / 2;
    var url = 'https://nominatim.openstreetmap.org/reverse?format=json&lat=' + lat + '&lon=' + lon + '&zoom=16&addressdetails=1';
    return fetchTimeout(url, {}, 10000)
      .then(function (r) { return r.json(); })
      .then(function (js) {
        if (!sameBBox(bbox, b)) return placeName;
        var name = formatReverse(js);
        if (name) {
          placeName = name;
          $('mPlace').textContent = name;
          $('search').value = localizedWatershedName(name);
          syncWatershedOption(name);
          if ($('placeTitle')) $('placeTitle').textContent = name;
          updateCostReport();
        }
        return name;
      })
      .catch(function () { return placeName; });
  }
  function setActiveStage(stage) {
    document.body.classList.toggle('map-stage', stage === 'map');
    document.body.classList.toggle('immersive-stage', stage !== 'map');
    Array.prototype.forEach.call(document.querySelectorAll('.stage-tab'), function (button) {
      if (button.getAttribute('data-stage') === stage) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }
  function updateQuickMetrics() {
    if (!bbox) return;
    var lat = (bbox.north + bbox.south) / 2;
    var lon = (bbox.east + bbox.west) / 2;
    var extent = boxKm(bbox);
    var resolution = Math.sqrt(extent.w * 1000 / (NDEM - 1) * extent.h * 1000 / (NDEM - 1));
    $('quickCoords').textContent = lat.toFixed(5) + '°, ' + lon.toFixed(5) + '°';
    $('quickArea').textContent = watershedAreaKm2 === null ? 'Delineating…'
      : watershedAreaKm2.toFixed(3) + ' km²';
    $('quickResolution').textContent = resolution.toFixed(1) + ' m/px';
    updateCostReport();
  }

  function updateWatershedOverlay(analysis, area) {
    var cellCount = 0;
    for (var i = 0; i < analysis.watershedMask.length; i++) {
      cellCount += analysis.watershedMask[i];
    }
    watershedMask = analysis.watershedMask;
    watershedAreaKm2 = cellCount * analysis.cellAreaM2 / 1e6;
    if (parcelAccessCache && parcelAccessCache.dem && parcelAccessCache.bbox) {
      parcelAccessCache.dem.watershedMask = projectWatershedMask(
        watershedMask, area, parcelAccessCache.bbox, NDEM
      );
    }
    var extent = boxKm(area);
    watershedCellResolutionM = Math.sqrt(extent.w * 1000 / (NDEM - 1)
      * extent.h * 1000 / (NDEM - 1));
    var geometry = watershedPolygonFromMask(watershedMask, NDEM, area);
    watershedPolygonLatLngs = geometry ? geometry.coordinates[0].map(function (coordinate) {
      return [coordinate[1], coordinate[0]];
    }) : null;
    if (watershedLayer) map.removeLayer(watershedLayer);
    if (pourPointMarker) map.removeLayer(pourPointMarker);
    if (geometry) {
      watershedLayer = L.geoJSON(geometry, {
        interactive: false,
        style: { color: '#A855F7', weight: 2.5, opacity: 0.96, fillColor: '#A855F7', fillOpacity: 0.08 }
      }).addTo(map);
    }
    var x = analysis.pourCellIndex % NDEM, y = (analysis.pourCellIndex / NDEM) | 0;
    var pourPoint = lonLatAt(area, x / (NDEM - 1), y / (NDEM - 1));
    pourPointMarker = L.circleMarker([pourPoint.lat, pourPoint.lon], {
      radius: 4, color: '#ffffff', weight: 1.5, fillColor: '#38BDF8', fillOpacity: 1,
      interactive: false
    }).addTo(map);
    $('quickArea').textContent = watershedAreaKm2.toFixed(3) + ' km²';
    $('quickResolution').textContent = watershedCellResolutionM.toFixed(1) + ' m/px';
    updateCostReport();
  }
  function findWatershedKey(value) {
    var normalized = String(value || '').trim().toLocaleLowerCase();
    if (!normalized) return null;
    return Object.keys(watershedPresets).find(function (key) {
      var preset = watershedPresets[key];
      return [preset.name, preset.nameTa].concat(preset.aliases || [])
        .some(function (alias) { return String(alias).trim().toLocaleLowerCase() === normalized; });
    }) || null;
  }
  function localizedWatershedName(value) {
    var key = findWatershedKey(value);
    return key ? (uiLanguage === 'ta' ? watershedPresets[key].nameTa : watershedPresets[key].name) : value;
  }
  function syncWatershedOption(value) {
    var select = $('watershedSelect'), key = findWatershedKey(value);
    var custom = $('customCatchmentOption');
    if (key) {
      if (custom) custom.remove();
      select.value = key;
      return key;
    }
    if (!value) {
      if (!custom) {
        custom = document.createElement('option');
        custom.id = 'customCatchmentOption';
        custom.value = '__custom__';
        select.insertBefore(custom, select.firstChild);
      }
      custom.textContent = uiLanguage === 'ta' ? 'இடத்தைத் தேடவும்' : 'Search a locality';
      select.value = custom.value;
      return null;
    }
    if (!custom) {
      custom = document.createElement('option');
      custom.id = 'customCatchmentOption';
      custom.value = '__custom__';
      select.insertBefore(custom, select.firstChild);
    }
    custom.textContent = value;
    select.value = custom.value;
    return null;
  }
  function catchmentStyle() {
    return { color: '#38BDF8', weight: 2, fillColor: '#38BDF8', fillOpacity: 0.15 };
  }
  function updateCatchmentDecorations(bounds) {
    var center = bounds.getCenter();
    var size = boxKm({
      south: bounds.getSouth(), north: bounds.getNorth(),
      west: bounds.getWest(), east: bounds.getEast()
    }).area;
    var badge = L.divIcon({
      className: 'catchment-area-icon',
      html: '<span>' + size.toFixed(2) + ' km²</span>',
      iconSize: [92, 26],
      iconAnchor: [46, 13]
    });
    if (!rectLabel) rectLabel = L.marker(center, { icon: badge, interactive: false, keyboard: false }).addTo(map);
    else rectLabel.setLatLng(center).setIcon(badge);
    var corners = [
      [bounds.getSouth(), bounds.getWest()], [bounds.getNorth(), bounds.getWest()],
      [bounds.getNorth(), bounds.getEast()], [bounds.getSouth(), bounds.getEast()]
    ];
    if (!rectHandles.length) {
      rectHandles = corners.map(function (corner, index) {
        var handle = L.marker(corner, {
          draggable: true,
          icon: L.divIcon({ className: 'catchment-handle', iconSize: [16, 16], iconAnchor: [8, 8] }),
          keyboard: false,
          zIndexOffset: 1000
        }).addTo(map);
        handle.on('drag', function (event) {
          var current = rectLayer.getBounds();
          var point = event.target.getLatLng();
          var oppositePoint;
          if (index === 0) oppositePoint = current.getNorthEast();
          else if (index === 1) oppositePoint = current.getSouthEast();
          else if (index === 2) oppositePoint = current.getSouthWest();
          else oppositePoint = current.getNorthWest();
          rectLayer.setBounds(L.latLngBounds(point, oppositePoint));
          updateCatchmentDecorations(rectLayer.getBounds());
        });
        handle.on('dragend', function () {
          var b = rectLayer.getBounds();
          setBBox({
            south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast()
          }, placeName, { skipFit: true, skipReverseGeocode: true });
        });
        return handle;
      });
    }
    rectHandles.forEach(function (handle, index) { handle.setLatLng(corners[index]); });
  }
  function removeCatchmentOverlay() {
    if (rectLayer) map.removeLayer(rectLayer);
    if (rectLabel) map.removeLayer(rectLabel);
    rectHandles.forEach(function (handle) { map.removeLayer(handle); });
    rectLayer = null;
    rectLabel = null;
    rectHandles = [];
  }
  function formatINR(value) {
    if (value >= 10000000) return '₹' + (value / 10000000).toFixed(2) + ' cr';
    if (value >= 100000) return '₹' + (value / 100000).toFixed(2) + ' lakh';
    return '₹' + Math.round(value).toLocaleString('en-IN');
  }
  function formatCostLakh(value) {
    if (value >= 10000000) return '₹' + (value / 10000000).toFixed(2) + ' cr';
    return '₹' + (value / 100000).toFixed(2) + 'L';
  }
  function civilFoundationAdvice(elevation, slope, waterDistance, waterKnown) {
    if (elevation === null || !isFinite(elevation)) {
      return { text: 'Terrain data is unavailable. Obtain a geotechnical investigation before selecting a foundation system.', firm: false };
    }
    if (elevation < 3 || (waterKnown && waterDistance !== null && waterDistance <= 100)) {
      return {
        text: 'Soft Alluvial / Marsh Clay Subsoil risk. Soil boring test mandatory. Have a licensed structural engineer assess an isolated / raft foundation with waterproof bitumen tanking.',
        firm: false
      };
    }
    if (!waterKnown) {
      return {
        text: 'Elevation is above 3 m MSL, but nearby marsh / lake proximity is unverified. Confirm water buffers and obtain a geotechnical investigation before foundation selection.',
        firm: false
      };
    }
    if (elevation > 6 && slope !== null && slope > 0.5 && slope <= 5) {
      return {
        text: 'Firm, well-drained strata screening indicator. Standard strip / column footing may be suitable subject to soil boring and a licensed structural engineer’s design.',
        firm: true
      };
    }
    return {
      text: 'Foundation conditions are not conclusive from terrain screening alone. Commission soil borings and confirm groundwater, bearing capacity, and drainage with a geotechnical engineer.',
      firm: false
    };
  }
  function renderCivilAdvice(prefix, values) {
    if (!values || !isFinite(values.depth) || !isFinite(values.elevation)) return;
    var depth = Math.max(0, values.depth);
    var plinth = Math.max(0.9, depth + 0.6);
    var footprintArea = Math.max(0, values.footprintArea);
    var fillM3 = plinth * footprintArea;
    var units = footprintArea / 92.903;
    var costScale = plinth / 0.9;
    var costLow = units * 150000 * costScale;
    var costHigh = units * 350000 * costScale;
    var foundation = civilFoundationAdvice(values.elevation, values.slope, values.waterDistance, values.waterKnown);
    $(prefix + 'Depth').textContent = depth.toFixed(2) + ' m';
    $(prefix + 'Plinth').textContent = plinth.toFixed(2) + ' m above grade';
    $(prefix + 'Fill').textContent = fillM3.toLocaleString('en-IN', { maximumFractionDigits: 1 }) + ' m³';
    $(prefix + 'Terrain').textContent = values.elevation.toFixed(1) + ' m MSL / '
      + (values.slope === null ? 'slope unavailable' : values.slope.toFixed(1) + '°');
    $(prefix + 'Cost').textContent = 'Additional cost estimate: ' + formatCostLakh(costLow)
      + ' – ' + formatCostLakh(costHigh) + ' (' + units.toFixed(1) + ' × 1,000 sq.ft units)';
    var guidance = $(prefix + 'Foundation');
    guidance.textContent = foundation.text;
    guidance.classList.toggle('firm', foundation.firm);
  }
  function updateParcelCivilAdvice() {
    if (!parcelCivilCache) {
      $('civilMapDepth').textContent = 'Terrain assessment pending';
      $('civilMapPlinth').textContent = '—';
      $('civilMapFill').textContent = '—';
      $('civilMapTerrain').textContent = '—';
      $('civilMapCost').textContent = 'Additional cost estimate: —';
      $('civilMapFoundation').textContent = 'Foundation guidance will appear when terrain and water data are assessed.';
      updateParcelAccessAudit();
      return;
    }
    var cache = parcelCivilCache;
    var areaM2 = boxKm(cache.bbox).area * 1000000;
    var footprintArea = areaM2 * 0.15;
    var pool = computePool(cache.dem, rainfallCm / 100, areaM2 / 1000000);
    var depths = Array.prototype.slice.call(pool.depth);
    depths.sort(function (a, b) { return a - b; });
    var localDepth = depths.length ? depths[Math.floor((depths.length - 1) * 0.9)] : 0;
    renderCivilAdvice('civilMap', {
      depth: localDepth,
      elevation: cache.meanElevation,
      slope: cache.meanSlope,
      waterDistance: cache.waterDistance,
      waterKnown: cache.waterDistance !== null,
      footprintArea: footprintArea
    });
    $('civilMapDepth').textContent = localDepth.toFixed(2) + ' m (90th percentile)';
    updateParcelAccessAudit();
  }
  function setAccessAuditUI(prefix, audit) {
    var status = $(prefix + 'AccessStatus');
    status.classList.remove('clear', 'stranded', 'risk');
    if (!audit || audit.roadSamples < 1) {
      $(prefix + 'RoadDepth').textContent = '—';
      $(prefix + 'PlotDepth').textContent = '—';
      $(prefix + 'RoadElevation').textContent = '—';
      $(prefix + 'RoadCount').textContent = '—';
      status.textContent = 'Feeder-road elevation data unavailable. Confirm access routes locally before relying on this assessment.';
      return;
    }
    $(prefix + 'RoadDepth').textContent = audit.meanRoadDepth.toFixed(2) + ' m';
    $(prefix + 'PlotDepth').textContent = audit.meanPlotDepth.toFixed(2) + ' m';
    $(prefix + 'RoadElevation').textContent = audit.meanRoadElevation.toFixed(1) + ' m MSL';
    $(prefix + 'RoadCount').textContent = audit.roadCount + ' primary / secondary';
    if (audit.meanRoadDepth > ACCESS_FLOOD_THRESHOLD_M && audit.meanPlotDepth <= 0.01) {
      status.textContent = 'Plot Dry, But Access Stranded: Feeder roads submerge under selected rainfall. Vehicle egress compromised.';
      status.classList.add('stranded');
    } else if (audit.meanRoadDepth > ACCESS_FLOOD_THRESHOLD_M) {
      status.textContent = 'Feeder-road inundation risk: average modeled water exceeds 15 cm; parcel also shows water accumulation.';
      status.classList.add('risk');
    } else {
      status.textContent = 'All-Weather Access: Key approach corridors remain above flood threshold.';
      status.classList.add('clear');
    }
  }
  function sampleGridAtLatLon(grid, area, lat, lon) {
    if (lat < area.south || lat > area.north || lon < area.west || lon > area.east) return null;
    var u = (lon - area.west) / (area.east - area.west);
    var v = (area.north - lat) / (area.north - area.south);
    return sampleDEM(grid, u, v);
  }
  function calculateAccessAudit(access, targetBox, rainfallPool) {
    if (!access || !access.dem || !access.bbox || !access.roads || !access.roads.length) return null;
    var networkPool = rainfallPool || computePool(
      access.dem, rainfallCm / 100, boxKm(access.bbox).area
    );
    var plotDepthTotal = 0, plotSamples = 0;
    for (var y = 0; y < 24; y++) for (var x = 0; x < 24; x++) {
      var lat = targetBox.north - (y + 0.5) / 24 * (targetBox.north - targetBox.south);
      var lon = targetBox.west + (x + 0.5) / 24 * (targetBox.east - targetBox.west);
      var plotDepth = sampleGridAtLatLon(networkPool.depth, access.bbox, lat, lon);
      if (plotDepth !== null) { plotDepthTotal += plotDepth; plotSamples++; }
    }
    var depthTotal = 0, elevationTotal = 0, roadSamples = 0, roadLength = 0;
    var roadCount = 0, roadIds = {};
    access.roads.forEach(function (road) {
      if (road.highway !== 'primary' && road.highway !== 'secondary') return;
      var points = road.points || [], hadSample = false;
      for (var i = 0; i < points.length - 1; i++) {
        var a = points[i], b = points[i + 1];
        var midLat = (a[1] + b[1]) / 2;
        var length = Math.hypot((b[0] - a[0]) * 111320 * Math.cos(midLat * Math.PI / 180), (b[1] - a[1]) * 111320);
        if (length < 0.1) continue;
        var steps = Math.max(1, Math.ceil(length / 25));
        for (var step = 0; step < steps; step++) {
          var t = (step + 0.5) / steps;
          var sampleLon = a[0] + (b[0] - a[0]) * t;
          var sampleLat = a[1] + (b[1] - a[1]) * t;
          var water = sampleGridAtLatLon(networkPool.depth, access.bbox, sampleLat, sampleLon);
          var elevation = sampleGridAtLatLon(access.dem.grid, access.bbox, sampleLat, sampleLon);
          if (water === null || elevation === null) continue;
          var weight = length / steps;
          depthTotal += water * weight;
          elevationTotal += elevation * weight;
          roadLength += weight;
          roadSamples++;
          hadSample = true;
        }
      }
      if (hadSample) {
        roadCount++;
        if (road.id !== undefined) roadIds[road.id] = true;
      }
    });
    if (!roadSamples || !plotSamples) return null;
    return {
      meanRoadDepth: depthTotal / roadLength,
      meanRoadElevation: elevationTotal / roadLength,
      meanPlotDepth: plotDepthTotal / plotSamples,
      roadSamples: roadSamples,
      roadCount: Math.max(roadCount, Object.keys(roadIds).length)
    };
  }
  function updateParcelAccessAudit() {
    if (!bbox) {
      setAccessAuditUI('map', null);
      return;
    }
    if (!parcelAccessCache) {
      var status = $('mapAccessStatus');
      status.className = 'access-status';
      status.textContent = 'Loading surrounding primary / secondary road and elevation data…';
      $('mapRoadDepth').textContent = '—';
      $('mapPlotDepth').textContent = '—';
      $('mapRoadElevation').textContent = '—';
      $('mapRoadCount').textContent = '—';
      return;
    }
    var networkPool = computePool(
      parcelAccessCache.dem, rainfallCm / 100, boxKm(parcelAccessCache.bbox).area
    );
    setAccessAuditUI('map', calculateAccessAudit(parcelAccessCache, bbox, networkPool));
  }

  function updateCatchmentSummary() {
    if (!bbox) return;
    var delineated = watershedAreaKm2 !== null;
    var catchmentArea = delineated ? watershedAreaKm2 : boxKm(bbox).area;
    var areaM2 = catchmentArea * 1000000;
    var rainfallVolume = delineated ? areaM2 * rainfallCm / 100 : 0;
    var analysisReady = !!(Scene && Scene.ready);
    var harvestable = analysisReady && isFinite(Scene.harvestableRunoff)
      ? Scene.harvestableRunoff : rainfallVolume * 0.3;
    var meanSlope = analysisReady && Scene.analysis ? Scene.analysis.meanSlope
      : parcelCivilCache ? parcelCivilCache.meanSlope : null;
    var counts = countWaterFeatures(analysisReady && Scene.data ? Scene.data.waterBodies : mapWaterFeatures);
    $('summaryRunoff').textContent = analysisReady ? formatVolume(harvestable) : '—';
    $('summarySlope').textContent = meanSlope === null ? '—°' : meanSlope.toFixed(2) + '°';
    $('summaryPonds').textContent = analysisReady ? String(counts.ponds) : '—';
    $('summaryCanals').textContent = analysisReady ? String(counts.canals) : '—';
    if (analysisReady && Scene.sitingCandidates && Scene.sitingCandidates.length) {
      var breakdown = {};
      Scene.sitingCandidates.forEach(function (site) {
        breakdown[site.type] = (breakdown[site.type] || 0) + 1;
      });
      $('summaryBreakdown').textContent = (uiLanguage === 'ta' ? 'பரிந்துரைக்கப்பட்ட அமைப்புகள்: ' : 'Recommended structure breakdown: ')
        + Object.keys(breakdown).map(function (type) { return type + ' × ' + breakdown[type]; }).join(' · ');
    } else if (analysisReady) {
      $('summaryBreakdown').textContent = uiLanguage === 'ta'
        ? 'பரிந்துரைக்கப்பட்ட அமைப்புகள்: தற்போதைய அளவுகோல்களுக்கு இடங்கள் இல்லை.'
        : 'Recommended structure breakdown: no candidates met current screening criteria.';
    } else {
      $('summaryBreakdown').textContent = uiLanguage === 'ta'
        ? 'தகவல்களை நிரப்ப 3D ஆய்வைத் தொடங்கவும்.'
        : 'Run 3D analysis to populate.';
    }
    $('reportPlace').textContent = placeName + ' · ' + catchmentArea.toFixed(3)
      + (delineated
        ? (uiLanguage === 'ta' ? ' km² வடிநிலம்' : ' km² delineated watershed')
        : (uiLanguage === 'ta' ? ' km² DEM சாளரம்' : ' km² buffered DEM window'));
    $('reportSiteCost').textContent = analysisReady || delineated
      ? formatVolume(analysisReady ? harvestable : rainfallVolume * 0.3) : '—';
    $('reportFoundationCost').textContent = meanSlope === null ? '—°' : meanSlope.toFixed(2) + '°';
    $('reportDrainageCost').textContent = uiLanguage === 'ta'
      ? counts.ponds + ' குளங்கள் / நீர்த்தேக்கங்கள் · ' + counts.canals + ' கால்வாய்கள்'
      : counts.ponds + ' ponds / reservoirs · ' + counts.canals + ' canals';
    $('reportTotal').textContent = Scene && Scene.ready && Scene.sitingCandidates
      && Scene.sitingCandidates.length ? formatVolume(Scene.sitingCandidates[0].storageVolumeM3) : '—';
    $('reportAreaText').textContent = Scene && Scene.ready && Scene.sitingCandidates && Scene.sitingCandidates.length
      ? (uiLanguage === 'ta'
        ? Scene.sitingCandidates.length + ' ஒன்றோடொன்று மோதாத பரிந்துரை இடங்கள்; ஓட்ட மதிப்பீடு ஆரம்ப 30% குணகத்தைப் பயன்படுத்துகிறது.'
        : Scene.sitingCandidates.length + ' non-overlapping candidate sites; runoff uses a preliminary 30% coefficient.')
      : Scene && Scene.ready
        ? (uiLanguage === 'ta' ? 'தற்போதைய அளவுகோல்களுக்கு இடங்கள் இல்லை.' : 'No candidate sites met the current screening criteria.')
        : (uiLanguage === 'ta' ? 'சேமிப்பு அளவுகளை கணக்கிட 3D ஆய்வைத் தொடங்கவும்.'
          : 'Run the 3D siting analysis to calculate candidate storage volumes.');
  }
  function updateCostReport() { updateCatchmentSummary(); }

  var advisoryRequest = 0;
  function scheduleAdvisory() {
    advisoryRequest++;
    clearTimeout(scheduleAdvisory.timer);
    scheduleAdvisory.timer = setTimeout(function () {
      refreshAdvisory().catch(function (error) {
        console.error('Catchment terrain analysis failed.', error);
      });
    }, 420);
  }
  async function refreshAdvisory() {
    if (!bbox) return;
    var requestId = ++advisoryRequest, selectedBox = {
      south: bbox.south, north: bbox.north, west: bbox.west, east: bbox.east
    };
    $('mScore').textContent = '…';
    $('scoreProgress').style.strokeDashoffset = '226.2';
    $('scoreSummary').textContent = 'Assessing terrain…';
    $('scoreDetail').textContent = 'Loading elevation and water-body data';
    $('mElevation').textContent = 'Loading…';
    $('mSlope').textContent = 'Loading…';
    $('mWater').textContent = 'Checking map data…';
    $('bufferStatus').textContent = 'Assessment pending';
    $('bufferStatus').className = 'buffer-status unavailable';
    $('mapAccessStatus').className = 'access-status';
    $('mapAccessStatus').textContent = 'Loading surrounding primary / secondary road and elevation data…';
    var results = await Promise.allSettled([
      fetchTerrarium(selectedBox, 6000),
      fetchWaterBodies(expandBBoxMeters(selectedBox, 600), 6000),
      fetchAccessData(selectedBox, 10000)
    ]);
    if (requestId !== advisoryRequest) return;
    mapWaterFeatures = results[1].status === 'fulfilled' ? results[1].value : [];
    updateCatchmentSummary();
    parcelAccessCache = results[2].status === 'fulfilled' ? results[2].value : null;
    if (results[0].status !== 'fulfilled') {
      $('mScore').textContent = '—';
      $('scoreSummary').textContent = 'Terrain assessment unavailable';
      $('scoreDetail').textContent = 'Elevation tiles could not be loaded. Check your connection and retry by changing the parcel.';
      $('mElevation').textContent = 'Unavailable';
      $('mSlope').textContent = 'Unavailable';
      $('mWater').textContent = results[1].status === 'fulfilled' ? 'Water data loaded; terrain unavailable' : 'Map data unavailable';
      $('quickArea').textContent = 'Unavailable';
      $('bufferStatus').textContent = 'Assessment incomplete';
      parcelCivilCache = null;
      updateParcelCivilAdvice();
      if (!parcelAccessCache) {
        $('mapAccessStatus').textContent = 'Feeder-road assessment unavailable. Check network access and retry by changing the parcel.';
        setAccessAuditUI('map', null);
      } else {
        updateParcelAccessAudit();
      }
      return;
    }
    var dem = results[0].value;
    var terrainAnalysis = computeTerrainAnalysis(dem, selectedBox);
    terrainAnalysis.pourCellIndex = selectPourPointCell(
      terrainAnalysis, selectedBox,
      selectedPourPoint || lonLatAt(selectedBox, 0.5, 0.5), NDEM
    );
    terrainAnalysis.watershedMask = delineatePourPointWatershed(
      terrainAnalysis.pourCellIndex, terrainAnalysis.downstream, NDEM
    );
    dem.watershedMask = terrainAnalysis.watershedMask;
    updateWatershedOverlay(terrainAnalysis, selectedBox);
    if (parcelAccessCache) updateParcelAccessAudit();
    if (results[1].status === 'rejected') {
      $('scoreDetail').textContent = 'Water-body lookup unavailable; score uses a neutral buffer factor · ' + dem.source;
      summarizeTerrain(dem, selectedBox, null);
      $('scoreDetail').textContent = 'Water-body lookup unavailable; score uses a neutral buffer factor · ' + dem.source;
      if (!parcelAccessCache) setAccessAuditUI('map', null);
      return;
    }
    summarizeTerrain(dem, selectedBox, nearestWaterDistanceMeters(selectedBox, results[1].value));
    if (!parcelAccessCache) setAccessAuditUI('map', null);
  }
  function setBBox(b, name, opts) {
    if (b.south > b.north) { var t = b.south; b.south = b.north; b.north = t; }
    if (b.west > b.east) { var u = b.west; b.west = b.east; b.east = u; }
    bbox = b;
    selectedPourPoint = opts && opts.pourPoint
      ? { lat: opts.pourPoint.lat, lon: opts.pourPoint.lon }
      : lonLatAt(b, 0.5, 0.5);
    watershedAreaKm2 = null;
    watershedMask = null;
    watershedPolygonLatLngs = null;
    watershedCellResolutionM = null;
    if (name) placeName = name;
    syncWatershedOption(placeName);
    refreshTelemetry(b);
    parcelCivilCache = null;
    parcelAccessCache = null;
    mapWaterFeatures = [];
    Scene.sitingCandidates = [];
    Scene.selectedSite = null;
    updateSiteList([]);
    updateFieldSiteOptions();
    updateParcelCivilAdvice();
    $('mapAccessStatus').textContent = 'Loading surrounding primary / secondary road and elevation data…';
    watershedNameLocked = !!(opts && opts.skipReverseGeocode);
    $('mPlace').textContent = placeName;
    $('catchmentName').textContent = placeName;
    var km = boxKm(b);
    updateQuickMetrics();
    $('simBtn').disabled = km.area < 0.01 || km.area > 25.01;
    removeCatchmentOverlay();
    if (watershedLayer) map.removeLayer(watershedLayer);
    if (pourPointMarker) map.removeLayer(pourPointMarker);
    watershedLayer = null;
    pourPointMarker = null;
    if (!opts || !opts.skipFit) {
      map.fitBounds([[b.south, b.west], [b.north, b.east]], { padding: [48, 48], maxZoom: 16 });
    }
    $('search').value = localizedWatershedName(placeName);
    $('simDisabledReason').classList.toggle('hidden', !$('simBtn').disabled);
    clearTimeout(setBBox._rev);
    if (!opts || !opts.skipReverseGeocode) {
      setBBox._rev = setTimeout(function () { reverseGeocode(b); }, 280);
    }
    scheduleAdvisory();
  }
  function searchPlaces(q, takeFirst) {
    if (!q) return;
    var url = 'https://nominatim.openstreetmap.org/search?format=json&limit=6&addressdetails=1&q='
      + encodeURIComponent(q);
    fetchTimeout(url, {}, 12000)
      .then(function (r) { return r.json(); })
      .then(function (hits) {
        var box = $('searchHits');
        box.innerHTML = '';
        if (!hits || !hits.length) {
          box.classList.add('hidden');
          toast('No matching locality for “' + q + '”.');
          return;
        }
        if (takeFirst) { applyHit(hits[0]); box.classList.add('hidden'); return; }
        hits.forEach(function (h) {
          var li = document.createElement('li');
          li.textContent = h.display_name;
          li.addEventListener('click', function () { applyHit(h); box.classList.add('hidden'); });
          box.appendChild(li);
        });
        box.classList.remove('hidden');
      })
      .catch(function () { toast('Nominatim search failed. Check the network and try again.'); });
  }
  function applyHit(h) {
    var lat = parseFloat(h.lat), lon = parseFloat(h.lon);
    if (!isFinite(lat) || !isFinite(lon)) { toast('That result has no coordinates.'); return; }
    var name = (h.display_name || '').split(',').slice(0, 2).join(',');
    $('search').value = name;
    setBBox(defaultBox(lat, lon, 5), name, { skipFit: true, pourPoint: { lat: lat, lon: lon } });
    map.flyTo([lat, lon], 15, { duration: 1.15 });
  }
  function bindRainInputs() {
    function sync(v) {
      var parsed = parseFloat(v);
      if (!isFinite(parsed)) return;
      rainfallCm = clamp(Math.round(parsed * 2) / 2, 1, 50);
      $('rainRange').value = rainfallCm;
      $('rainNum').value = rainfallCm;
      $('rainLabel').textContent = rainfallCm.toFixed(1);
      if ($('rain3')) { $('rain3').value = rainfallCm; $('rainVal3').textContent = rainfallCm.toFixed(1) + ' cm'; }
      $('rainRange').style.setProperty('--range-progress', ((rainfallCm - 1) / 49 * 100) + '%');
      Array.prototype.forEach.call(document.querySelectorAll('.rain-preset'), function (button) {
        button.setAttribute('aria-pressed', Number(button.getAttribute('data-rainfall')) === rainfallCm ? 'true' : 'false');
      });
      updateParcelCivilAdvice();
      updateCatchmentSummary();
      if (Scene.ready) Scene.applyRainfall(rainfallCm);
    }
    $('rainRange').addEventListener('input', function (e) { sync(e.target.value); });
    $('rainNum').addEventListener('input', function (e) { sync(e.target.value); });
    $('rainNum').addEventListener('change', function (e) { sync(e.target.value); });
    $('rain3').addEventListener('input', function (e) { sync(e.target.value); });
    Array.prototype.forEach.call(document.querySelectorAll('.rain-preset'), function (button) {
      button.addEventListener('click', function () { sync(button.getAttribute('data-rainfall')); });
    });
    sync(rainfallCm);
  }
  function bindReliefInput() {
    var input = $('reliefRange'), output = $('reliefValue');
    input.value = verticalExaggeration;
    output.textContent = verticalExaggeration.toFixed(1);
    input.addEventListener('input', function () {
      verticalExaggeration = clamp(parseFloat(input.value) || VERTICAL_EXAGGERATION, 1, 8);
      output.textContent = verticalExaggeration.toFixed(1);
      if (Scene.model) Scene.model.scale.y = verticalExaggeration;
    });
  }
  /* ---------- Data pipeline ---------- */
