'use strict';

  function countWaterFeatures(features) {
    var counts = { ponds: 0, canals: 0 };
    (features || []).forEach(function (feature) {
      var tags = feature.tags || {};
      if (feature.canal || tags.waterway === 'canal') counts.canals++;
      if (tags.water === 'pond' || tags.water === 'reservoir' || tags.landuse === 'reservoir') counts.ponds++;
    });
    return counts;
  }
  function formatVolume(volume) {
    return Math.max(0, volume).toLocaleString('en-IN', { maximumFractionDigits: 0 }) + ' m³';
  }

  function getKanniyakumariSoilSeries(lat, lon, watershedKey) {
    var key = watershedSoilSeries[watershedKey] ? watershedKey : null;
    if (!key && isFinite(Number(lat)) && isFinite(Number(lon))) {
      var nearestDistance = Infinity;
      Object.keys(watershedPresets).forEach(function (candidateKey) {
        var preset = watershedPresets[candidateKey];
        var dx = (Number(lon) - preset.lon) * Math.cos(Number(lat) * Math.PI / 180);
        var dy = Number(lat) - preset.lat;
        var distance = dx * dx + dy * dy;
        if (distance < nearestDistance) {
          nearestDistance = distance;
          key = candidateKey;
        }
      });
    }
    if (!key) return null;
    var mapping = watershedSoilSeries[key];
    var primary = kanniyakumariSoilSeries[mapping.primary];
    if (!primary) return null;
    return {
      watershedKey: key,
      seriesName: primary.name,
      symbol: mapping.primary,
      texture: primary.texture,
      permeabilityClass: primary.permeabilityClass,
      waterHoldingCapacity: primary.waterHoldingCapacity,
      effectiveDepth: primary.effectiveDepth,
      secondarySeries: mapping.secondary.map(function (symbol) {
        var series = kanniyakumariSoilSeries[symbol];
        return { name: series.name, symbol: symbol };
      })
    };
  }
  function regionalSoilDefaults(lat, lon, soilSeries) {
    if (lat < 8.16 || lon > 77.42) {
      return {
        sand: 48, clay: 28, silt: 24,
        source: 'Coastal laterite-alluvial regional fallback'
          + (soilSeries ? ' · Soil Atlas ' + soilSeries.texture + ' baseline' : '')
      };
    }
    return {
      sand: 42, clay: 34, silt: 24,
      source: 'Western Ghats laterite-alluvial regional fallback'
        + (soilSeries ? ' · Soil Atlas ' + soilSeries.texture + ' baseline' : '')
    };
  }
  function parseSoilGrids(json) {
    var values = {};
    var layers = json && json.properties && json.properties.layers;
    if (!Array.isArray(layers)) return null;
    ['sand', 'clay', 'silt'].forEach(function (name) {
      var layer = layers.find(function (item) { return item && item.name === name; });
      var depth = layer && Array.isArray(layer.depths)
        ? layer.depths.find(function (item) { return item && item.label === '0-5cm'; }) : null;
      var raw = depth && depth.values ? Number(depth.values.mean) : NaN;
      var factor = layer && layer.unit_measure ? Number(layer.unit_measure.d_factor) : 1;
      if (!isFinite(raw) || raw < 0 || !isFinite(factor) || factor <= 0) return;
      values[name] = clamp(raw / factor, 0, 100);
    });
    if (values.sand === undefined || values.clay === undefined || values.silt === undefined) return null;
    var total = values.sand + values.clay + values.silt;
    if (total <= 0) return null;
    return { sand: values.sand * 100 / total, clay: values.clay * 100 / total, silt: values.silt * 100 / total };
  }
  function nearestHourlySoilMoisture(weather) {
    var hourly = weather && weather.hourly;
    var currentTime = weather && weather.current ? Date.parse(weather.current.time) : NaN;
    if (!hourly || !Array.isArray(hourly.time) || !isFinite(currentTime)) return null;
    var bestIndex = 0, bestDistance = Infinity;
    hourly.time.forEach(function (time, index) {
      var distance = Math.abs(Date.parse(time) - currentTime);
      if (isFinite(distance) && distance < bestDistance) { bestDistance = distance; bestIndex = index; }
    });
    var topRaw = hourly.soil_moisture_0_to_7cm && hourly.soil_moisture_0_to_7cm[bestIndex];
    var lowerRaw = hourly.soil_moisture_7_to_28cm && hourly.soil_moisture_7_to_28cm[bestIndex];
    if (topRaw === null || topRaw === undefined || lowerRaw === null || lowerRaw === undefined) return null;
    var top = Number(topRaw), lower = Number(lowerRaw);
    if (!isFinite(top) || !isFinite(lower)) return null;
    return clamp((top * 7 + lower * 21) / 28 * 100, 0, 100);
  }
  function infiltrationEstimate(soil, moisture) {
    var rate = 0.5 + soil.sand * 0.28 + soil.silt * 0.08 + soil.clay * 0.015;
    if (moisture !== null) rate *= 1.15 - clamp(moisture, 0, 100) / 100 * 0.35;
    return clamp(rate, 1, 60);
  }
  function soilPropertyLabel(value, translations) {
    return uiLanguage === 'ta' && translations[value]
      ? translations[value] + ' (' + value + ')' : value;
  }
  function renderOfficialSoilSeries(series) {
    $('soilSeriesValue').textContent = series ? series.seriesName + ' (' + series.symbol + ')' : '—';
    $('soilTextureValue').textContent = series ? soilPropertyLabel(series.texture, {
      'Sand': 'மணல்',
      'Sandy loam': 'மணற்பாங்கான மண்',
      'Sandy clay loam': 'மணற்பாங்கான களிமண் கலவை',
      'Sandy clay': 'மணற்பாங்கான களிமண்'
    }) : '—';
    $('soilPermeabilityValue').textContent = series ? soilPropertyLabel(series.permeabilityClass, {
      'Slow': 'மெதுவான',
      'Moderately slow': 'மிதமான மெது',
      'Moderately rapid': 'மிதமான வேகம்',
      'Rapid': 'வேகமான',
      'Very rapid': 'மிக வேகமான'
    }) : '—';
    $('soilWaterHoldingValue').textContent = series ? soilPropertyLabel(series.waterHoldingCapacity, {
      'Very low': 'மிகக் குறைவு',
      'Low': 'குறைவு',
      'Medium': 'நடுத்தரம்',
      'High': 'அதிகம்'
    }) : '—';
    $('soilEffectiveDepthValue').textContent = series ? soilPropertyLabel(series.effectiveDepth, {
      'Very deep (>100 cm)': 'மிக ஆழம் (>100 செ.மீ.)',
      'Deep (50–100 cm)': 'ஆழம் (50–100 செ.மீ.)',
      'Moderately deep (25–50 cm)': 'மிதமான ஆழம் (25–50 செ.மீ.)'
    }) : '—';
  }
  function renderTelemetry() {
    renderOfficialSoilSeries(activeSoilSeries);
    if (!soilTelemetry) {
      ['soilMoistureValue', 'livePrecipValue', 'sandValue', 'clayValue', 'siltValue', 'infiltrationValue']
        .forEach(function (id) { $(id).textContent = '—'; });
      ['sandSegment', 'siltSegment', 'claySegment'].forEach(function (id) { $(id).style.width = '0%'; });
      $('telemetryStatus').textContent = uiLanguage === 'ta'
        ? 'நேரடி வானிலை மற்றும் மண் தகவலைப் பெறுகிறது…' : 'Loading weather and soil telemetry…';
      $('reportTelemetry').textContent = uiLanguage === 'ta'
        ? 'நீர்ப்பிடிப்பு தேர்வு செய்யப்பட்டதும் மண் மற்றும் வானிலை தகவல் புதுப்பிக்கப்படும்.'
        : 'Soil and weather telemetry will update after selecting a catchment.';
      return;
    }
    function pct(value) { return value === null ? '—' : value.toFixed(1) + ' %'; }
    $('soilMoistureValue').textContent = pct(soilTelemetry.moisturePct);
    $('livePrecipValue').textContent = soilTelemetry.precipitationMm === null
      ? '— mm' : soilTelemetry.precipitationMm.toFixed(1) + ' mm';
    $('sandValue').textContent = soilTelemetry.sandPct.toFixed(1) + ' %';
    $('clayValue').textContent = soilTelemetry.clayPct.toFixed(1) + ' %';
    $('siltValue').textContent = soilTelemetry.siltPct.toFixed(1) + ' %';
    $('infiltrationValue').textContent = soilTelemetry.infiltrationMmHr.toFixed(1) + ' mm/hr';
    var total = soilTelemetry.sandPct + soilTelemetry.siltPct + soilTelemetry.clayPct || 1;
    $('sandSegment').style.width = (soilTelemetry.sandPct / total * 100) + '%';
    $('siltSegment').style.width = (soilTelemetry.siltPct / total * 100) + '%';
    $('claySegment').style.width = (soilTelemetry.clayPct / total * 100) + '%';
    var weatherText = soilTelemetry.weatherAvailable
      ? (uiLanguage === 'ta' ? 'Open-Meteo நேரடி தகவல்' : 'Open-Meteo live model')
      : (uiLanguage === 'ta' ? 'Open-Meteo தகவல் கிடைக்கவில்லை' : 'Open-Meteo unavailable');
    $('telemetryStatus').textContent = weatherText + ' · ' + soilTelemetry.soilSource
      + (soilTelemetry.updatedAt ? ' · ' + soilTelemetry.updatedAt.toLocaleTimeString() : '');
    $('reportTelemetry').textContent = (uiLanguage === 'ta' ? 'மண் ஈரப்பதம் ' : 'Soil moisture ')
      + pct(soilTelemetry.moisturePct) + ' · '
      + (uiLanguage === 'ta' ? 'மழை ' : 'precipitation ')
      + (soilTelemetry.precipitationMm === null ? '—' : soilTelemetry.precipitationMm.toFixed(1) + ' mm')
      + ' · ' + (uiLanguage === 'ta' ? 'மணல் / களிமண் / வண்டல் ' : 'sand / clay / silt ')
      + soilTelemetry.sandPct.toFixed(1) + ' / ' + soilTelemetry.clayPct.toFixed(1) + ' / '
      + soilTelemetry.siltPct.toFixed(1) + '% · '
      + (uiLanguage === 'ta' ? 'ஊடுருவல் மதிப்பீடு ' : 'estimated infiltration ')
      + soilTelemetry.infiltrationMmHr.toFixed(1) + ' mm/hr · ' + soilTelemetry.soilSource;
  }
  async function refreshTelemetry(b) {
    if (!b) return;
    var requestId = ++telemetryRequestId;
    var center = { lat: (b.north + b.south) / 2, lon: (b.east + b.west) / 2 };
    activeSoilSeries = getKanniyakumariSoilSeries(
      center.lat, center.lon, $('watershedSelect').value
    );
    var defaults = regionalSoilDefaults(center.lat, center.lon, activeSoilSeries);
    soilTelemetry = null;
    renderTelemetry();
    var weatherUrl = 'https://api.open-meteo.com/v1/forecast?latitude=' + center.lat
      + '&longitude=' + center.lon
      + '&current=precipitation,rain&hourly=soil_moisture_0_to_7cm,soil_moisture_7_to_28cm&forecast_days=1';
    var soilUrl = 'https://rest.isric.org/soilgrids/v2.0/properties/query?lon=' + center.lon
      + '&lat=' + center.lat + '&property=clay&property=sand&property=silt&depth=0-5cm&value=mean';
    var results = await Promise.allSettled([
      fetchTimeout(weatherUrl, {}, 10000).then(function (response) {
        if (!response.ok) throw new Error('Open-Meteo HTTP ' + response.status);
        return response.json();
      }),
      fetchTimeout(soilUrl, {}, 10000).then(function (response) {
        if (!response.ok) throw new Error('SoilGrids HTTP ' + response.status);
        return response.json();
      })
    ]);
    if (requestId !== telemetryRequestId) return;
    var weather = results[0].status === 'fulfilled' ? results[0].value : null;
    var soilResult = results[1].status === 'fulfilled' ? parseSoilGrids(results[1].value) : null;
    var moisture = nearestHourlySoilMoisture(weather);
    var soil = soilResult || defaults;
    var currentWeather = weather && weather.current;
    var precipitation = currentWeather && currentWeather.precipitation !== undefined
      && currentWeather.precipitation !== null ? Number(currentWeather.precipitation)
      : currentWeather && currentWeather.rain !== undefined && currentWeather.rain !== null
        ? Number(currentWeather.rain) : NaN;
    soilTelemetry = {
      moisturePct: moisture,
      precipitationMm: isFinite(precipitation) ? precipitation : null,
      sandPct: soil.sand,
      clayPct: soil.clay,
      siltPct: soil.silt,
      soilSeries: activeSoilSeries,
      soilSource: soilResult ? 'ISRIC SoilGrids' : defaults.source,
      infiltrationMmHr: infiltrationEstimate(soil, moisture),
      weatherAvailable: !!weather,
      updatedAt: new Date()
    };
    renderTelemetry();
    if (Scene.ready && Scene.currentPool && sameBBox(Scene.data.bbox, b)) {
      updateSitingRecommendations(Scene.currentPool);
    }
  }

  async function stitchTiles(urls, cols, rows, size, fill, strict, tileTimeoutMs) {
    var c = document.createElement('canvas');
    c.width = cols * size; c.height = rows * size;
    var ctx = c.getContext('2d');
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(0, 0, c.width, c.height); }
    var next = 0, failure = null;
    async function drawTiles() {
      while (next < urls.length && !failure) {
        var k = next++, x = k % cols, y = Math.floor(k / cols);
        try {
          var img = await loadImage(urls[k], tileTimeoutMs);
          ctx.drawImage(img, x * size, y * size, size, size);
        } catch (err) {
          if (strict) {
            failure = err;
            return;
          }
          if (fill) { ctx.fillStyle = fill; ctx.fillRect(x * size, y * size, size, size); }
        }
      }
    }
    var workers = [];
    for (var i = 0; i < Math.min(8, urls.length); i++) workers.push(drawTiles());
    await Promise.all(workers);
    if (failure) throw failure;
    return c;
  }
  function cropTilesToBBox(src, win) {
    var sx = (win.nw.x - win.x0) * 256;
    var sy = (win.nw.y - win.y0) * 256;
    var sw = Math.max(8, (win.se.x - win.nw.x) * 256);
    var sh = Math.max(8, (win.se.y - win.nw.y) * 256);
    var out = document.createElement('canvas');
    out.width = Math.max(64, Math.round(sw));
    out.height = Math.max(64, Math.round(sh));
    out.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, out.width, out.height);
    return out;
  }

  async function fetchImagery(b) {
    var z, win, sat;
    for (z = 16; z >= 14; z--) {
      win = tileWindow(b, z);
      var satUrls = [];
      for (var y = win.y0; y < win.y0 + win.rows; y++) {
        for (var x = win.x0; x < win.x0 + win.cols; x++) {
          satUrls.push('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/' + z + '/' + y + '/' + x);
        }
      }
      try {
        sat = await stitchTiles(satUrls, win.cols, win.rows, 256, null, true, 8000);
        break;
      } catch (e) {
        sat = null;
      }
    }
    if (!sat) return { canvas: null, source: 'none' };

    var placeUrls = [], roadUrls = [];
    for (y = win.y0; y < win.y0 + win.rows; y++) {
      for (x = win.x0; x < win.x0 + win.cols; x++) {
        placeUrls.push('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/' + z + '/' + y + '/' + x);
        roadUrls.push('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/' + z + '/' + y + '/' + x);
      }
    }
    var overlays = await Promise.all([
      stitchTiles(placeUrls, win.cols, win.rows, 256, null, false, 5000),
      stitchTiles(roadUrls, win.cols, win.rows, 256, null, false, 5000)
    ]);
    var ctx = sat.getContext('2d');
    ctx.drawImage(overlays[1], 0, 0);
    ctx.drawImage(overlays[0], 0, 0);
    ctx.getImageData(0, 0, 1, 1);
    return { canvas: cropTilesToBBox(sat, win), source: 'esri+labels', zoom: z };
  }
  function polyArea(ring) {
    var a = 0, i, n = ring.length;
    for (i = 0; i < n; i++) {
      var p = ring[i], q = ring[(i + 1) % n];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return Math.abs(a) * 0.5;
  }
  async function fetchMapFeatures(b, requestTimeoutMs) {
    var s = b.south, w = b.west, n = b.north, e = b.east;
    var q = '[out:json][timeout:25];(way["building"](' + s + ',' + w + ',' + n + ',' + e + ');'
      + 'way["highway"~"^(primary|secondary)$"](' + s + ',' + w + ',' + n + ',' + e + '););out geom;';
    var js = await overpass(q, requestTimeoutMs);
    if (!js || !js.elements) throw new Error('Overpass returned no feature data');
    var buildings = [], roads = [];
    js.elements.forEach(function (el) {
      if (!el.geometry || el.geometry.length < 2) return;
      var tags = el.tags || {};
      var points = el.geometry.map(function (g) { return [g.lon, g.lat]; });
      if (tags.building && points.length >= 4) {
        var levels = parseFloat(tags['building:levels'] || tags.levels || '');
        var height = parseFloat(tags.height || '');
        if (!isFinite(height)) height = (isFinite(levels) ? levels : 2) * 3.2;
        height = clamp(height, 3, 12);
        buildings.push({ ring: points, height: height, area: polyArea(points) });
      }
      if (tags.highway) {
        roads.push({
          highway: tags.highway,
          name: tags.name || '',
          points: points
        });
      }
    });
    buildings.sort(function (a, c) { return c.area - a.area; });
    return {
      buildings: buildings.slice(0, 520),
      roads: roads.slice(0, 700)
    };
  }
  async function fetchAccessNetwork(b, requestTimeoutMs) {
    var networkBox = expandBBoxMeters(b, 350);
    var q = '[out:json][timeout:25];way["highway"~"^(primary|secondary)$"]('
      + networkBox.south + ',' + networkBox.west + ',' + networkBox.north + ',' + networkBox.east
      + ');out geom;';
    var js = await overpass(q, requestTimeoutMs);
    if (!js || !Array.isArray(js.elements)) throw new Error('Overpass returned no feeder-road data');
    var roads = [];
    js.elements.forEach(function (el) {
      var highway = el.tags && el.tags.highway;
      if ((highway !== 'primary' && highway !== 'secondary') || !el.geometry || el.geometry.length < 2) return;
      roads.push({
        id: el.id,
        highway: highway,
        name: (el.tags && el.tags.name) || '',
        points: el.geometry.map(function (point) { return [point.lon, point.lat]; })
      });
    });
    return { bbox: networkBox, roads: roads };
  }
  async function fetchAccessData(b, requestTimeoutMs) {
    var networkBox = expandBBoxMeters(b, 350);
    var result = await Promise.all([
      fetchTerrarium(networkBox, requestTimeoutMs || 10000),
      fetchAccessNetwork(b, requestTimeoutMs || 10000)
    ]);
    return {
      targetBBox: { south: b.south, north: b.north, west: b.west, east: b.east },
      bbox: networkBox,
      dem: result[0],
      roads: result[1].roads
    };
  }
  function sameBBox(a, b) {
    return !!a && !!b && a.south === b.south && a.north === b.north
      && a.west === b.west && a.east === b.east;
  }
  async function fetchWaterBodies(b, requestTimeoutMs) {
    var s = b.south, w = b.west, n = b.north, e = b.east;
    var bboxText = '(' + s + ',' + w + ',' + n + ',' + e + ')';
    var q = '[out:json][timeout:25];('
      + 'way["natural"="water"]' + bboxText + ';'
      + 'way["natural"="wetland"]' + bboxText + ';'
      + 'way["natural"="marsh"]' + bboxText + ';'
      + 'way["water"]' + bboxText + ';'
      + 'way["landuse"="reservoir"]' + bboxText + ';'
      + 'way["wetland"]' + bboxText + ';'
      + 'way["waterway"="canal"]' + bboxText + ';'
      + 'relation["natural"="water"]' + bboxText + ';'
      + 'relation["natural"="wetland"]' + bboxText + ';'
      + 'relation["natural"="marsh"]' + bboxText + ';'
      + 'relation["water"]' + bboxText + ';'
      + 'relation["landuse"="reservoir"]' + bboxText + ';'
      + 'relation["wetland"]' + bboxText + ';'
      + ');out geom;';
    var js = await overpass(q, requestTimeoutMs), result = [], relationWayIds = {};
    if (!js || !js.elements) throw new Error('Overpass returned no water data');
    function toRing(geometry) {
      return geometry.map(function (point) { return [point.lon, point.lat]; });
    }
    function isClosed(ring) {
      return ring.length > 3
        && Math.abs(ring[0][0] - ring[ring.length - 1][0]) < 1e-8
        && Math.abs(ring[0][1] - ring[ring.length - 1][1]) < 1e-8;
    }
    function pushFeature(ring, tags, canal) {
      if (ring.length >= 2 && (isClosed(ring) || canal)) result.push({
        ring: ring, closed: isClosed(ring), canal: canal, tags: tags
      });
    }
    function pointKey(point) { return point[0].toFixed(7) + ',' + point[1].toFixed(7); }
    function joinOuterRings(members, tags) {
      var segments = members.filter(function (member) {
        return member.type === 'way' && member.geometry && member.geometry.length > 1
          && member.role !== 'inner';
      }).map(function (member) {
        if (member.ref !== undefined) relationWayIds[member.ref] = true;
        return toRing(member.geometry);
      });
      while (segments.length) {
        var ring = segments.shift(), joined = true;
        while (joined && !isClosed(ring)) {
          joined = false;
          var endKey = pointKey(ring[ring.length - 1]);
          for (var i = 0; i < segments.length; i++) {
            var segment = segments[i];
            if (pointKey(segment[0]) === endKey) {
              ring = ring.concat(segment.slice(1));
            } else if (pointKey(segment[segment.length - 1]) === endKey) {
              ring = ring.concat(segment.slice(0, -1).reverse());
            } else {
              continue;
            }
            segments.splice(i, 1);
            joined = true;
            break;
          }
        }
        pushFeature(ring, tags, false);
      }
    }
    js.elements.forEach(function (el) {
      if (el.type === 'relation' && el.members) {
        el.members.forEach(function (member) {
          if (member.type === 'way' && member.ref !== undefined && member.role !== 'inner') {
            relationWayIds[member.ref] = true;
          }
        });
      }
    });
    js.elements.forEach(function (el) {
      var tags = el.tags || {};
      if (el.type === 'relation' && el.members) {
        joinOuterRings(el.members, tags);
      } else if (el.type === 'way' && el.geometry && el.geometry.length > 1) {
        var canal = tags.waterway === 'canal';
        if (relationWayIds[el.id]) return;
        pushFeature(toRing(el.geometry), tags, canal);
      }
    });
    return result.slice(0, 500);
  }
  function overpass(query, requestTimeoutMs) {
    var endpoints = [
      'https://overpass-api.de/api/interpreter',
      'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
      'https://overpass.kumi.systems/api/interpreter'
    ];
    async function tryOne(i, lastError) {
      if (i >= endpoints.length) throw lastError || new Error('All Overpass instances failed');
      try {
        var response = await fetchTimeout(endpoints[i], {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          body: 'data=' + encodeURIComponent(query)
        }, requestTimeoutMs || 25000);
        var data = await response.json();
        if (!data || !Array.isArray(data.elements)) throw new Error('Invalid Overpass response');
        return data;
      } catch (error) {
        return tryOne(i + 1, error);
      }
    }
    return tryOne(0);
  }
  function poiRank(tags) {
    if (!tags) return 0;
    if (tags.aeroway) return 100;
    if (tags.place === 'city' || tags.place === 'town') return 90;
    if (tags.place === 'suburb' || tags.place === 'neighbourhood' || tags.place === 'quarter') return 80;
    if (tags.highway === 'primary') return 72;
    if (tags.amenity === 'hospital') return 70;
    if (tags.waterway) return 65;
    if (tags.place) return 55;
    return 10;
  }
  function poiNote(tags) {
    if (tags.aeroway) return tags.aeroway === 'runway' ? 'Runway' : 'Aerodrome';
    if (tags.highway) return 'Primary road';
    if (tags.amenity === 'hospital') return 'Hospital';
    if (tags.waterway) return 'Waterway';
    if (tags.place) return String(tags.place);
    return 'Landmark';
  }
  async function fetchPois(b, requestTimeoutMs) {
    var s = b.south, w = b.west, n = b.north, e = b.east;
    var q = '[out:json][timeout:20];('
      + 'node["aeroway"](' + s + ',' + w + ',' + n + ',' + e + ');'
      + 'node["highway"="primary"](' + s + ',' + w + ',' + n + ',' + e + ');'
      + 'node["place"](' + s + ',' + w + ',' + n + ',' + e + ');'
      + 'way["aeroway"](' + s + ',' + w + ',' + n + ',' + e + ');'
      + 'way["highway"="primary"](' + s + ',' + w + ',' + n + ',' + e + ');'
      + ');out center 20;';
    var js;
    try { js = await overpass(q, requestTimeoutMs); }
    catch (err) { return []; }
    if (!js || !js.elements) return [];
    var list = [];
    js.elements.forEach(function (el) {
      var tags = el.tags || {};
      var name = tags.name || tags['name:en'] || tags.ref;
      if (!name) return;
      var lat = el.lat, lon = el.lon;
      if (el.center) { lat = el.center.lat; lon = el.center.lon; }
      if (!isFinite(lat) || !isFinite(lon)) return;
      if (lat < b.south || lat > b.north || lon < b.west || lon > b.east) return;
      if (tags.aeroway) tags.aeroway = tags.aeroway || 'aerodrome';
      list.push({ name: name, note: poiNote(tags), lat: lat, lon: lon, rank: poiRank(tags) });
    });
    list.sort(function (a, c) { return c.rank - a.rank; });
    var uniq = [], seen = {};
    list.forEach(function (p) {
      var key = p.name.toLowerCase();
      if (seen[key]) return;
      seen[key] = 1;
      uniq.push(p);
    });
    return uniq.slice(0, 3);
  }
  async function ingest(b) {
    var km = boxKm(b);
    if (typeof window.updateLaunchLoaderStage === 'function') {
      window.updateLaunchLoaderStage(8, 'Extracting 256×256 Elevation Grid…');
    }
    if (!watershedNameLocked) {
      try { await reverseGeocode(b); } catch (e) {}
    }
    var dem;
    try { dem = await fetchTerrarium(b); }
    catch (e2) {
      dem = syntheticDEM(b);
      dem.source = 'Synthetic fallback (AWS Terrarium unavailable)';
      toast('AWS Terrarium elevation unavailable — using a synthetic fallback surface.');
    }
    if (typeof window.updateLaunchLoaderStage === 'function') {
      window.updateLaunchLoaderStage(34, 'Elevation Grid Ready — Loading satellite and drainage layers…');
    }
    var img = { canvas: null, source: 'none' }, buildings = [], pois = [], waterBodies = [], roads = [];
    try { img = await fetchImagery(b); }
    catch (e) { img = { canvas: null, source: 'none' }; }
    if (typeof window.updateLaunchLoaderStage === 'function') {
      window.updateLaunchLoaderStage(44, 'Loading watershed context and drainage data…');
    }
    var mapFeaturesLoaded = false, waterBodiesLoaded = false;
    var accessNetwork = sameBBox(parcelAccessCache && parcelAccessCache.targetBBox, b)
      ? parcelAccessCache : null;
    setOSMStatus('Retrying mirrors...', '#e2cca5');
    var mapFeaturesTask = fetchMapFeatures(b, 5000).then(function (features) {
      buildings = features.buildings;
      roads = features.roads;
      mapFeaturesLoaded = true;
    }, function () {
      setOSMStatus('Offline · all mirrors failed', '#556b2f');
      toast('Building and road data could not be loaded from Overpass mirrors.');
    });
    var waterBodiesTask = fetchWaterBodies(b, 5000).then(function (features) {
      waterBodies = features;
      waterBodiesLoaded = true;
    }, function () { waterBodies = []; });
    var poisTask = fetchPois(b, 5000).then(function (features) {
      pois = features;
    }, function () { pois = []; });
    var accessTask = accessNetwork ? Promise.resolve(accessNetwork)
      : fetchAccessData(b, 5000).catch(function () { return null; });
    var optionalData = await Promise.all([mapFeaturesTask, waterBodiesTask, poisTask, accessTask]);
    if (!accessNetwork) {
      accessNetwork = optionalData[3];
      if (accessNetwork) parcelAccessCache = accessNetwork;
    }
    if (mapFeaturesLoaded && waterBodiesLoaded) {
      setOSMStatus('Online · ' + buildings.length + ' buildings, ' + roads.length + ' roads, '
        + waterBodies.length + ' water features', '#a3c1d4');
    } else if (mapFeaturesLoaded) {
      setOSMStatus('Partial · buildings/roads online, water unavailable', '#e2cca5');
    } else if (waterBodiesLoaded) {
      setOSMStatus('Partial · buildings/roads offline, water online', '#e2cca5');
    } else {
      setOSMStatus('Offline · all mirrors failed', '#556b2f');
    }
    if (typeof window.updateLaunchLoaderStage === 'function') {
      window.updateLaunchLoaderStage(54, 'Routing D8 Flow Accumulation…');
    }
    return {
      bbox: b, dem: dem, imagery: img, buildings: buildings, pois: pois,
      waterBodies: waterBodies, roads: roads, accessNetwork: accessNetwork, km: km
    };
  }
  function setOSMStatus(message, color) {
    var status = $('osmStatus');
    status.textContent = 'OSM Layers: ' + message;
    status.style.color = color || '';
  }

  /* ---------- Hydrology ---------- */
