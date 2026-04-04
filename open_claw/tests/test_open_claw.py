"""Tests for the Open Claw accounting system."""

import pytest
from open_claw.core.open_claw import OpenClaw
from open_claw.models.accounting import (
    EntryStatus,
    EntryType,
    JournalEntry,
    LineItem,
    AccountCategory,
)


def test_successful_journal_entry():
    claw = OpenClaw()
    entry = claw.create_entry(
        narration="Purchase office supplies",
        debits=[("5100", "Office Supplies", 500.00)],
        credits=[("1100", "Cash", 500.00)],
    )
    result = claw.process(entry)
    assert result.success
    assert result.entry.status == EntryStatus.RECONCILED
    assert len(result.agents_executed) == 4


def test_unbalanced_entry_rejected():
    claw = OpenClaw()
    entry = claw.create_entry(
        narration="Bad entry",
        debits=[("5100", "Supplies", 500.00)],
        credits=[("1100", "Cash", 300.00)],
    )
    result = claw.process(entry)
    assert not result.success
    assert result.entry.status == EntryStatus.REJECTED
    assert any("not balanced" in e for e in result.entry.errors)


def test_empty_narration_rejected():
    claw = OpenClaw()
    entry = claw.create_entry(
        narration="",
        debits=[("5100", "Supplies", 100.00)],
        credits=[("1100", "Cash", 100.00)],
    )
    result = claw.process(entry)
    assert not result.success
    assert any("Narration" in e for e in result.entry.errors)


def test_single_line_item_rejected():
    claw = OpenClaw()
    entry = JournalEntry(
        narration="Only one side",
        line_items=[LineItem("1100", "Cash", EntryType.DEBIT, 100.00)],
    )
    result = claw.process(entry)
    assert not result.success


def test_classification_tags():
    claw = OpenClaw()
    entry = claw.create_entry(
        narration="Cash sale",
        debits=[("1100", "Cash", 1000.00)],
        credits=[("4100", "Sales Revenue", 1000.00)],
    )
    result = claw.process(entry)
    assert result.success
    assert "revenue-transaction" in result.entry.tags
    assert "cash-received" in result.entry.tags


def test_expense_classification():
    claw = OpenClaw()
    entry = claw.create_entry(
        narration="Pay rent",
        debits=[("5200", "Rent Expense", 2000.00)],
        credits=[("1100", "Cash", 2000.00)],
    )
    result = claw.process(entry)
    assert result.success
    assert "expense-transaction" in result.entry.tags
    assert "cash-paid" in result.entry.tags


def test_ledger_balances():
    claw = OpenClaw()
    entry = claw.create_entry(
        narration="Invest cash",
        debits=[("1100", "Cash", 10000.00)],
        credits=[("3100", "Owner Equity", 10000.00)],
    )
    claw.process(entry)
    assert claw.account_balance("1100") == 10000.00
    assert claw.account_balance("3100") == -10000.00


def test_trial_balance_nets_to_zero():
    claw = OpenClaw()
    entries = [
        claw.create_entry("Invest", [("1100", "Cash", 5000)], [("3100", "Equity", 5000)]),
        claw.create_entry("Buy supplies", [("5100", "Supplies", 200)], [("1100", "Cash", 200)]),
        claw.create_entry("Sale", [("1100", "Cash", 800)], [("4100", "Revenue", 800)]),
    ]
    for e in entries:
        claw.process(e)

    net = sum(claw.trial_balance().values())
    assert abs(net) < 0.01


def test_duplicate_posting_rejected():
    claw = OpenClaw()
    entry = claw.create_entry(
        narration="Test entry",
        debits=[("1100", "Cash", 100.00)],
        credits=[("4100", "Revenue", 100.00)],
    )
    result1 = claw.process(entry)
    assert result1.success

    # Re-process same entry (simulate duplicate)
    entry.status = EntryStatus.CLASSIFIED
    result2 = claw.process(entry)
    assert not result2.success


def test_batch_processing():
    claw = OpenClaw()
    entries = [
        claw.create_entry("Entry 1", [("1100", "Cash", 100)], [("4100", "Rev", 100)]),
        claw.create_entry("Entry 2", [("5100", "Exp", 50)], [("1100", "Cash", 50)]),
    ]
    results = claw.process_batch(entries)
    assert len(results) == 2
    assert all(r.success for r in results)


def test_audit_trail():
    claw = OpenClaw()
    entry = claw.create_entry(
        narration="Tracked entry",
        debits=[("1100", "Cash", 100.00)],
        credits=[("4100", "Revenue", 100.00)],
    )
    result = claw.process(entry)
    assert len(result.entry.audit_trail) >= 4  # At least one per agent


def test_report_generation():
    claw = OpenClaw()
    entry = claw.create_entry(
        narration="Test",
        debits=[("1100", "Cash", 500)],
        credits=[("4100", "Revenue", 500)],
    )
    claw.process(entry)
    report = claw.report()
    assert "OPEN CLAW" in report
    assert "Trial Balance" in report
    assert "1100" in report


def test_account_categories_assigned():
    claw = OpenClaw()
    entry = claw.create_entry(
        narration="Full categorization",
        debits=[("1100", "Cash", 100)],
        credits=[("2100", "Accounts Payable", 100)],
    )
    result = claw.process(entry)
    assert result.success
    categories = [li.category for li in result.entry.line_items]
    assert AccountCategory.ASSET in categories
    assert AccountCategory.LIABILITY in categories
