let migrationData = null;
let mapInstance = null;
let mapFullInstance = null;
let currentProvince = null;
let predictionChart = null;
let causeChart = null;
let historicalChart = null;
let allPredictionsChart = null;
let homeChart = null;
let geoJSONCache = null;
let impactChart = null;
let provinceSentimentChart = null;

const API_URL = '/api/v1';
const CURRENT_YEAR = 1405;

const CATEGORY_MAP = {
    'economic': 'اقتصادی',
    'climate': 'اقلیمی',
    'security': 'امنیتی',
    'education': 'آموزشی',
    'infrastructure': 'زیرساختی',
    'family': 'خانوادگی',
    'health': 'سلامت'
};

let provinceNewsCache = {};
let provinceNewsTimestamp = {};
const PROVINCE_NEWS_TTL = 300000;

let impactDataCache = null;
let impactDataTimestamp = null;
const IMPACT_TTL = 300000;

async function loadData() {
    try {
        const response = await fetch(`${API_URL}/provinces`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        migrationData = await response.json();
        console.log('✅ داده‌ها بارگذاری شدند');
        initApp();
    } catch (error) {
        console.error('❌ خطا:', error);
        document.getElementById('statsGrid').innerHTML = `
            <div class="stat-card" style="grid-column:1/-1;text-align:center;padding:40px;color:var(--red);border-color:rgba(248,113,113,0.2);">
                <div style="font-size:48px;margin-bottom:12px;">⚠️</div>
                <div style="font-weight:600;font-size:16px;">خطا در ارتباط با سرور</div>
                <small style="color:var(--text-muted);">مطمئن شوید بکند در حال اجراست</small>
                <br><small style="color:var(--text-muted);font-family:monospace;font-size:12px;">python main.py</small>
            </div>
        `;
    }
}

function initApp() {
    updateStats();
    populateProvinceSelect();
    populateImpactProvinceSelect();
    populateReportTable();
    initMap();
    initMapFull();
    loadNews('all');
    setupNavigation();
    setupSearchAndSort();
    setupMobileNav();
    setupEnterKeySearch();
    renderHomeChart();
}

function setupMobileNav() {
    const toggle = document.querySelector('.nav-toggle');
    const menu = document.querySelector('.nav-menu');
    if (toggle && menu) {
        toggle.addEventListener('click', () => {
            menu.classList.toggle('open');
        });
    }
}

function setupNavigation() {
    const links = document.querySelectorAll('.nav-menu li a');
    links.forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const page = link.dataset.page;
            showPage(page);
            links.forEach(l => l.classList.remove('active'));
            link.classList.add('active');
            const menu = document.querySelector('.nav-menu');
            if (menu) menu.classList.remove('open');
        });
    });
}

function showPage(pageName) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const target = document.getElementById(`page-${pageName}`);
    if (target) target.classList.add('active');
    
    if (pageName === 'map' && mapFullInstance) {
        setTimeout(() => mapFullInstance.invalidateSize(), 350);
    }
    if (pageName === 'home' && mapInstance) {
        setTimeout(() => mapInstance.invalidateSize(), 350);
    }
    
    if (pageName === 'news-impact') {
        setTimeout(() => {
            loadGlobalNewsImpact();
            populateImpactProvinceSelect();
        }, 300);
    }
    
    if (pageName === 'predict') {
        setTimeout(() => {
            populateProvinceSelect();
            populateImpactProvinceSelect();
        }, 300);
    }
}

function updateStats() {
    if (!migrationData) return;
    
    const provinces = migrationData.provinces;
    let total = 0;
    let top = { net: -Infinity, name: '' };
    let crisis = { net: Infinity, name: '' };
    let positive = 0;

    provinces.forEach(p => {
        total += p.incoming || 0;
        if (p.net > top.net) top = p;
        if (p.net < crisis.net) crisis = p;
        if (p.net > 0) positive++;
    });

    document.getElementById('totalMigrants').textContent = total.toLocaleString('fa-IR');
    document.getElementById('topProvince').textContent = top.name || '-';
    document.getElementById('topProvinceVal').textContent = (top.net || 0).toLocaleString('fa-IR') + ' نفر';
    document.getElementById('crisisProvince').textContent = crisis.name || '-';
    document.getElementById('crisisProvinceVal').textContent = (crisis.net || 0).toLocaleString('fa-IR') + ' نفر';
    document.getElementById('positiveCount').textContent = positive;
}

function showProvinceInfoFromRow(row) {
    try {
        const data = JSON.parse(row.dataset.province);
        showProvinceInfo(data);
        showPage('home');
    } catch (e) {
        console.error('خطا در parse:', e);
    }
}

function showProvinceInfoFromRowByData(provinceName) {
    if (!migrationData) {
        setTimeout(() => showProvinceInfoFromRowByData(provinceName), 500);
        return;
    }
    const province = migrationData.provinces.find(p => p.name === provinceName);
    if (province) {
        showProvinceInfo(province);
        showPage('home');
    } else {
        console.warn('⚠️ استان یافت نشد:', provinceName);
    }
}

function initMap() {
    const container = document.getElementById('map');
    if (!container) return;

    mapInstance = L.map('map', {
        center: [32.5, 53.5],
        zoom: 5,
        zoomControl: false,
        minZoom: 4.5,
        maxZoom: 7,
        maxBounds: [[24, 40], [41, 68]],
        maxBoundsViscosity: 1.0
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap, &copy; CartoDB',
        subdomains: 'abcd'
    }).addTo(mapInstance);

    loadGeoJSON(mapInstance, false);
}

function initMapFull() {
    const container = document.getElementById('mapFull');
    if (!container) return;

    mapFullInstance = L.map('mapFull', {
        center: [32.5, 53.5],
        zoom: 5,
        zoomControl: true,
        minZoom: 4.5,
        maxZoom: 7,
        maxBounds: [[24, 40], [41, 68]],
        maxBoundsViscosity: 1.0
    });

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap, &copy; CartoDB',
        subdomains: 'abcd'
    }).addTo(mapFullInstance);

    loadGeoJSON(mapFullInstance, true);
}

async function loadGeoJSON(map, isFull) {
    try {
        if (!geoJSONCache) {
            const response = await fetch('assets/map/iran-provinces.geojson');
            if (!response.ok) throw new Error('GeoJSON not found');
            geoJSONCache = await response.json();
        }
        
        const data = geoJSONCache;
        const provinces = migrationData.provinces;
        
        function getColor(net) {
            if (net > 30000) return '#4ade80';
            if (net > 10000) return '#22d3ee';
            if (net > -5000) return '#fbbf24';
            if (net > -15000) return '#fb923c';
            return '#f87171';
        }

        function findProvince(name) {
            if (!name) return null;
            let clean = name.replace(/^استان\s*/g, '').trim();
            
            const nameMap = {
                'کهکیلویه': 'کهگیلویه و بویراحمد',
                'کهگیلویه': 'کهگیلویه و بویراحمد',
                'بویراحمد': 'کهگیلویه و بویراحمد',
                'چهارمحال': 'چهارمحال و بختیاری',
                'سیستان': 'سیستان و بلوچستان',
                'بلوچستان': 'سیستان و بلوچستان',
                'خراسان رضوی': 'خراسان رضوی',
                'خراسان شمالی': 'خراسان شمالی',
                'خراسان جنوبی': 'خراسان جنوبی',
                'آذربایجان شرقی': 'آذربایجان شرقی',
                'آذربایجان غربی': 'آذربایجان غربی'
            };
            
            for (const [key, value] of Object.entries(nameMap)) {
                if (clean.includes(key) || key.includes(clean)) {
                    clean = value;
                    break;
                }
            }
            
            for (const p of provinces) {
                if (p.name === clean || p.id === clean) return p;
            }
            
            for (const p of provinces) {
                if (p.name.includes(clean) || clean.includes(p.name)) return p;
            }
            
            const map = {
                'tehran': 'تهران', 'karaj': 'البرز', 'tabriz': 'آذربایجان شرقی',
                'isfahan': 'اصفهان', 'mashhad': 'خراسان رضوی', 'shiraz': 'فارس',
                'ahvaz': 'خوزستان', 'kerman': 'کرمان', 'yazd': 'یزد'
            };
            
            const lower = clean.toLowerCase();
            for (const [en, fa] of Object.entries(map)) {
                if (lower.includes(en)) return provinces.find(p => p.name === fa);
            }
            
            return null;
        }

        L.geoJSON(data, {
            style: function(feature) {
                const name = feature.properties?.province_name || feature.properties?.name || '';
                const province = findProvince(name);
                
                if (province) {
                    return {
                        color: 'rgba(34,211,238,0.3)',
                        weight: 1.5,
                        opacity: 0.6,
                        fillColor: getColor(province.net),
                        fillOpacity: 0.75
                    };
                }
                return {
                    color: 'rgba(255,255,255,0.05)',
                    weight: 1,
                    opacity: 0.15,
                    fillColor: '#1a2a3a',
                    fillOpacity: 0.3
                };
            },
            onEachFeature: function(feature, layer) {
                const name = feature.properties?.province_name || feature.properties?.name || '';
                const province = findProvince(name);
                
                if (province) {
                    layer.bindPopup(`
                        <div style="font-family:sans-serif;direction:rtl;padding:4px;min-width:180px;">
                            <b style="font-size:16px;color:#22d3ee;">${province.name}</b><br>
                            <span style="color:#4ade80;">ورودی: ${province.incoming.toLocaleString('fa-IR')}</span><br>
                            <span style="color:#f87171;">خروجی: ${province.outgoing.toLocaleString('fa-IR')}</span><br>
                            <b style="font-size:14px;color:${province.net > 0 ? '#4ade80' : '#f87171'}">
                                خالص: ${province.net > 0 ? '+' : ''}${province.net.toLocaleString('fa-IR')}
                            </b>
                        </div>
                    `);
                    
                    layer.on('click', function() {
                        showProvinceInfo(province);
                        if (!isFull) {
                            document.getElementById('panelContent').scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }
                    });
                    
                    layer.on('mouseover', function() {
                        this.setStyle({ weight: 3, opacity: 1, fillOpacity: 0.9 });
                        this.bringToFront();
                    });
                    
                    layer.on('mouseout', function() {
                        this.setStyle({
                            weight: 1.5,
                            opacity: 0.6,
                            fillColor: getColor(province.net),
                            fillOpacity: 0.75
                        });
                    });
                }
            }
        }).addTo(map);

        map.fitBounds([[25, 44], [40, 64]]);
        map.setZoom(5);
    } catch (err) {
        console.error('❌ خطا در بارگذاری نقشه:', err);
    }
}

async function showProvinceInfo(province) {
    currentProvince = province;
    const panel = document.getElementById('panelContent');
    
    const causeNames = {
        economic: 'اقتصادی',
        education: 'آموزشی',
        climate: 'اقلیمی',
        security: 'امنیتی',
        infrastructure: 'زیرساختی',
        family: 'خانوادگی',
        health: 'سلامت'
    };
    
    let mainCause = '';
    let maxP = 0;
    if (province.causes) {
        Object.entries(province.causes).forEach(([k, v]) => {
            if (v > maxP) { maxP = v; mainCause = causeNames[k] || k; }
        });
    }
    
    const netClass = province.net > 0 ? 'positive' : (province.net < 0 ? 'negative' : 'neutral');
    const emoji = province.net > 0 ? '📈' : (province.net < 0 ? '📉' : '➖');
    
    panel.innerHTML = `
        <div class="province-info">
            <h2>${emoji} ${province.name}</h2>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0;">
                <div style="background:rgba(74,222,128,0.06);padding:10px;border-radius:10px;text-align:center;border:1px solid rgba(74,222,128,0.06);">
                    <div style="font-size:10px;color:var(--text-muted);">ورودی</div>
                    <div style="font-size:20px;font-weight:700;color:#4ade80;">${province.incoming.toLocaleString('fa-IR')}</div>
                </div>
                <div style="background:rgba(248,113,113,0.06);padding:10px;border-radius:10px;text-align:center;border:1px solid rgba(248,113,113,0.06);">
                    <div style="font-size:10px;color:var(--text-muted);">خروجی</div>
                    <div style="font-size:20px;font-weight:700;color:#f87171;">${province.outgoing.toLocaleString('fa-IR')}</div>
                </div>
            </div>
            <div style="background:rgba(0,0,0,0.25);padding:14px;border-radius:10px;text-align:center;margin-bottom:10px;border:1px solid var(--accent-border);">
                <div style="font-size:10px;color:var(--text-muted);">خالص مهاجرت</div>
                <div class="net ${netClass}" style="font-size:28px;">${province.net > 0 ? '+' : ''}${province.net.toLocaleString('fa-IR')}</div>
                <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
                    علت اصلی: <span style="color:var(--cyan);">${mainCause || 'نامشخص'}</span>
                </div>
            </div>
            
            <div id="provinceImpactContainer" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
                <div style="background:rgba(0,0,0,0.2);padding:10px;border-radius:8px;text-align:center;border:1px solid var(--accent-border);">
                    <div style="font-size:10px;color:var(--text-muted);">📰 تاثیر اخبار</div>
                    <div style="font-size:20px;font-weight:700;color:var(--text-muted);">⏳ در حال دریافت...</div>
                </div>
                <div style="background:rgba(0,0,0,0.2);padding:10px;border-radius:8px;text-align:center;border:1px solid var(--accent-border);">
                    <div style="font-size:10px;color:var(--text-muted);">😊 احساسات اخبار</div>
                    <div style="font-size:16px;font-weight:700;color:var(--text-muted);">⏳ در حال دریافت...</div>
                </div>
            </div>
            
            <div id="provinceSentimentContainer" style="display:none;background:rgba(0,0,0,0.15);border-radius:10px;padding:12px;margin-bottom:10px;border:1px solid var(--accent-border);">
                <div style="font-size:11px;color:var(--text-muted);margin-bottom:6px;">📊 تحلیل احساسات اخبار استان</div>
                <div style="height:120px;">
                    <canvas id="provinceInfoSentimentChart"></canvas>
                </div>
                <div style="display:flex;justify-content:center;gap:16px;margin-top:6px;font-size:10px;color:var(--text-muted);">
                    <span><span style="display:inline-block;width:12px;height:12px;background:#4ade80;border-radius:3px;vertical-align:middle;margin-left:4px;"></span> مثبت</span>
                    <span><span style="display:inline-block;width:12px;height:12px;background:#fbbf24;border-radius:3px;vertical-align:middle;margin-left:4px;"></span> خنثی</span>
                    <span><span style="display:inline-block;width:12px;height:12px;background:#f87171;border-radius:3px;vertical-align:middle;margin-left:4px;"></span> منفی</span>
                </div>
            </div>
            
            <div class="charts-container">
                <div class="chart-box">
                    <h4>📈 پیش‌بینی ۵ سال آینده</h4>
                    <canvas id="predictionChart"></canvas>
                </div>
                <div class="chart-box">
                    <h4>📊 علل مهاجرت</h4>
                    <canvas id="causeChart"></canvas>
                </div>
                <div class="chart-box full-width">
                    <h4>📉 روند تاریخی</h4>
                    <canvas id="historicalChart"></canvas>
                </div>
            </div>
        </div>
    `;
    
    setTimeout(() => {
        renderPredictionChart(province);
        renderCauseChart(province);
        renderHistoricalChart(province);
    }, 50);
    
    loadProvinceImpactAsync(province.name);
}

async function loadProvinceImpactAsync(provinceName) {
    try {
        const cacheKey = provinceName;
        if (provinceNewsCache[cacheKey] && provinceNewsTimestamp[cacheKey]) {
            const age = Date.now() - provinceNewsTimestamp[cacheKey];
            if (age < PROVINCE_NEWS_TTL) {
                updateProvinceImpactUI(provinceName, provinceNewsCache[cacheKey]);
                return;
            }
        }
        
        const impactResponse = await fetch(`${API_URL}/news-impact/${encodeURIComponent(provinceName)}?limit=10`);
        let newsImpact = null;
        let provinceNews = [];
        
        if (impactResponse.ok) {
            newsImpact = await impactResponse.json();
        }
        
        const newsResponse = await fetch(`${API_URL}/news-with-analysis?limit=20&force_fresh=false`);
        if (newsResponse.ok) {
            const newsData = await newsResponse.json();
            provinceNews = (newsData.news || []).filter(n => 
                n.province === provinceName || 
                provinceName.includes(n.province) || 
                n.province.includes(provinceName)
            );
        }
        
        const data = {
            impact: newsImpact,
            news: provinceNews
        };
        
        provinceNewsCache[cacheKey] = data;
        provinceNewsTimestamp[cacheKey] = Date.now();
        
        updateProvinceImpactUI(provinceName, data);
        
    } catch (e) {
        console.warn('⚠️ خطا در دریافت اخبار استان:', e);
        const container = document.getElementById('provinceImpactContainer');
        if (container) {
            container.innerHTML = `
                <div style="grid-column:1/-1;text-align:center;padding:10px;color:var(--text-muted);font-size:12px;">
                    ⚠️ خطا در دریافت اخبار
                </div>
            `;
        }
    }
}

function updateProvinceImpactUI(provinceName, data) {
    const impact = data.impact;
    const provinceNews = data.news || [];
    
    const impactPercent = impact?.impact_percent || 0;
    const impactColor = impactPercent > 5 ? 'var(--red)' : (impactPercent < -5 ? 'var(--green)' : 'var(--gold)');
    const impactEmoji = impactPercent > 5 ? '⬆️' : (impactPercent < -5 ? '⬇️' : '➖');
    
    let sentimentText = '😐 خنثی';
    const sent = impact?.avg_sentiment || 0;
    if (sent < -0.3) sentimentText = '😰 بسیار منفی';
    else if (sent < -0.1) sentimentText = '😟 منفی';
    else if (sent < 0.1) sentimentText = '😐 خنثی';
    else if (sent < 0.3) sentimentText = '🙂 مثبت';
    else sentimentText = '😊 بسیار مثبت';
    const sentColor = sent < -0.2 ? 'var(--red)' : (sent < 0 ? 'var(--gold)' : 'var(--green)');
    
    let impactMessage = '➖ تاثیر قابل توجهی نداشته';
    if (impactPercent > 5) impactMessage = '⚠️ اخبار منفی باعث افزایش خروجی شده';
    else if (impactPercent < -5) impactMessage = '✅ اخبار مثبت باعث کاهش خروجی شده';
    
    const container = document.getElementById('provinceImpactContainer');
    if (container) {
        container.innerHTML = `
            <div style="background:rgba(0,0,0,0.2);padding:10px;border-radius:8px;text-align:center;border:1px solid var(--accent-border);">
                <div style="font-size:10px;color:var(--text-muted);">📰 تاثیر اخبار</div>
                <div style="font-size:24px;font-weight:700;color:${impactColor};">${impactPercent > 0 ? '+' : ''}${impactPercent.toFixed(1)}%</div>
                <div style="font-size:10px;color:var(--text-muted);">${impactEmoji} ${impactMessage}</div>
            </div>
            <div style="background:rgba(0,0,0,0.2);padding:10px;border-radius:8px;text-align:center;border:1px solid var(--accent-border);">
                <div style="font-size:10px;color:var(--text-muted);">😊 احساسات اخبار</div>
                <div style="font-size:20px;font-weight:700;color:${sentColor};">${sentimentText}</div>
                <div style="font-size:10px;color:var(--text-muted);">${impact?.news_count || 0} خبر</div>
            </div>
        `;
    }
    
    const sentimentContainer = document.getElementById('provinceSentimentContainer');
    if (sentimentContainer && provinceNews.length > 0) {
        sentimentContainer.style.display = 'block';
        setTimeout(() => {
            renderProvinceInfoSentimentChart(provinceNews);
        }, 100);
    } else if (sentimentContainer) {
        sentimentContainer.style.display = 'none';
    }
}

function renderProvinceInfoSentimentChart(newsList) {
    const container = document.getElementById('provinceInfoSentimentChart');
    if (!container) return;
    
    if (window.provinceInfoSentimentChart) {
        window.provinceInfoSentimentChart.destroy();
    }
    
    const sentiments = newsList.map(n => n.sentiment?.polarity || 0);
    const positive = sentiments.filter(s => s > 0.1).length;
    const negative = sentiments.filter(s => s < -0.1).length;
    const neutral = sentiments.length - positive - negative;
    
    window.provinceInfoSentimentChart = new Chart(container, {
        type: 'doughnut',
        data: {
            labels: ['مثبت', 'خنثی', 'منفی'],
            datasets: [{
                data: [positive, neutral, negative],
                backgroundColor: ['#4ade80', '#fbbf24', '#f87171'],
                borderWidth: 0,
                hoverOffset: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: false
                }
            },
            cutout: '60%'
        }
    });
}

async function renderPredictionChart(province) {
    const ctx = document.getElementById('predictionChart');
    if (!ctx) return;
    
    try {
        const response = await fetch(`${API_URL}/predict/province/${encodeURIComponent(province.name)}?years=5`);
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const data = await response.json();
        
        let historicalData = { years: [], net: [], incoming: [], outgoing: [] };
        try {
            const histResponse = await fetch(`${API_URL}/historical/${encodeURIComponent(province.name)}`);
            if (histResponse.ok) {
                historicalData = await histResponse.json();
            }
        } catch (e) {
            console.warn('⚠️ داده تاریخی موجود نیست');
        }
        
        if (predictionChart) predictionChart.destroy();
        
        if (data.detail || !data.predictions || data.predictions.length === 0) {
            ctx.parentElement.innerHTML = `<div style="color:var(--red);font-size:12px;text-align:center;padding:20px;">⚠️ ${data.detail || 'داده‌ای موجود نیست'}</div>`;
            return;
        }
        
        const histLabels = historicalData.years || [];
        const histValues = historicalData.net || [];
        const forecastLabels = data.predictions.map((p, i) => `${CURRENT_YEAR + i + 1}`);
        const forecastValues = data.predictions.map(p => p.predicted_net);
        const upperBounds = data.predictions.map(p => p.upper_bound);
        const lowerBounds = data.predictions.map(p => p.lower_bound);
        
        let allLabels = [];
        let allHistData = [];
        let allForecastData = [];
        let allUpperData = [];
        let allLowerData = [];
        
        for (let i = 0; i < histLabels.length; i++) {
            allLabels.push(histLabels[i]);
            allHistData.push(histValues[i] || 0);
            allForecastData.push(null);
            allUpperData.push(null);
            allLowerData.push(null);
        }
        
        if (histLabels.length > 0 && forecastLabels.length > 0) {
            allLabels.push('⏳');
            allHistData.push(null);
            allForecastData.push(null);
            allUpperData.push(null);
            allLowerData.push(null);
        }
        
        const startIdx = allLabels.length;
        for (let i = 0; i < forecastLabels.length; i++) {
            allLabels.push(forecastLabels[i]);
            allHistData.push(null);
            allForecastData.push(forecastValues[i] || 0);
            allUpperData.push(upperBounds[i] || 0);
            allLowerData.push(lowerBounds[i] || 0);
        }
        
        predictionChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: allLabels,
                datasets: [
                    {
                        label: '📊 داده‌های تاریخی',
                        data: allHistData,
                        borderColor: 'rgba(34, 211, 238, 0.7)',
                        backgroundColor: 'rgba(34, 211, 238, 0.05)',
                        fill: true,
                        tension: 0.3,
                        borderWidth: 2,
                        pointRadius: 4,
                        pointBackgroundColor: 'rgba(34, 211, 238, 0.6)',
                        spanGaps: false
                    },
                    {
                        label: '🔮 پیش‌بینی',
                        data: allForecastData,
                        borderColor: '#f5c542',
                        backgroundColor: 'rgba(245, 197, 66, 0.06)',
                        fill: true,
                        tension: 0.4,
                        borderWidth: 3,
                        borderDash: [8, 5],
                        pointRadius: 6,
                        pointBackgroundColor: '#f5c542',
                        pointBorderColor: '#060b18',
                        pointBorderWidth: 2,
                        pointStyle: 'triangle',
                        spanGaps: false
                    },
                    {
                        label: 'محدوده اطمینان بالا',
                        data: allUpperData,
                        borderColor: 'rgba(245, 197, 66, 0.15)',
                        backgroundColor: 'rgba(245, 197, 66, 0.05)',
                        fill: false,
                        tension: 0.4,
                        pointRadius: 0,
                        borderDash: [3, 3],
                        borderWidth: 1,
                        spanGaps: false
                    },
                    {
                        label: 'محدوده اطمینان پایین',
                        data: allLowerData,
                        borderColor: 'rgba(245, 197, 66, 0.15)',
                        backgroundColor: 'rgba(245, 197, 66, 0.05)',
                        fill: '-1',
                        tension: 0.4,
                        pointRadius: 0,
                        borderDash: [3, 3],
                        borderWidth: 1,
                        spanGaps: false
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        labels: {
                            color: '#bccce0',
                            font: { size: 9 },
                            boxWidth: 12,
                            padding: 8,
                            usePointStyle: true
                        }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(6,11,24,0.95)',
                        borderColor: 'rgba(245,197,66,0.15)',
                        borderWidth: 1,
                        callbacks: {
                            label: function(context) {
                                if (context.parsed.y === null || context.parsed.y === undefined) return null;
                                let label = context.dataset.label || '';
                                if (label) label += ': ';
                                label += context.parsed.y.toLocaleString('fa-IR') + ' نفر';
                                return label;
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        grid: { color: 'rgba(255,255,255,0.03)' },
                        ticks: { 
                            color: '#bccce0', 
                            font: { size: 8 },
                            callback: function(value) {
                                return value.toLocaleString('fa-IR');
                            }
                        }
                    },
                    x: {
                        grid: { color: 'rgba(255,255,255,0.03)' },
                        ticks: { 
                            color: '#bccce0', 
                            font: { size: 8 },
                            callback: function(value) {
                                return value === '⏳' ? '⏳' : value;
                            }
                        }
                    }
                }
            }
        });
        
    } catch (error) {
        console.error('❌ خطا:', error);
        ctx.parentElement.innerHTML = `<div style="color:var(--red);font-size:12px;text-align:center;padding:20px;">⚠️ خطا در دریافت داده‌ها</div>`;
    }
}

function renderCauseChart(province) {
    const ctx = document.getElementById('causeChart');
    if (!ctx) return;
    
    if (causeChart) causeChart.destroy();
    
    if (!province.causes || Object.keys(province.causes).length === 0) {
        ctx.parentElement.innerHTML = `<div style="color:var(--text-muted);font-size:12px;text-align:center;padding:30px;">هیچ داده‌ای موجود نیست</div>`;
        return;
    }
    
    const causeNames = {
        economic: 'اقتصادی', climate: 'اقلیمی', security: 'امنیتی',
        education: 'آموزشی', infrastructure: 'زیرساختی', family: 'خانوادگی', health: 'سلامت'
    };
    
    const colors = ['#4ade80', '#34d399', '#f87171', '#fbbf24', '#a78bfa', '#fb923c', '#22d3ee'];
    const labels = Object.keys(province.causes).map(k => causeNames[k] || k);
    const values = Object.values(province.causes);
    
    causeChart = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: labels,
            datasets: [{
                data: values,
                backgroundColor: colors.slice(0, values.length),
                borderWidth: 0,
                hoverOffset: 8
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { color: '#bccce0', font: { size: 8 }, boxWidth: 10, padding: 6, usePointStyle: true }
                }
            },
            cutout: '65%'
        }
    });
}

async function renderHistoricalChart(province) {
    const ctx = document.getElementById('historicalChart');
    if (!ctx) return;
    
    try {
        const response = await fetch(`${API_URL}/historical/${encodeURIComponent(province.name)}`);
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const data = await response.json();
        
        if (historicalChart) historicalChart.destroy();
        
        if (!data.years || data.years.length === 0) {
            ctx.parentElement.innerHTML = `<div style="color:var(--text-muted);font-size:12px;text-align:center;padding:30px;">داده‌های تاریخی موجود نیست</div>`;
            return;
        }
        
        historicalChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: data.years,
                datasets: [
                    {
                        label: 'ورودی',
                        data: data.incoming || [],
                        borderColor: '#4ade80',
                        backgroundColor: 'rgba(74,222,128,0.05)',
                        fill: true,
                        tension: 0.3,
                        borderWidth: 2,
                        pointRadius: 3,
                        pointBackgroundColor: '#4ade80'
                    },
                    {
                        label: 'خروجی',
                        data: data.outgoing || [],
                        borderColor: '#f87171',
                        backgroundColor: 'rgba(248,113,113,0.05)',
                        fill: true,
                        tension: 0.3,
                        borderWidth: 2,
                        pointRadius: 3,
                        pointBackgroundColor: '#f87171'
                    },
                    {
                        label: 'خالص',
                        data: data.net || [],
                        borderColor: '#f5c542',
                        borderWidth: 3,
                        tension: 0.3,
                        pointRadius: 4,
                        pointBackgroundColor: '#f5c542',
                        pointBorderColor: '#060b18',
                        pointBorderWidth: 2
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        labels: { color: '#bccce0', font: { size: 9 }, boxWidth: 12, padding: 8, usePointStyle: true }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(6,11,24,0.95)',
                        borderColor: 'rgba(245,197,66,0.15)',
                        borderWidth: 1,
                        callbacks: {
                            label: function(context) {
                                return context.dataset.label + ': ' + context.parsed.y.toLocaleString('fa-IR') + ' نفر';
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        grid: { color: 'rgba(255,255,255,0.03)' },
                        ticks: { 
                            color: '#bccce0', 
                            font: { size: 8 },
                            callback: function(value) {
                                return value.toLocaleString('fa-IR');
                            }
                        }
                    },
                    x: {
                        grid: { color: 'rgba(255,255,255,0.03)' },
                        ticks: { color: '#bccce0', font: { size: 8 } }
                    }
                }
            }
        });
        
    } catch (error) {
        console.error('❌ خطا:', error);
        ctx.parentElement.innerHTML = `<div style="color:var(--red);font-size:12px;text-align:center;padding:20px;">⚠️ خطا در دریافت داده‌ها</div>`;
    }
}

async function renderHomeChart() {
    if (!migrationData) {
        setTimeout(renderHomeChart, 500);
        return;
    }

    const ctx = document.getElementById('homeChart');
    if (!ctx) return;

    try {
        let historicalYears = [];
        let historicalValues = [];
        
        try {
            const promises = migrationData.provinces.map(p => 
                fetch(`${API_URL}/historical/${encodeURIComponent(p.name)}`)
                    .then(res => res.ok ? res.json() : null)
                    .catch(() => null)
            );
            const results = await Promise.all(promises);
            const validResults = results.filter(r => r && r.years && r.years.length > 0);
            
            if (validResults.length > 0) {
                const yearMap = {};
                validResults.forEach(r => {
                    r.years.forEach((year, i) => {
                        if (!yearMap[year]) yearMap[year] = [];
                        if (r.net && r.net[i] !== undefined && r.net[i] !== null) {
                            yearMap[year].push(r.net[i]);
                        }
                    });
                });
                
                const sortedYears = Object.keys(yearMap)
                    .filter(y => parseInt(y) >= 1390)
                    .sort((a, b) => parseInt(a) - parseInt(b));
                
                historicalYears = sortedYears;
                historicalValues = sortedYears.map(y => {
                    const vals = yearMap[y].filter(v => v !== null && v !== undefined);
                    return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
                });
            }
        } catch (e) {
            console.warn('⚠️ خطا در دریافت داده‌های تاریخی:', e);
        }

        let forecastYears = [];
        let forecastValues = [];
        let forecastUpper = [];
        let forecastLower = [];

        try {
            const response = await fetch(`${API_URL}/predict/all?years=10`);
            if (response.ok) {
                const data = await response.json();
                
                if (data.predictions && data.predictions.length > 0) {
                    const allValues = data.predictions.map(p => p.predictions.map(x => x.predicted_net));
                    const allUpper = data.predictions.map(p => p.predictions.map(x => x.upper_bound));
                    const allLower = data.predictions.map(p => p.predictions.map(x => x.lower_bound));
                    
                    forecastYears = data.predictions[0].predictions.map((p, i) => CURRENT_YEAR + i + 1);
                    forecastValues = forecastYears.map((_, i) => {
                        let sum = 0, count = 0;
                        allValues.forEach(arr => { 
                            if (arr[i] !== undefined && arr[i] !== null) { 
                                sum += arr[i] || 0; 
                                count++; 
                            } 
                        });
                        return count > 0 ? sum / count : 0;
                    });
                    forecastUpper = forecastYears.map((_, i) => {
                        let sum = 0, count = 0;
                        allUpper.forEach(arr => { 
                            if (arr[i] !== undefined && arr[i] !== null) { 
                                sum += arr[i] || 0; 
                                count++; 
                            } 
                        });
                        return count > 0 ? sum / count : 0;
                    });
                    forecastLower = forecastYears.map((_, i) => {
                        let sum = 0, count = 0;
                        allLower.forEach(arr => { 
                            if (arr[i] !== undefined && arr[i] !== null) { 
                                sum += arr[i] || 0; 
                                count++; 
                            } 
                        });
                        return count > 0 ? sum / count : 0;
                    });
                }
            }
        } catch (e) {
            console.warn('⚠️ خطا در دریافت پیش‌بینی:', e);
        }

        let allYears = [...historicalYears];
        let allValues = [...historicalValues];
        let allUpper = [...historicalValues];
        let allLower = [...historicalValues];
        
        forecastYears.forEach((year, i) => {
            if (year <= 1415) {
                allYears.push(year);
                allValues.push(forecastValues[i] || 0);
                allUpper.push(forecastUpper[i] || 0);
                allLower.push(forecastLower[i] || 0);
            }
        });

        const filteredIndices = allYears.map((y, i) => y <= 1415 ? i : -1).filter(i => i >= 0);
        const finalYears = filteredIndices.map(i => allYears[i]);
        const finalValues = filteredIndices.map(i => allValues[i]);
        const finalUpper = filteredIndices.map(i => allUpper[i]);
        const finalLower = filteredIndices.map(i => allLower[i]);

        const splitIndex = historicalYears.length > 0 ? historicalYears.length - 1 : 0;

        let gapLabels = [];
        let gapHistData = [];
        let gapForecastData = [];
        let gapUpperData = [];
        let gapLowerData = [];

        for (let i = 0; i <= splitIndex && i < finalYears.length; i++) {
            gapLabels.push(finalYears[i]);
            gapHistData.push(finalValues[i]);
            gapForecastData.push(null);
            gapUpperData.push(null);
            gapLowerData.push(null);
        }

        if (splitIndex < finalYears.length - 1) {
            gapLabels.push('⏳');
            gapHistData.push(null);
            gapForecastData.push(null);
            gapUpperData.push(null);
            gapLowerData.push(null);
        }

        for (let i = splitIndex + 1; i < finalYears.length; i++) {
            gapLabels.push(finalYears[i]);
            gapHistData.push(null);
            gapForecastData.push(finalValues[i]);
            gapUpperData.push(finalUpper[i]);
            gapLowerData.push(finalLower[i]);
        }

        if (homeChart) homeChart.destroy();

        homeChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: gapLabels,
                datasets: [
                    {
                        label: '📊 داده‌های تاریخی',
                        data: gapHistData,
                        borderColor: 'rgba(34, 211, 238, 0.8)',
                        backgroundColor: 'rgba(34, 211, 238, 0.06)',
                        fill: true,
                        tension: 0.3,
                        borderWidth: 2.5,
                        pointRadius: 4,
                        pointBackgroundColor: 'rgba(34, 211, 238, 0.6)',
                        spanGaps: false
                    },
                    {
                        label: '🔮 پیش‌بینی',
                        data: gapForecastData,
                        borderColor: '#f5c542',
                        backgroundColor: 'rgba(245, 197, 66, 0.08)',
                        fill: true,
                        tension: 0.4,
                        borderWidth: 3,
                        borderDash: [8, 5],
                        pointRadius: 6,
                        pointBackgroundColor: '#f5c542',
                        pointBorderColor: '#060b18',
                        pointBorderWidth: 2,
                        pointStyle: 'triangle',
                        spanGaps: false
                    },
                    {
                        label: 'محدوده اطمینان بالا',
                        data: gapUpperData,
                        borderColor: 'rgba(245, 197, 66, 0.15)',
                        backgroundColor: 'rgba(245, 197, 66, 0.03)',
                        fill: false,
                        tension: 0.4,
                        pointRadius: 0,
                        borderDash: [3, 3],
                        borderWidth: 1,
                        spanGaps: false
                    },
                    {
                        label: 'محدوده اطمینان پایین',
                        data: gapLowerData,
                        borderColor: 'rgba(245, 197, 66, 0.15)',
                        backgroundColor: 'rgba(245, 197, 66, 0.05)',
                        fill: '-1',
                        tension: 0.4,
                        pointRadius: 0,
                        borderDash: [3, 3],
                        borderWidth: 1,
                        spanGaps: false
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: {
                        labels: {
                            color: '#bccce0',
                            font: { size: 11 },
                            boxWidth: 14,
                            padding: 12,
                            usePointStyle: true
                        }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(6,11,24,0.95)',
                        borderColor: 'rgba(245,197,66,0.2)',
                        borderWidth: 1,
                        padding: 12,
                        callbacks: {
                            label: function(context) {
                                if (context.parsed.y === null || context.parsed.y === undefined) return null;
                                let label = context.dataset.label || '';
                                if (label) label += ': ';
                                label += context.parsed.y.toLocaleString('fa-IR') + ' نفر';
                                return label;
                            }
                        }
                    }
                },
                scales: {
                    y: {
                        grid: { color: 'rgba(255,255,255,0.04)' },
                        ticks: {
                            color: '#bccce0',
                            font: { size: 10 },
                            callback: function(value) {
                                return value.toLocaleString('fa-IR');
                            }
                        }
                    },
                    x: {
                        grid: { color: 'rgba(255,255,255,0.04)' },
                        ticks: {
                            color: '#bccce0',
                            font: { size: 10 },
                            maxRotation: 45,
                            callback: function(value) {
                                return value === '⏳' ? '⏳' : value;
                            }
                        }
                    }
                },
                interaction: {
                    intersect: false,
                    mode: 'index'
                }
            }
        });

        console.log('✅ نمودار صفحه اصلی با گپ بارگذاری شد');

    } catch (error) {
        console.error('❌ خطا در رسم نمودار صفحه اصلی:', error);
        ctx.parentElement.innerHTML = `
            <div style="color:var(--red);text-align:center;padding:40px;">
                ⚠️ خطا در بارگذاری نمودار
                <br><small style="color:var(--text-muted);">${error.message}</small>
            </div>
        `;
    }
}

function populateProvinceSelect() {
    const select = document.getElementById('predictProvinceSelect');
    if (!select || !migrationData) return;
    
    select.innerHTML = '<option value="">همه استان‌ها</option>';
    migrationData.provinces.forEach(p => {
        select.innerHTML += `<option value="${p.id}">${p.name}</option>`;
    });
    
    select.addEventListener('change', function() {
        const selected = this.value;
        if (selected) {
            loadProvinceNews(selected);
        } else {
            document.getElementById('provinceNewsBox').style.display = 'none';
        }
    });
}

async function predictProvince() {
    const select = document.getElementById('predictProvinceSelect');
    const years = parseInt(document.getElementById('predictYears').value) || 5;
    const resultDiv = document.getElementById('predictResult');
    
    if (!select.value) {
        resultDiv.innerHTML = '<div style="color:var(--red);text-align:center;padding:12px;">⚠️ لطفاً یک استان انتخاب کنید</div>';
        return;
    }
    
    resultDiv.innerHTML = '<div class="loading">در حال پیش‌بینی</div>';
    
    try {
        const response = await fetch(`${API_URL}/predict/province/${encodeURIComponent(select.value)}?years=${years}`);
        
        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`خطای ${response.status}: ${errorText}`);
        }
        
        const data = await response.json();
        
        if (data.detail) {
            resultDiv.innerHTML = `<div style="color:var(--red);text-align:center;padding:12px;">⚠️ ${data.detail}</div>`;
            return;
        }
        
        if (!data.predictions || data.predictions.length === 0) {
            resultDiv.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding:12px;">هیچ داده‌ای برای پیش‌بینی موجود نیست</div>';
            return;
        }
        
        resultDiv.innerHTML = `
            <div style="font-weight:600;font-size:15px;color:var(--cyan);margin-bottom:6px;">${data.province}</div>
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">
                خالص فعلی: <span style="color:${data.current_net > 0 ? '#4ade80' : '#f87171'};font-weight:600;">${data.current_net.toLocaleString('fa-IR')}</span> نفر
            </div>
            ${data.predictions.map((p, i) => {
                const year = CURRENT_YEAR + i + 1;
                const netClass = p.predicted_net > 0 ? 'positive' : 'negative';
                return `
                    <div class="year-item">
                        <span>سال ${year}</span>
                        <span class="value ${netClass}">
                            ${p.predicted_net > 0 ? '+' : ''}${Math.round(p.predicted_net).toLocaleString('fa-IR')}
                            <span style="font-size:10px;color:var(--text-muted);">
                                (±${Math.round((p.upper_bound - p.lower_bound) / 2).toLocaleString('fa-IR')})
                            </span>
                        </span>
                    </div>
                `;
            }).join('')}
        `;
    } catch (error) {
        console.error('❌ خطا:', error);
        resultDiv.innerHTML = `<div style="color:var(--red);text-align:center;padding:12px;">⚠️ خطا: ${error.message}</div>`;
    }
}

async function predictAll() {
    const resultDiv = document.getElementById('predictAllResult');
    const years = parseInt(document.getElementById('predictAllYears').value) || 3;
    resultDiv.innerHTML = '<div class="loading">در حال پیش‌بینی همه استان‌ها</div>';
    
    try {
        const response = await fetch(`${API_URL}/predict/all?years=${years}`);
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const data = await response.json();
        
        if (data.detail) {
            resultDiv.innerHTML = `<div style="color:var(--red);text-align:center;padding:12px;">⚠️ ${data.detail}</div>`;
            return;
        }
        
        if (!data.predictions || data.predictions.length === 0) {
            resultDiv.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding:16px;">هیچ داده‌ای موجود نیست</div>';
            return;
        }
        
        const sorted = [...data.predictions].sort((a, b) => {
            const aLast = a.predictions[a.predictions.length - 1].predicted_net;
            const bLast = b.predictions[b.predictions.length - 1].predicted_net;
            return bLast - aLast;
        });
        
        resultDiv.innerHTML = `
            <div style="font-size:11px;color:var(--text-muted);margin-bottom:8px;">
                ⏱ پیش‌بینی ${years} سال آینده
            </div>
            ${sorted.map(p => {
                const last = p.predictions[p.predictions.length - 1];
                const netClass = last.predicted_net > 0 ? 'positive' : 'negative';
                return `
                    <div class="year-item" style="cursor:pointer;" onclick="showProvinceInfoFromRowByData('${p.province}')">
                        <span>${p.province}</span>
                        <span class="value ${netClass}">
                            ${last.predicted_net > 0 ? '+' : ''}${Math.round(last.predicted_net).toLocaleString('fa-IR')}
                            <span style="font-size:10px;color:var(--text-muted);"> (سال ${CURRENT_YEAR + p.predictions.length})</span>
                        </span>
                    </div>
                `;
            }).join('')}
        `;
    } catch (error) {
        console.error('❌ خطا:', error);
        resultDiv.innerHTML = `<div style="color:var(--red);text-align:center;padding:12px;">⚠️ خطا: ${error.message}</div>`;
    }
}

async function getRiskZones() {
    const threshold = parseInt(document.getElementById('riskThreshold').value) || -10000;
    const resultDiv = document.getElementById('riskResult');
    resultDiv.innerHTML = '<div class="loading">در حال بررسی</div>';
    
    try {
        const response = await fetch(`${API_URL}/risk-zones?threshold=${threshold}`);
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const data = await response.json();
        
        if (data.detail) {
            resultDiv.innerHTML = `<div style="color:var(--red);text-align:center;padding:12px;">⚠️ ${data.detail}</div>`;
            return;
        }
        
        if (!data.risk_zones || data.risk_zones.length === 0) {
            resultDiv.innerHTML = `
                <div style="color:var(--green);text-align:center;padding:16px;">
                    ✅ هیچ استان پرخطری با آستانه ${threshold.toLocaleString('fa-IR')} پیدا نشد
                </div>
            `;
            return;
        }
        
        resultDiv.innerHTML = `
            <div style="font-size:12px;color:var(--text-muted);margin-bottom:6px;">
                ⚠️ ${data.risk_zones.length} استان پرخطر
            </div>
            ${data.risk_zones.map(r => `
                <div class="year-item">
                    <span>🚨 ${r.province}</span>
                    <span class="value negative">
                        ${Math.round(r.predicted_net).toLocaleString('fa-IR')}
                        <span style="font-size:10px;color:var(--text-muted);"> (سال ${r.year})</span>
                    </span>
                </div>
            `).join('')}
        `;
    } catch (error) {
        console.error('❌ خطا:', error);
        resultDiv.innerHTML = `<div style="color:var(--red);text-align:center;padding:12px;">⚠️ خطا: ${error.message}</div>`;
    }
}

async function loadNews(source = 'all') {
    const container = document.getElementById('newsFullContainer');
    container.innerHTML = '<div class="loading">در حال دریافت اخبار</div>';
    
    document.querySelectorAll('.source-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.source === source);
    });
    
    try {
        let url = `${API_URL}/news?limit=30`;
        if (source !== 'all') {
            url = `${API_URL}/news/source/${source}?limit=30&force_fresh=true`;
        }
        
        const response = await fetch(url);
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const data = await response.json();
        
        if (source === 'all') {
            updateNewsWidget(data.news || []);
        }
        
        if (!data.news || data.news.length === 0) {
            container.innerHTML = `<div style="color:var(--text-muted);text-align:center;padding:50px;">📭 هیچ خبری یافت نشد</div>`;
            return;
        }
        
        container.innerHTML = `
            <div style="margin-bottom:12px;color:var(--text-muted);font-size:12px;">
                ${data.count || data.news.length} خبر
            </div>
            <div class="news-full-grid">
                ${data.news.map(n => `
                    <div class="news-full-card">
                        <h4>${n.title}</h4>
                        <div class="meta">
                            <span>📰 ${n.source}</span>
                            <span>📍 ${n.province || 'نامشخص'}</span>
                            ${n.date ? `<span>📅 ${n.date}</span>` : ''}
                        </div>
                        ${n.summary ? `<div class="summary">${n.summary}</div>` : ''}
                    </div>
                `).join('')}
            </div>
        `;
    } catch (error) {
        console.error('❌ خطا:', error);
        container.innerHTML = `<div style="color:var(--red);text-align:center;padding:40px;">⚠️ خطا: ${error.message}</div>`;
    }
}

function updateNewsWidget(news) {
    const widget = document.getElementById('newsList');
    if (!widget) return;
    
    if (!news || news.length === 0) {
        widget.innerHTML = '<div class="news-item"><span class="news-loading">هیچ خبری موجود نیست</span></div>';
        return;
    }
    
    widget.innerHTML = news.slice(0, 5).map(n => `
        <div class="news-item">
            <span>${n.title.length > 40 ? n.title.slice(0, 40) + '...' : n.title}</span>
            <span class="province-tag">${n.province || 'نامشخص'}</span>
        </div>
    `).join('');
}

async function searchNews() {
    const query = document.getElementById('newsSearchInput').value;
    if (!query || query.length < 2) {
        alert('حداقل ۲ کاراکتر وارد کنید');
        return;
    }
    
    const container = document.getElementById('newsFullContainer');
    container.innerHTML = '<div class="loading">در حال جستجو</div>';
    
    try {
        const response = await fetch(`${API_URL}/news/search?q=${encodeURIComponent(query)}&limit=20`);
        
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        
        const data = await response.json();
        
        if (!data.results || data.results.length === 0) {
            container.innerHTML = `<div style="color:var(--text-muted);text-align:center;padding:50px;">🔍 نتیجه‌ای پیدا نشد</div>`;
            return;
        }
        
        container.innerHTML = `
            <div class="news-full-grid">
                ${data.results.map(n => `
                    <div class="news-full-card">
                        <h4>${n.title}</h4>
                        <div class="meta">
                            <span>📰 ${n.source}</span>
                            <span>📍 ${n.province || 'نامشخص'}</span>
                        </div>
                        ${n.summary ? `<div class="summary">${n.summary}</div>` : ''}
                    </div>
                `).join('')}
            </div>
        `;
    } catch (error) {
        console.error('❌ خطا:', error);
        container.innerHTML = `<div style="color:var(--red);text-align:center;padding:40px;">⚠️ خطا: ${error.message}</div>`;
    }
}

function setupEnterKeySearch() {
    const input = document.getElementById('newsSearchInput');
    if (input) {
        input.addEventListener('keyup', (e) => {
            if (e.key === 'Enter') {
                searchNews();
            }
        });
    }
}

function populateReportTable(filter = '', sort = 'net') {
    const tbody = document.getElementById('reportBody');
    if (!tbody || !migrationData) return;
    
    let data = [...migrationData.provinces];
    
    if (filter) {
        data = data.filter(p => p.name.includes(filter));
    }
    
    const causeNames = {
        economic: 'اقتصادی', education: 'آموزشی', climate: 'اقلیمی',
        security: 'امنیتی', infrastructure: 'زیرساختی', family: 'خانوادگی', health: 'سلامت'
    };
    
    data.sort((a, b) => {
        if (sort === 'name') return a.name.localeCompare(b.name);
        if (sort === 'incoming') return b.incoming - a.incoming;
        if (sort === 'outgoing') return b.outgoing - a.outgoing;
        return b.net - a.net;
    });
    
    tbody.innerHTML = data.map((p, i) => {
        let mainCause = '';
        let maxP = 0;
        if (p.causes) {
            Object.entries(p.causes).forEach(([k, v]) => {
                if (v > maxP) { maxP = v; mainCause = causeNames[k] || k; }
            });
        }
        
        const statusClass = p.net > 0 ? 'positive' : (p.net < 0 ? 'negative' : 'neutral');
        const statusText = p.net > 0 ? 'ورودی' : (p.net < 0 ? 'خروجی' : 'متوازن');
        const netClass = p.net > 0 ? 'positive' : (p.net < 0 ? 'negative' : 'neutral');
        
        const impact = (p.net / 10000) * 0.5;
        const impactDisplay = impact > 0 ? `+${impact.toFixed(1)}%` : `${impact.toFixed(1)}%`;
        const impactColor = impact > 0 ? 'var(--red)' : (impact < 0 ? 'var(--green)' : 'var(--gold)');
        
        return `
            <tr data-province='${JSON.stringify(p).replace(/'/g, "&#39;")}' onclick="showProvinceInfoFromRow(this)">
                <td>${i + 1}</td>
                <td><strong>${p.name}</strong></td>
                <td>${p.incoming.toLocaleString('fa-IR')}</td>
                <td>${p.outgoing.toLocaleString('fa-IR')}</td>
                <td class="value ${netClass}">${p.net > 0 ? '+' : ''}${p.net.toLocaleString('fa-IR')}</td>
                <td>${mainCause || 'نامشخص'}</td>
                <td><span class="badge ${statusClass}">${statusText}</span></td>
                <td style="font-size:11px;color:${impactColor};">${impactDisplay}</td>
            </tr>
        `;
    }).join('');
}

function setupSearchAndSort() {
    const searchInput = document.getElementById('searchInput');
    const sortSelect = document.getElementById('sortSelect');
    
    if (searchInput) {
        searchInput.addEventListener('input', () => {
            populateReportTable(searchInput.value, sortSelect ? sortSelect.value : 'net');
        });
    }
    
    if (sortSelect) {
        sortSelect.addEventListener('change', () => {
            populateReportTable(searchInput ? searchInput.value : '', sortSelect.value);
        });
    }
}

async function loadProvinceNews(provinceName) {
    const box = document.getElementById('provinceNewsBox');
    const nameEl = document.getElementById('selectedProvinceName');
    const countEl = document.getElementById('provinceNewsCount');
    const impactEl = document.getElementById('provinceNewsImpact');
    const listEl = document.getElementById('provinceNewsList');
    const catsEl = document.getElementById('provinceCategoriesList');
    
    if (!provinceName || provinceName === '') {
        box.style.display = 'none';
        return;
    }
    
    box.style.display = 'block';
    nameEl.textContent = provinceName;
    listEl.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding:20px;">📰 در حال دریافت اخبار...</div>';
    
    try {
        const response = await fetch(`${API_URL}/news-impact/${encodeURIComponent(provinceName)}?limit=20`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        
        if (!data || data.news_count === 0) {
            listEl.innerHTML = `<div style="color:var(--text-muted);text-align:center;padding:20px;">📭 هیچ خبری برای استان ${provinceName} یافت نشد</div>`;
            countEl.textContent = '۰ خبر';
            impactEl.textContent = 'تاثیر: ۰%';
            catsEl.innerHTML = '<span style="color:var(--text-muted);font-size:12px;">هیچ داده‌ای موجود نیست</span>';
            return;
        }
        
        countEl.textContent = `${data.news_count} خبر`;
        const impactPercent = data.impact_percent || 0;
        impactEl.textContent = `تاثیر: ${impactPercent > 0 ? '+' : ''}${impactPercent.toFixed(1)}%`;
        impactEl.style.color = impactPercent > 5 ? 'var(--red)' : (impactPercent < -5 ? 'var(--green)' : '#f5c542');
        
        const newsResponse = await fetch(`${API_URL}/news-with-analysis?limit=20&force_fresh=false`);
        let allNews = [];
        if (newsResponse.ok) {
            const newsData = await newsResponse.json();
            allNews = newsData.news || [];
        }
        
        const provinceNews = allNews.filter(n => 
            n.province === provinceName || 
            provinceName.includes(n.province) || 
            n.province.includes(provinceName)
        );
        
        if (provinceNews.length === 0) {
            listEl.innerHTML = `<div style="color:var(--text-muted);text-align:center;padding:20px;">📭 هیچ خبر تحلیل‌شده‌ای برای استان ${provinceName} یافت نشد</div>`;
            return;
        }
        
        listEl.innerHTML = provinceNews.map((n, i) => {
            const analysis = n.analysis || {};
            const scores = analysis.scores || {};
            const mainCause = analysis.main_cause_label || 'نامشخص';
            const confidence = analysis.confidence || 0;
            const sent = n.sentiment?.polarity || 0;
            const sentEmoji = sent < -0.2 ? '😰' : (sent < 0 ? '😟' : (sent < 0.2 ? '😐' : '😊'));
            const sentColor = sent < -0.2 ? 'var(--red)' : (sent < 0 ? 'var(--gold)' : 'var(--green)');
            
            const sortedScores = Object.entries(scores).sort((a, b) => b[1] - a[1]);
            const topPct = sortedScores.length > 0 ? sortedScores[0][1].toFixed(1) : 0;
            
            return `
                <div style="padding:8px 10px;border-bottom:1px solid rgba(255,255,255,0.03);transition:var(--transition);cursor:default;">
                    <div style="display:flex;justify-content:space-between;align-items:start;gap:6px;flex-wrap:wrap;">
                        <div style="flex:1;min-width:120px;">
                            <div style="font-size:12px;color:var(--text-white);">${n.title}</div>
                            <div style="font-size:9px;color:var(--text-muted);margin-top:1px;">
                                📰 ${n.source || 'نامشخص'} ${n.date ? `· 📅 ${n.date}` : ''}
                            </div>
                        </div>
                        <div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">
                            <span style="font-size:10px;color:${sentColor};">${sentEmoji} ${sent.toFixed(2)}</span>
                            <span class="badge" style="background:rgba(34,211,238,0.08);color:var(--cyan);font-size:9px;padding:1px 10px;">${mainCause}</span>
                            <span style="font-size:9px;color:var(--text-muted);">${topPct}%</span>
                        </div>
                    </div>
                </div>
            `;
        }).join('');
        
        const categories = data.main_categories || {};
        const catEntries = Object.entries(categories);
        if (catEntries.length > 0) {
            catsEl.innerHTML = catEntries.map(([k, v]) => {
                const faName = CATEGORY_MAP[k] || k;
                return `<span class="badge" style="background:rgba(34,211,238,0.08);color:var(--cyan);font-size:11px;padding:3px 14px;">${faName} (${v})</span>`;
            }).join(' ');
        } else {
            catsEl.innerHTML = '<span style="color:var(--text-muted);font-size:12px;">هیچ داده‌ای موجود نیست</span>';
        }
        
        renderProvinceSentimentChart(provinceNews);
        
    } catch (error) {
        console.error('❌ خطا در دریافت اخبار استان:', error);
        listEl.innerHTML = `<div style="color:var(--red);text-align:center;padding:20px;">⚠️ خطا: ${error.message}</div>`;
    }
}

function renderProvinceSentimentChart(newsList) {
    const container = document.getElementById('provinceSentimentChart');
    if (!container) return;
    
    if (provinceSentimentChart) provinceSentimentChart.destroy();
    
    const sentiments = newsList.map(n => n.sentiment?.polarity || 0);
    const positive = sentiments.filter(s => s > 0.1).length;
    const negative = sentiments.filter(s => s < -0.1).length;
    const neutral = sentiments.length - positive - negative;
    
    provinceSentimentChart = new Chart(container, {
        type: 'doughnut',
        data: {
            labels: ['مثبت', 'خنثی', 'منفی'],
            datasets: [{
                data: [positive, neutral, negative],
                backgroundColor: ['#4ade80', '#fbbf24', '#f87171'],
                borderWidth: 0,
                hoverOffset: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { 
                        color: '#bccce0', 
                        font: { size: 8 }, 
                        boxWidth: 8, 
                        padding: 4, 
                        usePointStyle: true 
                    }
                }
            },
            cutout: '60%'
        }
    });
}

async function predictAllWithNews() {
    const resultDiv = document.getElementById('predictAllResult');
    const years = parseInt(document.getElementById('predictAllYears').value) || 3;
    const provinceSelect = document.getElementById('predictProvinceSelect');
    const selectedProvince = provinceSelect ? provinceSelect.value : '';
    
    resultDiv.innerHTML = '<div class="loading">📰 در حال پیش‌بینی با تاثیر اخبار...</div>';
    
    try {
        let results = [];
        
        if (selectedProvince) {
            const response = await fetch(`${API_URL}/predict-with-news/${encodeURIComponent(selectedProvince)}?years=${years}&force_fresh=true`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            results = [data];
        } else {
            const response = await fetch(`${API_URL}/predict/all?years=${years}`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            
            results = [];
            for (const p of data.predictions || []) {
                try {
                    const newsRes = await fetch(`${API_URL}/predict-with-news/${encodeURIComponent(p.province)}?years=${years}&force_fresh=false`);
                    if (newsRes.ok) {
                        const newsData = await newsRes.json();
                        results.push(newsData);
                    } else {
                        results.push({
                            province: p.province,
                            predictions: p.predictions,
                            news_count: 0,
                            impact_factor: 1.0,
                            news_summary: { count: 0, avg_sentiment: 0 }
                        });
                    }
                } catch (e) {
                    results.push({
                        province: p.province,
                        predictions: p.predictions,
                        news_count: 0,
                        impact_factor: 1.0,
                        news_summary: { count: 0, avg_sentiment: 0 }
                    });
                }
                await new Promise(r => setTimeout(r, 100));
            }
        }
        
        if (!results || results.length === 0) {
            resultDiv.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding:16px;">هیچ داده‌ای موجود نیست</div>';
            return;
        }
        
        const sorted = [...results].sort((a, b) => {
            const aLast = a.predictions && a.predictions.length > 0 ? a.predictions[a.predictions.length - 1].predicted_net : 0;
            const bLast = b.predictions && b.predictions.length > 0 ? b.predictions[b.predictions.length - 1].predicted_net : 0;
            return bLast - aLast;
        });
        
        resultDiv.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
                <span style="font-size:12px;color:var(--text-muted);">
                    📰 ${sorted.length} استان · تاثیر اخبار لحظه‌ای
                </span>
                <span style="font-size:11px;color:var(--gold);">
                    ⚡ اخبار منفی = خروجی بیشتر
                </span>
            </div>
            ${sorted.map(p => {
                const last = p.predictions && p.predictions.length > 0 ? p.predictions[p.predictions.length - 1] : null;
                if (!last) return '';
                const netClass = last.predicted_net > 0 ? 'positive' : 'negative';
                const impact = last.news_impact || 0;
                const impactColor = impact > 5 ? 'var(--red)' : (impact < -5 ? 'var(--green)' : 'var(--gold)');
                const sent = p.news_summary?.avg_sentiment || 0;
                const sentEmoji = sent < -0.2 ? '😰' : (sent < 0 ? '😟' : (sent < 0.2 ? '😐' : '😊'));
                
                return `
                    <div class="year-item" style="cursor:pointer;" onclick="showProvinceInfoFromRowByData('${p.province}')">
                        <span>
                            ${p.province}
                            <span style="font-size:10px;color:var(--text-muted);margin-right:6px;">
                                📰 ${p.news_count || 0} خبر ${sentEmoji}
                            </span>
                        </span>
                        <span class="value ${netClass}" style="display:flex;align-items:center;gap:8px;">
                            ${last.predicted_net > 0 ? '+' : ''}${Math.round(last.predicted_net).toLocaleString('fa-IR')}
                            <span style="font-size:10px;color:${impactColor};">
                                ${impact > 0 ? '⬆' : (impact < 0 ? '⬇' : '➖')} ${Math.abs(impact).toFixed(1)}%
                            </span>
                            <span style="font-size:10px;color:var(--text-muted);">
                                (سال ${CURRENT_YEAR + p.predictions.length})
                            </span>
                        </span>
                    </div>
                `;
            }).join('')}
        `;
        
    } catch (error) {
        console.error('❌ خطا:', error);
        resultDiv.innerHTML = `<div style="color:var(--red);text-align:center;padding:12px;">⚠️ خطا: ${error.message}</div>`;
    }
}

async function getProvinceNewsImpact() {
    const select = document.getElementById('impactProvinceSelect');
    const resultDiv = document.getElementById('impactResult');
    
    if (!select || !select.value) {
        resultDiv.innerHTML = '<div style="color:var(--red);text-align:center;padding:12px;">⚠️ لطفاً یک استان انتخاب کنید</div>';
        return;
    }
    
    resultDiv.innerHTML = '<div class="loading">📰 در حال تحلیل اخبار استان...</div>';
    
    try {
        const response = await fetch(`${API_URL}/news-impact/${encodeURIComponent(select.value)}?limit=30`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        
        if (!data || data.news_count === 0) {
            resultDiv.innerHTML = `
                <div style="color:var(--text-muted);text-align:center;padding:16px;">
                    📭 هیچ خبری برای استان ${select.value} یافت نشد
                </div>
            `;
            return;
        }
        
        const impactPercent = data.impact_percent || 0;
        const impactColor = impactPercent > 0 ? 'var(--red)' : (impactPercent < 0 ? 'var(--green)' : 'var(--gold)');
        
        let sentimentText = '';
        const sent = data.avg_sentiment || 0;
        if (sent < -0.3) {
            sentimentText = '😰 بسیار منفی';
        } else if (sent < -0.1) {
            sentimentText = '😟 منفی';
        } else if (sent < 0.1) {
            sentimentText = '😐 خنثی';
        } else if (sent < 0.3) {
            sentimentText = '🙂 مثبت';
        } else {
            sentimentText = '😊 بسیار مثبت';
        }
        const sentColor = sent < -0.2 ? 'var(--red)' : (sent < 0 ? 'var(--gold)' : 'var(--green)');
        
        let impactMessage = '';
        if (impactPercent > 5) {
            impactMessage = '⚠️ اخبار منفی باعث افزایش خروجی مهاجرت شده است';
        } else if (impactPercent < -5) {
            impactMessage = '✅ اخبار مثبت باعث کاهش خروجی مهاجرت شده است';
        } else {
            impactMessage = '➖ اخبار تاثیر قابل توجهی روی مهاجرت نداشته است';
        }
        
        let catsHtml = '';
        if (data.main_categories) {
            catsHtml = Object.entries(data.main_categories)
                .map(([k, v]) => {
                    const faName = CATEGORY_MAP[k] || k;
                    return `<span class="badge" style="background:rgba(34,211,238,0.08);color:var(--cyan);font-size:11px;">${faName} (${v})</span>`;
                })
                .join(' ');
        }
        
        const topCategories = Object.keys(data.main_categories || {}).slice(0, 2)
            .map(k => CATEGORY_MAP[k] || k)
            .join('، ');
        
        resultDiv.innerHTML = `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
                <div style="background:rgba(0,0,0,0.2);padding:10px;border-radius:8px;text-align:center;">
                    <div style="font-size:10px;color:var(--text-muted);">📰 تعداد اخبار</div>
                    <div style="font-size:20px;font-weight:700;color:var(--cyan);">${data.news_count}</div>
                </div>
                <div style="background:rgba(0,0,0,0.2);padding:10px;border-radius:8px;text-align:center;">
                    <div style="font-size:10px;color:var(--text-muted);">📊 ضریب تاثیر</div>
                    <div style="font-size:20px;font-weight:700;color:${impactColor};">${impactPercent > 0 ? '+' : ''}${impactPercent.toFixed(1)}%</div>
                </div>
                <div style="background:rgba(0,0,0,0.2);padding:10px;border-radius:8px;text-align:center;">
                    <div style="font-size:10px;color:var(--text-muted);">😊 احساسات</div>
                    <div style="font-size:20px;font-weight:700;color:${sentColor};">${sentimentText}</div>
                </div>
                <div style="background:rgba(0,0,0,0.2);padding:10px;border-radius:8px;text-align:center;">
                    <div style="font-size:10px;color:var(--text-muted);">🏷️ دسته‌بندی</div>
                    <div style="font-size:13px;font-weight:600;color:var(--gold);">${topCategories || 'نامشخص'}</div>
                </div>
            </div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:4px;display:flex;flex-wrap:wrap;gap:4px;">
                ${catsHtml}
            </div>
            <div style="font-size:11px;color:var(--text-light);margin-top:6px;padding:8px;background:rgba(0,0,0,0.15);border-radius:6px;">
                ${impactMessage}
            </div>
        `;
        
    } catch (error) {
        console.error('❌ خطا:', error);
        resultDiv.innerHTML = `<div style="color:var(--red);text-align:center;padding:12px;">⚠️ خطا: ${error.message}</div>`;
    }
}

async function loadGlobalNewsImpact() {
    const container = document.getElementById('globalImpactResult');
    if (!container) return;
    
    if (impactDataCache && impactDataTimestamp) {
        const age = Date.now() - impactDataTimestamp;
        if (age < IMPACT_TTL) {
            console.log('✅ استفاده از کش تاثیر اخبار (سن:', Math.round(age/1000), 'ثانیه)');
            displayImpactData(impactDataCache);
            return;
        }
    }
    
    container.innerHTML = '<div class="loading">📰 در حال تحلیل تاثیر کلی اخبار...</div>';
    
    try {
        const response = await fetch(`${API_URL}/news-impact?limit=30`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        
        if (!data || data.analyzed_news_count === 0) {
            container.innerHTML = `
                <div style="color:var(--text-muted);text-align:center;padding:16px;">
                    📭 هیچ خبری برای تحلیل یافت نشد
                </div>
            `;
            return;
        }
        
        impactDataCache = data;
        impactDataTimestamp = Date.now();
        
        displayImpactData(data);
        
    } catch (error) {
        console.error('❌ خطا:', error);
        container.innerHTML = `<div style="color:var(--red);text-align:center;padding:12px;">⚠️ خطا: ${error.message}</div>`;
    }
}

function displayImpactData(data) {
    const container = document.getElementById('globalImpactResult');
    if (!container) return;
    
    const impactScores = data.impact_scores || {};
    const sorted = Object.entries(impactScores).sort((a, b) => b[1] - a[1]);
    
    let barsHtml = sorted.map(([key, value]) => {
        const label = CATEGORY_MAP[key] || key;
        const pct = Math.min(100, Math.max(0, value));
        const color = pct > 20 ? 'var(--red)' : (pct > 10 ? 'var(--gold)' : 'var(--green)');
        return `
            <div style="margin-bottom:4px;">
                <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-muted);">
                    <span>${label}</span>
                    <span>${pct.toFixed(1)}%</span>
                </div>
                <div style="width:100%;height:4px;background:rgba(255,255,255,0.05);border-radius:4px;overflow:hidden;">
                    <div style="width:${pct}%;height:100%;background:${color};border-radius:4px;transition:width 0.5s;"></div>
                </div>
            </div>
        `;
    }).join('');
    
    const topCauses = data.top_causes || [];
    const topLabels = topCauses.map(c => CATEGORY_MAP[c.cause] || c.cause).join('، ');
    
    container.innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <div style="background:rgba(0,0,0,0.2);padding:8px;border-radius:8px;text-align:center;">
                <div style="font-size:10px;color:var(--text-muted);">📰 اخبار تحلیل شده</div>
                <div style="font-size:18px;font-weight:700;color:var(--cyan);">${data.analyzed_news_count}</div>
                <div style="font-size:9px;color:var(--text-muted);">${impactDataTimestamp ? '🔄 کش شده' : ''}</div>
            </div>
            <div style="background:rgba(0,0,0,0.2);padding:8px;border-radius:8px;text-align:center;">
                <div style="font-size:10px;color:var(--text-muted);">🏷️ علل برتر</div>
                <div style="font-size:13px;font-weight:600;color:var(--gold);">${topLabels || 'نامشخص'}</div>
            </div>
        </div>
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px;">توزیع تاثیر دسته‌بندی‌ها:</div>
        ${barsHtml}
    `;
    
    renderImpactChart(impactScores);
    renderNewsImpactList(data.news || []);
}

function renderImpactChart(scores) {
    const ctx = document.getElementById('impactChart');
    if (!ctx) return;
    
    if (impactChart) impactChart.destroy();
    
    const labels = Object.keys(scores).map(k => CATEGORY_MAP[k] || k);
    const values = Object.values(scores);
    const colors = ['#f87171', '#fb923c', '#fbbf24', '#4ade80', '#22d3ee', '#a78bfa', '#34d399'];
    
    impactChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: 'امتیاز تاثیر',
                data: values,
                backgroundColor: colors.slice(0, values.length),
                borderWidth: 0,
                borderRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false }
            },
            scales: {
                y: {
                    grid: { color: 'rgba(255,255,255,0.03)' },
                    ticks: { color: '#bccce0', font: { size: 8 } }
                },
                x: {
                    grid: { display: false },
                    ticks: { color: '#bccce0', font: { size: 8 } }
                }
            }
        }
    });
}

function renderNewsImpactList(newsList) {
    const container = document.getElementById('newsImpactList');
    const countBadge = document.getElementById('newsImpactCount');
    
    if (!container) return;
    
    if (!newsList || newsList.length === 0) {
        container.innerHTML = '<div style="color:var(--text-muted);text-align:center;padding:20px;">📭 هیچ خبری موجود نیست</div>';
        if (countBadge) countBadge.textContent = '۰ خبر';
        return;
    }
    
    if (countBadge) countBadge.textContent = `${newsList.length} خبر`;
    
    container.innerHTML = newsList.map((n, i) => {
        const analysis = n.analysis || {};
        const scores = analysis.scores || {};
        const mainCause = analysis.main_cause_label || 'نامشخص';
        const confidence = analysis.confidence || 0;
        
        const sortedScores = Object.entries(scores).sort((a, b) => b[1] - a[1]);
        const topCause = sortedScores.length > 0 ? sortedScores[0] : null;
        const topPct = topCause ? topCause[1].toFixed(1) : 0;
        
        const sent = n.sentiment?.polarity || 0;
        const sentEmoji = sent < -0.2 ? '😰' : (sent < 0 ? '😟' : (sent < 0.2 ? '😐' : '😊'));
        const sentColor = sent < -0.2 ? 'var(--red)' : (sent < 0 ? 'var(--gold)' : 'var(--green)');
        
        return `
            <div style="padding:10px 14px;border-bottom:1px solid rgba(255,255,255,0.03);transition:var(--transition);cursor:default;">
                <div style="display:flex;justify-content:space-between;align-items:start;gap:8px;flex-wrap:wrap;">
                    <div style="flex:1;min-width:150px;">
                        <div style="font-size:13px;color:var(--text-white);">${n.title}</div>
                        <div style="font-size:10px;color:var(--text-muted);margin-top:2px;">
                            📰 ${n.source || 'نامشخص'} · 📍 ${n.province || 'نامشخص'}
                            ${n.date ? `· 📅 ${n.date}` : ''}
                        </div>
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <span style="font-size:11px;color:${sentColor};">${sentEmoji} ${sent.toFixed(2)}</span>
                        <span class="badge" style="background:rgba(34,211,238,0.08);color:var(--cyan);font-size:10px;">${mainCause}</span>
                        <span style="font-size:10px;color:var(--text-muted);">${topPct}%</span>
                        <span style="font-size:9px;color:var(--text-muted);">اعتماد ${(confidence * 100).toFixed(0)}%</span>
                    </div>
                </div>
                ${n.summary ? `<div style="font-size:11px;color:var(--text-muted);margin-top:4px;padding:4px 8px;background:rgba(0,0,0,0.15);border-radius:4px;">${n.summary.slice(0, 120)}${n.summary.length > 120 ? '...' : ''}</div>` : ''}
            </div>
        `;
    }).join('');
}

function populateImpactProvinceSelect() {
    const select = document.getElementById('impactProvinceSelect');
    if (!select || !migrationData) return;
    
    select.innerHTML = '<option value="">انتخاب استان...</option>';
    migrationData.provinces.forEach(p => {
        select.innerHTML += `<option value="${p.id}">${p.name}</option>`;
    });
}

document.addEventListener('DOMContentLoaded', function() {
    console.log('✦ آرانش · سامانه پایش مهاجرت با تاثیر اخبار ✦');
    loadData();
});

window.predictProvince = predictProvince;
window.predictAll = predictAll;
window.predictAllWithNews = predictAllWithNews;
window.getRiskZones = getRiskZones;
window.getProvinceNewsImpact = getProvinceNewsImpact;
window.loadNews = loadNews;
window.searchNews = searchNews;
window.showPage = showPage;
window.showProvinceInfo = showProvinceInfo;
window.showProvinceInfoFromRow = showProvinceInfoFromRow;
window.showProvinceInfoFromRowByData = showProvinceInfoFromRowByData;
window.loadGlobalNewsImpact = loadGlobalNewsImpact;
window.populateImpactProvinceSelect = populateImpactProvinceSelect;
window.loadProvinceNews = loadProvinceNews;