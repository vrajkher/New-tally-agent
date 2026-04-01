#!/usr/bin/env python3
"""Tally ERP Voucher Agent - CLI entry point.

An AI-powered accounting assistant that creates Tally-compatible
XML vouchers from natural language instructions using Claude API.
"""

import sys
from rich.console import Console
from rich.panel import Panel
from rich.markdown import Markdown
from rich.prompt import Prompt

from tally_agent.agent import TallyAgent
from tally_agent.config import ANTHROPIC_API_KEY, TALLY_URL
from tally_agent.tally_client import check_tally_connection

console = Console()


def print_banner():
    """Print the application banner."""
    banner = """[bold cyan]╔══════════════════════════════════════════════════════╗
║          Tally ERP Voucher Agent                     ║
║     AI-Powered Accounting with Claude API            ║
╚══════════════════════════════════════════════════════╝[/bold cyan]"""
    console.print(banner)
    console.print()


def check_setup() -> bool:
    """Verify configuration before starting."""
    if not ANTHROPIC_API_KEY:
        console.print("[red]Error: ANTHROPIC_API_KEY not set.[/red]")
        console.print("Set it in .env file or as environment variable.")
        return False

    # Check Tally connection (non-blocking - agent works without it)
    console.print(f"[dim]Tally URL: {TALLY_URL}[/dim]")
    if check_tally_connection():
        console.print("[green]Tally connected.[/green]")
    else:
        console.print("[yellow]Tally not connected. XML will be generated but not submitted.[/yellow]")

    return True


def main():
    """Main CLI loop."""
    print_banner()

    if not check_setup():
        sys.exit(1)

    agent = TallyAgent()

    console.print(Panel(
        "[bold]Commands:[/bold]\n"
        "  Type your accounting instruction in natural language\n"
        "  [dim]/reset[/dim]  - Clear conversation history\n"
        "  [dim]/status[/dim] - Check Tally connection\n"
        "  [dim]/help[/dim]   - Show help\n"
        "  [dim]/quit[/dim]   - Exit",
        title="Getting Started",
        border_style="cyan",
    ))
    console.print()

    console.print("[bold green]Examples:[/bold green]")
    console.print('  "Create a payment voucher for Rs 50000 to ABC Suppliers from SBI Bank on 15-03-2024"')
    console.print('  "Record sales of Rs 1,00,000 to XYZ Corp with 18% GST on 01-04-2024"')
    console.print('  "Make an SNA payment with TDS deductions for 3 beneficiaries"')
    console.print()

    while True:
        try:
            user_input = Prompt.ask("[bold cyan]You[/bold cyan]")
        except (KeyboardInterrupt, EOFError):
            console.print("\n[dim]Goodbye![/dim]")
            break

        user_input = user_input.strip()
        if not user_input:
            continue

        # Handle commands
        if user_input.startswith("/"):
            cmd = user_input.lower()
            if cmd in ("/quit", "/exit", "/q"):
                console.print("[dim]Goodbye![/dim]")
                break
            elif cmd == "/reset":
                agent.reset()
                console.print("[yellow]Conversation history cleared.[/yellow]")
                continue
            elif cmd == "/status":
                if check_tally_connection():
                    console.print("[green]Tally is connected and responding.[/green]")
                else:
                    console.print("[red]Tally is not reachable.[/red]")
                continue
            elif cmd == "/help":
                console.print(Panel(
                    "[bold]Tally ERP Voucher Agent Help[/bold]\n\n"
                    "This agent creates accounting vouchers for Tally ERP using AI.\n\n"
                    "[bold]Supported voucher types:[/bold]\n"
                    "  - Payment (including SNA/government with TDS/GST deductions)\n"
                    "  - Receipt\n"
                    "  - Sales (with GST support)\n"
                    "  - Purchase (with GST support)\n"
                    "  - Journal\n"
                    "  - Contra (cash/bank transfers)\n"
                    "  - Debit Note (purchase returns)\n"
                    "  - Credit Note (sales returns)\n\n"
                    "[bold]Tips:[/bold]\n"
                    '  - Say "submit" to auto-post to Tally\n'
                    "  - Specify dates, amounts, and ledger names clearly\n"
                    "  - The agent understands Indian accounting terminology\n"
                    "  - GST (CGST/SGST/IGST), TDS, and Professional Tax are supported",
                    title="Help",
                    border_style="blue",
                ))
                continue
            else:
                console.print(f"[yellow]Unknown command: {cmd}[/yellow]")
                continue

        # Process through Claude agent
        with console.status("[bold green]Thinking...[/bold green]"):
            try:
                response = agent.chat(user_input)
            except Exception as e:
                console.print(f"[red]Error: {str(e)}[/red]")
                continue

        console.print()
        console.print(Panel(
            Markdown(response),
            title="[bold cyan]Agent[/bold cyan]",
            border_style="cyan",
        ))
        console.print()


if __name__ == "__main__":
    main()
