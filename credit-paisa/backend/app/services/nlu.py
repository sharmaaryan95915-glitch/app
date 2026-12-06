"""Rule-based understanding of spoken answers (Hindi, Hinglish, English and common
words in other Indian languages).

Used by the scripted Saathi when Claude is not configured, and by form-mode
"tap mic on a field" input. Speech-to-text output is noisy: numbers may arrive
as digits ("50000"), digits in Indic scripts ("५०"), or words ("डेढ़ लाख").
"""

from __future__ import annotations

import re
import unicodedata
from datetime import date

# ---------------------------------------------------------------- normalisation
_INDIC_DIGITS = {}
for zero in (0x0966, 0x09E6, 0x0A66, 0x0AE6, 0x0B66, 0x0BE6, 0x0C66, 0x0CE6, 0x0D66):
    for i in range(10):
        _INDIC_DIGITS[zero + i] = str(i)
_TRANSLATE = str.maketrans(_INDIC_DIGITS)


def nfc(text: str) -> str:
    # Speech engines differ in how they encode nukta letters (ज़ vs ज + ़); NFC makes them one form.
    return unicodedata.normalize("NFC", text or "")


def normalize(text: str) -> str:
    t = nfc(text).translate(_TRANSLATE).lower()
    t = t.replace("₹", " ").replace("rs.", " ").replace("inr", " ")
    t = re.sub(r"(?<=\d),(?=\d)", "", t)  # 1,50,000 -> 150000
    t = re.sub(r"(\d)\s*k\b", r"\1 thousand", t)  # 50k -> 50 thousand
    t = re.sub(r"[।॥|!?;:\"“”'‘’(){}\[\]]", " ", t)
    t = re.sub(r"(?<!\d)\.|\.(?!\d)", " ", t)
    t = t.replace(",", " ").replace("-", " ")
    return re.sub(r"\s+", " ", t).strip()


def tokens(text: str) -> list[str]:
    return normalize(text).split()


def has_any(text: str, words: set[str] | list[str]) -> bool:
    norm = f" {normalize(text)} "
    for w in words:
        if " " in w:
            if f" {w} " in norm:
                return True
        elif f" {w} " in norm:
            return True
    return False


def contains_sub(text: str, subs: list[str]) -> bool:
    norm = normalize(text)
    return any(s in norm for s in subs)


# ---------------------------------------------------------------- numbers
UNITS: dict[str, float] = {
    # english
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15,
    "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19, "twenty": 20, "thirty": 30,
    "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90,
    # hinglish
    "ek": 1, "do": 2, "teen": 3, "char": 4, "chaar": 4, "paanch": 5, "panch": 5, "chhe": 6, "che": 6,
    "chhah": 6, "saat": 7, "aath": 8, "nau": 9, "das": 10, "gyarah": 11, "barah": 12, "baarah": 12,
    "pandrah": 15, "solah": 16, "atharah": 18, "bees": 20, "pachees": 25, "pachchis": 25, "tees": 30,
    "chalis": 40, "chaalis": 40, "pachas": 50, "pachaas": 50, "saath": 60, "sattar": 70, "assi": 80,
    "nabbe": 90,
    # hindi
    "शून्य": 0, "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "छह": 6, "छः": 6, "छे": 6,
    "सात": 7, "आठ": 8, "नौ": 9, "दस": 10, "ग्यारह": 11, "बारह": 12, "तेरह": 13, "चौदह": 14,
    "पंद्रह": 15, "पन्द्रह": 15, "सोलह": 16, "सत्रह": 17, "अठारह": 18, "उन्नीस": 19, "बीस": 20,
    "इक्कीस": 21, "बाईस": 22, "तेईस": 23, "चौबीस": 24, "पच्चीस": 25, "छब्बीस": 26, "सत्ताईस": 27,
    "अट्ठाईस": 28, "उनतीस": 29, "तीस": 30, "पैंतीस": 35, "चालीस": 40, "पैंतालीस": 45, "पचास": 50,
    "पचपन": 55, "साठ": 60, "पैंसठ": 65, "सत्तर": 70, "पचहत्तर": 75, "अस्सी": 80, "नब्बे": 90,
    # marathi / gujarati / punjabi / bengali basics
    "दोन": 2, "पाच": 5, "सहा": 6, "बे": 2, "ત્રણ": 3, "બે": 2, "એક": 1, "પાંચ": 5, "દસ": 10,
    "ਇੱਕ": 1, "ਦੋ": 2, "ਤਿੰਨ": 3, "ਪੰਜ": 5, "ਦਸ": 10, "এক": 1, "দুই": 2, "তিন": 3, "পাঁচ": 5, "দশ": 10,
}
FRACTIONS: dict[str, float] = {"dedh": 1.5, "dhai": 2.5, "डेढ़": 1.5, "डेढ": 1.5, "ढाई": 2.5, "आधा": 0.5, "half": 0.5}
PREFIX_ADD: dict[str, float] = {"sawa": 0.25, "सवा": 0.25, "saadhe": 0.5, "sadhe": 0.5, "साढ़े": 0.5, "साढे": 0.5}
PREFIX_SUB: dict[str, float] = {"paune": 0.25, "पौने": 0.25}
MULTIPLIERS: dict[str, int] = {
    "hundred": 100, "sau": 100, "सौ": 100, "शंभर": 100,
    "thousand": 1000, "hazar": 1000, "hazaar": 1000, "hajar": 1000, "hajaar": 1000, "hazzar": 1000,
    "हजार": 1000, "हज़ार": 1000, "হাজার": 1000, "હજાર": 1000, "ਹਜ਼ਾਰ": 1000, "ਹਜਾਰ": 1000,
    "ஆயிரம்": 1000, "వేలు": 1000, "వెయ్యి": 1000, "ಸಾವಿರ": 1000, "ആയിരം": 1000, "ହଜାର": 1000,
    "lakh": 100000, "lakhs": 100000, "lac": 100000, "lacs": 100000, "laakh": 100000, "लाख": 100000,
    "লাখ": 100000, "লক্ষ": 100000, "લાખ": 100000, "ਲੱਖ": 100000, "லட்சம்": 100000, "லட்சம": 100000,
    "లక్ష": 100000, "లక్షలు": 100000, "ಲಕ್ಷ": 100000, "ലക്ഷം": 100000, "ଲକ୍ଷ": 100000,
    "million": 1000000,
    "crore": 10000000, "cr": 10000000, "karod": 10000000, "करोड़": 10000000, "करोड": 10000000,
    "कोटी": 10000000, "কোটি": 10000000, "કરોડ": 10000000, "ਕਰੋੜ": 10000000, "கோடி": 10000000,
    "కోటి": 10000000, "ಕೋಟಿ": 10000000, "കോടി": 10000000, "କୋଟି": 10000000,
}
UNITS = {nfc(k): v for k, v in UNITS.items()}
FRACTIONS = {nfc(k): v for k, v in FRACTIONS.items()}
PREFIX_ADD = {nfc(k): v for k, v in PREFIX_ADD.items()}
PREFIX_SUB = {nfc(k): v for k, v in PREFIX_SUB.items()}
MULTIPLIERS = {nfc(k): v for k, v in MULTIPLIERS.items()}
_NUM_RE = re.compile(r"^\d+(?:\.\d+)?$")


def extract_numbers(text: str) -> list[float]:
    """All numbers in the text, combining words like '2 lakh 50 hazaar' -> 250000."""
    out: list[float] = []
    total = 0.0
    current: float | None = None
    pending_add = 0.0
    pending_sub = 0.0
    active = False

    def flush() -> None:
        nonlocal total, current, active
        if active:
            out.append(total + (current or 0))
        total, current, active = 0.0, None, False

    for tok in tokens(text):
        tok = tok.strip(".")
        if tok in PREFIX_ADD:
            pending_add = PREFIX_ADD[tok]
            continue
        if tok in PREFIX_SUB:
            pending_sub = PREFIX_SUB[tok]
            continue
        value: float | None = None
        if _NUM_RE.match(tok):
            value = float(tok)
        elif tok in UNITS:
            value = float(UNITS[tok])
        elif tok in FRACTIONS:
            value = FRACTIONS[tok]
        if value is not None:
            value = value + pending_add - pending_sub
            pending_add = pending_sub = 0.0
            if current is not None and current < 100 and value < 10 and current % 10 == 0 and current >= 20:
                current += value  # "twenty five"
            elif current is not None and current >= 1 and value >= 1:
                flush()  # two separate numbers e.g. "30 saal 25000"
                current = value
            else:
                current = (current or 0) + value
            active = True
            continue
        if tok in MULTIPLIERS:
            mult = MULTIPLIERS[tok]
            if current is None and (pending_add or pending_sub):  # "sawa lakh" = 1.25 lakh
                current = 1 + pending_add - pending_sub
                pending_add = pending_sub = 0.0
            if mult == 100:
                current = (current if current is not None else 1) * 100
            else:
                total += (current if current is not None else 1) * mult
                current = None
            active = True
            continue
        if tok in {"and", "aur", "और", "point"}:
            continue
        flush()
    flush()
    return [n for n in out if n == n]  # drop NaN


def extract_amount(text: str) -> int | None:
    nums = extract_numbers(text)
    if not nums:
        return None
    best = max(nums)
    return int(round(best)) if best >= 1 else None


def extract_months(text: str) -> int | None:
    norm = normalize(text)
    nums = extract_numbers(text)
    if not nums:
        return None
    n = nums[0]
    if re.search(r"(saal|sal|year|years|yr|varsh|बरस|साल|वर्ष|বছর|வருட|సంవత్సర|ವರ್ಷ|വർഷ|ਸਾਲ|ବର୍ଷ|વર્ષ)", norm):
        return int(round(n * 12))
    if n <= 5:  # "2" when asked for tenure most likely means years
        return int(round(n * 12))
    return int(round(n))


def extract_years(text: str) -> float | None:
    norm = normalize(text)
    nums = extract_numbers(text)
    if not nums:
        if re.search(r"(naya|nayi|new|abhi shuru|नया|नई|अभी शुरू)", norm):
            return 0.0
        return None
    n = nums[0]
    if re.search(r"(mahine|month|महीन|মাস|மாத|నెల|ತಿಂಗಳ|മാസ|ਮਹੀਨ|ମାସ|મહિન)", norm):
        return round(n / 12, 1)
    return float(n)


def extract_age(text: str) -> int | None:
    norm = normalize(text)
    m = re.search(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b", text or "")
    if m:
        try:
            dob = date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
            today = date.today()
            return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        except ValueError:
            pass
    for n in extract_numbers(norm):
        if 1940 <= n <= date.today().year - 15:  # year of birth
            return date.today().year - int(n)
        if 15 <= n <= 100:
            return int(n)
    return None


def extract_pincode(text: str) -> str | None:
    t = normalize(text)
    m = re.search(r"\b([1-9]\d{5})\b", t)
    if m:
        return m.group(1)
    digits = re.findall(r"\b\d\b", t)  # "4 5 2 0 0 1"
    if len(digits) == 6 and digits[0] != "0":
        return "".join(digits)
    words = [UNITS.get(w) for w in t.split() if w in UNITS and UNITS[w] < 10]
    if len(words) == 6 and words[0]:
        return "".join(str(int(w)) for w in words)
    return None


_NAME_PATTERNS = [
    r"(?:mera|meraa) naam (.+?)(?: hai| he| h)?$",
    r"(?:my name is|name is|i am|i'm|this is) (.+)$",
    r"naam (.+?)(?: hai| he)?$",
    r"मेरा नाम (.+?)(?: है)?$",
    r"नाम (.+?)(?: है)?$",
    r"मैं (.+?) (?:हूँ|हूं)$",
    r"main (.+?) (?:hoon|hun|hu)$",
    r"माझे नाव (.+?)(?: आहे)?$",
    r"আমার নাম (.+?)(?: আছে)?$",
    r"મારું નામ (.+?)(?: છે)?$",
    r"ਮੇਰਾ ਨਾਮ (.+?)(?: ਹੈ)?$",
    r"என் பெயர் (.+)$",
    r"నా పేరు (.+)$",
    r"ನನ್ನ ಹೆಸರು (.+)$",
    r"എന്റെ പേര് (.+)$",
    r"ମୋ ନାମ (.+)$",
]
_NAME_STOP = {"ji", "जी", "sir", "madam", "hai", "है", "hoon", "हूँ"}


def extract_name(text: str, *, asked: bool = False) -> str | None:
    raw = re.sub(r"[।.!?,]", " ", (text or "")).strip()
    raw = re.sub(r"\s+", " ", raw)
    low = raw.lower()
    for pat in _NAME_PATTERNS:
        m = re.search(pat, low)
        if m:
            start = m.start(1)
            candidate = raw[start:start + len(m.group(1))]
            words = [w for w in candidate.split() if w.lower() not in _NAME_STOP]
            if 1 <= len(words) <= 5 and not re.search(r"\d", candidate):
                return " ".join(words)
    if asked:
        words = [w for w in raw.split() if w.lower() not in _NAME_STOP]
        if 1 <= len(words) <= 4 and not re.search(r"\d", raw):
            return " ".join(words)
    return None


def extract_email(text: str) -> str | None:
    t = (text or "").lower()
    t = re.sub(r"\s+at the rate\s+|\s+at\s+|\s+एट\s+", "@", t)
    t = re.sub(r"\s+dot\s+|\s+डॉट\s+", ".", t)
    m = re.search(r"[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}", t.replace(" ", ""))
    return m.group(0) if m else None


def extract_pan(text: str) -> str | None:
    t = re.sub(r"\s", "", (text or "")).upper()
    m = re.search(r"[A-Z]{5}[0-9]{4}[A-Z]", t)
    return m.group(0) if m else None


# ---------------------------------------------------------------- yes / no
YES = {
    "haan", "han", "haa", "ha", "hanji", "haanji", "ji", "jee", "yes", "yeah", "yep", "ok", "okay", "theek",
    "thik", "sahi", "bilkul", "sure", "correct", "right", "हाँ", "हां", "हा", "जी", "ठीक", "सही", "बिल्कुल",
    "होय", "हो", "হ্যাঁ", "হাঁ", "ஆம்", "ஆமாம்", "అవును", "ಹೌದು", "അതെ", "ശരി", "ਹਾਂ", "ହଁ", "હા",
    "agree", "allow", "anumati",
}
NO = {
    "nahi", "nahin", "nai", "na", "no", "nope", "mat", "never", "नहीं", "नही", "ना", "मत", "नाही", "না",
    "இல்லை", "కాదు", "లేదు", "ಇಲ್ಲ", "ഇല്ല", "ਨਹੀਂ", "ନା", "ନାହିଁ", "ના", "नको",
}


YES = {nfc(w) for w in YES}
NO = {nfc(w) for w in NO}


def extract_yes_no(text: str) -> bool | None:
    toks = set(tokens(text))
    yes = bool(toks & YES)
    no = bool(toks & NO)
    if yes and not no:
        return True
    if no and not yes:
        return False
    return None


# ---------------------------------------------------------------- enums
ENUM_KEYWORDS: dict[str, dict[str, list[str]]] = {
    "loan_purpose": {
        "business": ["business", "bijnes", "biznes", "dukaan", "dukan", "shop", "stock", "maal", "vyapar", "vyapaar",
                     "dhandha", "dhanda", "बिज़नेस", "बिजनेस", "दुकान", "व्यापार", "धंधा", "धंदा", "व्यवसाय",
                     "ব্যবসা", "দোকান", "வணிக", "கடை", "వ్యాపార", "షాప్", "ವ್ಯಾಪಾರ", "ಅಂಗಡಿ", "ബിസിനസ്", "കട",
                     "ਕਾਰੋਬਾਰ", "ਦੁਕਾਨ", "ବ୍ୟବସାୟ", "ଦୋକାନ", "ધંધો", "દુકાન", "વ્યવસાય", "working capital"],
        "agriculture": ["kheti", "kisan", "farm", "farming", "crop", "fasal", "beej", "khad", "tractor", "dairy",
                        "खेती", "किसान", "फसल", "बीज", "खाद", "ट्रैक्टर", "शेती", "চাষ", "কৃষি", "விவசாய",
                        "వ్యవసాయ", "ಕೃಷಿ", "കൃഷി", "ਖੇਤੀ", "ଚାଷ", "କୃଷି", "ખેતી", "agri"],
        "medical": ["medical", "ilaj", "ilaaj", "hospital", "treatment", "operation", "dawai", "इलाज", "अस्पताल",
                    "दवाई", "ऑपरेशन", "उपचार", "চিকিৎসা", "மருத்துவ", "వైద్య", "ಚಿಕಿತ್ಸೆ", "ചികിത്സ", "ਇਲਾਜ",
                    "ଚିକିତ୍ସା", "સારવાર"],
        "education": ["education", "padhai", "padhaai", "fees", "school", "college", "course", "पढ़ाई", "पढाई",
                      "शिक्षा", "फीस", "शिक्षण", "পড়াশোনা", "படிப்பு", "చదువు", "ವಿದ್ಯಾಭ್ಯಾಸ", "പഠന", "ਪੜ੍ਹਾਈ",
                      "ପାଠପଢ଼ା", "અભ્યાસ"],
        "home_improvement": ["ghar", "makaan", "makan", "repair", "renovation", "house", "home", "घर", "मकान",
                             "मरम्मत", "বাড়ি", "வீடு", "ఇల్లు", "ಮನೆ", "വീട്", "ਘਰ", "ଘର", "ઘર"],
        "vehicle": ["bike", "gaadi", "gadi", "scooty", "scooter", "vehicle", "auto", "rickshaw", "motorcycle",
                    "गाड़ी", "गाडी", "बाइक", "स्कूटी", "वाहन", "গাড়ি", "வாகன", "వాహన", "ವಾಹನ", "വാഹന",
                    "ਗੱਡੀ", "ଗାଡ଼ି", "ગાડી"],
        "wedding": ["shaadi", "shadi", "wedding", "marriage", "vivah", "शादी", "विवाह", "लग्न", "বিয়ে",
                    "திருமண", "పెళ్లి", "ಮದುವೆ", "വിവാഹ", "ਵਿਆਹ", "ବିବାହ", "લગ્ન"],
        "personal": ["personal", "zarurat", "zaroorat", "emergency", "niji", "ज़रूरत", "जरूरत", "निजी",
                     "पर्सनल", "ব্যক্তিগত", "தனிப்பட்ட", "వ్యక్తిగత", "ವೈಯಕ್ತಿಕ", "വ്യക്തിപര", "ਨਿੱਜੀ",
                     "ବ୍ୟକ୍ତିଗତ", "અંગત"],
    },
    "employment_type": {
        "salaried": ["naukri", "naukari", "job", "salary", "salaried", "service", "company", "employee", "tankhwah",
                     "नौकरी", "सैलरी", "वेतन", "तनख्वाह", "नोकरी", "চাকরি", "வேலை", "ఉద్యోగ", "ಉದ್ಯೋಗ",
                     "ജോലി", "ശമ്പള", "ਨੌਕਰੀ", "ଚାକିରି", "નોકરી"],
        "business_owner": ["dukaan", "dukan", "shop", "business", "vyapar", "dhandha", "dhanda", "kirana",
                           "दुकान", "बिज़नेस", "बिजनेस", "व्यापार", "धंधा", "धंदा", "किराना", "व्यवसाय",
                           "দোকান", "ব্যবসা", "கடை", "வணிக", "షాప్", "వ్యాపార", "ಅಂಗಡಿ", "ವ್ಯಾಪಾರ", "കട",
                           "ബിസിനസ്", "ਦੁਕਾਨ", "ਕਾਰੋਬਾਰ", "ଦୋକାନ", "ବ୍ୟବସାୟ", "દુકાન", "ધંધો", "self employed"],
        "msme": ["msme", "factory", "manufacturing", "udyam", "industry", "फैक्ट्री", "कारखाना", "उद्योग"],
        "farmer": ["kisan", "kheti", "farmer", "farming", "किसान", "खेती", "शेतकरी", "शेती", "কৃষক", "চাষ",
                   "விவசாய", "రైతు", "ರೈತ", "കർഷക", "ਕਿਸਾਨ", "କୃଷକ", "ખેડૂત", "ખેતી"],
        "gig_worker": ["delivery", "driver", "zomato", "swiggy", "uber", "ola", "rapido", "gig", "cab", "blinkit",
                       "zepto", "डिलीवरी", "ड्राइवर", "ड्राईवर", "ডেলিভারি", "ড্রাইভার", "டெலிவரி", "ஓட்டுநர்",
                       "డెలివరీ", "డ్రైవర్", "ಡೆಲಿವರಿ", "ಡ್ರೈವರ್", "ഡെലിവറി", "ഡ്രൈവർ", "ਡਿਲੀਵਰੀ", "ਡਰਾਈਵਰ",
                       "ଡେଲିଭରି", "ଡ୍ରାଇଭର", "ડિલિવરી", "ડ્રાઇવર"],
        "professional": ["doctor", "lawyer", "ca", "chartered", "consultant", "tutor", "teacher", "freelance",
                         "freelancer", "professional", "डॉक्टर", "वकील", "ट्यूशन"],
        "other": ["student", "homemaker", "housewife", "retired", "unemployed", "berozgar", "छात्र", "गृहिणी",
                  "रिटायर", "बेरोजगार"],
    },
    "business_type": {
        "kirana_retail": ["kirana", "retail", "general store", "grocery", "किराना", "जनरल स्टोर", "মুদি",
                          "மளிகை", "కిరాణా", "ಕಿರಾಣಿ", "പലചരക്ക്", "ਕਰਿਆਨਾ", "କିରାଣା", "કરિયાણા", "dukaan", "दुकान"],
        "trading_wholesale": ["trading", "wholesale", "trader", "थोक", "ट्रेडिंग", "व्यापारी"],
        "manufacturing": ["manufacturing", "factory", "production", "मैन्युफैक्चरिंग", "फैक्ट्री", "कारखाना", "उत्पादन"],
        "services": ["service", "services", "salon", "repair", "tailor", "parlour", "सर्विस", "सेवा", "दर्जी"],
        "food_restaurant": ["restaurant", "dhaba", "hotel", "food", "tiffin", "sweet", "bakery", "ढाबा", "होटल",
                            "खाना", "मिठाई", "रेस्टोरेंट"],
        "transport": ["transport", "truck", "tempo", "taxi", "logistics", "ट्रक", "टेम्पो", "ट्रांसपोर्ट"],
        "agri_business": ["dairy", "poultry", "fishery", "goat", "डेयरी", "मुर्गी", "पोल्ट्री", "मछली"],
    },
    "gender": {
        "female": ["female", "woman", "lady", "mahila", "aurat", "stree", "महिला", "औरत", "स्त्री"],
        "male": ["male", "man", "purush", "aadmi", "पुरुष", "आदमी"],
    },
    "income_mode": {
        "bank": ["bank", "account", "बैंक", "खाते"],
        "upi": ["upi", "phonepe", "gpay", "paytm", "यूपीआई"],
        "cash": ["cash", "nakad", "nagad", "नकद", "कैश"],
    },
}

DONT_KNOW = ["pata nahi", "pata nahin", "nahi pata", "dont know", "don't know", "not sure", "no idea", "पता नहीं",
             "नहीं पता", "माहीत नाही", "জানি না", "தெரியாது", "తెలియదు", "ಗೊತ್ತಿಲ್ಲ", "അറിയില്ല",
             "ਪਤਾ ਨਹੀਂ", "ଜାଣିନି", "ખબર નથી", "never taken", "kabhi loan nahi", "पहली बार", "first time"]


def extract_enum(field: str, text: str) -> str | None:
    options = ENUM_KEYWORDS.get(field, {})
    norm = f" {normalize(text)} "
    best, best_pos = None, None
    for value, words in options.items():
        for w in words:
            w_norm = normalize(w)
            if not w_norm:
                continue
            # Latin keywords match whole words; Indic keywords match as substrings (inflections)
            pos = norm.find(f" {w_norm} ") if w_norm.isascii() else norm.find(w_norm)
            if pos >= 0 and (best_pos is None or pos < best_pos):
                best, best_pos = value, pos
    return best


def extract_credit_band(text: str) -> str | None:
    if contains_sub(text, [normalize(d) for d in DONT_KNOW]):
        return "unknown"
    for n in extract_numbers(text):
        if 300 <= n <= 900:
            if n >= 750:
                return "750_plus"
            if n >= 700:
                return "700_749"
            if n >= 650:
                return "650_699"
            return "below_650"
    norm = normalize(text)
    if re.search(r"(excellent|bahut accha|बहुत अच्छा|very good)", norm):
        return "750_plus"
    if re.search(r"(good|accha|achha|अच्छा)", norm):
        return "700_749"
    if re.search(r"(bad|kharab|खराब|low|kam)", norm):
        return "below_650"
    return None


# ---------------------------------------------------------------- intents
INTENT_WORDS: dict[str, list[str]] = {
    "human": ["human", "agent", "real person", "customer care", "insaan", "insan", "call me", "baat karni",
              "baat karna", "इंसान", "कस्टमर केयर", "बात करनी", "बात करना", "executive", "support team"],
    "complaint": ["complaint", "shikayat", "shikayaat", "fraud", "cheat", "harass", "threat", "recovery agent",
                  "dhoka", "dhokha", "शिकायत", "धोखा", "परेशान", "धमकी", "तक्रार", "অভিযোগ", "புகார்",
                  "ఫిర్యాదు", "ದೂರು", "പരാതി", "ਸ਼ਿਕਾਇਤ", "ଅଭିଯୋଗ", "ફરિયાદ"],
    "sensitive": ["otp", "password", "cvv", "upi pin", "atm pin", "पिन", "पासवर्ड", "ओटीपी"],
    "fees": ["fee", "fees", "charge", "charges", "paise lagenge", "kitne paise", "free hai", "फीस", "चार्ज",
             "पैसे लगेंगे", "मुफ्त", "processing"],
    "thanks": ["thanks", "thank you", "dhanyavad", "dhanyavaad", "shukriya", "धन्यवाद", "शुक्रिया", "आभार",
               "ধন্যবাদ", "நன்றி", "ధన్యవాదాలు", "ಧನ್ಯವಾದ", "നന്ദി", "ਧੰਨਵਾਦ", "ଧନ୍ୟବାଦ", "આભાર"],
    "greeting": ["hello", "hi", "hey", "namaste", "namaskar", "नमस्ते", "नमस्कार", "प्रणाम", "নমস্কার",
                 "வணக்கம்", "నమస్తే", "ನಮಸ್ಕಾರ", "നമസ്കാരം", "ਸਤ ਸ੍ਰੀ ਅਕਾਲ", "ନମସ୍କାର", "નમસ્તે"],
    "status": ["status", "offer kab", "mera loan", "kab milega", "offers", "ऑफर", "मेरा लोन", "कब मिलेगा"],
}


def detect_intents(text: str) -> set[str]:
    norm = f" {normalize(text)} "
    found = set()
    for intent, words in INTENT_WORDS.items():
        for w in words:
            wn = normalize(w)
            if not wn:
                continue
            if (wn.isascii() and f" {wn} " in norm) or (not wn.isascii() and wn in norm):
                found.add(intent)
                break
    return found


# ---------------------------------------------------------------- field parser
NUMERIC_CONTEXT = {
    "loan_amount": r"(loan|karz|karza|udhaar|udhar|rin|chahiye|लोन|कर्ज|क़र्ज़|उधार|ऋण|चाहिए|कर्ज)",
    "monthly_income": r"(kamai|kamaai|income|salary|tankhwah|aay|kamata|कमाई|आय|वेतन|सैलरी|तनख्वाह|कमाता|कमाती|उत्पन्न)",
    "existing_emi": r"(emi|kist|qist|किस्त|ईएमआई)",
}


def parse_field(field: str, text: str) -> object | None:
    """Parse a single answer for a known field. Returns None when not understood."""
    if field in ("loan_purpose", "employment_type", "business_type", "gender", "income_mode"):
        return extract_enum(field, text)
    if field == "loan_amount":
        return extract_amount(text)
    if field == "monthly_income":
        amt = extract_amount(text)
        if amt is None:
            return None
        norm = normalize(text)
        if re.search(r"(saal|year|annual|yearly|सालाना|साल का|साल में|वार्षिक)", norm):
            return int(round(amt / 12))
        return amt
    if field == "existing_emi":
        yn = extract_yes_no(text)
        amt = extract_amount(text)
        if amt is not None:
            return amt
        if yn is False or contains_sub(text, ["koi nahi", "koi emi nahi", "कोई नहीं", "none", "zero", "शून्य"]):
            return 0
        return None
    if field == "tenure_months":
        return extract_months(text)
    if field in ("work_years",):
        return extract_years(text)
    if field == "land_acres":
        nums = extract_numbers(text)
        if not nums:
            return None
        n = nums[0]
        if re.search(r"(bigha|बीघा)", normalize(text)):
            return round(n * 0.62, 1)  # approx. 1 bigha ≈ 0.62 acre (varies by state)
        return n
    if field == "age":
        return extract_age(text)
    if field == "pincode":
        return extract_pincode(text)
    if field == "full_name":
        return extract_name(text, asked=True)
    if field == "email":
        return extract_email(text)
    if field == "credit_score_range":
        return extract_credit_band(text)
    if field == "pan":
        return extract_pan(text)
    if field in ("gst_registered", "udyam_registered", "has_defaults", "has_bank_account"):
        return extract_yes_no(text)
    return None


def opportunistic_extract(text: str, skip: set[str]) -> dict[str, object]:
    """Pick up extra facts volunteered in one sentence, e.g.
    "mujhe dukaan ke liye 2 lakh ka loan chahiye" -> purpose + amount."""
    found: dict[str, object] = {}
    norm = normalize(text)
    if "loan_purpose" not in skip:
        v = extract_enum("loan_purpose", text)
        if v and re.search(r"(loan|लोन|कर्ज|ke liye|के लिए|chahiye|चाहिए|for)", norm):
            found["loan_purpose"] = v
    for key, pattern in NUMERIC_CONTEXT.items():
        if key in skip:
            continue
        if re.search(pattern, norm):
            amt = extract_amount(text)
            if amt and amt >= 1000:
                found[key] = amt
                break
    if "pincode" not in skip:
        pin = extract_pincode(text)
        if pin and re.search(r"\b[1-9]\d{5}\b", norm):
            found["pincode"] = pin
    if "full_name" not in skip:
        name = extract_name(text)
        if name:
            found["full_name"] = name
    if "email" not in skip:
        email = extract_email(text)
        if email:
            found["email"] = email
    return found
