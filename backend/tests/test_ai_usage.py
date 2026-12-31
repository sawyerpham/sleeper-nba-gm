from datetime import datetime, timezone

import pytest
import requests
from fastapi.testclient import TestClient

from app import ai

from .conftest import sign_in
from .test_accounts import app  # noqa: F401

OFF_PEAK = datetime(2026, 12, 2, 18, 0, tzinfo=timezone.utc)
PEAK = datetime(2026, 12, 2, 2, 0, tzinfo=timezone.utc)
WEEKEND = datetime(2026, 12, 5, 2, 0, tzinfo=timezone.utc)


class Reply:
    def __init__(self, body, status=200):
        self.body, self.status = body, status

    def raise_for_status(self):
        if self.status >= 400:
            raise requests.HTTPError(str(self.status))

    def json(self):
        return self.body


@pytest.fixture
def deepseek(app, monkeypatch):  # noqa: F811
    monkeypatch.setenv("DEEPSEEK_API_KEY", "test-key")
    monkeypatch.delenv("DEEPSEEK_MODEL", raising=False)
    monkeypatch.setattr(ai, "recorder", app.state.app_state.accounts.log_ai_call)
    monkeypatch.setattr(ai, "_balance", None)
    return app


def test_cost_doubles_at_peak_and_is_unknown_for_an_unlisted_model():
    assert ai.cost_of("deepseek-flash", 1_000_000, 1_000_000, 1_000_000, OFF_PEAK) == pytest.approx(0.753)
    assert ai.cost_of("deepseek-flash", 0, 1_000_000, 0, PEAK) == pytest.approx(0.30)
    assert ai.cost_of("deepseek-flash", 0, 1_000_000, 0, WEEKEND) == pytest.approx(0.15)
    assert ai.cost_of("something-new", 1, 1, 1, OFF_PEAK) is None


def test_every_request_is_logged_even_a_failed_or_empty_one(deepseek, monkeypatch):
    usage = {"prompt_tokens": 1000, "prompt_cache_hit_tokens": 400, "prompt_cache_miss_tokens": 600, "completion_tokens": 50}
    replies = [Reply({"choices": [{"message": {"content": " Hi "}}], "usage": usage}),
               Reply({"choices": [{"message": {"content": ""}}], "usage": usage}), Reply({}, 402)]
    monkeypatch.setattr(ai.requests, "post", lambda *a, **k: replies.pop(0))
    assert ai.ask([], kind="news") == "Hi"
    with pytest.raises(RuntimeError):
        ai.ask([], kind="news")
    with pytest.raises(requests.HTTPError):
        ai.ask([], kind="team")
    got = deepseek.state.app_state.accounts.ai_usage()
    assert {k: got["today"][k] for k in ("requests", "failed", "cached", "fresh", "output")} == {
        "requests": 3, "failed": 2, "cached": 800, "fresh": 1200, "output": 100}
    assert got["all"] == got["month"] == got["week"] == got["today"] and got["today"]["cost"] > 0
    assert {r["kind"]: r["requests"] for r in got["by_kind"]} == {"news": 2, "team": 1}
    assert (len(got["by_day"]), got["by_day"][-1]["n"], len(got["recent"])) == (14, 3, 3)


def test_admin_sees_usage_and_balance_and_others_do_not(deepseek, monkeypatch):
    asked = []

    def get(url, **kw):
        asked.append(url)
        return Reply({"is_available": True, "balance_infos": [{"currency": "USD", "total_balance": "4.20", "granted_balance": "0.00", "topped_up_balance": "4.20"}]})
    monkeypatch.setattr(ai.requests, "get", get)
    fan, admin = TestClient(deepseek), TestClient(deepseek)
    sign_in(fan, "fan@test.local")
    sign_in(admin)
    assert fan.get("/api/admin/deepseek").status_code == 403
    first, second = admin.get("/api/admin/deepseek"), admin.get("/api/admin/deepseek")
    assert first.json()["balance"] == {"available": True, "error": None, "amounts": [{"currency": "USD", "total": 4.2, "granted": 0.0, "topped_up": 4.2}]}
    assert second.json()["usage"]["all"]["requests"] == 0 and asked == [ai.BALANCE_URL]
    assert "test-key" not in first.text


def test_a_failed_balance_check_still_shows_usage(deepseek, monkeypatch):
    def get(*a, **k):
        raise requests.ConnectionError("down")
    monkeypatch.setattr(ai.requests, "get", get)
    admin = TestClient(deepseek)
    sign_in(admin)
    got = admin.get("/api/admin/deepseek").json()
    assert got["balance"]["error"] and got["balance"]["amounts"] == [] and got["usage"]["since"] is None


def test_without_a_key_nothing_is_asked(app, monkeypatch):  # noqa: F811
    monkeypatch.delenv("DEEPSEEK_API_KEY", raising=False)
    monkeypatch.setattr(ai.requests, "get", lambda *a, **k: pytest.fail("asked DeepSeek"))
    admin = TestClient(app)
    sign_in(admin)
    got = admin.get("/api/admin/deepseek").json()
    assert (got["configured"], got["model"], got["balance"]) == (False, None, None)
