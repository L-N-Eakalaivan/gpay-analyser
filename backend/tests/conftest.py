import sys
from pathlib import Path

import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import Settings  # noqa: E402


@pytest.fixture()
def settings(tmp_path: Path) -> Settings:
    return Settings(
        data_dir=tmp_path,
        db_path=tmp_path / "test.db",
        key_path=tmp_path / "test.key",
    )


@pytest.fixture()
def app(settings: Settings):
    from app.main import create_app

    return create_app(settings)


@pytest.fixture()
def client(app):
    from fastapi.testclient import TestClient

    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def auth(client) -> dict[str, str]:
    response = client.post(
        "/api/auth/register",
        json={"email": "tester@example.com", "password": "correct-horse-battery"},
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['token']}"}


GPay_CSV = """Date,Time,Transaction Details,Type,Amount,Transaction ID,Status
01/03/2026,09:12:00,Paid to Swiggy,Debit,349.00,UPI900000000001,SUCCESS
01/03/2026,20:45:00,Paid to Netflix,Debit,649.00,UPI900000000002,SUCCESS
02/03/2026,08:00:00,Paid to Uber,Debit,215.50,UPI900000000003,SUCCESS
03/03/2026,11:30:00,Salary credit, Credit,85000.00,UPI900000000004,SUCCESS
04/03/2026,18:00:00,Paid to Zepto,Debit,200.00,UPI900000000005,FAILED
05/03/2026,19:00:00,Paid to BigBasket,Debit,2140.75,UPI900000000006,SUCCESS
"""


@pytest.fixture()
def gpay_csv() -> str:
    return GPay_CSV
