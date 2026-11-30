# Ishaan delivery team

The project uses task-scoped agents with explicit responsibilities and a coordinator. Up to three specialists can work alongside the coordinator in this workspace; additional review roles run in later waves.

| Role | Deliverable | Independent challenge |
| --- | --- | --- |
| Coordinator/integration | Scoped increment, shared contracts, integrated release | Accept evidence from tester and security reviewer; resolve requirements conflicts |
| Backend developer | Durable local API and its contract | Tester exercises HTTP boundaries; security reviewer attacks authorization |
| UI/UX developer | Bilingual progressive form and normalization | Tester checks validation, persistence, and unknown values |
| Tester | Reproducible acceptance/regression tests | Developer explains and fixes failures; tester reruns |
| Security reviewer | Findings with impact and reproduction | Developer fixes; coordinator/reviewer verifies |
| GitHub/release engineer | Safe staged source, CI, commits, repository status | Coordinator checks tested revision and private-data exclusions |

Role assignment and handoff are the coordinator's responsibility. There is no separate hiring or HR system. These agents run while a task is active; this document does not promise background monitoring.

Each handoff states scope, files, API/data contract, checks, failures, and remaining integration. Conflicts are resolved using requirements and reproducible behavior rather than a majority vote. Reviewers do not silently change another agent's implementation.

The public repository contains code and sanitized project notes. Historical family-source review documents and their personal details remain local.
