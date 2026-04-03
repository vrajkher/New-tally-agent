# SwarmExecutor

> Instead of 1 AI solving your task → 100 AIs **debate** the best solution → the **winner gets executed**.

---

## The Core Idea

Most AI coding tools work like this:

```
You → AI → Answer
```

SwarmExecutor works like this:

```
You → 100 AI agents (all different) → They debate → Best solution wins → Gets executed
```

The debate produces better solutions than any single AI could. Disagreement is a feature, not a bug.

---

## How It Works (6 Stages)

```
Your Task (plain English)
       │
       ▼
┌─────────────────────┐
│  1. BREAK IT DOWN   │  LLM splits task into subtasks
│     Task Graph      │  Figures out what depends on what
│     (Neo4j)         │  Groups things that can run in parallel
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│  2. SPAWN THE SWARM │  Creates 50-500 AI agents
│     Persona Engine  │  Each with a different role & bias
│                     │  Architects, critics, speedcoders...
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│  3. DUAL ARENA      │  Two arenas run at the same time:
│     Debate          │  • Speed Arena: fast ideas, short rounds
│                     │  • Depth Arena: deep analysis, reviews
│                     │  Top ideas cross between arenas
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│  4. BEST WINS       │  Synthesis agent reads all debates
│     Synthesis       │  Merges best elements of winning solutions
│                     │  Addresses every unresolved challenge
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│  5. EXECUTE         │  Actually does the work:
│     Real World      │  writes files, runs commands, calls APIs
│                     │  Self-heals if something fails
└──────────┬──────────┘
           │
┌──────────▼──────────┐
│  6. YOU STAY IN     │  Pause/resume anytime
│     CONTROL         │  Ask any agent a question
│     God's Eye       │  Inject new requirements mid-debate
└─────────────────────┘
```

---

## The 9 Agent Types

Every swarm contains these roles. Each has a deliberate bias so they pull in different directions:

| Role | Bias | Why it exists |
|------|------|---------------|
| **Architect** (5%) | "Clean design over quick hacks" | Prevents spaghetti solutions |
| **Speedcoder** (15%) | "Ship it now, fix later" | Ensures something actually gets done |
| **Security Auditor** (10%) | "Assume everything is hackable" | Blocks vulnerable solutions |
| **Critic** (10%) | "Find the flaw no one else sees" | Kills bad ideas early |
| **Pragmatist** (20%) | "Good enough shipped > perfect never" | Keeps things realistic |
| **Specialist** (20%) | Deep domain expertise | Provides technical correctness |
| **Optimizer** (10%) | "Can this be 10x faster/cheaper?" | Prevents bloated solutions |
| **User Advocate** (5%) | "Will a non-technical person understand this?" | Keeps UX in mind |
| **Contrarian** (5%) | "If everyone agrees, something is wrong" | **Breaks herd-thinking** |

The Contrarian is the most important. When all agents agree, it proposes the opposite. This forces the swarm to actually defend their ideas rather than just pile on.

---

## The Scoring System

Solutions earn and lose points through debate:

| Event | Points |
|-------|--------|
| Someone endorses your solution | +1 |
| Someone forks your solution (improves it) | +2 |
| Merge bonus (your ideas combined by someone) | +3 |
| Even the Contrarian endorses you | **+5** |
| Minor challenge raised against you | -1 |
| Major challenge raised | -3 |
| Blocking issue (security/correctness) | -5 |
| Production approval from Depth Arena | +10 |

After each round, the bottom 20-30% of solutions are eliminated. Only the strongest survive.

---

## The Dual Arena

Both arenas run **at the same time** for every subtask:

**Speed Arena** — Fast prototyping
- Short responses (~400 tokens max)
- 5-10 rounds
- Anyone can fork anyone's idea
- Good for generating diverse candidates quickly

**Depth Arena** — Deep review
- Long, detailed analysis (~1500 tokens max)
- 10-20 rounds
- Prioritizes Architects, Security Auditors, Critics
- Solutions need production approval to win

**Cross-Pollination** — Every 3 speed rounds, top Speed solutions are injected into the Depth Arena for rigorous review. Every 5 depth rounds, approved solutions go back to Speed for rapid iteration.

---

## 3-Tier Model Strategy

Running 100+ agents doesn't have to be expensive. Each agent uses the cheapest model appropriate for its job:

| Tier | Used for | Example |
|------|----------|---------|
| **Tier 1** | Final synthesis, code generation, critical decisions | Claude Sonnet, GPT-4o |
| **Tier 2** | Architects, contrarians, security auditors | Qwen 32B (local), GPT-4o-mini |
| **Tier 3** | Bulk swarm agents, basic operations | Qwen 7B (local, near-free) |

Typical cost for a medium task with 100 agents: **~$0.50–$2.00**

---

## Quick Start

**1. Start infrastructure**
```bash
cp .env.example .env
# Add your LLM API key to .env (LLM_TIER1_API_KEY)

docker compose up -d
# Starts Neo4j + Redis + Ollama

# Pull local models (optional — can use cloud for all tiers)
docker exec swarm-ollama ollama pull qwen2.5:7b
```

**2. Start the API**
```bash
npm install
npm run dev
# API at http://localhost:3001
```

**3. Start the dashboard**
```bash
cd dashboard && npm install && npm run dev
# Dashboard at http://localhost:5173
```

**4. Submit a task**
```bash
curl -X POST http://localhost:3001/api/task \
  -H "Content-Type: application/json" \
  -d '{
    "task": "Build a REST API for a todo app with JWT authentication",
    "swarm_size": 50,
    "dry_run": true
  }'
```

Response:
```json
{
  "taskId": "task-abc123",
  "status": "started",
  "subtasks": 6,
  "execution_groups": 4,
  "ws_url": "ws://localhost:3001?taskId=task-abc123"
}
```

The pipeline runs async. Connect to the WebSocket URL or poll the REST API to watch progress.

---

## API Reference

```
POST   /api/task                          Start a new swarm execution
GET    /api/task/:id                      Get current status + phase
GET    /api/task/:id/graph                Task dependency graph (nodes + edges)
GET    /api/task/:id/swarm                All agents and their roles
GET    /api/task/:id/arena                Arena debate results per subtask
GET    /api/task/:id/cost                 Cost breakdown by tier
GET    /api/task/:id/result               Final synthesized solution

POST   /api/task/:id/gods-eye/query       Ask any agent a question (in-character)
POST   /api/task/:id/gods-eye/inject      Add a new requirement mid-debate
POST   /api/task/:id/gods-eye/pause       Pause the swarm
POST   /api/task/:id/gods-eye/resume      Resume
POST   /api/task/:id/gods-eye/fork        Fork current state as a new run
```

---

## Dashboard

Six views, one per stage:

| Tab | Shows |
|-----|-------|
| **Task** | Submit new task, set swarm size, dry-run toggle |
| **Graph** | Task dependency DAG with status colors and critical path |
| **Swarm** | Agent grid — all 50-500 agents, filterable by role |
| **Arena** | Live debate — round counts, solution scores, bar charts |
| **God's Eye** | Control panel — query agents, inject requirements, pause/resume |
| **Cost** | Real-time cost tracker with per-tier pie chart |

---

## Project Structure

```
swarm-executor/
├── src/
│   ├── core/            # The 6 pipeline stages
│   │   ├── task-graph.ts        # Stage 1: decompose
│   │   ├── persona-engine.ts    # Stage 2: spawn agents
│   │   ├── arena-engine.ts      # Stage 3: run debates
│   │   ├── synthesis.ts         # Stage 4: merge winners
│   │   ├── executor.ts          # Stage 5: execute
│   │   └── gods-eye.ts          # Stage 6: human control
│   ├── agents/          # Agent types, actions, memory
│   ├── arenas/          # Speed arena, depth arena, cross-pollinator
│   ├── graph/           # Neo4j client, task decomposer, dependency resolver
│   ├── llm/             # 3-tier LLM client, prompt templates, batch inference
│   ├── api/             # Express REST API + WebSocket server
│   └── utils/           # Logger, cost tracker, metrics
├── dashboard/           # React + Tailwind frontend
├── tests/               # 29 tests (task-graph, persona, arena)
└── docker-compose.yml   # Neo4j + Redis + Ollama
```

---

## Environment Variables

```bash
# Tier 1 — Premium (synthesis, code generation)
LLM_TIER1_MODEL=claude-sonnet-4-20250514
LLM_TIER1_BASE_URL=https://api.anthropic.com/v1
LLM_TIER1_API_KEY=your-key-here

# Tier 2 — Mid (architects, contrarians) — can use local Ollama
LLM_TIER2_MODEL=qwen2.5:32b
LLM_TIER2_BASE_URL=http://localhost:11434/v1
LLM_TIER2_API_KEY=ollama

# Tier 3 — Economy (bulk agents) — local Ollama
LLM_TIER3_MODEL=qwen2.5:7b
LLM_TIER3_BASE_URL=http://localhost:11434/v1
LLM_TIER3_API_KEY=ollama

# Infrastructure
NEO4J_URI=bolt://localhost:7687
REDIS_URL=redis://localhost:6379

# Swarm defaults
DEFAULT_SWARM_SIZE=100
MAX_ARENA_ROUNDS=10
COST_LIMIT_PER_TASK=10.00
```

All three tiers accept any OpenAI-compatible API. You can point them all at the same provider.

---

## Running Tests

```bash
npm run test:run
# 29 tests — all pass without any running services
```

Tests cover:
- Dependency resolution (topological sort, circular detection, critical path)
- Agent role weights and bias descriptions
- Swarm generation with 50 agents (role distribution, diversity, field validation)
- All 12 agent action types (propose, endorse, challenge, fork, merge, defend, abstain...)
- Scoring system (endorsements, contrarian bonus, blocking penalties, survival of the fittest)
