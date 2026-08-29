from fastapi import APIRouter, HTTPException, Query
from datetime import datetime
from typing import List, Dict
from backend.core.migration_service import MigrationService
from backend.core.predictor import Predictor
from backend.core.scraper import get_scraper
from backend.core.classifier import get_classifier

router = APIRouter()
service = MigrationService()
predictor = Predictor()

_news_analysis_cache = {
    'data': None,
    'timestamp': None,
    'ttl': 300  
}

@router.get("/provinces")
async def get_provinces():
    """دریافت لیست همه استان‌ها با داده‌های مهاجرت"""
    return {
        "provinces": service.get_all_provinces(),
        "totalMigrants": service.get_total_migrants(),
        "lastUpdate": service.get_last_update()
    }


@router.get("/historical/{province}")
async def get_historical(province: str):
    """دریافت داده‌های تاریخی یک استان"""
    province_data = service.get_province_by_name(province)
    if not province_data:
        for p in service.get_all_provinces():
            if p['id'] == province:
                province_data = p
                break
    
    if not province_data:
        raise HTTPException(status_code=404, detail=f"استان '{province}' یافت نشد")
    
    name = province_data['name']
    print(f"🔍 جستجوی داده تاریخی برای: {name}")
    
    data = service.get_historical(name)
    if not data:
        service._generate_historical_data()
        service._save_historical_data()
        data = service.get_historical(name)
        
        if not data:
            raise HTTPException(status_code=404, detail=f"داده‌ای برای استان '{name}' یافت نشد")
    
    return data


@router.get("/predict/province/{province}")
async def predict_province(province: str, years: int = Query(5, ge=1, le=10)):
    """پیش‌بینی مهاجرت یک استان"""
    province_data = service.get_province_by_name(province)
    if not province_data:
        for p in service.get_all_provinces():
            if p['id'] == province:
                province_data = p
                break
    
    if not province_data:
        raise HTTPException(status_code=404, detail=f"استان '{province}' یافت نشد")
    
    name = province_data['name']
    hist_data = service.get_historical(name)
    
    if not hist_data:
        service._generate_historical_data()
        service._save_historical_data()
        hist_data = service.get_historical(name)
        
        if not hist_data:
            raise HTTPException(status_code=404, detail=f"داده‌ای برای استان '{name}' یافت نشد")
    
    predictions = predictor.predict(hist_data, years)
    
    return {
        "province": name,
        "current_net": province_data.get('net', 0),
        "predictions": predictions
    }


@router.get("/predict/all")
async def predict_all(years: int = Query(3, ge=1, le=10)):
    """پیش‌بینی همه استان‌ها"""
    results = []
    for province in service.get_all_provinces():
        name = province['name']
        hist_data = service.get_historical(name)
        if hist_data:
            preds = predictor.predict(hist_data, years)
            results.append({
                "province": name,
                "current_net": province.get('net', 0),
                "predictions": preds
            })
    
    results.sort(key=lambda x: x['predictions'][-1]['predicted_net'] if x['predictions'] else 0, reverse=True)
    return {"predictions": results}


@router.get("/risk-zones")
async def get_risk_zones(threshold: int = Query(-10000)):
    """دریافت استان‌های پرخطر"""
    results = []
    for province in service.get_all_provinces():
        name = province['name']
        hist_data = service.get_historical(name)
        if hist_data:
            preds = predictor.predict(hist_data, 3)
            if preds and len(preds) > 0:
                last = preds[-1]
                if last['predicted_net'] < threshold:
                    results.append({
                        "province": name,
                        "predicted_net": last['predicted_net'],
                        "year": 1405 + len(preds)
                    })
    return {"risk_zones": results}


@router.get("/news")
async def get_news(limit: int = Query(30)):
    """دریافت اخبار مهاجرت"""
    scraper = get_scraper()
    news = scraper.get_all_news()
    return {"news": news[:limit], "count": len(news)}


@router.get("/news/source/{source}")
async def get_news_by_source(source: str, limit: int = Query(30), force_fresh: bool = Query(False)):
    """دریافت اخبار از یک منبع خاص"""
    scraper = get_scraper()
    news = scraper.scrape_source(source, force_fresh)
    return {"news": news[:limit], "count": len(news)}


@router.get("/news/search")
async def search_news(q: str, limit: int = Query(20)):
    """جستجو در اخبار"""
    scraper = get_scraper()
    results = scraper.search_news(q)
    return {"results": results[:limit], "count": len(results)}


@router.get("/analyze")
async def analyze_text(text: str):
    """تحلیل علت مهاجرت با استفاده از classifier"""
    classifier = get_classifier()
    scores = classifier.classify(text)
    main_cause, percent = classifier.get_main_cause(text)
    confidence = classifier.get_confidence(text)
    
    return {
        "text": text,
        "scores": scores,
        "main_cause": main_cause,
        "main_cause_label": classifier.get_category_label(main_cause),
        "percentage": percent,
        "confidence": confidence
    }

@router.get("/predict-with-news/{province}")
async def predict_with_news_route(
    province: str, 
    years: int = Query(3, ge=1, le=10),
    force_fresh: bool = Query(False)
):
    """
    پیش‌بینی مهاجرت با در نظر گرفتن اخبار لحظه‌ای
    
    این API اخبار مرتبط با استان را دریافت کرده، تحلیل می‌کند
    و ضریب تاثیر آن را روی پیش‌بینی اعمال می‌کند.
    """

    province_data = service.get_province_by_name(province)
    if not province_data:
        for p in service.get_all_provinces():
            if p['id'] == province:
                province_data = p
                break
    
    if not province_data:
        raise HTTPException(status_code=404, detail=f"استان '{province}' یافت نشد")
    
    name = province_data['name']
    hist_data = service.get_historical(name)
    
    if not hist_data:
        service._generate_historical_data()
        service._save_historical_data()
        hist_data = service.get_historical(name)
        
        if not hist_data:
            raise HTTPException(status_code=404, detail=f"داده‌ای برای استان '{name}' یافت نشد")

    result = predictor.predict_with_news(name, hist_data, years, force_fresh)

    result['current_net'] = province_data.get('net', 0)
    result['current_incoming'] = province_data.get('incoming', 0)
    result['current_outgoing'] = province_data.get('outgoing', 0)
    
    return result


@router.get("/news-with-analysis")
async def get_news_with_analysis(limit: int = Query(30), force_fresh: bool = Query(False)):
    """
    دریافت اخبار با تحلیل کامل توسط کلاسیفایر (با کش)
    """
    global _news_analysis_cache
    

    if not force_fresh and _news_analysis_cache['data'] is not None:
        cache_age = (datetime.now() - _news_analysis_cache['timestamp']).total_seconds()
        if cache_age < _news_analysis_cache['ttl']:
            print(f"✅ استفاده از کش تحلیل اخبار (سن: {int(cache_age)} ثانیه)")
            return _news_analysis_cache['data']
    
    scraper = get_scraper()
    classifier = get_classifier()
    

    news_list = scraper.get_all_news(force_fresh=force_fresh)
    
    if not news_list:
        result = {'news': [], 'count': 0, 'message': 'هیچ خبری یافت نشد'}
        _news_analysis_cache['data'] = result
        _news_analysis_cache['timestamp'] = datetime.now()
        return result
    

    analyzed_news = []
    for item in news_list[:limit]:
        try:
            text = item.get('title', '') + ' ' + (item.get('summary', '') or '')
            

            scores = classifier.classify(text)
            main_cause, percent = classifier.get_main_cause(text)
            confidence = classifier.get_confidence(text)
            
            analyzed_item = {
                'title': item.get('title', ''),
                'summary': item.get('summary', ''),
                'link': item.get('link', '#'),
                'date': item.get('date', ''),
                'province': item.get('province', 'نامشخص'),
                'source': item.get('source', 'نامشخص'),
                'categories': item.get('categories', []),
                'sentiment': item.get('sentiment', {'polarity': 0}),
                'analysis': {
                    'scores': scores,
                    'main_cause': main_cause,
                    'main_cause_label': classifier.get_category_label(main_cause),
                    'percentage': percent,
                    'confidence': confidence
                }
            }
            analyzed_news.append(analyzed_item)
        except Exception as e:
            print(f"⚠️ خطا در تحلیل خبر: {e}")
            analyzed_news.append(item)
    
    result = {
        'news': analyzed_news,
        'count': len(analyzed_news)
    }
    

    _news_analysis_cache['data'] = result
    _news_analysis_cache['timestamp'] = datetime.now()
    
    return result


@router.get("/news-impact")
async def get_news_impact_route(limit: int = Query(30)):
    """
    دریافت تاثیر اخبار روی پیش‌بینی‌ها (با کش)
    """
    global _news_analysis_cache

    if _news_analysis_cache['data'] is not None:
        cache_age = (datetime.now() - _news_analysis_cache['timestamp']).total_seconds()
        if cache_age < _news_analysis_cache['ttl']:
            analyzed_news = _news_analysis_cache['data'].get('news', [])
            if analyzed_news:
                return await _calculate_news_impact(analyzed_news)

    result = await get_news_with_analysis(limit, force_fresh=False)
    analyzed_news = result.get('news', [])
    
    if not analyzed_news:
        return {
            'analyzed_news_count': 0,
            'impact_scores': {},
            'top_causes': [],
            'news': []
        }
    
    return await _calculate_news_impact(analyzed_news)


@router.get("/news-impact/{province}")
async def get_province_news_impact(province: str, limit: int = Query(20)):
    """
    دریافت تاثیر اخبار یک استان خاص
    """

    province_data = service.get_province_by_name(province)
    if not province_data:
        for p in service.get_all_provinces():
            if p['id'] == province:
                province_data = p
                break
    
    if not province_data:
        raise HTTPException(status_code=404, detail=f"استان '{province}' یافت نشد")
    
    name = province_data['name']
    
    scraper = get_scraper()
    all_news = scraper.get_all_news()
    

    province_news = []
    for news in all_news:
        news_province = news.get('province', '')
        if name in news_province or news_province in name:
            province_news.append(news)
    
    if not province_news:
        return {
            'province': name,
            'news_count': 0,
            'impact': 0,
            'sentiment': 0,
            'main_categories': {}
        }

    classifier = get_classifier()
    sentiments = []
    categories = []
    
    for news in province_news[:limit]:
        text = news.get('title', '') + ' ' + (news.get('summary', '') or '')
        scores = classifier.classify(text)
        
        sentiment = news.get('sentiment', {})
        sentiments.append(sentiment.get('polarity', 0))
        
        for cat, score in scores.items():
            if score > 5:
                categories.append(cat)
    
    from collections import Counter
    cat_counter = Counter(categories)
    
    avg_sentiment = sum(sentiments) / len(sentiments) if sentiments else 0
    

    impact = 1.0 - avg_sentiment * 0.15
    if avg_sentiment < -0.2:
        impact += 0.05
    
    impact = max(0.85, min(1.15, impact))
    
    return {
        'province': name,
        'news_count': len(province_news),
        'impact_factor': round(impact, 3),
        'impact_percent': round((impact - 1.0) * 100, 1),
        'avg_sentiment': round(avg_sentiment, 3),
        'main_categories': dict(cat_counter.most_common(3))
    }


async def _calculate_news_impact(analyzed_news: List[Dict]) -> Dict:
    """محاسبه تاثیر اخبار از داده‌های تحلیل‌شده"""
    impact_scores = {
        'economic': 0,
        'climate': 0,
        'security': 0,
        'education': 0,
        'infrastructure': 0,
        'family': 0,
        'health': 0
    }
    
    news_with_analysis = 0
    for item in analyzed_news:
        if item.get('analysis') and item['analysis'].get('scores'):
            news_with_analysis += 1
            for key, value in item['analysis']['scores'].items():
                if key in impact_scores:
                    impact_scores[key] += value

    count = max(1, news_with_analysis)
    for key in impact_scores:
        impact_scores[key] = round((impact_scores[key] / count) * 10) / 10

    sorted_causes = sorted(impact_scores.items(), key=lambda x: x[1], reverse=True)
    
    classifier = get_classifier()
    
    return {
        'analyzed_news_count': len(analyzed_news),
        'impact_scores': impact_scores,
        'top_causes': [
            {
                'cause': k,
                'label': classifier.get_category_label(k),
                'score': v
            } for k, v in sorted_causes[:5] if v > 0
        ],
        'news': analyzed_news[:10]
    }