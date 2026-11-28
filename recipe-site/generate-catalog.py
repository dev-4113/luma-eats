import concurrent.futures
import html
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path


ROOT = Path(__file__).parent
SEED_FILE = ROOT / "recipe-seeds.tsv"
OUTPUT_FILE = ROOT / "recipes.json"
CACHE_FILE = ROOT / ".photo-cache.json"
API = "https://commons.wikimedia.org/w/api.php"
USER_AGENT = "GatheredTableRecipeCatalog/1.0 (dish photo attribution)"
REQUEST_LOCK = threading.Lock()
NEXT_REQUEST_AT = 0.0
PHOTO_QUERY_ALIASES = {
    "lucknowi-galouti-kebab": ["galouti kebab", "galawati kebab"],
    "bedmi-puri-and-aloo-sabzi": ["bedmi puri", "bedmi poori", "urad dal puri"],
    "banarasi-tamatar-chaat": ["Banarasi tamatar chaat", "tamatar chaat"],
    "banarasi-kachori-sabzi": ["Banarasi kachori", "kachori aloo sabzi"],
    "bajre-ki-khichdi": ["bajra khichdi", "bajre ki khichdi"],
    "nadru-yakhni": ["nadru yakhni", "lotus stem yakhni", "lotus stem curry"],
    "uttarakhand-kafuli": ["Uttarakhand kafuli", "kafuli saag", "Uttarakhand saag"],
    "aloo-ke-gutke": ["aloo ke gutke", "Pahadi aloo gutke", "Pahari potatoes"],
    "kumaoni-raita": ["Kumaoni raita", "cucumber raita Kumaon", "Indian cucumber raita"],
    "kashmiri-modur-pulao": ["Kashmiri modur pulao", "Kashmiri sweet pulao"],
    "royyala-iguru": ["Royyala iguru", "Andhra prawn curry"],
    "chepala-pulusu": ["chepala pulusu", "Andhra fish pulusu"],
    "sarva-pindi": ["sarva pindi", "sarvapindi Telangana"],
    "karaikudi-meen-kuzhambu": ["Karaikudi meen kuzhambu", "Chettinad fish curry"],
    "erissery": ["Erisseri Kerala", "Erissery"],
    "kallappam": ["Kallappam Kerala", "Kerala appam"],
    "varutharacha-kozhi-curry": ["varutharacha kozhi curry", "Kerala roasted coconut chicken curry"],
    "kanchipuram-idli": ["Kanchipuram idli", "Kanchipuram idly", "South Indian idli"],
    "pesarapappu-charu": ["pesarapappu charu", "moong dal rasam", "Andhra pappu charu"],
    "bharli-vangi": ["Bharli vangi", "Maharashtrian stuffed brinjal", "bharli baingan"],
    "goan-pork-vindaloo": ["Goan pork vindaloo", "pork vindaloo"],
    "khandeshi-kala-masala-chicken": ["Khandeshi chicken kala masala", "Khandeshi chicken curry"],
    "assam-duck-curry": ["Assam duck curry", "Assamese duck meat curry"],
    "dohneiiong": ["Dohneiiong", "Khasi pork black sesame curry"],
    "sikkim-phagshapa": ["Sikkim phagshapa", "Phagshapa pork radish"],
    "bhutte-ka-kees": ["Bhutte ka kees", "Indore bhutte ka kees"],
    "bastar-aamat": ["Bastar aamat", "Aamat Chhattisgarh"],
    "chhattisgarhi-fara": ["Chhattisgarhi fara", "fara rice dumplings"],
    "chousela": ["Chousela Chhattisgarh", "Chhattisgarhi chousela"],
    "dehrori": ["Dehrori Chhattisgarh", "Chhattisgarhi dehrori sweet"],
    "bafauri": ["Bafauri Chhattisgarh", "Bihari bafauri"],
    "bihari-kadhi-badi": ["Bihari kadhi badi", "Bihari kadhi bari"],
}

PROFILES = {
    "North Indian": {
        "spices": "cumin, coriander, turmeric, and garam masala",
        "aromatics": "ginger, garlic, and onion",
        "finish": "fresh coriander and a squeeze of lemon",
        "fat": "ghee",
    },
    "South Indian": {
        "spices": "mustard seeds, curry leaves, dried chilli, and turmeric",
        "aromatics": "shallots, ginger, and garlic",
        "finish": "fresh curry leaves and lime",
        "fat": "coconut oil",
    },
    "West Indian": {
        "spices": "cumin, sesame, chilli, and a little jaggery",
        "aromatics": "onion, garlic, and green chilli",
        "finish": "fresh coriander and lime",
        "fat": "groundnut oil",
    },
    "East Indian": {
        "spices": "mustard seeds, nigella, turmeric, and green chilli",
        "aromatics": "mustard oil, ginger, and onion",
        "finish": "fresh coriander and a little mustard oil",
        "fat": "mustard oil",
    },
    "Central Indian": {
        "spices": "cumin, coriander, mustard seeds, and toasted chilli",
        "aromatics": "onion, garlic, and ginger",
        "finish": "fresh coriander and lemon",
        "fat": "ghee",
    },
    "Northeast Indian": {
        "spices": "ginger, garlic, fresh chilli, and fermented soybean",
        "aromatics": "ginger, garlic, and spring onion",
        "finish": "fresh herbs and sliced green chilli",
        "fat": "mustard oil",
    },
}

METHODS = {
    "bread": ("35 min", "Medium"),
    "breakfast": ("30 min", "Easy"),
    "bake": ("50 min", "Medium"),
    "combo": ("60 min", "Medium"),
    "curry": ("45 min", "Medium"),
    "ferment": ("50 min + resting", "Medium"),
    "fried": ("35 min", "Medium"),
    "grill": ("45 min", "Medium"),
    "greens": ("40 min", "Easy"),
    "pickle": ("25 min", "Easy"),
    "rice": ("40 min", "Easy"),
    "side": ("25 min", "Easy"),
    "snack": ("30 min", "Easy"),
    "stew": ("50 min", "Medium"),
    "steam": ("40 min", "Medium"),
    "stir-fry": ("30 min", "Easy"),
    "sweet": ("45 min", "Medium"),
    "drink": ("15 min", "Easy"),
    "wrap": ("40 min", "Medium"),
}


def read_seeds():
    seeds = []
    for line in SEED_FILE.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        title, region, state, main, method = line.split("|")
        if method not in METHODS:
            raise ValueError(f"Unknown cooking method for {title}: {method}")
        slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
        seeds.append(
            {
                "id": slug,
                "title": title,
                "region": region,
                "state": state,
                "main": main,
                "method": method,
            }
        )
    if len(seeds) != 200 or len({recipe["id"] for recipe in seeds}) != len(seeds):
        raise ValueError("The launch catalog must contain exactly 200 unique recipes.")
    return seeds


def plain_text(value):
    value = re.sub(r"<[^>]*>", " ", value or "")
    return re.sub(r"\s+", " ", html.unescape(value)).strip()


def photo_score(title, file_title):
    clean = re.sub(r"[^a-z0-9]+", " ", file_title.lower())
    words = {
        word for word in re.sub(r"[^a-z0-9]+", " ", title.lower()).split()
        if word not in {"and", "with", "the", "of", "a"}
    }
    if not words:
        return 0
    filename_words = set(clean.split())
    return len(words & filename_words) / len(words)


def search_commons(search_term):
    global NEXT_REQUEST_AT
    with REQUEST_LOCK:
        delay = NEXT_REQUEST_AT - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        NEXT_REQUEST_AT = time.monotonic() + 0.8
    query = urllib.parse.urlencode(
        {
            "action": "query",
            "generator": "search",
            "gsrsearch": search_term,
            "gsrnamespace": 6,
            "gsrlimit": 8,
            "prop": "imageinfo",
            "iiprop": "url|extmetadata",
            "iiurlwidth": 960,
            "format": "json",
        }
    )
    request = urllib.request.Request(
        f"{API}?{query}",
        headers={"User-Agent": USER_AGENT},
    )
    for attempt in range(6):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                payload = json.load(response)
            break
        except urllib.error.HTTPError as error:
            if error.code != 429 or attempt == 5:
                if attempt == 5:
                    return []
                raise
            retry_after = error.headers.get("Retry-After")
            delay = float(retry_after) if retry_after and retry_after.isdigit() else 2 ** (attempt + 1)
            time.sleep(delay)
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt == 5:
                return []
            time.sleep(min(2 ** attempt, 16))
    return payload.get("query", {}).get("pages", {}).values()


def find_photo(recipe):
    candidates = []
    search_terms = (
        recipe["title"],
        f"{recipe['state']} {recipe['main']}",
        f"{recipe['main']} Indian food",
        *PHOTO_QUERY_ALIASES.get(recipe["id"], []),
    )
    for search_term in search_terms:
        for page in search_commons(search_term):
            file_title = page.get("title", "")
            if not re.search(r"\.(?:jpe?g|png|webp)$", file_title, re.IGNORECASE):
                continue
            info = (page.get("imageinfo") or [{}])[0]
            if not info.get("thumburl"):
                continue
            description = plain_text(
                (info.get("extmetadata") or {}).get("ImageDescription", {}).get("value", "")
            )
            score = max(
                photo_score(recipe["title"], file_title),
                photo_score(recipe["title"], description),
                *(
                    photo_score(alias, file_title)
                    for alias in PHOTO_QUERY_ALIASES.get(recipe["id"], [])
                ),
                *(
                    photo_score(alias, description)
                    for alias in PHOTO_QUERY_ALIASES.get(recipe["id"], [])
                ),
            )
            if score > 0:
                candidates.append((score, page, info))
        if candidates and max(candidate[0] for candidate in candidates) >= 0.5:
            break
    if not candidates:
        return None
    score, page, info = max(candidates, key=lambda result: result[0])
    metadata = info.get("extmetadata", {})
    return {
        "image": info["thumburl"],
        "imageCredit": plain_text(metadata.get("Artist", {}).get("value", "")) or "Wikimedia Commons",
        "imageLicense": plain_text(metadata.get("LicenseShortName", {}).get("value", "")) or "See source",
        "imageLicenseUrl": metadata.get("LicenseUrl", {}).get("value", ""),
        "imageSource": info.get("descriptionurl", ""),
        "imageMatch": "dish" if score >= 0.5 else "related",
        "imageFile": page.get("title", ""),
    }


def recipe_text(seed):
    main = seed["main"]
    method = seed["method"]
    profile = PROFILES[seed["region"]]
    aromatics = profile["aromatics"]
    spices = profile["spices"]
    finish = profile["finish"]
    fat = profile["fat"]
    ingredient_sets = {
        "bread": [
            f"2 cups flour or grain flour suited to {seed['title']}",
            f"1½ cups {main}",
            f"½ tsp salt and ½ tsp of {spices}",
            "¾ cup warm water, added gradually",
            f"2 tbsp {fat} for cooking",
        ],
        "breakfast": [
            f"2 cups of the grain or batter used for {seed['title']}",
            f"1 cup {main}",
            f"1 small onion and {aromatics}",
            f"1 tsp {spices}",
            f"2 tbsp {fat}, salt, and water as needed",
        ],
        "bake": [
            f"2 cups flour and 1½ cups {main}",
            "½ cup yogurt or milk, as suited to the dish",
            "½ cup sugar or jaggery if making a sweet version",
            f"½ tsp cardamom or {spices}",
            f"3 tbsp {fat} and a pinch of salt",
        ],
        "combo": [
            f"2 cups {main}",
            "1½ cups wheat flour or rice, for the paired bread or grain",
            f"1 onion, 1 tomato, and {aromatics}",
            f"1½ tsp {spices}",
            f"2 tbsp {fat}, salt, and water as needed",
        ],
        "curry": [
            f"500 g {main}",
            f"1 large onion, 2 tomatoes, and {aromatics}",
            f"1½ tsp {spices}",
            "½ tsp turmeric, salt, and 1½ cups hot water",
            f"2 tbsp {fat} and {finish}",
        ],
        "ferment": [
            f"2 cups rice and ½ cup lentils or grain for {seed['title']}",
            f"1 cup {main}",
            "½ tsp salt and water for soaking and grinding",
            f"1 small onion and {spices}, if used in the regional style",
            f"2 tbsp {fat} for the pan",
        ],
        "fried": [
            f"500 g {main}",
            "1 cup gram flour and ¼ cup rice flour for a crisp coating",
            f"1 tsp {spices}, salt, and a pinch of baking soda",
            "¾ cup water to make a light batter",
            "Neutral oil for shallow- or deep-frying",
        ],
        "grill": [
            f"500 g {main}",
            "½ cup thick yogurt, 1 tbsp lemon juice, and 1 tbsp oil",
            f"1 tbsp ginger-garlic paste and 1½ tsp {spices}",
            "½ tsp salt and 1 tsp chilli powder",
            f"Onion, lemon wedges, and {finish} to serve",
        ],
        "greens": [
            f"500 g {main}, washed and roughly chopped",
            "1 small onion, 2 garlic cloves, and 1 green chilli",
            f"½ tsp turmeric and 1 tsp {spices}",
            "½ cup water and salt to taste",
            f"1 tbsp {fat} and {finish}",
        ],
        "pickle": [
            f"500 g {main}, washed and completely dried",
            f"2 tbsp mustard seeds and 1 tsp {spices}",
            "½ cup sesame or mustard oil and 2 tbsp vinegar or lemon juice",
            "2 tbsp salt; adjust to taste",
        ],
        "rice": [
            "1½ cups rice, rinsed until the water runs clear",
            f"300 g {main}",
            f"1 onion, 1 tsp whole spices, and {aromatics}",
            f"1 tsp {spices}, salt, and 2½ cups hot water or stock",
            f"2 tbsp {fat} and {finish}",
        ],
        "side": [
            f"400 g {main}",
            f"1 tsp {spices}, salt, and 1 tbsp lemon or tamarind",
            "2 tbsp grated coconut, peanuts, or yogurt as suited to the dish",
            f"1 tbsp {fat} and {finish}",
        ],
        "snack": [
            f"2 cups {main}",
            "1 cup puffed rice, crisp puri, or gram flour as suited to the dish",
            "½ cup chopped onion and tomato",
            "2 tbsp tamarind chutney and 2 tbsp green chutney",
            "Chaat masala, salt, and fresh coriander",
        ],
        "stew": [
            f"500 g {main}",
            f"1 onion, 1 tomato, and {aromatics}",
            f"1 tsp {spices} and salt to taste",
            "3 cups water or coconut milk, depending on the regional style",
            f"1 tbsp {fat} and {finish}",
        ],
        "steam": [
            f"2 cups rice flour, lentil batter, or dough for {seed['title']}",
            f"1 cup {main}",
            "¾ cup warm water and ½ tsp salt",
            f"1 tsp {spices} and 1 tbsp {fat}",
            "Fresh coconut or herbs to finish, if used in the regional style",
        ],
        "stir-fry": [
            f"400 g {main}, cut into bite-size pieces",
            f"1 onion, 1 green chilli, and {aromatics}",
            f"1 tsp {spices} and salt to taste",
            "2 tbsp oil and ¼ cup water",
            f"{finish} to finish",
        ],
        "sweet": [
            f"2 cups {main}",
            "½ cup sugar or grated jaggery, adjusted to taste",
            "2 tbsp ghee and ½ tsp cardamom",
            "¼ cup warm milk or coconut milk, as needed",
            "2 tbsp chopped cashews, almonds, or raisins",
        ],
        "drink": [
            f"2 cups water or milk and 1 cup {main}",
            "1 tsp tea leaves, spice, or sweetener as suited to the drink",
            "Sugar or jaggery to taste",
            "Saffron, lemon, or nuts for the regional finish",
        ],
        "wrap": [
            f"300 g {main}, cooked with {aromatics}",
            "4 parathas or flatbreads",
            f"1 tsp {spices}, salt, and lemon juice",
            "Sliced onion, fresh herbs, and chutney to serve",
            f"1 tbsp {fat} for cooking",
        ],
    }
    ingredient_list = ingredient_sets[method]
    instructions = {
        "bread": [
            f"Mix the flour, salt, and {spices}; add water slowly and knead to a soft dough.",
            f"Prepare the {main} filling or mix-in and season it to taste.",
            "Rest the dough for 20 minutes, divide it, then roll or shape each portion.",
            f"Cook on a hot griddle with {fat}, turning until golden spots appear and the centre is cooked.",
            f"Serve hot with a regional curry, chutney, or yogurt and {finish}.",
        ],
        "breakfast": [
            "Rinse, soak, or toast the grain as needed; drain well before cooking.",
            f"Heat the oil and temper {spices}; soften the onion and aromatics.",
            f"Fold in the {main} and cook until just tender.",
            "Add the grain or batter with salt and the measured water; cook until fluffy or set.",
            f"Finish with herbs and serve warm with chutney; taste for salt and heat.",
        ],
        "bake": [
            "Heat the oven to 180°C and grease a small baking tin.",
            f"Mix the flour, {main}, salt, and the sweetener or seasoning for this dish.",
            "Stir in the milk or yogurt and melted ghee until you have a thick, even batter.",
            "Bake until the centre is set and a skewer comes out clean; cool slightly.",
            "Finish with cardamom, nuts, or herbs as appropriate and serve.",
        ],
        "combo": [
            f"Prepare the {main} component first, seasoning it with {spices}.",
            f"Cook the paired bread or rice until tender and lightly golden.",
            f"For the curry, temper {aromatics} in hot {fat}; add tomatoes and cook until jammy.",
            "Add water as needed and simmer until the flavours come together; adjust salt and heat.",
            f"Serve the components together while hot with {finish}.",
        ],
        "curry": [
            f"Clean and cut the {main}; pat dry and season lightly with salt and turmeric.",
            f"Heat {fat}; cook the onion and {aromatics} until soft and fragrant.",
            f"Stir in {spices}, turmeric, and tomatoes; cook until the masala releases oil.",
            "Add the main ingredient and hot water; cover and simmer until tender, stirring occasionally.",
            f"Adjust salt and consistency, then finish with {finish}.",
        ],
        "ferment": [
            "Rinse the rice and lentils; soak separately for 4–6 hours, then grind to a smooth batter.",
            "Stir in salt and leave covered in a warm place until airy and lightly fermented.",
            f"Fold in the {main} and regional seasoning without deflating the batter.",
            f"Cook small portions on a greased hot griddle or in an idli steamer until golden or springy.",
            f"Serve immediately with chutney and {finish}.",
        ],
        "fried": [
            f"Prepare the {main}; cut or shape it into even pieces so they cook at the same rate.",
            f"Whisk gram flour, rice flour, salt, and {spices} with enough water for a light coating.",
            "Heat oil to 175°C; dip each piece in the batter and let excess drip off.",
            "Fry in small batches until crisp and cooked through; drain on a rack.",
            f"Serve hot with chutney and {finish}.",
        ],
        "grill": [
            f"Pat the {main} dry and score thicker pieces so the marinade reaches the centre.",
            f"Mix yogurt, lemon, ginger-garlic, oil, salt, and {spices}; coat the main ingredient.",
            "Marinate for at least 30 minutes, or up to overnight in the refrigerator.",
            "Grill, broil, or roast at high heat, turning once, until charred at the edges and fully cooked.",
            f"Rest briefly and serve with onion, lemon, and {finish}.",
        ],
        "greens": [
            f"Wash the {main} thoroughly; blanch briefly if the leaves are especially sturdy.",
            f"Heat {fat}; soften onion, garlic, and chilli, then add turmeric and {spices}.",
            "Add the greens, salt, and water; cover and cook until completely tender.",
            "Mash or blend part of the mixture for a creamy texture, then simmer to the desired consistency.",
            f"Finish with ghee and {finish}; serve with warm flatbread.",
        ],
        "pickle": [
            f"Cut the {main} evenly and dry completely; any moisture can spoil the pickle.",
            "Toast the whole spices, cool, and grind coarsely with salt.",
            "Toss the produce with the spice mix, then pour over warm (not smoking) oil and vinegar.",
            "Pack into a clean, dry jar and leave to mature for at least 24 hours.",
            "Use a clean dry spoon; refrigerate and taste before serving.",
        ],
        "rice": [
            "Rinse the rice until clear and soak for 20 minutes; drain.",
            f"Heat {fat}; bloom the whole spices and cook the onion and {aromatics} until golden.",
            f"Add the {main} and {spices}; sauté until well coated and fragrant.",
            "Pour in hot water or stock, cover, and cook on low until the rice is tender and the liquid is absorbed.",
            f"Rest covered for 10 minutes, fluff gently, and finish with {finish}.",
        ],
        "side": [
            f"Prepare the {main} and cut or shred it evenly.",
            f"Heat {fat}; temper {spices} and add the main ingredient with salt.",
            "Cook gently until tender, adding only a splash of water if needed.",
            "Fold in coconut, peanuts, yogurt, or souring agent as suited to the dish.",
            f"Finish with {finish} and serve as a side or relish.",
        ],
        "snack": [
            f"Prepare the {main} and the crisp base; keep the crunchy parts dry until serving.",
            f"Cook or assemble the main component with onion, tomato, salt, and {spices}.",
            "Layer the warm component over the crisp base just before eating.",
            "Add the chutneys, chaat masala, and fresh herbs to balance sweet, sour, and heat.",
            "Serve immediately so the snack stays crisp.",
        ],
        "stew": [
            f"Rinse and prepare the {main}; cut into even pieces.",
            f"Warm {fat}; gently cook the onion and {aromatics} without browning.",
            f"Add {spices}, salt, and the main ingredient; stir for 2 minutes.",
            "Add water or coconut milk, cover, and simmer until tender and the broth tastes rounded.",
            f"Adjust the seasoning and finish with {finish}.",
        ],
        "steam": [
            f"Mix the flour or batter with salt and enough warm water to form a soft, workable mixture.",
            f"Prepare the {main} filling or seasoning with {spices}.",
            "Shape into small portions, seal any filling inside, and arrange in a lightly greased steamer.",
            "Steam over boiling water until firm and cooked through; rest for 2 minutes before opening.",
            f"Serve warm with chutney and {finish}.",
        ],
        "stir-fry": [
            f"Cut the {main} into even bite-size pieces and pat dry.",
            f"Heat oil in a wide pan; add {spices} and the aromatics.",
            "Add the main ingredient in a single layer and cook over medium-high heat, turning to brown evenly.",
            "Add a splash of water, cover briefly if needed, then uncover and cook until the pan is dry.",
            f"Season to taste and finish with {finish}.",
        ],
        "sweet": [
            f"Prepare the {main}; crumble or cut it evenly so it cooks at the same rate.",
            "Warm ghee in a heavy pan and toast the nuts until golden; remove and set aside.",
            "Cook the main ingredient gently with milk or coconut milk, stirring often to prevent sticking.",
            "Add sugar or jaggery and cardamom; simmer until glossy and the desired texture is reached.",
            "Finish with toasted nuts and serve warm or chilled as the dish calls for.",
        ],
        "drink": [
            "Bring the water or milk to a gentle simmer; do not boil milk hard.",
            f"Add the {main} and the spices, tea, or flavourings; steep until fragrant.",
            "Sweeten lightly with sugar or jaggery, tasting as you go.",
            "Strain if needed and chill or serve warm, depending on the drink.",
            "Garnish with saffron, lemon, or nuts and serve fresh.",
        ],
        "wrap": [
            f"Cook the {main} with onion, aromatics, salt, and {spices} until tender and well browned.",
            "Warm the flatbreads on a hot pan with a little ghee.",
            "Spoon the filling down the centre and add sliced onion, herbs, and chutney.",
            "Fold the sides in and roll tightly; toast the seam briefly so it holds.",
            "Serve hot with lemon and extra chutney.",
        ],
    }
    descriptions = [
        f"A much-loved {seed['state']} preparation of {main}, brightened with {spices}.",
        f"This {seed['region'].lower()} classic brings {main} together with {spices} and a fresh regional finish.",
        f"Comforting, fragrant, and rooted in {seed['state']}, this recipe lets {main} shine.",
        f"A home-style {seed['title']} with {main}, gently layered with {spices}.",
    ]
    index = sum(ord(char) for char in seed["id"]) % len(descriptions)
    time_label, difficulty = METHODS[method]
    return {
        **seed,
        "description": descriptions[index],
        "time": time_label,
        "difficulty": difficulty,
        "ingredients": ingredient_sets[method],
        "steps": instructions[method],
    }


def read_photo_cache():
    try:
        cache = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    if not isinstance(cache, dict):
        raise ValueError("The temporary photo cache has an invalid format.")
    return cache


def write_photo_cache(cache):
    temporary_file = CACHE_FILE.with_suffix(".tmp")
    temporary_file.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary_file, CACHE_FILE)


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="backslashreplace")
    seeds = read_seeds()
    started = time.time()
    photo_cache = read_photo_cache()
    pending = [
        seed for seed in seeds
        if seed["id"] not in photo_cache or photo_cache[seed["id"]].get("imageMatch") == "related"
    ]
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as executor:
        for seed, photo in zip(pending, executor.map(find_photo, pending)):
            if photo:
                photo_cache[seed["id"]] = photo
            write_photo_cache(photo_cache)
    missing_seeds = [seed for seed in seeds if seed["id"] not in photo_cache]
    if missing_seeds:
        raise RuntimeError(
            "Wikimedia Commons did not return usable images for: "
            + ", ".join(seed["title"] for seed in missing_seeds)
            + ". Rerun the generator to retry these searches."
        )
    photos = [photo_cache[seed["id"]] for seed in seeds]
    missing = [recipe["title"] for recipe, photo in zip(seeds, photos) if not photo]
    if missing:
        raise RuntimeError(f"No Wikimedia Commons photos found for: {', '.join(missing)}")
    recipes = []
    for seed, photo in zip(seeds, photos):
        recipes.append({**recipe_text(seed), **photo})
    OUTPUT_FILE.write_text(
        json.dumps(recipes, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    exact = sum(photo["imageMatch"] == "dish" for photo in photos)
    related = len(photos) - exact
    print(f"Wrote {len(recipes)} recipes in {time.time() - started:.1f}s.")
    print(f"Dish-title image matches: {exact}; related Commons matches: {related}.")
    if related:
        print("Review related image file titles:")
        for recipe in recipes:
            if recipe["imageMatch"] == "related":
                print(f"- {recipe['title']}: {recipe['imageFile']}")


if __name__ == "__main__":
    main()
