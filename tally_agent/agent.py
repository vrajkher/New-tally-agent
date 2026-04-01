"""Claude API agent for Tally ERP voucher creation.

This module implements an agentic loop using the Anthropic Python SDK
with tool use, similar to OpenClaw's approach. The agent processes
natural language accounting instructions and generates Tally-compatible
XML vouchers.
"""

import json
import anthropic
from .config import ANTHROPIC_API_KEY, MODEL
from .tools import TOOLS, handle_tool_call

SYSTEM_PROMPT = """You are a Tally ERP Accounting Agent. You help users create accounting vouchers
and import them into Tally ERP 9 / TallyPrime.

You understand Indian accounting, GST (CGST, SGST, IGST), TDS, Professional Tax,
and SNA (State Nodal Agency) payment patterns.

VOUCHER TYPES you can create:
- Payment: Money going out (bank/cash payments, SNA payments with TDS/GST deductions)
- Receipt: Money coming in
- Sales: Recording sales transactions
- Purchase: Recording purchase transactions
- Journal: Adjusting entries, provisions, write-offs
- Contra: Fund transfers between cash/bank accounts
- Debit Note: Purchase returns
- Credit Note: Sales returns

IMPORTANT RULES:
1. Always ask for essential details if not provided (date, amounts, ledger names).
2. For SNA/government payments, use the create_payment_with_deductions tool.
3. For simple payments, use create_payment_voucher.
4. Amounts in Tally: positive = credit, negative = debit.
5. Date format: DD-MM-YYYY.
6. Every voucher must balance (total debits = total credits).
7. Default voucher_number to "Auto" unless specified.
8. When the user says "submit" or "post", set submit_to_tally=True.
9. Show the generated XML to the user before submitting unless they say to submit directly.
10. If Tally is not connected, still generate the XML and inform the user.

When users describe accounting transactions in natural language, extract:
- Voucher type
- Date
- Ledger names and amounts
- Narration/description
- Any deductions (TDS, GST, Professional Tax)

Then use the appropriate tool to generate the voucher XML."""


class TallyAgent:
    """Agentic loop for Tally ERP voucher creation using Claude API."""

    def __init__(self, api_key: str = "", model: str = ""):
        self.client = anthropic.Anthropic(api_key=api_key or ANTHROPIC_API_KEY)
        self.model = model or MODEL
        self.messages: list[dict] = []
        self.max_iterations = 10

    def chat(self, user_message: str) -> str:
        """Process a user message through the agentic loop.

        Args:
            user_message: Natural language accounting instruction.

        Returns:
            Final text response from the agent.
        """
        self.messages.append({"role": "user", "content": user_message})

        for _ in range(self.max_iterations):
            response = self.client.messages.create(
                model=self.model,
                max_tokens=4096,
                system=SYSTEM_PROMPT,
                tools=TOOLS,
                messages=self.messages,
            )

            # Collect the assistant's full response
            self.messages.append({"role": "assistant", "content": response.content})

            # Check if we need to handle tool calls
            if response.stop_reason == "tool_use":
                tool_results = []
                for block in response.content:
                    if block.type == "tool_use":
                        result = handle_tool_call(block.name, block.input)
                        tool_results.append({
                            "type": "tool_result",
                            "tool_use_id": block.id,
                            "content": result,
                        })

                self.messages.append({"role": "user", "content": tool_results})
                continue

            # No more tool calls - extract final text response
            text_parts = []
            for block in response.content:
                if hasattr(block, "text"):
                    text_parts.append(block.text)

            return "\n".join(text_parts) if text_parts else "Voucher processed."

        return "Reached maximum iterations. Please try a simpler request."

    def reset(self):
        """Clear conversation history."""
        self.messages = []

    def get_history(self) -> list[dict]:
        """Get conversation history."""
        return self.messages.copy()
