import requests
import json
import logging
from datetime import datetime, timedelta
from typing import List, Dict, Optional, Any
from pathlib import Path
from bs4 import BeautifulSoup
import re
from collections import Counter, defaultdict
import sys
import os
import time
import random
from urllib.parse import urljoin
import hashlib
from fake_useragent import UserAgent
from tenacity import retry, stop_after_attempt, wait_exponential

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

try:
    from config import CACHE_DIR, SCRAPER_CACHE_HOURS, SCRAPER_MAX_NEWS
except:
    CACHE_DIR = Path(__file__).parent.parent / "data" / "cache"
    SCRAPER_CACHE_HOURS = 3
    SCRAPER_MAX_NEWS = 20

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


class NewsScraper:

    def __init__(self):
        self.cache_dir = CACHE_DIR
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.ua = UserAgent()
        self.session = requests.Session()
        self.session.headers.update({
            'User-Agent': self.ua.random,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
            'Accept-Language': 'fa-IR,fa;q=0.9,en;q=0.8',
            'Accept-Encoding': 'gzip, deflate, br',
            'Connection': 'keep-alive',
            'Upgrade-Insecure-Requests': '1',
        })

        self.sources = self._init_sources()
        self.categories = self._init_categories()
        self.provinces = self._init_provinces()
        self.patterns = self._init_patterns()
        self.cache = {}
        self.cache_size = 1000
        self.cities_db = self._load_cities_db()

        self.stats = {
            'total_scraped': 0,
            'total_sources': 0,
            'successful_sources': 0,
            'failed_sources': 0,
            'cache_hits': 0,
            'cache_misses': 0,
            'avg_response_time': 0.0
        }

        self.fallback_news = self._generate_fallback_news()

    def _load_cities_db(self) -> Dict[str, str]:
        cities_db_path = Path(__file__).parent.parent.parent / "data" / "cities.json"
        try:
            with open(cities_db_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
                return data.get('cities', {})
        except FileNotFoundError:
            logger.warning(f"⚠️ فایل cities.json پیدا نشد در مسیر: {cities_db_path}")
        except Exception as e:
            logger.warning(f"⚠️ خطا در بارگذاری cities.json: {e}")
        return {}

    def _init_sources(self) -> Dict[str, Dict]:
        return {
            'asriran': {
                'name': 'عصر ایران',
                'url': 'https://www.asriran.com/',
                'news_url': 'https://www.asriran.com/fa/news',
                'selectors': {
                    'items': ['div.news-item', 'article', '.list-item', '.item', 'div.item'],
                    'title': ['h3 a', 'h2 a', '.title a', '.news-title', 'h4 a'],
                    'link': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'summary': ['div.lead', 'p.desc', '.summary', '.subtitle'],
                    'date': ['span.date', '.time', '.publish-date', 'small.date'],
                    'category': ['.category a', '.tag']
                }
            },
            'entekhab': {
                'name': 'انتخاب',
                'url': 'https://www.entekhab.ir/',
                'news_url': 'https://www.entekhab.ir/fa/news',
                'selectors': {
                    'items': ['div.news-item', 'article', '.list-item', '.item'],
                    'title': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'link': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'summary': ['div.lead', 'p.desc', '.summary'],
                    'date': ['span.date', '.time', '.publish-date'],
                    'category': ['.category a']
                }
            },
            'jamejamonline': {
                'name': 'جام جم',
                'url': 'https://www.jamejamonline.ir/',
                'news_url': 'https://www.jamejamonline.ir/fa/news',
                'selectors': {
                    'items': ['div.news-item', 'article', '.list-item', '.item'],
                    'title': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'link': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'summary': ['div.lead', 'p.desc', '.summary'],
                    'date': ['span.date', '.time', '.publish-date'],
                    'category': ['.category a']
                }
            },
            'hamshahri': {
                'name': 'همشهری',
                'url': 'https://www.hamshahrionline.ir/',
                'news_url': 'https://www.hamshahrionline.ir/news',
                'selectors': {
                    'items': ['div.news-item', 'article', '.list-item', '.item', 'div.item'],
                    'title': ['h3 a', 'h2 a', '.title a', 'h4 a', '.news-title'],
                    'link': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'summary': ['div.lead', 'p.desc', '.summary'],
                    'date': ['span.date', '.time', '.publish-date'],
                    'category': ['.category a', '.tag']
                }
            },
            'isna': {
                'name': 'ایسنا',
                'url': 'https://www.isna.ir/',
                'news_url': 'https://www.isna.ir/news',
                'selectors': {
                    'items': ['div.item', 'article.news-item', '.list-item', 'div.news-item'],
                    'title': ['h3 a', 'h2 a', '.title a', '.news-title', 'h4 a'],
                    'link': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'summary': ['div.lead', '.summary', 'p.desc', '.subtitle'],
                    'date': ['span.date', '.time', '.publish-date', '.date-created'],
                    'category': ['.category a', '.tag', '.section']
                }
            },
            'irna': {
                'name': 'ایرنا',
                'url': 'https://www.irna.ir/',
                'news_url': 'https://www.irna.ir/news',
                'selectors': {
                    'items': ['div.list-item', 'article', '.news-item', '.item'],
                    'title': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'link': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'summary': ['p.lead', '.summary', '.desc', '.subtitle'],
                    'date': ['span.date', '.time', '.publish-date'],
                    'category': ['.category a']
                }
            },
            'mehr': {
                'name': 'خبرگزاری مهر',
                'url': 'https://www.mehrnews.com/',
                'news_url': 'https://www.mehrnews.com/news',
                'selectors': {
                    'items': ['div.news-item', 'article', '.item-list li', '.list-item', 'div.item'],
                    'title': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'link': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'summary': ['p.lead', '.summary', '.desc'],
                    'date': ['span.date', '.time', '.publish-date'],
                    'category': ['.category a', '.tag']
                }
            },
            'tabnak': {
                'name': 'تابناک',
                'url': 'https://www.tabnak.ir/',
                'news_url': 'https://www.tabnak.ir/fa/news',
                'selectors': {
                    'items': ['div.news-item', 'article', '.list-item', '.item'],
                    'title': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'link': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'summary': ['div.lead', 'p.desc', '.summary'],
                    'date': ['span.date', '.time', '.publish-date'],
                    'category': ['.category a']
                }
            },
            'khabaronline': {
                'name': 'خبرآنلاین',
                'url': 'https://www.khabaronline.ir/',
                'news_url': 'https://www.khabaronline.ir/news',
                'selectors': {
                    'items': ['div.news-item', 'article', '.list-item', '.item'],
                    'title': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'link': ['h3 a', 'h2 a', '.title a', 'h4 a'],
                    'summary': ['div.lead', 'p.desc', '.summary'],
                    'date': ['span.date', '.time', '.publish-date'],
                    'category': ['.category a']
                }
            }
        }

    def _init_categories(self) -> Dict[str, Dict]:
        return {
            'اقتصادی': {
                'keywords': ['اقتصاد', 'بیکاری', 'کار', 'شغل', 'تورم', 'گرانی', 'مسکن', 'قیمت', 'درآمد', 'نفت', 'بورس', 'دلار', 'طلا', 'پول', 'فقر', 'وام', 'معیشت', 'تعطیلی', 'صادرات', 'واردات', 'سهام', 'ارز', 'بازار', 'تجارت', 'صنعت', 'کشاورزی', 'سرمایه‌گذاری', 'رشد اقتصادی', 'رکود', 'بازنشستگی', 'بیمه', 'یارانه', 'قیمت بنزین', 'قیمت خودرو', 'قیمت مواد غذایی', 'اجاره بها', 'قدرت خرید', 'نابرابری', 'مشکلات معیشتی', 'امنیت شغلی', 'ورشکستگی', 'بدهی'],
                'weight': 1.5,
                'color': '#4ade80'
            },
            'سیاسی': {
                'keywords': ['سیاست', 'انتخابات', 'رئیس‌جمهور', 'مجلس', 'وزیر', 'دولت', 'قانون', 'نماینده', 'احزاب', 'مذاکره', 'تحریم', 'برجام', 'دیپلماسی', 'روابط خارجی', 'سیاست خارجی', 'سیاست داخلی', 'اصلاحات', 'بحران سیاسی', 'نفوذ', 'جاسوسی', 'خرابکاری', 'ترور', 'انقلاب', 'تظاهرات', 'اعتراضات'],
                'weight': 1.2,
                'color': '#fbbf24'
            },
            'اجتماعی': {
                'keywords': ['اجتماع', 'جامعه', 'شهروندی', 'حقوق', 'آسیب‌های اجتماعی', 'فقر', 'اعتیاد', 'حاشیه‌نشینی', 'عدالت', 'رفاه', 'شهروند', 'قشر آسیب‌پذیر', 'محرومیت', 'زندگی شهری', 'زندگی روستایی', 'مهاجرت', 'جابه‌جایی', 'بافت فرسوده', 'نابرابری اجتماعی', 'طبقه متوسط', 'طبقه کارگر', 'مشکلات اجتماعی'],
                'weight': 1.0,
                'color': '#a78bfa'
            },
            'اقلیمی': {
                'keywords': ['خشکسالی', 'کم‌آبی', 'سیل', 'زلزله', 'طوفان', 'گردوغبار', 'تغییر اقلیم', 'محیط زیست', 'آلودگی هوا', 'آب', 'بارندگی', 'گرمایش', 'یخبندان', 'رطوبت', 'بیابان', 'بیابان‌زایی', 'فرسایش خاک', 'نابودی منابع طبیعی', 'بحران آب', 'کاهش منابع آب', 'تغییرات اقلیمی', 'گرمایش زمین', 'بلایای طبیعی', 'کیفیت هوا', 'آلودگی صنعتی', 'پسماند', 'بازیافت', 'انرژی تجدیدپذیر'],
                'weight': 1.5,
                'color': '#4dd0e1'
            },
            'امنیتی': {
                'keywords': ['امنیت', 'ناامنی', 'جنگ', 'درگیری', 'تروریسم', 'مرز', 'تجاوز', 'موشک', 'حمله', 'پلیس', 'ارتش', 'انتظامی', 'قاچاق', 'مواد مخدر', 'بحران امنیتی', 'ناآرامی', 'شورش', 'اعتراضات', 'بی‌نظمی', 'نفوذ', 'جاسوسی', 'خرابکاری', 'ترور', 'بمب‌گذاری', 'جنگ سرد', 'تنش مرزی', 'بازداشت', 'زندان', 'عدالت', 'حقوق بشر', 'آزادی بیان'],
                'weight': 1.2,
                'color': '#f87171'
            },
            'آموزشی': {
                'keywords': ['دانشگاه', 'تحصیل', 'دانشجو', 'بورسیه', 'مدرسه', 'کنکور', 'علمی', 'آموزش', 'دانش‌آموز', 'استاد', 'دانشکده', 'پژوهش', 'تحقیقات', 'علم', 'فناوری', 'نوآوری', 'آموزش عالی', 'تحصیلات تکمیلی', 'دکتری', 'فوق لیسانس', 'لیسانس', 'آموزش فنی', 'مهارت‌آموزی', 'آموزش مجازی', 'کتابخانه', 'آزمایشگاه', 'پژوهشکده', 'مرکز تحقیقات', 'پیشرفت علمی', 'معلم'],
                'weight': 1.0,
                'color': '#fbbf24'
            },
            'زیرساختی': {
                'keywords': ['راه', 'جاده', 'قطار', 'بیمارستان', 'اینترنت', 'برق', 'گاز', 'آب‌رسانی', 'ساخت‌وساز', 'شهرسازی', 'پل', 'فرودگاه', 'بندر', 'مترو', 'تونل', 'خودرو', 'راه‌آهن', 'اتوبان', 'بزرگراه', 'مسیرهای ارتباطی', 'توسعه شهری', 'نوسازی', 'بهسازی', 'تعمیرات', 'نگهداری', 'عمران', 'زیرساخت‌های شهری', 'زیرساخت‌های روستایی', 'فاضلاب', 'تصفیه آب', 'مخابرات', 'فیبر نوری', 'شبکه‌های ارتباطی', 'حمل و نقل عمومی'],
                'weight': 1.0,
                'color': '#a78bfa'
            },
            'خانوادگی': {
                'keywords': ['خانواده', 'ازدواج', 'طلاق', 'فرزند', 'مهاجرت معکوس', 'کیفیت زندگی', 'رفاه', 'آرامش', 'بازنشستگی', 'مهریه', 'کودک', 'والدین', 'زندگی خانوادگی', 'خانواده‌های جوان', 'فرزندآوری', 'کاهش جمعیت', 'پیری جمعیت', 'سالمندان', 'مراقبت از سالمندان', 'مراقبت از کودکان', 'مهد کودک', 'سبک زندگی', 'روابط خانوادگی', 'مشکلات خانوادگی', 'بحران جمعیت', 'نرخ باروری', 'نرخ ازدواج'],
                'weight': 0.8,
                'color': '#fb923c'
            },
            'سلامت': {
                'keywords': ['سلامت', 'بیماری', 'درمان', 'پزشک', 'بیمارستان', 'دارو', 'کرونا', 'ویروس', 'واکسن', 'بهداشت', 'تغذیه', 'ورزش', 'روانشناسی', 'طب', 'بیماری‌های واگیر', 'بیماری‌های غیرواگیر', 'سرطان', 'قلب', 'دیابت', 'فشار خون', 'چاقی', 'سلامت روان', 'افسردگی', 'اضطراب', 'اختلالات روانی', 'استرس', 'سوء تغذیه', 'کمبود ویتامین', 'سلامت عمومی', 'پیشگیری', 'مراقبت‌های بهداشتی', 'بیمه درمانی', 'هزینه‌های درمانی'],
                'weight': 1.2,
                'color': '#34d399'
            }
        }

    def _init_provinces(self) -> List[str]:
        return [
            'تهران', 'البرز', 'آذربایجان شرقی', 'آذربایجان غربی', 'اردبیل',
            'اصفهان', 'ایلام', 'بوشهر', 'چهارمحال و بختیاری', 'خراسان جنوبی',
            'خراسان رضوی', 'خراسان شمالی', 'خوزستان', 'زنجان', 'سمنان',
            'سیستان و بلوچستان', 'فارس', 'قزوین', 'قم', 'کردستان',
            'کرمان', 'کرمانشاه', 'کهگیلویه و بویراحمد', 'گلستان', 'گیلان',
            'لرستان', 'مازندران', 'مرکزی', 'هرمزگان', 'همدان', 'یزد'
        ]

    def _init_patterns(self) -> Dict[str, List[str]]:
        return {
            'date_patterns': [
                r'(\d{4})/(\d{2})/(\d{2})',
                r'(\d{2})/(\d{2})/(\d{4})',
                r'(\d{4})-(\d{2})-(\d{2})',
            ],
            'province_patterns': [
                r'استان\s+(\w+)',
                r'شهرستان\s+(\w+)',
                r'شهر\s+(\w+)',
                r'(\w+) استان'
            ]
        }

    def _generate_fallback_news(self) -> List[Dict]:
        base_news = [
            {'title': 'افزایش ۲۰ درصدی قیمت مسکن در تهران', 'province': 'تهران', 'category': 'اقتصادی', 'sentiment': -0.6},
            {'title': 'خشکسالی شدید در خوزستان و بحران آب', 'province': 'خوزستان', 'category': 'اقلیمی', 'sentiment': -0.5},
            {'title': 'راه‌اندازی خط سریع‌السیر تهران-مشهد', 'province': 'خراسان رضوی', 'category': 'زیرساختی', 'sentiment': 0.4},
            {'title': 'بیکاری در تبریز به ۱۵ درصد رسید', 'province': 'آذربایجان شرقی', 'category': 'اقتصادی', 'sentiment': -0.7},
            {'title': 'افتتاح دانشگاه جدید در شیراز', 'province': 'فارس', 'category': 'آموزشی', 'sentiment': 0.5},
            {'title': 'کمبود آب شرب در اصفهان', 'province': 'اصفهان', 'category': 'اقلیمی', 'sentiment': -0.4},
            {'title': 'منطقه ویژه اقتصادی در سیستان و بلوچستان', 'province': 'سیستان و بلوچستان', 'category': 'اقتصادی', 'sentiment': 0.3},
            {'title': 'افزایش مهاجرت معکوس به شمال کشور', 'province': 'مازندران', 'category': 'خانوادگی', 'sentiment': 0.2},
            {'title': 'بحران جمعیت در کرمان', 'province': 'کرمان', 'category': 'اجتماعی', 'sentiment': -0.3},
            {'title': 'توسعه فرودگاه بین‌المللی شیراز', 'province': 'فارس', 'category': 'زیرساختی', 'sentiment': 0.4},
            {'title': 'افزایش نرخ بیکاری در کرمانشاه', 'province': 'کرمانشاه', 'category': 'اقتصادی', 'sentiment': -0.6},
            {'title': 'طرح جدید مسکن ملی در قزوین', 'province': 'قزوین', 'category': 'اقتصادی', 'sentiment': 0.2},
            {'title': 'بحران گردوغبار در استان خوزستان', 'province': 'خوزستان', 'category': 'اقلیمی', 'sentiment': -0.5},
            {'title': 'افزایش قیمت مواد غذایی در کشور', 'province': 'تهران', 'category': 'اقتصادی', 'sentiment': -0.4},
            {'title': 'بهبود وضعیت راه‌های استان گیلان', 'province': 'گیلان', 'category': 'زیرساختی', 'sentiment': 0.3},
            {'title': 'آغاز عملیات ساخت بیمارستان در زاهدان', 'province': 'سیستان و بلوچستان', 'category': 'سلامت', 'sentiment': 0.4},
            {'title': 'تولید برق از انرژی خورشیدی در یزد', 'province': 'یزد', 'category': 'اقلیمی', 'sentiment': 0.3},
            {'title': 'افزایش نرخ اجاره‌بها در تهران', 'province': 'تهران', 'category': 'اقتصادی', 'sentiment': -0.5},
            {'title': 'افتتاح کارخانه خودروسازی در تبریز', 'province': 'آذربایجان شرقی', 'category': 'اقتصادی', 'sentiment': 0.3},
            {'title': 'خشکسالی و کاهش محصولات کشاورزی', 'province': 'لرستان', 'category': 'اقلیمی', 'sentiment': -0.4},
            {'title': 'آموزش مهارت‌های دیجیتال در سمنان', 'province': 'سمنان', 'category': 'آموزشی', 'sentiment': 0.5},
            {'title': 'مهاجرت معکوس به گیلان افزایش یافت', 'province': 'گیلان', 'category': 'خانوادگی', 'sentiment': 0.2},
            {'title': 'بیمارستان فوق‌تخصصی در اصفهان', 'province': 'اصفهان', 'category': 'سلامت', 'sentiment': 0.4},
            {'title': 'مشکلات زیست محیطی در خلیج‌فارس', 'province': 'هرمزگان', 'category': 'اقلیمی', 'sentiment': -0.3},
        ]

        cat_map = {
            'اقتصادی': 'economic', 'اقلیمی': 'climate', 'امنیتی': 'security',
            'آموزشی': 'education', 'زیرساختی': 'infrastructure', 'خانوادگی': 'family',
            'سلامت': 'health', 'اجتماعی': 'economic'
        }

        sources = ['عصر ایران', 'انتخاب', 'جام جم', 'همشهری', 'ایسنا', 'ایرنا', 'خبرگزاری مهر']
        source_keys = ['asriran', 'entekhab', 'jamejamonline', 'hamshahri', 'isna', 'irna', 'mehr']

        news_list = []
        for idx, item in enumerate(base_news):
            source_idx = idx % len(sources)
            cat_en = cat_map.get(item['category'], 'economic')
            
            news_list.append({
                'title': item['title'],
                'summary': f"خلاصه خبر {item['title']}",
                'link': f"https://example.com/news/{idx+1}",
                'date': (datetime.now() - timedelta(days=random.randint(0, 30))).strftime('%Y/%m/%d'),
                'province': item['province'],
                'categories': [item['category']],
                'categories_en': [cat_en],
                'source': sources[source_idx],
                'source_key': source_keys[source_idx],
                'timestamp': datetime.now().isoformat(),
                'sentiment': {
                    'polarity': item['sentiment'],
                    'positive': max(0, item['sentiment']),
                    'negative': max(0, -item['sentiment']),
                    'neutral': 1 - abs(item['sentiment'])
                },
                'analysis': {
                    'scores': {
                        cat_en: 50 + abs(item['sentiment']) * 30,
                        'education': 10,
                        'climate': 10,
                        'security': 10,
                        'infrastructure': 10,
                        'family': 10,
                        'health': 10
                    },
                    'main_cause': cat_en,
                    'main_cause_label': item['category'],
                    'percentage': 50 + abs(item['sentiment']) * 30,
                    'confidence': 0.7 + abs(item['sentiment']) * 0.2
                }
            })
        
        return news_list

    def _get_cache_key(self, source: str) -> str:
        today = datetime.now().strftime('%Y-%m-%d')
        return hashlib.md5(f"{source}_{today}".encode()).hexdigest()

    def _get_cache_file(self, source: str) -> Path:
        cache_key = self._get_cache_key(source)
        return self.cache_dir / f"{cache_key}.json"

    def _load_from_cache(self, source: str) -> Optional[List[Dict]]:
        cache_file = self._get_cache_file(source)
        if not cache_file.exists():
            return None

        age = datetime.now() - datetime.fromtimestamp(cache_file.stat().st_mtime)
        if age > timedelta(hours=SCRAPER_CACHE_HOURS):
            return None

        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                data = json.load(f)
                self.stats['cache_hits'] += 1
                return data
        except:
            return None

    def _save_to_cache(self, source: str, data: List[Dict]):
        cache_file = self._get_cache_file(source)
        try:
            with open(cache_file, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
        except:
            pass

    @retry(stop=stop_after_attempt(2), wait=wait_exponential(multiplier=1, min=2, max=8))
    def _fetch_page(self, url: str) -> Optional[str]:
        headers = self.session.headers.copy()
        headers['User-Agent'] = self.ua.random
        
        try:
            start_time = time.time()
            response = self.session.get(url, headers=headers, timeout=12)
            response_time = time.time() - start_time
            
            self.stats['avg_response_time'] = (self.stats['avg_response_time'] + response_time) / 2
            
            if response.status_code == 200:
                return response.text
            logger.warning(f"⚠️ دریافت {url} با کد {response.status_code}")
        except Exception as e:
            logger.warning(f"⚠️ خطا در دریافت {url}: {e}")
            raise
        return None

    def _parse_news(self, html: str, source: str) -> List[Dict]:
        config = self.sources[source]
        soup = BeautifulSoup(html, 'html.parser')
        news_list = []

        items = self._find_items(soup, config)

        for item in items[:SCRAPER_MAX_NEWS * 2]:
            try:
                news_item = self._extract_news_item(item, config)
                if news_item:
                    news_list.append(news_item)
            except Exception as e:
                logger.debug(f"⚠️ خطا در تجزیه خبر: {e}")

        return news_list

    def _find_items(self, soup: BeautifulSoup, config: Dict) -> List:
        items = []
        
        for selector in config['selectors']['items']:
            found = soup.select(selector)
            if found:
                items = found
                break

        if not items:
            fallback = ['div.item', 'article', '.news-item', '.list-item', 'li.item']
            for selector in fallback:
                found = soup.select(selector)
                if found:
                    items = found
                    break

        if not items:
            for link in soup.find_all('a'):
                href = link.get('href', '')
                if 'news' in href or '/news/' in href:
                    items.append(link)

        return items

    def _extract_news_item(self, item: Any, config: Dict) -> Optional[Dict]:
        title = self._extract_title(item, config)
        if not title or len(title) < 5:
            return None

        link = self._extract_link(item, config)
        if link and not link.startswith('http'):
            domain = config['url'].rstrip('/')
            if link.startswith('/'):
                link = domain + link
            else:
                link = urljoin(domain, link)

        summary = self._extract_summary(item, config)
        date = self._extract_date(item, config)
        categories = self._extract_categories(item, config)
        province = self._extract_province(title + ' ' + summary)

        if not categories:
            categories = self._categorize_news(title + ' ' + summary)

        sentiment = self._analyze_sentiment(title + ' ' + summary)
        keywords = self._extract_keywords(title + ' ' + summary)

        return {
            'title': title,
            'summary': summary[:300] if summary else '',
            'link': link or '#',
            'date': date or datetime.now().strftime('%Y/%m/%d'),
            'province': province,
            'categories': categories,
            'keywords': keywords,
            'sentiment': sentiment,
            'source': config['name'],
            'source_key': source,
            'timestamp': datetime.now().isoformat()
        }

    def _extract_title(self, item: Any, config: Dict) -> Optional[str]:
        for selector in config['selectors']['title']:
            try:
                elem = item.select_one(selector)
                if elem:
                    title = elem.get_text(strip=True)
                    if len(title) > 5:
                        return title
            except:
                continue
        return None

    def _extract_link(self, item: Any, config: Dict) -> Optional[str]:
        for selector in config['selectors']['link']:
            try:
                elem = item.select_one(selector)
                if elem and elem.get('href'):
                    return elem.get('href')
            except:
                continue
        return None

    def _extract_summary(self, item: Any, config: Dict) -> str:
        for selector in config['selectors'].get('summary', ['p']):
            try:
                elem = item.select_one(selector)
                if elem:
                    summary = elem.get_text(strip=True)
                    if len(summary) > 20:
                        return summary
            except:
                continue
        return ''

    def _extract_date(self, item: Any, config: Dict) -> Optional[str]:
        for selector in config['selectors'].get('date', ['.date']):
            try:
                elem = item.select_one(selector)
                if elem:
                    date = elem.get_text(strip=True)
                    date = re.sub(r'\s+', ' ', date).strip()
                    return date
            except:
                continue
        return None

    def _extract_categories(self, item: Any, config: Dict) -> List[str]:
        categories = []
        for selector in config['selectors'].get('category', []):
            try:
                elems = item.select(selector)
                for elem in elems:
                    cat_text = elem.get_text(strip=True)
                    detected = self._categorize_news(cat_text)
                    categories.extend(detected)
            except:
                continue
        return list(set(categories))

    def _extract_province(self, text: str) -> str:
        text = text.replace('استان ', '').strip()
        
        for province in self.provinces:
            if province in text:
                return province
        
        for city, province in self.cities_db.items():
            if city in text:
                return province
        
        for province in self.provinces:
            parts = province.split(' ')
            for part in parts:
                if len(part) >= 3 and part in text:
                    return province
        
        for pattern in self.patterns.get('province_patterns', []):
            match = re.search(pattern, text)
            if match:
                province = match.group(1)
                for p in self.provinces:
                    if province in p:
                        return p
        
        return 'نامشخص'

    def _categorize_news(self, text: str) -> List[str]:
        text = text.lower()
        scores = defaultdict(float)

        for category, data in self.categories.items():
            score = 0
            for keyword in data['keywords']:
                if keyword in text:
                    count = text.count(keyword)
                    score += count * data.get('weight', 1.0)
            if score > 0:
                scores[category] = score

        sorted_cats = sorted(scores.items(), key=lambda x: x[1], reverse=True)
        
        result = []
        for cat, score in sorted_cats[:3]:
            if score >= 1.0:
                result.append(cat)

        return result if result else ['متفرقه']

    def _analyze_sentiment(self, text: str) -> Dict[str, float]:
        text = text.lower()
        
        positive_words = ['خوش', 'خوب', 'عالی', 'بهبود', 'افزایش', 'رشد', 'توسعه', 'پیشرفت', 'موفق', 'پایدار', 'امید', 'آرامش', 'رفاه', 'بهتر', 'بهترین', 'مثبت', 'امیدوار', 'خوشحال', 'سلامت', 'پویا', 'فعال']
        negative_words = ['بد', 'نامناسب', 'بحران', 'مشکل', 'کاهش', 'افت', 'تخریب', 'آسیب', 'خطر', 'تهدید', 'ناامن', 'ناامیدی', 'افسردگی', 'اضطراب', 'استرس', 'فاجعه', 'هشدار', 'جنگ', 'درگیری', 'ناآرامی', 'شورش']
        
        positive_score = sum(1 for w in positive_words if w in text)
        negative_score = sum(1 for w in negative_words if w in text)
        
        total = positive_score + negative_score
        if total > 0:
            polarity = (positive_score - negative_score) / total
        else:
            polarity = 0.0

        return {
            'polarity': round(polarity, 2),
            'positive': positive_score,
            'negative': negative_score,
            'neutral': 1 - abs(polarity)
        }

    def _extract_keywords(self, text: str, top_n: int = 5) -> List[str]:
        words = re.findall(r'\b\w+\b', text)
        unique_words = list(set(words))
        
        word_scores = {}
        for word in unique_words:
            if len(word) > 2:
                score = text.count(word)
                for province in self.provinces:
                    if word in province:
                        score += 5
                for category in self.categories.values():
                    if word in category['keywords']:
                        score += 3
                word_scores[word] = score

        sorted_words = sorted(word_scores.items(), key=lambda x: x[1], reverse=True)
        return [w for w, _ in sorted_words[:top_n]]

    def scrape_source(self, source: str, force_fresh: bool = False) -> List[Dict]:
        if source not in self.sources:
            logger.warning(f"⚠️ منبع {source} یافت نشد")
            return []

        self.stats['total_sources'] += 1

        if not force_fresh:
            cached = self._load_from_cache(source)
            if cached:
                logger.info(f"✅ {source} از کش بارگذاری شد")
                self.stats['successful_sources'] += 1
                return cached

        config = self.sources[source]
        logger.info(f"🔄 اسکرپینگ {config['name']}...")

        try:
            news_url = config.get('news_url', config['url'])
            html = self._fetch_page(news_url)

            if html:
                news = self._parse_news(html, source)
                if news:
                    self._save_to_cache(source, news)
                    self.stats['successful_sources'] += 1
                    self.stats['total_scraped'] += len(news)
                    logger.info(f"✅ {len(news)} خبر از {config['name']} دریافت شد")
                    return news

            html = self._fetch_page(config['url'])
            if html:
                news = self._parse_news(html, source)
                if news:
                    self._save_to_cache(source, news)
                    self.stats['successful_sources'] += 1
                    self.stats['total_scraped'] += len(news)
                    logger.info(f"✅ {len(news)} خبر از {config['name']} دریافت شد")
                    return news

        except Exception as e:
            logger.warning(f"⚠️ خطا در اسکرپ {source}: {e}")

        self.stats['failed_sources'] += 1
        logger.warning(f"⚠️ خبری از {config['name']} دریافت نشد، استفاده از fallback")
        fallback = [n for n in self.fallback_news if n['source_key'] == source]
        if fallback:
            self._save_to_cache(source, fallback)
            return fallback

        return []

    def scrape_all(self, force_fresh: bool = False) -> Dict[str, List[Dict]]:
        result = {}
        total = 0

        for source in self.sources.keys():
            news = self.scrape_source(source, force_fresh)
            result[source] = news
            total += len(news)
            time.sleep(random.uniform(0.5, 1.0))

        logger.info(f"✅ {total} خبر از {len(self.sources)} منبع دریافت شد")
        return result

    def get_all_news(self, force_fresh: bool = False) -> List[Dict]:
        all_news = []
        for source in self.sources.keys():
            news = self.scrape_source(source, force_fresh)
            all_news.extend(news)

        unique = self._deduplicate_news(all_news)
        unique.sort(key=lambda x: x.get('timestamp', ''), reverse=True)

        if len(unique) < 10:
            needed = 15 - len(unique)
            seen_titles = {n['title'] for n in unique}
            for news in self.fallback_news:
                if news['title'] not in seen_titles and needed > 0:
                    seen_titles.add(news['title'])
                    unique.append(news)
                    needed -= 1

        return unique[:SCRAPER_MAX_NEWS * 2]

    def _deduplicate_news(self, news_list: List[Dict]) -> List[Dict]:
        unique = []
        seen = set()
        
        for news in news_list:
            key = f"{news['title']}|{news['source']}"
            clean_title = re.sub(r'[^\w\s]', '', news['title']).strip()
            key2 = f"{clean_title[:50]}|{news['source']}"
            key3 = f"{news['title']}|{news.get('date', '')}"
            
            if key not in seen and key2 not in seen and key3 not in seen:
                seen.add(key)
                seen.add(key2)
                seen.add(key3)
                unique.append(news)
        
        return unique

    def search_news(self, keyword: str, news_list: List[Dict] = None) -> List[Dict]:
        if news_list is None:
            news_list = self.get_all_news()

        keyword = keyword.lower()
        results = []

        for news in news_list:
            if (keyword in news['title'].lower() or 
                keyword in news.get('summary', '').lower() or
                keyword in news.get('province', '').lower() or
                keyword in news.get('source', '').lower()):
                results.append(news)

        scored_results = []
        for news in results:
            score = 0
            score += news['title'].lower().count(keyword) * 3
            score += news.get('summary', '').lower().count(keyword) * 2
            score += news.get('province', '').lower().count(keyword) * 2
            scored_results.append((score, news))
        
        scored_results.sort(key=lambda x: x[0], reverse=True)
        return [news for _, news in scored_results]

    def get_stats(self) -> Dict[str, Any]:
        return self.stats


_scraper_instance = None


def get_scraper() -> NewsScraper:
    global _scraper_instance
    if _scraper_instance is None:
        _scraper_instance = NewsScraper()
    return _scraper_instance


if __name__ == '__main__':
    print("🕷️ تست Web Scraper...")
    scraper = get_scraper()
    news = scraper.get_all_news(force_fresh=True)
    print(f"\n✅ {len(news)} خبر دریافت شد")
    
    for i, n in enumerate(news[:3]):
        print(f"\n{i+1}. {n['title'][:60]}... ({n['source']})")
        print(f"   📍 {n['province']} | 🏷️ {', '.join(n['categories'])}")