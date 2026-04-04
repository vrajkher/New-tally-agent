"""Validation Agent - Ensures journal entries are structurally correct."""

from open_claw.agents.base_agent import BaseAgent
from open_claw.models.accounting import JournalEntry, EntryStatus


class ValidationAgent(BaseAgent):
    """Validates that journal entries meet basic accounting rules.

    Checks:
    - Entry has at least 2 line items (double-entry)
    - Debits equal credits (balanced)
    - All amounts are positive
    - Account codes are present
    - Narration is not empty
    """

    def __init__(self):
        super().__init__("ValidationAgent")

    def process(self, entry: JournalEntry) -> JournalEntry:
        entry.add_audit(self.name, "Starting validation")
        errors = []

        if not entry.narration.strip():
            errors.append("Narration is required")

        if len(entry.line_items) < 2:
            errors.append("At least 2 line items required for double-entry")

        if not entry.is_balanced:
            errors.append(
                f"Entry is not balanced: debits={entry.total_debits:.2f}, "
                f"credits={entry.total_credits:.2f}"
            )

        for i, li in enumerate(entry.line_items):
            if not li.account_code.strip():
                errors.append(f"Line item {i}: account code is required")
            if li.amount == 0:
                errors.append(f"Line item {i}: amount cannot be zero")

        if errors:
            entry.errors.extend(errors)
            entry.status = EntryStatus.REJECTED
            entry.add_audit(self.name, f"Validation FAILED: {len(errors)} error(s)")
        else:
            entry.status = EntryStatus.VALIDATED
            entry.add_audit(self.name, "Validation PASSED")

        return entry
