import os
from pathlib import Path

import pytest

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(autouse=True)
def _espn_days_in_tmp(tmp_path, monkeypatch):
    """Keep what service saves on disk (finished ESPN days, last good and final Sleeper answers) out of the real data dir,
    and start every test with none."""
    from app.lockin import service
    from nba_fantasy_shared.storage.json_store import JsonStore

    monkeypatch.setattr(service, "DATA_STORE", JsonStore(tmp_path))
    monkeypatch.setattr(service, "_days", None)
    monkeypatch.setattr(service, "_final", {})
    monkeypatch.setattr(service, "_picks", {})
    monkeypatch.setattr(service, "_starts", {})


@pytest.fixture(scope="session")
def fixtures_dir() -> Path:
    """The captured-API fixtures directory."""
    return FIXTURES


ADMIN = "admin@test.local"
os.environ["ADMIN_EMAILS"] = ADMIN
os.environ.pop("RESEND_API_KEY", None)
os.environ["ROSTER_SEASON"] = "2026-27"   # the fixtures' season (config works it out from the date otherwise)


def sign_in(client, email: str = ADMIN) -> dict:
    """Sign `client` in as `email` through the real verify route (the login token comes straight from the accounts store,
    standing in for the email); returns /auth/me."""
    state = client.app.state.app_state
    r = client.post("/api/auth/verify", json={"token": state.accounts.request_login(email, None)})
    assert r.status_code == 200, r.text
    return r.json()
