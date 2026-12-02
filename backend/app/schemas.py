"""API request/response models."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

TransactionType = Literal["expense", "income", "transfer"]


class RegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=256)
    display_name: str | None = Field(default=None, max_length=80)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class AuthResponse(BaseModel):
    token: str
    user: dict[str, Any]


class TransactionOut(BaseModel):
    id: str
    date: str
    time: str | None = None
    description: str
    amount: int
    type: TransactionType
    category: str
    subcategory: str
    merchant: str
    account: str | None = None
    method: str | None = None
    reference: str | None = None
    statementId: str | None = None
    source: str = "rule"
    confidence: float = 1
    notes: str | None = None
    createdAt: str | None = None
    updatedAt: str | None = None
    deletedAt: str | None = None


class CategoryUpdate(BaseModel):
    category: str = Field(min_length=1, max_length=64)
    subcategory: str = Field(min_length=1, max_length=64)
    applyToMerchant: bool = True


class CustomCategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    transactionIds: list[str] = Field(default_factory=list, max_length=500)


class CustomCategoryUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=60)


class CustomCategoryItemsIn(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)


class CustomCategoryItemUpdate(BaseModel):
    """Signed change in paise applied on top of the transaction's absolute amount."""

    adjustment: int = Field(ge=-10_000_000_000, le=10_000_000_000)


class BudgetIn(BaseModel):
    category: str = Field(min_length=1, max_length=64)
    limit: int = Field(gt=0, description="Monthly limit in paise")


class BudgetOut(BaseModel):
    id: str
    category: str
    limit: int
    createdAt: str | None = None
    updatedAt: str | None = None


class GroupIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    parentId: str | None = None
    color: str = Field(default="#6366F1", max_length=16)
    icon: str = Field(default="folder", max_length=24)
    description: str | None = Field(default=None, max_length=400)


class GroupUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    parentId: str | None = None
    color: str | None = Field(default=None, max_length=16)
    icon: str | None = Field(default=None, max_length=24)
    description: str | None = Field(default=None, max_length=400)


class LabelIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    color: str = Field(default="#64748B", max_length=16)


class LabelUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=40)
    color: str | None = Field(default=None, max_length=16)


class StatementUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1000)
    groupId: str | None = None
    labelIds: list[str] | None = None


class BulkStatementRequest(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)
    action: Literal["delete", "move", "label", "unlabel"]
    groupId: str | None = None
    labelId: str | None = None


class SelectionRequest(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)


class CompareSelection(BaseModel):
    type: Literal["statement", "group"]
    id: str
    name: str | None = None


class CompareRequest(BaseModel):
    selections: list[CompareSelection] = Field(min_length=2, max_length=6)


class SelectionExportRequest(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=500)
    format: Literal["csv", "xlsx", "pdf"] = "xlsx"
    title: str | None = Field(default=None, max_length=80)


class SyncPayload(BaseModel):
    deviceId: str = Field(min_length=1, max_length=64)
    transactions: list[dict[str, Any]] = Field(default_factory=list)
    budgets: list[dict[str, Any]] = Field(default_factory=list)
    deletedTransactionIds: list[str] = Field(default_factory=list)
    deletedBudgetIds: list[str] = Field(default_factory=list)


class PushResult(BaseModel):
    applied: int
    skipped: int
    serverTime: str


class PullResult(BaseModel):
    transactions: list[dict[str, Any]]
    budgets: list[dict[str, Any]]
    serverTime: str
    cursor: str | None = None


class ImportResult(BaseModel):
    statementId: str | None = None
    imported: int
    duplicates: int
    skipped: int
    uncategorised: int
    totalExpense: int
    totalIncome: int
    issues: list[dict[str, Any]]
    meta: dict[str, Any]
    preview: list[dict[str, Any]] = Field(default_factory=list)
    statement: dict[str, Any] | None = None


class RestorePayload(BaseModel):
    version: int = 1
    transactions: list[dict[str, Any]] = Field(default_factory=list)
    budgets: list[dict[str, Any]] = Field(default_factory=list)
    groups: list[dict[str, Any]] = Field(default_factory=list)
    labels: list[dict[str, Any]] = Field(default_factory=list)
    statements: list[dict[str, Any]] = Field(default_factory=list)

    @field_validator("transactions")
    @classmethod
    def _limit(cls, value: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if len(value) > 50_000:
            raise ValueError("Backup is too large (max 50,000 transactions).")
        return value
