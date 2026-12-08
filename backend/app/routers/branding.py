"""Custom branding: a user-uploaded logo, stored on the data volume.

The package ships only the default assets/logo.png. A user's logo is stored
under the configured data directory (/data/branding in Docker, or the SQLite
file's directory in development) and served from this router. It is never
baked into the image.

Serving safety: the logo is the user's own asset, but SVG is XML and can
carry active content, so SVG uploads are rejected when they contain any
active-content marker, and all logo responses are served with
`Content-Security-Policy: script-src 'none'` and `X-Content-Type-Options: nosniff`.
"""
import os
import time
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from ..database import get_db, DATABASE_URL
from .. import settings_store

router = APIRouter(prefix="/api/settings/branding", tags=["branding"])

MAX_BYTES = 2 * 1024 * 1024  # 2 MB
_EXT_BY_SNIFF = {".png": b"\x89PNG\r\n\x1a\n", ".jpg": b"\xff\xd8\xff"}


def _branding_dir() -> str:
    # Prefer the directory that holds the database (always the configured
    # data directory — /data/branding in Docker, alongside the DB in dev).
    candidates: list[str] = []
    try:
        from sqlalchemy.engine import make_url
        db_path = make_url(DATABASE_URL).database
        if db_path and db_path != ":memory:":
            candidates.append(os.path.dirname(os.path.abspath(db_path)))
    except Exception:
        pass
    candidates.append("/data")  # Docker volume fallback
    for base in candidates:
        try:
            d = os.path.join(base, "branding")
            os.makedirs(d, exist_ok=True)
            probe = os.path.join(d, ".write-test")
            with open(probe, "w", encoding="utf-8") as f:
                f.write("ok")
            os.remove(probe)
            return d
        except OSError:
            continue
    raise HTTPException(400, "No writable data directory for the logo (tried the database directory and /data)")


def _saved_ext() -> str | None:
    try:
        d = _branding_dir()
    except HTTPException:
        return None
    for ext in (".png", ".jpg", ".jpeg", ".svg"):
        if os.path.isfile(os.path.join(d, f"logo{ext}")):
            return ext
    return None


def custom_logo_path(allowed_exts: tuple[str, ...] = (".png", ".jpg", ".jpeg", ".svg")) -> str | None:
    """Absolute path to the stored logo, or None. Used by the PDF letterhead."""
    try:
        d = _branding_dir()
    except HTTPException:
        return None
    for ext in allowed_exts:
        p = os.path.join(d, f"logo{ext}")
        if os.path.isfile(p):
            return p
    return None


def _logo_url(db) -> str:
    version = settings_store.get(db, "branding_logo_version", "0")
    return f"/api/settings/branding/logo?v={version}"


def _sniff(data: bytes) -> str | None:
    for ext, magic in _EXT_BY_SNIFF.items():
        if data[: len(magic)] == magic:
            return ext
    if b"<svg" in data[:2048].lower() or (data.lstrip()[:6] in (b"<?xml", b"<!DOCT") and b"<svg" in data.lower()):
        return ".svg"
    return None


def _svg_ok(data: bytes) -> bool:
    import re
    lowered = data.lower()
    collapsed = re.sub(rb"\s+", b" ", lowered)
    banned = (b"<script", b"javascript:", b"onload=", b"onerror=", b"onclick=",
              b"onfocus=", b"onmouseover=", b"onsubmit=", b"onbegin=",
              b"<foreignobject", b"<iframe", b"<embed", b"<object")
    if not b"<svg" in lowered:
        return False
    if any(bad in collapsed for bad in banned):
        return False
    # external/data references are banned; internal #refs are allowed
    if re.search(rb'(?:xlink:)?href\s*=\s*["\']\s*(https?:|//|data:)', collapsed):
        return False
    return True


def _save_logo(db: Session, data: bytes) -> dict:
    ext = _sniff(data)
    if ext is None:
        raise HTTPException(400, "That file is not a PNG, JPEG or SVG image")
    if ext == ".svg" and not _svg_ok(data):
        raise HTTPException(400, "That SVG contains active content (script/foreignObject/event handlers) and was rejected")
    if len(data) > MAX_BYTES:
        raise HTTPException(400, f"Logo is too large ({len(data) // (1024 * 1024) + 1} MB > 2 MB limit)")
    if len(data) < 32:
        raise HTTPException(400, "That file is suspiciously small for an image")
    d = _branding_dir()
    for old in (".png", ".jpg", ".jpeg", ".svg"):
        try:
            os.remove(os.path.join(d, f"logo{old}"))
        except OSError:
            pass
    with open(os.path.join(d, f"logo{ext}"), "wb") as f:
        f.write(data)
    settings_store.set_value(db, "branding_logo_version", str(int(time.time())))
    db.commit()
    return _read_branding(db)


def _read_branding(db: Session) -> dict:
    ext = _saved_ext()
    if not ext:
        return {"custom": False, "type": None, "url": ""}
    version = settings_store.get(db, "branding_logo_version", "1")
    return {"custom": True, "type": ext.lstrip("."), "url": f"/api/settings/branding/logo?v={version}"}


@router.get("")
def get_branding(db: Session = Depends(get_db)):
    return _read_branding(db)


@router.get("/logo")
def serve_logo(db: Session = Depends(get_db)):
    ext = _saved_ext()
    if not ext:
        raise HTTPException(404, "No custom logo configured")
    path = os.path.join(_branding_dir(), f"logo{ext}")
    media = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml"}[ext]
    return FileResponse(path, media_type=media, headers={
        "Content-Security-Policy": "script-src 'none'; object-src 'none'; base-uri 'none'",
        "X-Content-Type-Options": "nosniff",
        # no-store: a changed logo should show up immediately
        "Cache-Control": "no-store",
    })


@router.post("/logo")
async def upload_logo(file: UploadFile = File(...), db: Session = Depends(get_db)):
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(400, f"Logo is too large (> 2 MB limit)")
    return _save_logo(db, data)


@router.post("/logo-from-url")
def logo_from_url(payload: dict, db: Session = Depends(get_db)):
    url = str(payload.get("url") or "").strip()
    if not (url.startswith("http://") or url.startswith("https://")):
        raise HTTPException(400, "url must be http:// or https://")
    import httpx
    try:
        r = httpx.get(url, timeout=15.0, follow_redirects=True, headers={"User-Agent": "OpenInventory/1.0"})
        r.raise_for_status()
    except httpx.HTTPStatusError as exc:
        raise HTTPException(400, f"The URL returned HTTP {exc.response.status_code}")
    except Exception as exc:
        raise HTTPException(400, f"Failed to fetch that URL: {exc}")
    data = r.content
    if len(data) > MAX_BYTES:
        raise HTTPException(400, "That URL points to an image over the 2 MB limit")
    return _save_logo(db, data)


@router.delete("/logo")
def delete_logo(db: Session = Depends(get_db)):
    d = _branding_dir()
    removed = False
    for ext in (".png", ".jpg", ".jpeg", ".svg"):
        p = os.path.join(d, f"logo{ext}")
        if os.path.isfile(p):
            os.remove(p)
            removed = True
    settings_store.set_value(db, "branding_logo_version", str(int(time.time())))
    db.commit()
    return {"ok": True, "custom": False, "removed": removed}
