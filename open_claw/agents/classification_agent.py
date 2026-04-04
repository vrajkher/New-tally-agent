"""Classification Agent - Categorizes accounts and tags entries."""

from open_claw.agents.base_agent import BaseAgent
from open_claw.models.accounting import (
    JournalEntry,
    EntryStatus,
    AccountCategory,
    EntryType,
)

# Account code prefix to category mapping (standard chart of accounts)
ACCOUNT_CATEGORY_MAP = {
    "1": AccountCategory.ASSET,       # 1xxx = Assets
    "2": AccountCategory.LIABILITY,    # 2xxx = Liabilities
    "3": AccountCategory.EQUITY,       # 3xxx = Equity
    "4": AccountCategory.REVENUE,      # 4xxx = Revenue
    "5": AccountCategory.EXPENSE,      # 5xxx = Expenses
}


class ClassificationAgent(BaseAgent):
    """Classifies line items into account categories and auto-tags entries.

    Uses account code prefixes to determine categories and generates
    meaningful tags based on the nature of the transaction.
    """

    def __init__(self):
        super().__init__("ClassificationAgent")

    def can_handle(self, entry: JournalEntry) -> bool:
        return entry.status == EntryStatus.VALIDATED

    def process(self, entry: JournalEntry) -> JournalEntry:
        entry.add_audit(self.name, "Starting classification")

        for li in entry.line_items:
            prefix = li.account_code[0] if li.account_code else ""
            li.category = ACCOUNT_CATEGORY_MAP.get(prefix)

        entry.tags = self._generate_tags(entry)
        entry.status = EntryStatus.CLASSIFIED
        entry.add_audit(self.name, f"Classified with tags: {entry.tags}")
        return entry

    def _generate_tags(self, entry: JournalEntry) -> list[str]:
        tags = []
        categories = {li.category for li in entry.line_items if li.category}

        if AccountCategory.REVENUE in categories:
            tags.append("revenue-transaction")
        if AccountCategory.EXPENSE in categories:
            tags.append("expense-transaction")
        if categories == {AccountCategory.ASSET}:
            tags.append("asset-transfer")
        if AccountCategory.LIABILITY in categories and AccountCategory.ASSET in categories:
            tags.append("debt-related")

        # Detect payment patterns
        has_cash_debit = any(
            li.account_code.startswith("11") and li.entry_type == EntryType.DEBIT
            for li in entry.line_items
        )
        has_cash_credit = any(
            li.account_code.startswith("11") and li.entry_type == EntryType.CREDIT
            for li in entry.line_items
        )
        if has_cash_debit:
            tags.append("cash-received")
        if has_cash_credit:
            tags.append("cash-paid")

        return tags
