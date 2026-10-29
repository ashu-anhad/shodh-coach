from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel

from app.core.errors import AppError, register_error_handlers


class Item(BaseModel):
    name: str
    price_paise: int


def make_client() -> TestClient:
    app = FastAPI()
    register_error_handlers(app)

    @app.get("/app-error")
    def raise_app_error():
        raise AppError("coupon_expired", "This coupon expired on 31 Oct.", 410)

    @app.post("/items")
    def create_item(item: Item):
        return item

    @app.get("/boom")
    def boom():
        raise RuntimeError("unexpected")

    return TestClient(app, raise_server_exceptions=False)


def test_app_error_uses_shared_shape():
    res = make_client().get("/app-error")
    assert res.status_code == 410
    assert res.json() == {
        "error": {"code": "coupon_expired", "message": "This coupon expired on 31 Oct."}
    }


def test_validation_error_has_code_and_field_details():
    res = make_client().post("/items", json={"name": "x", "price_paise": "lots"})
    assert res.status_code == 422
    body = res.json()["error"]
    assert body["code"] == "validation_error"
    assert body["message"]
    assert body["details"][0]["loc"] == ["body", "price_paise"]


def test_unknown_route_uses_shared_shape():
    res = make_client().get("/nope")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "not_found"


def test_unhandled_exception_returns_internal_error():
    res = make_client().get("/boom")
    assert res.status_code == 500
    assert res.json() == {
        "error": {"code": "internal_error", "message": "Something went wrong. Please try again."}
    }


def test_maintenance_mode_blocks_routes_except_health(client, monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "MAINTENANCE_MODE", True)
    assert client.get("/api/health").status_code == 200
    res = client.get("/api/openapi.json")
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "maintenance"
