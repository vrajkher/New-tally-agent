"""Base agent class for the Mirofish swarm architecture."""

from abc import ABC, abstractmethod
from open_claw.models.accounting import JournalEntry


class BaseAgent(ABC):
    """Base class for all swarm agents in the Open Claw system.

    Mirofish Swarm Method: Each agent is a specialized worker that processes
    a journal entry and passes it to the next agent in the swarm pipeline.
    Agents communicate via the shared JournalEntry state and can signal
    to the swarm coordinator whether processing should continue or halt.
    """

    def __init__(self, name: str):
        self.name = name

    @abstractmethod
    def process(self, entry: JournalEntry) -> JournalEntry:
        """Process a journal entry. Returns the modified entry."""
        pass

    def can_handle(self, entry: JournalEntry) -> bool:
        """Check if this agent should handle the given entry. Override for conditional routing."""
        return True

    def __repr__(self):
        return f"<Agent:{self.name}>"
