'use strict';

  var NDEM = 256, SIZE = 100, HALF = SIZE / 2, MAXP = 2800, CELL = 2;
  var FLOOR_Y = -4;
  const VERTICAL_EXAGGERATION = 2.2;
  var verticalExaggeration = VERTICAL_EXAGGERATION;
  var $ = function (id) { return document.getElementById(id); };
  var rainfallCm = 12, placeName = 'Pazhayar River Basin – Nagercoil';
  var mapWaterFeatures = [];
  var selectedPourPoint = null;
  var watershedAreaKm2 = null;
  var watershedMask = null;
  var watershedPolygonLatLngs = null;
  var watershedCellResolutionM = null;
  var watershedNameLocked = false;
  var watershedBasins = {
    kodayaru: { en: 'Kodayaru Basin', ta: 'கோதையாறு வடிநிலம்' },
    palayaru: { en: 'Palayaru Basin', ta: 'பழையாறு வடிநிலம்' },
    valliyar: { en: 'Valliyar Basin', ta: 'வள்ளியாறு வடிநிலம்' },
    hanumannadi: { en: 'Hanumannadi Basin', ta: 'அனுமன்நதி வடிநிலம்' }
  };
  var watershedPresets = {
    pazhayar: { name: 'Pazhayar River Basin – Nagercoil', nameTa: 'பழையாறு வடிநிலம் – நாகர்கோவில்', basin: 'palayaru', lat: 8.1833, lon: 77.4119, aliases: ['pazhayar', 'palayaru', 'பழையாறு', 'பழையாறு வடிநிலம்', 'நாகர்கோவில்'] },
    pechiparai: { name: 'Pechiparai Foothills – Thiruvattar', nameTa: 'பேச்சிப்பாறை அடிவாரம் – திருவட்டாறு', basin: 'kodayaru', lat: 8.4486, lon: 77.2625, aliases: ['pechiparai', 'பேச்சிப்பாறை', 'திருவட்டாறு'] },
    kodayar: { name: 'Kodayar Upper Catchment – Kalkulam', nameTa: 'கோதையாறு மேல் நீர்ப்பிடிப்பு – கல்குளம்', basin: 'kodayaru', lat: 8.3210, lon: 77.3150, aliases: ['kodayar', 'கோதையாறு', 'கல்குளம்'] },
    perunchani: { name: 'Perunchani Dam Catchment – Kalkulam', nameTa: 'பெருஞ்சாணி அணை நீர்ப்பிடிப்பு – கல்குளம்', basin: 'kodayaru', lat: 8.3585, lon: 77.3820, aliases: ['perunchani', 'பெருஞ்சாணி', 'பெருஞ்சாணி அணை'] },
    chittar: { name: 'Chittar I & II Catchment – Thiruvattar', nameTa: 'சிற்றாறு I & II நீர்ப்பிடிப்பு – திருவட்டாறு', basin: 'kodayaru', lat: 8.3920, lon: 77.2780, aliases: ['chittar', 'chithar', 'சிற்றாறு', 'சித்தாறு'] },
    paralayar: { name: 'Paralayar Catchment – Vilavancode', nameTa: 'பரளியாறு நீர்ப்பிடிப்பு – விளவங்கோடு', basin: 'kodayaru', lat: 8.3120, lon: 77.2350, aliases: ['paralayar', 'பரளியாறு', 'விளவங்கோடு'] },
    kuzhithuraiyar: { name: 'Kuzhithuraiyar Basin – Thengapattanam', nameTa: 'குழித்துறையாறு வடிநிலம் – தேங்காப்பட்டணம்', basin: 'kodayaru', lat: 8.2410, lon: 77.1750, aliases: ['kuzhithuraiyar', 'குழித்துறையாறு', 'தேங்காப்பட்டணம்'] },
    suchindram: { name: 'Suchindram Tank Cascade – Agastheeswaram', nameTa: 'சுசீந்திரம் குளத் தொடர் – அகஸ்தீஸ்வரம்', basin: 'palayaru', lat: 8.1565, lon: 77.4650, aliases: ['suchindram', 'சுசீந்திரம்', 'அகஸ்தீஸ்வரம்'] },
    vembanur: { name: 'Vembanur–Theroor Wetland System – Thovalai', nameTa: 'வெம்பனூர்–தேரூர் ஈரநில அமைப்பு – தோவாளை', basin: 'palayaru', lat: 8.1815, lon: 77.4560, aliases: ['vembanur', 'theroor', 'வெம்பனூர்', 'தேரூர்'] },
    manakudy: { name: 'Manakudy Coastal Estuary – Rajakkamangalam', nameTa: 'மணக்குடி கடலோர கழிமுகம் – ராஜாக்கமங்கலம்', basin: 'palayaru', lat: 8.0960, lon: 77.4840, aliases: ['manakudy', 'மணக்குடி', 'ராஜாக்கமங்கலம்'] },
    valliyar: { name: 'Valliyar River Basin – Manavalakurichi', nameTa: 'வள்ளியாறு வடிநிலம் – மணவாளக்குறிச்சி', basin: 'valliyar', lat: 8.1480, lon: 77.3060, aliases: ['valliyar', 'வள்ளியாறு', 'மணவாளக்குறிச்சி'] },
    hanumannadi: { name: 'Hanumannadi Basin – Eastern Region', nameTa: 'அனுமன்நதி வடிநிலம் – கிழக்குப் பகுதி', basin: 'hanumannadi', lat: 8.2540, lon: 77.5210, aliases: ['hanumannadi', 'hanuman nadi', 'அனுமன்நதி', 'அனுமன் நதி'] }
  };
  var uiLanguage = 'en';
  var soilTelemetry = null;
  var activeSoilSeries = null;
  var telemetryRequestId = 0;
  var fieldPhotoData = null;
  var fieldPhotoName = '';
  var fieldGps = null;
  var speechRecognition = null;
  var languageText = {
    ta: {
      selectCatchment: 'நீர்ப்பிடிப்பு பகுதியைத் தேர்ந்தெடு',
      qrButton: 'கள ஆய்வு QR',
      recommendedTop5: 'பரிந்துரைக்கப்படும் நீர்ப்பாதுகாப்பு அமைப்புகள் (முதல் 5)',
      watershedLabel: 'நீர்ப்பிடிப்பு / வட்டார விரைவு தேர்வு',
      siteListEmpty: '3D நீர்ப்பிடிப்பை உருவாக்கி பொருத்தமான இடங்களை வரிசைப்படுத்தவும்.',
      retentionSummary: 'நீர்ப்பிடிப்பு நீர் தேக்க சுருக்கம்',
      harvestableRunoff: 'சேகரிக்கக்கூடிய மழைநீர்',
      averageSlope: 'சராசரி நிலச்சரிவு',
      osmPonds: 'OSM குளங்கள் / நீர்த்தேக்கங்கள்',
      osmCanals: 'OSM கால்வாய்கள்',
      telemetryTitle: 'மண் & பருவமழை நேரடி தகவல்',
      soilMoisture: 'மண் ஈரப்பதம்',
      livePrecipitation: 'நேரடி மழைப்பொழிவு',
      sandFraction: 'மணல்',
      clayFraction: 'களிமண்',
      siltFraction: 'வண்டல் மண்',
      infiltrationRate: 'ஊடுருவல் மதிப்பீடு',
      soilSeriesLabel: 'அதிகாரப்பூர்வ மண் தொடர்',
      soilAtlasEdition: '1998 மண் அட்லஸ்',
      soilTextureLabel: 'மண் அமைப்பு',
      soilPermeabilityLabel: 'ஊடுருவல் வகுப்பு',
      soilWaterHoldingLabel: 'நீர் தாங்கும் திறன்',
      soilEffectiveDepthLabel: 'செயல்திறன் மண் ஆழம்',
      launchLab: '3D நீர்நிலை தளத்தைத் தொடங்கு',
      viewSummary: 'நீர்ப்பிடிப்பு சுருக்கத்தைப் பார்',
      backToMap: '← வரைபடத்திற்குத் திரும்பு',
      exportPdf: 'DRDA நீர்வளப் பாதுகாப்பு முதன்மைத் திட்டம் (PDF)',
      siteStructure: 'இடம் / அமைப்பு',
      exactGps: 'துல்லிய GPS',
      upstreamCatchment: 'மேல்நிலை நீர்ப்பிடிப்பு',
      estimatedStorage: 'மதிப்பிடப்பட்ட சேமிப்பு',
      suitabilityScore: 'பொருத்த மதிப்பெண்',
      fieldVerification: 'கள அலுவலர் சரிபார்ப்பு',
      fieldVerificationHelp: 'இட அணுகல், மண் தோற்றம் மற்றும் தளப் புகைப்படத்தை பதிவு செய்யவும்.',
      fieldSite: 'சரிபார்க்கும் பரிந்துரைக்கப்பட்ட இடம்',
      siteAccessibility: 'தள அணுகல்',
      soilVisualCheck: 'மண் காட்சி ஆய்வு',
      captureGps: 'எனது GPS இடத்தைப் பதிவு செய்',
      attachSitePhoto: 'தளப் புகைப்படம் இணைக்க',
      assistantTitle: 'குரல் & கள ஆலோசகர்',
      listen: 'கேட்கவும்',
      askAdvisor: 'கேள்வி கேள்',
      build3d: '3D உருவாக்கு',
      qrTitle: 'கள ஆய்வு QR சரிபார்ப்பு',
      qrHostingNote: 'களத் தொலைபேசியில் திறக்க, இந்தப் பக்கம் இணையத்தில் வழங்கப்பட வேண்டும்; file:// இணைப்பு பகிர முடியாது.',
      stageMap: '1. நீர்ப்பிடிப்பு தேர்வு',
      stage3d: '2. 3D இடத் தேர்வு',
      stageReport: '3. நீர்ப்பிடிப்பு சுருக்கம்',
      rainfallLabel: 'மழைப்பொழிவு',
      verticalExaggeration: 'செங்குத்து மிகைப்படுத்தல்',
      summaryNote: 'ஆரம்ப நிலை மதிப்பீடு; சேமிப்பு அளவு 30% ஓட்டக் குணகத்தைப் பயன்படுத்துகிறது, பொறியியல் வடிவமைப்பு அல்ல.',
      qrUnavailable: 'QR நூலகம் கிடைக்கவில்லை. இணைப்பை பயன்படுத்தி சரிபார்ப்பைத் திறக்கவும்.',
      qrLinkLabel: 'மொபைல் சரிபார்ப்பு இணைப்பைத் திறக்கவும்',
      selectedCatchment: 'தேர்ந்த நீர்ப்பிடிப்பு',
      catchmentArea: 'நீர்ப்பிடிப்பு பரப்பு',
      gridResolution: 'கட்ட அளவு',
      pourPointMode: 'பாய்வு புள்ளி வடிநிலம் · இயக்கத்தில்',
      searchPlaceholder: 'கன்னியாகுமரி இடம் / நீர்ப்பிடிப்பைத் தேடு…',
      drawHint: 'வரைபடத்தில் நீர்ப்பிடிப்பு DEM சாளரத்தை வரையவும்',
      districtCatchment: 'கன்னியாகுமரி நீர்ப்பிடிப்பு',
      normalMonsoon: 'சாதாரண பருவமழை',
      heavyDownpour: '10 ஆண்டு கனமழை',
      cycloneRain: 'புயல் / மேக வெடிப்பு',
      siteInspectionTitle: 'இட ஆய்வு',
      rainfallScenario: 'மழைப்பொழிவு சூழல்',
      customRainfall: 'தனிப்பயன் மழை அளவு',
      rainInputAria: 'சென்டிமீட்டரில் தனிப்பயன் மழை அளவு',
      reportKicker: 'KKH-12 · ஆரம்ப நீர்ப்பிடிப்பு ஆய்வு',
      reportRunoff: 'மதிப்பிடப்பட்ட சேகரிக்கக்கூடிய மழைநீர்',
      reportRunoffNote: 'மழை அடிப்படையிலான ஓட்ட மதிப்பீடு; உள்ளூர் நீரியல் தரவால் சரிபார்க்கவும்.',
      reportSlopeNote: '256 × 256 வடிகட்டிய உயரக் கட்டத்திலிருந்து கணக்கிடப்பட்டது.',
      reportOsm: 'வரைபடத்தில் கண்ட OSM குளங்கள் / நீர்த்தேக்கங்கள் / கால்வாய்கள்',
      reportOsmNote: 'நீர்நிலை பன்முகங்கள் மற்றும் கால்வாய் வழிகளிலிருந்து எண்ணிக்கை.',
      reportTopStorage: 'முதன்மை பரிந்துரைக்கப்பட்ட இடத்தின் சேமிப்பு மதிப்பீடு',
      basisAssumptions: 'அடிப்படை & கருதுகோள்கள்',
      screeningBasis: 'AWS Terrarium / Copernicus GLO-30 உயரம், D8 ஓட்டச் சேர்க்கை, தேர்ந்த மழை அளவு, OSM தகவல் மற்றும் ஆரம்ப ஓட்டக் குணகத்தைப் பயன்படுத்திய மதிப்பீடு. இது கணக்கெடுப்பு, வடிவமைப்பு அல்லது நிதி மதிப்பீடு அல்ல.',
      fieldConfirmNote: 'செயல்படுத்துவதற்கு முன் நில அணுகல், உரிமை, நீர்ப்பிடிப்பு எல்லை, சுற்றுச்சூழல் கட்டுப்பாடுகள், மண், உபரி நீர்வழி உயரம் மற்றும் அமைப்பு பரிமாணங்களை DRDA மற்றும் தகுதியான உள்ளூர் பொறியாளர்களுடன் உறுதிப்படுத்தவும்.',
      gpsPrivacy: 'GPS விருப்பமானது; பொத்தானை அழுத்திய பிறகே கோரப்படும்.',
      selectCatchmentReason: '0.01 முதல் 25 km² வரையிலான நீர்ப்பிடிப்பைத் தேர்ந்தெடுக்கவும்.'
    },
    en: {
      selectCatchment: 'Select Catchment Area',
      qrButton: 'QR Field Verification',
      recommendedTop5: 'Recommended Conservation Structures (Top 5)',
      watershedLabel: 'Watershed / block quick select',
      siteListEmpty: 'Build the 3D catchment to rank suitable structure locations.',
      retentionSummary: 'Catchment Water Retention Summary',
      harvestableRunoff: 'Harvestable runoff',
      averageSlope: 'Average terrain slope',
      osmPonds: 'OSM ponds / reservoirs',
      osmCanals: 'OSM canals',
      telemetryTitle: 'Soil & Monsoon Telemetry',
      soilMoisture: 'Soil moisture',
      livePrecipitation: 'Live precipitation',
      sandFraction: 'Sand',
      clayFraction: 'Clay',
      siltFraction: 'Silt',
      infiltrationRate: 'Estimated infiltration',
      soilSeriesLabel: 'Official Soil Series',
      soilAtlasEdition: '1998 Soil Atlas',
      soilTextureLabel: 'Texture',
      soilPermeabilityLabel: 'Permeability class',
      soilWaterHoldingLabel: 'Water-holding capacity',
      soilEffectiveDepthLabel: 'Effective depth',
      launchLab: 'Launch 3D NeerNilai Siting Lab',
      viewSummary: 'View Catchment Water Summary',
      backToMap: '← Back to Map',
      exportPdf: 'Download DRDA Water Conservation Master Plan (PDF)',
      siteStructure: 'Site / structure',
      exactGps: 'Exact GPS',
      upstreamCatchment: 'Upstream catchment',
      estimatedStorage: 'Estimated storage',
      suitabilityScore: 'Suitability score',
      fieldVerification: 'Field Officer Ground-Truthing Verification',
      fieldVerificationHelp: 'Log site access, visual soil condition, and a field photo.',
      fieldSite: 'Recommended site to verify',
      siteAccessibility: 'Site accessibility',
      soilVisualCheck: 'Visual soil check',
      captureGps: 'Capture my GPS location',
      attachSitePhoto: 'Attach site photo',
      assistantTitle: 'Voice & Field Advisor',
      listen: 'Listen',
      askAdvisor: 'Ask',
      build3d: 'Build 3D',
      qrTitle: 'QR Field Verification',
      qrHostingNote: 'For field-phone access, host this page on the web; a file:// link cannot be shared.',
      stageMap: '1. Watershed Selection',
      stage3d: '2. 3D Siting Lab',
      stageReport: '3. Catchment Summary',
      rainfallLabel: 'Rainfall',
      verticalExaggeration: 'Vertical exaggeration',
      summaryNote: 'Indicative screening; estimated storage uses a preliminary 30% runoff coefficient, not engineered capacity.',
      qrUnavailable: 'QR library unavailable. Open the link to continue field verification.',
      qrLinkLabel: 'Open mobile verification link',
      selectedCatchment: 'Selected catchment',
      catchmentArea: 'Catchment area',
      gridResolution: 'Grid spacing',
      pourPointMode: 'Pour-point watershed · ON',
      searchPlaceholder: 'Search Kanniyakumari locality or watershed…',
      drawHint: 'Drag a rectangle on the map to define the buffered DEM window',
      districtCatchment: 'Kanniyakumari catchment',
      normalMonsoon: 'Normal Monsoon',
      heavyDownpour: '10-Year Heavy Downpour',
      cycloneRain: 'Cyclone / Cloudburst Event',
      siteInspectionTitle: 'Siting inspection',
      rainfallScenario: 'Rainfall scenario',
      customRainfall: 'Custom rainfall depth',
      rainInputAria: 'Custom rainfall in centimeters',
      reportKicker: 'KKH-12 · Preliminary watershed screening',
      reportRunoff: 'Estimated harvestable runoff volume',
      reportRunoffNote: 'Rainfall-derived runoff estimate; validate with local hydrology.',
      reportSlopeNote: 'Computed from the 256 × 256 filtered elevation grid.',
      reportOsm: 'Mapped OSM ponds / reservoirs / canals',
      reportOsmNote: 'Feature counts from water polygons and canal ways.',
      reportTopStorage: 'Storage estimate at top-ranked candidate',
      basisAssumptions: 'Basis & assumptions',
      screeningBasis: 'Screening estimates use AWS Terrarium / Copernicus GLO-30 elevation, D8 flow accumulation, the selected rainfall depth, OSM context, and a preliminary runoff coefficient. These results are not a survey, design, or funding estimate.',
      fieldConfirmNote: 'Confirm land access, ownership, watershed boundaries, environmental constraints, soil, spillway levels, and structure dimensions with DRDA and qualified local engineers before implementation.',
      gpsPrivacy: 'GPS is optional and requested only after pressing the button.',
      selectCatchmentReason: 'Select a catchment area between 0.01 and 25 km².'
    }
  };

  function tr(key) {
    return languageText[uiLanguage][key] || languageText.en[key] || key;
  }
  function setLanguage(language) {
    uiLanguage = language === 'en' ? 'en' : 'ta';
    document.documentElement.lang = uiLanguage;
    $('languageToggle').setAttribute('aria-label', uiLanguage === 'ta' ? 'Switch to English' : 'தமிழுக்கு மாற்று');
    var homeLabel = uiLanguage === 'ta' ? 'வரைபடத்திற்குத் திரும்பு' : 'Back to catchment map';
    $('homeBtn').title = homeLabel;
    $('homeBtn').setAttribute('aria-label', homeLabel);
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) {
      var key = el.getAttribute('data-i18n');
      if (languageText[uiLanguage][key]) el.textContent = tr(key);
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-placeholder]'), function (el) {
      el.placeholder = tr(el.getAttribute('data-i18n-placeholder'));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-aria-label]'), function (el) {
      el.setAttribute('aria-label', tr(el.getAttribute('data-i18n-aria-label')));
    });
    Array.prototype.forEach.call($('watershedSelect').querySelectorAll('option'), function (option) {
      var preset = watershedPresets[option.value];
      if (preset) option.textContent = uiLanguage === 'ta' ? preset.nameTa : preset.name;
    });
    Array.prototype.forEach.call($('watershedSelect').querySelectorAll('optgroup[data-basin]'), function (group) {
      var basin = watershedBasins[group.getAttribute('data-basin')];
      if (basin) group.label = basin[uiLanguage];
    });
    var selectedPreset = watershedPresets[$('watershedSelect').value];
    if (selectedPreset) $('search').value = uiLanguage === 'ta' ? selectedPreset.nameTa : selectedPreset.name;
    var advisorLabel = uiLanguage === 'ta'
      ? 'குரல் உதவியாளர் / Voice & Field Advisor' : 'Voice & Field Advisor / குரல் உதவியாளர்';
    $('assistantOpenBtn').setAttribute('aria-label', advisorLabel);
    $('assistantOpenBtn').title = advisorLabel;
    $('assistantOpenLabel').textContent = advisorLabel;
    $('assistantStatus').textContent = uiLanguage === 'ta'
      ? 'தமிழ் அல்லது English-ல் பேசவும்; தட்டச்சும் செய்யலாம்.' : 'Speak in Tamil or English, or type a question.';
    $('assistantQuestion').placeholder = uiLanguage === 'ta'
      ? 'சிறந்த இடம் எது? / Which site is best?' : 'Which site is best? / சிறந்த இடம் எது?';
    $('qrHelp').textContent = uiLanguage === 'ta'
      ? 'இந்த நீர்ப்பிடிப்பு மற்றும் பரிந்துரைக்கப்பட்ட இடங்களுக்கான மொபைல் சரிபார்ப்பைத் திறக்க ஸ்கேன் செய்யவும்.'
      : 'Scan to open the mobile ground-truthing record for this catchment.';
    if ($('qrVerifyLink').getAttribute('href') !== '#') $('qrVerifyLink').textContent = tr('qrLinkLabel');
    refreshDynamicLabels();
    updateCatchmentSummary();
  }
  function applyLanguage(language) {
    setLanguage(language);
  }
  /* ---------- Geo ---------- */

  var kanniyakumariSoilSeries = {
    Mdm: { name: 'Marthandam', texture: 'Sandy clay loam', permeabilityClass: 'Moderately slow', waterHoldingCapacity: 'Medium', effectiveDepth: 'Very deep (>100 cm)' },
    Tvt: { name: 'Thiruvattar', texture: 'Sandy clay loam', permeabilityClass: 'Moderately slow', waterHoldingCapacity: 'Medium', effectiveDepth: 'Very deep (>100 cm)' },
    Nvd: { name: 'Navalkadu', texture: 'Sandy clay', permeabilityClass: 'Slow', waterHoldingCapacity: 'High', effectiveDepth: 'Very deep (>100 cm)' },
    Tky: { name: 'Thuckalay', texture: 'Sandy clay loam', permeabilityClass: 'Slow', waterHoldingCapacity: 'High', effectiveDepth: 'Very deep (>100 cm)' },
    Clc: { name: 'Colachal', texture: 'Sandy clay loam', permeabilityClass: 'Moderately rapid', waterHoldingCapacity: 'Medium', effectiveDepth: 'Very deep (>100 cm)' },
    Scm: { name: 'Suchindram', texture: 'Sandy clay', permeabilityClass: 'Slow', waterHoldingCapacity: 'High', effectiveDepth: 'Very deep (>100 cm)' },
    Kml: { name: 'Kumarakovil', texture: 'Sandy loam', permeabilityClass: 'Rapid', waterHoldingCapacity: 'Low', effectiveDepth: 'Moderately deep (25–50 cm)' },
    Kki: { name: 'Kanniyakumari', texture: 'Sand', permeabilityClass: 'Very rapid', waterHoldingCapacity: 'Very low', effectiveDepth: 'Very deep (>100 cm)' },
    Tgp: { name: 'Thengaipattinam', texture: 'Sand', permeabilityClass: 'Very rapid', waterHoldingCapacity: 'Very low', effectiveDepth: 'Very deep (>100 cm)' },
    Tpd: { name: 'Thengampudur', texture: 'Sandy clay loam', permeabilityClass: 'Moderately slow', waterHoldingCapacity: 'Medium', effectiveDepth: 'Very deep (>100 cm)' },
    Aby: { name: 'Aramboly', texture: 'Sandy clay loam', permeabilityClass: 'Moderately slow', waterHoldingCapacity: 'Medium', effectiveDepth: 'Very deep (>100 cm)' },
    Ktm: { name: 'Kottaram', texture: 'Sandy clay', permeabilityClass: 'Slow', waterHoldingCapacity: 'High', effectiveDepth: 'Deep (50–100 cm)' },
    Thr: { name: 'Therur', texture: 'Sandy clay', permeabilityClass: 'Slow', waterHoldingCapacity: 'High', effectiveDepth: 'Very deep (>100 cm)' },
    Dpm: { name: 'Dharmapuram', texture: 'Sandy clay loam', permeabilityClass: 'Moderately slow', waterHoldingCapacity: 'Medium', effectiveDepth: 'Very deep (>100 cm)' },
    Mlc: { name: 'Mullucode', texture: 'Sandy loam', permeabilityClass: 'Rapid', waterHoldingCapacity: 'Low', effectiveDepth: 'Moderately deep (25–50 cm)' },
    Tkd: { name: 'Thalakudi', texture: 'Sandy loam', permeabilityClass: 'Rapid', waterHoldingCapacity: 'Low', effectiveDepth: 'Moderately deep (25–50 cm)' },
    Klk: { name: 'Kalkulam', texture: 'Sandy loam', permeabilityClass: 'Moderately slow', waterHoldingCapacity: 'Medium', effectiveDepth: 'Very deep (>100 cm)' },
    Tvl: { name: 'Thovalai', texture: 'Sandy clay loam', permeabilityClass: 'Moderately rapid', waterHoldingCapacity: 'Medium', effectiveDepth: 'Very deep (>100 cm)' }
  };
  var watershedSoilSeries = {
    pechiparai: { primary: 'Tvt', secondary: ['Mdm'] },
    kodayar: { primary: 'Mdm', secondary: ['Nvd'] },
    perunchani: { primary: 'Nvd', secondary: ['Tvt'] },
    chittar: { primary: 'Tvt', secondary: ['Tky'] },
    paralayar: { primary: 'Mdm', secondary: ['Mlc'] },
    kuzhithuraiyar: { primary: 'Tgp', secondary: ['Mdm'] },
    pazhayar: { primary: 'Thr', secondary: ['Scm', 'Tpd'] },
    suchindram: { primary: 'Scm', secondary: ['Thr'] },
    vembanur: { primary: 'Thr', secondary: ['Scm'] },
    manakudy: { primary: 'Kki', secondary: ['Tpd', 'Dpm'] },
    valliyar: { primary: 'Clc', secondary: ['Tky'] },
    hanumannadi: { primary: 'Aby', secondary: ['Ktm', 'Tvl'] }
  };
