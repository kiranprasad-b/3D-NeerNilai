'use strict';

  function blitRecord() {
    var gl = Scene.renderer.domElement, w = Scene.comp.width, h = Scene.comp.height;
    var ctx = Scene.hud;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#03050a';
    ctx.fillRect(0, 0, w, h);
    var imageScale = Math.min(w / gl.width, h / gl.height);
    var imageWidth = gl.width * imageScale, imageHeight = gl.height * imageScale;
    ctx.drawImage(gl, (w - imageWidth) / 2, (h - imageHeight) / 2, imageWidth, imageHeight);
    var scale = w / 1920, pad = 32 * scale;
    var cardWidth = 640 * scale, cardHeight = 164 * scale;
    ctx.fillStyle = 'rgba(10,14,24,0.72)';
    roundRect(ctx, pad, pad, cardWidth, cardHeight, 22 * scale);
    ctx.fill();
    ctx.fillStyle = '#e8eef8';
    ctx.font = 'bold ' + Math.round(24 * scale) + 'px -apple-system, sans-serif';
    ctx.fillText(placeName, pad + 22 * scale, pad + 50 * scale, cardWidth - 44 * scale);
    ctx.font = 'bold ' + Math.round(17 * scale) + 'px -apple-system, sans-serif';
    var pillX = pad + 18 * scale, pillWidth = cardWidth - 36 * scale;
    var pillHeight = 34 * scale;
    var rainfallText = 'Rainfall  ' + rainfallCm.toFixed(1) + ' cm';
    var sum = (Scene.sitingCandidates || []).length + ' recommended sites · '
      + formatVolume(Scene.harvestableRunoff) + ' harvestable runoff';
    [rainfallText, sum].forEach(function (text, index) {
      var pillY = pad + (62 + index * 42) * scale;
      ctx.fillStyle = 'rgba(245,240,230,0.09)';
      roundRect(ctx, pillX, pillY, pillWidth, pillHeight, 17 * scale);
      ctx.fill();
      ctx.fillStyle = '#c9d5e5';
      ctx.fillText(text, pillX + 14 * scale, pillY + 23 * scale, pillWidth - 28 * scale);
    });
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function updateBudgetAllocationDisplay(sites) {
    var input = $('budgetLakhsInput');
    var rows = $('budgetAllocationRows');
    var status = $('budgetAllocationStatus');
    var budgetText = input.value.trim(), budget = Number(budgetText);
    rows.innerHTML = '';
    if (!budgetText || !isFinite(budget) || budget < 0) {
      Scene.budgetAllocation = null;
      $('budgetTotalCost').textContent = '—';
      $('budgetTotalCapture').textContent = '—';
      status.textContent = 'Enter a non-negative available budget in ₹ Lakhs.';
      return;
    }

    var allocation = optimizeBudgetAllocation(sites || [], budget);
    Scene.budgetAllocation = allocation;
    $('budgetTotalCost').textContent = '₹' + allocation.totalCostLakhs.toFixed(2) + ' L';
    $('budgetTotalCapture').textContent = formatVolume(allocation.totalCaptureM3);
    if (!allocation.sites.length) {
      status.textContent = sites && sites.length
        ? 'No priority structure fits within the available budget.'
        : Scene.ready ? 'No priority structures are available for this catchment.'
          : 'Build the 3D catchment to calculate an allocation.';
      return;
    }
    allocation.sites.forEach(function (site) {
      var row = document.createElement('tr');
      [
        '#' + site.rank,
        site.type,
        '₹' + site.estimatedCostLakhs.toFixed(2),
        formatVolume(site.storageVolumeM3),
        '₹' + site.costPerM3.toFixed(2)
      ].forEach(function (value) {
        var cell = document.createElement('td');
        cell.textContent = value;
        row.appendChild(cell);
      });
      rows.appendChild(row);
    });
    status.textContent = allocation.sites.length + ' of ' + sites.length
      + ' priority structures selected within ₹' + budget.toFixed(2) + ' Lakhs.';
  }

  function exportDossier() {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      toast('PDF library is unavailable. Check your connection and reload the page.');
      return;
    }
    if (!Scene.ready || !Scene.renderer || !Scene.data || !Scene.waterDepth) {
      toast('Build the 3D catchment before exporting the conservation siting report.');
      return;
    }
    var button = $('exportDossierBtn');
    var fieldReportButton = $('exportFieldReportBtn');
    button.disabled = true;
    fieldReportButton.disabled = true;
    try {
      Scene.renderer.render(Scene.scene, Scene.camera);
      var snapshot = Scene.renderer.domElement.toDataURL('image/png');
      var areaKm = Scene.data.watershedAreaKm2;
      var center = lonLatAt(Scene.data.bbox, 0.5, 0.5);
      var counts = countWaterFeatures(Scene.data.waterBodies);
      var budgetText = $('budgetLakhsInput').value.trim();
      var budgetLakhs = budgetText ? Number(budgetText) : NaN;
      var budgetAllocation = optimizeBudgetAllocation(Scene.sitingCandidates, budgetLakhs);
      var jsPDF = window.jspdf.jsPDF;
      var doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      var pageWidth = doc.internal.pageSize.getWidth();
      var pageHeight = doc.internal.pageSize.getHeight();
      var margin = 15;
      var contentWidth = pageWidth - margin * 2;
      var locality = String(placeName || 'Kanniyakumari Catchment').trim();
      var filenameLocality = locality.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9_-]+/gi, '_').replace(/^_+|_+$/g, '') || 'Kanniyakumari';

      doc.setFillColor(10, 18, 14);
      doc.rect(0, 0, pageWidth, 34, 'F');
      doc.setTextColor(245, 240, 230);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.text('3D NEERNILAI', margin, 13);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(190, 204, 175);
      doc.text('DRDA KANNIYAKUMARI  ·  WATER CONSERVATION MASTER PLAN  ·  KKH-12', margin, 19);
      doc.setFontSize(9);
      doc.setTextColor(245, 240, 230);
      doc.text(locality, margin, 27, { maxWidth: contentWidth - 46 });
      doc.setFillColor(80, 102, 48);
      doc.roundedRect(pageWidth - margin - 35, 7, 35, 20, 3, 3, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(226, 236, 206);
      doc.text('SITES', pageWidth - margin - 17.5, 13, { align: 'center' });
      doc.setFontSize(14);
      doc.setTextColor(255, 255, 255);
      doc.text(String(Scene.sitingCandidates.length), pageWidth - margin - 17.5, 22, { align: 'center' });

      doc.setTextColor(84, 99, 73);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text('3D TERRAIN & SITING SNAPSHOT', margin, 41);
      doc.setDrawColor(206, 214, 196);
      doc.setFillColor(242, 244, 238);
      doc.roundedRect(margin, 44, contentWidth, 62, 2, 2, 'FD');
      var imageProperties = doc.getImageProperties(snapshot);
      var imageScale = Math.min((contentWidth - 4) / imageProperties.width, 58 / imageProperties.height);
      var imageWidth = imageProperties.width * imageScale;
      var imageHeight = imageProperties.height * imageScale;
      doc.addImage(snapshot, 'PNG', (pageWidth - imageWidth) / 2, 46 + (58 - imageHeight) / 2, imageWidth, imageHeight);

      doc.setTextColor(84, 99, 73);
      doc.setFontSize(8);
      doc.setFont('helvetica', 'bold');
      doc.text('CATCHMENT WATER RETENTION SUMMARY', margin, 113);
      var rows = [
        ['Catchment centroid', center.lat.toFixed(5) + ', ' + center.lon.toFixed(5)],
        ['Catchment area', areaKm.toFixed(3) + ' km² (' + (areaKm * 100).toFixed(1) + ' ha)'],
        ['Selected rainfall', rainfallCm.toFixed(1) + ' cm'],
        ['Harvestable runoff estimate', formatVolume(Scene.harvestableRunoff)],
        ['Average terrain slope', Scene.analysis.meanSlope.toFixed(2) + '°'],
        ['OSM ponds / reservoirs / canals', counts.ponds + ' / ' + counts.canals]
      ];
      if (soilTelemetry) {
        rows.push(
          ['Open-Meteo soil moisture', soilTelemetry.moisturePct === null ? 'Unavailable' : soilTelemetry.moisturePct.toFixed(1) + '%'],
          ['Open-Meteo current precipitation', soilTelemetry.precipitationMm === null ? 'Unavailable' : soilTelemetry.precipitationMm.toFixed(1) + ' mm'],
          ['Soil sand / clay / silt', soilTelemetry.sandPct.toFixed(1) + '% / '
            + soilTelemetry.clayPct.toFixed(1) + '% / ' + soilTelemetry.siltPct.toFixed(1) + '%'],
          ['Estimated infiltration (screening)', soilTelemetry.infiltrationMmHr.toFixed(1) + ' mm/hr'],
          ['Soil data source', soilTelemetry.soilSource]
        );
      }
      if (activeSoilSeries) {
        rows.push(
          ['Official Soil Series (Symbol)', activeSoilSeries.seriesName + ' (' + activeSoilSeries.symbol + ')'],
          ['Soil Atlas texture', activeSoilSeries.texture],
          ['Soil Atlas permeability class', activeSoilSeries.permeabilityClass],
          ['Soil Atlas water-holding capacity', activeSoilSeries.waterHoldingCapacity],
          ['Soil Atlas effective depth', activeSoilSeries.effectiveDepth]
        );
      }
      var fieldSite = currentFieldSite();
      rows.push(
        ['Field site accessibility', $('fieldAccess').selectedOptions[0].textContent],
        ['Field visual soil check', $('fieldSoil').selectedOptions[0].textContent],
        ['Field photo', fieldPhotoName || 'Not attached']
      );
      if (fieldSite) rows.push([
        'Field verification target',
        '#' + (fieldSite.rank || $('fieldSiteSelect').value) + ' · ' + (fieldSite.type || fieldSite.typeName || '')
          + ' · ' + Number(fieldSite.lat).toFixed(6) + ', ' + Number(fieldSite.lon).toFixed(6)
      ]);
      if (fieldGps) rows.push([
        'Field officer GPS',
        fieldGps.lat.toFixed(6) + ', ' + fieldGps.lon.toFixed(6) + ' ±' + Math.round(fieldGps.accuracy) + ' m'
      ]);
      var y = 117, labelWidth = 52, valueWidth = contentWidth - labelWidth - 6;
      function drawRows(items) {
        items.forEach(function (row, index) {
        var lines = doc.splitTextToSize(row[1], valueWidth);
        var rowHeight = Math.max(7.5, lines.length * 3.6 + 3);
        if (y + rowHeight > pageHeight - 22) {
          doc.addPage();
          y = 18;
        }
        doc.setFillColor(index % 2 ? 247 : 239, index % 2 ? 248 : 243, index % 2 ? 244 : 235);
        doc.roundedRect(margin, y, contentWidth, rowHeight, 1, 1, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(81, 93, 73);
        doc.text(row[0], margin + 2, y + 4.8);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(35, 43, 35);
        doc.text(lines, margin + labelWidth, y + 4.8);
        y += rowHeight + 1;
        });
      }
      drawRows(rows);
      y += 3;
      if (y > pageHeight - 35) { doc.addPage(); y = 18; }
      doc.setTextColor(84, 99, 73);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text('RECOMMENDED CONSERVATION STRUCTURES (TOP 5)', margin, y + 3);
      y += 6;
      var siteRows = Scene.sitingCandidates.map(function (site) {
        return [
          '#' + site.rank + ' ' + structureTypes[site.typeKey].en,
          site.lat.toFixed(6) + ', ' + site.lon.toFixed(6) + ' · ' + site.catchmentAreaHa.toFixed(2)
            + ' ha · ' + formatVolume(site.storageVolumeM3) + ' · INR ' + site.estimatedCostLakhs.toFixed(2)
            + ' L · INR ' + site.costPerM3.toFixed(2) + '/m³ · score ' + site.score.toFixed(0) + '/100'
        ];
      });
      drawRows(siteRows);
      y += 3;
      if (y + 24 > pageHeight - 22) { doc.addPage(); y = 18; }
      doc.setTextColor(84, 99, 73);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text('DRDA / MGNREGA BUDGET ALLOCATION', margin, y + 3);
      y += 7;
      var budgetColumns = [
        { title: 'Priority', width: 14 },
        { title: 'Structure', width: 48 },
        { title: 'Cost (INR L)', width: 25 },
        { title: 'Cost (INR/m³)', width: 30 },
        { title: 'Capture (m³)', width: 34 },
        { title: 'Allocation', width: contentWidth - 151 }
      ];
      function drawBudgetHeader() {
        var x = margin;
        doc.setFillColor(36, 54, 41);
        doc.setTextColor(245, 240, 230);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        budgetColumns.forEach(function (column) {
          doc.rect(x, y, column.width, 8, 'F');
          doc.text(column.title, x + 1.5, y + 5.3, { maxWidth: column.width - 3 });
          x += column.width;
        });
        y += 8;
      }
      function drawBudgetRow(values, index) {
        var cellLines = values.map(function (value, columnIndex) {
          return doc.splitTextToSize(String(value), budgetColumns[columnIndex].width - 3);
        });
        var rowHeight = Math.max(8, Math.max.apply(null, cellLines.map(function (lines) {
          return lines.length;
        })) * 3.2 + 3);
        if (y + rowHeight > pageHeight - 22) {
          doc.addPage();
          y = 18;
          drawBudgetHeader();
        }
        var x = margin;
        doc.setFillColor(index % 2 ? 247 : 239, index % 2 ? 248 : 243, index % 2 ? 244 : 235);
        doc.setDrawColor(220, 225, 214);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(35, 43, 35);
        budgetColumns.forEach(function (column, columnIndex) {
          doc.rect(x, y, column.width, rowHeight, 'FD');
          doc.text(cellLines[columnIndex], x + 1.5, y + 4.5);
          x += column.width;
        });
        y += rowHeight;
      }
      drawBudgetHeader();
      Scene.sitingCandidates.forEach(function (site, index) {
        var allocated = budgetAllocation.sites.indexOf(site) !== -1;
        drawBudgetRow([
          '#' + site.rank,
          structureTypes[site.typeKey].en,
          'INR ' + site.estimatedCostLakhs.toFixed(2),
          'INR ' + site.costPerM3.toFixed(2),
          formatVolume(site.storageVolumeM3),
          allocated ? 'Selected' : 'Not selected'
        ], index);
      });
      drawBudgetRow([
        '',
        'Allocated total / budget',
        'INR ' + budgetAllocation.totalCostLakhs.toFixed(2) + ' L',
        '',
        formatVolume(budgetAllocation.totalCaptureM3),
        'INR ' + budgetLakhs.toFixed(2) + ' L cap'
      ], Scene.sitingCandidates.length);
      y += 3;
      drawRows([
        ['SoR formula · Check Dam', 'INR 4.5L + (storage m³ / 50,000) × INR 2.2L; clamp INR 4.5L–16.0L'],
        ['SoR formula · Percolation / Farm Pond', 'INR 2.5L + (storage m³ / 50,000) × INR 1.8L; clamp INR 2.5L–12.0L'],
        ['SoR formula · Recharge Shaft', 'INR 1.2L + (storage m³ / 50,000) × INR 0.6L; clamp INR 1.0L–3.5L'],
        ['SoR formula · Tank Desilting', 'INR 2.0L + (storage m³ / 50,000) × INR 1.5L; clamp INR 2.0L–10.0L']
      ]);
      if (fieldPhotoData) {
        doc.addPage();
        y = 18;
        doc.setTextColor(84, 99, 73);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.text('FIELD OFFICER GROUND-TRUTHING PHOTO', margin, y);
        y += 8;
        var photoProperties = doc.getImageProperties(fieldPhotoData);
        var photoScale = Math.min(contentWidth / photoProperties.width, 190 / photoProperties.height);
        var photoWidth = photoProperties.width * photoScale;
        var photoHeight = photoProperties.height * photoScale;
        doc.addImage(fieldPhotoData, 'JPEG', margin, y, photoWidth, photoHeight);
        y += photoHeight + 8;
        if (fieldSite) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
          doc.text(
            'Verification site #' + (fieldSite.rank || $('fieldSiteSelect').value) + ' · '
              + Number(fieldSite.lat).toFixed(6) + ', ' + Number(fieldSite.lon).toFixed(6)
              + ' · accessibility: ' + $('fieldAccess').selectedOptions[0].textContent
              + ' · visual soil: ' + $('fieldSoil').selectedOptions[0].textContent,
            margin, y, { maxWidth: contentWidth }
          );
        }
      }
      var disclaimerY = Math.max(y + 5, pageHeight - 16);
      if (disclaimerY > pageHeight - 10) { doc.addPage(); disclaimerY = 18; }
      doc.setDrawColor(177, 188, 165);
      doc.line(margin, disclaimerY - 3, pageWidth - margin, disclaimerY - 3);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(94, 99, 88);
      doc.text(
        'Indicative screening estimate subject to TN Rural Development Schedule of Rates (SoR). Confirm site access, ownership, watershed boundaries, environmental constraints, soils, and structure dimensions with DRDA and qualified local engineers.',
        margin, disclaimerY, { maxWidth: contentWidth }
      );
      doc.save('NeerNilai_DRDA_Water_Conservation_Master_Plan_' + filenameLocality + '.pdf');
      toast('DRDA Water Conservation Master Plan downloaded.');
    } catch (e) {
      console.error('Conservation siting report export failed.', e);
      toast('PDF export failed: ' + (e && e.message ? e.message : 'Unable to create the report.'));
    } finally {
      button.disabled = false;
      fieldReportButton.disabled = false;
    }
  }

  function exportVideo() {
    if (Scene.recording) return;
    var mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=h264', 'video/webm;codecs=vp9', 'video/webm']
      .find(function (m) { return window.MediaRecorder && MediaRecorder.isTypeSupported(m); });
    if (!mime) { toast('MediaRecorder is not supported in this browser.'); return; }
    blitRecord();
    var stream = Scene.comp.captureStream(30);
    var rec, chunks = [];
    try { rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6e6 }); }
    catch (e) { rec = new MediaRecorder(stream); }
    var originalState = {
      cameraPosition: Scene.camera.position.clone(),
      cameraQuaternion: Scene.camera.quaternion.clone(),
      controlsTarget: Scene.controls.target.clone(),
      autoOrbit: Scene.autoOrbit,
      controlsAutoRotate: Scene.controls.autoRotate,
      recordOrbit: Scene.recordOrbit,
      autoClear: Scene.renderer.autoClear
    };
    rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
    rec.onstop = function () {
      Scene.recording = false;
      Scene.recordOrbit = originalState.recordOrbit;
      Scene.camera.position.copy(originalState.cameraPosition);
      Scene.camera.quaternion.copy(originalState.cameraQuaternion);
      Scene.controls.target.copy(originalState.controlsTarget);
      Scene.autoOrbit = originalState.autoOrbit;
      Scene.controls.autoRotate = originalState.controlsAutoRotate;
      Scene.renderer.autoClear = originalState.autoClear;
      $('orbitBtn').classList.toggle('on', originalState.autoOrbit);
      stream.getTracks().forEach(function (track) { track.stop(); });
      var type = rec.mimeType || mime;
      var ext = type.indexOf('mp4') >= 0 ? 'mp4' : 'webm';
      var blob = new Blob(chunks, { type: type });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'neernilai_siting_' + rainfallCm.toFixed(0) + 'cm.' + ext;
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      toast('Saved ' + a.download);
      $('exportBtn').disabled = false; $('exportBtn').textContent = 'Export Video (MP4)';
    };
    var pos = Scene.camera.position;
    Scene.recordOrbit = { a: 0, r: Math.hypot(pos.x, pos.z), y: pos.y };
    Scene.autoOrbit = false; $('orbitBtn').classList.remove('on');
    Scene.recording = true;
    $('exportBtn').disabled = true; $('exportBtn').textContent = 'Recording 6s orbit…';
    rec.start(200);
    setTimeout(function () { try { rec.stop(); } catch (e) {} }, 6200);
  }

  function goMap() {
    $('stage3d').classList.add('hidden');
    $('stageReport').classList.add('hidden');
    $('stageMap').classList.remove('hidden');
    setActiveStage('map');
    Scene.ready = false;
    clearScene();
    setTimeout(function () { if (map) map.invalidateSize(); }, 80);
  }
  function go3d() {
    $('stageMap').classList.add('hidden');
    $('stageReport').classList.add('hidden');
    $('stage3d').classList.remove('hidden');
    setActiveStage('3d');
  }
  function goReport() {
    $('stageMap').classList.add('hidden');
    $('stage3d').classList.add('hidden');
    $('stageReport').classList.remove('hidden');
    updateCostReport();
    setActiveStage('report');
  }

  var simulationLoading = false;
  $('simBtn').addEventListener('click', async function () {
    if (!bbox) return;
    var simButton = $('simBtn');
    simulationLoading = true;
    simButton.disabled = true;
    setLoader(true, 'Preparing the 3D NeerNilai catchment…', 'Connecting elevation, imagery, and OSM watershed features');
    try {
      var data = await ingest(bbox);
      go3d();
      $('loadSub').textContent = 'Extruding terrain, buildings, water layers, and particles';
      var rendered = new Promise(function (resolve) { Scene.resolveFirstRender = resolve; });
      Scene.mount(data);
      await rendered;
      completeLoadSteps();
      $('loadSub').textContent = 'The 3D basin is ready';
      setLoader(false);
      if (!data.buildings.length) toast('No OSM building footprints found — candidate exclusion uses the available map data.');
      else if (data.imagery.source === 'none') toast('Satellite tiles blocked; draped DEM shading instead.');
    } catch (e) {
      Scene.resolveFirstRender = null;
      setLoader(false);
      toast('Could not build the basin. ' + (e && e.message ? e.message : 'Try a smaller area.'));
    } finally {
      simulationLoading = false;
      simButton.disabled = boxKm(bbox).area < 0.01 || boxKm(bbox).area > 25.01;
    }
  });
  $('backBtn').addEventListener('click', goMap);
  $('homeBtn').addEventListener('click', goMap);
  $('reportBtn').addEventListener('click', goReport);
  $('sidebarToggle').addEventListener('click', function () {
    var collapsed = $('mapModal').classList.toggle('is-collapsed');
    document.body.classList.toggle('panel-collapsed', collapsed);
    this.setAttribute('aria-expanded', String(!collapsed));
    this.textContent = collapsed ? '+' : '−';
    this.title = collapsed
      ? (uiLanguage === 'ta' ? 'பலகத்தை விரி' : 'Expand panel')
      : (uiLanguage === 'ta' ? 'பலகத்தைச் சுருக்கு' : 'Collapse panel');
    this.setAttribute('aria-label', this.title);
  });
  $('languageToggle').addEventListener('click', function () {
    setLanguage(uiLanguage === 'ta' ? 'en' : 'ta');
  });
  $('qrOpenBtn').addEventListener('click', openQrPanel);
  $('qrOpenBtn3d').addEventListener('click', openQrPanel);
  $('qrCloseBtn').addEventListener('click', function () { $('qrModal').classList.add('hidden'); });
  $('qrModal').addEventListener('click', function (event) {
    if (event.target === $('qrModal')) $('qrModal').classList.add('hidden');
  });
  $('assistantOpenBtn').addEventListener('click', function () {
    $('assistantPanel').classList.toggle('hidden');
    $('assistantQuestion').focus();
  });
  $('assistantCloseBtn').addEventListener('click', function () { $('assistantPanel').classList.add('hidden'); });
  $('assistantListenBtn').addEventListener('click', startVoiceAdvisor);
  $('assistantAskBtn').addEventListener('click', function () {
    answerAdvisorQuestion($('assistantQuestion').value, false);
  });
  $('assistantQuestion').addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      answerAdvisorQuestion($('assistantQuestion').value, false);
    }
  });
  $('assistantBuildBtn').addEventListener('click', function () {
    if (Scene.ready) go3d();
    else if (!$('simBtn').disabled && !simulationLoading) $('simBtn').click();
    else $('assistantStatus').textContent = uiLanguage === 'ta'
      ? '0.01 முதல் 25 km² வரையிலான நீர்ப்பிடிப்பைத் தேர்ந்தெடுக்கவும்.' : 'Select a catchment between 0.01 and 25 km².';
  });
  $('fieldSiteSelect').addEventListener('change', function () {
    var site = currentFieldSite();
    if (site) $('fieldStatus').textContent = (uiLanguage === 'ta' ? 'தேர்ந்த இடம்: ' : 'Selected site: ')
      + Number(site.lat).toFixed(6) + ', ' + Number(site.lon).toFixed(6);
  });
  $('fieldGpsBtn').addEventListener('click', function () {
    if (!navigator.geolocation) {
      $('fieldGpsStatus').textContent = uiLanguage === 'ta' ? 'இந்த உலாவியில் GPS கிடைக்கவில்லை.' : 'Geolocation is unavailable in this browser.';
      return;
    }
    $('fieldGpsStatus').textContent = uiLanguage === 'ta' ? 'GPS இடத்தைப் பெறுகிறது…' : 'Reading GPS location…';
    navigator.geolocation.getCurrentPosition(function (position) {
      fieldGps = {
        lat: position.coords.latitude,
        lon: position.coords.longitude,
        accuracy: position.coords.accuracy,
        capturedAt: new Date()
      };
      $('fieldGpsStatus').textContent = (uiLanguage === 'ta' ? 'பதிவு செய்த GPS: ' : 'Captured GPS: ')
        + fieldGps.lat.toFixed(6) + ', ' + fieldGps.lon.toFixed(6)
        + ' ±' + Math.round(fieldGps.accuracy) + ' m';
      $('fieldStatus').textContent = uiLanguage === 'ta'
        ? 'GPS தகவல் இந்தச் சாதனத்தில் மட்டும் வைக்கப்படுகிறது.' : 'GPS data stays in this browser session.';
    }, function (error) {
      $('fieldGpsStatus').textContent = (uiLanguage === 'ta' ? 'GPS பெற முடியவில்லை: ' : 'Could not get GPS: ')
        + error.message;
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  });
  $('fieldPhoto').addEventListener('change', async function () {
    var file = this.files && this.files[0];
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      $('fieldStatus').textContent = uiLanguage === 'ta' ? 'படக் கோப்பைத் தேர்ந்தெடுக்கவும்.' : 'Please choose an image file.';
      return;
    }
    $('fieldStatus').textContent = uiLanguage === 'ta' ? 'புகைப்படத்தைச் சுருக்குகிறது…' : 'Compressing photo in this browser…';
    try {
      fieldPhotoData = await resizePhoto(file);
      fieldPhotoName = file.name;
      $('fieldPhotoPreview').src = fieldPhotoData;
      $('fieldPhotoPreview').classList.remove('hidden');
      $('fieldStatus').textContent = (uiLanguage === 'ta' ? 'புகைப்படம் PDF-இல் சேர்க்கத் தயாராக உள்ளது: ' : 'Photo ready for the PDF: ')
        + file.name;
    } catch (error) {
      fieldPhotoData = null;
      fieldPhotoName = '';
      $('fieldStatus').textContent = error.message;
    }
  });
  Array.prototype.forEach.call(document.querySelectorAll('.stage-tab'), function (button) {
    button.addEventListener('click', function () {
      var stage = button.getAttribute('data-stage');
      if (stage === 'map') goMap();
      else if (stage === 'report') goReport();
      else if (Scene.ready) go3d();
      else if (!simulationLoading && !$('simBtn').disabled) $('simBtn').click();
      else if (!simulationLoading) toast('Choose a catchment window between 0.01 and 25 km² to launch the 3D siting lab.');
    });
  });
  $('isoBtn').addEventListener('click', function () {
    Scene.autoOrbit = false; $('orbitBtn').classList.remove('on');
    Scene.camTween = {
      t: 0, dur: 0.9,
      from: Scene.camera.position.clone(), to: new THREE.Vector3(82, 74, 82),
      fromT: Scene.controls.target.clone(), toT: new THREE.Vector3(0, 1.2, 0)
    };
  });
  $('orbitBtn').addEventListener('click', function () {
    Scene.autoOrbit = !Scene.autoOrbit;
    $('orbitBtn').classList.toggle('on', Scene.autoOrbit);
  });
  $('budgetLakhsInput').addEventListener('input', function () {
    updateBudgetAllocationDisplay(Scene.sitingCandidates || []);
  });
  $('exportDossierBtn').addEventListener('click', exportDossier);
  $('exportFieldReportBtn').addEventListener('click', exportDossier);
  $('exportBtn').addEventListener('click', exportVideo);

  bindRainInputs();
  bindReliefInput();
  updateBudgetAllocationDisplay([]);
  applyLanguage('en');
  initMap();
  updateFieldSiteOptions();
  if (loadVerificationHash()) goReport();
