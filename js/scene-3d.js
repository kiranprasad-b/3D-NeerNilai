'use strict';

  function elevY(h) {
    return (h - Scene.data.dem.min) * Scene.yScale;
  }
  function elevAtWorld(x, z) {
    var uv = worldToUV(x, z);
    return sampleDEM(Scene.data.dem.grid, uv.u, uv.v);
  }
  function depthAtWorld(x, z) {
    if (!Scene.waterDepth) return 0;
    var uv = worldToUV(x, z);
    return sampleDEM(Scene.waterDepth, uv.u, uv.v);
  }
  function lonLatToWorld(lon, lat, b) {
    var x = ((lon - b.west) / (b.east - b.west) - 0.5) * SIZE;
    var z = -((lat - b.south) / (b.north - b.south) - 0.5) * SIZE;
    return { x: x, z: z };
  }
  function waterBodyAt(x, z) {
    var features = Scene.data && Scene.data.waterBodies || [];
    if (!features.length) return null;
    var ll = lonLatAt(Scene.data.bbox, (x + HALF) / SIZE, (z + HALF) / SIZE);
    var cosLat = Math.cos(ll.lat * Math.PI / 180);
    for (var f = 0; f < features.length; f++) {
      var ring = features[f].ring, inside = false, nearest = Infinity;
      if (features[f].closed) {
        for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
          if (((yi > ll.lat) !== (yj > ll.lat))
            && ll.lon < (xj - xi) * (ll.lat - yi) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) return features[f];
      }
      for (i = 0; i < ring.length - 1; i++) {
        var ax = (ring[i][0] - ll.lon) * 111320 * cosLat;
        var ay = (ring[i][1] - ll.lat) * 111320;
        var bx = (ring[i + 1][0] - ll.lon) * 111320 * cosLat;
        var by = (ring[i + 1][1] - ll.lat) * 111320;
        var dx = bx - ax, dy = by - ay;
        var t = clamp(-(ax * dx + ay * dy) / Math.max(1e-8, dx * dx + dy * dy), 0, 1);
        nearest = Math.min(nearest, Math.hypot(ax + t * dx, ay + t * dy));
      }
      if (nearest <= 25) return features[f];
    }
    return null;
  }
  function terrainSinkAt(x, z) {
    if (!Scene.data || !Scene.data.dem) return null;
    var grid = Scene.data.dem.grid, uv = worldToUV(x, z);
    var ix = clamp(Math.round(uv.u * (NDEM - 1)), 5, NDEM - 6);
    var iy = clamp(Math.round(uv.v * (NDEM - 1)), 5, NDEM - 6);
    var idx = iy * NDEM + ix, h = grid[idx];
    var size = boxKm(Scene.data.bbox);
    var cellX = size.w * 1000 / (NDEM - 1), cellZ = size.h * 1000 / (NDEM - 1);
    var gx = (grid[idx + 1] - grid[idx - 1]) / (2 * Math.max(1, cellX));
    var gz = (grid[idx + NDEM] - grid[idx - NDEM]) / (2 * Math.max(1, cellZ));
    var slope = Math.hypot(gx, gz), outer = [];
    var filledDepth = Scene.depressionDepth
      ? sampleDEM(Scene.depressionDepth, uv.u, uv.v) : 0;
    if (filledDepth >= 0.05) return { depth: filledDepth, slope: slope };
    for (var oy = -5; oy <= 5; oy++) for (var ox = -5; ox <= 5; ox++) {
      var r2 = ox * ox + oy * oy;
      if (r2 < 9 || r2 > 25) continue;
      outer.push(grid[(iy + oy) * NDEM + ix + ox]);
    }
    outer.sort(function (a, b) { return a - b; });
    var rim = outer.length ? outer[(outer.length / 2) | 0] : h;
    var depression = Math.max(0, rim - h);
    return depression >= 0.35 && slope <= 0.04
      ? { depth: depression, slope: slope }
      : null;
  }
  function nearDrainageChannel(x, z) {
    if (waterBodyAt(x, z)) return true;
    if (!Scene.depressionDepth) return false;
    var uv = worldToUV(x, z), centerX = Math.round(uv.u * (NDEM - 1));
    var centerY = Math.round(uv.v * (NDEM - 1));
    for (var oy = -2; oy <= 2; oy++) for (var ox = -2; ox <= 2; ox++) {
      var sx = centerX + ox, sy = centerY + oy;
      if (sx < 0 || sx >= NDEM || sy < 0 || sy >= NDEM) continue;
      if (Scene.depressionDepth[sy * NDEM + sx] > 0.05) return true;
    }
    return false;
  }

  function initRenderer() {
    if (Scene.renderer) return;
    var view = $('view');
    var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setClearColor(0x08131e, 0);
    renderer.autoClear = true;
    view.appendChild(renderer.domElement);
    Scene.renderer = renderer;
    Scene.comp = document.createElement('canvas');
    Scene.comp.width = 1920;
    Scene.comp.height = 1080;
    Scene.hud = Scene.comp.getContext('2d');
    window.addEventListener('resize', function () {
      if (!Scene.camera) return;
      Scene.camera.aspect = window.innerWidth / window.innerHeight;
      Scene.camera.updateProjectionMatrix();
      Scene.renderer.setSize(window.innerWidth, window.innerHeight);
    });
  }

  function clearScene() {
    if (!Scene.scene) return;
    if (Scene.streamLines) {
      Scene.streamLines.geometry.dispose();
      Scene.streamLines.material.dispose();
      Scene.streamLines = null;
    }
    if (Scene.sitingGroup) {
      Scene.sitingGroup.traverse(function (object) {
        if (object.geometry) object.geometry.dispose();
        if (object.material) object.material.dispose();
      });
    }
    while (Scene.scene.children.length) Scene.scene.remove(Scene.scene.children[0]);
    Scene.buildings = [];
    Scene.roadLines = [];
    Scene.accessPool = null;
    pinXZ = null;
    pinBuilding = false;
    Scene.starfield = null;
    Scene.sitingGroup = null;
    Scene.sitingMarkers = [];
    Scene.sitingLabels = [];
    $('labels').innerHTML = '';
  }

  function addStarfield() {
    var count = 2800, positions = new Float32Array(count * 3);
    var colors = new Float32Array(count * 3), sizes = new Float32Array(count);
    var cream = new THREE.Color('#f5f0e6'), ice = new THREE.Color('#a3c1d4');
    for (var i = 0; i < count; i++) {
      var z = Math.random() * 2 - 1, angle = Math.random() * Math.PI * 2;
      var ring = Math.sqrt(1 - z * z), radius = 400 + Math.random() * 200;
      positions[i * 3] = Math.cos(angle) * ring * radius;
      positions[i * 3 + 1] = z * radius;
      positions[i * 3 + 2] = Math.sin(angle) * ring * radius;
      var tint = Math.random() < 0.62 ? cream : ice;
      colors[i * 3] = tint.r; colors[i * 3 + 1] = tint.g; colors[i * 3 + 2] = tint.b;
      sizes[i] = 0.4 + Math.random() * 1.4;
    }
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    var material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: [
        'attribute vec3 aColor;',
        'attribute float aSize;',
        'uniform float uTime;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'void main() {',
        '  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);',
        '  float twinkle = 0.62 + 0.38 * sin(uTime * 1.4 + position.x * 0.071 + position.y * 0.053);',
        '  vColor = aColor;',
        '  vAlpha = twinkle * (1.0 - smoothstep(450.0, 600.0, length(position)));',
        '  gl_PointSize = clamp(aSize * (280.0 / -mvPosition.z), 0.5, 5.0);',
        '  gl_Position = projectionMatrix * mvPosition;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'void main() {',
        '  float d = length(gl_PointCoord - vec2(0.5));',
        '  float glow = 1.0 - smoothstep(0.12, 0.5, d);',
        '  gl_FragColor = vec4(vColor, glow * vAlpha * 0.78);',
        '}'
      ].join('\n')
    });
    Scene.starfield = new THREE.Points(geometry, material);
    Scene.starfield.frustumCulled = false;
    Scene.scene.add(Scene.starfield);
  }

  function buildSlab(dem) {
    var segs = NDEM - 1, pos = [], bPts = [], s, y0, y1;
    var skirtBottomY = Math.min(FLOOR_Y, elevY(dem.min) - 25);
    function edge(get) {
      for (s = 0; s < segs; s++) {
        var a = get(s / segs), b = get((s + 1) / segs);
        y0 = elevY(sampleDEM(dem.grid, a.u, a.v));
        y1 = elevY(sampleDEM(dem.grid, b.u, b.v));
        var x0 = a.u * SIZE - HALF, z0 = a.v * SIZE - HALF;
        var x1 = b.u * SIZE - HALF, z1 = b.v * SIZE - HALF;
        pos.push(
          x0, y0, z0, x1, y1, z1, x1, skirtBottomY, z1,
          x0, y0, z0, x1, skirtBottomY, z1, x0, skirtBottomY, z0
        );
        if (s === 0) bPts.push(new THREE.Vector3(x0, y0 + 0.05, z0));
        bPts.push(new THREE.Vector3(x1, y1 + 0.05, z1));
      }
    }
    edge(function (t) { return { u: t, v: 0 }; });
    edge(function (t) { return { u: 1, v: t }; });
    edge(function (t) { return { u: 1 - t, v: 1 }; });
    edge(function (t) { return { u: 0, v: 1 - t }; });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    var mat = new THREE.MeshStandardMaterial({ color: 0x111625, roughness: 0.94, metalness: 0.02, flatShading: false });
    Scene.model.add(new THREE.Mesh(geo, mat));
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), mat);
    floor.rotation.x = -Math.PI / 2; floor.position.y = skirtBottomY;
    Scene.model.add(floor);
    var rim = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(bPts),
      new THREE.LineBasicMaterial({ color: 0x78cce0, transparent: true, opacity: 0.88, depthTest: false })
    );
    rim.renderOrder = 10;
    rim.frustumCulled = false;
    Scene.model.add(rim);
  }

  function buildTerrain(data) {
    var geo = new THREE.PlaneGeometry(SIZE, SIZE, NDEM - 1, NDEM - 1);
    geo.rotateX(-Math.PI / 2);
    var pos = geo.attributes.position, i;
    var colors = new Float32Array(pos.count * 3);
    for (i = 0; i < pos.count; i++) {
      var x = pos.getX(i), z = pos.getZ(i);
      var h = elevAtWorld(x, z);
      pos.setY(i, elevY(h));
      if (h <= 0.5) {
        colors[i * 3] = 0.18;
        colors[i * 3 + 1] = 0.39;
        colors[i * 3 + 2] = 0.54;
      } else {
        var tone = data.watershedMask && !data.watershedMask[i] ? 0.78 : 1;
        colors[i * 3] = tone;
        colors[i * 3 + 1] = tone * 0.98;
        colors[i * 3 + 2] = tone * 0.96;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    var imageryMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, vertexColors: true, roughness: 0.96, metalness: 0.0, flatShading: false
    });
    if (data.imagery.canvas) {
      var tex = new THREE.CanvasTexture(data.imagery.canvas);
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearFilter;
      imageryMat.map = tex;
      imageryMat.needsUpdate = true;
    }
    Scene.terrain = new THREE.Mesh(geo, imageryMat);
    Scene.model.add(Scene.terrain);
  }

  function buildWatershedBoundary() {
    var geometry = Scene.data.watershedPolygon, ring = geometry && geometry.coordinates[0];
    if (!ring || ring.length < 4) return;
    var points = ring.map(function (coordinate) {
      var world = lonLatToWorld(coordinate[0], coordinate[1], Scene.data.bbox);
      var uv = worldToUV(world.x, world.z);
      return new THREE.Vector3(world.x, elevY(sampleDEM(Scene.data.dem.grid, uv.u, uv.v)) + 0.18, world.z);
    });
    var glowPoints = points.map(function (point) {
      return new THREE.Vector3(point.x, point.y - 0.08, point.z);
    });
    var glow = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(glowPoints),
      new THREE.LineBasicMaterial({
        color: 0xc084fc, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false
      })
    );
    glow.renderOrder = 8;
    glow.frustumCulled = false;
    var line = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({
        color: 0xa855f7, transparent: true, opacity: 0.98, depthTest: false, depthWrite: false
      })
    );
    line.renderOrder = 9;
    line.frustumCulled = false;
    Scene.model.add(glow, line);
  }

  function buildDrainageStreams() {
    var positions = new Float32Array(Scene.analysis.downstream.length * 6);
    var positionCount = 0, grid = Scene.data.dem.grid;
    for (var index = 0; index < Scene.analysis.downstream.length; index++) {
      var downstream = Scene.analysis.downstream[index];
      if (!Scene.analysis.watershedMask[index] || Scene.analysis.flowAccumulation[index] < 480
        || downstream < 0 || !Scene.analysis.watershedMask[downstream]
        || !Scene.analysis.isLandCell[index] || !Scene.analysis.isLandCell[downstream]
        || grid[index] <= 1.0 || grid[downstream] <= 1.0) continue;
      var x = index % NDEM, y = (index / NDEM) | 0;
      var nextX = downstream % NDEM, nextY = (downstream / NDEM) | 0;
      positions[positionCount++] = x / (NDEM - 1) * SIZE - HALF;
      positions[positionCount++] = elevY(grid[index] + 0.4);
      positions[positionCount++] = y / (NDEM - 1) * SIZE - HALF;
      positions[positionCount++] = nextX / (NDEM - 1) * SIZE - HALF;
      positions[positionCount++] = elevY(grid[downstream] + 0.4);
      positions[positionCount++] = nextY / (NDEM - 1) * SIZE - HALF;
    }
    if (!positionCount) return;
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, positionCount), 3));
    Scene.streamLines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      color: 0x38bdf8, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false
    }));
    Scene.streamLines.renderOrder = 8;
    Scene.streamLines.frustumCulled = false;
    Scene.model.add(Scene.streamLines);
  }

  function buildWater() {
    var waterExtent = Math.max(0, SIZE - 0.3);
    var geo = new THREE.PlaneGeometry(waterExtent, waterExtent, NDEM - 1, NDEM - 1);
    geo.rotateX(-Math.PI / 2);
    var mat = new THREE.MeshPhysicalMaterial({
      color: 0xa3c1d4, emissive: 0x243b4a, emissiveIntensity: 0.35,
      transparent: true, opacity: 0.8, roughness: 0.06,
      metalness: 0.08, clearcoat: 0.65, clearcoatRoughness: 0.1,
      depthWrite: false, side: THREE.DoubleSide
    });
    Scene.water = new THREE.Mesh(geo, mat);
    Scene.water.renderOrder = 2;
    Scene.model.add(Scene.water);
  }
  function clipRingToTerrain(ring) {
    var points = ring.slice();
    if (points.length > 1
      && Math.hypot(points[0].x - points[points.length - 1].x,
        points[0].z - points[points.length - 1].z) < 1e-8) points.pop();
    function clip(inside, intersect) {
      if (!points.length) return;
      var input = points, output = [], previous = input[input.length - 1];
      var previousInside = inside(previous);
      for (var i = 0; i < input.length; i++) {
        var current = input[i], currentInside = inside(current);
        if (currentInside !== previousInside) output.push(intersect(previous, current));
        if (currentInside) output.push(current);
        previous = current;
        previousInside = currentInside;
      }
      points = [];
      output.forEach(function (point) {
        var last = points[points.length - 1];
        if (!last || Math.hypot(point.x - last.x, point.z - last.z) > 1e-8) points.push(point);
      });
      if (points.length > 1
        && Math.hypot(points[0].x - points[points.length - 1].x,
          points[0].z - points[points.length - 1].z) < 1e-8) points.pop();
    }
    clip(function (p) { return p.x >= -HALF; }, function (a, b) {
      var t = (-HALF - a.x) / (b.x - a.x);
      return { x: -HALF, z: a.z + (b.z - a.z) * t };
    });
    clip(function (p) { return p.x <= HALF; }, function (a, b) {
      var t = (HALF - a.x) / (b.x - a.x);
      return { x: HALF, z: a.z + (b.z - a.z) * t };
    });
    clip(function (p) { return p.z >= -HALF; }, function (a, b) {
      var t = (-HALF - a.z) / (b.z - a.z);
      return { x: a.x + (b.x - a.x) * t, z: -HALF };
    });
    clip(function (p) { return p.z <= HALF; }, function (a, b) {
      var t = (HALF - a.z) / (b.z - a.z);
      return { x: a.x + (b.x - a.x) * t, z: HALF };
    });
    return points;
  }
  function clipSegmentToTerrain(a, b, margin) {
    var min = -HALF + margin, max = HALF - margin;
    var dx = b.x - a.x, dz = b.z - a.z, t0 = 0, t1 = 1;
    var p = [-dx, dx, -dz, dz];
    var q = [a.x - min, max - a.x, a.z - min, max - a.z];
    for (var i = 0; i < 4; i++) {
      if (p[i] === 0) {
        if (q[i] < 0) return null;
      } else {
        var t = q[i] / p[i];
        if (p[i] < 0) {
          if (t > t1) return null;
          t0 = Math.max(t0, t);
        } else {
          if (t < t0) return null;
          t1 = Math.min(t1, t);
        }
      }
    }
    return [
      { x: a.x + dx * t0, z: a.z + dz * t0 },
      { x: a.x + dx * t1, z: a.z + dz * t1 }
    ];
  }
  function makeTerrainWaterGeometry(points) {
    var contour = points.map(function (p) { return new THREE.Vector2(p.x, p.z); });
    var triangles = THREE.ShapeUtils.triangulateShape(contour, []);
    var vertices = [], maxSegment = SIZE / (NDEM - 1);
    function addVertex(point) {
      vertices.push(point.x, elevY(elevAtWorld(point.x, point.z)) + 0.18, point.z);
    }
    function subdivide(a, b, c) {
      var edge = Math.max(
        Math.hypot(b.x - a.x, b.y - a.y),
        Math.hypot(c.x - a.x, c.y - a.y),
        Math.hypot(c.x - b.x, c.y - b.y)
      );
      var steps = Math.max(1, Math.ceil(edge / maxSegment));
      function point(i, j) {
        var wa = 1 - (i + j) / steps, wb = i / steps, wc = j / steps;
        return {
          x: a.x * wa + b.x * wb + c.x * wc,
          z: a.y * wa + b.y * wb + c.y * wc
        };
      }
      for (var row = 0; row < steps; row++) {
        for (var col = 0; col < steps - row; col++) {
          var p00 = point(row, col), p10 = point(row + 1, col), p01 = point(row, col + 1);
          addVertex(p00); addVertex(p10); addVertex(p01);
          if (row + col < steps - 1) {
            var p11 = point(row + 1, col + 1);
            addVertex(p10); addVertex(p11); addVertex(p01);
          }
        }
      }
    }
    triangles.forEach(function (triangle) {
      subdivide(contour[triangle[0]], contour[triangle[1]], contour[triangle[2]]);
    });
    if (!vertices.length) return null;
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }
  function buildPermanentWater(data) {
    Scene.permanentWater = [];
    (data.waterBodies || []).forEach(function (feature) {
      var pts = feature.ring.map(function (p) { return lonLatToWorld(p[0], p[1], data.bbox); });
      if (feature.closed) {
        pts = clipRingToTerrain(pts);
        if (pts.length < 3) return;
      } else if (feature.canal) {
        var paths = [];
        for (var pointIndex = 0; pointIndex < pts.length - 1; pointIndex++) {
          var segment = clipSegmentToTerrain(pts[pointIndex], pts[pointIndex + 1], 0);
          if (!segment) continue;
          var lastPath = paths[paths.length - 1];
          if (lastPath && Math.hypot(lastPath[lastPath.length - 1].x - segment[0].x,
            lastPath[lastPath.length - 1].z - segment[0].z) < 1e-6) {
            lastPath.push(segment[1]);
          } else {
            paths.push(segment);
          }
        }
        pts = paths;
        if (!pts.length) return;
      } else return;
      var mat = new THREE.MeshPhysicalMaterial({
        color: 0xa3c1d4, transparent: true,
        opacity: feature.canal ? 0.88 : 0.78,
        roughness: 0.12, metalness: 0.08, clearcoat: 0.55,
        depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
      });
      var meshes = [];
      if (feature.closed) {
        var geometry = makeTerrainWaterGeometry(pts);
        if (geometry) meshes.push(new THREE.Mesh(geometry, mat));
      } else {
        var maxSegment = SIZE / (NDEM - 1);
        pts.forEach(function (line) {
          if (line.length < 2) return;
          var dense = [], first = line[0];
          dense.push(new THREE.Vector3(first.x, elevY(elevAtWorld(first.x, first.z)) + 0.18, first.z));
          for (var i = 0; i < line.length - 1; i++) {
            var a = line[i], b = line[i + 1];
            var steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / maxSegment));
            for (var step = 1; step <= steps; step++) {
              var t = step / steps, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
              dense.push(new THREE.Vector3(x, elevY(elevAtWorld(x, z)) + 0.18, z));
            }
          }
          var curve = new THREE.CatmullRomCurve3(dense);
          var geometry = new THREE.TubeGeometry(curve, Math.max(12, (dense.length - 1) * 3), 0.28, 6, false);
          var position = geometry.attributes.position;
          for (var vertex = 0; vertex < position.count; vertex++) {
            var x = clamp(position.getX(vertex), -HALF, HALF);
            var z = clamp(position.getZ(vertex), -HALF, HALF);
            position.setXYZ(vertex, x, elevY(elevAtWorld(x, z)) + 0.18, z);
          }
          position.needsUpdate = true;
          geometry.computeVertexNormals();
          geometry.computeBoundingSphere();
          meshes.push(new THREE.Mesh(geometry, mat));
        });
      }
      meshes.forEach(function (mesh) {
        mesh.renderOrder = 3;
        mesh.userData.waterFeature = feature;
        Scene.model.add(mesh);
        Scene.permanentWater.push(mesh);
      });
    });
  }
  function buildRoads(data) {
    Scene.roadLines = [];
    (data.roads || []).forEach(function (road) {
      var vertices = [], coords = [];
      for (var i = 0; i < road.points.length - 1; i++) {
        var a = road.points[i], b = road.points[i + 1];
        if (a[0] < data.bbox.west || a[0] > data.bbox.east || a[1] < data.bbox.south || a[1] > data.bbox.north
          || b[0] < data.bbox.west || b[0] > data.bbox.east || b[1] < data.bbox.south || b[1] > data.bbox.north) continue;
        var wa = lonLatToWorld(a[0], a[1], data.bbox), wb = lonLatToWorld(b[0], b[1], data.bbox);
        if (Math.hypot(wb.x - wa.x, wb.z - wa.z) > 8) continue;
        vertices.push(wa.x, elevY(elevAtWorld(wa.x, wa.z)) + 0.05, wa.z);
        vertices.push(wb.x, elevY(elevAtWorld(wb.x, wb.z)) + 0.05, wb.z);
        coords.push(wa.x, wa.z, wb.x, wb.z);
      }
      if (!vertices.length) return;
      var geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(vertices.length), 3));
      var line = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
        vertexColors: true, transparent: true, opacity: 1, depthTest: true
      }));
      line.renderOrder = 7;
      Scene.model.add(line);
      Scene.roadLines.push({ geometry: geometry, coords: coords, highway: road.highway });
    });
    updateRoadRisk();
  }
  function updateRoadRisk() {
    if (!Scene.roadLines) return;
    var dry = new THREE.Color(0xf5f0e6), flooded = new THREE.Color(0xff5638);
    Scene.roadLines.forEach(function (road) {
      var colors = road.geometry.attributes.color;
      for (var i = 0; i < road.coords.length; i += 4) {
        var x0 = road.coords[i], z0 = road.coords[i + 1];
        var x1 = road.coords[i + 2], z1 = road.coords[i + 3];
        var depthTotal = 0, depthSamples = 0;
        for (var sample = 0; sample <= 2; sample++) {
          var t = sample / 2;
          var x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
          var uv = worldToUV(x, z);
          var ll = lonLatAt(Scene.data.bbox, uv.u, uv.v);
          var depth = Scene.accessPool
            ? sampleGridAtLatLon(Scene.accessPool.depth, Scene.data.accessNetwork.bbox, ll.lat, ll.lon)
            : depthAtWorld(x, z);
          if (depth !== null && isFinite(depth)) { depthTotal += depth; depthSamples++; }
        }
        var meanDepth = depthSamples ? depthTotal / depthSamples : 0;
        var c = meanDepth > ACCESS_FLOOD_THRESHOLD_M ? flooded : dry;
        colors.setXYZ(i / 2, c.r, c.g, c.b);
        colors.setXYZ(i / 2 + 1, c.r, c.g, c.b);
      }
      colors.needsUpdate = true;
    });
  }
  function updateWaterMesh() {
    if (!Scene.water) return;
    var pos = Scene.water.geometry.attributes.position, i, wet = 0;
    var verticalScale = Math.max(0.001, Scene.model.scale.y);
    var surfaceOffset = 0.15 / verticalScale, dryOffset = 0.2 / verticalScale;
    for (i = 0; i < pos.count; i++) {
      var x = pos.getX(i), z = pos.getZ(i);
      var h = elevAtWorld(x, z), d = depthAtWorld(x, z);
      if (d > 0.005) { pos.setY(i, elevY(h + d) + surfaceOffset); wet++; }
      else pos.setY(i, elevY(h) - dryOffset);
    }
    pos.needsUpdate = true;
    Scene.water.visible = wet > 0;
    if (wet) Scene.water.geometry.computeVertexNormals();
  }

  function buildOSMBuildings(data) {
    Scene.buildings = [];
    var b = data.bbox, instances = [], dummy = new THREE.Object3D();
    data.buildings.forEach(function (bld) {
      if (bld.ring.length < 4) return;
      var minH = Infinity, minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      bld.ring.forEach(function (p) {
        var w = lonLatToWorld(p[0], p[1], b);
        minX = Math.min(minX, w.x); maxX = Math.max(maxX, w.x);
        minZ = Math.min(minZ, w.z); maxZ = Math.max(maxZ, w.z);
        minH = Math.min(minH, elevAtWorld(w.x, w.z));
      });
      var width = maxX - minX, depth = maxZ - minZ;
      if (!isFinite(minH) || width <= 0 || depth <= 0) return;
      var height = clamp(bld.height, 3, 12);
      var centerX = (minX + maxX) / 2, centerZ = (minZ + maxZ) / 2;
      var heightWorld = height * Scene.yScale;
      var baseElevation = elevAtWorld(centerX, centerZ);
      dummy.position.set(centerX, elevY(baseElevation) + heightWorld / 2, centerZ);
      dummy.scale.set(width, heightWorld, depth);
      dummy.updateMatrix();
      instances.push({
        matrix: dummy.matrix.clone(),
        data: { x: centerX, z: centerZ, base: baseElevation, h: height, flooded: false }
      });
    });
    if (!instances.length) return;
    var mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.04 }),
      instances.length
    );
    mesh.userData.instances = [];
    instances.forEach(function (instance, i) {
      mesh.setMatrixAt(i, instance.matrix);
      mesh.setColorAt(i, new THREE.Color(0xe2cca5));
      mesh.userData.instances.push(instance.data);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    Scene.model.add(mesh);
    Scene.buildings.push(mesh);
  }

  function tintBuildings() {
    var flood = 0, safe = 0;
    Scene.buildings.forEach(function (m) {
      m.userData.instances.forEach(function (building, i) {
        var d = depthAtWorld(building.x, building.z);
        var submerged = d > 0.01;
        building.flooded = submerged;
        m.setColorAt(i, new THREE.Color(submerged ? 0x0891b2 : 0x38bdf8));
        if (submerged) flood++; else safe++;
      });
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
    $('sFlood').textContent = flood;
    $('sSafe').textContent = safe;
    Scene.floodCount = flood;
    Scene.safeCount = safe;
  }

  function addLabels(data) {
    var layer = $('labels');
    layer.innerHTML = '';
    var items = [];
    if (data.pois && data.pois.length) {
      data.pois.forEach(function (p) {
        var w = lonLatToWorld(p.lon, p.lat, data.bbox);
        items.push({ title: p.name, note: p.note, x: w.x, z: w.z });
      });
    }
    Scene.labels = [];
    if (!items.length) return;
    var pinMat = new THREE.LineBasicMaterial({ color: 0xa3c1d4, transparent: true, opacity: 0.7 });
    items.forEach(function (loc) {
      var el = document.createElement('div');
      el.className = 'loc-label';
      el.innerHTML = loc.title + '<span>' + loc.note + '</span>';
      layer.appendChild(el);
      var gy = elevY(elevAtWorld(loc.x, loc.z));
      var verticalScale = Math.max(0.001, Scene.model.scale.y);
      var top = gy + 2.2 / verticalScale;
      var line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(loc.x, gy + 0.1 / verticalScale, loc.z),
        new THREE.Vector3(loc.x, top, loc.z)
      ]), pinMat);
      Scene.model.add(line);
      loc.el = el; loc.line = line;
      Scene.labels.push(loc);
    });
  }
  var proj = new THREE.Vector3();
  function projectLabels() {
    if (!Scene.labels) return;
    Scene.labels.forEach(function (loc) {
      var verticalScale = Math.max(0.001, Scene.model.scale.y);
      var groundY = elevY(elevAtWorld(loc.x, loc.z));
      var anchorY = groundY + 2.2 / verticalScale;
      if (loc.line) {
        var linePositions = loc.line.geometry.attributes.position;
        linePositions.setY(0, groundY + 0.1 / verticalScale);
        linePositions.setY(1, anchorY);
        linePositions.needsUpdate = true;
      }
      proj.set(loc.x, anchorY, loc.z);
      Scene.model.localToWorld(proj);
      proj.project(Scene.camera);
      if (proj.z < -1 || proj.z > 1) { loc.el.style.display = 'none'; return; }
      loc.el.style.display = 'block';
      loc.el.style.left = ((proj.x * 0.5 + 0.5) * window.innerWidth + (loc.screenX || 0)) + 'px';
      loc.el.style.top = ((-proj.y * 0.5 + 0.5) * window.innerHeight - 8 + (loc.screenY || 0)) + 'px';
    });
    var placedSiteLabels = [];
    var headerRect = document.querySelector('.app-shell').getBoundingClientRect();
    var controlsRect = $('controls').getBoundingClientRect();
    var cardRect = $('card').getBoundingClientRect();
    var labelWidth = 58, labelHeight = 34;
    var labelTopMin = Math.max(86, headerRect.bottom + 8);
    (Scene.sitingLabels || []).forEach(function (loc) {
      proj.set(loc.x, elevY(loc.elevation) + 2.2 / Math.max(0.001, Scene.model.scale.y), loc.z);
      Scene.model.localToWorld(proj);
      proj.project(Scene.camera);
      if (proj.z < -1 || proj.z > 1) { loc.el.style.display = 'none'; return; }
      loc.el.style.display = 'block';
      var left = (proj.x * 0.5 + 0.5) * window.innerWidth + loc.screenX - labelWidth / 2;
      var top = (-proj.y * 0.5 + 0.5) * window.innerHeight - labelHeight - 8 + loc.screenY;
      function intersects(a, b) {
        return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      }
      var rect = { left: left, right: left + labelWidth, top: top, bottom: top + labelHeight };
      if (intersects(rect, controlsRect) || intersects(rect, cardRect)) {
        left = controlsRect.right + 10;
        if (left + labelWidth > cardRect.left) left = cardRect.left - labelWidth - 10;
        rect.left = left;
        rect.right = left + labelWidth;
      }
      placedSiteLabels.forEach(function (placed) {
        if (intersects(rect, placed)) {
          top = placed.bottom + 5;
          rect.top = top;
          rect.bottom = top + labelHeight;
        }
      });
      top = clamp(top, labelTopMin, Math.max(labelTopMin, window.innerHeight - labelHeight - 5));
      loc.el.style.left = left + 'px';
      loc.el.style.top = top + 'px';
      rect.top = top;
      rect.bottom = top + labelHeight;
      placedSiteLabels.push(rect);
    });
  }

  /* particles */
  var P = {};
  function initParticles() {
    P.px = new Float32Array(MAXP); P.py = new Float32Array(MAXP); P.pz = new Float32Array(MAXP);
    P.vx = new Float32Array(MAXP); P.vy = new Float32Array(MAXP); P.vz = new Float32Array(MAXP);
    P.st = new Uint8Array(MAXP);
    P.pos = new Float32Array(MAXP * 3); P.col = new Float32Array(MAXP * 3);
    P.n = 1200;
    var geo = new THREE.BufferGeometry();
    P.pAttr = new THREE.BufferAttribute(P.pos, 3); P.pAttr.setUsage(THREE.DynamicDrawUsage);
    P.cAttr = new THREE.BufferAttribute(P.col, 3); P.cAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', P.pAttr); geo.setAttribute('color', P.cAttr);
    geo.setDrawRange(0, P.n);
    P.geo = geo;
    P.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.55, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false
    }));
    P.points.frustumCulled = false;
    Scene.model.add(P.points);
    P.stats = { air: 0, roll: 0, pool: 0 };
    var i; for (i = 0; i < MAXP; i++) spawn(i, true);
  }
  function spawn(i, stagger) {
    P.px[i] = (Math.random() - 0.5) * (SIZE - 2);
    P.pz[i] = (Math.random() - 0.5) * (SIZE - 2);
    P.py[i] = stagger ? 6 + Math.random() * 50 : 40 + Math.random() * 20;
    P.vx[i] = P.vz[i] = 0; P.vy[i] = 0; P.st[i] = 0;
    P.col[i * 3] = 0.639; P.col[i * 3 + 1] = 0.757; P.col[i * 3 + 2] = 0.831;
  }
  function surfY(x, z) { return elevY(elevAtWorld(x, z)); }
  function stepParticles(dt) {
    var a = 0, r = 0, p = 0, i, e = 0.8;
    for (i = 0; i < P.n; i++) {
      if (P.st[i] === 0) {
        P.vy[i] = Math.max(P.vy[i] - 34 * dt, -48);
        P.py[i] += P.vy[i] * dt;
        var sy = surfY(P.px[i], P.pz[i]) + depthAtWorld(P.px[i], P.pz[i]) * Scene.yScale;
        if (P.py[i] <= sy) { P.py[i] = sy + 0.1; P.st[i] = 1; P.col[i * 3] = 0.639; P.col[i * 3 + 1] = 0.757; P.col[i * 3 + 2] = 0.831; }
        else a++;
      } else if (P.st[i] === 1) {
        var gx = (elevAtWorld(P.px[i] + e, P.pz[i]) - elevAtWorld(P.px[i] - e, P.pz[i])) / (2 * e);
        var gz = (elevAtWorld(P.px[i], P.pz[i] + e) - elevAtWorld(P.px[i], P.pz[i] - e)) / (2 * e);
        P.vx[i] = (P.vx[i] - gx * 38 * dt) * 0.92;
        P.vz[i] = (P.vz[i] - gz * 38 * dt) * 0.92;
        P.px[i] += P.vx[i] * dt; P.pz[i] += P.vz[i] * dt;
        if (Math.abs(P.px[i]) > HALF || Math.abs(P.pz[i]) > HALF) { spawn(i, false); a++; }
        else {
          var d = depthAtWorld(P.px[i], P.pz[i]);
          P.py[i] = surfY(P.px[i], P.pz[i]) + d * Scene.yScale + 0.1;
          if (d > 0.04 || (Math.abs(P.vx[i]) + Math.abs(P.vz[i]) < 0.25 && Math.abs(gx) + Math.abs(gz) < 0.04)) {
            P.st[i] = 2; P.col[i * 3] = 0.639; P.col[i * 3 + 1] = 0.757; P.col[i * 3 + 2] = 0.831; p++;
          } else r++;
        }
      } else {
        P.py[i] = surfY(P.px[i], P.pz[i]) + depthAtWorld(P.px[i], P.pz[i]) * Scene.yScale + 0.08;
        if (Math.random() < dt * 0.08) spawn(i, false);
        else p++;
      }
      P.pos[i * 3] = P.px[i]; P.pos[i * 3 + 1] = P.py[i]; P.pos[i * 3 + 2] = P.pz[i];
    }
    P.stats = { air: a, roll: r, pool: p };
    P.pAttr.needsUpdate = true; P.cAttr.needsUpdate = true;
  }

  var pin, pinXZ, pinBuilding = false, pinMat, ring, ringMat, ball;
  function initPin() {
    pin = new THREE.Group();
    pinMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    var cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.2, 12), pinMat); cone.rotation.x = Math.PI; cone.position.y = 1.1;
    ball = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 10), pinMat); ball.position.y = 2.5;
    ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.4, 32), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.12;
    pin.add(cone, ball, ring); pin.visible = false; Scene.model.add(pin);
  }
  function waterDistanceAtPoint(lat, lon, features) {
    if (!features || !features.length) return null;
    var scaleX = 111320 * Math.cos(lat * Math.PI / 180), nearest = Infinity;
    features.forEach(function (feature) {
      var ring = feature.ring || [];
      if (!ring.length) return;
      if (feature.closed && pointInRing([lon, lat], ring)) {
        nearest = 0;
        return;
      }
      for (var i = 0; i < ring.length - 1; i++) {
        var ax = (ring[i][0] - lon) * scaleX, ay = (ring[i][1] - lat) * 111320;
        var bx = (ring[i + 1][0] - lon) * scaleX, by = (ring[i + 1][1] - lat) * 111320;
        nearest = Math.min(nearest, pointSegmentDistance(0, 0, ax, ay, bx, by));
      }
    });
    return isFinite(nearest) ? nearest : null;
  }
  var structureTypes = {
    tank: { ta: 'குளம் தூர்வாருதல்', en: 'Existing Tank (Kulam) Desilting Priority' },
    check: { ta: 'தடுப்பணை', en: 'Check Dam' },
    pond: { ta: 'கசிவுநீர் குட்டை', en: 'Percolation Pond / Farm Pond' },
    recharge: { ta: 'நிலத்தடி நீர் செறிவூட்டும் கிணறு', en: 'Recharge Shaft / Injection Well' }
  };
  function structureLabel(key) { return structureTypes[key] ? structureTypes[key][uiLanguage] : key; }
  function refreshDynamicLabels() {
    if (Scene && Scene.sitingCandidates) {
      Scene.sitingCandidates.forEach(function (site) { site.type = structureLabel(site.typeKey); });
      updateSiteList(Scene.sitingCandidates);
      if (Scene.sitingLabels) Scene.sitingLabels.forEach(function (label, index) {
        var site = Scene.sitingCandidates[index];
        if (site) {
          var caption = label.el.querySelector('.sr-only');
          if (caption) caption.textContent = site.type;
          label.el.setAttribute('aria-label', '#' + site.rank + ' ' + site.type);
          label.el.title = '#' + site.rank + ' ' + site.type;
        }
      });
      updateFieldSiteOptions();
      if (Scene.selectedSite) selectRecommendedSite(Scene.selectedSite.rank - 1);
      updateCatchmentSummary();
    }
    if (soilTelemetry) renderTelemetry();
  }
  var siteColors = ['#38bdf8', '#f7a072', '#22d3ee', '#c792ea', '#ff6b6b'];
  function rasterizeFeatures(features, bbox, predicate) {
    var mask = new Uint8Array(NDEM * NDEM);
    (features || []).forEach(function (feature) {
      if (!predicate(feature)) return;
      var ring = feature.ring || [];
      if (ring.length < 3) return;
      var minX = 1, maxX = 0, minY = 1, maxY = 0, centerLon = 0, centerLat = 0;
      ring.forEach(function (point) {
        var u = (point[0] - bbox.west) / (bbox.east - bbox.west);
        var v = (bbox.north - point[1]) / (bbox.north - bbox.south);
        minX = Math.min(minX, u); maxX = Math.max(maxX, u);
        minY = Math.min(minY, v); maxY = Math.max(maxY, v);
        centerLon += point[0]; centerLat += point[1];
      });
      var x0 = clamp(Math.floor(minX * (NDEM - 1)), 0, NDEM - 1);
      var x1 = clamp(Math.ceil(maxX * (NDEM - 1)), 0, NDEM - 1);
      var y0 = clamp(Math.floor(minY * (NDEM - 1)), 0, NDEM - 1);
      var y1 = clamp(Math.ceil(maxY * (NDEM - 1)), 0, NDEM - 1);
      for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
        var ll = lonLatAt(bbox, x / (NDEM - 1), y / (NDEM - 1));
        if (pointInRing([ll.lon, ll.lat], ring)) mask[y * NDEM + x] = 1;
      }
      var count = ring.length;
      var cx = (centerLon / count - bbox.west) / (bbox.east - bbox.west);
      var cy = (bbox.north - centerLat / count) / (bbox.north - bbox.south);
      if (cx >= 0 && cx <= 1 && cy >= 0 && cy <= 1) {
        mask[Math.round(cy * (NDEM - 1)) * NDEM + Math.round(cx * (NDEM - 1))] = 1;
      }
    });
    return mask;
  }
  function updateSiteList(sites) {
    updateBudgetAllocationDisplay(sites || []);
    var list = $('siteList');
    list.innerHTML = '';
    if (!sites || !sites.length) {
      var empty = document.createElement('li');
      empty.className = 'site-empty';
      empty.textContent = Scene && Scene.ready
        ? (uiLanguage === 'ta' ? 'சரிவு, நீர்த்தேக்கம், ஓட்டம் மற்றும் கட்டிட விலக்கு அளவுகோல்களுக்கு இடங்கள் இல்லை.'
          : 'No sites met the current slope, pooling, flow, and building-exclusion criteria.')
        : tr('siteListEmpty');
      list.appendChild(empty);
      return;
    }
    sites.forEach(function (site, index) {
      var item = document.createElement('li'), button = document.createElement('button');
      button.type = 'button';
      button.className = 'site-card';
      button.setAttribute('data-site-index', index);
      button.style.setProperty('--site-color', siteColors[index % siteColors.length]);
      var rank = document.createElement('span'), copy = document.createElement('span');
      rank.className = 'site-rank';
      rank.textContent = '#' + (index + 1);
      copy.textContent = site.type;
      var detail = document.createElement('small');
      detail.textContent = site.score.toFixed(0) + '/100 · ' + site.catchmentAreaHa.toFixed(1) + ' ha · '
        + formatVolume(site.storageVolumeM3);
      copy.appendChild(detail);
      button.appendChild(rank);
      button.appendChild(copy);
      item.appendChild(button);
      list.appendChild(item);
    });
  }
  function selectRecommendedSite(index) {
    var site = Scene.sitingCandidates && Scene.sitingCandidates[index];
    if (!site) return;
    Scene.selectedSite = site;
    $('hint').classList.add('hidden');
    $('siteInspection').classList.remove('hidden');
    $('siteDetailType').textContent = '#' + site.rank + ' · ' + structureLabel(site.typeKey);
    $('siteDetailGps').textContent = site.lat.toFixed(6) + ', ' + site.lon.toFixed(6);
    $('siteDetailArea').textContent = site.catchmentAreaHa.toFixed(2) + ' ha';
    $('siteDetailStorage').textContent = formatVolume(site.storageVolumeM3);
    $('siteDetailCost').textContent = '₹' + site.estimatedCostLakhs.toFixed(2) + ' L';
    $('siteDetailEfficiency').textContent = '₹' + site.costPerM3.toFixed(2) + ' / m³';
    $('siteDetailScore').textContent = site.score.toFixed(0) + ' / 100';
    $('siteDetailBasis').textContent = uiLanguage === 'ta'
      ? 'நிலச்சரிவு ' + site.slopeDeg.toFixed(2) + '° · D8 மேல்நிலை செல்கள் '
        + Math.round(site.flowCells).toLocaleString('en-IN') + ' · நீர்த்தேக்க ஆழம் '
        + site.poolDepthM.toFixed(3) + ' மீ.'
      : 'Slope ' + site.slopeDeg.toFixed(2) + '° · D8 upstream cells '
        + Math.round(site.flowCells).toLocaleString('en-IN') + ' · positive solver pooling depth '
        + site.poolDepthM.toFixed(3) + ' m.';
    Scene.sitingMarkers.forEach(function (marker, markerIndex) {
      marker.scale.setScalar(markerIndex === index ? 1.22 : 1);
    });
  }
  var verificationPayload = null;
  function fieldSites() {
    if (Scene.sitingCandidates && Scene.sitingCandidates.length) return Scene.sitingCandidates;
    return verificationPayload && Array.isArray(verificationPayload.sites) ? verificationPayload.sites : [];
  }
  function updateFieldSiteOptions() {
    var select = $('fieldSiteSelect');
    if (!select) return;
    var previous = select.value, sites = fieldSites();
    select.innerHTML = '';
    sites.forEach(function (site, index) {
      var option = document.createElement('option');
      option.value = String(site.rank || index + 1);
      option.textContent = '#' + option.value + ' ' + (site.type || site.typeName || '')
        + ' · ' + Number(site.lat).toFixed(5) + ', ' + Number(site.lon).toFixed(5);
      select.appendChild(option);
    });
    if (!sites.length) {
      var option = document.createElement('option');
      option.value = '';
      option.textContent = uiLanguage === 'ta' ? 'முதலில் 3D தளத்தை உருவாக்கவும்' : 'Build the 3D siting lab first';
      select.appendChild(option);
    } else if (Array.prototype.some.call(select.options, function (option) { return option.value === previous; })) {
      select.value = previous;
    }
    renderFieldSiteInfo();
  }
  function renderFieldSiteInfo() {
    var site = currentFieldSite();
    if (!site) {
      $('fieldSiteInfo').textContent = '';
      return;
    }
    $('fieldSiteInfo').textContent = '#' + (site.rank || $('fieldSiteSelect').value) + ' · '
      + (site.type || site.typeName || '') + ' · '
      + Number(site.lat).toFixed(6) + ', ' + Number(site.lon).toFixed(6) + ' · '
      + Number(site.catchmentAreaHa || site.areaHa || 0).toFixed(2) + ' ha · '
      + formatVolume(Number(site.storageVolumeM3 || site.storageM3 || 0)) + ' · '
      + Number(site.score || site.suitabilityScore || 0).toFixed(0) + '/100';
  }
  function currentFieldSite() {
    var rank = Number($('fieldSiteSelect').value);
    return fieldSites().find(function (site, index) { return Number(site.rank || index + 1) === rank; }) || null;
  }

  function addSitingMarkers(sites) {
    if (Scene.sitingGroup) {
      Scene.model.remove(Scene.sitingGroup);
      Scene.sitingGroup.traverse(function (object) {
        if (object.geometry) object.geometry.dispose();
        if (object.material) object.material.dispose();
      });
    }
    (Scene.sitingLabels || []).forEach(function (label) { label.el.remove(); });
    Scene.sitingGroup = new THREE.Group();
    Scene.sitingMarkers = [];
    Scene.sitingLabels = [];
    sites.forEach(function (site, index) {
      var group = new THREE.Group();
      group.position.set(site.x, elevY(site.elevation), site.z);
      function addSitePart(mesh) {
        mesh.userData.siteIndex = index;
        group.add(mesh);
        return mesh;
      }
      function material(color, roughness, metalness, emissive, intensity) {
        return new THREE.MeshStandardMaterial({
          color: color, roughness: roughness, metalness: metalness || 0,
          emissive: emissive || 0x000000, emissiveIntensity: intensity || 0
        });
      }
      if (site.typeKey === 'check') {
        var downstream = Scene.analysis.downstream[site.index];
        var gridX = site.index % NDEM, gridY = (site.index / NDEM) | 0;
        var nextX = downstream >= 0 ? downstream % NDEM : gridX + 1;
        var nextY = downstream >= 0 ? (downstream / NDEM) | 0 : gridY;
        var flowX = nextX - gridX, flowZ = nextY - gridY;
        var damYaw = Math.atan2(-flowX, -flowZ);
        var concrete = material(0xaeb9b6, 0.84, 0.02);
        var crestMaterial = material(0xd5ddd9, 0.46, 0.12, 0x273b3e, 0.12);
        var wall = addSitePart(new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.72, 0.62), concrete));
        wall.position.y = 0.39;
        wall.rotation.y = damYaw;
        var crest = addSitePart(new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.14, 0.68), crestMaterial));
        crest.position.y = 0.82;
        crest.rotation.y = damYaw;
        var spillway = addSitePart(new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.1, 0.72),
          material(0x38bdf8, 0.26, 0.18, 0x087ca3, 0.45)));
        spillway.position.y = 0.9;
        spillway.rotation.y = damYaw;
      } else if (site.typeKey === 'pond') {
        var earth = material(0x9a7046, 0.94, 0);
        var basin = material(0x168abd, 0.22, 0.08, 0x075678, 0.42);
        var water = addSitePart(new THREE.Mesh(new THREE.BoxGeometry(2.28, 0.08, 1.42), basin));
        water.position.y = 0.08;
        [
          { size: [3.12, 0.46, 0.38], position: [0, 0.24, -0.91] },
          { size: [3.12, 0.46, 0.38], position: [0, 0.24, 0.91] },
          { size: [0.38, 0.46, 1.5], position: [-1.37, 0.24, 0] },
          { size: [0.38, 0.46, 1.5], position: [1.37, 0.24, 0] }
        ].forEach(function (part) {
          var wall = addSitePart(new THREE.Mesh(new THREE.BoxGeometry(part.size[0], part.size[1], part.size[2]), earth));
          wall.position.set(part.position[0], part.position[1], part.position[2]);
        });
      } else if (site.typeKey === 'recharge') {
        var concreteRing = material(0xb9c6c3, 0.52, 0.12);
        var shaft = addSitePart(new THREE.Mesh(
          new THREE.CylinderGeometry(0.54, 0.62, 0.48, 20, 1, true), concreteRing
        ));
        shaft.position.y = 0.24;
        var collar = addSitePart(new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.13, 10, 28), concreteRing));
        collar.rotation.x = -Math.PI / 2;
        collar.position.y = 0.48;
        var rechargeCore = addSitePart(new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.28, 0.04, 20),
          material(0x38bdf8, 0.18, 0.1, 0x087ca3, 0.55)
        ));
        rechargeCore.position.y = 0.04;
        var ring = addSitePart(new THREE.Mesh(
          new THREE.TorusGeometry(0.96, 0.055, 8, 32),
          material(0xd1ad58, 0.42, 0.16, 0x77591d, 0.22)
        ));
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.1;
      } else {
        if (site.tankBoundary && site.tankBoundary.length >= 3) {
          var ringPoints = site.tankBoundary.map(function (point) {
            var world = lonLatToWorld(point[0], point[1], Scene.data.bbox);
            return new THREE.Vector3(
              world.x - site.x,
              elevY(elevAtWorld(world.x, world.z) + 0.4) - group.position.y,
              world.z - site.z
            );
          });
          var boundary = addSitePart(new THREE.LineLoop(
            new THREE.BufferGeometry().setFromPoints(ringPoints),
            new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.96, depthTest: false })
          ));
          boundary.renderOrder = 9;
          var goldBoundary = addSitePart(new THREE.LineLoop(
            new THREE.BufferGeometry().setFromPoints(ringPoints.map(function (point) {
              return new THREE.Vector3(point.x, point.y + 0.18 * Scene.yScale, point.z);
            })),
            new THREE.LineBasicMaterial({ color: 0xd1ad58, transparent: true, opacity: 0.72, depthTest: false })
          ));
          goldBoundary.renderOrder = 10;
        } else {
          var tankRing = addSitePart(new THREE.Mesh(
            new THREE.TorusGeometry(1.6, 0.11, 10, 40),
            material(0x38bdf8, 0.24, 0.12, 0x087ca3, 0.75)
          ));
          tankRing.rotation.x = -Math.PI / 2;
          tankRing.position.y = 0.18;
          var goldRing = addSitePart(new THREE.Mesh(
            new THREE.TorusGeometry(1.84, 0.045, 8, 40),
            material(0xd1ad58, 0.35, 0.18, 0x77591d, 0.5)
          ));
          goldRing.rotation.x = -Math.PI / 2;
          goldRing.position.y = 0.22;
        }
        var tankCore = addSitePart(new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.32, 0.07, 20),
          material(0xd1ad58, 0.44, 0.14, 0x77591d, 0.35)
        ));
        tankCore.position.y = 0.05;
      }
      Scene.sitingGroup.add(group);
      Scene.sitingMarkers.push(group);
      var label = document.createElement('button');
      label.type = 'button';
      label.className = 'loc-label site-label';
      label.style.setProperty('--site-color', siteColors[index % siteColors.length]);
      label.setAttribute('aria-label', '#' + (index + 1) + ' ' + site.type);
      label.title = '#' + (index + 1) + ' ' + site.type;
      var badge = document.createElement('strong');
      badge.textContent = '#' + (index + 1);
      label.appendChild(badge);
      var caption = document.createElement('span');
      caption.className = 'sr-only';
      caption.textContent = site.type;
      label.appendChild(caption);
      label.addEventListener('click', function () {
        go3d();
        selectRecommendedSite(index);
      });
      $('labels').appendChild(label);
      Scene.sitingLabels.push({
        x: site.x, z: site.z, elevation: site.elevation, el: label,
        screenX: (index - 2) * 38, screenY: (index - 2) * 15
      });
    });
    Scene.model.add(Scene.sitingGroup);
  }

  function slopeAtWorld(x, z) {
    var size = boxKm(Scene.data.bbox);
    var cellX = size.w * 1000 / (NDEM - 1), cellZ = size.h * 1000 / (NDEM - 1);
    var stepX = SIZE / (NDEM - 1), stepZ = SIZE / (NDEM - 1);
    var gx = (elevAtWorld(x + stepX, z) - elevAtWorld(x - stepX, z)) / (2 * Math.max(1, cellX));
    var gz = (elevAtWorld(x, z + stepZ) - elevAtWorld(x, z - stepZ)) / (2 * Math.max(1, cellZ));
    return Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI;
  }
  function inspect(x, z, building) {
    pinXZ = { x: x, z: z };
    pinBuilding = building;
    var uv = worldToUV(x, z);
    var latLon = lonLatAt(Scene.data.bbox, uv.u, uv.v);
    var index = clamp(Math.round(uv.v * (NDEM - 1)), 0, NDEM - 1) * NDEM
      + clamp(Math.round(uv.u * (NDEM - 1)), 0, NDEM - 1);
    var elevation = elevAtWorld(x, z), slope = Scene.analysis.slopeDegrees[index];
    pin.position.set(x, elevY(elevation + depthAtWorld(x, z)), z);
    pin.visible = true;
    pinMat.color.set('#38bdf8');
    ringMat.color.set('#38bdf8');
    $('hint').classList.add('hidden');
    $('siteInspection').classList.remove('hidden');
    $('siteDetailType').textContent = building ? 'OSM building context · not a recommended site' : 'Terrain sample · not a recommended site';
    $('siteDetailGps').textContent = latLon.lat.toFixed(6) + ', ' + latLon.lon.toFixed(6);
    $('siteDetailArea').textContent = (Scene.analysis.flowAccumulation[index] * Scene.analysis.cellAreaM2 / 10000).toFixed(2) + ' ha (upstream)';
    $('siteDetailStorage').textContent = '—';
    $('siteDetailCost').textContent = '—';
    $('siteDetailEfficiency').textContent = '—';
    $('siteDetailScore').textContent = 'Not ranked';
    $('siteDetailBasis').textContent = 'Terrain slope ' + slope.toFixed(2) + '° · D8 upstream cells '
      + Math.round(Scene.analysis.flowAccumulation[index]).toLocaleString('en-IN')
      + '. Select a numbered marker to inspect a recommended conservation structure.';
  }

  function bindPicking() {
    if (Scene.pickingBound) return;
    Scene.pickingBound = true;
    var ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), down = null;
    Scene.renderer.domElement.addEventListener('pointerdown', function (e) { down = { x: e.clientX, y: e.clientY }; });
    Scene.renderer.domElement.addEventListener('pointerup', function (e) {
      if (!down) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) { down = null; return; }
      down = null;
      mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
      ray.setFromCamera(mouse, Scene.camera);
      var siteHits = Scene.sitingGroup
        ? ray.intersectObjects(Scene.sitingGroup.children, true) : [];
      if (siteHits.length) {
        var siteIndex = siteHits[0].object.userData.siteIndex;
        if (siteIndex !== undefined) { selectRecommendedSite(siteIndex); return; }
      }
      var hits = ray.intersectObjects([Scene.terrain].concat(Scene.buildings), false);
      if (!hits.length) return;
      var hit = hits[0];
      var isB = Scene.buildings.indexOf(hit.object) >= 0;
      inspect(hit.point.x, hit.point.z, isB);
    });
  }

  Scene.applyRainfall = function (cm) {
    if (!Scene.data) return;
    var depthM = cm / 100;
    var pool = computePool(Scene.data.dem, depthM, undefined, Scene.analysis.watershedMask);
    Scene.currentPool = pool;
    Scene.waterDepth = pool.depth;
    Scene.waterSurface = pool.surface;
    Scene.depressionDepth = pool.depression;
    if (Scene.data.accessNetwork) {
      Scene.accessPool = computePool(
        Scene.data.accessNetwork.dem,
        depthM,
        boxKm(Scene.data.accessNetwork.bbox).area
      );
      setAccessAuditUI('lab', calculateAccessAudit(Scene.data.accessNetwork, Scene.data.bbox, Scene.accessPool));
    } else {
      Scene.accessPool = null;
      setAccessAuditUI('lab', null);
    }
    P.n = clamp(Math.round(700 + cm * 40), 400, MAXP);
    P.geo.setDrawRange(0, P.n);
    updateWaterMesh();
    updateRoadRisk();
    tintBuildings();
    if (pinXZ) inspect(pinXZ.x, pinXZ.z, pinBuilding);
    updateSitingRecommendations(pool);
    var vol = pool.volume;
    var demLabel = 'DEM: ' + Scene.data.dem.source + ' · '
      + Scene.data.dem.min.toFixed(1) + '–' + Scene.data.dem.max.toFixed(1) + ' m MSL';
    $('placeSub').textContent = Scene.data.watershedAreaKm2.toFixed(3) + ' km² watershed · '
      + Scene.data.cellResolutionM.toFixed(1) + ' m/px · volume '
      + (vol / 1e6).toFixed(2) + ' million m³ · ' + demLabel;
  };

  function updateLaunchProgress(percent, status) {
    if (typeof window.updateLaunchLoaderStage === 'function') {
      window.updateLaunchLoaderStage(percent, status);
    }
  }
  function waitForPaint() {
    return new Promise(function (resolve) {
      requestAnimationFrame(function () {
        requestAnimationFrame(resolve);
      });
    });
  }

  Scene.mount = async function (data) {
    initRenderer();
    Scene.data = data;
    refreshTelemetry(data.bbox);
    Scene.accessPool = null;
    updateLaunchProgress(58, 'Routing D8 Flow Accumulation…');
    Scene.analysis = computeTerrainAnalysis(data.dem, data.bbox);
    var point = selectedPourPoint || lonLatAt(data.bbox, 0.5, 0.5);
    Scene.analysis.pourCellIndex = selectPourPointCell(Scene.analysis, data.bbox, point, NDEM);
    Scene.analysis.watershedMask = delineatePourPointWatershed(
      Scene.analysis.pourCellIndex, Scene.analysis.downstream, NDEM
    );
    Scene.analysis.watershedPolygon = watershedPolygonFromMask(
      Scene.analysis.watershedMask, NDEM, data.bbox
    );
    var basinCells = 0;
    for (var maskIndex = 0; maskIndex < Scene.analysis.watershedMask.length; maskIndex++) {
      basinCells += Scene.analysis.watershedMask[maskIndex];
    }
    var cellAreaM2 = Scene.analysis.cellAreaM2;
    data.watershedMask = Scene.analysis.watershedMask;
    data.watershedPolygon = Scene.analysis.watershedPolygon;
    data.watershedAreaKm2 = basinCells * cellAreaM2 / 1e6;
    data.cellResolutionM = Math.sqrt(cellAreaM2);
    if (data.accessNetwork && data.accessNetwork.dem && data.accessNetwork.bbox) {
      data.accessNetwork.dem.watershedMask = projectWatershedMask(
        data.watershedMask, data.bbox, data.accessNetwork.bbox, NDEM
      );
    }
    watershedMask = data.watershedMask;
    watershedAreaKm2 = data.watershedAreaKm2;
    watershedCellResolutionM = data.cellResolutionM;
    watershedPolygonLatLngs = data.watershedPolygon
      ? data.watershedPolygon.coordinates[0].map(function (coordinate) {
        return [coordinate[1], coordinate[0]];
      }) : null;
    $('quickArea').textContent = data.watershedAreaKm2.toFixed(3) + ' km²';
    $('quickResolution').textContent = data.cellResolutionM.toFixed(1) + ' m/px';
    updateLaunchProgress(66, 'D8 Flow Accumulation Ready — Preparing terrain scene…');
    await waitForPaint();
    var extent = boxKm(data.bbox);
    var metersPerUnit = Math.max(extent.w, extent.h) * 1000 / SIZE;
    Scene.yScale = 1 / Math.max(1, metersPerUnit);
    Scene.scene = new THREE.Scene();
    Scene.model = new THREE.Group();
    Scene.model.scale.y = verticalExaggeration;
    Scene.scene.add(Scene.model);
    Scene.scene.background = null;
    Scene.scene.fog = new THREE.Fog(0x08131e, 250, 640);
    Scene.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.4, 900);
    Scene.camera.position.set(72, 72, 86);
    Scene.controls = new THREE.OrbitControls(Scene.camera, Scene.renderer.domElement);
    Scene.controls.target.set(0, 1.2, 0);
    Scene.controls.enableDamping = true;
    Scene.controls.maxPolarAngle = Math.PI / 2.05;
    Scene.controls.minPolarAngle = 0.12;
    Scene.controls.minDistance = 18; Scene.controls.maxDistance = 240;
    Scene.controls.autoRotateSpeed = 2.5;
    Scene.scene.add(new THREE.AmbientLight(0xa3c1d4, 0.65));
    var sun = new THREE.DirectionalLight(0xe2cca5, 0.75); sun.position.set(-60, 90, 40); Scene.scene.add(sun);
    Scene.scene.add(new THREE.DirectionalLight(0xa3c1d4, 0.18));
    addStarfield();
    updateLaunchProgress(72, 'Building 3D WebGL Terrain Mesh…');
    await waitForPaint();
    buildTerrain(data);
    buildSlab(data.dem);
    buildWatershedBoundary();
    updateLaunchProgress(82, 'Drawing D8 streams and structure markers…');
    await waitForPaint();
    buildDrainageStreams();
    buildWater();
    buildPermanentWater(data);
    buildRoads(data);
    buildOSMBuildings(data);
    addLabels(data);
    initParticles();
    initPin();
    bindPicking();
    Scene.ready = true;
    Scene.applyRainfall(rainfallCm);
    if (Scene.pendingSiteIndex !== null) {
      selectRecommendedSite(Scene.pendingSiteIndex);
      Scene.pendingSiteIndex = null;
    }
    $('placeTitle').textContent = placeName;
    if (!Scene.anim) loop();
  };

  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  var clock = new THREE.Clock(), frame = 0;
  function loop() {
    Scene.anim = requestAnimationFrame(loop);
    var dt = Math.min(clock.getDelta(), 0.05);
    if (!Scene.ready) return;
    stepParticles(dt);
    if (frame % 3 === 0) updateWaterMesh();
    if (Scene.camTween) {
      Scene.camTween.t += dt / Scene.camTween.dur;
      var k = ease(Math.min(1, Scene.camTween.t));
      Scene.camera.position.lerpVectors(Scene.camTween.from, Scene.camTween.to, k);
      Scene.controls.target.lerpVectors(Scene.camTween.fromT, Scene.camTween.toT, k);
      if (Scene.camTween.t >= 1) Scene.camTween = null;
    }
    if (pin && pin.visible) {
      var t = clock.elapsedTime, pulse = (t % 1.6) / 1.6;
      ring.scale.setScalar(1 + pulse * 2); ringMat.opacity = 0.65 * (1 - pulse);
    }
    if (Scene.recordOrbit) {
      Scene.recordOrbit.a += dt;
      var ang = Scene.recordOrbit.a / 24 * Math.PI * 2;
      var r = Scene.recordOrbit.r;
      Scene.camera.position.set(Math.cos(ang) * r, Scene.recordOrbit.y, Math.sin(ang) * r);
      Scene.controls.target.set(0, 1.2, 0);
      Scene.camera.lookAt(Scene.controls.target);
    }
    Scene.controls.autoRotate = Scene.autoOrbit && !Scene.recordOrbit;
    Scene.controls.update();
    if (Scene.starfield) Scene.starfield.material.uniforms.uTime.value = clock.elapsedTime;
    if (Scene.recording) Scene.renderer.autoClear = true;
    Scene.renderer.clear();
    Scene.renderer.render(Scene.scene, Scene.camera);
    if (Scene.resolveFirstRender) {
      var resolveFirstRender = Scene.resolveFirstRender;
      Scene.resolveFirstRender = null;
      resolveFirstRender();
    }
    projectLabels();
    if (Scene.recording) blitRecord();
    if (++frame % 10 === 0 && P.stats) {
      $('sAir').textContent = P.stats.air; $('sRoll').textContent = P.stats.roll; $('sPool').textContent = P.stats.pool;
    }
  }
