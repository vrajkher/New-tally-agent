"""Core accounting data models for Open Claw."""

from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Optional
from uuid import uuid4


class EntryType(Enum):
    DEBIT = "debit"
    CREDIT = "credit"


class AccountCategory(Enum):
    ASSET = "asset"
    LIABILITY = "liability"
    EQUITY = "equity"
    REVENUE = "revenue"
    EXPENSE = "expense"


class EntryStatus(Enum):
    DRAFT = "draft"
    VALIDATED = "validated"
    CLASSIFIED = "classified"
    POSTED = "posted"
    RECONCILED = "reconciled"
    REJECTED = "rejected"


@dataclass
class LineItem:
    account_code: str
    account_name: str
    entry_type: EntryType
    amount: float
    category: Optional[AccountCategory] = None
    description: str = ""

    def __post_init__(self):
        if self.amount < 0:
            raise ValueError("Amount must be non-negative")


@dataclass
class JournalEntry:
    narration: str
    line_items: list[LineItem] = field(default_factory=list)
    entry_id: str = field(default_factory=lambda: str(uuid4())[:8])
    date: datetime = field(default_factory=datetime.now)
    status: EntryStatus = field(default=EntryStatus.DRAFT)
    tags: list[str] = field(default_factory=list)
    audit_trail: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    @property
    def total_debits(self) -> float:
        return sum(li.amount for li in self.line_items if li.entry_type == EntryType.DEBIT)

    @property
    def total_credits(self) -> float:
        return sum(li.amount for li in self.line_items if li.entry_type == EntryType.CREDIT)

    @property
    def is_balanced(self) -> bool:
        return abs(self.total_debits - self.total_credits) < 0.01

    def add_audit(self, agent_name: str, action: str):
        timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        self.audit_trail.append(f"[{timestamp}] {agent_name}: {action}")


@dataclass
class Ledger:
    name: str
    accounts: dict[str, float] = field(default_factory=dict)
    posted_entries: list[str] = field(default_factory=list)

    def post(self, entry: JournalEntry):
        for li in entry.line_items:
            current = self.accounts.get(li.account_code, 0.0)
            if li.entry_type == EntryType.DEBIT:
                self.accounts[li.account_code] = current + li.amount
            else:
                self.accounts[li.account_code] = current - li.amount
        self.posted_entries.append(entry.entry_id)

    def get_balance(self, account_code: str) -> float:
        return self.accounts.get(account_code, 0.0)

    def trial_balance(self) -> dict[str, float]:
        return dict(self.accounts)
