"""Posting Agent - Posts validated entries to the general ledger."""

from open_claw.agents.base_agent import BaseAgent
from open_claw.models.accounting import JournalEntry, EntryStatus, Ledger


class PostingAgent(BaseAgent):
    """Posts classified journal entries to the general ledger.

    Maintains the ledger state and records all postings with
    full audit trail.
    """

    def __init__(self, ledger: Ledger):
        super().__init__("PostingAgent")
        self.ledger = ledger

    def can_handle(self, entry: JournalEntry) -> bool:
        return entry.status == EntryStatus.CLASSIFIED

    def process(self, entry: JournalEntry) -> JournalEntry:
        entry.add_audit(self.name, "Posting to general ledger")

        if entry.entry_id in self.ledger.posted_entries:
            entry.errors.append("Duplicate posting: entry already in ledger")
            entry.add_audit(self.name, "REJECTED: duplicate entry")
            entry.status = EntryStatus.REJECTED
            return entry

        self.ledger.post(entry)
        entry.status = EntryStatus.POSTED
        entry.add_audit(self.name, f"Posted to ledger '{self.ledger.name}'")
        return entry
