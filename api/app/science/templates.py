"""
Ready-made forms for common field studies.

Each one is a starting point to adapt, not a validated instrument: `based_on`
says which common practice it follows. Units, limits and personal-data marks are
set, because those are what people forget and can't add after collection.
"""


def q(id, type, label, **kw):  # noqa: A002
    if "options" in kw:
        kw["options"] = [{"value": v, "label": lab} for v, lab in kw["options"]]
    return {"id": id, "type": type, "label": label, **kw}


def group(id, label, *fields, **kw):  # noqa: A002
    return q(id, "group", label, fields=list(fields), **kw)


def repeat(id, label, button, *fields, **kw):  # noqa: A002
    return q(id, "repeat", label, button_label=button, fields=list(fields), **kw)


YESNO = [("yes", "Yes"), ("no", "No")]
SKY = [
    ("clear", "Clear"),
    ("partly", "Partly cloudy"),
    ("overcast", "Overcast"),
    ("rain", "Rain"),
    ("fog", "Fog"),
]


def place(label="Position", **kw):
    return q("position", "geopoint", label, required=True, **kw)


def observer():
    return q(
        "observer",
        "text",
        "Observer",
        hint="Initials or a code, the same every time",
        required=True,
        personal=True,
    )


_T = [
    (
        "species-survey",
        "Ecology",
        "Species point count or transect",
        "Animals seen or heard at a point or along a line, with effort, so counts can be compared between visits.",
        "Common point-count and line-transect practice: record effort and visits with nothing seen",
        [
            observer(),
            q("started", "timestamp", "Start of the count"),
            place("Point, or start of the transect"),
            q(
                "method",
                "select_one",
                "Method",
                required=True,
                options=[("point", "Point count"), ("transect", "Line transect")],
            ),
            q(
                "minutes",
                "number",
                "Time spent counting",
                required=True,
                min=1,
                max=600,
                unit="min",
            ),
            q(
                "length_m",
                "number",
                "Transect length",
                min=1,
                max=20000,
                unit="m",
                required=True,
                relevant="method = 'transect'",
            ),
            group(
                "weather",
                "Conditions",
                q("sky", "select_one", "Sky", options=SKY),
                q("temperature_c", "number", "Air temperature", min=-40, max=55, unit="°C"),
                q(
                    "wind",
                    "select_one",
                    "Wind",
                    options=[
                        ("0", "Calm"),
                        ("1", "Leaves move"),
                        ("2", "Branches move"),
                        ("3", "Trees sway"),
                    ],
                ),
            ),
            q(
                "anything_seen",
                "select_one",
                "Did you detect any animals?",
                required=True,
                options=YESNO,
                hint="'No' is a result too: always send it",
            ),
            repeat(
                "detections",
                "Detection",
                "Add a detection",
                q("species", "text", "Species", hint="Scientific name if you can", required=True),
                q(
                    "certainty",
                    "select_one",
                    "How sure are you?",
                    options=[
                        ("certain", "Certain"),
                        ("probable", "Probable"),
                        ("possible", "Possible"),
                    ],
                ),
                q("individuals", "number", "Individuals", required=True, min=1, max=100000),
                q(
                    "distance_m",
                    "number",
                    "Distance from you or the line",
                    min=0,
                    max=2000,
                    unit="m",
                ),
                q(
                    "detected_by",
                    "select_one",
                    "Detected by",
                    options=[("seen", "Seen"), ("heard", "Heard"), ("sign", "Track or sign")],
                ),
                relevant="anything_seen = 'yes'",
            ),
            q("photo", "photo", "Photo of the habitat or animal", personal=False),
            q("remarks", "textarea", "Remarks"),
        ],
    ),
    (
        "vegetation-plot",
        "Ecology",
        "Vegetation plot",
        "Plant cover in a square plot, one row per species, with the ground cover around it.",
        "Quadrat sampling with percentage cover",
        [
            observer(),
            q(
                "plot_id",
                "text",
                "Plot code",
                required=True,
                hint="For example A-03",
                pattern="[A-Za-z]+-[0-9]+",
                pattern_message="Use letters, a dash and a number, like A-03",
            ),
            place("Plot corner or centre"),
            q("side_m", "number", "Side of the square", required=True, min=0.1, max=100, unit="m"),
            q("plot_area_m2", "calculated", "Plot area", expression="side_m * side_m", unit="m²"),
            group(
                "ground",
                "Ground cover",
                q("bare_pct", "number", "Bare soil", min=0, max=100, unit="%"),
                q("litter_pct", "number", "Leaf litter", min=0, max=100, unit="%"),
                q("rock_pct", "number", "Rock", min=0, max=100, unit="%"),
            ),
            q("canopy_pct", "number", "Canopy closure", min=0, max=100, unit="%"),
            q("slope_deg", "number", "Slope", min=0, max=90, unit="°"),
            repeat(
                "plants",
                "Species",
                "Add a species",
                q("species", "text", "Species", required=True),
                q("cover_pct", "number", "Cover", required=True, min=0, max=100, unit="%"),
                q("height_cm", "number", "Typical height", min=0, max=8000, unit="cm"),
                q(
                    "stage",
                    "select_one",
                    "Stage",
                    options=[
                        ("seedling", "Seedling"),
                        ("vegetative", "Vegetative"),
                        ("flowering", "Flowering"),
                        ("fruiting", "Fruiting"),
                    ],
                ),
            ),
            q("photo", "photo", "Photo of the plot", personal=False),
            q("remarks", "textarea", "Remarks"),
        ],
    ),
    (
        "water-quality",
        "Water",
        "Water quality sample",
        "On-site readings plus the bottle that goes to the lab, joined by its label.",
        "Usual field parameters measured on site, with a lab sample id",
        [
            observer(),
            q("site_id", "text", "Site code", required=True),
            place("Sampling point"),
            q("sampled_at", "timestamp", "Time of sampling"),
            q(
                "source",
                "select_one",
                "Kind of water",
                required=True,
                options=[
                    ("river", "River or stream"),
                    ("lake", "Lake or pond"),
                    ("well", "Well or borehole"),
                    ("spring", "Spring"),
                    ("tap", "Tap"),
                    ("sea", "Sea"),
                ],
            ),
            group(
                "readings",
                "Readings",
                q("water_temp_c", "number", "Water temperature", min=-2, max=60, unit="°C"),
                q("ph", "number", "pH", min=0, max=14),
                q("ec_us_cm", "number", "Electrical conductivity", min=0, max=100000, unit="µS/cm"),
                q("do_mg_l", "number", "Dissolved oxygen", min=0, max=25, unit="mg/L"),
                q("turbidity_ntu", "number", "Turbidity", min=0, max=4000, unit="NTU"),
            ),
            q("meter_calibrated", "select_one", "Was the meter calibrated today?", options=YESNO),
            q("rain_24h", "select_one", "Rain in the last 24 hours?", options=YESNO),
            q(
                "lab_sample",
                "select_one",
                "Did you take a sample for the lab?",
                required=True,
                options=YESNO,
            ),
            q(
                "bottle_id",
                "barcode",
                "Bottle label",
                allow_manual_entry=True,
                required=True,
                relevant="lab_sample = 'yes'",
            ),
            q("photo", "photo", "Photo of the site", personal=False),
            q("remarks", "textarea", "Remarks"),
        ],
    ),
    (
        "soil-sample",
        "Soil and agriculture",
        "Soil sample",
        "A soil pit or auger hole described layer by layer, with the sample bags.",
        "Layer-by-layer description, texture by feel",
        [
            observer(),
            q("profile_id", "text", "Profile code", required=True),
            place(),
            q(
                "land_use",
                "select_one_other",
                "Land use",
                options=[
                    ("crop", "Cropland"),
                    ("pasture", "Pasture"),
                    ("forest", "Forest"),
                    ("fallow", "Fallow"),
                    ("urban", "Urban"),
                ],
            ),
            q("slope_deg", "number", "Slope", min=0, max=90, unit="°"),
            repeat(
                "layers",
                "Layer",
                "Add a layer",
                q("top_cm", "number", "Top", required=True, min=0, max=1000, unit="cm"),
                q("bottom_cm", "number", "Bottom", required=True, min=0, max=1000, unit="cm"),
                q(
                    "texture",
                    "select_one",
                    "Texture by feel",
                    options=[
                        ("sand", "Sand"),
                        ("loam", "Loam"),
                        ("silt", "Silt"),
                        ("clay", "Clay"),
                        ("clay_loam", "Clay loam"),
                        ("sandy_loam", "Sandy loam"),
                    ],
                ),
                q("colour", "text", "Munsell colour, moist", hint="For example 10YR 4/3"),
                q("ph", "number", "Field pH", min=2, max=12),
                q("bag_id", "text", "Bag label"),
            ),
            q("photo", "photo", "Photo of the profile", personal=False),
            q("remarks", "textarea", "Remarks"),
        ],
    ),
    (
        "household-survey",
        "People and health",
        "Household survey",
        "Household members, water and food, starting with informed consent.",
        "Common household-survey structure: consent first, then a list of members",
        [
            q(
                "consent_note",
                "note",
                "Consent",
                body="Explain the study, that taking part is voluntary, that they may stop at any time, and how the answers will be used.",
            ),
            q(
                "consent",
                "select_one",
                "Does the person agree to take part?",
                required=True,
                options=YESNO,
            ),
            group(
                "household",
                "Household",
                q("household_id", "text", "Household code", required=True),
                q("position", "geopoint", "Position of the home", personal=True),
                q(
                    "respondent_age",
                    "number",
                    "Age of the person answering",
                    required=True,
                    min=18,
                    max=115,
                    unit="years",
                ),
                q(
                    "water_source",
                    "select_one_other",
                    "Main source of drinking water",
                    options=[
                        ("piped", "Piped to the home"),
                        ("public_tap", "Public tap"),
                        ("well", "Well"),
                        ("surface", "River or lake"),
                        ("bottled", "Bottled"),
                    ],
                ),
                q(
                    "water_minutes",
                    "number",
                    "Time to fetch water, there and back",
                    min=0,
                    max=600,
                    unit="min",
                ),
                q(
                    "food_worry",
                    "select_one",
                    "In the last 4 weeks, did you worry about not having enough food?",
                    options=[
                        ("never", "Never"),
                        ("rarely", "Rarely (1–2 times)"),
                        ("sometimes", "Sometimes (3–10 times)"),
                        ("often", "Often (over 10 times)"),
                        ("refused", "Prefers not to say"),
                    ],
                ),
                relevant="consent = 'yes'",
            ),
            repeat(
                "members",
                "Member",
                "Add a member",
                q("age", "number", "Age", required=True, min=0, max=115, unit="years"),
                q(
                    "sex",
                    "select_one",
                    "Sex",
                    options=[
                        ("female", "Female"),
                        ("male", "Male"),
                        ("other", "Other"),
                        ("refused", "Prefers not to say"),
                    ],
                ),
                q(
                    "in_school",
                    "select_one",
                    "Goes to school?",
                    options=YESNO,
                    relevant="age >= 5 and age <= 18",
                ),
                relevant="consent = 'yes'",
            ),
            q("remarks", "textarea", "Interviewer's remarks", personal=True),
        ],
    ),
    (
        "interview",
        "People and health",
        "Interview or oral history",
        "A recorded conversation with its consent, context and first impressions.",
        "Qualitative fieldwork: separate consent for taking part, recording and quoting",
        [
            q("participant_code", "text", "Participant code", required=True, hint="Never the name"),
            group(
                "consent",
                "Consent",
                q("agrees", "select_one", "Agrees to take part", required=True, options=YESNO),
                q(
                    "agrees_recording",
                    "select_one",
                    "Agrees to be recorded",
                    required=True,
                    options=YESNO,
                ),
                q(
                    "agrees_quotes",
                    "select_one",
                    "Agrees to be quoted without a name",
                    required=True,
                    options=YESNO,
                ),
                q("signature", "signature", "Signature"),
            ),
            q("setting", "text", "Where and with whom", personal=True),
            q("language", "text", "Language spoken"),
            q(
                "recording",
                "audio",
                "Recording",
                max_duration_seconds=7200,
                relevant="agrees_recording = 'yes'",
            ),
            q(
                "themes",
                "select_multiple",
                "Themes that came up",
                options=[
                    ("work", "Work"),
                    ("family", "Family"),
                    ("land", "Land"),
                    ("migration", "Migration"),
                    ("health", "Health"),
                    ("tradition", "Tradition"),
                ],
            ),
            q("fieldnotes", "textarea", "Field notes, written straight afterwards", personal=True),
        ],
    ),
    (
        "artefact-find",
        "Archaeology and geology",
        "Archaeological find",
        "One find with its context, measurements and photo.",
        "Finds recording: context first, then object",
        [
            q("site_code", "text", "Site code", required=True),
            q("trench", "text", "Trench or square"),
            q("context_no", "number", "Context number", required=True, min=1, max=99999),
            q("find_no", "text", "Find number", required=True),
            q(
                "position",
                "geopoint",
                "Position",
                personal=True,
                hint="Kept out of shared data, to protect the site",
            ),
            q("depth_cm", "number", "Depth below datum", min=0, max=2000, unit="cm"),
            q(
                "material",
                "select_one_other",
                "Material",
                required=True,
                options=[
                    ("ceramic", "Ceramic"),
                    ("lithic", "Stone"),
                    ("metal", "Metal"),
                    ("bone", "Bone"),
                    ("glass", "Glass"),
                    ("wood", "Wood"),
                ],
            ),
            q("length_mm", "number", "Length", min=0, max=5000, unit="mm"),
            q("width_mm", "number", "Width", min=0, max=5000, unit="mm"),
            q("weight_g", "number", "Weight", min=0, max=100000, unit="g"),
            q("photo", "photo", "Photo with scale", required=True, max_photos=4, personal=False),
            q("description", "textarea", "Description"),
        ],
    ),
    (
        "outcrop",
        "Archaeology and geology",
        "Rock outcrop",
        "Lithology and structural measurements at an outcrop.",
        "Outcrop notes with dip and dip direction",
        [
            observer(),
            q("outcrop_id", "text", "Outcrop code", required=True),
            place(),
            q(
                "rock_type",
                "select_one",
                "Rock type",
                required=True,
                options=[
                    ("sedimentary", "Sedimentary"),
                    ("igneous", "Igneous"),
                    ("metamorphic", "Metamorphic"),
                ],
            ),
            q("lithology", "text", "Lithology", required=True),
            q(
                "weathering",
                "select_one",
                "Weathering",
                options=[
                    ("fresh", "Fresh"),
                    ("slight", "Slight"),
                    ("moderate", "Moderate"),
                    ("high", "High"),
                ],
            ),
            repeat(
                "structures",
                "Measurement",
                "Add a measurement",
                q(
                    "kind",
                    "select_one",
                    "Structure",
                    required=True,
                    options=[
                        ("bedding", "Bedding"),
                        ("foliation", "Foliation"),
                        ("joint", "Joint"),
                        ("fault", "Fault"),
                        ("vein", "Vein"),
                    ],
                ),
                q("dip_deg", "number", "Dip", required=True, min=0, max=90, unit="°"),
                q(
                    "dip_direction_deg",
                    "number",
                    "Dip direction",
                    required=True,
                    min=0,
                    max=360,
                    unit="°",
                ),
            ),
            q("sample_id", "text", "Sample label"),
            q("photo", "photo", "Photo with scale", max_photos=4, personal=False),
            q("remarks", "textarea", "Remarks"),
        ],
    ),
    (
        "sighting",
        "Citizen science",
        "Community sighting",
        "A short form for the public: what, where, a photo. Made to be shared as a link or QR code.",
        "Citizen-science reporting: few questions, plain words, a photo to check",
        [
            q("what", "text", "What did you see?", required=True, hint="Your best guess is fine"),
            q("how_many", "number", "How many?", min=1, max=10000),
            q("seen_on", "date", "When?", required=True, default="today"),
            place("Where?"),
            q(
                "photo",
                "photo",
                "Photo, if you have one",
                allow_gallery=True,
                personal=False,
                hint="Please, no people in the picture",
            ),
            q("details", "textarea", "Anything else?"),
            q("contact", "email", "Email, if we may ask you about it"),
        ],
    ),
    (
        "litter",
        "Citizen science",
        "Beach or river litter count",
        "Items picked up along a measured stretch, by material.",
        "Litter counts per 100 m, so places can be compared",
        [
            q("group_name", "text", "Your group", personal=True),
            place("Start of the stretch"),
            q("stretch_m", "number", "Length covered", required=True, min=1, max=10000, unit="m"),
            q("people", "number", "People counting", required=True, min=1, max=1000),
            group(
                "items",
                "Items found",
                *(
                    q(i, "number", lab, min=0, max=100000, default="0")
                    for i, lab in [
                        ("plastic", "Plastic"),
                        ("foam", "Foam"),
                        ("metal", "Metal"),
                        ("glass", "Glass"),
                        ("paper", "Paper and card"),
                        ("fishing", "Fishing gear"),
                        ("butts", "Cigarette butts"),
                    ]
                ),
            ),
            q(
                "per_100m",
                "calculated",
                "Items per 100 m",
                expression="round((plastic + foam + metal + glass + paper + fishing + butts) / stretch_m * 100, 1)",
            ),
            q("weight_kg", "number", "Total weight", min=0, max=10000, unit="kg"),
            q("photo", "photo", "Photo", personal=False),
        ],
    ),
]

TEMPLATES = {
    key: {
        "key": key,
        "area": area,
        "name": name,
        "summary": summary,
        "based_on": based,
        "schema": {"version": 1, "title": name, "description": summary, "fields": fields},
    }
    for key, area, name, summary, based, fields in _T
}
