"""Configuration for Tally ERP Agent."""

import os
from dotenv import load_dotenv

load_dotenv()

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
TALLY_HOST = os.getenv("TALLY_HOST", "http://localhost")
TALLY_PORT = int(os.getenv("TALLY_PORT", "9000"))
TALLY_URL = f"{TALLY_HOST}:{TALLY_PORT}"
MODEL = "claude-opus-4-6"
