# Credits and third-party notices

## Dependencies

The following license identifiers were checked against installed package metadata when this document was prepared. Consult the license and notices distributed with each exact dependency version before redistributing it; this table is an inventory aid, not a replacement for those texts.

| Dependency | License identifier |
| --- | --- |
| React / React DOM | MIT |
| Radix Dialog | MIT |
| Lucide React | ISC |
| Vite | MIT |
| TypeScript | Apache-2.0 |
| LangGraph / LangChain Core / LangGraph Checkpoint | MIT |

The dependency graph and exact resolved versions are recorded in `package-lock.json`. Provider CLIs and cmux are separately installed products with their own terms and licenses.

## Research acknowledgments

- [Orca](https://github.com/stablyai/orca): ACP integration, prompt delivery and session lifecycle research.
- [Orca Antigravity Flow](https://github.com/mqnoy/orca-antigravity-flow): profile and orchestration workflow research.
- [cmux](https://github.com/manaflow-ai/cmux): external terminal execution and workspace control.
- [Herdr](https://github.com/herdrdev/herdr): lifecycle, readiness and recovery research.
- [agm](https://github.com/shyim/agm): credential-store behavior research. The audited snapshot had no LICENSE file; no code was copied from it.

Audited reference commits are recorded in [research/references.json](docs/research/references.json). Research copies under `.research/` are ignored by Git and are not executed or redistributed as part of AgentDeck. These acknowledgments are not statements of affiliation, official provider support or permission to reuse another project's code.
