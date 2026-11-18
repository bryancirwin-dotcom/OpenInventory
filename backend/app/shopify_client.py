"""Shopify Admin API client — token exchange, locations, products, inventory.

Env vars expected:
  SHOPIFY_SHOP           e.g. 1ubskr-g1.myshopify.com (required)
  SHOPIFY_CLIENT_ID      client id from the custom app
  SHOPIFY_CLIENT_SECRET  client secret from the custom app
  SHOPIFY_ACCESS_TOKEN   optional pre-fetched token (refresh requires client id/secret)
  SHOPIFY_API_VERSION    optional, defaults to 2025-10
"""
import os
import time
import httpx

SHOP = os.environ.get("SHOPIFY_SHOP", "").strip()
CLIENT_ID = os.environ.get("SHOPIFY_CLIENT_ID", "").strip()
CLIENT_SECRET = os.environ.get("SHOPIFY_CLIENT_SECRET", "").strip()
ACCESS_TOKEN = os.environ.get("SHOPIFY_ACCESS_TOKEN", "").strip()
API_VERSION = os.environ.get("SHOPIFY_API_VERSION", "2025-10").strip()

_token_cache = {"token": None, "expires_at": 0.0}
_timeout = httpx.Timeout(30.0, connect=10.0)
_headers = {"User-Agent": "OpenInventory/0.1", "Content-Type": "application/json"}


def _client() -> httpx.Client:
    return httpx.Client(timeout=_timeout, headers=_headers)


def _base_url() -> str:
    return f"https://{SHOP}/admin/api/{API_VERSION}"


def is_configured() -> bool:
    return bool(SHOP and ((CLIENT_ID and CLIENT_SECRET) or ACCESS_TOKEN))


def _fetch_token():
    with _client() as c:
        r = c.post(f"https://{SHOP}/admin/oauth/access_token",
                   headers={"Content-Type": "application/x-www-form-urlencoded"},
                   auth=(CLIENT_ID, CLIENT_SECRET),
                   content="grant_type=client_credentials")
        r.raise_for_status()
        body = r.json()
    token = body.get("access_token")
    if not token:
        raise RuntimeError("Shopify did not return an access_token")
    expires_in = int(body.get("expires_in", 86399) or 86399)
    return token, time.time() + expires_in - 120


def get_token() -> str:
    if ACCESS_TOKEN and not (CLIENT_ID and CLIENT_SECRET):
        return ACCESS_TOKEN
    now = time.time()
    if _token_cache["token"] and _token_cache["expires_at"] > now:
        return _token_cache["token"]
    token, expires_at = _fetch_token()
    _token_cache["token"] = token
    _token_cache["expires_at"] = expires_at
    return token


def api(method: str, path: str, params: dict | None = None, json_body=None) -> httpx.Response:
    with _client() as c:
        r = c.request(method, f"{_base_url()}/{path.lstrip('/')}",
                      headers={"X-Shopify-Access-Token": get_token()},
                      params=params, json=json_body)
        if r.status_code == 401 and CLIENT_ID and CLIENT_SECRET:
            _token_cache["token"] = None
            _token_cache["expires_at"] = 0.0
            r = c.request(method, f"{_base_url()}/{path.lstrip('/')}",
                          headers={"X-Shopify-Access-Token": get_token()},
                          params=params, json=json_body)
        r.raise_for_status()
        return r


def _paginate(path: str, params: dict, key: str) -> list:
    out: list = []
    url = f"{_base_url()}/{path.lstrip('/')}"
    first = True
    with _client() as c:
        while True:
            r = c.get(url if not first else url,
                      headers={"X-Shopify-Access-Token": get_token()},
                      params=params if first else None)
            if r.status_code == 401 and CLIENT_ID and CLIENT_SECRET:
                _token_cache["token"] = None
                _token_cache["expires_at"] = 0.0
                r = c.get(url, headers={"X-Shopify-Access-Token": get_token()},
                          params=params if first else None)
            r.raise_for_status()
            body = r.json()
            out.extend(body.get(key, []))
            link = r.headers.get("Link", "")
            next_url = None
            for part in link.split(","):
                if 'rel="next"' in part:
                    nxt = part[part.find("<") + 1: part.find(">")].strip()
                    if nxt:
                        next_url = nxt
                    break
            if not next_url:
                break
            url = next_url
            first = False
            params = None
    return out


def list_locations() -> list:
    return api("GET", "locations.json").json().get("locations", [])


def list_products(fields: str = "id,title,handle,status,vendor,product_type,tags,variants,images") -> list:
    return _paginate("products.json", {"limit": 250, "fields": fields}, "products")


def get_inventory_levels(location_ids: list[int]) -> list:
    if not location_ids:
        return []
    return _paginate("inventory_levels.json",
                     {"location_ids": ",".join(str(x) for x in location_ids), "limit": 250},
                     "inventory_levels")


def get_inventory_levels_for_items(inventory_item_ids: list[int]) -> list:
    if not inventory_item_ids:
        return []
    return _paginate("inventory_levels.json",
                     {"inventory_item_ids": ",".join(str(x) for x in inventory_item_ids), "limit": 250},
                     "inventory_levels")
