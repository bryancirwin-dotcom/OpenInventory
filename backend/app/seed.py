"""Compatibility wrapper — the real demo seeder is app.seed_demo.

Historically this command seeded a small non-DEMO set of sample items
(WID-001 …). All demo data now uses the DEMO- prefix (installers and the
"demo data" option rely on it). Running `python -m app.seed` now creates the
same DEMO- set as `python -m app.seed_demo`.
"""
from .seed_demo import seed, purge

if __name__ == "__main__":
    import sys
    if "--purge" in sys.argv[1:]:
        raise SystemExit(purge())
    raise SystemExit(seed())
