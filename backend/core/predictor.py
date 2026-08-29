import numpy as np
from sklearn.linear_model import LinearRegression
import random
from typing import List, Dict, Any, Optional
from datetime import datetime
from collections import Counter
import json
from pathlib import Path


class Predictor:

    def __init__(self):
        self.news_weight = 0.35
        self.cache = {}
        self.last_news_analysis = None

        self.sentiment_factor = {
            'very_negative': 1.25,
            'negative': 1.12,
            'neutral': 1.0,
            'positive': 0.88,
            'very_positive': 0.78
        }

        self.category_weights = {
            'economic': 1.5,
            'climate': 1.3,
            'security': 1.4,
            'education': 0.8,
            'infrastructure': 0.9,
            'family': 0.7,
            'health': 1.0
        }

    def predict(self, historical_data: Dict, years: int = 5, news_list: Optional[List[Dict]] = None) -> List[Dict]:
        if not historical_data or 'net' not in historical_data:
            return self._generate_empty_predictions(years)

        base_predictions = self._base_predict(historical_data, years)

        if not news_list:
            return base_predictions

        impact_factor, impact_details = self._calculate_news_impact(news_list, historical_data)

        for i, pred in enumerate(base_predictions):
            time_decay = 1.0 - (i / (years * 1.5))
            time_decay = max(0.3, time_decay)

            final_factor = 1.0 + (impact_factor - 1.0) * self.news_weight * time_decay

            pred['predicted_net'] = pred['predicted_net'] * final_factor
            pred['upper_bound'] = pred['upper_bound'] * final_factor * 1.03
            pred['lower_bound'] = pred['lower_bound'] * final_factor * 0.97
            pred['news_impact'] = round((final_factor - 1.0) * 100, 2)
            pred['impact_details'] = impact_details

        self.last_news_analysis = {
            'impact_factor': impact_factor,
            'details': impact_details,
            'timestamp': datetime.now().isoformat()
        }

        return base_predictions

    def _base_predict(self, historical_data: Dict, years: int) -> List[Dict]:
        net_values = historical_data.get('net', [])

        if len(net_values) < 3:
            return self._simple_predict(net_values, years)

        try:
            X = np.array(range(len(net_values))).reshape(-1, 1)
            y = np.array(net_values)

            model = LinearRegression()
            model.fit(X, y)

            predictions = []
            for i in range(1, years + 1):
                pred_val = model.predict(np.array([[len(net_values) + i - 1]]))[0]

                residuals = y - model.predict(X)
                std_error = np.std(residuals) if len(residuals) > 1 else 3000
                std_error = max(1000, std_error)

                predictions.append({
                    "predicted_net": float(pred_val),
                    "upper_bound": float(pred_val + 1.96 * std_error),
                    "lower_bound": float(pred_val - 1.96 * std_error),
                    "news_impact": 0,
                    "impact_details": {}
                })

            return predictions

        except Exception as e:
            print(f"⚠️ خطا در رگرسیون: {e}")
            return self._simple_predict(net_values, years)

    def _simple_predict(self, net_values: List[float], years: int) -> List[Dict]:
        if not net_values:
            return [{"predicted_net": 0, "upper_bound": 1000, "lower_bound": -1000, "news_impact": 0, "impact_details": {}} for _ in range(years)]

        avg = np.mean(net_values)
        std = np.std(net_values) if len(net_values) > 1 else 1000
        trend = (net_values[-1] - net_values[0]) / len(net_values) if len(net_values) > 1 else 0

        predictions = []
        for i in range(1, years + 1):
            pred_val = avg + trend * (len(net_values) + i)
            noise = random.uniform(-std * 0.3, std * 0.3)

            predictions.append({
                "predicted_net": float(pred_val + noise),
                "upper_bound": float(pred_val + std + abs(noise)),
                "lower_bound": float(pred_val - std - abs(noise)),
                "news_impact": 0,
                "impact_details": {}
            })

        return predictions

    def _generate_empty_predictions(self, years: int) -> List[Dict]:
        return [{
            "predicted_net": 0,
            "upper_bound": 1000,
            "lower_bound": -1000,
            "news_impact": 0,
            "impact_details": {}
        } for _ in range(years)]

    def _calculate_news_impact(self, news_list: List[Dict], historical_data: Dict) -> tuple:
        if not news_list:
            return 1.0, {}

        sentiments = []
        categories = []
        provinces = []
        texts = []

        for news in news_list[:30]:
            sentiment = news.get('sentiment', {})
            polarity = sentiment.get('polarity', 0)
            sentiments.append(polarity)

            for cat in news.get('categories', []):
                categories.append(cat)

            if news.get('province'):
                provinces.append(news['province'])

            text = news.get('title', '') + ' ' + (news.get('summary', '') or '')
            texts.append(text)

        avg_sentiment = np.mean(sentiments) if sentiments else 0
        if avg_sentiment < -0.3:
            sent_score = 1.2
        elif avg_sentiment < -0.1:
            sent_score = 1.08
        elif avg_sentiment < 0.1:
            sent_score = 1.0
        elif avg_sentiment < 0.3:
            sent_score = 0.92
        else:
            sent_score = 0.85

        negative_count = sum(1 for s in sentiments if s < -0.1)
        negative_ratio = negative_count / max(1, len(sentiments))
        neg_score = 1.0 + negative_ratio * 0.25

        cat_counter = Counter(categories)
        total_cats = sum(cat_counter.values()) or 1

        weighted_score = 0
        for cat, weight in self.category_weights.items():
            count = cat_counter.get(cat, 0) + cat_counter.get(self._get_fa_category(cat), 0)
            weighted_score += (count / total_cats) * weight

        cat_score = 1.0 + (weighted_score - 0.5) * 0.2
        cat_score = max(0.85, min(1.3, cat_score))

        news_count_factor = min(1.0, len(news_list) / 40)
        count_score = 1.0 + news_count_factor * 0.12

        unique_provinces = len(set(provinces))
        diversity_factor = min(1.0, unique_provinces / 15)
        div_score = 1.0 + diversity_factor * 0.08

        try:
            now = datetime.now()
            recent_count = 0
            for news in news_list[:20]:
                date_str = news.get('date', '')
                if date_str:
                    try:
                        if '/' in date_str:
                            parts = date_str.split('/')
                            if len(parts) == 3:
                                news_date = datetime(
                                    int(parts[0]) if len(parts[0]) == 4 else int(parts[0]) + 1300,
                                    int(parts[1]),
                                    int(parts[2])
                                )
                                days_diff = (now - news_date).days
                                if days_diff < 7:
                                    recent_count += 1
                    except:
                        pass

            recent_ratio = recent_count / max(1, min(20, len(news_list)))
            recency_score = 1.0 + recent_ratio * 0.1
        except:
            recency_score = 1.0

        critical_words = ['بحران', 'فاجعه', 'هشدار', 'اضطراری', 'خطر', 'تهدید', 'ناامنی', 'جنگ']
        critical_count = 0
        for text in texts:
            for word in critical_words:
                if word in text:
                    critical_count += 1
                    break

        critical_ratio = critical_count / max(1, len(texts))
        critical_score = 1.0 + critical_ratio * 0.15

        if len(sentiments) > 5:
            recent_sent = sentiments[-5:] if len(sentiments) >= 5 else sentiments
            if len(recent_sent) >= 3:
                trend = np.polyfit(range(len(recent_sent)), recent_sent, 1)[0]
                if trend < -0.05:
                    trend_score = 1.1
                elif trend < -0.02:
                    trend_score = 1.04
                elif trend < 0.02:
                    trend_score = 1.0
                elif trend < 0.05:
                    trend_score = 0.96
                else:
                    trend_score = 0.9
            else:
                trend_score = 1.0
        else:
            trend_score = 1.0

        province_counter = Counter(provinces)
        max_province_freq = max(province_counter.values()) if province_counter else 0
        freq_score = 1.0 + (max_province_freq / max(1, len(provinces))) * 0.06

        scores = [
            sent_score,
            neg_score,
            cat_score,
            count_score,
            div_score,
            recency_score,
            critical_score,
            trend_score,
            freq_score
        ]

        scores = sorted(scores)
        if len(scores) > 5:
            scores = scores[1:-1]

        final_impact = np.mean(scores)
        final_impact = max(0.80, min(1.40, final_impact))

        impact_details = {
            'avg_sentiment': round(avg_sentiment, 3),
            'negative_ratio': round(negative_ratio, 2),
            'category_score': round(cat_score, 3),
            'news_count': len(news_list),
            'unique_provinces': unique_provinces,
            'critical_ratio': round(critical_ratio, 2),
            'trend': round(trend_score, 3) if 'trend_score' in locals() else 1.0,
            'final_impact': round(final_impact, 3),
            'impact_percent': round((final_impact - 1.0) * 100, 1),
            'top_categories': dict(cat_counter.most_common(3))
        }

        return final_impact, impact_details

    def _get_fa_category(self, en_category: str) -> str:
        mapping = {
            'economic': 'اقتصادی',
            'climate': 'اقلیمی',
            'security': 'امنیتی',
            'education': 'آموزشی',
            'infrastructure': 'زیرساختی',
            'family': 'خانوادگی',
            'health': 'سلامت'
        }
        return mapping.get(en_category, en_category)

    def predict_with_news(self, province: str, historical_data: Dict, years: int = 5, force_fresh: bool = False) -> Dict:
        from .scraper import get_scraper

        scraper = get_scraper()
        all_news = scraper.get_all_news(force_fresh=force_fresh)

        province_news = []
        for news in all_news:
            news_province = news.get('province', '')
            if province in news_province or news_province in province:
                province_news.append(news)

        if len(province_news) < 3:
            province_news = all_news[:15]

        predictions = self.predict(historical_data, years, province_news)
        news_summary = self._get_news_summary(province_news)

        return {
            'province': province,
            'news_count': len(province_news),
            'predictions': predictions,
            'news_summary': news_summary,
            'impact_factor': self.last_news_analysis['impact_factor'] if self.last_news_analysis else 1.0
        }

    def _get_news_summary(self, news_list: List[Dict]) -> Dict:
        if not news_list:
            return {
                'count': 0,
                'avg_sentiment': 0,
                'main_categories': {},
                'sentiment_distribution': {'positive': 0, 'neutral': 0, 'negative': 0}
            }

        categories = []
        sentiments = []

        for news in news_list:
            for cat in news.get('categories', []):
                categories.append(cat)
            sentiment = news.get('sentiment', {})
            polarity = sentiment.get('polarity', 0)
            sentiments.append(polarity)

        pos = sum(1 for s in sentiments if s > 0.1)
        neg = sum(1 for s in sentiments if s < -0.1)
        neu = len(sentiments) - pos - neg

        cat_counter = Counter(categories)

        return {
            'count': len(news_list),
            'avg_sentiment': round(np.mean(sentiments) if sentiments else 0, 3),
            'main_categories': dict(cat_counter.most_common(5)),
            'sentiment_distribution': {
                'positive': pos,
                'neutral': neu,
                'negative': neg
            },
            'negative_ratio': round(neg / max(1, len(sentiments)), 2)
        }

    def get_news_impact_summary(self) -> Dict:
        if self.last_news_analysis:
            return self.last_news_analysis
        return {
            'impact_factor': 1.0,
            'details': {},
            'timestamp': None
        }


_predictor_instance = None


def get_predictor() -> Predictor:
    global _predictor_instance
    if _predictor_instance is None:
        _predictor_instance = Predictor()
    return _predictor_instance


if __name__ == '__main__':
    print("🧪 تست پیش‌بینی با تاثیر اخبار")

    predictor = get_predictor()

    test_data = {
        'years': [1390, 1391, 1392, 1393, 1394, 1395, 1396, 1397, 1398, 1399, 1400, 1401, 1402, 1403, 1404, 1405],
        'net': [-50000, -48000, -45000, -42000, -38000, -35000, -32000, -28000, -25000, -22000, -18000, -15000, -12000, -8000, -5000, -2000]
    }

    test_news = [
        {'title': 'بیکاری در استان به اوج خود رسیده است', 'sentiment': {'polarity': -0.6}, 'categories': ['اقتصادی'], 'province': 'تهران', 'date': '1404/01/15'},
        {'title': 'خشکسالی شدید منابع آبی را تهدید می‌کند', 'sentiment': {'polarity': -0.4}, 'categories': ['اقلیمی'], 'province': 'خوزستان', 'date': '1404/01/14'},
        {'title': 'افزایش نرخ تورم و گرانی مسکن', 'sentiment': {'polarity': -0.5}, 'categories': ['اقتصادی'], 'province': 'تهران', 'date': '1404/01/13'},
        {'title': 'افتتاح چندین کارخانه جدید در استان', 'sentiment': {'polarity': 0.3}, 'categories': ['اقتصادی'], 'province': 'فارس', 'date': '1404/01/12'},
    ]

    result = predictor.predict(test_data, 5, test_news)

    print("\n📊 نتایج پیش‌بینی:")
    for i, pred in enumerate(result):
        print(f"سال {1406 + i}: {pred['predicted_net']:,.0f} نفر (تاثیر: {pred.get('news_impact', 0)}%)")

    print(f"\n📰 ضریب تاثیر اخبار: {predictor.last_news_analysis['impact_factor']:.3f}")
    print(f"📋 جزئیات: {predictor.last_news_analysis['details']}")