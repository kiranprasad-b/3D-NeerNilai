'use strict';

  function expandBBoxMeters(b, meters) {
    var midLat = (b.north + b.south) / 2;
    var dLat = meters / 111320;
    var dLon = meters / (111320 * Math.max(0.2, Math.cos(midLat * Math.PI / 180)));
    return { south: b.south - dLat, north: b.north + dLat, west: b.west - dLon, east: b.east + dLon };
  }
  function pointSegmentDistance(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay;
    var t = clamp(((px - ax) * dx + (py - ay) * dy) / Math.max(1e-8, dx * dx + dy * dy), 0, 1);
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }
  function segmentIntersects(a, b, c, d) {
    function orient(p, q, r) { return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); }
    var o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
    function onSegment(p, q, r) {
      return q.x >= Math.min(p.x, r.x) - 1e-8 && q.x <= Math.max(p.x, r.x) + 1e-8
        && q.y >= Math.min(p.y, r.y) - 1e-8 && q.y <= Math.max(p.y, r.y) + 1e-8;
    }
    if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0))
      && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) return true;
    return Math.abs(o1) < 1e-8 && onSegment(a, c, b)
      || Math.abs(o2) < 1e-8 && onSegment(a, d, b)
      || Math.abs(o3) < 1e-8 && onSegment(c, a, d)
      || Math.abs(o4) < 1e-8 && onSegment(c, b, d);
  }
  function pointInRing(point, ring) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if (((a[1] > point[1]) !== (b[1] > point[1]))
        && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }
  function nearestWaterDistanceMeters(b, features) {
    if (!features || !features.length) return null;
    var midLat = (b.north + b.south) / 2, midLon = (b.east + b.west) / 2;
    var scaleX = 111320 * Math.cos(midLat * Math.PI / 180), scaleY = 111320;
    function project(point) { return { x: (point[0] - midLon) * scaleX, y: (point[1] - midLat) * scaleY }; }
    var rect = {
      left: (b.west - midLon) * scaleX, right: (b.east - midLon) * scaleX,
      bottom: (b.south - midLat) * scaleY, top: (b.north - midLat) * scaleY
    };
    var corners = [
      { x: rect.left, y: rect.bottom }, { x: rect.left, y: rect.top },
      { x: rect.right, y: rect.bottom }, { x: rect.right, y: rect.top }
    ];
    var edges = [
      [corners[0], corners[1]], [corners[1], corners[3]],
      [corners[3], corners[2]], [corners[2], corners[0]]
    ];
    var nearest = Infinity;
    features.forEach(function (feature) {
      var ring = feature.ring || [];
      if (!ring.length) return;
      if (feature.closed && corners.some(function (corner) {
        return pointInRing([corner.x / scaleX + midLon, corner.y / scaleY + midLat], ring);
      })) { nearest = 0; return; }
      var points = ring.map(project);
      for (var i = 0; i < points.length; i++) {
        var p = points[i];
        var dx = Math.max(rect.left - p.x, 0, p.x - rect.right);
        var dy = Math.max(rect.bottom - p.y, 0, p.y - rect.top);
        nearest = Math.min(nearest, Math.hypot(dx, dy));
        if (p.x >= rect.left && p.x <= rect.right && p.y >= rect.bottom && p.y <= rect.top) nearest = 0;
      }
      var segmentCount = feature.closed ? points.length : points.length - 1;
      for (i = 0; i < segmentCount; i++) {
        var a = points[i], c = points[(i + 1) % points.length];
        if (edges.some(function (edge) { return segmentIntersects(a, c, edge[0], edge[1]); })) {
          nearest = 0;
          break;
        }
        corners.forEach(function (corner) {
          nearest = Math.min(nearest, pointSegmentDistance(corner.x, corner.y, a.x, a.y, c.x, c.y));
        });
      }
    });
    return isFinite(nearest) ? nearest : null;
  }
  function summarizeTerrain(dem, b, waterDistance) {
    var grid = dem.grid, mean = 0, slopeTotal = 0, slopeCount = 0;
    var cell = boxKm(b), cellX = cell.w * 1000 / (NDEM - 1), cellY = cell.h * 1000 / (NDEM - 1);
    var stride = 3;
    for (var y = 0; y < NDEM; y += stride) for (var x = 0; x < NDEM; x += stride) {
      mean += grid[y * NDEM + x];
    }
    var sampleCount = Math.ceil(NDEM / stride) * Math.ceil(NDEM / stride);
    mean /= sampleCount;
    for (y = 1; y < NDEM - 1; y += stride) for (x = 1; x < NDEM - 1; x += stride) {
      var ix = y * NDEM + x;
      var gx = (grid[ix + 1] - grid[ix - 1]) / (2 * Math.max(1, cellX));
      var gy = (grid[ix + NDEM] - grid[ix - NDEM]) / (2 * Math.max(1, cellY));
      slopeTotal += Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI;
      slopeCount++;
    }
    var meanSlope = slopeCount ? slopeTotal / slopeCount : 0;
    parcelCivilCache = {
      dem: dem, bbox: b, meanElevation: mean, meanSlope: meanSlope, waterDistance: waterDistance
    };
    $('summarySlope').textContent = meanSlope.toFixed(2) + '°';
    var relief = Math.max(0.1, dem.max - dem.min);
    var elevationScore = clamp(35 + ((mean - dem.min) / relief) * 65, 0, 100);
    var slopeScore = clamp(100 - meanSlope * 8, 0, 100);
    var waterScore = waterDistance === null ? 50 : clamp(waterDistance / 100 * 100, 0, 100);
    var score = Math.round(elevationScore * 0.45 + slopeScore * 0.3 + waterScore * 0.25);
    $('mElevation').textContent = mean.toFixed(1) + ' m MSL' + (dem.source.indexOf('Synthetic') >= 0 ? ' · estimated' : '');
    $('mSlope').textContent = meanSlope.toFixed(1) + '° average';
    $('mScore').textContent = score;
    $('scoreProgress').style.strokeDashoffset = String(226.2 * (1 - score / 100));
    $('scoreProgress').style.stroke = score >= 70 ? 'var(--good)' : score >= 45 ? 'var(--warn)' : '#9a7446';
    $('scoreSummary').textContent = score >= 70 ? 'Higher resiliency' : score >= 45 ? 'Moderate resiliency' : 'Lower resiliency';
    $('scoreDetail').textContent = 'Terrain-based screening · ' + dem.source;
    $('mWater').textContent = waterDistance === null ? 'Mapped water data unavailable'
      : waterDistance < 1 ? 'At / within selected parcel'
        : waterDistance < 1000 ? Math.round(waterDistance) + ' m from parcel edge'
          : (waterDistance / 1000).toFixed(2) + ' km from parcel edge';
    var status = $('bufferStatus');
    status.classList.remove('caution', 'unavailable');
    if (waterDistance === null) {
      status.textContent = 'Unable to verify mapped water features';
      status.classList.add('unavailable');
    } else if (waterDistance > 50) {
      status.textContent = 'Clearance Compliant > 50m';
    } else {
      status.textContent = 'Caution: Within Statutory Buffer Zone';
      status.classList.add('caution');
    }
    updateParcelCivilAdvice();
    updateCatchmentSummary();
  }

  function lonLatAt(b, u, v) {
    return { lon: lerp(b.west, b.east, u), lat: lerp(b.north, b.south, v) };
  }
  function syntheticDEM(b) {
    var g = new Float32Array(NDEM * NDEM), i, j, min = Infinity, max = -Infinity;
    var base = 6 + (Math.abs(b.south) * 0.02 % 4);
    for (j = 0; j < NDEM; j++) for (i = 0; i < NDEM; i++) {
      var u = i / (NDEM - 1), v = j / (NDEM - 1);
      var h = base
        - 2.4 * Math.exp(-((u - 0.5) * (u - 0.5) / 0.12 + (v - 0.55) * (v - 0.55) / 0.16));
      g[j * NDEM + i] = h;
      if (h < min) min = h; if (h > max) max = h;
    }
    return finalizeDEM(g, 'synthetic');
  }
  function tileWindow(b, z) {
    var nw = lonLatToTile(b.west, b.north, z);
    var se = lonLatToTile(b.east, b.south, z);
    var x0 = Math.floor(Math.min(nw.x, se.x)), y0 = Math.floor(Math.min(nw.y, se.y));
    var x1 = Math.floor(Math.max(nw.x, se.x)), y1 = Math.floor(Math.max(nw.y, se.y));
    var cols = x1 - x0 + 1;
    var rows = y1 - y0 + 1;
    return { z: z, x0: x0, y0: y0, cols: cols, rows: rows, nw: nw, se: se };
  }

  function terrariumDecode(data, w, x, y) {
    var p = (y * w + x) * 4;
    if (data[p + 3] === 0) return NaN;
    var elevation = data[p] * 256.0 + data[p + 1] + data[p + 2] / 256.0 - 32768.0;
    return isFinite(elevation) && elevation >= -5 && elevation <= 9000 ? elevation : NaN;
  }
  function sampleTerrarium(data, w, h, px, py) {
    px = clamp(px, 0, w - 1);
    py = clamp(py, 0, h - 1);
    var x0 = Math.floor(px), y0 = Math.floor(py);
    var x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1);
    var fx = px - x0, fy = py - y0;
    var a = terrariumDecode(data, w, x0, y0);
    var b = terrariumDecode(data, w, x1, y0);
    var c = terrariumDecode(data, w, x0, y1);
    var d = terrariumDecode(data, w, x1, y1);
    var sum = 0, weightSum = 0, value, weight;
    value = a; weight = (1 - fx) * (1 - fy);
    if (isFinite(value) && weight > 0) { sum += value * weight; weightSum += weight; }
    value = b; weight = fx * (1 - fy);
    if (isFinite(value) && weight > 0) { sum += value * weight; weightSum += weight; }
    value = c; weight = (1 - fx) * fy;
    if (isFinite(value) && weight > 0) { sum += value * weight; weightSum += weight; }
    value = d; weight = fx * fy;
    if (isFinite(value) && weight > 0) { sum += value * weight; weightSum += weight; }
    if (weightSum > 0) return sum / weightSum;

    var centerX = Math.round(px), centerY = Math.round(py);
    for (var radius = 1; radius <= 4; radius++) {
      sum = 0; weightSum = 0;
      for (var oy = -radius; oy <= radius; oy++) for (var ox = -radius; ox <= radius; ox++) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== radius) continue;
        var sx = centerX + ox, sy = centerY + oy;
        if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
        value = terrariumDecode(data, w, sx, sy);
        if (!isFinite(value)) continue;
        weight = 1 / (ox * ox + oy * oy);
        sum += value * weight;
        weightSum += weight;
      }
      if (weightSum > 0) return sum / weightSum;
    }
    return NaN;
  }
  function repairInvalidDEMGrid(grid, size) {
    var count = size * size, distance = new Int32Array(count), queue = new Int32Array(count);
    distance.fill(-1);
    var head = 0, tail = 0;
    for (var i = 0; i < count; i++) {
      if (!isFinite(grid[i]) || grid[i] < -5 || grid[i] > 9000) continue;
      distance[i] = 0;
      queue[tail++] = i;
    }
    if (!tail) throw new Error('Terrarium DEM contains no valid elevation pixels');
    var seedCount = tail;
    while (head < tail) {
      var index = queue[head++], x = index % size, y = (index / size) | 0;
      for (var oy = -1; oy <= 1; oy++) for (var ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        var sx = x + ox, sy = y + oy;
        if (sx < 0 || sx >= size || sy < 0 || sy >= size) continue;
        var neighbor = sy * size + sx;
        if (distance[neighbor] >= 0) continue;
        distance[neighbor] = distance[index] + 1;
        queue[tail++] = neighbor;
      }
    }
    for (var q = seedCount; q < tail; q++) {
      index = queue[q];
      x = index % size; y = (index / size) | 0;
      var level = distance[index], sum = 0, samples = 0;
      for (oy = -1; oy <= 1; oy++) for (ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        sx = x + ox; sy = y + oy;
        if (sx < 0 || sx >= size || sy < 0 || sy >= size) continue;
        neighbor = sy * size + sx;
        if (distance[neighbor] !== level - 1) continue;
        sum += grid[neighbor];
        samples++;
      }
      if (!samples) throw new Error('Unable to interpolate invalid Terrarium DEM cells');
      grid[index] = sum / samples;
    }
    return grid;
  }
  async function fetchTerrarium(b, tileTimeoutMs) {
    var z = 14;
    var win = tileWindow(b, z);
    var urls = [];
    var y, x, i, j;
    for (y = win.y0; y < win.y0 + win.rows; y++) {
      for (x = win.x0; x < win.x0 + win.cols; x++) {
        urls.push('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/' + z + '/' + x + '/' + y + '.png');
      }
    }
    var canvas = await stitchTiles(urls, win.cols, win.rows, 256, null, true, tileTimeoutMs);
    var ctx = canvas.getContext('2d');
    var img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    var g = new Float32Array(NDEM * NDEM);
    for (j = 0; j < NDEM; j++) for (i = 0; i < NDEM; i++) {
      var ll = lonLatAt(b, i / (NDEM - 1), j / (NDEM - 1));
      var t = lonLatToTile(ll.lon, ll.lat, z);
      var px = (t.x - win.x0) * 256;
      var py = (t.y - win.y0) * 256;
      var elev = sampleTerrarium(img.data, canvas.width, canvas.height, px, py);
      g[j * NDEM + i] = elev;
    }
    repairInvalidDEMGrid(g, NDEM);
    return finalizeDEM(g, 'AWS Terrarium z14');
  }
  function bilateralSmoothGrid(grid, size) {
    var source = new Float32Array(grid), filtered = new Float32Array(grid.length);
    var rangeSigma = 3.5, rangeScale = 1 / (2 * rangeSigma * rangeSigma);
    for (var y = 0; y < size; y++) for (var x = 0; x < size; x++) {
      var index = y * size + x, center = source[index], sum = 0, weightSum = 0;
      for (var oy = -2; oy <= 2; oy++) for (var ox = -2; ox <= 2; ox++) {
        var sx = x + ox, sy = y + oy;
        if (sx < 0 || sx >= size || sy < 0 || sy >= size) continue;
        var sample = source[sy * size + sx], delta = sample - center;
        var spatial = Math.exp(-(ox * ox + oy * oy) / 4);
        var weight = spatial * Math.exp(-(delta * delta) * rangeScale);
        sum += sample * weight;
        weightSum += weight;
      }
      filtered[index] = sum / weightSum;
    }
    return filtered;
  }
  function finalizeDEM(g, source) {
    g = bilateralSmoothGrid(g, NDEM);
    var min = Infinity, max = -Infinity, i;
    for (i = 0; i < g.length; i++) {
      if (!isFinite(g[i])) throw new Error('DEM contains an invalid elevation after interpolation');
      if (g[i] < min) min = g[i];
      if (g[i] > max) max = g[i];
    }
    if (!isFinite(min) || !isFinite(max) || max - min < 0.05) throw new Error('empty terrarium');
    return { grid: g, min: min, max: max, source: source };
  }

  function sampleDEM(grid, u, v) {
    var x = clamp(u * (NDEM - 1), 0, NDEM - 1.001);
    var y = clamp(v * (NDEM - 1), 0, NDEM - 1.001);
    var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    var a = grid[iy * NDEM + ix], b = grid[iy * NDEM + ix + 1];
    var c = grid[(iy + 1) * NDEM + ix], d = grid[(iy + 1) * NDEM + ix + 1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  function worldToUV(x, z) {
    return { u: (x + HALF) / SIZE, v: (z + HALF) / SIZE };
  }
  function solveBasinPooling(dem, rainfallM, areaKmOverride, basinMask) {
    var n = NDEM, g = dem.grid, count = n * n;
    var mask = basinMask || dem.watershedMask || null;
    var filled = new Float32Array(count), visited = new Uint8Array(count);
    var heapIndices = new Int32Array(count), heapLevels = new Float32Array(count), heapSize = 0;
    var i, x, y, poppedIndex, poppedLevel;
    function push(index, level) {
      var at = heapSize++;
      while (at > 0) {
        var parent = (at - 1) >> 1;
        if (heapLevels[parent] <= level) break;
        heapIndices[at] = heapIndices[parent];
        heapLevels[at] = heapLevels[parent];
        at = parent;
      }
      heapIndices[at] = index;
      heapLevels[at] = level;
    }
    function pop() {
      poppedIndex = heapIndices[0];
      poppedLevel = heapLevels[0];
      var lastIndex = heapIndices[--heapSize], lastLevel = heapLevels[heapSize], at = 0;
      while (at * 2 + 1 < heapSize) {
        var child = at * 2 + 1;
        if (child + 1 < heapSize && heapLevels[child + 1] < heapLevels[child]) child++;
        if (heapLevels[child] >= lastLevel) break;
        heapIndices[at] = heapIndices[child];
        heapLevels[at] = heapLevels[child];
        at = child;
      }
      if (heapSize) {
        heapIndices[at] = lastIndex;
        heapLevels[at] = lastLevel;
      }
    }
    function seed(index) {
      if (visited[index] || (mask && !mask[index])) return;
      visited[index] = 1;
      filled[index] = g[index];
      push(index, g[index]);
    }
    if (mask) {
      for (y = 0; y < n; y++) for (x = 0; x < n; x++) {
        var boundaryIndex = y * n + x;
        if (!mask[boundaryIndex]) continue;
        if (!x || !mask[boundaryIndex - 1] || x === n - 1 || !mask[boundaryIndex + 1]
          || !y || !mask[boundaryIndex - n] || y === n - 1 || !mask[boundaryIndex + n]) {
          seed(boundaryIndex);
        }
      }
    } else {
      for (x = 0; x < n; x++) {
        seed(x);
        seed((n - 1) * n + x);
      }
      for (y = 1; y < n - 1; y++) {
        seed(y * n);
        seed(y * n + n - 1);
      }
    }
    var offsets = [-1, 1, -n, n];
    while (heapSize) {
      pop();
      var currentIndex = poppedIndex, currentLevel = poppedLevel;
      var cx = currentIndex % n, cy = (currentIndex / n) | 0;
      for (var k = 0; k < offsets.length; k++) {
        var neighbor = currentIndex + offsets[k];
        if ((k === 0 && cx === 0) || (k === 1 && cx === n - 1)
          || (k === 2 && cy === 0) || (k === 3 && cy === n - 1)
          || visited[neighbor] || (mask && !mask[neighbor])) continue;
        visited[neighbor] = 1;
        filled[neighbor] = Math.max(g[neighbor], currentLevel);
        push(neighbor, filled[neighbor]);
      }
    }

    var depression = new Float32Array(count), waterDepth = new Float32Array(count);
    var surface = new Float32Array(count);
    var areaKm = areaKmOverride !== undefined ? areaKmOverride
      : Scene.data ? Scene.data.km.area : bbox ? boxKm(bbox).area : 0;
    var cellArea = areaKm * 1e6 / count, basinCells = 0;
    for (i = 0; i < count; i++) {
      if (mask && !mask[i]) continue;
      basinCells++;
      depression[i] = Math.max(0, filled[i] - g[i]);
    }
    var volume = cellArea * basinCells * rainfallM;
    if (!count || volume <= 0) return { depth: waterDepth, surface: surface, depression: depression, volume: volume };
    var firstCell = 0;
    if (mask) {
      while (firstCell < count && !mask[firstCell]) firstCell++;
    }
    if (firstCell < 0) return { depth: waterDepth, surface: surface, depression: depression, volume: 0 };
    var low = g[firstCell], high = g[firstCell];
    for (i = firstCell + 1; i < count; i++) {
      if (mask && !mask[i]) continue;
      low = Math.min(low, g[i]);
      high = Math.max(high, g[i]);
    }
    high += rainfallM * basinCells;
    for (var iteration = 0; iteration < 32; iteration++) {
      var waterLevel = (low + high) / 2, required = 0;
      for (i = 0; i < count; i++) {
        if (!mask || mask[i]) required += Math.max(0, waterLevel - g[i]) * cellArea;
      }
      if (required < volume) low = waterLevel;
      else high = waterLevel;
    }
    waterLevel = (low + high) / 2;
    for (i = 0; i < count; i++) {
      if (mask && !mask[i]) continue;
      waterDepth[i] = Math.max(0, waterLevel - g[i]);
      if (waterDepth[i] > 0) surface[i] = waterLevel;
    }
    return { depth: waterDepth, surface: surface, depression: depression, volume: volume };
  }
  function computePool(dem, rainfallM, areaKmOverride, basinMask) {
    return solveBasinPooling(dem, rainfallM, areaKmOverride, basinMask);
  }
  function fillDEMDepressions(grid, n) {
    var count = n * n, filled = new Float32Array(count);
    var parent = new Int32Array(count), visited = new Uint8Array(count);
    var heapIndices = new Int32Array(count), heapLevels = new Float32Array(count), heapSize = 0;
    var poppedIndex, poppedLevel;
    parent.fill(-1);
    function push(index, level) {
      var at = heapSize++;
      while (at > 0) {
        var up = (at - 1) >> 1;
        if (heapLevels[up] <= level) break;
        heapIndices[at] = heapIndices[up];
        heapLevels[at] = heapLevels[up];
        at = up;
      }
      heapIndices[at] = index;
      heapLevels[at] = level;
    }
    function pop() {
      poppedIndex = heapIndices[0];
      poppedLevel = heapLevels[0];
      var lastIndex = heapIndices[--heapSize], lastLevel = heapLevels[heapSize], at = 0;
      while (at * 2 + 1 < heapSize) {
        var child = at * 2 + 1;
        if (child + 1 < heapSize && heapLevels[child + 1] < heapLevels[child]) child++;
        if (heapLevels[child] >= lastLevel) break;
        heapIndices[at] = heapIndices[child];
        heapLevels[at] = heapLevels[child];
        at = child;
      }
      if (heapSize) {
        heapIndices[at] = lastIndex;
        heapLevels[at] = lastLevel;
      }
    }
    function seed(index) {
      if (visited[index]) return;
      visited[index] = 1;
      filled[index] = grid[index];
      push(index, grid[index]);
    }
    for (var x = 0; x < n; x++) {
      seed(x);
      seed((n - 1) * n + x);
    }
    for (var y = 1; y < n - 1; y++) {
      seed(y * n);
      seed(y * n + n - 1);
    }
    while (heapSize) {
      pop();
      var currentX = poppedIndex % n, currentY = (poppedIndex / n) | 0;
      for (var oy = -1; oy <= 1; oy++) for (var ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        var sx = currentX + ox, sy = currentY + oy;
        if (sx < 0 || sx >= n || sy < 0 || sy >= n) continue;
        var neighbor = sy * n + sx;
        if (visited[neighbor]) continue;
        visited[neighbor] = 1;
        parent[neighbor] = poppedIndex;
        filled[neighbor] = Math.max(grid[neighbor], poppedLevel);
        push(neighbor, filled[neighbor]);
      }
    }
    return { grid: filled, parent: parent };
  }
  function computeTerrainAnalysis(dem, area) {
    var count = NDEM * NDEM, grid = dem.grid;
    var extent = boxKm(area);
    var cellX = extent.w * 1000 / (NDEM - 1);
    var cellY = extent.h * 1000 / (NDEM - 1);
    var slopeDegrees = new Float32Array(count);
    var downstream = new Int32Array(count);
    var accumulation = new Float32Array(count);
    var pendingUpstream = new Uint8Array(count), queue = new Int32Array(count);
    var isLandCell = new Uint8Array(count), seaExcluded = new Uint8Array(count);
    var coastDistanceCells = new Int32Array(count), coastQueue = new Int32Array(count);
    var slopeTotal = 0, maxAccumulation = 1, queueHead = 0, queueTail = 0;
    var diagonalDistance = Math.hypot(cellX, cellY);
    var conditioned = fillDEMDepressions(grid, NDEM);
    downstream.fill(-1);
    accumulation.fill(1);
    var coastHead = 0, coastTail = 0;
    var coastClearanceCells = Math.max(8, Math.ceil(150 / Math.min(cellX, cellY)));
    coastDistanceCells.fill(coastClearanceCells);
    for (var i = 0; i < count; i++) {
      isLandCell[i] = grid[i] > 1.5 ? 1 : 0;
      seaExcluded[i] = isLandCell[i] ? 0 : 1;
      if (grid[i] <= 1.0) {
        coastDistanceCells[i] = 0;
        coastQueue[coastTail++] = i;
      }
    }
    while (coastHead < coastTail) {
      var coastIndex = coastQueue[coastHead++], coastDistance = coastDistanceCells[coastIndex];
      if (coastDistance >= coastClearanceCells) continue;
      var coastX = coastIndex % NDEM, coastY = (coastIndex / NDEM) | 0;
      for (var coastOy = -1; coastOy <= 1; coastOy++) for (var coastOx = -1; coastOx <= 1; coastOx++) {
        if (!coastOx && !coastOy) continue;
        var coastSx = coastX + coastOx, coastSy = coastY + coastOy;
        if (coastSx < 0 || coastSx >= NDEM || coastSy < 0 || coastSy >= NDEM) continue;
        var coastNeighbor = coastSy * NDEM + coastSx;
        if (coastDistanceCells[coastNeighbor] <= coastDistance + 1) continue;
        coastDistanceCells[coastNeighbor] = coastDistance + 1;
        coastQueue[coastTail++] = coastNeighbor;
      }
    }
    for (var y = 0; y < NDEM; y++) for (var x = 0; x < NDEM; x++) {
      var index = y * NDEM + x;
      var left = y * NDEM + Math.max(0, x - 1);
      var right = y * NDEM + Math.min(NDEM - 1, x + 1);
      var up = Math.max(0, y - 1) * NDEM + x;
      var down = Math.min(NDEM - 1, y + 1) * NDEM + x;
      var dx = (grid[right] - grid[left]) / (Math.max(1, Math.min(NDEM - 1, x + 1) - Math.max(0, x - 1)) * cellX);
      var dy = (grid[down] - grid[up]) / (Math.max(1, Math.min(NDEM - 1, y + 1) - Math.max(0, y - 1)) * cellY);
      var slope = Math.atan(Math.hypot(dx, dy)) * 180 / Math.PI;
      slopeDegrees[index] = slope;
      slopeTotal += slope;
      var steepest = 0, receiver = -1;
      for (var oy = -1; oy <= 1; oy++) for (var ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        var sx = x + ox, sy = y + oy;
        if (sx < 0 || sx >= NDEM || sy < 0 || sy >= NDEM) continue;
        var neighbor = sy * NDEM + sx;
        var drop = conditioned.grid[index] - conditioned.grid[neighbor];
        if (drop <= 0) continue;
        var distance = ox && oy ? diagonalDistance : ox ? cellX : cellY;
        var gradient = drop / distance;
        if (gradient > steepest) { steepest = gradient; receiver = neighbor; }
      }
      if (receiver < 0) receiver = conditioned.parent[index];
      if (grid[index] <= 1.0 || (receiver >= 0 && grid[receiver] <= 1.0)) receiver = -1;
      downstream[index] = receiver;
      if (receiver >= 0) pendingUpstream[receiver]++;
    }
    for (var i = 0; i < count; i++) {
      if (!pendingUpstream[i]) queue[queueTail++] = i;
    }
    while (queueHead < queueTail) {
      var source = queue[queueHead++], target = downstream[source];
      if (accumulation[source] > maxAccumulation) maxAccumulation = accumulation[source];
      if (target >= 0) {
        accumulation[target] += accumulation[source];
        pendingUpstream[target]--;
        if (!pendingUpstream[target]) queue[queueTail++] = target;
      }
    }
    return {
      slopeDegrees: slopeDegrees,
      downstream: downstream,
      flowAccumulation: accumulation,
      elevationGrid: grid,
      isLandCell: isLandCell,
      seaExcluded: seaExcluded,
      coastDistanceCells: coastDistanceCells,
      coastClearanceCells: coastClearanceCells,
      cellAreaM2: cellX * cellY,
      maxAccumulation: maxAccumulation,
      meanSlope: slopeTotal / count
    };
  }

  function delineatePourPointWatershed(pourCellIndex, downstream, ndem) {
    var count = ndem * ndem, receiverCounts = new Uint8Array(count);
    var offsets = new Int32Array(count + 1), mask = new Uint8Array(count);
    var queue = new Int32Array(count), i, receiver;
    if (pourCellIndex < 0 || pourCellIndex >= count) return mask;
    for (i = 0; i < count; i++) {
      receiver = downstream[i];
      if (receiver >= 0 && receiver < count) receiverCounts[receiver]++;
    }
    for (i = 0; i < count; i++) offsets[i + 1] = offsets[i] + receiverCounts[i];
    var cursor = new Int32Array(offsets);
    var upstream = new Int32Array(offsets[count]);
    for (i = 0; i < count; i++) {
      receiver = downstream[i];
      if (receiver >= 0 && receiver < count) upstream[cursor[receiver]++] = i;
    }
    var head = 0, tail = 0;
    mask[pourCellIndex] = 1;
    queue[tail++] = pourCellIndex;
    while (head < tail) {
      var current = queue[head++];
      for (i = offsets[current]; i < offsets[current + 1]; i++) {
        var source = upstream[i];
        if (mask[source]) continue;
        mask[source] = 1;
        queue[tail++] = source;
      }
    }
    return mask;
  }

  function projectWatershedMask(mask, sourceArea, targetArea, ndem) {
    var n = ndem || NDEM, projected = new Uint8Array(n * n);
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      var point = lonLatAt(targetArea, x / (n - 1), y / (n - 1));
      if (point.lat < sourceArea.south || point.lat > sourceArea.north
        || point.lon < sourceArea.west || point.lon > sourceArea.east) continue;
      var sourceX = clamp(Math.round((point.lon - sourceArea.west)
        / (sourceArea.east - sourceArea.west) * (n - 1)), 0, n - 1);
      var sourceY = clamp(Math.round((sourceArea.north - point.lat)
        / (sourceArea.north - sourceArea.south) * (n - 1)), 0, n - 1);
      projected[y * n + x] = mask[sourceY * n + sourceX];
    }
    return projected;
  }

  function selectPourPointCell(analysis, area, point, ndem) {
    var n = ndem || NDEM, targetX = clamp(Math.round((point.lon - area.west)
      / (area.east - area.west) * (n - 1)), 0, n - 1);
    var targetY = clamp(Math.round((area.north - point.lat)
      / (area.north - area.south) * (n - 1)), 0, n - 1);
    var radius = Math.max(4, Math.round(n * 0.1));
    var minimumArea = 2.5e6, targetArea = 3e6, maximumArea = 15e6;
    var elevations = new Float32Array(analysis.elevationGrid);
    elevations.sort();
    var medianElevation = elevations[(elevations.length / 2) | 0];
    var bestIndex = targetY * n + targetX, bestFlow = -1, bestDistance = Infinity;
    var bestLocalBasin = -1, bestLocalBasinFlow = -1;
    function insideLowerHalf(index) { return analysis.elevationGrid[index] <= medianElevation; }
    function basinArea(index) { return analysis.flowAccumulation[index] * analysis.cellAreaM2; }
    for (var y = Math.max(1, targetY - radius); y <= Math.min(n - 2, targetY + radius); y++) {
      for (var x = Math.max(1, targetX - radius); x <= Math.min(n - 2, targetX + radius); x++) {
        var dx = x - targetX, dy = y - targetY;
        if (dx * dx + dy * dy > radius * radius) continue;
        var index = y * n + x, flow = analysis.flowAccumulation[index];
        var distance = dx * dx + dy * dy;
        if (flow > bestFlow || (flow === bestFlow && distance < bestDistance)) {
          bestIndex = index;
          bestFlow = flow;
          bestDistance = distance;
        }
        var areaM2 = basinArea(index);
        if (insideLowerHalf(index) && areaM2 >= minimumArea && areaM2 <= maximumArea
          && flow > bestLocalBasinFlow) {
          bestLocalBasin = index;
          bestLocalBasinFlow = flow;
        }
      }
    }
    if (bestLocalBasin >= 0) return bestLocalBasin;

    var downstreamIndex = bestIndex, pathFallback = -1;
    for (var step = 0; step < n * n && downstreamIndex >= 0; step++) {
      if (insideLowerHalf(downstreamIndex)) {
        var downstreamArea = basinArea(downstreamIndex);
        if (downstreamArea >= minimumArea && downstreamArea <= maximumArea) {
          if (pathFallback < 0) {
            pathFallback = downstreamIndex;
          }
          if (downstreamArea >= targetArea) return downstreamIndex;
        } else if (downstreamArea > maximumArea) {
          break;
        }
      }
      downstreamIndex = analysis.downstream[downstreamIndex];
    }
    if (pathFallback >= 0) return pathFallback;

    var bestInRange = -1, bestInRangeFlow = -1;
    var smallestOverLimit = -1, smallestOverLimitArea = Infinity;
    var largestLowerHalf = -1, largestLowerHalfFlow = -1;
    for (var y = 1; y < n - 1; y++) for (var x = 1; x < n - 1; x++) {
      var index = y * n + x;
      if (!insideLowerHalf(index)) continue;
      var candidateFlow = analysis.flowAccumulation[index], candidateArea = basinArea(index);
      if (candidateFlow > largestLowerHalfFlow) {
        largestLowerHalf = index;
        largestLowerHalfFlow = candidateFlow;
      }
      if (candidateArea >= minimumArea && candidateArea <= maximumArea
        && candidateFlow > bestInRangeFlow) {
        bestInRange = index;
        bestInRangeFlow = candidateFlow;
      } else if (candidateArea > maximumArea && candidateArea < smallestOverLimitArea) {
        smallestOverLimit = index;
        smallestOverLimitArea = candidateArea;
      }
    }
    if (bestInRange >= 0) return bestInRange;
    if (smallestOverLimit >= 0) return smallestOverLimit;
    return largestLowerHalf >= 0 ? largestLowerHalf : bestIndex;
  }

  function watershedPolygonFromMask(mask, ndem, area) {
    var n = ndem, vertexWidth = n + 1, vertexCount = vertexWidth * vertexWidth;
    var maxEdges = mask.length * 4, from = new Int32Array(maxEdges), to = new Int32Array(maxEdges);
    var direction = new Uint8Array(maxEdges), nextEdge = new Int32Array(maxEdges);
    var firstEdge = new Int32Array(vertexCount), used = new Uint8Array(maxEdges);
    firstEdge.fill(-1);
    var edgeCount = 0;
    function addEdge(ax, ay, bx, by, dir) {
      var start = ay * vertexWidth + ax, end = by * vertexWidth + bx;
      from[edgeCount] = start;
      to[edgeCount] = end;
      direction[edgeCount] = dir;
      nextEdge[edgeCount] = firstEdge[start];
      firstEdge[start] = edgeCount++;
    }
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      var index = y * n + x;
      if (!mask[index]) continue;
      if (!y || !mask[index - n]) addEdge(x, y, x + 1, y, 0);
      if (x === n - 1 || !mask[index + 1]) addEdge(x + 1, y, x + 1, y + 1, 1);
      if (y === n - 1 || !mask[index + n]) addEdge(x + 1, y + 1, x, y + 1, 2);
      if (!x || !mask[index - 1]) addEdge(x, y + 1, x, y, 3);
    }
    var largestRing = null, largestArea = 0;
    function gridPoint(vertex) {
      return { x: vertex % vertexWidth, y: (vertex / vertexWidth) | 0 };
    }
    function chooseNext(vertex, incoming) {
      var priorities = [(incoming + 1) & 3, incoming, (incoming + 3) & 3, (incoming + 2) & 3];
      for (var p = 0; p < priorities.length; p++) {
        for (var edge = firstEdge[vertex]; edge >= 0; edge = nextEdge[edge]) {
          if (!used[edge] && direction[edge] === priorities[p]) return edge;
        }
      }
      return -1;
    }
    for (var startEdge = 0; startEdge < edgeCount; startEdge++) {
      if (used[startEdge]) continue;
      var ring = [], edgeIndex = startEdge, startVertex = from[startEdge], guard = 0;
      while (edgeIndex >= 0 && !used[edgeIndex] && guard++ <= edgeCount) {
        used[edgeIndex] = 1;
        ring.push(gridPoint(from[edgeIndex]));
        var endVertex = to[edgeIndex];
        if (endVertex === startVertex) break;
        edgeIndex = chooseNext(endVertex, direction[edgeIndex]);
      }
      if (ring.length < 4 || to[edgeIndex] !== startVertex) continue;
      var signedArea = 0;
      for (var r = 0; r < ring.length; r++) {
        var next = ring[(r + 1) % ring.length];
        signedArea += ring[r].x * next.y - next.x * ring[r].y;
      }
      if (Math.abs(signedArea) > largestArea) {
        largestArea = Math.abs(signedArea);
        largestRing = ring;
      }
    }
    if (!largestRing) return null;
    var stride = Math.max(1, Math.ceil(largestRing.length / 700)), sampled = [];
    for (var i = 0; i < largestRing.length; i += stride) sampled.push(largestRing[i]);
    if (sampled.length < 4) sampled = largestRing;
    var smoothed = [];
    for (i = 0; i < sampled.length; i++) {
      var a = sampled[i], b = sampled[(i + 1) % sampled.length];
      smoothed.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      smoothed.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    var coordinates = smoothed.map(function (point) {
      var u = clamp((point.x - 0.5) / (n - 1), 0, 1);
      var v = clamp((point.y - 0.5) / (n - 1), 0, 1);
      return [lerp(area.west, area.east, u), lerp(area.north, area.south, v)];
    });
    coordinates.push(coordinates[0].slice());
    return { type: 'Polygon', coordinates: [coordinates] };
  }

  /* ---------- 3D scene ---------- */
  var Scene = {
    ready: false,
    renderer: null,
    scene: null,
    model: null,
    camera: null,
    controls: null,
    terrain: null,
    water: null,
    streamLines: null,
    permanentWater: [],
    roadLines: [],
    buildings: [],
    data: null,
    yScale: 0.5,
    waterDepth: null,
    waterSurface: null,
    depressionDepth: null,
    accessPool: null,
    analysis: null,
    sitingCandidates: [],
    sitingGroup: null,
    sitingLabels: [],
    selectedSite: null,
    pendingSiteIndex: null,
    pickingBound: false,
    harvestableRunoff: 0,
    anim: 0,
    starfield: null,
    resolveFirstRender: null,
    autoOrbit: false,
    camTween: null,
    recording: false
  };

  function findSitingCandidates(pool) {
    var data = Scene.data, analysis = Scene.analysis;
    var count = NDEM * NDEM, buildings = data.buildings || [], waters = data.waterBodies || [];
    var buildingMask = rasterizeFeatures(buildings.map(function (building) {
      return { ring: building.ring };
    }), data.bbox, function () { return true; });
    var tankMask = rasterizeFeatures(waters, data.bbox, function (feature) {
      var tags = feature.tags || {};
      return feature.closed && (tags.water === 'pond' || tags.water === 'reservoir'
        || tags.landuse === 'reservoir');
    });
    var flowValues = new Float32Array(count), flowCount = 0;
    var channelMask = new Uint8Array(count), channelConnectionMask = new Uint8Array(count);
    var maxPoolDepth = 0;
    for (var i = 0; i < count; i++) {
      if (analysis.isLandCell[i]) maxPoolDepth = Math.max(maxPoolDepth, pool.depth[i]);
      if (analysis.watershedMask[i] && analysis.isLandCell[i] && i % NDEM > 3 && i % NDEM < NDEM - 4
        && (i / NDEM | 0) > 3 && (i / NDEM | 0) < NDEM - 4) {
        flowValues[flowCount++] = analysis.flowAccumulation[i];
      }
    }
    flowValues = flowValues.subarray(0, flowCount);
    flowValues.sort();
    var flowThreshold = Math.max(480, flowValues[Math.floor((flowValues.length - 1) * 0.9)] || 0);
    for (i = 0; i < count; i++) {
      if (analysis.watershedMask[i] && analysis.isLandCell[i]
        && analysis.flowAccumulation[i] >= flowThreshold) channelMask[i] = 1;
    }
    for (i = 0; i < count; i++) {
      if (!channelMask[i]) continue;
      var current = i;
      for (var step = 0; step < 12 && current >= 0 && analysis.watershedMask[current]
        && analysis.isLandCell[current]; step++) {
        var channelX = current % NDEM, channelY = (current / NDEM) | 0;
        for (var oy = -1; oy <= 1; oy++) for (var ox = -1; ox <= 1; ox++) {
          var sx = channelX + ox, sy = channelY + oy;
          if (sx >= 0 && sx < NDEM && sy >= 0 && sy < NDEM) {
            var neighborIndex = sy * NDEM + sx;
            if (analysis.watershedMask[neighborIndex] && analysis.isLandCell[neighborIndex]) {
              channelConnectionMask[neighborIndex] = 1;
            }
          }
        }
        current = analysis.downstream[current];
      }
    }
    function nearbyBuildingCount(x, y) {
      var nearby = 0;
      for (var oy = -3; oy <= 3; oy++) for (var ox = -3; ox <= 3; ox++) {
        if (ox * ox + oy * oy > 10) continue;
        var sx = x + ox, sy = y + oy;
        if (sx >= 0 && sx < NDEM && sy >= 0 && sy < NDEM && buildingMask[sy * NDEM + sx]) nearby++;
      }
      return nearby;
    }
    function nearbyConnectedDepression(x, y) {
      for (var oy = -2; oy <= 2; oy++) for (var ox = -2; ox <= 2; ox++) {
        var sx = x + ox, sy = y + oy;
        if (sx < 0 || sx >= NDEM || sy < 0 || sy >= NDEM) continue;
        var index = sy * NDEM + sx;
        if (analysis.slopeDegrees[index] < 2 && pool.depression[index] >= 0.03
          && channelConnectionMask[index]) return true;
      }
      return false;
    }
    function tankBoundaryAt(x, y) {
      var ll = lonLatAt(data.bbox, x / (NDEM - 1), y / (NDEM - 1));
      for (var w = 0; w < waters.length; w++) {
        var feature = waters[w], tags = feature.tags || {};
        if (feature.closed && (tags.water === 'pond' || tags.water === 'reservoir'
          || tags.landuse === 'reservoir') && pointInRing([ll.lon, ll.lat], feature.ring)) {
          return feature.ring;
        }
      }
      return null;
    }
    var atlasSeries = soilTelemetry && soilTelemetry.soilSeries;
    var highPermeability = !!(soilTelemetry && (
      soilTelemetry.infiltrationMmHr >= 20
      || (soilTelemetry.sandPct >= 55 && soilTelemetry.clayPct <= 25)
      || (atlasSeries && (atlasSeries.permeabilityClass === 'Rapid'
        || atlasSeries.permeabilityClass === 'Very rapid'))
    ));
    var ranked = [];
    for (var y = 4; y < NDEM - 4; y++) for (var x = 4; x < NDEM - 4; x++) {
      var index = y * NDEM + x, depth = pool.depth[index];
      if (!analysis.watershedMask[index] || !analysis.isLandCell[index]
        || data.dem.grid[index] <= 2.5
        || analysis.coastDistanceCells[index] < analysis.coastClearanceCells
        || buildingMask[index]) continue;
      var flow = analysis.flowAccumulation[index];
      var slope = analysis.slopeDegrees[index], depression = pool.depression[index];
      var highFlow = !!channelMask[index], nearbyBuildings = nearbyBuildingCount(x, y);
      var typeKey = null;
      if (tankMask[index]) typeKey = 'tank';
      else if (highFlow && slope >= 2 && slope <= 8.5) typeKey = 'check';
      else if (slope < 2 && depression >= 0.03 && channelConnectionMask[index]) typeKey = 'pond';
      else if (highFlow && (nearbyBuildings > 0 || highPermeability)
        && !nearbyConnectedDepression(x, y)) typeKey = 'recharge';
      if (!typeKey) continue;
      var flowScore = Math.log1p(flow) / Math.log1p(analysis.maxAccumulation);
      var poolScore = maxPoolDepth > 0 ? Math.min(1, depth / maxPoolDepth) : 0;
      var soilAdjustment = 0;
      if (soilTelemetry) {
        if (typeKey === 'pond' || typeKey === 'recharge') {
          soilAdjustment = clamp((soilTelemetry.sandPct - soilTelemetry.clayPct) * 0.1
            + (soilTelemetry.infiltrationMmHr - 12) * 0.18, -8, 8);
        } else {
          soilAdjustment = clamp((soilTelemetry.clayPct - soilTelemetry.sandPct) * 0.1
            + (18 - soilTelemetry.infiltrationMmHr) * 0.18, -8, 8);
        }
        if (atlasSeries && atlasSeries.permeabilityClass === 'Slow'
          && atlasSeries.waterHoldingCapacity === 'High') {
          soilAdjustment += typeKey === 'check' || typeKey === 'tank' ? 6 : -4;
        } else if (atlasSeries && (atlasSeries.permeabilityClass === 'Rapid'
          || atlasSeries.permeabilityClass === 'Very rapid')) {
          soilAdjustment += typeKey === 'pond' || typeKey === 'recharge' ? 6 : -4;
        }
      }
      var score = clamp(70 * flowScore + 30 * poolScore + soilAdjustment, 0, 100);
      var catchmentAreaM2 = flow * analysis.cellAreaM2;
      var storageVolumeM3 = catchmentAreaM2 * (rainfallCm / 100) * 0.3;
      var estimatedCostLakhs = estimateStructureCostLakhs(typeKey, storageVolumeM3);
      var latLon = lonLatAt(data.bbox, x / (NDEM - 1), y / (NDEM - 1));
      ranked.push({
        index: index, gridX: x, gridY: y, typeKey: typeKey, type: structureLabel(typeKey), score: score,
        flowCells: flow, slopeDeg: slope, poolDepthM: depth,
        catchmentAreaHa: catchmentAreaM2 / 10000,
        storageVolumeM3: storageVolumeM3,
        estimatedCostLakhs: estimatedCostLakhs,
        costPerM3: storageVolumeM3 > 0 ? estimatedCostLakhs * 100000 / storageVolumeM3 : 0,
        lat: latLon.lat, lon: latLon.lon,
        elevation: data.dem.grid[index],
        x: x / (NDEM - 1) * SIZE - HALF, z: y / (NDEM - 1) * SIZE - HALF,
        tankBoundary: typeKey === 'tank' ? tankBoundaryAt(x, y) : null
      });
    }
    ranked.sort(function (a, b) { return b.score - a.score; });
    var selected = [];
    ranked.forEach(function (candidate) {
      if (selected.length >= 5) return;
      var separated = selected.every(function (other) {
        var dx = candidate.gridX - other.gridX, dy = candidate.gridY - other.gridY;
        return dx * dx + dy * dy >= 49;
      });
      if (separated) {
        candidate.rank = selected.length + 1;
        selected.push(candidate);
      }
    });
    return selected;
  }

  var structureCostFormulas = {
    check: { base: 4.5, per50000: 2.2, min: 4.5, max: 16 },
    pond: { base: 2.5, per50000: 1.8, min: 2.5, max: 12 },
    recharge: { base: 1.2, per50000: 0.6, min: 1, max: 3.5 },
    tank: { base: 2, per50000: 1.5, min: 2, max: 10 }
  };
  function estimateStructureCostLakhs(typeKey, storageVolumeM3) {
    var formula = structureCostFormulas[typeKey];
    if (!formula) throw new Error('Unsupported structure type for cost estimate: ' + typeKey);
    return clamp(formula.base + (storageVolumeM3 / 50000) * formula.per50000,
      formula.min, formula.max);
  }

  function optimizeBudgetAllocation(sites, budgetLakhs) {
    if (!Array.isArray(sites)) throw new TypeError('Budget optimization requires a site list');
    var budget = Number(budgetLakhs);
    if (!isFinite(budget) || budget < 0) throw new RangeError('Available budget must be a non-negative number');
    var states = [{ cost: 0, capture: 0, sites: [] }];
    sites.forEach(function (site) {
      if (!site) throw new TypeError('Budget optimization received an invalid site');
      var cost = Number(site.estimatedCostLakhs);
      var capture = Number(site.storageVolumeM3);
      if (!isFinite(cost) || cost < 0 || !isFinite(capture) || capture < 0) {
        throw new RangeError('Budget optimization requires finite site cost and storage estimates');
      }
      var priorStates = states.slice();
      priorStates.forEach(function (state) {
        if (state.cost + cost > budget + 1e-9) return;
        var overlaps = state.sites.some(function (selected) {
          if (typeof selected.index === 'number' && typeof site.index === 'number'
            && selected.index === site.index) return true;
          if (typeof selected.gridX === 'number' && typeof selected.gridY === 'number'
            && typeof site.gridX === 'number' && typeof site.gridY === 'number') {
            var dx = selected.gridX - site.gridX, dy = selected.gridY - site.gridY;
            return dx * dx + dy * dy < 49;
          }
          return false;
        });
        if (overlaps) return;
        states.push({
          cost: state.cost + cost,
          capture: state.capture + capture,
          sites: state.sites.concat(site)
        });
      });
    });
    var best = states[0];
    states.forEach(function (state) {
      if (state.capture > best.capture
        || (state.capture === best.capture && state.cost < best.cost)) best = state;
    });
    return {
      sites: best.sites.slice(),
      totalCostLakhs: best.cost,
      totalCaptureM3: best.capture,
      budgetLakhs: budget
    };
  }

  function updateSitingRecommendations(pool) {
    var selectedRank = Scene.selectedSite ? Scene.selectedSite.rank : 1;
    Scene.sitingCandidates = findSitingCandidates(pool);
    Scene.sitingCandidates.forEach(function (site, index) { site.rank = index + 1; });
    updateSiteList(Scene.sitingCandidates);
    updateFieldSiteOptions();
    addSitingMarkers(Scene.sitingCandidates);
    Scene.harvestableRunoff = pool.volume * 0.3;
    updateCatchmentSummary();
    if (Scene.sitingCandidates.length) {
      selectRecommendedSite(Math.min(selectedRank - 1, Scene.sitingCandidates.length - 1));
    }
    else {
      Scene.selectedSite = null;
      $('siteInspection').classList.add('hidden');
      $('hint').classList.remove('hidden');
    }
  }
