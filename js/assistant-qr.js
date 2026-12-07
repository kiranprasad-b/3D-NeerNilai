'use strict';

  function openQrPanel() {
    var center = bbox ? { lat: (bbox.south + bbox.north) / 2, lon: (bbox.west + bbox.east) / 2 } : null;
    var sites = fieldSites().map(function (site, index) {
      var latitude = Number(site.lat), longitude = Number(site.lon);
      return {
        rank: site.rank || index + 1,
        type: site.type || site.typeName || (site.typeKey && structureTypes[site.typeKey].en) || '',
        lat: latitude,
        lon: longitude,
        coordinates: [latitude, longitude],
        catchmentAreaHa: Number(site.catchmentAreaHa || site.areaHa || 0),
        storageVolumeM3: Number(site.storageVolumeM3 || site.storageM3 || 0),
        suitabilityScore: Number(site.score || 0)
      };
    });
    var payload = { version: 1, watershed: placeName, center: center, sites: sites };
    var encoded = encodeURIComponent(JSON.stringify(payload));
    var url = location.href.split('#')[0] + '#verify=' + encoded;
    $('qrVerifyLink').href = url;
    $('qrVerifyLink').textContent = tr('qrLinkLabel');
    $('qrPayload').textContent = JSON.stringify(payload, null, 2);
    $('qrCanvas').innerHTML = '';
    if (window.QRCode) {
      new QRCode($('qrCanvas'), { text: url, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
    } else {
      $('qrCanvas').textContent = tr('qrUnavailable');
    }
    $('qrModal').classList.remove('hidden');
  }
  function loadVerificationHash() {
    var match = location.hash.match(/^#verify=(.+)$/);
    if (!match) return false;
    try {
      verificationPayload = JSON.parse(decodeURIComponent(match[1]));
      if (!verificationPayload || !Array.isArray(verificationPayload.sites)) throw new Error('Invalid QR record');
      verificationPayload.sites = verificationPayload.sites.map(function (site, index) {
        var coordinates = Array.isArray(site.coordinates) ? site.coordinates : [];
        var lat = Number(site.lat !== undefined ? site.lat : coordinates[0]);
        var lon = Number(site.lon !== undefined ? site.lon : coordinates[1]);
        if (!isFinite(lat) || !isFinite(lon)) throw new Error('QR record contains an invalid site coordinate');
        return {
          rank: Number(site.rank) || index + 1,
          type: String(site.type || site.typeName || ''),
          lat: lat,
          lon: lon,
          catchmentAreaHa: Number(site.catchmentAreaHa || site.areaHa || 0),
          storageVolumeM3: Number(site.storageVolumeM3 || site.storageM3 || 0),
          score: Number(site.suitabilityScore || site.score || 0)
        };
      });
      placeName = String(verificationPayload.watershed || placeName);
      var presetKey = Object.keys(watershedPresets).find(function (key) {
        return Math.abs(watershedPresets[key].lat - Number(verificationPayload.center && verificationPayload.center.lat)) < 0.0001
          && Math.abs(watershedPresets[key].lon - Number(verificationPayload.center && verificationPayload.center.lon)) < 0.0001;
      });
      if (presetKey) {
        $('watershedSelect').value = presetKey;
      } else {
        syncWatershedOption(placeName);
      }
      if (verificationPayload.center && isFinite(Number(verificationPayload.center.lat))
        && isFinite(Number(verificationPayload.center.lon))) {
        setBBox(defaultBox(Number(verificationPayload.center.lat), Number(verificationPayload.center.lon)),
          placeName, { skipReverseGeocode: true });
      }
      $('reportPlace').textContent = placeName + ' · field verification';
      updateFieldSiteOptions();
      $('fieldStatus').textContent = uiLanguage === 'ta'
        ? 'QR சரிபார்ப்பு பதிவு ஏற்றப்பட்டது. தள விவரங்களைச் சேர்த்து PDF-ஆக ஏற்றுமதி செய்யவும்.'
        : 'QR verification record loaded. Add field notes and export the PDF.';
      return true;
    } catch (error) {
      console.error('Could not read the field verification QR payload.', error);
      toast(uiLanguage === 'ta' ? 'QR சரிபார்ப்பு தகவலைப் படிக்க முடியவில்லை.' : 'Could not read the QR verification record.');
      return false;
    }
  }
  function answerAdvisorQuestion(question, shouldSpeak) {
    var text = String(question || '').trim(), normalized = text.toLowerCase();
    if (!text) return;
    var presetKey = Object.keys(watershedPresets).find(function (key) {
      return watershedPresets[key].aliases.some(function (alias) {
        return normalized.indexOf(alias.toLowerCase()) >= 0;
      });
    });
    if (presetKey) {
      $('watershedSelect').value = presetKey;
      $('watershedSelect').dispatchEvent(new Event('change'));
      var selectedName = watershedPresets[presetKey].name;
      $('assistantAnswer').textContent = uiLanguage === 'ta'
        ? selectedName + ' நீர்ப்பிடிப்பு தேர்ந்தெடுக்கப்பட்டது.' : 'Selected watershed: ' + selectedName + '.';
      $('assistantAnswer').classList.remove('hidden');
      if (shouldSpeak) speakAdvisor($('assistantAnswer').textContent);
      return;
    }
    if (/build|3d|செய்|உருவாக்க|தொடங்கு/.test(normalized)) {
      $('assistantAnswer').textContent = uiLanguage === 'ta'
        ? '3D நீர்ப்பிடிப்பு உருவாக்கம் தொடங்குகிறது.' : 'Starting the 3D catchment build.';
      $('assistantAnswer').classList.remove('hidden');
      if (shouldSpeak) speakAdvisor($('assistantAnswer').textContent);
      if (!$('simBtn').disabled && !simulationLoading) $('simBtn').click();
      else if (Scene.ready) go3d();
      return;
    }
    var bestQuestion = /best|top|recommend|சிறந்த|முதன்மை/.test(normalized);
    var answer;
    if (!Scene.sitingCandidates || !Scene.sitingCandidates.length) {
      answer = uiLanguage === 'ta'
        ? 'பரிந்துரைகளைப் பெற முதலில் நீர்ப்பிடிப்பை 3D-ஆக உருவாக்கவும்.'
        : 'Build the catchment in 3D first to calculate ranked recommendations.';
    } else if (bestQuestion) {
      var best = Scene.sitingCandidates[0];
      answer = (uiLanguage === 'ta' ? 'சிறந்த இடம் #1: ' : 'Best-ranked site #1: ')
        + structureLabel(best.typeKey) + ' · '
        + best.lat.toFixed(6) + ', ' + best.lon.toFixed(6) + ' · '
        + (uiLanguage === 'ta' ? 'மதிப்பிடப்பட்ட நீர் சேமிப்பு ' : 'estimated storage ')
        + formatVolume(best.storageVolumeM3) + ' · '
        + (uiLanguage === 'ta' ? 'பொருத்த மதிப்பெண் ' : 'suitability score ')
        + best.score.toFixed(0) + '/100.';
      selectRecommendedSite(0);
    } else if (/soil|infiltrat|மண்|ஊடுருவ/.test(normalized) && soilTelemetry) {
      answer = (uiLanguage === 'ta' ? 'மண் ஊடுருவல் மதிப்பீடு ' : 'Estimated soil infiltration is ')
        + soilTelemetry.infiltrationMmHr.toFixed(1) + ' mm/hr; sand '
        + soilTelemetry.sandPct.toFixed(1) + '% and clay ' + soilTelemetry.clayPct.toFixed(1) + '%.';
    } else if (/rain|மழை/.test(normalized)) {
      answer = (uiLanguage === 'ta' ? 'தற்போதைய மழைப்பொழிவு ' : 'Current modeled precipitation is ')
        + (soilTelemetry && soilTelemetry.precipitationMm !== null
          ? soilTelemetry.precipitationMm.toFixed(1) + ' mm.' : 'unavailable.')
        + ' ' + (uiLanguage === 'ta' ? 'காட்சி மழை அமைப்பு ' : 'Simulation rainfall setting ')
        + rainfallCm.toFixed(1) + ' cm.';
    } else if (/slope|சரிவு/.test(normalized)) {
      answer = (uiLanguage === 'ta' ? 'சராசரி நிலச்சரிவு ' : 'Average terrain slope is ')
        + (Scene.analysis ? Scene.analysis.meanSlope.toFixed(2) + '°.' : 'not yet calculated.')
        + (uiLanguage === 'ta' ? ' தளச் சரிவு மற்றும் ஓட்டம் தள ஆய்வில் உறுதிப்படுத்தப்பட வேண்டும்.' : ' Verify slope and drainage on site.');
    } else if (/storage|volume|சேமிப்பு|நீரளவு/.test(normalized)) {
      var firstSite = Scene.sitingCandidates[0];
      answer = firstSite
        ? (uiLanguage === 'ta' ? 'முதன்மை இடத்தின் ஆரம்ப சேமிப்பு மதிப்பீடு ' : 'Top-site preliminary storage estimate is ')
          + formatVolume(firstSite.storageVolumeM3) + '.'
        : (uiLanguage === 'ta' ? '3D ஆய்வுக்குப் பிறகு சேமிப்பு மதிப்பீடு கிடைக்கும்.' : 'Storage estimates are available after the 3D analysis.');
    } else {
      answer = uiLanguage === 'ta'
        ? 'நீர்ப்பிடிப்பு சுருக்கம்: ' + (Scene.sitingCandidates.length) + ' இடங்கள்; சிறந்த இடத்தை கேட்க “சிறந்த இடம் எது?” என்று கேளுங்கள்.'
        : 'Catchment summary: ' + Scene.sitingCandidates.length + ' ranked sites. Ask “Which site is best?” for the top recommendation.';
    }
    $('assistantAnswer').textContent = answer;
    $('assistantAnswer').classList.remove('hidden');
    if (shouldSpeak) speakAdvisor(answer);
  }
  function speakAdvisor(text) {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    window.speechSynthesis.cancel();
    var utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = uiLanguage === 'ta' ? 'ta-IN' : 'en-IN';
    utterance.rate = 0.96;
    window.speechSynthesis.speak(utterance);
  }
  function startVoiceAdvisor() {
    var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      $('assistantStatus').textContent = uiLanguage === 'ta'
        ? 'இந்த உலாவியில் குரல் அறிதல் இல்லை. கேள்வியை தட்டச்சு செய்யலாம்.'
        : 'Speech recognition is unavailable in this browser. You can type a question.';
      return;
    }
    if (speechRecognition) speechRecognition.abort();
    speechRecognition = new Recognition();
    speechRecognition.lang = uiLanguage === 'ta' ? 'ta-IN' : 'en-IN';
    speechRecognition.interimResults = false;
    speechRecognition.maxAlternatives = 1;
    speechRecognition.onstart = function () {
      $('assistantStatus').textContent = uiLanguage === 'ta' ? 'கேட்கிறது…' : 'Listening…';
    };
    speechRecognition.onresult = function (event) {
      var transcript = event.results[0][0].transcript;
      $('assistantQuestion').value = transcript;
      answerAdvisorQuestion(transcript, true);
    };
    speechRecognition.onerror = function (event) {
      $('assistantStatus').textContent = (uiLanguage === 'ta' ? 'குரல் உள்ளீடு தோல்வி: ' : 'Voice input error: ')
        + event.error + (event.error === 'not-allowed' ? ' · microphone permission required' : '');
    };
    speechRecognition.onend = function () {
      if (!$('assistantStatus').textContent.match(/error|தோல்வி/i)) {
        $('assistantStatus').textContent = uiLanguage === 'ta' ? 'குரல் உள்ளீடு முடிந்தது.' : 'Voice input finished.';
      }
    };
    try {
      speechRecognition.start();
    } catch (error) {
      $('assistantStatus').textContent = (uiLanguage === 'ta' ? 'குரலைத் தொடங்க முடியவில்லை: ' : 'Could not start voice input: ')
        + error.message;
    }
  }
  function resizePhoto(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read the selected image.')); };
      reader.onload = function () {
        var image = new Image();
        image.onerror = function () { reject(new Error('Selected file is not a readable image.')); };
        image.onload = function () {
          var scale = Math.min(1, 1400 / Math.max(image.width, image.height));
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(image.width * scale));
          canvas.height = Math.max(1, Math.round(image.height * scale));
          canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.78));
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
