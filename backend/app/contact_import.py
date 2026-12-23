"""Fetch a vendor's website and extract contact details.

SSRF-hardened: only public http(s) hosts are fetched, redirects are validated
one hop at a time, and response size/page count are bounded.
"""

import html as html_lib
import ipaddress
import json
import re
import socket
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse, unquote

import httpx

MAX_BYTES = 1_500_000
MAX_PAGES = 3
MAX_REDIRECTS = 3
TIMEOUT = httpx.Timeout(12.0, connect=6.0)
HEADERS = {"User-Agent": "OpenInventory/0.5.3 (contact import)"}

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
PHONE_US_RE = re.compile(r"(?<!\w)(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]\d{3}[-.\s]\d{4}(?!\d)")
PHONE_INT_RE = re.compile(r"(?<!\w)\+\d[\d\s().\-]{7,}\d(?!\w)")
CONTACT_NAME_RE = re.compile(
    r"\b(?:contact(?:\s+name)?|attn)\s*[:\-]\s*([A-Z][A-Za-z.'\-]+(?:\s+[A-Z][A-Za-z.'\-]+){0,2})",
    re.I,
)
CONTACT_LINK_RE = re.compile(r"contact|about|location|reach-us|get-in-touch", re.I)


def normalize_url(raw: str) -> str:
    url = (raw or "").strip()
    if not url:
        raise ValueError("Enter a vendor website URL")
    if "://" not in url:
        url = "https://" + url
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("Enter a valid http(s) website URL")
    if parsed.username or parsed.password:
        raise ValueError("Website URL must not contain credentials")
    return url


def assert_safe_url(url: str) -> None:
    """Reject non-http(s) URLs and hosts that resolve to non-public IPs."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("Only http(s) websites can be imported")
    if parsed.username or parsed.password:
        raise ValueError("Website URL must not contain credentials")
    hostname = parsed.hostname.rstrip(".")
    if hostname.lower() in ("localhost",) or hostname.endswith(".localhost"):
        raise ValueError("Cannot import from a local/private address")
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        infos = socket.getaddrinfo(hostname, port, proto=socket.IPPROTO_TCP)
    except (socket.gaierror, UnicodeError) as exc:
        raise ValueError(f"Could not resolve website host: {hostname}") from exc
    if not infos:
        raise ValueError(f"Could not resolve website host: {hostname}")
    for info in infos:
        raw_ip = info[4][0]
        try:
            ip = ipaddress.ip_address(raw_ip)
        except ValueError:
            raise ValueError(f"Could not verify website address: {hostname}")
        if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        if not ip.is_global:
            raise ValueError("Cannot import from a local/private network address")


class _ContactParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.mailtos: list[str] = []
        self.tels: list[str] = []
        self.json_ld: list[str] = []
        self.addresses: list[str] = []
        self.links: list[tuple[str, str]] = []
        self.text: list[str] = []
        self._in_script = False
        self._in_address = False
        self._script_type = ""
        self._script_parts: list[str] = []
        self._address_parts: list[str] = []
        self._link_href = ""
        self._link_text: list[str] = []

    def handle_starttag(self, tag, attrs):
        attr = dict(attrs)
        if tag == "a":
            self._link_href = attr.get("href") or ""
            self._link_text = []
        elif tag == "script":
            self._script_type = (attr.get("type") or "").lower()
            self._in_script = "ld+json" in self._script_type
            self._script_parts = []
        elif tag == "address":
            self._in_address = True
            self._address_parts = []
        elif tag in ("br", "p", "div", "li", "td", "tr"):
            self.text.append(" ")

    def handle_endtag(self, tag):
        if tag == "a":
            href = self._link_href.strip()
            label = " ".join(self._link_text).strip()
            if href:
                self.links.append((href, label))
                low = href.lower()
                if low.startswith("mailto:"):
                    self.mailtos.append(html_lib.unescape(unquote(href[7:].split("?")[0].strip())))
                elif low.startswith("tel:"):
                    self.tels.append(html_lib.unescape(href[4:].strip()))
            self._link_href = ""
            self._link_text = []
        elif tag == "script" and self._in_script:
            self.json_ld.append("".join(self._script_parts))
            self._in_script = False
            self._script_parts = []
        elif tag == "address" and self._in_address:
            addr = _clean_ws(" ".join(self._address_parts))
            if addr:
                self.addresses.append(addr)
            self._in_address = False
            self._address_parts = []
        elif tag in ("br", "p", "div", "li", "td", "tr"):
            self.text.append(" ")

    def handle_data(self, data):
        if self._in_script:
            self._script_parts.append(data)
        elif self._in_address:
            self._address_parts.append(data)
        else:
            self.text.append(data)
        if self._link_href and not self._in_script:
            self._link_text.append(data)


def _clean_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "").replace("\xa0", " ")).strip()


def _json_ld_objects(raw: str) -> list[dict]:
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return []
    if isinstance(data, dict):
        items = data.get("@graph", [])
        return [data] + ([x for x in items if isinstance(x, dict)] if isinstance(items, list) else [])
    if isinstance(data, list):
        return [x for x in data if isinstance(x, dict)]
    return []


def _format_postal_address(addr) -> str:
    if isinstance(addr, str):
        return _clean_ws(addr)
    if not isinstance(addr, dict):
        return ""
    locality = _clean_ws(str(addr.get("addressLocality") or ""))
    region = _clean_ws(str(addr.get("addressRegion") or ""))
    postal = _clean_ws(str(addr.get("postalCode") or ""))
    city_line = ", ".join(p for p in [locality, " ".join(x for x in (region, postal) if x)] if p)
    parts = [
        _clean_ws(str(addr.get("streetAddress") or "")),
        city_line,
        _clean_ws(str(addr.get("addressCountry") or "")),
    ]
    return ", ".join(p for p in parts if p)


def _extract_emails(parser: _ContactParser) -> list[str]:
    found: list[str] = []
    for candidate in parser.mailtos + EMAIL_RE.findall(" ".join(parser.text)):
        email = candidate.strip().strip(".,;:()<>\"'")
        if not email or "@" not in email:
            continue
        low = email.lower()
        if low.endswith((".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg")):
            continue
        if email not in found:
            found.append(email)
    # Prefer a real contact address over noreply / marketing / example placeholders.
    preferred = [e for e in found if not re.search(r"noreply|no-reply|donotreply|example\.(com|org|net)", e, re.I)]
    return preferred or found


def _extract_phones(parser: _ContactParser) -> list[str]:
    found: list[str] = []
    for candidate in parser.tels + PHONE_US_RE.findall(" ".join(parser.text)) + PHONE_INT_RE.findall(" ".join(parser.text)):
        phone = _clean_ws(candidate.strip(".,;:()<>\"'"))
        digits = re.sub(r"\D", "", phone)
        if len(digits) < 7 or len(digits) > 18:
            continue
        if phone not in found:
            found.append(phone)
    return found


def extract_contact_info(html_text: str) -> dict:
    """Extract contact/email/phone/address from a single HTML page."""
    parser = _ContactParser()
    try:
        parser.feed(html_text or "")
        parser.close()
    except Exception:
        pass
    text = " ".join(parser.text)

    contact = ""
    email = ""
    phone = ""
    address = ""

    for blob in parser.json_ld:
        for obj in _json_ld_objects(blob):
            if not address:
                if isinstance(obj.get("address"), (str, dict)):
                    address = _format_postal_address(obj["address"])
            if not phone and obj.get("telephone"):
                phone = _clean_ws(str(obj["telephone"]))
            if not email and obj.get("email"):
                email = _clean_ws(str(obj["email"]))
            cps = obj.get("contactPoint")
            if isinstance(cps, dict):
                cps = [cps]
            for cp in cps if isinstance(cps, list) else []:
                if not isinstance(cp, dict):
                    continue
                if not contact and cp.get("name") and re.search(r"[A-Za-z]{2,}", str(cp["name"])):
                    contact = _clean_ws(str(cp["name"]))
                if not email and cp.get("email"):
                    email = _clean_ws(str(cp["email"]))
                if not phone and cp.get("telephone"):
                    phone = _clean_ws(str(cp["telephone"]))

    emails = _extract_emails(parser)
    phones = _extract_phones(parser)
    email = email.split("?")[0].strip() if email else (emails[0] if emails else "")
    phone = phone or (phones[0] if phones else "")
    address = address or (parser.addresses[0] if parser.addresses else "")
    if not contact:
        m = CONTACT_NAME_RE.search(text)
        if m:
            contact = _clean_ws(m.group(1))

    candidate_links = []
    for href, label in parser.links:
        if CONTACT_LINK_RE.search(f"{href} {label}"):
            candidate_links.append(href)
    return {
        "contact": contact[:200],
        "email": email[:200],
        "phone": phone[:80],
        "address": address[:500],
        "candidate_links": candidate_links,
    }


def _fetch_page(client: httpx.Client, start_url: str) -> tuple[str, str]:
    url = normalize_url(start_url)
    for _ in range(MAX_REDIRECTS + 1):
        assert_safe_url(url)
        try:
            resp = client.get(url, follow_redirects=False)
        except httpx.HTTPError as exc:
            raise ValueError(f"Could not fetch website: {exc.__class__.__name__}") from exc
        if resp.is_redirect and resp.headers.get("location"):
            url = urljoin(url, resp.headers["location"])
            continue
        if resp.status_code >= 400:
            raise ValueError(f"Website returned HTTP {resp.status_code}")
        ctype = (resp.headers.get("content-type") or "").lower()
        if "html" not in ctype and "text/plain" not in ctype:
            raise ValueError("Website did not return an HTML page")
        chunks, total = [], 0
        for chunk in resp.iter_bytes():
            total += len(chunk)
            if total > MAX_BYTES:
                break
            chunks.append(chunk)
        encoding = resp.encoding or "utf-8"
        return "".join(c.decode(encoding, errors="replace") for c in chunks), str(resp.url)
    raise ValueError("Too many redirects on website")


def import_contact_info(website: str) -> dict:
    """Fetch a vendor website (plus up to 2 contact/about pages) and return contact info."""
    start = normalize_url(website)
    assert_safe_url(start)
    host = urlparse(start).hostname.lower()
    merged = {"contact": "", "email": "", "phone": "", "address": ""}
    urls = [start]
    checked = 0

    with httpx.Client(timeout=TIMEOUT, headers=HEADERS, follow_redirects=False) as client:
        while urls and checked < MAX_PAGES:
            url = urls.pop(0)
            try:
                body, final_url = _fetch_page(client, url)
            except ValueError:
                if checked == 0:
                    raise
                continue
            checked += 1
            found = extract_contact_info(body)
            for key in merged:
                if not merged[key] and found.get(key):
                    merged[key] = found[key]
            if merged["email"] and merged["phone"] and merged["address"]:
                break
            # Only follow contact/about links on the same host (SSRF safety).
            if checked == 1:
                base = final_url
                for href in found.get("candidate_links", []):
                    candidate = urljoin(base, href)
                    parsed = urlparse(candidate)
                    if parsed.scheme in ("http", "https") and parsed.hostname and parsed.hostname.lower() == host:
                        if candidate not in urls and candidate != start:
                            urls.append(candidate)
                    if len(urls) >= 2:
                        break

    merged["pages_checked"] = checked
    return merged
