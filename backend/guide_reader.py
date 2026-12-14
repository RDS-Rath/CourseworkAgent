"""Render a verified original guide as a small, safe HTML fragment."""
import html
import re
import unicodedata
from html.parser import HTMLParser

MAX_GUIDE_BYTES = 256 * 1024
HTML_EXTENSIONS = frozenset({"html", "htm"})

# Structural and formatting elements only. Interactive elements, links, media,
# scripts, embedded content and user-supplied identities/URLs are never copied.
SAFE_TAGS = frozenset(
    "address article aside b blockquote br caption cite code col colgroup dd del details div dl dt em"
    " figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i ins kbd li main mark nav ol p pre"
    " q s samp section small span strong sub summary sup table tbody td tfoot th thead time tr u ul var wbr".split()
)
VOID_TAGS = frozenset({"br", "col", "hr", "wbr"})
BLOCK_CONTENT_TAGS = frozenset(
    "head script style template title iframe frameset frame object embed svg math canvas audio video"
    " button select textarea".split()
)
DROP_TAGS = frozenset(
    "img picture source track input meta link base param area".split()
)

TABLE_ATTR_TAGS = frozenset({"table", "thead", "tbody", "tfoot", "tr", "td", "th", "col", "colgroup", "caption"})
ALIGN_VALUES = frozenset({"left", "right", "center", "justify"})
VALIGN_VALUES = frozenset({"top", "middle", "bottom", "baseline"})
SCOPE_VALUES = frozenset({"row", "col", "rowgroup", "colgroup"})

SAFE_STYLE_PROPERTIES = frozenset(
    "color background background-color font font-family font-size font-style font-weight line-height text-align"
    " text-decoration text-decoration-color text-decoration-line text-decoration-style text-transform"
    " letter-spacing white-space vertical-align border border-width border-style border-color border-collapse"
    " border-spacing padding padding-top padding-right padding-bottom padding-left margin margin-top"
    " margin-right margin-bottom margin-left width height max-width min-width max-height min-height".split()
)
_STYLE_VALUE = re.compile(r"^[A-Za-z0-9#%,.\s()'\"+/_-]{1,300}$")
_STYLE_FORBIDDEN = re.compile(r"url|expression|javascript|vbscript|@import|behavior|binding|image-set|attr\s*\(", re.I)
_LINE_END = re.compile(r"\r\n|\r|\n")

# Close the common optional end tags when the next sibling starts. The output is
# small and explicit even for lightly malformed course handout HTML.
IMPLIED_CLOSE = {
    "p": frozenset(
        "address article aside blockquote details div dl fieldset figure footer h1 h2 h3 h4 h5 h6"
        " header hr main nav ol p pre section table ul".split()
    ),
    "li": frozenset({"li"}),
    "dt": frozenset({"dt", "dd"}),
    "dd": frozenset({"dt", "dd"}),
    "tr": frozenset({"tr"}),
    "td": frozenset({"td", "th"}),
    "th": frozenset({"td", "th"}),
    "thead": frozenset({"tbody", "tfoot"}),
    "tbody": frozenset({"tbody", "tfoot"}),
}


def _extension(filename):
    return filename.rsplit(".", 1)[-1].lower() if "." in filename else ""


def decode_guide(filename, content):
    if not isinstance(filename, str) or not isinstance(content, (bytes, bytearray)):
        raise ValueError("guide must be a filename and bytes")
    if len(content) > MAX_GUIDE_BYTES:
        raise ValueError("guide is too large")
    try:
        text = bytes(content).decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ValueError("guide is not valid UTF-8 text") from error
    if any(unicodedata.category(c) == "Cc" and c not in "\t\r\n" for c in text):
        raise ValueError("guide contains binary or control characters")
    if not text.strip():
        raise ValueError("guide contains no text")
    return text


def clean_style(value):
    """Keep bounded presentation declarations; discard executable or loading CSS."""
    kept = []
    for declaration in value.split(";"):
        if ":" not in declaration:
            continue
        prop, raw = declaration.split(":", 1)
        prop = prop.strip().lower()
        raw = " ".join(raw.strip().split())
        raw = re.sub(r"\s*!important\s*$", "", raw, flags=re.I)
        if prop not in SAFE_STYLE_PROPERTIES or not raw or len(raw) > 300:
            continue
        if not _STYLE_VALUE.fullmatch(raw) or _STYLE_FORBIDDEN.search(raw):
            continue
        kept.append(f"{prop}:{raw}")
    return ";".join(kept)


def _number(value, maximum, minimum=1):
    if not value.isdigit() or not minimum <= int(value) <= maximum:
        return ""
    return str(int(value))


def _dimension(value):
    if not re.fullmatch(r"\d+(?:\.\d+)?%?", value):
        return ""
    amount = float(value.rstrip("%"))
    if (value.endswith("%") and amount <= 100) or (not value.endswith("%") and amount <= 5000):
        return value
    return ""


def clean_attrs(tag, attrs):
    if tag not in TABLE_ATTR_TAGS:
        allowed = {}
    else:
        allowed = {k.lower(): (v or "").strip().lower() for k, v in attrs}
    out = []
    if "colspan" in allowed and tag in {"td", "th"}:
        value = _number(allowed["colspan"], 100)
        if value:
            out.append(("colspan", value))
    if "rowspan" in allowed and tag in {"td", "th"}:
        value = _number(allowed["rowspan"], 1000, 0)
        if value:
            out.append(("rowspan", value))
    if "align" in allowed and allowed["align"] in ALIGN_VALUES:
        out.append(("align", allowed["align"]))
    if "valign" in allowed and allowed["valign"] in VALIGN_VALUES:
        out.append(("valign", allowed["valign"]))
    if tag == "th" and allowed.get("scope") in SCOPE_VALUES:
        out.append(("scope", allowed["scope"]))
    for name in ("width", "border", "cellpadding", "cellspacing"):
        if name in allowed:
            value = _dimension(allowed[name]) if name == "width" else _number(allowed[name], 100, 0)
            if value:
                out.append((name, value))
    original_style = next((v or "" for k, v in attrs if k.lower() == "style"), "")
    style = clean_style(original_style)
    if style:
        out.append(("style", style))
    return "".join(f' {name}="{html.escape(value, quote=True)}"' for name, value in out)


def _line_parts(data):
    parts = []
    start = 0
    for match in _LINE_END.finditer(data):
        end = match.end()
        parts.append(data[start:end])
        start = end
    if start < len(data):
        parts.append(data[start:])
    return parts


def plain_text_fragment(text):
    """Preserve a plain-text or Markdown original line-for-line."""
    spans = []
    line = 1
    for part in _line_parts(text) or [text]:
        spans.append(f'<span data-line="{line}">{html.escape(part, quote=False)}</span>')
        if _LINE_END.fullmatch(part[-2:] if part.endswith("\r\n") else part[-1:]):
            line += 1
    return '<pre class="guide-plain">' + "".join(spans) + "</pre>"


class GuideHTMLParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
        self.stack = []
        self.blocked = {}

    def _is_blocked(self):
        return bool(self.blocked)

    def _close_top(self):
        if self.stack:
            self.out.append(f"</{self.stack.pop()}>")

    def _close_implied(self, tag):
        while self.stack and tag in IMPLIED_CLOSE.get(self.stack[-1], frozenset()):
            self._close_top()

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag == "body":
            self.blocked.pop("head", None)
        if tag in BLOCK_CONTENT_TAGS:
            self.blocked[tag] = self.blocked.get(tag, 0) + 1
            return
        if self._is_blocked() or tag in DROP_TAGS:
            return
        if tag not in SAFE_TAGS:
            return
        self._close_implied(tag)
        rendered = f"<{tag}{clean_attrs(tag, attrs)}>"
        self.out.append(rendered)
        if tag not in VOID_TAGS:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        tag = tag.lower()
        if self._is_blocked() or tag in DROP_TAGS or tag in BLOCK_CONTENT_TAGS or tag not in SAFE_TAGS:
            return
        self._close_implied(tag)
        self.out.append(f"<{tag}{clean_attrs(tag, attrs)}>")
        if tag not in VOID_TAGS:
            self.out.append(f"</{tag}>")

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in BLOCK_CONTENT_TAGS:
            depth = self.blocked.get(tag, 0)
            if depth > 1:
                self.blocked[tag] = depth - 1
            else:
                self.blocked.pop(tag, None)
            return
        if self._is_blocked() or tag not in SAFE_TAGS or tag in VOID_TAGS or tag not in self.stack:
            return
        while self.stack:
            open_tag = self.stack.pop()
            self.out.append(f"</{open_tag}>")
            if open_tag == tag:
                break

    def handle_data(self, data):
        if self._is_blocked() or not data:
            return
        line, _column = self.getpos()
        for part in _line_parts(data):
            escaped = html.escape(part, quote=False)
            if part.strip():
                self.out.append(f'<span data-line="{line}">{escaped}</span>')
            else:
                self.out.append(escaped)
            ending = part[-2:] if part.endswith("\r\n") else part[-1:]
            if _LINE_END.fullmatch(ending):
                line += 1

    def close(self):
        super().close()
        while self.stack:
            self._close_top()

    def fragment(self):
        return "".join(self.out)


def sanitize_html(text):
    parser = GuideHTMLParser()
    parser.feed(text)
    parser.close()
    return parser.fragment()


def render_guide(filename, content):
    """Return a safe fragment for the verified original bytes.

    HTML keeps its safe document structure and inline presentation. Text and
    Markdown are represented as plain text because they have no HTML structure.
    """
    text = decode_guide(filename, content)
    if _extension(filename) in HTML_EXTENSIONS:
        return sanitize_html(text)
    return plain_text_fragment(text)
