"""Open Claw - High-level API for the accounting entry system.

Provides a simple interface to create journal entries and process them
through the Mirofish agent swarm.
"""

from open_claw.agents.classification_agent import ClassificationAgent
from open_claw.agents.posting_agent import PostingAgent
from open_claw.agents.reconciliation_agent import ReconciliationAgent
from open_claw.agents.validation_agent import ValidationAgent
from open_claw.core.swarm import MirofishSwarm, SwarmResult
from open_claw.models.accounting import (
    EntryType,
    JournalEntry,
    Ledger,
    LineItem,
)


class OpenClaw:
    """Open Claw accounting engine powered by Mirofish agent swarm.

    Usage:
        claw = OpenClaw()
        entry = claw.create_entry(
            narration="Office supplies purchase",
            debits=[("5100", "Office Supplies", 250.00)],
            credits=[("1100", "Cash", 250.00)],
        )
        result = claw.process(entry)
        print(result.summary())
    """

    def __init__(self, ledger_name: str = "General Ledger"):
        self.ledger = Ledger(name=ledger_name)
        self.swarm = self._build_swarm()
        self.results: list[SwarmResult] = []

    def _build_swarm(self) -> MirofishSwarm:
        """Assemble the Mirofish agent swarm pipeline."""
        swarm = MirofishSwarm()
        swarm.add_agent(ValidationAgent())
        swarm.add_agent(ClassificationAgent())
        swarm.add_agent(PostingAgent(self.ledger))
        swarm.add_agent(ReconciliationAgent(self.ledger))
        return swarm

    def create_entry(
        self,
        narration: str,
        debits: list[tuple[str, str, float]],
        credits: list[tuple[str, str, float]],
    ) -> JournalEntry:
        """Create a journal entry from debit and credit tuples.

        Args:
            narration: Description of the transaction
            debits: List of (account_code, account_name, amount)
            credits: List of (account_code, account_name, amount)
        """
        line_items = []
        for code, name, amount in debits:
            line_items.append(LineItem(code, name, EntryType.DEBIT, amount))
        for code, name, amount in credits:
            line_items.append(LineItem(code, name, EntryType.CREDIT, amount))

        return JournalEntry(narration=narration, line_items=line_items)

    def process(self, entry: JournalEntry) -> SwarmResult:
        """Process a single journal entry through the swarm pipeline."""
        result = self.swarm.execute(entry)
        self.results.append(result)
        return result

    def process_batch(self, entries: list[JournalEntry]) -> list[SwarmResult]:
        """Process multiple entries."""
        results = self.swarm.execute_batch(entries)
        self.results.extend(results)
        return results

    def trial_balance(self) -> dict[str, float]:
        """Get current trial balance from the ledger."""
        return self.ledger.trial_balance()

    def account_balance(self, account_code: str) -> float:
        """Get balance for a specific account."""
        return self.ledger.get_balance(account_code)

    def report(self) -> str:
        """Generate a summary report of all processed entries."""
        lines = [
            "=" * 60,
            "OPEN CLAW - ACCOUNTING REPORT",
            f"Ledger: {self.ledger.name}",
            "=" * 60,
            "",
            f"Total Entries Processed: {len(self.results)}",
            f"Successful: {sum(1 for r in self.results if r.success)}",
            f"Failed: {sum(1 for r in self.results if not r.success)}",
            "",
            "--- Trial Balance ---",
        ]
        for code, balance in sorted(self.ledger.trial_balance().items()):
            direction = "DR" if balance >= 0 else "CR"
            lines.append(f"  {code}: {abs(balance):>12.2f} {direction}")

        net = sum(self.ledger.trial_balance().values())
        lines.append(f"\n  Net Balance: {net:.2f}")
        lines.append("=" * 60)
        return "\n".join(lines)
