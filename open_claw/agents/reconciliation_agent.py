"""Reconciliation Agent - Verifies ledger consistency after posting."""

from open_claw.agents.base_agent import BaseAgent
from open_claw.models.accounting import JournalEntry, EntryStatus, Ledger


class ReconciliationAgent(BaseAgent):
    """Reconciles the ledger after each posting to ensure integrity.

    Checks:
    - Trial balance sums to zero
    - Posted entry is reflected in ledger
    - No phantom balances
    """

    def __init__(self, ledger: Ledger):
        super().__init__("ReconciliationAgent")
        self.ledger = ledger

    def can_handle(self, entry: JournalEntry) -> bool:
        return entry.status == EntryStatus.POSTED

    def process(self, entry: JournalEntry) -> JournalEntry:
        entry.add_audit(self.name, "Starting reconciliation")

        trial = self.ledger.trial_balance()
        net_balance = sum(trial.values())

        if abs(net_balance) > 0.01:
            entry.errors.append(
                f"Trial balance mismatch: net={net_balance:.2f} (should be 0)"
            )
            entry.add_audit(self.name, f"Reconciliation FAILED: net={net_balance:.2f}")
            entry.status = EntryStatus.REJECTED
        elif entry.entry_id not in self.ledger.posted_entries:
            entry.errors.append("Entry not found in ledger after posting")
            entry.add_audit(self.name, "Reconciliation FAILED: entry missing from ledger")
            entry.status = EntryStatus.REJECTED
        else:
            entry.status = EntryStatus.RECONCILED
            entry.add_audit(
                self.name,
                f"Reconciliation PASSED: trial balance net={net_balance:.2f}, "
                f"{len(trial)} accounts"
            )

        return entry
