"""Tally XML voucher builder - generates XML compatible with Tally ERP 9 / TallyPrime.

Uses the correct Tally XML Import format:
  <ENVELOPE>
    <HEADER>
      <VERSION>1</VERSION>
      <TALLYREQUEST>Import</TALLYREQUEST>
      <TYPE>Data</TYPE>
      <ID>Vouchers</ID>
    </HEADER>
    <BODY>
      <DESC></DESC>
      <DATA>
        <TALLYMESSAGE>
          <VOUCHER VCHTYPE="..." ACTION="Create">
            ...
          </VOUCHER>
        </TALLYMESSAGE>
      </DATA>
    </BODY>
  </ENVELOPE>
"""

from datetime import datetime


def _date_str(date_str: str) -> str:
    """Convert date string to Tally format DD-MM-YYYY."""
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d", "%d %b %Y", "%d %B %Y"):
        try:
            dt = datetime.strptime(date_str, fmt)
            return dt.strftime("%d-%m-%Y")
        except ValueError:
            continue
    return datetime.now().strftime("%d-%m-%Y")


def _wrap_envelope(voucher_xml: str) -> str:
    """Wrap voucher XML in the standard Tally import envelope."""
    return f"""<ENVELOPE>
 <HEADER>
  <VERSION>1</VERSION>
  <TALLYREQUEST>Import</TALLYREQUEST>
  <TYPE>Data</TYPE>
  <ID>Vouchers</ID>
 </HEADER>
 <BODY>
  <DESC></DESC>
  <DATA>
   <TALLYMESSAGE>
{voucher_xml}
   </TALLYMESSAGE>
  </DATA>
 </BODY>
</ENVELOPE>"""


def _ledger_entry(ledger_name: str, amount: float, is_deemed_positive: bool = False, narration: str = "") -> str:
    """Build a single ALLLEDGERENTRIES.LIST XML block."""
    deemed = "Yes" if is_deemed_positive else "No"
    narration_line = f"\n     <NARRATION>{narration}</NARRATION>" if narration else ""
    return f"""    <ALLLEDGERENTRIES.LIST>
     <LEDGERNAME>{ledger_name}</LEDGERNAME>{narration_line}
     <ISDEEMEDPOSITIVE>{deemed}</ISDEEMEDPOSITIVE>
     <AMOUNT>{amount}</AMOUNT>
    </ALLLEDGERENTRIES.LIST>"""


def build_payment_voucher(
    date: str,
    ledger_entries: list[dict],
    narration: str = "",
    voucher_number: str = "Auto",
) -> str:
    """Build a Payment voucher XML for Tally.

    This matches the SNA government payment format with per-beneficiary
    deduction entries (CGST TDS, SGST TDS, Professional Tax, TDS) plus
    a bank ledger entry for the net payment.

    Args:
        date: Voucher date in any common format (converted to DD-MM-YYYY).
        ledger_entries: List of dicts, each with:
            - ledger_name (str): Name of the ledger
            - amount (float): Amount (positive = credit/payment out)
            - narration (str, optional): Per-entry narration (e.g. beneficiary name)
            - is_deemed_positive (bool, optional): Default False for payment vouchers
        narration: Overall voucher narration (e.g. "Order Number: XXXXX ...").
        voucher_number: Voucher number, default "Auto".

    Returns:
        Complete XML string ready to POST to Tally.
    """
    entries_xml = []
    for entry in ledger_entries:
        entries_xml.append(_ledger_entry(
            ledger_name=entry["ledger_name"],
            amount=entry.get("amount", 0),
            is_deemed_positive=entry.get("is_deemed_positive", False),
            narration=entry.get("narration", ""),
        ))

    voucher_xml = f"""    <VOUCHER VCHTYPE="Payment" ACTION="Create">
     <DATE>{_date_str(date)}</DATE>
     <NARRATION>{narration}</NARRATION>
     <VOUCHERTYPENAME>Payment</VOUCHERTYPENAME>
     <VOUCHERNUMBER>{voucher_number}</VOUCHERNUMBER>
{chr(10).join(entries_xml)}
    </VOUCHER>"""

    return _wrap_envelope(voucher_xml)


def build_payment_voucher_with_deductions(
    date: str,
    beneficiaries: list[dict],
    bank_ledger: str,
    order_number: str = "",
    description: str = "",
    voucher_number: str = "Auto",
) -> str:
    """Build an SNA-style Payment voucher with per-beneficiary deductions.

    This is the high-level builder that matches the exact reference XML format
    with SNA CGST TDS, SNA PROFESSIONAL TAX, SNA SGST TDS, SNA TDS deductions
    per beneficiary, followed by a bank ledger entry for the net payment.

    Args:
        date: Voucher date.
        beneficiaries: List of dicts, each with:
            - name (str): Beneficiary name (used as narration per entry)
            - cgst_tds (float): SNA CGST TDS amount (0 if none)
            - professional_tax (float): SNA Professional Tax amount (0 if none)
            - sgst_tds (float): SNA SGST TDS amount (0 if none)
            - tds (float): SNA TDS amount (0 if none)
            - Any additional deduction fields as needed
        bank_ledger: Bank account ledger name (e.g. "110056810003").
        order_number: Order/reference number for narration.
        description: Description for narration.
        voucher_number: Voucher number, default "Auto".

    Returns:
        Complete XML string ready to POST to Tally.
    """
    narration_parts = []
    if order_number:
        narration_parts.append(f"Order Number: {order_number}")
    if description:
        narration_parts.append(description)
    narration = " ".join(narration_parts)

    entries = []
    total_deductions = 0
    last_beneficiary_name = ""

    for ben in beneficiaries:
        name = ben["name"]
        last_beneficiary_name = name

        # SNA CGST TDS
        cgst = ben.get("cgst_tds", 0)
        entries.append({
            "ledger_name": "SNA CGST TDS",
            "amount": cgst,
            "narration": name,
            "is_deemed_positive": False,
        })
        total_deductions += cgst

        # SNA PROFESSIONAL TAX
        prof_tax = ben.get("professional_tax", 0)
        entries.append({
            "ledger_name": "SNA PROFESSIONAL TAX",
            "amount": prof_tax,
            "narration": name,
            "is_deemed_positive": False,
        })
        total_deductions += prof_tax

        # SNA SGST TDS
        sgst = ben.get("sgst_tds", 0)
        entries.append({
            "ledger_name": "SNA SGST TDS",
            "amount": sgst,
            "narration": name,
            "is_deemed_positive": False,
        })
        total_deductions += sgst

        # SNA TDS
        tds = ben.get("tds", 0)
        entries.append({
            "ledger_name": "SNA TDS",
            "amount": tds,
            "narration": name,
            "is_deemed_positive": False,
        })
        total_deductions += tds

    # Bank ledger entry (net payment amount)
    net_payment = ben.get("gross_amount", 0) - total_deductions if len(beneficiaries) == 1 else 0
    if net_payment == 0:
        # Calculate from sum of all gross amounts minus deductions
        net_payment = sum(b.get("gross_amount", 0) for b in beneficiaries) - total_deductions

    entries.append({
        "ledger_name": bank_ledger,
        "amount": net_payment,
        "narration": last_beneficiary_name,
        "is_deemed_positive": False,
    })

    return build_payment_voucher(
        date=date,
        ledger_entries=entries,
        narration=narration,
        voucher_number=voucher_number,
    )


def build_receipt_voucher(
    date: str,
    ledger_entries: list[dict],
    narration: str = "",
    voucher_number: str = "Auto",
) -> str:
    """Build a Receipt voucher XML for Tally.

    Args:
        date: Voucher date.
        ledger_entries: List of dicts with ledger_name, amount, narration, is_deemed_positive.
        narration: Overall voucher narration.
        voucher_number: Voucher number.
    """
    entries_xml = []
    for entry in ledger_entries:
        entries_xml.append(_ledger_entry(
            ledger_name=entry["ledger_name"],
            amount=entry.get("amount", 0),
            is_deemed_positive=entry.get("is_deemed_positive", True),
            narration=entry.get("narration", ""),
        ))

    voucher_xml = f"""    <VOUCHER VCHTYPE="Receipt" ACTION="Create">
     <DATE>{_date_str(date)}</DATE>
     <NARRATION>{narration}</NARRATION>
     <VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>
     <VOUCHERNUMBER>{voucher_number}</VOUCHERNUMBER>
{chr(10).join(entries_xml)}
    </VOUCHER>"""

    return _wrap_envelope(voucher_xml)


def build_sales_voucher(
    date: str,
    party_name: str,
    sales_ledger: str,
    amount: float,
    narration: str = "",
    voucher_number: str = "Auto",
    gst_rate: float = 0.0,
    is_igst: bool = False,
) -> str:
    """Build a Sales voucher XML for Tally.

    Args:
        date: Voucher date.
        party_name: Party/customer ledger name.
        sales_ledger: Sales account ledger name.
        amount: Sale amount (before GST).
        narration: Voucher narration.
        voucher_number: Voucher number.
        gst_rate: GST percentage (0 for no GST).
        is_igst: True for IGST, False for CGST+SGST split.
    """
    gst_amount = amount * gst_rate / 100 if gst_rate else 0
    grand_total = amount + gst_amount

    entries_xml = []

    # Party (Debit) - receives the total
    entries_xml.append(_ledger_entry(party_name, -grand_total, is_deemed_positive=True))

    # Sales (Credit) - base amount
    entries_xml.append(_ledger_entry(sales_ledger, amount, is_deemed_positive=False))

    # GST entries
    if gst_rate > 0:
        if is_igst:
            entries_xml.append(_ledger_entry(f"IGST @{gst_rate}%", gst_amount, is_deemed_positive=False))
        else:
            half = gst_amount / 2
            entries_xml.append(_ledger_entry(f"CGST @{gst_rate/2}%", half, is_deemed_positive=False))
            entries_xml.append(_ledger_entry(f"SGST @{gst_rate/2}%", half, is_deemed_positive=False))

    voucher_xml = f"""    <VOUCHER VCHTYPE="Sales" ACTION="Create">
     <DATE>{_date_str(date)}</DATE>
     <NARRATION>{narration}</NARRATION>
     <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
     <PARTYLEDGERNAME>{party_name}</PARTYLEDGERNAME>
     <VOUCHERNUMBER>{voucher_number}</VOUCHERNUMBER>
{chr(10).join(entries_xml)}
    </VOUCHER>"""

    return _wrap_envelope(voucher_xml)


def build_purchase_voucher(
    date: str,
    party_name: str,
    purchase_ledger: str,
    amount: float,
    narration: str = "",
    voucher_number: str = "Auto",
    gst_rate: float = 0.0,
    is_igst: bool = False,
) -> str:
    """Build a Purchase voucher XML for Tally."""
    gst_amount = amount * gst_rate / 100 if gst_rate else 0
    grand_total = amount + gst_amount

    entries_xml = []

    # Party (Credit)
    entries_xml.append(_ledger_entry(party_name, grand_total, is_deemed_positive=False))

    # Purchase (Debit)
    entries_xml.append(_ledger_entry(purchase_ledger, -amount, is_deemed_positive=True))

    # GST entries
    if gst_rate > 0:
        if is_igst:
            entries_xml.append(_ledger_entry(f"Input IGST @{gst_rate}%", -gst_amount, is_deemed_positive=True))
        else:
            half = gst_amount / 2
            entries_xml.append(_ledger_entry(f"Input CGST @{gst_rate/2}%", -half, is_deemed_positive=True))
            entries_xml.append(_ledger_entry(f"Input SGST @{gst_rate/2}%", -half, is_deemed_positive=True))

    voucher_xml = f"""    <VOUCHER VCHTYPE="Purchase" ACTION="Create">
     <DATE>{_date_str(date)}</DATE>
     <NARRATION>{narration}</NARRATION>
     <VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>
     <PARTYLEDGERNAME>{party_name}</PARTYLEDGERNAME>
     <VOUCHERNUMBER>{voucher_number}</VOUCHERNUMBER>
{chr(10).join(entries_xml)}
    </VOUCHER>"""

    return _wrap_envelope(voucher_xml)


def build_journal_voucher(
    date: str,
    ledger_entries: list[dict],
    narration: str = "",
    voucher_number: str = "Auto",
) -> str:
    """Build a Journal voucher XML for Tally.

    Args:
        date: Voucher date.
        ledger_entries: List of dicts with:
            - ledger_name (str)
            - amount (float): Positive = credit, negative = debit
            - is_deemed_positive (bool)
            - narration (str, optional)
    """
    entries_xml = []
    for entry in ledger_entries:
        entries_xml.append(_ledger_entry(
            ledger_name=entry["ledger_name"],
            amount=entry.get("amount", 0),
            is_deemed_positive=entry.get("is_deemed_positive", False),
            narration=entry.get("narration", ""),
        ))

    voucher_xml = f"""    <VOUCHER VCHTYPE="Journal" ACTION="Create">
     <DATE>{_date_str(date)}</DATE>
     <NARRATION>{narration}</NARRATION>
     <VOUCHERTYPENAME>Journal</VOUCHERTYPENAME>
     <VOUCHERNUMBER>{voucher_number}</VOUCHERNUMBER>
{chr(10).join(entries_xml)}
    </VOUCHER>"""

    return _wrap_envelope(voucher_xml)


def build_contra_voucher(
    date: str,
    from_ledger: str,
    to_ledger: str,
    amount: float,
    narration: str = "",
    voucher_number: str = "Auto",
) -> str:
    """Build a Contra voucher XML for Tally (cash/bank transfers)."""
    entries_xml = []
    entries_xml.append(_ledger_entry(to_ledger, -amount, is_deemed_positive=True))
    entries_xml.append(_ledger_entry(from_ledger, amount, is_deemed_positive=False))

    voucher_xml = f"""    <VOUCHER VCHTYPE="Contra" ACTION="Create">
     <DATE>{_date_str(date)}</DATE>
     <NARRATION>{narration}</NARRATION>
     <VOUCHERTYPENAME>Contra</VOUCHERTYPENAME>
     <VOUCHERNUMBER>{voucher_number}</VOUCHERNUMBER>
{chr(10).join(entries_xml)}
    </VOUCHER>"""

    return _wrap_envelope(voucher_xml)


def build_debit_note(
    date: str,
    party_name: str,
    purchase_ledger: str,
    amount: float,
    narration: str = "",
    voucher_number: str = "Auto",
    original_invoice: str = "",
) -> str:
    """Build a Debit Note voucher XML for Tally (purchase returns)."""
    entries_xml = []
    entries_xml.append(_ledger_entry(party_name, -amount, is_deemed_positive=True))
    entries_xml.append(_ledger_entry(purchase_ledger, amount, is_deemed_positive=False))

    ref_line = f"\n     <REFERENCE>{original_invoice}</REFERENCE>" if original_invoice else ""

    voucher_xml = f"""    <VOUCHER VCHTYPE="Debit Note" ACTION="Create">
     <DATE>{_date_str(date)}</DATE>
     <NARRATION>{narration}</NARRATION>
     <VOUCHERTYPENAME>Debit Note</VOUCHERTYPENAME>
     <VOUCHERNUMBER>{voucher_number}</VOUCHERNUMBER>{ref_line}
{chr(10).join(entries_xml)}
    </VOUCHER>"""

    return _wrap_envelope(voucher_xml)


def build_credit_note(
    date: str,
    party_name: str,
    sales_ledger: str,
    amount: float,
    narration: str = "",
    voucher_number: str = "Auto",
    original_invoice: str = "",
) -> str:
    """Build a Credit Note voucher XML for Tally (sales returns)."""
    entries_xml = []
    entries_xml.append(_ledger_entry(sales_ledger, -amount, is_deemed_positive=True))
    entries_xml.append(_ledger_entry(party_name, amount, is_deemed_positive=False))

    ref_line = f"\n     <REFERENCE>{original_invoice}</REFERENCE>" if original_invoice else ""

    voucher_xml = f"""    <VOUCHER VCHTYPE="Credit Note" ACTION="Create">
     <DATE>{_date_str(date)}</DATE>
     <NARRATION>{narration}</NARRATION>
     <VOUCHERTYPENAME>Credit Note</VOUCHERTYPENAME>
     <VOUCHERNUMBER>{voucher_number}</VOUCHERNUMBER>{ref_line}
{chr(10).join(entries_xml)}
    </VOUCHER>"""

    return _wrap_envelope(voucher_xml)


def build_generic_voucher(
    voucher_type: str,
    date: str,
    ledger_entries: list[dict],
    narration: str = "",
    voucher_number: str = "Auto",
    party_name: str = "",
) -> str:
    """Build any voucher type with arbitrary ledger entries.

    This is the most flexible builder - used when Claude decides the
    exact structure based on user instructions.

    Args:
        voucher_type: e.g. "Payment", "Receipt", "Sales", "Purchase", "Journal", "Contra"
        date: Voucher date.
        ledger_entries: List of dicts with ledger_name, amount, is_deemed_positive, narration.
        narration: Overall voucher narration.
        voucher_number: Voucher number.
        party_name: Party ledger name (optional, for Sales/Purchase types).
    """
    entries_xml = []
    for entry in ledger_entries:
        entries_xml.append(_ledger_entry(
            ledger_name=entry["ledger_name"],
            amount=entry.get("amount", 0),
            is_deemed_positive=entry.get("is_deemed_positive", False),
            narration=entry.get("narration", ""),
        ))

    party_line = f"\n     <PARTYLEDGERNAME>{party_name}</PARTYLEDGERNAME>" if party_name else ""

    voucher_xml = f"""    <VOUCHER VCHTYPE="{voucher_type}" ACTION="Create">
     <DATE>{_date_str(date)}</DATE>
     <NARRATION>{narration}</NARRATION>
     <VOUCHERTYPENAME>{voucher_type}</VOUCHERTYPENAME>{party_line}
     <VOUCHERNUMBER>{voucher_number}</VOUCHERNUMBER>
{chr(10).join(entries_xml)}
    </VOUCHER>"""

    return _wrap_envelope(voucher_xml)
