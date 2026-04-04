"""Mirofish Swarm Coordinator - Orchestrates the agent pipeline.

The swarm coordinator manages the agent pipeline using the Mirofish method:
1. Agents are organized in a sequential pipeline
2. Each agent processes the entry and passes it forward
3. If an agent rejects the entry, the pipeline halts
4. Conditional routing: agents can skip entries they can't handle
5. Full audit trail is maintained across the swarm
"""

from open_claw.agents.base_agent import BaseAgent
from open_claw.models.accounting import JournalEntry, EntryStatus


class SwarmResult:
    """Result of a swarm pipeline execution."""

    def __init__(self, entry: JournalEntry, agents_executed: list[str]):
        self.entry = entry
        self.agents_executed = agents_executed
        self.success = entry.status == EntryStatus.RECONCILED

    def summary(self) -> str:
        lines = [
            f"Entry: {self.entry.entry_id}",
            f"Status: {self.entry.status.value}",
            f"Narration: {self.entry.narration}",
            f"Debits: {self.entry.total_debits:.2f}",
            f"Credits: {self.entry.total_credits:.2f}",
            f"Balanced: {self.entry.is_balanced}",
            f"Agents: {' -> '.join(self.agents_executed)}",
            f"Result: {'SUCCESS' if self.success else 'FAILED'}",
        ]
        if self.entry.errors:
            lines.append(f"Errors: {self.entry.errors}")
        if self.entry.tags:
            lines.append(f"Tags: {self.entry.tags}")
        return "\n".join(lines)

    def audit_log(self) -> str:
        return "\n".join(self.entry.audit_trail)


class MirofishSwarm:
    """Mirofish Swarm - Multi-agent pipeline for accounting entry processing.

    The swarm runs agents in sequence. Each agent inspects, transforms,
    and validates the journal entry before passing it to the next agent.
    If any agent rejects the entry, the pipeline stops immediately.
    """

    def __init__(self):
        self.agents: list[BaseAgent] = []

    def add_agent(self, agent: BaseAgent) -> "MirofishSwarm":
        self.agents.append(agent)
        return self

    def execute(self, entry: JournalEntry) -> SwarmResult:
        """Run the full swarm pipeline on a journal entry."""
        agents_executed = []

        for agent in self.agents:
            if not agent.can_handle(entry):
                continue

            entry = agent.process(entry)
            agents_executed.append(agent.name)

            if entry.status == EntryStatus.REJECTED:
                break

        return SwarmResult(entry, agents_executed)

    def execute_batch(self, entries: list[JournalEntry]) -> list[SwarmResult]:
        """Process multiple journal entries through the swarm."""
        return [self.execute(entry) for entry in entries]
