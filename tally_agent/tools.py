"""Claude API tool definitions for Tally ERP voucher creation.

These tools are passed to the Claude API and called by the agent
to generate and submit vouchers to Tally.
"""

import json
from . import xml_builder
from . import tally_client


# ──────────────────────────────────────────────────────────────────────
# Tool definitions for Claude API (function calling schema)
# ──────────────────────────────────────────────────────────────────────

TOOLS = [
    {
        "name": "create_payment_voucher",
        "description": (
            "Create a Payment voucher in Tally. Use this for any payment transaction. "
            "For SNA-style government payments with TDS/GST deductions per beneficiary, "
            "provide beneficiaries list. For simple payments, provide ledger_entries directly."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "date": {
                    "type": "string",
                    "description": "Voucher date (DD-MM-YYYY or YYYY-MM-DD format)"
                },
                "narration": {
                    "type": "string",
                    "description": "Voucher narration/description (e.g. 'Order Number: 12345 Payment for services')"
                },
                "voucher_number": {
                    "type": "string",
                    "description": "Voucher number. Use 'Auto' for automatic numbering.",
                    "default": "Auto"
                },
                "ledger_entries": {
                    "type": "array",
                    "description": "List of ledger entries for the payment",
                    "items": {
                        "type": "object",
                        "properties": {
                            "ledger_name": {"type": "string", "description": "Ledger account name"},
                            "amount": {"type": "number", "description": "Amount (positive value)"},
                            "narration": {"type": "string", "description": "Per-entry narration (e.g. beneficiary name)"},
                            "is_deemed_positive": {"type": "boolean", "default": False}
                        },
                        "required": ["ledger_name", "amount"]
                    }
                },
                "submit_to_tally": {
                    "type": "boolean",
                    "description": "Whether to submit the voucher to Tally immediately",
                    "default": False
                }
            },
            "required": ["date", "ledger_entries"]
        }
    },
    {
        "name": "create_payment_with_deductions",
        "description": (
            "Create an SNA-style Payment voucher with per-beneficiary deductions "
            "(SNA CGST TDS, SNA PROFESSIONAL TAX, SNA SGST TDS, SNA TDS). "
            "Use this specifically for government/SNA payment vouchers."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "date": {
                    "type": "string",
                    "description": "Voucher date (DD-MM-YYYY or YYYY-MM-DD)"
                },
                "order_number": {
                    "type": "string",
                    "description": "Order/reference number"
                },
                "description": {
                    "type": "string",
                    "description": "Payment description"
                },
                "bank_ledger": {
                    "type": "string",
                    "description": "Bank account ledger name (e.g. '110056810003')"
                },
                "beneficiaries": {
                    "type": "array",
                    "description": "List of beneficiaries with deduction amounts",
                    "items": {
                        "type": "object",
                        "properties": {
                            "name": {"type": "string", "description": "Beneficiary name"},
                            "gross_amount": {"type": "number", "description": "Gross amount before deductions"},
                            "cgst_tds": {"type": "number", "description": "SNA CGST TDS deduction amount", "default": 0},
                            "professional_tax": {"type": "number", "description": "SNA Professional Tax amount", "default": 0},
                            "sgst_tds": {"type": "number", "description": "SNA SGST TDS deduction amount", "default": 0},
                            "tds": {"type": "number", "description": "SNA TDS deduction amount", "default": 0}
                        },
                        "required": ["name", "gross_amount"]
                    }
                },
                "submit_to_tally": {
                    "type": "boolean",
                    "description": "Whether to submit to Tally immediately",
                    "default": False
                }
            },
            "required": ["date", "bank_ledger", "beneficiaries"]
        }
    },
    {
        "name": "create_sales_voucher",
        "description": "Create a Sales voucher in Tally for recording sales transactions.",
        "input_schema": {
            "type": "object",
            "properties": {
                "date": {"type": "string", "description": "Voucher date"},
                "party_name": {"type": "string", "description": "Customer/party ledger name"},
                "sales_ledger": {"type": "string", "description": "Sales account ledger name"},
                "amount": {"type": "number", "description": "Sale amount (before GST)"},
                "narration": {"type": "string", "description": "Voucher narration", "default": ""},
                "gst_rate": {"type": "number", "description": "GST rate percentage (0 for no GST)", "default": 0},
                "is_igst": {"type": "boolean", "description": "True for IGST, False for CGST+SGST", "default": False},
                "submit_to_tally": {"type": "boolean", "default": False}
            },
            "required": ["date", "party_name", "sales_ledger", "amount"]
        }
    },
    {
        "name": "create_purchase_voucher",
        "description": "Create a Purchase voucher in Tally for recording purchase transactions.",
        "input_schema": {
            "type": "object",
            "properties": {
                "date": {"type": "string", "description": "Voucher date"},
                "party_name": {"type": "string", "description": "Supplier/party ledger name"},
                "purchase_ledger": {"type": "string", "description": "Purchase account ledger name"},
                "amount": {"type": "number", "description": "Purchase amount (before GST)"},
                "narration": {"type": "string", "description": "Voucher narration", "default": ""},
                "gst_rate": {"type": "number", "description": "GST rate percentage", "default": 0},
                "is_igst": {"type": "boolean", "default": False},
                "submit_to_tally": {"type": "boolean", "default": False}
            },
            "required": ["date", "party_name", "purchase_ledger", "amount"]
        }
    },
    {
        "name": "create_receipt_voucher",
        "description": "Create a Receipt voucher in Tally for recording money received.",
        "input_schema": {
            "type": "object",
            "properties": {
                "date": {"type": "string", "description": "Voucher date"},
                "ledger_entries": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "ledger_name": {"type": "string"},
                            "amount": {"type": "number"},
                            "narration": {"type": "string", "default": ""},
                            "is_deemed_positive": {"type": "boolean", "default": True}
                        },
                        "required": ["ledger_name", "amount"]
                    }
                },
                "narration": {"type": "string", "default": ""},
                "submit_to_tally": {"type": "boolean", "default": False}
            },
            "required": ["date", "ledger_entries"]
        }
    },
    {
        "name": "create_journal_voucher",
        "description": "Create a Journal voucher in Tally for adjusting entries, provisions, etc.",
        "input_schema": {
            "type": "object",
            "properties": {
                "date": {"type": "string", "description": "Voucher date"},
                "ledger_entries": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "ledger_name": {"type": "string"},
                            "amount": {"type": "number", "description": "Positive=credit, negative=debit"},
                            "is_deemed_positive": {"type": "boolean"},
                            "narration": {"type": "string", "default": ""}
                        },
                        "required": ["ledger_name", "amount", "is_deemed_positive"]
                    }
                },
                "narration": {"type": "string", "default": ""},
                "submit_to_tally": {"type": "boolean", "default": False}
            },
            "required": ["date", "ledger_entries"]
        }
    },
    {
        "name": "create_contra_voucher",
        "description": "Create a Contra voucher in Tally for cash/bank fund transfers.",
        "input_schema": {
            "type": "object",
            "properties": {
                "date": {"type": "string", "description": "Voucher date"},
                "from_ledger": {"type": "string", "description": "Source account (cash/bank)"},
                "to_ledger": {"type": "string", "description": "Destination account (cash/bank)"},
                "amount": {"type": "number", "description": "Transfer amount"},
                "narration": {"type": "string", "default": ""},
                "submit_to_tally": {"type": "boolean", "default": False}
            },
            "required": ["date", "from_ledger", "to_ledger", "amount"]
        }
    },
    {
        "name": "create_debit_note",
        "description": "Create a Debit Note in Tally for purchase returns.",
        "input_schema": {
            "type": "object",
            "properties": {
                "date": {"type": "string"},
                "party_name": {"type": "string", "description": "Supplier ledger name"},
                "purchase_ledger": {"type": "string"},
                "amount": {"type": "number"},
                "narration": {"type": "string", "default": ""},
                "original_invoice": {"type": "string", "description": "Original invoice reference", "default": ""},
                "submit_to_tally": {"type": "boolean", "default": False}
            },
            "required": ["date", "party_name", "purchase_ledger", "amount"]
        }
    },
    {
        "name": "create_credit_note",
        "description": "Create a Credit Note in Tally for sales returns.",
        "input_schema": {
            "type": "object",
            "properties": {
                "date": {"type": "string"},
                "party_name": {"type": "string", "description": "Customer ledger name"},
                "sales_ledger": {"type": "string"},
                "amount": {"type": "number"},
                "narration": {"type": "string", "default": ""},
                "original_invoice": {"type": "string", "default": ""},
                "submit_to_tally": {"type": "boolean", "default": False}
            },
            "required": ["date", "party_name", "sales_ledger", "amount"]
        }
    },
    {
        "name": "create_generic_voucher",
        "description": (
            "Create any voucher type with custom ledger entries. Use this when "
            "the specific voucher builders don't fit the user's needs."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "voucher_type": {
                    "type": "string",
                    "enum": ["Payment", "Receipt", "Sales", "Purchase", "Journal", "Contra", "Debit Note", "Credit Note"],
                    "description": "Type of voucher"
                },
                "date": {"type": "string"},
                "ledger_entries": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "ledger_name": {"type": "string"},
                            "amount": {"type": "number"},
                            "is_deemed_positive": {"type": "boolean"},
                            "narration": {"type": "string", "default": ""}
                        },
                        "required": ["ledger_name", "amount", "is_deemed_positive"]
                    }
                },
                "narration": {"type": "string", "default": ""},
                "party_name": {"type": "string", "default": ""},
                "submit_to_tally": {"type": "boolean", "default": False}
            },
            "required": ["voucher_type", "date", "ledger_entries"]
        }
    },
    {
        "name": "check_tally_status",
        "description": "Check if Tally ERP is running and accessible. Returns connection status and list of open companies.",
        "input_schema": {
            "type": "object",
            "properties": {},
            "required": []
        }
    },
    {
        "name": "get_ledgers",
        "description": "Get list of ledger accounts from Tally for the current company.",
        "input_schema": {
            "type": "object",
            "properties": {
                "company_name": {
                    "type": "string",
                    "description": "Company name (optional, uses current company if not specified)",
                    "default": ""
                }
            },
            "required": []
        }
    },
]


# ──────────────────────────────────────────────────────────────────────
# Tool execution handlers
# ──────────────────────────────────────────────────────────────────────

def handle_tool_call(tool_name: str, tool_input: dict) -> str:
    """Execute a tool call and return the result as a string.

    Args:
        tool_name: Name of the tool to execute.
        tool_input: Tool input parameters.

    Returns:
        JSON string with the result.
    """
    handlers = {
        "create_payment_voucher": _handle_payment,
        "create_payment_with_deductions": _handle_payment_with_deductions,
        "create_sales_voucher": _handle_sales,
        "create_purchase_voucher": _handle_purchase,
        "create_receipt_voucher": _handle_receipt,
        "create_journal_voucher": _handle_journal,
        "create_contra_voucher": _handle_contra,
        "create_debit_note": _handle_debit_note,
        "create_credit_note": _handle_credit_note,
        "create_generic_voucher": _handle_generic,
        "check_tally_status": _handle_tally_status,
        "get_ledgers": _handle_get_ledgers,
    }

    handler = handlers.get(tool_name)
    if not handler:
        return json.dumps({"error": f"Unknown tool: {tool_name}"})

    try:
        return handler(tool_input)
    except Exception as e:
        return json.dumps({"error": f"Tool execution failed: {str(e)}"})


def _submit_if_requested(xml_data: str, submit: bool) -> dict:
    """Optionally submit XML to Tally and return result."""
    result = {"xml": xml_data}
    if submit:
        tally_result = tally_client.post_to_tally(xml_data)
        result["tally_response"] = tally_result
    return result


def _handle_payment(params: dict) -> str:
    xml = xml_builder.build_payment_voucher(
        date=params["date"],
        ledger_entries=params["ledger_entries"],
        narration=params.get("narration", ""),
        voucher_number=params.get("voucher_number", "Auto"),
    )
    result = _submit_if_requested(xml, params.get("submit_to_tally", False))
    return json.dumps(result)


def _handle_payment_with_deductions(params: dict) -> str:
    xml = xml_builder.build_payment_voucher_with_deductions(
        date=params["date"],
        beneficiaries=params["beneficiaries"],
        bank_ledger=params["bank_ledger"],
        order_number=params.get("order_number", ""),
        description=params.get("description", ""),
        voucher_number=params.get("voucher_number", "Auto"),
    )
    result = _submit_if_requested(xml, params.get("submit_to_tally", False))
    return json.dumps(result)


def _handle_sales(params: dict) -> str:
    xml = xml_builder.build_sales_voucher(
        date=params["date"],
        party_name=params["party_name"],
        sales_ledger=params["sales_ledger"],
        amount=params["amount"],
        narration=params.get("narration", ""),
        gst_rate=params.get("gst_rate", 0),
        is_igst=params.get("is_igst", False),
    )
    result = _submit_if_requested(xml, params.get("submit_to_tally", False))
    return json.dumps(result)


def _handle_purchase(params: dict) -> str:
    xml = xml_builder.build_purchase_voucher(
        date=params["date"],
        party_name=params["party_name"],
        purchase_ledger=params["purchase_ledger"],
        amount=params["amount"],
        narration=params.get("narration", ""),
        gst_rate=params.get("gst_rate", 0),
        is_igst=params.get("is_igst", False),
    )
    result = _submit_if_requested(xml, params.get("submit_to_tally", False))
    return json.dumps(result)


def _handle_receipt(params: dict) -> str:
    xml = xml_builder.build_receipt_voucher(
        date=params["date"],
        ledger_entries=params["ledger_entries"],
        narration=params.get("narration", ""),
    )
    result = _submit_if_requested(xml, params.get("submit_to_tally", False))
    return json.dumps(result)


def _handle_journal(params: dict) -> str:
    xml = xml_builder.build_journal_voucher(
        date=params["date"],
        ledger_entries=params["ledger_entries"],
        narration=params.get("narration", ""),
    )
    result = _submit_if_requested(xml, params.get("submit_to_tally", False))
    return json.dumps(result)


def _handle_contra(params: dict) -> str:
    xml = xml_builder.build_contra_voucher(
        date=params["date"],
        from_ledger=params["from_ledger"],
        to_ledger=params["to_ledger"],
        amount=params["amount"],
        narration=params.get("narration", ""),
    )
    result = _submit_if_requested(xml, params.get("submit_to_tally", False))
    return json.dumps(result)


def _handle_debit_note(params: dict) -> str:
    xml = xml_builder.build_debit_note(
        date=params["date"],
        party_name=params["party_name"],
        purchase_ledger=params["purchase_ledger"],
        amount=params["amount"],
        narration=params.get("narration", ""),
        original_invoice=params.get("original_invoice", ""),
    )
    result = _submit_if_requested(xml, params.get("submit_to_tally", False))
    return json.dumps(result)


def _handle_credit_note(params: dict) -> str:
    xml = xml_builder.build_credit_note(
        date=params["date"],
        party_name=params["party_name"],
        sales_ledger=params["sales_ledger"],
        amount=params["amount"],
        narration=params.get("narration", ""),
        original_invoice=params.get("original_invoice", ""),
    )
    result = _submit_if_requested(xml, params.get("submit_to_tally", False))
    return json.dumps(result)


def _handle_generic(params: dict) -> str:
    xml = xml_builder.build_generic_voucher(
        voucher_type=params["voucher_type"],
        date=params["date"],
        ledger_entries=params["ledger_entries"],
        narration=params.get("narration", ""),
        party_name=params.get("party_name", ""),
    )
    result = _submit_if_requested(xml, params.get("submit_to_tally", False))
    return json.dumps(result)


def _handle_tally_status(_params: dict) -> str:
    connected = tally_client.check_tally_connection()
    companies = tally_client.get_company_list() if connected else []
    return json.dumps({
        "connected": connected,
        "companies": companies,
        "tally_url": tally_client.TALLY_URL,
    })


def _handle_get_ledgers(params: dict) -> str:
    company = params.get("company_name", "")
    ledgers = tally_client.get_ledger_list(company_name=company)
    return json.dumps({
        "ledgers": ledgers,
        "count": len(ledgers),
    })
