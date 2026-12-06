"""Offline pincode -> (city, state, tier) lookup.

Uses the India Post numbering: the first two digits identify the postal circle
(state) and the first three the sorting district. This is enough for lender
serviceability and analytics; swap in a full pincode master (data.gov.in) for
exact district/city names.
"""

from __future__ import annotations

# First-two-digit postal circles -> state
STATE_BY_PREFIX2: dict[str, str] = {
    "11": "Delhi",
    **{p: "Haryana" for p in ("12", "13")},
    **{p: "Punjab" for p in ("14", "15")},
    "16": "Chandigarh",
    "17": "Himachal Pradesh",
    **{p: "Jammu & Kashmir" for p in ("18", "19")},
    **{p: "Uttar Pradesh" for p in ("20", "21", "22", "23", "27", "28")},
    **{p: "Uttarakhand" for p in ("24", "26")},
    **{p: "Rajasthan" for p in ("30", "31", "32", "33", "34")},
    **{p: "Gujarat" for p in ("36", "37", "38", "39")},
    **{p: "Maharashtra" for p in ("40", "41", "42", "43", "44")},
    **{p: "Madhya Pradesh" for p in ("45", "46", "47", "48")},
    "49": "Chhattisgarh",
    **{p: "Telangana" for p in ("50",)},
    **{p: "Andhra Pradesh" for p in ("51", "52", "53")},
    **{p: "Karnataka" for p in ("56", "57", "58", "59")},
    **{p: "Tamil Nadu" for p in ("60", "61", "62", "63", "64")},
    **{p: "Kerala" for p in ("67", "68", "69")},
    **{p: "West Bengal" for p in ("70", "71", "72", "73", "74")},
    **{p: "Odisha" for p in ("75", "76", "77")},
    "78": "Assam",
    "79": "North East",
    **{p: "Bihar" for p in ("80", "81", "82", "84", "85")},
    "83": "Jharkhand",
}

# Sorting district (first three digits) -> (city, tier). Tier 1 = metros.
CITY_BY_PREFIX3: dict[str, tuple[str, int]] = {
    "110": ("Delhi", 1), "400": ("Mumbai", 1), "560": ("Bengaluru", 1), "600": ("Chennai", 1),
    "700": ("Kolkata", 1), "500": ("Hyderabad", 1), "411": ("Pune", 1), "380": ("Ahmedabad", 1),
    "122": ("Gurugram", 1), "201": ("Noida / Ghaziabad", 1),
    "302": ("Jaipur", 2), "226": ("Lucknow", 2), "208": ("Kanpur", 2), "221": ("Varanasi", 2),
    "211": ("Prayagraj", 2), "282": ("Agra", 2), "250": ("Meerut", 2), "273": ("Gorakhpur", 2),
    "243": ("Bareilly", 2), "202": ("Aligarh", 2), "800": ("Patna", 2), "834": ("Ranchi", 2),
    "831": ("Jamshedpur", 2), "751": ("Bhubaneswar", 2), "753": ("Cuttack", 2), "781": ("Guwahati", 2),
    "452": ("Indore", 2), "462": ("Bhopal", 2), "482": ("Jabalpur", 2), "474": ("Gwalior", 2),
    "492": ("Raipur", 2), "440": ("Nagpur", 2), "422": ("Nashik", 2), "431": ("Aurangabad", 2),
    "416": ("Kolhapur", 2), "413": ("Solapur", 2), "395": ("Surat", 2), "390": ("Vadodara", 2),
    "360": ("Rajkot", 2), "364": ("Bhavnagar", 2), "324": ("Kota", 2), "342": ("Jodhpur", 2),
    "313": ("Udaipur", 2), "305": ("Ajmer", 2), "334": ("Bikaner", 2), "141": ("Ludhiana", 2),
    "143": ("Amritsar", 2), "144": ("Jalandhar", 2), "160": ("Chandigarh", 2), "248": ("Dehradun", 2),
    "641": ("Coimbatore", 2), "625": ("Madurai", 2), "620": ("Tiruchirappalli", 2), "636": ("Salem", 2),
    "570": ("Mysuru", 2), "580": ("Hubballi-Dharwad", 2), "575": ("Mangaluru", 2), "590": ("Belagavi", 2),
    "520": ("Vijayawada", 2), "530": ("Visakhapatnam", 2), "522": ("Guntur", 2), "517": ("Tirupati", 2),
    "506": ("Warangal", 2), "682": ("Kochi", 2), "695": ("Thiruvananthapuram", 2), "673": ("Kozhikode", 2),
    "680": ("Thrissur", 2), "713": ("Asansol / Durgapur", 2), "734": ("Siliguri", 2), "180": ("Jammu", 2),
    "190": ("Srinagar", 2), "171": ("Shimla", 2), "403": ("Goa", 2), "605": ("Puducherry", 2),
    "121": ("Faridabad", 2), "132": ("Panipat / Karnal", 2), "246": ("Kotdwar", 3), "842": ("Muzaffarpur", 2),
    "846": ("Darbhanga", 3), "812": ("Bhagalpur", 3), "823": ("Gaya", 3), "826": ("Dhanbad", 2),
    "828": ("Dhanbad", 2), "845": ("Motihari", 3), "854": ("Purnia", 3),
}


def lookup(pincode: str | None) -> dict[str, str | int | None]:
    """Return {"city", "state", "tier"}; tier 3 for anything outside the known cities."""
    if not pincode or len(pincode) != 6 or not pincode.isdigit():
        return {"city": None, "state": None, "tier": None}
    state = STATE_BY_PREFIX2.get(pincode[:2])
    city, tier = CITY_BY_PREFIX3.get(pincode[:3], (None, 3))
    return {"city": city, "state": state, "tier": tier}
