"""Source metadata: URL validation, domain extraction, type labels and quality.

Labels describe what *kind* of site a source is, never whether a claim is
true (SSD v1.1 4.4). Quality is a transparent rule on the label, kept
separate from relevance (an AI judgement) as required by SSD 4.7.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.parse import urlparse

from app.schemas.research import Level, SourceType

DOMAIN_RE = re.compile(r"^(?=.{3,253}$)([a-z0-9-]+\.)+[a-z]{2,}$", re.I)

SCHOLARLY_DOMAINS = (
    "arxiv.org", "doi.org", "dl.acm.org", "ieeexplore.ieee.org", "link.springer.com", "sciencedirect.com",
    "semanticscholar.org", "dblp.org", "aclanthology.org", "nature.com", "openreview.net", "scholar.google.com",
)
NEWS_DOMAINS = (
    "cna.com.tw", "udn.com", "ltn.com.tw", "chinatimes.com", "storm.mg", "twreporter.org", "pts.org.tw",
    "bbc.com", "bbc.co.uk", "reuters.com", "nytimes.com", "theguardian.com", "apnews.com", "nikkei.com",
)
QUALITY: dict[SourceType, Level | None] = {
    "OFFICIAL_INSTITUTION": "HIGH",
    "OFFICIAL_DEPARTMENT": "HIGH",
    "OFFICIAL_LAB_OR_FACULTY": "HIGH",
    "GOVERNMENT": "HIGH",
    "SCHOLARLY": "HIGH",
    "NEWS_OR_MEDIA": "MEDIUM",
    "OTHER": "LOW",
    "USER_PROVIDED": None,  # the user judges their own source
}
_ORDER = {"LOW": 0, "MEDIUM": 1, "HIGH": 2}


def is_http_url(url: str | None) -> bool:
    if not url:
        return False
    parsed = urlparse(url.strip())
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def domain_of(url: str | None, title: str | None = None) -> str | None:
    """Prefer the title when it is a bare domain.

    Gemini grounding returns redirect URLs (vertexaisearch.cloud.google.com)
    with the original site's domain in the title.
    """
    if title and DOMAIN_RE.match(title.strip()):
        return title.strip().lower()
    if url and is_http_url(url):
        host = (urlparse(url).hostname or "").lower()
        if host and "vertexaisearch.cloud.google.com" not in host:
            return host.removeprefix("www.")
    return None


def parse_published(value: str | None) -> str | None:
    """Keep a provider-reported publication date only if it parses as a date."""
    if not value or not isinstance(value, str):
        return None
    text = value.strip()
    for parse in (
        lambda t: datetime.fromisoformat(t.replace("Z", "+00:00")),
        lambda t: parsedate_to_datetime(t),  # RFC 2822, e.g. "Mon, 01 Dec 2026 10:00:00 GMT"
    ):
        try:
            dt = parse(text)
        except (ValueError, TypeError, IndexError):
            continue
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.isoformat(timespec="seconds")
    return None


def _matches(domain: str, suffixes: tuple[str, ...]) -> bool:
    return any(domain == s or domain.endswith("." + s) for s in suffixes)


def institution_of(domain: str | None) -> str | None:
    """Registrable domain of an academic site: ncku.edu.tw, mit.edu, ox.ac.uk.
    None when the domain is not academic."""
    if not domain:
        return None
    labels = domain.lower().removeprefix("www.").split(".")
    if len(labels) >= 3 and labels[-2] in ("edu", "ac") and len(labels[-1]) == 2:
        return ".".join(labels[-3:])
    if len(labels) >= 2 and labels[-1] == "edu":
        return ".".join(labels[-2:])
    return None


def is_other_institution(domain: str | None, official_domain: str | None) -> bool:
    """A different school's website than the alternative's own (found by
    benchmark B3: a 中央大學 page cited as evidence for 成功大學)."""
    mine, theirs = institution_of(official_domain), institution_of(domain)
    return mine is not None and theirs is not None and mine != theirs


def classify(domain: str | None, official_domain: str | None = None) -> SourceType:
    if not domain:
        return "OTHER"
    d = domain.lower().removeprefix("www.")
    if official_domain and (d == official_domain or d.endswith("." + official_domain)):
        return "OFFICIAL_INSTITUTION"
    if is_other_institution(d, official_domain):
        return "OTHER"  # another school's site is not official for this alternative
    labels = d.split(".")
    if "gov" in labels or "gob" in labels or d.endswith(".gov"):
        return "GOVERNMENT"
    if _matches(d, SCHOLARLY_DOMAINS):
        return "SCHOLARLY"
    # .edu, .edu.tw, .ac.uk, .ac.jp ... are institutional sites. We cannot tell
    # department or lab pages apart reliably from a domain, so we do not claim to.
    if "edu" in labels or (len(labels) >= 3 and labels[-2] == "ac"):
        return "OFFICIAL_INSTITUTION"
    if _matches(d, NEWS_DOMAINS):
        return "NEWS_OR_MEDIA"
    return "OTHER"


def quality(source_type: SourceType) -> Level | None:
    return QUALITY[source_type]


def best_quality(levels: list[Level | None]) -> Level | None:
    known = [lv for lv in levels if lv is not None]
    return max(known, key=lambda lv: _ORDER[lv]) if known else None
