"""Open Claw - Demo runner showing the Mirofish agent swarm in action."""

from open_claw.core.open_claw import OpenClaw


def main():
    print("=" * 60)
    print("  OPEN CLAW - Mirofish Agent Swarm Accounting System")
    print("=" * 60)
    print()

    claw = OpenClaw()

    # 1. Owner invests capital
    entry1 = claw.create_entry(
        narration="Owner invests cash into the business",
        debits=[("1100", "Cash", 50000.00)],
        credits=[("3100", "Owner's Equity", 50000.00)],
    )
    r1 = claw.process(entry1)
    print(f"[1] {r1.entry.narration}")
    print(f"    Status: {r1.entry.status.value} | Tags: {r1.entry.tags}")
    print()

    # 2. Purchase equipment
    entry2 = claw.create_entry(
        narration="Purchase office equipment",
        debits=[("1500", "Equipment", 12000.00)],
        credits=[("1100", "Cash", 12000.00)],
    )
    r2 = claw.process(entry2)
    print(f"[2] {r2.entry.narration}")
    print(f"    Status: {r2.entry.status.value} | Tags: {r2.entry.tags}")
    print()

    # 3. Revenue from services
    entry3 = claw.create_entry(
        narration="Consulting revenue received in cash",
        debits=[("1100", "Cash", 8500.00)],
        credits=[("4100", "Service Revenue", 8500.00)],
    )
    r3 = claw.process(entry3)
    print(f"[3] {r3.entry.narration}")
    print(f"    Status: {r3.entry.status.value} | Tags: {r3.entry.tags}")
    print()

    # 4. Pay expenses
    entry4 = claw.create_entry(
        narration="Pay monthly rent",
        debits=[("5200", "Rent Expense", 3000.00)],
        credits=[("1100", "Cash", 3000.00)],
    )
    r4 = claw.process(entry4)
    print(f"[4] {r4.entry.narration}")
    print(f"    Status: {r4.entry.status.value} | Tags: {r4.entry.tags}")
    print()

    # 5. Bad entry (should fail validation)
    entry5 = claw.create_entry(
        narration="Unbalanced entry",
        debits=[("1100", "Cash", 999.00)],
        credits=[("4100", "Revenue", 500.00)],
    )
    r5 = claw.process(entry5)
    print(f"[5] {r5.entry.narration}")
    print(f"    Status: {r5.entry.status.value} | Errors: {r5.entry.errors}")
    print()

    # Full report
    print(claw.report())
    print()

    # Audit trail for entry 3
    print("--- Audit Trail (Entry 3) ---")
    print(r3.audit_log())


if __name__ == "__main__":
    main()
