#!/usr/bin/env python3
import base64
import concurrent.futures
import ipaddress
import json
import os
import random
import re
import shutil
import socket
import ssl
import subprocess
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

PRIORITY_SOURCES = [
    "https://cdn.jsdelivr.net/gh/igareck/vpn-configs-for-russia@main/BLACK_VLESS_RUS.txt",
    "https://cdn.jsdelivr.net/gh/igareck/vpn-configs-for-russia@main/Vless-Reality-White-Lists-Rus-Mobile.txt",
]

FALLBACK_SOURCES = [
    "https://cdn.jsdelivr.net/gh/barry-far/V2ray-Config@main/All_Configs_Sub.txt",
    "https://cdn.jsdelivr.net/gh/SoliSpirit/v2ray-configs@main/all_configs.txt",
    "https://cdn.jsdelivr.net/gh/ermaozi/get_subscribe@main/subscribe/v2ray.txt",
    "https://cdn.jsdelivr.net/gh/peasoft/NoMoreWalls@master/list.txt",
    "https://cdn.jsdelivr.net/gh/MatinGhanbari/v2ray-configs@main/subscriptions/v2ray/all_sub.txt",
    "https://cdn.jsdelivr.net/gh/aiboboxx/v2rayfree@main/sub",
]

BASE_PORT = 25000
MAX_TCP_OPEN = 1200
MAX_TCP_SCAN = 6500
TCP_CONCURRENCY = 60
MIN_VERIFIED_SERVERS = 2
MAX_LIVE_TARGET = 40
MAX_REALITY = 20
MAX_WS_TLS = 15
MAX_SERVERS = MAX_REALITY + MAX_WS_TLS
BATCH_SIZE = 40
TEST_HOST = "www.gstatic.com"
TEST_PORT = 443
TEST_PATH = "/generate_204"
TEST_TIMEOUT = 5.5
MAX_PING = 450
TEST_OK_STATUSES = (200, 204)

UUID_RE = re.compile(r'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$')
HEX_RE = re.compile(r'^[0-9a-fA-F]+$')
IPV4_RE = re.compile(r'^\d{1,3}(?:\.\d{1,3}){3}$')

ALLOWED_COUNTRY_CODES = {
    "al", "ad", "at", "by", "be", "ba", "bg", "hr", "cy", "cz", "dk", "ee",
    "fi", "fr", "de", "gr", "hu", "is", "ie", "it", "xk", "lv", "li", "lt",
    "lu", "mt", "md", "mc", "me", "nl", "mk", "no", "pl", "pt", "ro", "sm",
    "rs", "sk", "si", "es", "se", "ch", "ua", "gb", "va", "gi", "im", "je",
    "gg", "fo", "ax", "am", "az", "ge", "kz", "kg", "tj", "tm", "uz", "tr",
    "us", "ca", "mx", "jp", "kr", "sg", "hk", "tw", "mo", "cn", "in", "id",
    "th", "vn", "my", "ph", "au", "nz", "br", "ar", "cl", "co", "pe", "uy",
    "py", "bo", "ec", "ve", "cr", "pa", "pr", "do", "gt", "sv", "hn", "ni",
    "cu", "jm", "tt", "bs", "bb", "bz", "za", "eg", "ng", "iq", "sa", "qa",
    "ae", "il", "jo", "kw", "bh", "om", "ye", "lb", "sy", "af", "bd", "pk",
    "lk", "np", "kh", "la", "mm", "mn", "bn", "mv", "tn", "ma", "dz", "ke",
    "gh", "et", "tz", "ug", "sn", "ci", "cm", "zw", "mz", "ao", "mg", "mu",
    "sc", "fj", "pg", "gl", "bm", "ky", "vg", "vi", "aw", "cw", "sx", "gf",
    "re", "mq", "gp", "pf", "nc",
}

COUNTRY_TRANSLATIONS = {
    'nl': 'Нидерланды', 'de': 'Германия', 'us': 'США', 'fi': 'Финляндия',
    'fr': 'Франция', 'gb': 'Великобритания', 'pl': 'Польша', 'se': 'Швеция',
    'jp': 'Япония', 'tr': 'Турция', 'kz': 'Казахстан', 'ru': 'Россия',
    'ua': 'Украина', 'sg': 'Сингапур', 'ca': 'Канада', 'it': 'Италия',
    'es': 'Испания', 'ch': 'Швейцария', 'lt': 'Литва', 'at': 'Австрия',
    'be': 'Бельгия', 'bg': 'Болгария', 'hr': 'Хорватия', 'cy': 'Кипр',
    'cz': 'Чехия', 'dk': 'Дания', 'ee': 'Эстония', 'gr': 'Греция',
    'hu': 'Венгрия', 'ie': 'Ирландия', 'is': 'Исландия', 'lv': 'Латвия',
    'lu': 'Люксембург', 'mt': 'Мальта', 'md': 'Молдова', 'no': 'Норвегия',
    'pt': 'Португалия', 'ro': 'Румыния', 'rs': 'Сербия', 'sk': 'Словакия',
    'si': 'Словения', 'by': 'Беларусь', 'am': 'Армения', 'ge': 'Грузия',
    'az': 'Азербайджан', 'uz': 'Узбекистан', 'kg': 'Киргизия', 'tj': 'Таджикистан',
    'tm': 'Туркменистан', 'ae': 'ОАЭ',
    'il': 'Израиль', 'in': 'Индия', 'id': 'Индонезия', 'kr': 'Южная Корея',
    'th': 'Таиланд', 'vn': 'Вьетнам', 'my': 'Малайзия', 'ph': 'Филиппины',
    'au': 'Австралия', 'nz': 'Новая Зеландия', 'br': 'Бразилия',
    'ar': 'Аргентина', 'cl': 'Чили', 'mx': 'Мексика', 'za': 'ЮАР',
    'eg': 'Египет', 'ng': 'Нигерия', 'ir': 'Иран', 'iq': 'Ирак',
    'sa': 'Саудовская Аравия', 'qa': 'Катар', 'hk': 'Гонконг', 'tw': 'Тайвань',
    'mo': 'Макао', 'cn': 'Китай', 'mk': 'Северная Македония', 'al': 'Албания',
    'ba': 'Босния и Герцеговина', 'me': 'Черногория', 'xk': 'Косово',
    'mc': 'Монако', 'ad': 'Андорра', 'sm': 'Сан-Марино', 'li': 'Лихтенштейн',
    'va': 'Ватикан', 'ax': 'Аландские острова',
    'cr': 'Коста-Рика', 'pa': 'Панама', 'co': 'Колумбия', 'pe': 'Перу',
    'uy': 'Уругвай', 'py': 'Парагвай', 'bo': 'Боливия', 'ec': 'Эквадор',
    've': 'Венесуэла', 'bd': 'Бангладеш', 'pk': 'Пакистан', 'lk': 'Шри-Ланка',
    'np': 'Непал', 'kh': 'Камбоджа', 'la': 'Лаос', 'mm': 'Мьянма',
    'mn': 'Монголия', 'bn': 'Бруней', 'mv': 'Мальдивы', 'af': 'Афганистан',
    'sy': 'Сирия', 'lb': 'Ливан', 'jo': 'Иордания', 'kw': 'Кувейт',
    'bh': 'Бахрейн', 'om': 'Оман', 'ye': 'Йемен', 'tn': 'Тунис',
    'ma': 'Марокко', 'dz': 'Алжир', 'ke': 'Кения', 'gh': 'Гана',
    'et': 'Эфиопия', 'tz': 'Танзания', 'ug': 'Уганда', 'sn': 'Сенегал',
    'ci': 'Кот-д’Ивуар', 'cm': 'Камерун', 'zw': 'Зимбабве', 'mz': 'Мозамбик',
    'ao': 'Ангола', 'mg': 'Мадагаскар', 'mu': 'Маврикий',
    'sc': 'Сейшельские Острова', 'pr': 'Пуэрто-Рико', 'do': 'Доминикана',
    'gt': 'Гватемала', 'sv': 'Сальвадор', 'hn': 'Гондурас', 'ni': 'Никарагуа',
    'cu': 'Куба', 'jm': 'Ямайка', 'tt': 'Тринидад и Тобаго', 'bs': 'Багамы',
    'bb': 'Барбадос', 'bz': 'Белиз', 'fj': 'Фиджи',
    'pg': 'Папуа — Новая Гвинея', 'gi': 'Гибралтар', 'im': 'Остров Мэн',
    'je': 'Джерси', 'gg': 'Гернси', 'fo': 'Фарерские острова',
    'gl': 'Гренландия', 'bm': 'Бермуды', 'ky': 'Каймановы острова',
    'vg': 'Британские Виргинские острова', 'vi': 'Виргинские острова США',
    'aw': 'Аруба', 'cw': 'Кюрасао', 'sx': 'Синт-Мартен',
    'gf': 'Французская Гвиана', 're': 'Реюньон', 'mq': 'Мартиника',
    'gp': 'Гваделупа', 'pf': 'Французская Полинезия', 'nc': 'Новая Каледония',
}

CITY_TRANSLATIONS = {
    'amsterdam': 'Амстердам', 'rotterdam': 'Роттердам', 'the hague': 'Гаага',
    'hague': 'Гаага', 'frankfurt': 'Франкфурт', 'frankfurt am main': 'Франкфурт',
    'berlin': 'Берлин', 'munich': 'Мюнхен', 'hamburg': 'Гамбург',
    'dusseldorf': 'Дюссельдорф', 'cologne': 'Кёльн', 'stuttgart': 'Штутгарт',
    'new york': 'Нью-Йорк', 'new york city': 'Нью-Йорк',
    'los angeles': 'Лос-Анджелес', 'chicago': 'Чикаго', 'ashburn': 'Ашберн',
    'dallas': 'Даллас', 'miami': 'Майами', 'seattle': 'Сиэтл',
    'san jose': 'Сан-Хосе', 'san francisco': 'Сан-Франциско',
    'atlanta': 'Атланта', 'denver': 'Денвер', 'phoenix': 'Финикс',
    'helsinki': 'Хельсинки', 'paris': 'Париж', 'marseille': 'Марсель',
    'london': 'Лондон', 'manchester': 'Манчестер', 'warsaw': 'Варшава',
    'stockholm': 'Стокгольм', 'tokyo': 'Токио', 'osaka': 'Осака',
    'singapore': 'Сингапур', 'toronto': 'Торонто', 'montreal': 'Монреаль',
    'vancouver': 'Ванкувер', 'zurich': 'Цюрих', 'geneva': 'Женева',
    'moscow': 'Москва', 'saint petersburg': 'Санкт-Петербург',
    'vilnius': 'Вильнюс', 'riga': 'Рига', 'tallinn': 'Таллин',
    'istanbul': 'Стамбул', 'tel aviv': 'Тель-Авив', 'jerusalem': 'Иерусалим',
    'dubai': 'Дубай', 'seoul': 'Сеул', 'hong kong': 'Гонконг',
    'mumbai': 'Мумбаи', 'delhi': 'Дели', 'bangkok': 'Бангкок',
    'kuala lumpur': 'Куала-Лумпур', 'jakarta': 'Джакарта', 'manila': 'Манила',
    'sydney': 'Сидней', 'melbourne': 'Мельбурн', 'auckland': 'Окленд',
    'sao paulo': 'Сан-Паулу', 'rio de janeiro': 'Рио-де-Жанейро',
    'buenos aires': 'Буэнос-Айрес', 'santiago': 'Сантьяго',
    'mexico city': 'Мехико', 'johannesburg': 'Йоханнесбург',
    'cape town': 'Кейптаун', 'cairo': 'Каир', 'kiev': 'Киев', 'kyiv': 'Киев',
    'odesa': 'Одесса', 'odessa': 'Одесса', 'kharkiv': 'Харьков',
    'lviv': 'Львов', 'almaty': 'Алматы', 'astana': 'Астана',
    'nur-sultan': 'Нур-Султан', 'tashkent': 'Ташкент', 'baku': 'Баку',
    'yerevan': 'Ереван', 'tbilisi': 'Тбилиси', 'chisinau': 'Кишинёв',
    'belgrade': 'Белград', 'zagreb': 'Загреб', 'ljubljana': 'Любляна',
    'bratislava': 'Братислава', 'prague': 'Прага', 'vienna': 'Вена',
    'budapest': 'Будапешт', 'bucharest': 'Бухарест', 'sofia': 'София',
    'athens': 'Афины', 'lisbon': 'Лиссабон', 'madrid': 'Мадрид',
    'barcelona': 'Барселона', 'rome': 'Рим', 'milan': 'Милан',
    'copenhagen': 'Копенгаген', 'oslo': 'Осло', 'reykjavik': 'Рейкьявик',
    'dublin': 'Дублин', 'brussels': 'Брюссель', 'luxembourg': 'Люксембург',
    'valletta': 'Валлетта', 'nicosia': 'Никосия', 'tirana': 'Тирана',
    'skopje': 'Скопье', 'sarajevo': 'Сараево', 'podgorica': 'Подгорица',
    'pristina': 'Приштина', 'minsk': 'Минск',
}

DEFAULT_SERVERS = [
    {
        "id": "nl-1",
        "name": "Нидерланды, Амстердам",
        "country": "Нидерланды",
        "countryCode": "nl",
        "host": "nl1.millvpn.net",
        "port": 443,
        "uuid": "b8130833-2943-48fb-9759-994c6d7d6f51",
        "transport": "TCP / Reality",
        "security": "reality",
        "ping": 38,
        "status": "Online",
        "vlessUrl": "vless://b8130833-2943-48fb-9759-994c6d7d6f51@nl1.millvpn.net:443?encryption=none&security=reality&sni=dl.google.com&fp=chrome&pbk=J9F0x8A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S&type=tcp&flow=xtls-rprx-vision#Amsterdam+%231"
    },
    {
        "id": "de-1",
        "name": "Германия, Франкфурт",
        "country": "Германия",
        "countryCode": "de",
        "host": "de1.millvpn.net",
        "port": 443,
        "uuid": "4f92d21a-6d2b-4e8c-9a13-410a84e51234",
        "transport": "TCP / Reality",
        "security": "reality",
        "ping": 45,
        "status": "Online",
        "vlessUrl": "vless://4f92d21a-6d2b-4e8c-9a13-410a84e51234@de1.millvpn.net:443?encryption=none&security=reality&sni=cloudflare.com&fp=firefox&pbk=A1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6Q7R8S9T0U1V#Frankfurt+%231"
    },
    {
        "id": "fi-1",
        "name": "Финляндия, Хельсинки",
        "country": "Финляндия",
        "countryCode": "fi",
        "host": "fi1.millvpn.net",
        "port": 443,
        "uuid": "7a8b9c0d-1234-5678-90ab-cdef12345678",
        "transport": "TCP / Reality",
        "security": "reality",
        "ping": 24,
        "status": "Online",
        "vlessUrl": "vless://7a8b9c0d-1234-5678-90ab-cdef12345678@fi1.millvpn.net:443?encryption=none&security=reality&sni=microsoft.com&fp=chrome&pbk=F6E5D4C3B2A1Z9Y8X7W6V5U4T3S2R1Q0P9O8N7M6L5K#Helsinki+%231"
    }
]


def find_xray_binary():
    for name in ("xray", "xray.exe"):
        found = shutil.which(name)
        if found:
            return found
    candidates = [
        os.path.abspath(os.path.join("xray-bin", "xray")),
        os.path.abspath(os.path.join("xray-bin", "xray.exe")),
        os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "xray-bin", "xray")),
        os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "xray-bin", "xray.exe")),
        os.path.abspath("xray.exe"),
        os.path.abspath(os.path.join("..", "xray", "xray.exe")),
        os.path.abspath(os.path.join("..", "xray", "xray")),
        os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "xray", "xray.exe")),
        os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "xray", "xray")),
        os.path.abspath("xray"),
        "xray.exe",
        "xray",
    ]
    if os.name == "nt":
        candidates.insert(0, r"C:\Users\Админ\Desktop\mill vpn\xray\xray.exe")
    for c in candidates:
        try:
            if os.path.isfile(c):
                return c
        except Exception:
            pass
    return None


def looks_like_base64(text):
    compact = "".join(str(text or "").split())
    if len(compact) < 16:
        return False
    return bool(re.match(r'^[A-Za-z0-9+/=_-]+$', compact))


def decode_base64_subscription(text):
    try:
        compact = "".join(str(text or "").split())
        if not compact:
            return ""
        compact = compact.replace('-', '+').replace('_', '/')
        pad = len(compact) % 4
        if pad == 1:
            return ""
        if pad:
            compact += '=' * (4 - pad)
        return base64.b64decode(compact).decode('utf-8', errors='ignore')
    except Exception:
        return ""


def parse_vless_list(text):
    urls = []
    for line in str(text or "").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        idx = line.lower().find("vless://")
        if idx < 0:
            continue
        url = line[idx:].split()[0]
        if url.startswith("vless://"):
            urls.append(url)
    return urls


def fetch_single_source(src):
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    try:
        req = urllib.request.Request(
            src,
            headers={"User-Agent": "v2rayN/6.60", "Accept": "text/plain, */*"},
        )
        with urllib.request.urlopen(req, timeout=10, context=ctx) as resp:
            content = resp.read().decode("utf-8", errors="ignore")
        urls = parse_vless_list(content)
        if not urls and looks_like_base64(content):
            urls = parse_vless_list(decode_base64_subscription(content))
        return urls
    except Exception as e:
        print(f"Notice: failed fetching {src}: {e}", flush=True)
        return []


def fetch_source_set(sources):
    urls = []
    if not sources:
        return urls
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        for result in executor.map(fetch_single_source, sources):
            urls.extend(result or [])
    return urls


def fetch_sources():
    priority_urls = fetch_source_set(PRIORITY_SOURCES)
    random.shuffle(priority_urls)
    print(f"Priority (RU) raw links: {len(priority_urls)}", flush=True)

    fallback_urls = fetch_source_set(FALLBACK_SOURCES)
    random.shuffle(fallback_urls)
    print(f"Fallback raw links: {len(fallback_urls)}", flush=True)

    return priority_urls, fallback_urls


def valid_pbk(pbk):
    if not pbk or " " in pbk:
        return False
    try:
        padded = pbk + "=" * (-len(pbk) % 4)
        return len(base64.urlsafe_b64decode(padded)) == 32
    except Exception:
        return False


def is_cloudflare_host(host):
    if not IPV4_RE.match(host):
        return False
    try:
        octets = [int(part) for part in host.split(".")]
    except Exception:
        return False
    if len(octets) != 4:
        return False
    a, b = octets[0], octets[1]
    if a == 104 and 16 <= b <= 31:
        return True
    if a == 172 and 64 <= b <= 71:
        return True
    if (a, b) in (
        (188, 114), (162, 158), (162, 159), (141, 101),
        (190, 93), (198, 41), (173, 245),
    ):
        return True
    return False


def is_ip_literal(host):
    value = (host or "").strip().strip("[]")
    if not value:
        return False
    try:
        ipaddress.ip_address(value)
        return True
    except ValueError:
        return False


def parse_vless(url, allow_ws_tls=False):
    try:
        if not url.startswith("vless://"):
            return None
        rest = url[8:]
        if "#" in rest:
            rest = rest.split("#", 1)[0]
        if "@" not in rest:
            return None
        uuid_part, host_part = rest.split("@", 1)
        if not UUID_RE.match(uuid_part):
            return None
        if "?" in host_part:
            host_port, query = host_part.split("?", 1)
        else:
            host_port, query = host_part, ""
        if host_port.startswith("["):
            return None
        if host_port.count(":") > 1:
            return None
        if ":" in host_port:
            host, port_str = host_port.rsplit(":", 1)
        else:
            host, port_str = host_port, "443"
        host = host.strip().lower()
        if not host or not port_str.isdigit():
            return None
        if host.endswith(".ir"):
            return None
        if is_cloudflare_host(host):
            return None
        port = int(port_str)

        params = {}
        if query:
            for k, v in urllib.parse.parse_qsl(query, keep_blank_values=True):
                params[k.lower()] = v

        if params.get("encryption", "none").lower() != "none":
            return None

        net_type = params.get("type", "tcp").lower()
        if net_type == "raw":
            net_type = "tcp"
        security = params.get("security", "").lower()

        sni = params.get("sni", "").strip()
        if not sni and security == "tls" and net_type == "ws":
            sni = params.get("host", "").strip()
        if not sni or " " in sni:
            return None

        flow = params.get("flow", "").strip()
        if flow != "xtls-rprx-vision":
            flow = ""

        if security == "reality":
            if net_type not in ("tcp", "grpc"):
                return None
            pbk = params.get("pbk", "").strip()
            if not valid_pbk(pbk):
                return None
            sid = params.get("sid", "").strip()
            if sid:
                if len(sid) > 16 or len(sid) % 2 != 0 or not HEX_RE.match(sid):
                    return None
            if net_type == "grpc":
                flow = ""
                service_name = params.get("servicename", "").strip()
                if not service_name:
                    return None
                authority = params.get("authority", "").strip()
                if authority and not re.match(r'^[A-Za-z0-9._\-:]+$', authority):
                    return None
            return {
                "host": host,
                "port": port,
                "uuid": uuid_part,
                "sni": sni,
                "pbk": pbk,
                "sid": sid,
                "flow": flow,
                "net": net_type,
                "security": "reality",
                "transport": "grpc / Reality" if net_type == "grpc" else "tcp / Reality",
                "serviceName": params.get("servicename", "").strip(),
                "authority": params.get("authority", "").strip(),
                "vlessUrl": url,
            }

        if security == "tls" and net_type == "ws" and allow_ws_tls:
            if port != 443:
                return None
            if is_ip_literal(host) or "." not in host:
                return None
            return {
                "host": host,
                "port": port,
                "uuid": uuid_part,
                "sni": sni,
                "pbk": "",
                "sid": "",
                "flow": "",
                "net": "ws",
                "security": "tls",
                "transport": "ws / TLS",
                "ws_path": params.get("path", "/") or "/",
                "ws_host": params.get("host") or sni,
                "vlessUrl": url,
            }

        return None
    except Exception:
        return None


def safe_fragment_name(fragment):
    if not fragment:
        return ""
    try:
        decoded = urllib.parse.unquote(fragment, errors="ignore")
    except Exception:
        decoded = fragment
    decoded = decoded.replace("|", "-")
    decoded = re.sub(r"[^A-Za-z0-9._\[\]\- ]+", "-", decoded)
    decoded = re.sub(r"-{2,}", "-", decoded)
    decoded = re.sub(r"\s+", " ", decoded).strip("-._ ")
    return decoded


def normalize_vless_url(url, safe_name=None):
    try:
        if not isinstance(url, str) or not url.startswith("vless://"):
            return None
        rest = url[8:]
        if "#" in rest:
            body, fragment = rest.split("#", 1)
        else:
            body, fragment = rest, ""
        if "?" in body:
            base, query = body.split("?", 1)
        else:
            base, query = body, ""
        if "@" not in base:
            return None

        params = {}
        if query:
            for k, v in urllib.parse.parse_qsl(query, keep_blank_values=True):
                key = k.lower()
                if key not in params:
                    params[key] = v

        security = params.get("security", "").strip().lower()
        net_type = params.get("type", "tcp").strip().lower()
        if net_type == "raw":
            net_type = "tcp"

        if security == "reality":
            pbk = params.get("pbk", "").strip()
            sni = params.get("sni", "").strip()
            if not pbk or not sni:
                return None
            params.pop("spx", None)

        if net_type == "ws":
            params.pop("allowinsecure", None)
            params.pop("insecure", None)
            if security == "tls":
                host_port = base.rsplit("@", 1)[-1]
                if host_port.startswith("[") or ":" not in host_port:
                    return None
                base_host, base_port = host_port.rsplit(":", 1)
                if not base_port.isdigit() or int(base_port) != 443:
                    return None
                base_host = base_host.strip().lower()
                if is_ip_literal(base_host) or "." not in base_host:
                    return None
            params.pop("flow", None)
            sni = params.get("sni", "").strip()
            host = params.get("host", "").strip()
            if not sni and host:
                params["sni"] = host
            elif not host and sni:
                params["host"] = sni
            if not params.get("path", "").strip():
                params["path"] = "/"

        params.pop("headertype", None)

        fp = params.get("fp", "").strip()
        if not fp or fp.lower() == "random":
            params["fp"] = "chrome"

        params.pop("spx", None)
        params = {
            key: value
            for key, value in params.items()
            if str(value).strip() != ""
        }

        name = safe_fragment_name(safe_name)
        if not name:
            name = safe_fragment_name(fragment)
        if not name:
            name = "MillVPN"

        normalized_query = urllib.parse.urlencode(params)
        encoded_name = urllib.parse.quote(name, safe="[]-._")
        return f"vless://{base}?{normalized_query}#{encoded_name}"
    except Exception:
        return None


def is_public_ip(ip_str):
    try:
        ip = ipaddress.ip_address(ip_str)
        return not (ip.is_private or ip.is_reserved or ip.is_loopback or ip.is_multicast)
    except Exception:
        return False


def resolve_ipv4(host):
    if not host:
        return None
    host = host.strip()
    if IPV4_RE.match(host):
        return host if is_public_ip(host) else None
    try:
        ip = socket.gethostbyname(host)
        return ip if is_public_ip(ip) else None
    except Exception:
        return None


def check_tcp(cand):
    try:
        sock = socket.create_connection((cand["host"], cand["port"]), timeout=1.5)
        sock.close()
        return cand
    except Exception:
        return None


def tcp_precheck(candidates):
    opened = []
    pool = list(candidates)
    random.shuffle(pool)
    executor = concurrent.futures.ThreadPoolExecutor(max_workers=TCP_CONCURRENCY)
    try:
        futures = [executor.submit(check_tcp, c) for c in pool[:MAX_TCP_SCAN]]
        for future in concurrent.futures.as_completed(futures):
            result = future.result()
            if result:
                opened.append(result)
                if len(opened) >= MAX_TCP_OPEN:
                    break
    finally:
        executor.shutdown(wait=False, cancel_futures=True)
    return opened


def recv_exact(sock, n):
    buf = b""
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            break
        buf += chunk
    return buf


def open_socks5(port, dest_host, dest_port, timeout):
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.settimeout(timeout)
    try:
        sock.connect(("127.0.0.1", port))
        sock.sendall(b"\x05\x01\x00")
        if recv_exact(sock, 2) != b"\x05\x00":
            raise OSError("socks handshake failed")
        host_bytes = dest_host.encode("idna")
        if len(host_bytes) > 255:
            raise OSError("socks host too long")
        sock.sendall(
            b"\x05\x01\x00\x03" + bytes([len(host_bytes)]) + host_bytes + dest_port.to_bytes(2, "big")
        )
        head = recv_exact(sock, 4)
        if len(head) < 4 or head[1] != 0x00:
            raise OSError("socks connect failed")
        atyp = head[3]
        if atyp == 0x01:
            recv_exact(sock, 6)
        elif atyp == 0x03:
            ln = recv_exact(sock, 1)
            if len(ln) < 1:
                raise OSError("socks reply truncated")
            recv_exact(sock, ln[0] + 2)
        elif atyp == 0x04:
            recv_exact(sock, 18)
        else:
            raise OSError("socks atyp unsupported")
        return sock
    except Exception:
        try:
            sock.close()
        except Exception:
            pass
        raise


def is_test_response_ok(data):
    m = re.match(rb"HTTP/\d(?:\.\d)?\s+(\d{3})", data or b"")
    if not m:
        return False
    return int(m.group(1)) in TEST_OK_STATUSES


def socks5_test(port, timeout=TEST_TIMEOUT):
    deadline = time.monotonic() + timeout
    sock = None
    tls = None
    try:
        remaining = max(0.5, deadline - time.monotonic())
        sock = open_socks5(port, TEST_HOST, TEST_PORT, remaining)
        sock.settimeout(max(0.5, deadline - time.monotonic()))
        ctx = ssl.create_default_context()
        tls = ctx.wrap_socket(sock, server_hostname=TEST_HOST)
        if deadline - time.monotonic() <= 0:
            return None
        tls.settimeout(max(0.5, deadline - time.monotonic()))
        started = time.perf_counter()
        request = (
            f"GET {TEST_PATH} HTTP/1.1\r\n"
            f"Host: {TEST_HOST}\r\n"
            "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)\r\n"
            "Accept: */*\r\n"
            "Connection: close\r\n\r\n"
        ).encode("ascii")
        tls.sendall(request)
        data = b""
        while b"\r\n" not in data and len(data) < 8192:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            tls.settimeout(remaining)
            chunk = tls.recv(2048)
            if not chunk:
                break
            data += chunk
        if is_test_response_ok(data):
            return max(1, int((time.perf_counter() - started) * 1000))
    except Exception:
        pass
    finally:
        if tls is not None:
            try:
                tls.close()
            except Exception:
                pass
        elif sock is not None:
            try:
                sock.close()
            except Exception:
                pass
    return None


def build_stream_settings(cand):
    net_type = cand.get("net", "tcp")
    if cand.get("security") == "reality":
        reality = {
            "publicKey": cand["pbk"],
            "fingerprint": "chrome",
            "serverName": cand["sni"],
            "shortId": cand["sid"],
            "spiderX": "/",
        }
        if net_type == "grpc":
            return {
                "network": "grpc",
                "security": "reality",
                "grpcSettings": {
                    "serviceName": cand.get("serviceName", ""),
                },
                "realitySettings": reality,
            }
        return {
            "network": "tcp",
            "security": "reality",
            "realitySettings": reality,
        }
    return {
        "network": "ws",
        "security": "tls",
        "tlsSettings": {
            "serverName": cand["sni"],
            "allowInsecure": False,
        },
        "wsSettings": {
            "path": cand.get("ws_path", "/") or "/",
            "headers": {"Host": cand.get("ws_host") or cand["sni"]},
        },
    }


def build_xray_config(batch):
    inbounds = []
    outbounds = []
    rules = []
    for i, cand in enumerate(batch):
        inbounds.append({
            "tag": f"in_{i}",
            "port": BASE_PORT + i,
            "listen": "127.0.0.1",
            "protocol": "socks",
            "settings": {"udp": True},
        })
        outbounds.append({
            "tag": f"out_{i}",
            "protocol": "vless",
            "settings": {
                "vnext": [{
                    "address": cand["host"],
                    "port": cand["port"],
                    "users": [{
                        "id": cand["uuid"],
                        "flow": "" if cand.get("net") == "ws" else cand.get("flow", ""),
                        "encryption": "none",
                    }],
                }]
            },
            "streamSettings": build_stream_settings(cand),
        })
        rules.append({
            "type": "field",
            "inboundTag": [f"in_{i}"],
            "outboundTag": f"out_{i}",
        })
    return {
        "log": {"loglevel": "error"},
        "inbounds": inbounds,
        "outbounds": outbounds,
        "routing": {"rules": rules},
    }


def dumps_json(obj):
    return json.dumps(obj, ensure_ascii=True, indent=2)


def test_batch(xray_bin, batch, batch_no, limit=MAX_LIVE_TARGET):
    if not batch or limit <= 0:
        return []
    live = []
    cfg_path = os.path.abspath(".tmp_xray.json")
    log_path = os.path.abspath(".tmp_xray.log")
    proc = None
    log_file = None
    with open(cfg_path, "w", encoding="utf-8") as f:
        f.write(dumps_json(build_xray_config(batch)))
    try:
        log_file = open(log_path, "w", encoding="utf-8", errors="ignore")
        startupinfo = None
        if os.name == "nt":
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW

        print(f"Starting Xray batch {batch_no} with {len(batch)} routes...", flush=True)
        proc = subprocess.Popen(
            [xray_bin, "-config", cfg_path],
            stdout=log_file,
            stderr=subprocess.STDOUT,
            startupinfo=startupinfo,
        )
        time.sleep(1.2)

        if proc.poll() is not None:
            log_file.flush()
            try:
                crash_text = open(log_path, encoding="utf-8", errors="ignore").read()[:1000]
            except Exception:
                crash_text = ""
            print(f"XRAY CRASH LOG: {crash_text}", flush=True)
            return []

        print(
            f"Testing {len(batch)} SOCKS5 ports via https://{TEST_HOST}{TEST_PATH} "
            f"(limit {limit}, timeout {TEST_TIMEOUT:g}s)...",
            flush=True,
        )
        with concurrent.futures.ThreadPoolExecutor(max_workers=40) as executor:
            futures = {executor.submit(socks5_test, BASE_PORT + i): cand for i, cand in enumerate(batch)}
            for future in concurrent.futures.as_completed(futures):
                cand = futures[future]
                try:
                    latency = future.result()
                except Exception:
                    latency = None
                if latency is not None and latency <= MAX_PING:
                    cand["ping"] = latency
                    live.append(cand)
                    if len(live) >= limit:
                        for pending in futures:
                            pending.cancel()
                        break
        print(f"Batch {batch_no} live: {len(live)}/{limit}", flush=True)
    finally:
        if proc is not None:
            try:
                proc.kill()
            except Exception:
                pass
            try:
                proc.wait()
            except Exception:
                pass
        if log_file is not None:
            try:
                log_file.close()
            except Exception:
                pass
        for path in (cfg_path, log_path):
            try:
                if os.path.exists(path):
                    os.remove(path)
            except Exception:
                pass
    return live


GEOIP_TIMEOUT = 5
GEOIP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
GEOIP_CODE_RE = re.compile(r"[a-z]{2}")


def _geoip_get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": GEOIP_UA})
    with urllib.request.urlopen(req, timeout=GEOIP_TIMEOUT) as resp:
        return json.loads(resp.read().decode("utf-8", errors="ignore"))


def _geoip_provider_ipwho(ip):
    item = _geoip_get_json(f"https://ipwho.is/{urllib.parse.quote(ip)}?lang=ru")
    if not isinstance(item, dict) or not item.get("success"):
        return None
    return {
        "countryCode": (item.get("country_code") or "").strip(),
        "country": (item.get("country") or "").strip(),
        "city": (item.get("city") or "").strip(),
    }


def _geoip_provider_freeipapi(ip):
    item = _geoip_get_json(f"https://freeipapi.com/api/json/{urllib.parse.quote(ip)}")
    if not isinstance(item, dict):
        return None
    return {
        "countryCode": (item.get("countryCode") or "").strip(),
        "country": (item.get("countryName") or "").strip(),
        "city": (item.get("cityName") or "").strip(),
    }


def _geoip_provider_ipapi(ip):
    item = _geoip_get_json(
        f"http://ip-api.com/json/{urllib.parse.quote(ip)}"
        "?fields=status,country,countryCode,city&lang=ru"
    )
    if not isinstance(item, dict) or item.get("status") != "success":
        return None
    return {
        "countryCode": (item.get("countryCode") or "").strip(),
        "country": (item.get("country") or "").strip(),
        "city": (item.get("city") or "").strip(),
    }


GEOIP_PROVIDERS = (
    _geoip_provider_ipwho,
    _geoip_provider_freeipapi,
    _geoip_provider_ipapi,
)


def fetch_geoip_single(ip):
    for provider in GEOIP_PROVIDERS:
        try:
            geo = provider(ip)
        except Exception:
            geo = None
        if not geo:
            continue
        code = (geo.get("countryCode") or "").strip().lower()
        country = geo.get("country") or ""
        if GEOIP_CODE_RE.fullmatch(code) and country:
            return ip, {
                "query": ip,
                "status": "success",
                "country": country,
                "countryCode": code,
                "city": geo.get("city") or "",
            }
    return ip, None


def fetch_geoip_batch(ips):
    results = {}
    if not ips:
        return results
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as executor:
        for ip, item in executor.map(fetch_geoip_single, ips):
            if item:
                results[ip] = item
    return results


IPAPI_BATCH_URL = (
    "http://ip-api.com/batch"
    "?fields=status,message,country,countryCode,city,query"
)
IPAPI_BATCH_SIZE = 100
IPAPI_BATCH_TIMEOUT = 15


def _geoip_provider_ipapi_batch(ips):
    payload = json.dumps([{"query": ip} for ip in ips]).encode("utf-8")
    req = urllib.request.Request(
        IPAPI_BATCH_URL,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "User-Agent": GEOIP_UA,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=IPAPI_BATCH_TIMEOUT) as resp:
        data = json.loads(resp.read().decode("utf-8", errors="ignore"))
    return data if isinstance(data, list) else []


def fetch_geoip_bulk(ips):
    unique = list(dict.fromkeys(ip for ip in ips if ip))
    results = {}
    for start in range(0, len(unique), IPAPI_BATCH_SIZE):
        chunk = unique[start:start + IPAPI_BATCH_SIZE]
        try:
            items = _geoip_provider_ipapi_batch(chunk)
        except Exception as e:
            print(f"Notice: ip-api batch request failed: {e}", flush=True)
            items = []
        for item in items:
            if not isinstance(item, dict) or item.get("status") != "success":
                continue
            ip = (item.get("query") or "").strip()
            code = (item.get("countryCode") or "").strip().lower()
            country = (item.get("country") or "").strip()
            if not ip or not GEOIP_CODE_RE.fullmatch(code) or not country:
                continue
            results[ip] = {
                "query": ip,
                "status": "success",
                "country": country,
                "countryCode": code,
                "city": (item.get("city") or "").strip(),
            }
        missing = [ip for ip in chunk if ip not in results]
        if missing:
            results.update(fetch_geoip_batch(missing))
    return results


DEFAULT_SERVER_IDS = {s["id"] for s in DEFAULT_SERVERS}
MAX_AGE_SECONDS = 3 * 3600


def load_previous_servers(path):
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return None
    if not isinstance(data, dict):
        return None
    return data


def has_real_servers(servers):
    if not isinstance(servers, list) or not servers:
        return False
    for server in servers:
        if isinstance(server, dict) and server.get("id") not in DEFAULT_SERVER_IDS:
            return True
    return False


def is_fresh(updated_at, max_age=MAX_AGE_SECONDS):
    if not updated_at:
        return False
    try:
        ts = datetime.strptime(updated_at, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    except Exception:
        return False
    age = (datetime.now(timezone.utc) - ts).total_seconds()
    return 0 <= age < max_age


def main():
    print("Starting Mill VPN server check (single Xray process, batched)...", flush=True)

    priority_urls, fallback_urls = fetch_sources()
    print(f"Fetched {len(priority_urls) + len(fallback_urls)} raw VLESS links.", flush=True)

    xray_bin = find_xray_binary()
    if not xray_bin:
        print("Error: Xray binary not found!", flush=True)
        return
    print(f"Found Xray binary at: {xray_bin}", flush=True)

    candidates = []
    seen = set()

    def collect_candidates(urls, allow_ws_tls):
        local = []
        for url in urls:
            parsed = parse_vless(url, allow_ws_tls=allow_ws_tls)
            if not parsed:
                continue
            key = (parsed["host"], parsed["port"], parsed["net"], parsed["security"])
            if key in seen:
                continue
            if IPV4_RE.match(parsed["host"]) and not is_public_ip(parsed["host"]):
                continue
            seen.add(key)
            local.append(parsed)
        return local

    priority_candidates = collect_candidates(priority_urls, True)
    priority_candidates.sort(key=lambda c: 0 if c["security"] == "reality" else 1)
    candidates.extend(priority_candidates)
    priority_count = len(candidates)
    candidates.extend(collect_candidates(fallback_urls, True))
    print(f"Candidates: {priority_count} from RU priority, {len(candidates) - priority_count} from fallback (total {len(candidates)}).", flush=True)

    tcp_open = tcp_precheck(candidates)
    print(f"TCP-open candidates: {len(tcp_open)}", flush=True)

    xray_candidates = []
    if tcp_open:
        with concurrent.futures.ThreadPoolExecutor(max_workers=32) as executor:
            resolved_ips = list(executor.map(lambda c: resolve_ipv4(c["host"]), tcp_open))

        ip_queries = []
        for cand, ip in zip(tcp_open, resolved_ips):
            cand["_ip"] = ip
            if ip and ip not in ip_queries:
                ip_queries.append(ip)

        print(
            f"Bulk GeoIP lookup for {len(ip_queries)} unique IPs "
            f"({IPAPI_BATCH_SIZE} per request)...",
            flush=True,
        )
        geoip = fetch_geoip_bulk(ip_queries)

        for cand in tcp_open:
            is_ws_tls = cand.get("net") == "ws" and cand.get("security") == "tls"
            ip = cand.get("_ip")
            geo = geoip.get(ip) if ip else None
            code = (geo.get("countryCode") or "").strip().lower() if geo else ""
            if is_ws_tls:
                if geo and code:
                    cand["_geo"] = geo
                    cand["_code"] = code
                else:
                    cand["_geo"] = {"country": "CDN", "city": ""}
                    cand["_code"] = "eu"
                xray_candidates.append(cand)
                continue
            if not geo:
                continue
            if code not in ALLOWED_COUNTRY_CODES:
                continue
            cand["_geo"] = geo
            cand["_code"] = code
            xray_candidates.append(cand)

        print(
            f"GeoIP filter (Europe/CIS): {len(xray_candidates)} of {len(tcp_open)} "
            f"TCP-open candidates kept for Xray check.",
            flush=True,
        )

    live = []

    def live_counts(items):
        reality_count = sum(1 for s in items if s.get("security") == "reality")
        ws_tls_count = sum(
            1 for s in items
            if s.get("security") == "tls" and s.get("net") == "ws"
        )
        return reality_count, ws_tls_count

    def prune_live(items):
        items.sort(key=lambda s: s.get("ping", 999))
        kept = []
        reality_count = 0
        ws_tls_count = 0
        for s in items:
            if s.get("security") == "reality":
                if reality_count < MAX_REALITY:
                    kept.append(s)
                    reality_count += 1
            elif s.get("security") == "tls" and s.get("net") == "ws":
                if ws_tls_count < MAX_WS_TLS:
                    kept.append(s)
                    ws_tls_count += 1
        return kept

    for batch_no, start in enumerate(range(0, len(xray_candidates), BATCH_SIZE), 1):
        reality_count, ws_tls_count = live_counts(live)
        if reality_count >= MAX_REALITY and ws_tls_count >= MAX_WS_TLS:
            break
        batch = xray_candidates[start:start + BATCH_SIZE]
        limit = max(
            0,
            (MAX_REALITY - reality_count) + (MAX_WS_TLS - ws_tls_count),
        )
        if limit <= 0:
            break
        live.extend(test_batch(xray_bin, batch, batch_no, limit=limit))
        live = prune_live(live)
        reality_count, ws_tls_count = live_counts(live)
        print(
            f"Live European servers after batch {batch_no}: "
            f"{reality_count}/{MAX_REALITY} Reality, "
            f"{ws_tls_count}/{MAX_WS_TLS} WS+TLS",
            flush=True,
        )
        if reality_count >= MAX_REALITY and ws_tls_count >= MAX_WS_TLS:
            print(
                f"Early stop: reached {reality_count} Reality and "
                f"{ws_tls_count} WS+TLS live servers.",
                flush=True,
            )
            break

    live = prune_live(live)
    live.sort(key=lambda s: s.get("ping", 999))
    print(f"Live European servers verified: {len(live)}", flush=True)

    servers = []
    if live:
        used_ids = set()
        name_counts = {}
        country_counts = {}
        fragment_counts = {}
        type_counts = {}
        for s in live:
            is_reality = s.get("security") == "reality"
            is_ws_tls = s.get("security") == "tls" and s.get("net") == "ws"
            if not is_reality and not is_ws_tls:
                continue
            type_label = "Reality" if is_reality else "WS-TLS"
            type_key = "reality" if is_reality else "ws_tls"
            type_limit = MAX_REALITY if is_reality else MAX_WS_TLS
            if type_counts.get(type_key, 0) >= type_limit:
                continue

            geo = s.get("_geo")
            code = s.get("_code")
            if not geo or not code:
                continue
            if not re.fullmatch(r"[a-z]{2}", code):
                continue

            country_ru = COUNTRY_TRANSLATIONS.get(code) or (geo.get("country") or "").strip()
            if not country_ru:
                continue
            city_raw = (geo.get("city") or "").strip()
            city_ru = CITY_TRANSLATIONS.get(city_raw.lower(), city_raw)

            if city_ru and city_ru.lower() != country_ru.lower():
                base_name = f"{country_ru}, {city_ru}"
            else:
                base_name = country_ru

            country_counts[code] = country_counts.get(code, 0) + 1
            if country_counts[code] > 12:
                continue

            name_counts[base_name] = name_counts.get(base_name, 0) + 1
            idx = name_counts[base_name]
            name = base_name if idx == 1 else f"{base_name} #{idx}"

            cc_label = "UK" if code == "gb" else code.upper()
            fragment_key = (code, type_label)
            next_fragment_idx = fragment_counts.get(fragment_key, 0) + 1
            safe_name = f"MillVPN-{cc_label}-{next_fragment_idx:02d} [{type_label}]"
            vless_url = normalize_vless_url(s.get("vlessUrl", ""), safe_name)
            if not vless_url:
                continue
            fragment_counts[fragment_key] = next_fragment_idx
            type_counts[type_key] = type_counts.get(type_key, 0) + 1

            sid_seed = f"{code}-{s['host']}-{s['port']}-{s.get('net', 'tcp')}"
            server_id = f"{code}-{abs(hash(sid_seed)) % 10000}"
            while server_id in used_ids:
                server_id += "-x"
            used_ids.add(server_id)

            servers.append({
                "id": server_id,
                "name": name,
                "country": country_ru,
                "countryCode": code,
                "host": s["host"],
                "port": s["port"],
                "uuid": s["uuid"],
                "transport": s.get("transport") or ("tcp / Reality" if is_reality else "ws / TLS"),
                "security": s.get("security", "reality"),
                "ping": s["ping"],
                "status": "Online",
                "vlessUrl": vless_url,
            })
            if len(servers) >= MAX_SERVERS:
                break

    os.makedirs("data", exist_ok=True)
    out_path = os.path.join("data", "servers.json")

    if len(servers) < MIN_VERIFIED_SERVERS:
        previous = load_previous_servers(out_path)
        previous_servers = previous.get("servers") if previous else None
        if has_real_servers(previous_servers):
            print(
                f"Only {len(servers)} verified servers found (need {MIN_VERIFIED_SERVERS}). "
                "Keeping previous live servers from data/servers.json.",
                flush=True,
            )
            return
        if not servers:
            servers = DEFAULT_SERVERS
            print("No verified servers. Falling back to default servers.", flush=True)
        else:
            print(
                f"Only {len(servers)} verified servers found, but previous live servers are missing. "
                "Saving found servers anyway.",
                flush=True,
            )

    output = {
        "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "servers": servers,
    }

    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(output, f, ensure_ascii=False, indent=2)

    print(f"Saved {len(output['servers'])} servers to {out_path}", flush=True)


if __name__ == "__main__":
    main()

